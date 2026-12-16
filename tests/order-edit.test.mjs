// Editing an order from the Orders page: variant, quantity, delivery address
// (the delivery price is recalculated) and the total to collect.
//
// A fake Shopify answers like the real Admin API does for order edits:
//  - an edit is staged on a copy of the order and applied only on commit;
//  - a line removed by an edit stays in the order (quantity keeps the units it
//    was ordered with, currentQuantity drops to 0);
//  - totalPriceSet still counts removed lines, currentTotalPriceSet does not;
//  - a fixed price cut on a line is counted once per line, or once per unit
//    (the docs do not say which: both are tested).
// A fake Prisma client is installed before the app modules load, so no
// database and no network are used.
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

/* ------------------------------------------------------------ fake Prisma */
const SHOP = "test.myshopify.com";
const db = {
  codOrder: [],
  shippingSettings: [{ shop: SHOP, mode: "province", homeEnabled: true, deskEnabled: true }],
  shippingRate: [
    { shop: SHOP, wilayaCode: 3, homePrice: 900, deskPrice: 500 },
    { shop: SHOP, wilayaCode: 6, homePrice: 800, deskPrice: 600 },
  ],
};
const matches = (row, where = {}) =>
  Object.entries(where).every(([key, cond]) => row[key] === cond);
const table = (name) => ({
  findFirst: async ({ where } = {}) =>
    (db[name] || []).find((r) => matches(r, where)) || null,
  findUnique: async ({ where } = {}) =>
    (db[name] || []).find((r) => matches(r, where)) || null,
  findMany: async ({ where } = {}) =>
    (db[name] || []).filter((r) => matches(r, where)),
  update: async ({ where, data }) => {
    const row = db[name].find((r) => matches(r, where));
    Object.assign(row, data);
    return row;
  },
});
globalThis.prismaGlobal = new Proxy({}, { get: (_t, name) => table(String(name)) });

const { getOrderVariantOptions, offerUnitDiscount, pickMainLine, updateShopifyAndCodOrder } =
  await import("../app/models/order.server.js");
const { shippingPriceFor, SHIPPING_ERROR_MESSAGES, compileShipping } =
  await import("../app/lib/shippingRules.js");
const { estimateEditedTotal, mergeOrderAttributes, splitOrderLines, totalProblem } =
  await import("../app/lib/orderEdit.js");

/* ------------------------------------------------------- fake Shopify API */
const VARIANTS = {
  "gid://shopify/ProductVariant/1": { title: "Marron kaki / 41", price: 10400, product: "Loro Piana" },
  "gid://shopify/ProductVariant/2": { title: "Noir / 42", price: 9000, product: "Loro Piana" },
  "gid://shopify/ProductVariant/3": { title: "Blanc / 43", price: 9500, product: "Loro Piana" },
  "gid://shopify/ProductVariant/9": { title: "Default Title", price: 1500, product: "Chaussettes" },
  // sizes of the upsell product
  "gid://shopify/ProductVariant/42": { title: "42", price: 4500, product: "Derby" },
  "gid://shopify/ProductVariant/44": { title: "44", price: 4500, product: "Derby" },
  "gid://shopify/ProductVariant/45": { title: "45", price: 4800, product: "Derby" },
  "gid://shopify/ProductVariant/46": { title: "46", price: 3000, product: "Derby" },
};
// the names a line keeps from the order (LineItem / CalculatedLineItem)
// a custom item keeps its own title
const namesOf = (l) => (l.custom ? { title: l.title, variantTitle: null } : lineNames(l.variantId));
const lineNames = (variantId) => ({
  title: VARIANTS[variantId].product,
  variantTitle: VARIANTS[variantId].title === "Default Title" ? null : VARIANTS[variantId].title,
});

let shop; // the Shopify order
let seq;
const newId = (type) => `gid://shopify/${type}/${seq++}`;
const clone = (v) => JSON.parse(JSON.stringify(v));

function resetShop(
  lines,
  { shipping = 900, cutMode = "line", listsRemovedShippingLines = false } = {},
) {
  seq = 100;
  shop = {
    id: "gid://shopify/Order/500",
    cutMode, // how a fixed price cut is counted: "line" or "unit"
    // [variantId, quantity, unit price (default: the variant's; an upsell is
    // created at its offer price)]
    lines: lines.map(([variantId, qty, unitPrice]) => ({
      id: newId("LineItem"),
      variantId,
      unitPrice: unitPrice ?? VARIANTS[variantId].price,
      quantity: qty,
      currentQuantity: qty,
      cuts: [], // price cuts: { id, amount } (amount for the whole line)
    })),
    shippingLines: [{ id: newId("ShippingLine"), title: "Home delivery", price: shipping }],
    removedShippingLines: [], // removed by earlier edits
    // if true, an edit also lists the shipping lines removed by earlier edits
    // (and refuses to remove them again)
    listsRemovedShippingLines,
    draft: null,
    commits: 0,
    // the order's custom attributes (orderUpdate replaces the whole list)
    attributes: [
      { key: "phone", value: "0781243966" },
      { key: "wilaya_code", value: "3" },
      { key: "wilaya", value: "Laghouat" },
      { key: "commune", value: "Ain Sidi Ali" },
      { key: "delivery_type", value: "home" },
      { key: "promo_code", value: "RAMADAN10" },
      { key: "Pointure", value: "42 large" },
    ],
    attributesUnreadable: false,
    updates: [], // the orderUpdate inputs
  };
}

const lineAmount = (l, units) =>
  units * l.unitPrice - l.cuts.reduce((s, c) => s + c.amount, 0);
const shippingOf = (state) => state.shippingLines.reduce((s, l) => s + l.price, 0);
// the total now (removed units excluded)
const currentTotal = (state) =>
  state.lines.reduce((s, l) => s + (l.currentQuantity > 0 ? lineAmount(l, l.currentQuantity) : 0), 0) +
  shippingOf(state);
// Shopify's total before removals: removed lines still count
const totalBeforeRemovals = (state) =>
  state.lines.reduce((s, l) => s + l.quantity * l.unitPrice, 0) + shippingOf(state);

const money = (n, currencyCode) => ({
  shopMoney: { amount: Number(n).toFixed(2), ...(currencyCode ? { currencyCode } : {}) },
});
// a line of the edit by its calculated id
const draftLine = (draft, id) =>
  draft.lines.find((l) => l.id === id || l.id.replace("/LineItem/", "/CalculatedLineItem/") === id);
const calculatedOrder = () => ({ totalPriceSet: money(currentTotal(shop.draft)) });

const variantNode = (variantId) => ({
  id: variantId,
  title: VARIANTS[variantId].title,
  product: {
    id: "gid://shopify/Product/" + VARIANTS[variantId].product,
    title: VARIANTS[variantId].product,
    variants: {
      nodes: Object.entries(VARIANTS)
        .filter(([, v]) => v.product === VARIANTS[variantId].product)
        .map(([id, v]) => ({ id, title: v.title, availableForSale: true, price: String(v.price) })),
    },
  },
});

const admin = {
  async graphql(query, { variables = {} } = {}) {
    const op = /(?:query|mutation)\s+(\w+)/.exec(query)[1];
    const reply = (data) => ({ json: async () => ({ data }) });
    const fail = (key, message) => reply({ [key]: { userErrors: [{ message }] } });
    const draft = shop.draft;

    switch (op) {
      case "CodOrderLineVariants":
        return reply({
          order: {
            currentTotalPriceSet: money(currentTotal(shop)),
            currentShippingPriceSet: money(shippingOf(shop)),
            lineItems: {
              nodes: shop.lines.map((l) => ({
                id: l.id,
                ...namesOf(l),
                quantity: l.quantity,
                currentQuantity: l.currentQuantity,
                originalUnitPriceSet: money(l.unitPrice),
                discountedUnitPriceAfterAllDiscountsSet: money(
                  l.currentQuantity > 0 ? lineAmount(l, l.currentQuantity) / l.currentQuantity : l.unitPrice,
                ),
                discountAllocations: l.cuts.map((c) => ({
                  allocatedAmountSet: money(c.amount),
                  discountApplication: { __typename: "ManualDiscountApplication" },
                })),
                variant: l.custom ? null : variantNode(l.variantId),
              })),
            },
          },
        });

      case "CodOrderEditBegin":
        shop.draft = clone({ lines: shop.lines, shippingLines: shop.shippingLines });
        return reply({
          orderEditBegin: {
            calculatedOrder: {
              id: "gid://shopify/CalculatedOrder/1",
              totalPriceSet: money(currentTotal(shop.draft), "DZD"),
              lineItems: {
                nodes: shop.draft.lines.map((l) => ({
                  // an edit gives the lines other ids than the order's
                  id: l.id.replace("/LineItem/", "/CalculatedLineItem/"),
                  ...namesOf(l),
                  quantity: l.currentQuantity,
                  discountedUnitPriceSet: money(
                    l.currentQuantity > 0 ? lineAmount(l, l.currentQuantity) / l.currentQuantity : l.unitPrice,
                  ),
                  variant: l.custom
                    ? null
                    : {
                        id: l.variantId,
                        title: VARIANTS[l.variantId].title,
                        product: { title: VARIANTS[l.variantId].product },
                      },
                  calculatedDiscountAllocations: l.cuts.map((c) => ({
                    discountApplication: { __typename: "CalculatedManualDiscountApplication", id: c.id },
                  })),
                })),
              },
              shippingLines: [
                ...shop.draft.shippingLines,
                ...(shop.listsRemovedShippingLines ? shop.removedShippingLines : []),
              ].map((l) => ({ id: l.id, stagedStatus: "NONE", price: money(l.price) })),
            },
            userErrors: [],
          },
        });

      case "CodOrderEditRemove":
      case "CodOrderEditRemoveRaise":
      case "CodOrderEditQty": {
        const line = draftLine(draft, variables.lineItemId);
        const q = op === "CodOrderEditQty" ? variables.quantity : 0;
        if (q > line.quantity) line.quantity = q;
        line.currentQuantity = q;
        if (q === 0) line.cuts = []; // a removed line takes its price cut with it
        return reply({ orderEditSetQuantity: { calculatedOrder: calculatedOrder(), userErrors: [] } });
      }

      case "CodOrderEditAdd": {
        const line = {
          id: newId("CalculatedLineItem"),
          variantId: variables.variantId,
          unitPrice: VARIANTS[variables.variantId].price,
          quantity: variables.quantity,
          currentQuantity: variables.quantity,
          cuts: [],
        };
        draft.lines.push(line);
        return reply({
          orderEditAddVariant: {
            calculatedLineItem: { id: line.id, ...lineNames(line.variantId) },
            calculatedOrder: calculatedOrder(),
            userErrors: [],
          },
        });
      }

      case "CodOrderEditRaise": {
        // a custom item (no product)
        draft.lines.push({
          id: newId("CalculatedLineItem"),
          custom: true,
          title: variables.title,
          variantId: null,
          unitPrice: Number(variables.price.amount),
          quantity: 1,
          currentQuantity: 1,
          cuts: [],
        });
        return reply({ orderEditAddCustomItem: { calculatedOrder: calculatedOrder(), userErrors: [] } });
      }

      case "CodOrderEditShipping": {
        // the real API only updates a line added in this same edit
        const line = draft.shippingLines.find((l) => l.id === variables.shippingLineId);
        if (!line?.added) {
          return fail(
            "orderEditUpdateShippingLine",
            "The shipping line can't be updated because it doesn't exist or wasn't added during this edit.",
          );
        }
        line.price = Number(variables.shippingLine.price.amount);
        line.title = variables.shippingLine.title;
        return reply({ orderEditUpdateShippingLine: { calculatedOrder: calculatedOrder(), userErrors: [] } });
      }

      case "CodOrderEditRemoveShipping": {
        const line = draft.shippingLines.find((l) => l.id === variables.shippingLineId);
        if (!line || line.added) {
          return fail("orderEditRemoveShippingLine", "Shipping line not found");
        }
        draft.shippingLines = draft.shippingLines.filter((l) => l !== line);
        draft.removedShippingLines = [...(draft.removedShippingLines || []), line];
        return reply({ orderEditRemoveShippingLine: { calculatedOrder: calculatedOrder(), userErrors: [] } });
      }

      case "CodOrderEditAddShipping":
        draft.shippingLines.push({
          id: newId("ShippingLine"),
          title: variables.shippingLine.title,
          price: Number(variables.shippingLine.price.amount),
          added: true,
        });
        return reply({ orderEditAddShippingLine: { calculatedOrder: calculatedOrder(), userErrors: [] } });

      case "CodOrderEditRemoveCut": {
        const line = draft.lines.find((l) => l.cuts.some((c) => c.id === variables.discountApplicationId));
        if (!line) return fail("orderEditRemoveDiscount", "Discount not found");
        line.cuts = line.cuts.filter((c) => c.id !== variables.discountApplicationId);
        return reply({ orderEditRemoveDiscount: { calculatedOrder: calculatedOrder(), userErrors: [] } });
      }

      case "CodOrderEditCut": {
        const line = draftLine(draft, variables.lineItemId);
        const value = Number(variables.discount.fixedValue.amount);
        const amount = shop.cutMode === "unit" ? value * line.currentQuantity : value;
        if (amount > lineAmount(line, line.currentQuantity)) {
          return fail("orderEditAddLineItemDiscount", "Discount is larger than the line");
        }
        line.cuts.push({ id: newId("CalculatedManualDiscountApplication"), amount });
        return reply({ orderEditAddLineItemDiscount: { calculatedOrder: calculatedOrder(), userErrors: [] } });
      }

      case "CodOrderEditCommit":
        shop.lines = draft.lines;
        shop.shippingLines = draft.shippingLines.map(({ added, ...l }) => l);
        shop.removedShippingLines.push(...(draft.removedShippingLines || []));
        shop.draft = null;
        shop.commits += 1;
        return reply({
          orderEditCommit: {
            order: {
              id: shop.id,
              totalPriceSet: money(totalBeforeRemovals(shop)),
              currentTotalPriceSet: money(currentTotal(shop)),
            },
            userErrors: [],
          },
        });

      case "CodOrderAttributes":
        if (shop.attributesUnreadable) throw new Error("network");
        return reply({ order: { customAttributes: clone(shop.attributes) } });

      case "CodOrderUpdate":
        shop.updates.push(clone(variables.input));
        if (variables.input.customAttributes) shop.attributes = clone(variables.input.customAttributes);
        return reply({
          orderUpdate: {
            order: { id: shop.id, currentTotalPriceSet: money(currentTotal(shop)) },
            userErrors: [],
          },
        });
    }
    throw new Error(`unexpected Shopify call ${op}`);
  },
};

/* ------------------------------------------------------------------ helpers */
function addOrder(fields = {}) {
  db.codOrder = [
    {
      id: "o1",
      shop: SHOP,
      shopifyOrderId: shop.id,
      orderName: "#1117",
      customerName: "issam",
      phone: "0781243966",
      wilayaCode: 3,
      wilayaName: "Laghouat",
      commune: "Ain Sidi Ali",
      address: "koudia",
      productTitle: "Loro Piana",
      variantTitle: "Marron kaki / 41",
      quantity: 1,
      deliveryType: "home",
      shipping: 900,
      total: 11300,
      note: "",
      trackingNumber: "",
      attribution: "",
      ...fields,
    },
  ];
}

let lastResult; // what the last editOrder returned to the page
// what the Edit window sends: it first loads the variant options and prices
async function editOrder(changes = {}, { expectError = false } = {}) {
  const opts = await getOrderVariantOptions({ admin, shop: SHOP, id: "o1" });
  assert.equal(opts.ok, true, opts.error);
  const order = db.codOrder[0];
  const variantId = changes.variantId || opts.currentVariantId;
  const res = await updateShopifyAndCodOrder({
    admin,
    shop: SHOP,
    id: "o1",
    input: {
      customerName: order.customerName,
      phone: order.phone,
      wilayaCode: String(changes.wilayaCode ?? order.wilayaCode),
      wilayaName: changes.wilayaName ?? order.wilayaName,
      commune: changes.commune ?? order.commune,
      address: order.address,
      deliveryType: changes.deliveryType ?? order.deliveryType,
      note: order.note,
      variantId,
      originalVariantId: opts.currentVariantId,
      variantTitle: VARIANTS[variantId].title,
      quantity: String(changes.quantity ?? opts.currentQuantity),
      originalQuantity: String(opts.currentQuantity),
      upsellVariantId: changes.upsellVariantId || opts.upsell?.currentVariantId || "",
      originalUpsellVariantId: opts.upsell?.currentVariantId || "",
      upsellProductTitle: opts.upsell?.productTitle || "",
      upsellVariantTitle: changes.upsellVariantId ? VARIANTS[changes.upsellVariantId].title : "",
      total: changes.total === undefined ? "" : String(changes.total),
    },
  });
  lastResult = res;
  if (expectError) {
    assert.equal(res.ok, false, "the edit should be refused");
    return res;
  }
  assert.equal(res.ok, true, res.error);
  return opts;
}

const activeLines = () =>
  shop.lines
    .filter((l) => l.currentQuantity > 0)
    .map((l) => [l.variantId, l.currentQuantity]);
const saved = () => db.codOrder[0];

/* ------------------------------------------------------- variant/quantity */
describe("editing an order's variant", () => {
  beforeEach(() => {
    resetShop([["gid://shopify/ProductVariant/1", 1]]);
    addOrder();
  });

  it("keeps the right total after changing the variant (no doubled price)", async () => {
    await editOrder({ variantId: "gid://shopify/ProductVariant/2" });

    assert.deepEqual(activeLines(), [["gid://shopify/ProductVariant/2", 1]]);
    // 9 000 for the new variant + 900 shipping, not 10 400 + 9 000 + 900
    assert.equal(saved().total, 9900);
    assert.equal(saved().variantTitle, "Noir / 42");
  });

  it("changes the variant a second time without leaving two products", async () => {
    await editOrder({ variantId: "gid://shopify/ProductVariant/2" });
    const opts = await editOrder({ variantId: "gid://shopify/ProductVariant/3" });

    // the form showed the current variant, not the removed one
    assert.equal(opts.currentVariantId, "gid://shopify/ProductVariant/2");
    assert.deepEqual(activeLines(), [["gid://shopify/ProductVariant/3", 1]]);
    assert.equal(saved().total, 9500 + 900);
  });

  it("lowers the total when the quantity goes down", async () => {
    resetShop([["gid://shopify/ProductVariant/1", 2]]);
    addOrder({ quantity: 2, total: 2 * 10400 + 900 });

    await editOrder({ quantity: 1 });

    assert.deepEqual(activeLines(), [["gid://shopify/ProductVariant/1", 1]]);
    assert.equal(saved().total, 10400 + 900);
    assert.equal(saved().quantity, 1);
  });

  it("edits the main product, never the upsell line", async () => {
    resetShop([
      ["gid://shopify/ProductVariant/1", 1],
      ["gid://shopify/ProductVariant/9", 1],
    ]);
    addOrder({ total: 10400 + 1500 + 900, upsellTitle: "Chaussettes" });

    await editOrder({ variantId: "gid://shopify/ProductVariant/2" });
    // the new main line now comes after the upsell: a second edit must still
    // pick the main product
    const opts = await editOrder({ variantId: "gid://shopify/ProductVariant/3" });

    assert.equal(opts.currentVariantId, "gid://shopify/ProductVariant/2");
    assert.deepEqual(activeLines(), [
      ["gid://shopify/ProductVariant/9", 1],
      ["gid://shopify/ProductVariant/3", 1],
    ]);
    assert.equal(saved().total, 9500 + 1500 + 900);
  });

  it("saving the order again repairs a total that was doubled before", async () => {
    // what the old code stored after one variant change
    shop.lines[0].currentQuantity = 0;
    shop.lines.push({
      id: "gid://shopify/LineItem/99",
      variantId: "gid://shopify/ProductVariant/2",
      unitPrice: 9000,
      quantity: 1,
      currentQuantity: 1,
      cuts: [],
    });
    addOrder({ total: 10400 + 9000 + 900, variantTitle: "Noir / 42" });

    await editOrder({}); // no change, just Save

    assert.equal(saved().total, 9000 + 900);
    assert.equal(shop.commits, 0, "nothing to change in Shopify");
  });
});

/* ------------------------------------------------------ upsell variant */
describe("changing the upsell's variant (the customer chose the wrong size)", () => {
  const V = (n) => `gid://shopify/ProductVariant/${n}`;
  // main product 10 400 + upsell "Derby (42)" sold at its offer price 3 600
  beforeEach(() => {
    resetShop([
      [V(1), 1],
      [V(42), 1, 3600],
    ]);
    addOrder({ total: 10400 + 3600 + 900, upsellTitle: "Derby (42)" });
  });

  it("the Edit window offers the upsell's sizes and its price", async () => {
    const opts = await getOrderVariantOptions({ admin, shop: SHOP, id: "o1" });
    assert.equal(opts.currentVariantId, V(1));
    assert.equal(opts.upsell.currentVariantId, V(42));
    assert.equal(opts.upsell.unitPrice, 3600);
    assert.equal(opts.upsell.productTitle, "Derby");
    assert.deepEqual(opts.upsell.variants.map((v) => v.title), ["42", "44", "45", "46"]);
  });

  it("42 -> 44: the new size at the same offer price, the main product untouched", async () => {
    await editOrder({ upsellVariantId: V(44) });
    assert.deepEqual(activeLines(), [[V(1), 1], [V(44), 1]]);
    assert.equal(saved().total, 10400 + 3600 + 900);
    assert.equal(saved().upsellTitle, "Derby (44)");
    assert.equal(saved().variantTitle, "Marron kaki / 41");
    // a second change finds the upsell by its new name
    const opts = await editOrder({ upsellVariantId: V(42) });
    assert.equal(opts.upsell.currentVariantId, V(44));
    assert.deepEqual(activeLines(), [[V(1), 1], [V(42), 1]]);
    assert.equal(saved().total, 10400 + 3600 + 900);
  });

  it("the recorded upsell price follows a change to a cheaper size", async () => {
    addOrder({ total: 10400 + 3600 + 900, upsellTitle: "Derby (42)", attribution: JSON.stringify({ offers: { upsellPrice: 3600 } }) });
    await editOrder({ upsellVariantId: V(46) });
    assert.equal(JSON.parse(saved().attribution).offers.upsellPrice, 3000);
    const opts = await editOrder({ upsellVariantId: V(44) });
    assert.equal(opts.upsell.currentVariantId, V(46));
    assert.equal(saved().total, 10400 + 3000 + 900);
  });

  it("a pricier size keeps the offer price; a cheaper one costs its own price", async () => {
    await editOrder({ upsellVariantId: V(45) });
    assert.equal(saved().total, 10400 + 3600 + 900);
    await editOrder({ upsellVariantId: V(46) });
    assert.equal(saved().total, 10400 + 3000 + 900);
    assert.equal(saved().upsellTitle, "Derby (46)");
  });

  it("the main product and the upsell changed in one save", async () => {
    await editOrder({ variantId: V(2), upsellVariantId: V(44) });
    assert.deepEqual(activeLines(), [[V(2), 1], [V(44), 1]]);
    assert.equal(saved().total, 9000 + 3600 + 900);
    assert.equal(saved().variantTitle, "Noir / 42");
    assert.equal(saved().upsellTitle, "Derby (44)");
  });

  it("with a typed total, the discount still goes on the main product", async () => {
    await editOrder({ upsellVariantId: V(44), total: 13000 });
    assert.equal(saved().total, 13000);
    const upsellLine = shop.lines.find((l) => l.variantId === V(44) && l.currentQuantity > 0);
    assert.equal(lineAmount(upsellLine, 1), 3600);
  });

  it("an upsell of the same product and size as the main one: each edit changes the right line", async () => {
    resetShop([
      [V(42), 1],
      [V(42), 1, 3600],
    ]);
    addOrder({
      productTitle: "Derby",
      variantTitle: "42",
      total: 4500 + 3600 + 900,
      upsellTitle: "Derby (42)",
    });
    const opts = await editOrder({ upsellVariantId: V(44) });
    assert.equal(opts.upsell.unitPrice, 3600, "the cheaper line is the upsell");
    assert.deepEqual(activeLines(), [[V(42), 1], [V(44), 1]]);
    assert.equal(saved().total, 4500 + 3600 + 900);
    // now the main product: 42 -> 45; the upsell stays 44 at its price
    const opts2 = await editOrder({ variantId: V(45) });
    assert.equal(opts2.currentVariantId, V(42));
    assert.equal(opts2.upsell.currentVariantId, V(44));
    assert.deepEqual(activeLines(), [[V(44), 1], [V(45), 1]]);
    assert.equal(saved().total, 4800 + 3600 + 900);
    // and the main product to the upsell's size: two separate lines
    await editOrder({ variantId: V(44) });
    assert.deepEqual(activeLines(), [[V(44), 1], [V(44), 1]]);
    assert.equal(saved().total, 4500 + 3600 + 900);
  });

  it("an order without an upsell has no upsell choice", async () => {
    resetShop([[V(1), 1]]);
    addOrder();
    const opts = await getOrderVariantOptions({ admin, shop: SHOP, id: "o1" });
    assert.equal(opts.upsell, null);
  });
});

describe("splitOrderLines", () => {
  const l = (variantId, productTitle, variantTitle, units, unitPrice) => ({
    variantId, productTitle, variantTitle, units, unitPrice,
  });

  it("finds the upsell by name, and the main product among the rest", () => {
    const lines = [l("a", "Loro", "41", 0, 10400), l("b", "Derby", "42", 1, 3600), l("c", "Loro", "42", 1, 9000)];
    const { main, upsell } = splitOrderLines(lines, { productTitle: "Loro", variantTitle: "42", upsellTitle: "Derby (42)" });
    assert.equal(main.variantId, "c");
    assert.equal(upsell.variantId, "b");
  });

  it("same product and size: the upsell is the 1-unit line at the lower price", () => {
    const lines = [l("x", "Derby", "42", 1, 3600), l("x", "Derby", "42", 1, 4500)];
    const { main, upsell } = splitOrderLines(lines, { productTitle: "Derby", variantTitle: "42", upsellTitle: "Derby (42)" });
    assert.equal(upsell.unitPrice, 3600);
    assert.equal(main.unitPrice, 4500);
  });

  it("a renamed upsell product: the one other line", () => {
    const lines = [l("a", "Loro", "41", 1, 10400), l("b", "Derby NEW", "42", 1, 3600)];
    const { main, upsell } = splitOrderLines(lines, { productTitle: "Loro", variantTitle: "41", upsellTitle: "Derby (42)" });
    assert.equal(main.variantId, "a");
    assert.equal(upsell.variantId, "b");
  });

  it("same product and size, the main product cheaper (promo code): the recorded upsell price decides", () => {
    const lines = [l("x", "Derby", "42", 1, 3500), l("x", "Derby", "42", 1, 3600)];
    const order = { productTitle: "Derby", variantTitle: "42", upsellTitle: "Derby (42)" };
    assert.equal(splitOrderLines(lines, { ...order, upsellPrice: 3600 }).upsell.unitPrice, 3600);
    assert.equal(splitOrderLines(lines, { ...order, upsellPrice: 3600 }).main.unitPrice, 3500);
  });

  it("no upsell in the order: none", () => {
    const { upsell } = splitOrderLines([l("a", "Loro", "41", 1, 1)], { productTitle: "Loro" });
    assert.equal(upsell, null);
  });
});

/* -------------------------------------------------------- delivery price */
describe("editing the delivery address recalculates the delivery price", () => {
  beforeEach(() => {
    resetShop([["gid://shopify/ProductVariant/1", 1]]);
    addOrder();
  });

  it("new wilaya and Stop desk: Béjaïa stop desk price, in Shopify and in the app", async () => {
    await editOrder({ wilayaCode: 6, wilayaName: "Béjaïa", commune: "Kherrata", deliveryType: "desk" });

    assert.deepEqual(shop.shippingLines.map((l) => [l.title, l.price]), [["Stop desk", 600]]);
    assert.equal(saved().shipping, 600);
    assert.equal(saved().total, 10400 + 600);
    assert.equal(saved().deliveryType, "desk");
  });

  it("replaces the order's own shipping line (Shopify can't update it)", async () => {
    const original = shop.shippingLines[0].id;
    await editOrder({ commune: "Laghouat", deliveryType: "desk" });

    assert.equal(shop.shippingLines.length, 1);
    assert.notEqual(shop.shippingLines[0].id, original);
    assert.deepEqual(shop.removedShippingLines.map((l) => l.id), [original]);

    // a second change replaces the new line in turn
    await editOrder({ wilayaCode: 6, wilayaName: "Béjaïa", commune: "Kherrata", deliveryType: "desk" });
    assert.deepEqual(shop.shippingLines.map((l) => [l.title, l.price]), [["Stop desk", 600]]);
    assert.equal(saved().total, 10400 + 600);
  });

  it("works when Shopify also lists lines removed by an earlier edit", async () => {
    resetShop([["gid://shopify/ProductVariant/1", 1]], { listsRemovedShippingLines: true });
    addOrder();
    await editOrder({ commune: "Laghouat", deliveryType: "desk" });
    await editOrder({ wilayaCode: 6, wilayaName: "Béjaïa", commune: "Kherrata", deliveryType: "home" });

    assert.deepEqual(shop.shippingLines.map((l) => [l.title, l.price]), [["Home delivery", 800]]);
    assert.equal(saved().total, 10400 + 800);
  });

  it("same wilaya, other method: the method's price", async () => {
    await editOrder({ commune: "Laghouat", deliveryType: "desk" });

    assert.equal(saved().shipping, 500);
    assert.equal(saved().total, 10400 + 500);
  });

  it("refuses a stop desk where there is none, and changes nothing", async () => {
    const res = await editOrder({ deliveryType: "desk" }, { expectError: true }); // Ain Sidi Ali

    assert.equal(res.error, SHIPPING_ERROR_MESSAGES.desk);
    assert.equal(shop.commits, 0);
    assert.equal(saved().deliveryType, "home");
    assert.equal(saved().shipping, 900);
  });

  it("keeps free delivery won with an offer", async () => {
    resetShop([["gid://shopify/ProductVariant/1", 1]], { shipping: 0 });
    addOrder({
      shipping: 0,
      total: 10400,
      attribution: JSON.stringify({ offers: { promoCode: "FREE", promoFreeShipping: true } }),
    });

    await editOrder({ wilayaCode: 6, wilayaName: "Béjaïa", commune: "Kherrata", deliveryType: "home" });

    assert.equal(saved().shipping, 0);
    assert.equal(saved().total, 10400);
    assert.deepEqual(shop.shippingLines.map((l) => l.price), [0]);
  });

  it("a commune in the same wilaya with the same price changes no price", async () => {
    await editOrder({ commune: "Laghouat" }); // home delivery, same wilaya

    assert.equal(shop.commits, 0);
    assert.equal(saved().shipping, 900);
    assert.equal(saved().commune, "Laghouat");
  });
});

/* ------------------------------------------------------- total to collect */
for (const cutMode of ["line", "unit"]) {
  describe(`the total to collect (Shopify counts a price cut per ${cutMode})`, () => {
    beforeEach(() => {
      resetShop([["gid://shopify/ProductVariant/1", 1]], { cutMode });
      addOrder();
    });

    it("a lower total becomes a discount on the product", async () => {
      await editOrder({ total: 10000 });

      assert.equal(currentTotal(shop), 10000);
      assert.equal(saved().total, 10000);
      assert.equal(saved().shipping, 900, "the delivery price is not touched");
    });

    it("works with several units", async () => {
      resetShop([["gid://shopify/ProductVariant/1", 2]], { cutMode });
      addOrder({ quantity: 2, total: 2 * 10400 + 900 });

      await editOrder({ total: 20000 });

      assert.equal(currentTotal(shop), 20000);
      assert.equal(saved().total, 20000);
      assert.equal(shop.commits, 1);
    });

    it("a new total replaces the earlier discount, and can go back up", async () => {
      await editOrder({ total: 10000 });
      await editOrder({ total: 10500 });
      assert.equal(saved().total, 10500);
      assert.equal(shop.lines[0].cuts.length, 1, "one discount, not two");

      await editOrder({ total: 11300 }); // the full price again
      assert.equal(saved().total, 11300);
      assert.equal(shop.lines[0].cuts.length, 0);
    });

    it("keeps the discount when the delivery price changes", async () => {
      await editOrder({ total: 10000 }); // 1 300 off
      // the window suggests the new full price minus the same discount
      await editOrder({ commune: "Laghouat", deliveryType: "desk", total: 10400 + 500 - 1300 });

      assert.equal(saved().total, 9600);
      assert.equal(saved().shipping, 500);
    });

    it("with a new variant and a new address at once", async () => {
      await editOrder({
        variantId: "gid://shopify/ProductVariant/2",
        wilayaCode: 6,
        wilayaName: "Béjaïa",
        commune: "Kherrata",
        deliveryType: "desk",
        total: 9000,
      });

      assert.deepEqual(activeLines(), [["gid://shopify/ProductVariant/2", 1]]);
      assert.equal(saved().shipping, 600);
      assert.equal(saved().total, 9000);
    });
  });
}

describe("the total to collect: raised", () => {
  const raises = () => shop.lines.filter((l) => l.custom && l.currentQuantity > 0);

  beforeEach(() => {
    resetShop([["gid://shopify/ProductVariant/1", 1]]);
    addOrder();
  });

  it("the difference is added as a Price adjustment line", async () => {
    await editOrder({ total: 12000 });
    assert.equal(shop.commits, 1);
    assert.equal(saved().total, 12000);
    assert.deepEqual(raises().map((l) => [l.title, l.unitPrice]), [["Price adjustment (COD Form)", 700]]);
    assert.deepEqual(activeLines()[0], ["gid://shopify/ProductVariant/1", 1], "the product is unchanged");
  });

  it("the window sees it apart from the products, and keeps it when nothing is typed", async () => {
    await editOrder({ total: 12000 });
    const opts = await getOrderVariantOptions({ admin, shop: SHOP, id: "o1" });
    assert.equal(opts.pricing.otherLinesTotal, 0);
    assert.equal(opts.pricing.extraCharge, 700);
    const e = estimateEditedTotal({ pricing: opts.pricing, unitPrice: 10400, quantity: 1, shipping: 900, variantChanged: false });
    assert.equal(e.full, 11300);
    assert.equal(e.suggested, 12000);
    // a new address only: the raise stays
    await editOrder({ commune: "Laghouat", deliveryType: "desk" });
    assert.equal(raises().length, 1);
    assert.equal(saved().total, 10400 + 500 + 700);
  });

  it("raised again: the earlier raise is replaced, not added to", async () => {
    await editOrder({ total: 12000 });
    await editOrder({ total: 12500 });
    assert.deepEqual(raises().map((l) => l.unitPrice), [1200]);
    assert.equal(saved().total, 12500);
  });

  it("lowered after a raise: the raise is removed and the product discounted", async () => {
    await editOrder({ total: 12000 });
    await editOrder({ total: 10000 });
    assert.equal(raises().length, 0);
    assert.equal(saved().total, 10000);
    assert.equal(shop.lines[0].cuts.reduce((sum, c) => sum + c.amount, 0), 1300);
  });

  it("a discount given earlier is replaced by the raise", async () => {
    await editOrder({ total: 10000 });
    await editOrder({ total: 11800 });
    assert.equal(shop.lines[0].cuts.length, 0);
    assert.deepEqual(raises().map((l) => l.unitPrice), [500]);
    assert.equal(saved().total, 11800);
  });
});

describe("the total to collect: refused", () => {
  beforeEach(() => {
    resetShop([["gid://shopify/ProductVariant/1", 1]]);
    addOrder();
  });

  it("more than 5 times the price (a typing mistake)", async () => {
    const res = await editOrder({ total: 11300 * 5 + 1 }, { expectError: true });
    assert.match(res.error, /can't be more than 56500/);
    assert.equal(shop.commits, 0);
    assert.equal(saved().total, 11300);
  });

  it("less than the delivery price (only the product is discounted)", async () => {
    const res = await editOrder({ total: 500 }, { expectError: true });
    assert.equal(shop.commits, 0);
    assert.ok(res.error);
    assert.equal(saved().total, 11300);
  });
});

/* -------------------------------------------------------- shared helpers */
describe("pickMainLine", () => {
  const line = (id, product, currentQuantity) => ({
    id,
    currentQuantity,
    variant: { id: `v-${id}`, product: { title: product } },
  });

  it("skips removed lines and prefers the order's product", () => {
    const lines = [
      line("a", "Loro Piana", 0), // removed by an edit
      line("b", "Chaussettes", 1), // upsell
      line("c", "Loro Piana", 1), // current main product
    ];
    assert.equal(pickMainLine(lines, "Loro Piana").id, "c");
    assert.equal(pickMainLine(lines, "Renamed product").id, "b");
    assert.equal(pickMainLine([line("a", "X", 0)], "X"), null);
  });
});

describe("shippingPriceFor", () => {
  const locations = [
    { code: 6, name: "Béjaïa", communes: ["Bejaia", "Kherrata", "Amizour"], desk: ["Bejaia", "Kherrata"] },
  ];
  const setup = (settings, rates) => ({
    configured: true,
    compiled: compileShipping({ settings, rates, locations }),
    locations,
  });
  const province = { mode: "province", homeEnabled: true, deskEnabled: true };

  it("prices home delivery and stop desk", () => {
    const s = setup(province, { 6: { home: 800, desk: 600 } });
    assert.deepEqual(shippingPriceFor(s, { wilayaCode: "6", commune: "Amizour", deliveryType: "home" }), { price: 800 });
    assert.deepEqual(shippingPriceFor(s, { wilayaCode: 6, commune: "Kherrata", deliveryType: "desk" }), { price: 600 });
  });

  it("refuses what is not offered", () => {
    const s = setup(province, { 6: { home: 800, desk: 600 } });
    assert.deepEqual(shippingPriceFor(s, { wilayaCode: 6, commune: "Amizour", deliveryType: "desk" }), { error: "desk" });
    assert.deepEqual(shippingPriceFor(s, { wilayaCode: 6, commune: "Oran", deliveryType: "home" }), { error: "area" });
    assert.deepEqual(shippingPriceFor(s, { wilayaCode: 16, commune: "", deliveryType: "home" }), { error: "area" });
  });

  it("is free when delivery is free or the app is not set up", () => {
    assert.deepEqual(
      shippingPriceFor(setup({ ...province, mode: "free" }, {}), { wilayaCode: 6, commune: "Kherrata", deliveryType: "desk" }),
      { price: 0 },
    );
    assert.deepEqual(shippingPriceFor({ configured: false }, { wilayaCode: 6, deliveryType: "home" }), { price: 0 });
  });
});

describe("estimateEditedTotal", () => {
  const pricing = { mainUnitPrice: 10400, mainDiscount: 1300, otherLinesTotal: 1500, shipping: 900, total: 11500 };

  it("keeps the earlier discount when the variant stays", () => {
    const e = estimateEditedTotal({ pricing, unitPrice: 10400, quantity: 1, shipping: 600, variantChanged: false });
    assert.deepEqual(e, { products: 10400, full: 12500, keptCut: 1300, extra: 0, suggested: 11200, min: 2100, max: 62500 });
  });

  it("drops it with a new variant (it left with the old line)", () => {
    const e = estimateEditedTotal({ pricing, unitPrice: 9000, quantity: 2, shipping: 900, variantChanged: true });
    assert.equal(e.full, 18000 + 1500 + 900);
    assert.equal(e.suggested, e.full);
  });

  it("keeps the offer discount per unit on a new variant", () => {
    const withOffer = { ...pricing, offerUnitDiscount: 1040 };
    const e = estimateEditedTotal({ pricing: withOffer, unitPrice: 9000, quantity: 2, shipping: 900, variantChanged: true });
    assert.equal(e.keptCut, 2080);
    assert.equal(e.suggested, 18000 + 1500 + 900 - 2080);
    // never more than the new products cost
    const cheap = estimateEditedTotal({ pricing: withOffer, unitPrice: 500, quantity: 1, shipping: 900, variantChanged: true });
    assert.equal(cheap.keptCut, 500);
  });

  it("explains a total that can't be used", () => {
    const e = { full: 11300, min: 900, max: 56500 };
    assert.equal(totalProblem(11300, e), "");
    assert.equal(totalProblem(900, e), "");
    assert.equal(totalProblem(12000, e), "", "a higher total is allowed");
    assert.match(totalProblem(56501, e), /more than 56500/);
    assert.match(totalProblem(899, e), /less than 900/);
    assert.match(totalProblem(null, e), /Enter/);
  });
});

describe("a new variant keeps the customer's offer discount", () => {
  // 10% code on Loro Piana 10 400: the line was created at 9 360
  const promoOrder = (offers) => {
    resetShop([["gid://shopify/ProductVariant/1", 1, 9360]]);
    addOrder({
      total: 9360 + 900,
      discount: 1040,
      attribution: JSON.stringify({ offers: { promoCode: "RAMADAN10", promoDiscount: 1040, ...offers } }),
    });
  };

  it("the same discount comes off the new variant, in Shopify and in the app", async () => {
    promoOrder({ mainUnitDiscount: 1040 });
    await editOrder({ variantId: "gid://shopify/ProductVariant/2" });
    assert.deepEqual(activeLines(), [["gid://shopify/ProductVariant/2", 1]]);
    assert.equal(currentTotal(shop), 9000 - 1040 + 900);
    assert.equal(saved().total, 9000 - 1040 + 900);
  });

  it("per unit: a bundle of 2 keeps its discount on both pieces", async () => {
    resetShop([["gid://shopify/ProductVariant/1", 2, 9360]]);
    addOrder({
      quantity: 2,
      total: 2 * 9360 + 900,
      discount: 2080,
      attribution: JSON.stringify({ offers: { tierDiscount: 2080, mainUnitDiscount: 1040 } }),
    });
    await editOrder({ variantId: "gid://shopify/ProductVariant/3" });
    assert.equal(saved().total, 2 * (9500 - 1040) + 900);
  });

  it("works when Shopify counts the cut per unit", async () => {
    promoOrder({ mainUnitDiscount: 1040 });
    shop.cutMode = "unit";
    shop.lines[0].quantity = shop.lines[0].currentQuantity = 2;
    db.codOrder[0].quantity = 2;
    await editOrder({ variantId: "gid://shopify/ProductVariant/2" });
    assert.equal(currentTotal(shop), 2 * (9000 - 1040) + 900);
  });

  it("orders placed before the unit discount was recorded: worked out from the discount", async () => {
    promoOrder({});
    await editOrder({ variantId: "gid://shopify/ProductVariant/2" });
    assert.equal(currentTotal(shop), 9000 - 1040 + 900);
  });

  it("an order without an offer has nothing to keep", async () => {
    resetShop([["gid://shopify/ProductVariant/1", 1]]);
    addOrder();
    await editOrder({ variantId: "gid://shopify/ProductVariant/2" });
    assert.equal(saved().total, 9000 + 900);
  });

  it("offerUnitDiscount: the recorded value, else the discount without the upsell's, per unit", () => {
    const offers = (o) => JSON.stringify({ offers: o });
    assert.equal(offerUnitDiscount({ attribution: offers({ mainUnitDiscount: 333.33 }), discount: 1000, quantity: 3 }), 333.33);
    assert.equal(offerUnitDiscount({ attribution: offers({ upsellDiscount: 900 }), discount: 2900, quantity: 2 }), 1000);
    assert.equal(offerUnitDiscount({ attribution: offers({ upsellDiscount: 900 }), discount: 900, quantity: 1 }), 0);
    assert.equal(offerUnitDiscount({ attribution: "", discount: 500, quantity: 1 }), 0);
  });
});

describe("editing an order keeps its details in Shopify (custom attributes)", () => {
  beforeEach(() => {
    resetShop([["gid://shopify/ProductVariant/1", 1]]);
    addOrder();
  });

  it("a new wilaya: only the address details change, the code and custom fields stay", async () => {
    await editOrder({ wilayaCode: 6, wilayaName: "Béjaïa", commune: "Kherrata", deliveryType: "desk" });
    assert.deepEqual(shop.attributes, [
      { key: "phone", value: "0781243966" },
      { key: "wilaya_code", value: "6" },
      { key: "wilaya", value: "Béjaïa" },
      { key: "commune", value: "Kherrata" },
      { key: "delivery_type", value: "desk" },
      { key: "promo_code", value: "RAMADAN10" },
      { key: "Pointure", value: "42 large" },
    ]);
  });

  it("if Shopify's attributes can't be read they are left alone, and the page says so", async () => {
    shop.attributesUnreadable = true;
    await editOrder({ commune: "Laghouat" });
    assert.ok(shop.updates.length > 0);
    assert.ok(shop.updates.every((u) => !("customAttributes" in u)), "never sends a partial list");
    assert.equal(shop.attributes.length, 7);
    assert.match(lastResult.message, /wilaya and commune details of the Shopify order could not be updated/);
  });

  it("mergeOrderAttributes: keeps the order and other keys, replaces and adds", () => {
    assert.deepEqual(
      mergeOrderAttributes(
        [{ key: "a", value: "1" }, { key: "commune", value: "X" }, { key: "b", value: 2 }],
        [{ key: "commune", value: "Y" }, { key: "phone", value: "05" }],
      ),
      [{ key: "a", value: "1" }, { key: "commune", value: "Y" }, { key: "b", value: "2" }, { key: "phone", value: "05" }],
    );
    assert.deepEqual(mergeOrderAttributes(null, [{ key: "k", value: "v" }]), [{ key: "k", value: "v" }]);
  });
});

// Editing an order's variant or quantity from the Orders page.
//
// A fake Shopify answers like the real Admin API does for order edits: a line
// removed by an edit stays in the order (quantity keeps the units it was
// ordered with, currentQuantity drops to 0), totalPriceSet still counts it,
// and currentTotalPriceSet does not. A fake Prisma client is installed before
// the app modules load, so no database and no network are used.
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

/* ------------------------------------------------------------ fake Prisma */
const db = { codOrder: [] };
const matches = (row, where = {}) =>
  Object.entries(where).every(([key, cond]) => row[key] === cond);
const codOrder = {
  findFirst: async ({ where } = {}) =>
    db.codOrder.find((r) => matches(r, where)) || null,
  update: async ({ where, data }) => {
    const row = db.codOrder.find((r) => matches(r, where));
    Object.assign(row, data);
    return row;
  },
};
globalThis.prismaGlobal = new Proxy({}, {
  get: (_t, name) => (String(name) === "codOrder" ? codOrder : {}),
});

const { getOrderVariantOptions, pickMainLine, updateShopifyAndCodOrder } =
  await import("../app/models/order.server.js");

/* ------------------------------------------------------- fake Shopify API */
const VARIANTS = {
  "gid://shopify/ProductVariant/1": { title: "Marron kaki / 41", price: 10400, product: "Loro Piana" },
  "gid://shopify/ProductVariant/2": { title: "Noir / 42", price: 9000, product: "Loro Piana" },
  "gid://shopify/ProductVariant/3": { title: "Blanc / 43", price: 9500, product: "Loro Piana" },
  "gid://shopify/ProductVariant/9": { title: "Default Title", price: 1500, product: "Chaussettes" },
};
const SHIPPING = 900;

let shop; // the Shopify order
let nextLine;

function resetShop(lines) {
  nextLine = 1;
  shop = {
    id: "gid://shopify/Order/500",
    lines: lines.map(([variantId, qty]) => ({
      id: `gid://shopify/LineItem/${nextLine++}`,
      variantId,
      quantity: qty,
      currentQuantity: qty,
    })),
    edit: null,
  };
}

const money = (n) => ({ shopMoney: { amount: n.toFixed(2) } });
const totals = () => ({
  // before removals: removed lines still count (what doubled the total)
  totalPriceSet: money(
    shop.lines.reduce((s, l) => s + l.quantity * VARIANTS[l.variantId].price, 0) + SHIPPING,
  ),
  currentTotalPriceSet: money(
    shop.lines.reduce((s, l) => s + l.currentQuantity * VARIANTS[l.variantId].price, 0) + SHIPPING,
  ),
});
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
  async graphql(query, { variables } = {}) {
    const op = /(?:query|mutation)\s+(\w+)/.exec(query)[1];
    const reply = (data) => ({ json: async () => ({ data }) });

    if (op === "CodOrderLineVariants") {
      return reply({
        order: {
          lineItems: {
            nodes: shop.lines.map((l) => ({
              id: l.id,
              quantity: l.quantity,
              currentQuantity: l.currentQuantity,
              variant: variantNode(l.variantId),
            })),
          },
        },
      });
    }
    if (op === "CodOrderEditBegin") {
      shop.edit = { setQty: {}, added: [] };
      return reply({
        orderEditBegin: {
          calculatedOrder: {
            id: "gid://shopify/CalculatedOrder/1",
            // a calculated order shows each line with its current units
            lineItems: {
              nodes: shop.lines.map((l) => ({
                id: l.id,
                quantity: l.currentQuantity,
                variant: { id: l.variantId, product: { title: VARIANTS[l.variantId].product } },
              })),
            },
          },
          userErrors: [],
        },
      });
    }
    if (op === "CodOrderEditRemove" || op === "CodOrderEditQty") {
      const quantity = op === "CodOrderEditRemove" ? 0 : variables.quantity;
      shop.edit.setQty[variables.lineItemId] = quantity;
      return reply({ orderEditSetQuantity: { userErrors: [] } });
    }
    if (op === "CodOrderEditAdd") {
      shop.edit.added.push([variables.variantId, variables.quantity]);
      return reply({ orderEditAddVariant: { userErrors: [] } });
    }
    if (op === "CodOrderEditCommit") {
      for (const line of shop.lines) {
        if (line.id in shop.edit.setQty) {
          const q = shop.edit.setQty[line.id];
          // an increase adds ordered units; a decrease only removes current ones
          if (q > line.quantity) line.quantity = q;
          line.currentQuantity = q;
        }
      }
      for (const [variantId, qty] of shop.edit.added) {
        shop.lines.push({
          id: `gid://shopify/LineItem/${nextLine++}`,
          variantId,
          quantity: qty,
          currentQuantity: qty,
        });
      }
      shop.edit = null;
      return reply({
        orderEditCommit: { order: { id: shop.id, ...totals() }, userErrors: [] },
      });
    }
    if (op === "CodOrderUpdate") {
      return reply({
        orderUpdate: { order: { id: shop.id, ...totals() }, userErrors: [] },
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
      shop: "test.myshopify.com",
      shopifyOrderId: shop.id,
      orderName: "#1116",
      customerName: "test",
      phone: "0789654325",
      wilayaCode: 3,
      wilayaName: "Laghouat",
      commune: "Ain Sidi Ali",
      address: "",
      productTitle: "Loro Piana",
      variantTitle: "Marron kaki / 41",
      quantity: 1,
      deliveryType: "home",
      shipping: SHIPPING,
      total: 11300,
      note: "",
      trackingNumber: "",
      ...fields,
    },
  ];
}

// what the Edit window sends: it first loads the variant options
async function editOrder({ variantId, quantity }) {
  const opts = await getOrderVariantOptions({
    admin,
    shop: "test.myshopify.com",
    id: "o1",
  });
  assert.equal(opts.ok, true, opts.error);
  const order = db.codOrder[0];
  const res = await updateShopifyAndCodOrder({
    admin,
    shop: "test.myshopify.com",
    id: "o1",
    input: {
      customerName: order.customerName,
      phone: order.phone,
      wilayaCode: String(order.wilayaCode),
      wilayaName: order.wilayaName,
      commune: order.commune,
      address: order.address,
      deliveryType: order.deliveryType,
      note: order.note,
      variantId: variantId || opts.currentVariantId,
      originalVariantId: opts.currentVariantId,
      variantTitle: VARIANTS[variantId || opts.currentVariantId].title,
      quantity: String(quantity ?? opts.currentQuantity),
      originalQuantity: String(opts.currentQuantity),
    },
  });
  assert.equal(res.ok, true, res.error);
  return opts;
}

const activeLines = () =>
  shop.lines
    .filter((l) => l.currentQuantity > 0)
    .map((l) => [l.variantId, l.currentQuantity]);

/* -------------------------------------------------------------------- tests */
describe("editing an order's variant", () => {
  beforeEach(() => {
    resetShop([["gid://shopify/ProductVariant/1", 1]]);
    addOrder();
  });

  it("keeps the right total after changing the variant (no doubled price)", async () => {
    await editOrder({ variantId: "gid://shopify/ProductVariant/2" });

    assert.deepEqual(activeLines(), [["gid://shopify/ProductVariant/2", 1]]);
    // 9 000 for the new variant + 900 shipping, not 10 400 + 9 000 + 900
    assert.equal(db.codOrder[0].total, 9900);
    assert.equal(db.codOrder[0].variantTitle, "Noir / 42");
  });

  it("changes the variant a second time without leaving two products", async () => {
    await editOrder({ variantId: "gid://shopify/ProductVariant/2" });
    const opts = await editOrder({ variantId: "gid://shopify/ProductVariant/3" });

    // the form showed the current variant, not the removed one
    assert.equal(opts.currentVariantId, "gid://shopify/ProductVariant/2");
    assert.deepEqual(activeLines(), [["gid://shopify/ProductVariant/3", 1]]);
    assert.equal(db.codOrder[0].total, 9500 + SHIPPING);
  });

  it("lowers the total when the quantity goes down", async () => {
    resetShop([["gid://shopify/ProductVariant/1", 2]]);
    addOrder({ quantity: 2, total: 2 * 10400 + SHIPPING });

    await editOrder({ quantity: 1 });

    assert.deepEqual(activeLines(), [["gid://shopify/ProductVariant/1", 1]]);
    assert.equal(db.codOrder[0].total, 10400 + SHIPPING);
    assert.equal(db.codOrder[0].quantity, 1);
  });

  it("edits the main product, never the upsell line", async () => {
    resetShop([
      ["gid://shopify/ProductVariant/1", 1],
      ["gid://shopify/ProductVariant/9", 1],
    ]);
    addOrder({ total: 10400 + 1500 + SHIPPING, upsellTitle: "Chaussettes" });

    await editOrder({ variantId: "gid://shopify/ProductVariant/2" });
    // the new main line now comes after the upsell: a second edit must still
    // pick the main product
    const opts = await editOrder({ variantId: "gid://shopify/ProductVariant/3" });

    assert.equal(opts.currentVariantId, "gid://shopify/ProductVariant/2");
    assert.deepEqual(activeLines(), [
      ["gid://shopify/ProductVariant/9", 1],
      ["gid://shopify/ProductVariant/3", 1],
    ]);
    assert.equal(db.codOrder[0].total, 9500 + 1500 + SHIPPING);
  });

  it("saving the order again repairs a total that was doubled before", async () => {
    // what the old code stored after one variant change
    resetShop([["gid://shopify/ProductVariant/1", 1]]);
    shop.lines[0].currentQuantity = 0;
    shop.lines.push({
      id: "gid://shopify/LineItem/99",
      variantId: "gid://shopify/ProductVariant/2",
      quantity: 1,
      currentQuantity: 1,
    });
    addOrder({ total: 10400 + 9000 + SHIPPING, variantTitle: "Noir / 42" });

    await editOrder({}); // no change, just Save

    assert.equal(db.codOrder[0].total, 9000 + SHIPPING);
  });
});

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

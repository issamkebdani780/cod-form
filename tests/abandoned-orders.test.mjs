// Abandoned orders: the customer typed a complete phone number in the COD form
// but did not order. The form saves what was typed (/apps/cod/abandoned); the
// merchant sees it on the Orders page, can create the order, or delete it.
// A fake Prisma client and a fake Shopify are used: no database, no network.
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

/* ------------------------------------------------------------ fake Prisma */
const SHOP = "test.myshopify.com";
let db;
let seq = 0;
function resetDb() {
  db = {
    codOrder: [],
    blocked: [],
    offerSettings: [],
    shippingSettings: [{ shop: SHOP, mode: "province", homeEnabled: true, deskEnabled: true }],
    shippingRate: [
      { shop: SHOP, wilayaCode: 3, homePrice: 900, deskPrice: 500 },
      { shop: SHOP, wilayaCode: 6, homePrice: 800, deskPrice: 600 },
    ],
  };
}
resetDb();

const holds = (value, cond) => {
  if (cond && typeof cond === "object" && !(cond instanceof Date)) {
    if ("not" in cond) return value !== cond.not;
    if ("notIn" in cond) return !cond.notIn.includes(value);
    if ("in" in cond) return cond.in.includes(value);
    if ("gte" in cond) return value >= cond.gte;
    if ("lt" in cond) return value < cond.lt;
    if ("contains" in cond) return String(value).includes(cond.contains);
  }
  return value === cond;
};
const matches = (row, where = {}) =>
  Object.entries(where).every(([key, cond]) =>
    key === "OR" ? cond.some((w) => matches(row, w)) : holds(row[key], cond),
  );
const newest = (rows) => [...rows].sort((a, b) => b.createdAt - a.createdAt);
const table = (name) => ({
  findFirst: async ({ where, orderBy } = {}) => {
    const rows = (db[name] || []).filter((r) => matches(r, where));
    return (orderBy ? newest(rows) : rows)[0] || null;
  },
  findUnique: async ({ where } = {}) =>
    (db[name] || []).find((r) => matches(r, where)) || null,
  findMany: async ({ where } = {}) =>
    newest((db[name] || []).filter((r) => matches(r, where))),
  count: async ({ where } = {}) =>
    (db[name] || []).filter((r) => matches(r, where)).length,
  groupBy: async ({ where }) => {
    const counts = {};
    for (const r of (db[name] || []).filter((row) => matches(row, where))) {
      counts[r.status] = (counts[r.status] || 0) + 1;
    }
    return Object.entries(counts).map(([status, n]) => ({ status, _count: { _all: n } }));
  },
  create: async ({ data }) => {
    const row = {
      id: `${name}_${++seq}`,
      status: "new",
      createdAt: new Date(Date.now() + seq),
      trackingNumber: "",
      ...data,
    };
    (db[name] ||= []).push(row);
    return row;
  },
  update: async ({ where, data }) => {
    const row = db[name].find((r) => matches(r, where));
    Object.assign(row, data);
    return row;
  },
  delete: async ({ where }) => {
    db[name] = db[name].filter((r) => !matches(r, where));
  },
  deleteMany: async ({ where }) => {
    const before = (db[name] || []).length;
    db[name] = (db[name] || []).filter((r) => !matches(r, where));
    return { count: before - db[name].length };
  },
});
globalThis.prismaGlobal = new Proxy({}, { get: (_t, name) => table(String(name)) });

const { createCodOrder, listOrders, updateOrderStatus, updateShopifyAndCodOrder, OrderError } =
  await import("../app/models/order.server.js");
const { saveAbandonedOrder, recoverAbandonedOrder } = await import(
  "../app/models/abandoned.server.js"
);
const { toOrderView } = await import("../app/lib/orders.js");

/* ----------------------------------------------------------- fake Shopify */
const VARIANTS = {
  61: { title: "41", price: 3900, product: 7, productTitle: "Sneakers", available: true },
  42: { title: "42", price: 4500, product: 9, productTitle: "Derby", available: true },
};
let created; // the orders created in Shopify
const reply = (data) => ({ json: async () => ({ data }) });
const admin = {
  graphql: async (query, { variables } = {}) => {
    const op = /(?:query|mutation)\s+(\w+)/.exec(query)[1];
    const id = String(variables?.id || "").replace(/\D/g, "");
    const v = VARIANTS[id];
    switch (op) {
      case "CodDraftVariant":
      case "CodVariant":
        return reply({
          productVariant: v && {
            id: variables.id,
            title: v.title,
            price: String(v.price),
            availableForSale: v.available,
            product: { id: `gid://shopify/Product/${v.product}`, title: v.productTitle },
          },
          shop: { currencyCode: "DZD" },
        });
      case "CodUpsellVariant":
        return reply({
          productVariant: v && {
            id: variables.id,
            title: v.title,
            price: String(v.price),
            availableForSale: v.available,
            product: { title: v.productTitle },
          },
        });
      case "CodCreateOrder": {
        const order = variables.order;
        created.push(order);
        const lines = order.lineItems.reduce(
          (sum, li) =>
            sum +
            li.quantity *
              (li.priceSet
                ? Number(li.priceSet.shopMoney.amount)
                : VARIANTS[li.variantId.replace(/\D/g, "")].price),
          0,
        );
        const ship = Number(order.shippingLines[0].priceSet.shopMoney.amount);
        return reply({
          orderCreate: {
            order: {
              id: `gid://shopify/Order/${500 + created.length}`,
              name: `#${2000 + created.length}`,
              totalPriceSet: { shopMoney: { amount: String(lines + ship) } },
            },
            userErrors: [],
          },
        });
      }
    }
    throw new Error(`unexpected Shopify call ${op}`);
  },
};

/* --------------------------------------------------------------- helpers */
const form = (patch = {}) => ({
  draftId: "cod_draft_0001",
  productId: "7",
  variantId: "61",
  quantity: 1,
  name: "Amine",
  phone: "0550123456",
  wilayaCode: 3,
  wilayaName: "Laghouat",
  commune: "Ain Sidi Ali",
  deliveryType: "home",
  upsellAccepted: false,
  promoCode: "",
  customFields: [],
  attribution: { fbp: "fb.1.1", sourceUrl: "https://shop/products/sneakers" },
  ...patch,
});
const save = (patch, extra = {}) =>
  saveAbandonedOrder({ admin, shop: SHOP, input: form(patch), ip: "1.2.3.4", ...extra });
const abandoned = () => db.codOrder.filter((o) => o.status === "abandoned");
const setOffers = ({ tiers = null, promos = [], upsell = null } = {}) => {
  db.offerSettings = [
    {
      shop: SHOP,
      quantityOffersJson: JSON.stringify(tiers ? { enabled: true, tiers } : { enabled: false, tiers: [] }),
      upsellJson: JSON.stringify(upsell || { enabled: false }),
      promoCodesJson: JSON.stringify({ enabled: promos.length > 0, codes: promos }),
    },
  ];
};
const PROMO10 = { id: "p1", code: "RAMADAN10", type: "percent", value: 10, minSubtotal: 0, enabled: true };
const UPSELL = {
  enabled: true,
  productTitle: "Derby",
  discountType: "percent",
  discountValue: 20,
  variantId: "gid://shopify/ProductVariant/42",
  variants: [{ id: "gid://shopify/ProductVariant/42", title: "42", price: 4500 }],
};

beforeEach(() => {
  resetDb();
  created = [];
  VARIANTS[42].available = true;
});

/* ----------------------------------------------------------------- tests */
describe("saving an abandoned order", () => {
  it("a complete phone number: saved as Abandoned, nothing in Shopify", async () => {
    const res = await save();
    assert.equal(res.saved, true);
    assert.equal(created.length, 0, "no Shopify order");
    const [row] = abandoned();
    assert.equal(row.phone, "0550123456");
    assert.equal(row.customerName, "Amine");
    assert.equal(row.shopifyOrderId, "");
    assert.equal(row.productTitle, "Sneakers");
    assert.equal(row.variantTitle, "41");
    assert.equal(row.shipping, 900);
    assert.equal(row.total, 3900 + 900);
    assert.equal(toOrderView(row).orderName, "Abandoned cart");
  });

  it("the customer's later changes update the same abandoned order", async () => {
    await save();
    await save({ quantity: 2, deliveryType: "desk", name: "Amine B" });
    // a typo in the number, corrected: same form, still one order
    await save({ phone: "0550123457" });
    assert.equal(abandoned().length, 1);
    const [row] = abandoned();
    assert.equal(row.phone, "0550123457");
    assert.equal(row.quantity, 1);
  });

  it("the same phone from another visit updates it too", async () => {
    await save();
    await save({ draftId: "cod_draft_0002", quantity: 3 });
    assert.equal(abandoned().length, 1);
    assert.equal(abandoned()[0].quantity, 3);
  });

  it("prices like the order would: bundle, promo code, upsell, stop desk", async () => {
    setOffers({ promos: [PROMO10], upsell: UPSELL });
    await save({ promoCode: "ramadan10", upsellAccepted: true, upsellVariantId: "42", deliveryType: "desk" });
    const [row] = abandoned();
    // 3900 + upsell 3600, 10% off 7500 = 750, stop desk 500
    assert.equal(row.total, 3900 + 3600 - 750 + 500);
    assert.equal(row.upsellTitle, "Derby (42)");
    assert.equal(toOrderView(row).offerMeta.promoCode, "RAMADAN10");
  });

  it("an incomplete phone number is refused", async () => {
    await assert.rejects(save({ phone: "055012" }), (e) => e instanceof OrderError && e.code === "phone");
    assert.equal(abandoned().length, 0);
  });

  it("a blocked phone or IP is never kept", async () => {
    db.blocked.push({ shop: SHOP, type: "phone", value: "0550123456" });
    assert.equal((await save()).saved, false);
    db.blocked = [{ shop: SHOP, type: "ip", value: "1.2.3.4" }];
    assert.equal((await save()).saved, false);
    assert.equal(abandoned().length, 0);
  });

  it("a customer who just ordered is not abandoned (a late save is ignored)", async () => {
    await createCodOrder({ admin, shop: SHOP, input: form(), ip: "1.2.3.4" });
    assert.equal((await save()).saved, false);
    assert.equal(abandoned().length, 0);
  });

  it("abandoned orders older than 30 days are deleted", async () => {
    await save();
    abandoned()[0].createdAt = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000);
    abandoned()[0].phone = "0771000000";
    await save({ draftId: "cod_draft_0005", phone: "0661000000" });
    assert.deepEqual(abandoned().map((o) => o.phone), ["0661000000"]);
  });

  it("a product that is not the page's is refused", async () => {
    await assert.rejects(save({ productId: "8" }), (e) => e.code === "product");
  });
});

describe("ordering after all", () => {
  it("the order removes the abandoned one, and is not refused as a duplicate", async () => {
    await save();
    await createCodOrder({ admin, shop: SHOP, input: form(), ip: "1.2.3.4" });
    assert.equal(created.length, 1);
    assert.equal(abandoned().length, 0);
    assert.equal(db.codOrder.length, 1);
    assert.equal(db.codOrder[0].status, "new");
  });

  it("the form's draft id removes it even if the phone number changed", async () => {
    await save({ phone: "0550123456" });
    await createCodOrder({ admin, shop: SHOP, input: form({ phone: "0661223344" }), ip: "1.2.3.4" });
    assert.equal(abandoned().length, 0);
  });
});

describe("the Orders page", () => {
  it("All shows the orders placed; Abandoned has its own tab and count", async () => {
    await save();
    await save({ draftId: "cod_draft_0009", phone: "0771122334" });
    await createCodOrder({ admin, shop: SHOP, input: form({ phone: "0661223344", draftId: "" }), ip: "1.2.3.4" });

    const all = await listOrders({ shop: SHOP });
    assert.deepEqual(all.orders.map((o) => o.status), ["new"]);
    assert.equal(all.statusCounts.all, 1);
    assert.equal(all.statusCounts.abandoned, 2);

    const tab = await listOrders({ shop: SHOP, status: "abandoned" });
    assert.equal(tab.orders.length, 2);
  });

  it("an abandoned order can't be confirmed or edited (it is not in Shopify)", async () => {
    await save();
    const [row] = abandoned();
    await assert.rejects(
      updateOrderStatus({ shop: SHOP, id: row.id, status: "confirmed" }),
      /create the order first/,
    );
    const edit = await updateShopifyAndCodOrder({ admin, shop: SHOP, id: row.id, input: {} });
    assert.equal(edit.ok, false);
    assert.match(edit.error, /create the order first/);
  });
});

describe("Create order (the merchant called the customer)", () => {
  it("creates the Shopify order with what the customer chose and removes the abandoned one", async () => {
    setOffers({ promos: [PROMO10] });
    await save({ quantity: 2, promoCode: "RAMADAN10", customFields: [{ id: "custom", label: "Pointure", value: "42" }] });
    const [row] = abandoned();
    const res = await recoverAbandonedOrder({ admin, shop: SHOP, id: row.id });
    assert.equal(res.ok, true, res.error);
    assert.match(res.message, /created in Shopify/);
    assert.equal(created.length, 1);
    const order = created[0];
    assert.equal(order.lineItems[0].quantity, 2);
    assert.ok(order.customAttributes.some((a) => a.key === "promo_code" && a.value === "RAMADAN10"));
    assert.ok(order.customAttributes.some((a) => a.key === "Pointure" && a.value === "42"));
    assert.equal(abandoned().length, 0);
    assert.equal(db.codOrder.length, 1);
    assert.equal(db.codOrder[0].total, 2 * 3900 - 780 + 900);
  });

  it("a field the customer had not filled in yet does not stop it", async () => {
    await save({ name: "", commune: "" });
    const res = await recoverAbandonedOrder({ admin, shop: SHOP, id: abandoned()[0].id });
    assert.equal(res.ok, true, res.error);
    assert.equal(db.codOrder[0].customerName, "COD Customer");
  });

  it("an upsell that sold out is left out, and the merchant is told", async () => {
    setOffers({ upsell: UPSELL });
    await save({ upsellAccepted: true, upsellVariantId: "42" });
    VARIANTS[42].available = false;
    const res = await recoverAbandonedOrder({ admin, shop: SHOP, id: abandoned()[0].id });
    assert.equal(res.ok, true, res.error);
    assert.match(res.message, /without the upsell/);
    assert.equal(created[0].lineItems.length, 1);
  });

  it("explains why it can't: product sold out", async () => {
    await save();
    VARIANTS[61].available = false;
    try {
      const res = await recoverAbandonedOrder({ admin, shop: SHOP, id: abandoned()[0].id });
      assert.equal(res.ok, false);
      assert.match(res.error, /sold out/);
      assert.equal(abandoned().length, 1, "kept to try again");
    } finally {
      VARIANTS[61].available = true;
    }
  });

  it("only abandoned orders can be created this way", async () => {
    await createCodOrder({ admin, shop: SHOP, input: form(), ip: "1.2.3.4" });
    const res = await recoverAbandonedOrder({ admin, shop: SHOP, id: db.codOrder[0].id });
    assert.equal(res.ok, false);
    assert.equal(created.length, 1);
  });
});

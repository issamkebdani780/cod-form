// Tests for the fixes from the verification pass: duplicate-submit lock,
// phone retry, shared-IP block guard, and keeping the upsell price live.
// A fake Prisma client is installed before the app modules load (db.server
// reuses global.prismaGlobal), so no database is needed.
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

const overrides = {};
const calls = [];

function model(name) {
  const defaults = {
    findFirst: async () => null,
    findUnique: async () => null,
    findMany: async () => [],
    count: async () => 0,
    create: async ({ data }) => ({ id: `${name}_1`, ...data }),
    update: async ({ data }) => ({ id: `${name}_1`, ...data }),
    upsert: async ({ create }) => ({ id: `${name}_1`, ...create }),
    deleteMany: async () => ({ count: 0 }),
  };
  return new Proxy(
    {},
    {
      get(_target, method) {
        return (...args) => {
          calls.push({ model: name, method, args });
          const fn = overrides[name]?.[method] || defaults[method];
          return fn(...args);
        };
      },
    },
  );
}

globalThis.prismaGlobal = new Proxy({}, { get: (_t, name) => model(String(name)) });

const { createCodOrder, listOrders } = await import("../app/models/order.server.js");
const { addBlocked, BlockedError } = await import("../app/models/blocked.server.js");
const {
  parcelChangesFor,
  labelPrintedFromCarrier,
  markShopifyOrderPaid,
} = await import(
  "../app/models/carrierOrders.server.js"
);
const { normalizeOffers, syncUpsellPriceFromProduct, toPublicOffers, withLiveUpsellPrice } = await import(
  "../app/models/offers.server.js"
);

function reset() {
  for (const key of Object.keys(overrides)) delete overrides[key];
  calls.length = 0;
}

const VARIANT = {
  id: "gid://shopify/ProductVariant/2",
  title: "Default Title",
  price: "1000.00",
  availableForSale: true,
  product: { id: "gid://shopify/Product/1", title: "Shoes" },
};

const baseInput = {
  name: "Amine Test",
  phone: "0550123456",
  wilayaCode: 16,
  wilayaName: "Alger",
  commune: "Alger Centre",
  productId: "1",
  variantId: "2",
  quantity: 1,
};

// a fake Admin API client: answers the variant query, and runs `onCreate`
// for every orderCreate mutation
function fakeAdmin(onCreate) {
  const created = [];
  return {
    created,
    graphql: async (query, { variables } = {}) => {
      if (query.includes("CodVariant")) {
        return { json: async () => ({ data: { productVariant: VARIANT, shop: { currencyCode: "DZD" } } }) };
      }
      if (query.includes("CodCreateOrder")) {
        created.push(variables.order);
        return { json: async () => onCreate(variables.order, created.length) };
      }
      throw new Error(`unexpected query: ${query.slice(0, 60)}`);
    },
  };
}

const okOrder = {
  data: {
    orderCreate: {
      order: { id: "gid://shopify/Order/9", name: "#1001", totalPriceSet: { shopMoney: { amount: "1000.0" } } },
      userErrors: [],
    },
  },
};

const phoneError = {
  data: { orderCreate: { order: null, userErrors: [{ field: ["phone"], message: "Phone is invalid" }] } },
};

describe("createCodOrder: double-submit lock", () => {
  beforeEach(reset);

  it("rejects a second order from the same phone while the first is still being created", async () => {
    let release;
    const gate = new Promise((resolve) => (release = resolve));
    overrides.formTemplate = { findFirst: () => gate.then(() => null) };

    const admin = fakeAdmin(() => okOrder);
    const first = createCodOrder({ admin, shop: "s.myshopify.com", input: baseInput, ip: null });
    await assert.rejects(
      createCodOrder({ admin, shop: "s.myshopify.com", input: baseInput, ip: null }),
      (err) => err.code === "duplicate",
    );
    release();
    const result = await first;
    assert.equal(result.orderName, "#1001");
    assert.equal(admin.created.length, 1);
  });

  it("frees the phone again once the order is done, even after a failure", async () => {
    const failing = fakeAdmin(() => ({ data: { orderCreate: { order: null, userErrors: [{ message: "boom" }] } } }));
    await assert.rejects(
      createCodOrder({ admin: failing, shop: "s.myshopify.com", input: baseInput, ip: null }),
      (err) => err.code === "shopify",
    );
    const admin = fakeAdmin(() => okOrder);
    const result = await createCodOrder({ admin, shop: "s.myshopify.com", input: baseInput, ip: null });
    assert.equal(result.orderName, "#1001");
  });
});

describe("createCodOrder: phone rejected by Shopify", () => {
  beforeEach(reset);

  it("retries without the order phone, then without the address phone", async () => {
    const admin = fakeAdmin((_order, attempt) => (attempt < 3 ? phoneError : okOrder));
    const result = await createCodOrder({ admin, shop: "s.myshopify.com", input: baseInput, ip: null });

    assert.equal(result.orderName, "#1001");
    assert.equal(admin.created.length, 3);
    assert.equal(admin.created[0].phone, "+213550123456");
    assert.equal(admin.created[1].phone, undefined);
    assert.equal(admin.created[1].shippingAddress.phone, "+213550123456");
    assert.equal(admin.created[2].shippingAddress.phone, undefined);
    // the phone is still kept on the order
    assert.ok(admin.created[2].customAttributes.some((a) => a.key === "phone" && a.value === "0550123456"));
  });

  it("stops after the first retry when it succeeds", async () => {
    const admin = fakeAdmin((_order, attempt) => (attempt < 2 ? phoneError : okOrder));
    await createCodOrder({ admin, shop: "s.myshopify.com", input: baseInput, ip: null });
    assert.equal(admin.created.length, 2);
    assert.equal(admin.created[1].shippingAddress.phone, "+213550123456");
  });
});

describe("addBlocked: shared IP guard", () => {
  beforeEach(reset);

  const ordersFromIp = (phones) =>
    phones.map((phone) => ({ phone }));

  it("refuses to block an IP used by many different customers", async () => {
    overrides.codOrder = {
      findMany: async () =>
        ordersFromIp(["0550000001", "0550000002", "0550000003", "0550000004", "0550000005"]),
    };
    await assert.rejects(
      addBlocked({ shop: "s.myshopify.com", type: "ip", value: "41.100.1.1" }),
      (err) => err instanceof BlockedError && /shared by 5/.test(err.message),
    );
    assert.ok(!calls.some((c) => c.model === "blocked" && c.method === "upsert"));
  });

  it("blocks an IP used by a single customer", async () => {
    overrides.codOrder = {
      findMany: async () => ordersFromIp(["0550000001", "0550000001", "0550000001"]),
    };
    const entry = await addBlocked({ shop: "s.myshopify.com", type: "ip", value: "41.100.1.1" });
    assert.equal(entry.value, "41.100.1.1");
    const query = calls.find((c) => c.model === "codOrder" && c.method === "findMany").args[0];
    assert.equal(query.where.attribution.contains, '"ip":"41.100.1.1"');
  });
});

describe("upsell price stays equal to the live Shopify price", () => {
  beforeEach(reset);

  const savedUpsell = {
    enabled: true,
    variantId: "gid://shopify/ProductVariant/77",
    originalPrice: 1500,
  };

  it("reads the live price when the offers are saved", async () => {
    const admin = {
      graphql: async (_q, { variables }) => {
        assert.deepEqual(variables.ids, ["gid://shopify/ProductVariant/77"]);
        return {
          json: async () => ({
            data: { nodes: [{ id: "gid://shopify/ProductVariant/77", price: "1890.00" }] },
          }),
        };
      },
    };
    const payload = await withLiveUpsellPrice(admin, { upsell: { ...savedUpsell } });
    assert.equal(payload.upsell.originalPrice, 1890);
  });

  it("updates the stored price from products/update when the upsell variant changed price", async () => {
    overrides.offerSettings = {
      findUnique: async () => ({
        quantityOffersJson: "{}",
        upsellJson: JSON.stringify(savedUpsell),
        promoCodesJson: "{}",
      }),
    };
    const updated = await syncUpsellPriceFromProduct("s.myshopify.com", {
      variants: [
        { admin_graphql_api_id: "gid://shopify/ProductVariant/76", price: "10.00" },
        { admin_graphql_api_id: "gid://shopify/ProductVariant/77", price: "1700.00" },
      ],
    });
    assert.equal(updated.upsell.originalPrice, 1700);
    const saved = calls.find((c) => c.model === "offerSettings" && c.method === "upsert");
    assert.equal(JSON.parse(saved.args[0].update.upsellJson).originalPrice, 1700);
  });

  it("does nothing for other products or an unchanged price", async () => {
    overrides.offerSettings = {
      findUnique: async () => ({
        quantityOffersJson: "{}",
        upsellJson: JSON.stringify(savedUpsell),
        promoCodesJson: "{}",
      }),
    };
    assert.equal(
      await syncUpsellPriceFromProduct("s.myshopify.com", {
        variants: [{ admin_graphql_api_id: "gid://shopify/ProductVariant/5", price: "1.00" }],
      }),
      null,
    );
    assert.equal(
      await syncUpsellPriceFromProduct("s.myshopify.com", {
        variants: [{ admin_graphql_api_id: "gid://shopify/ProductVariant/77", price: "1500.00" }],
      }),
      null,
    );
    assert.ok(!calls.some((c) => c.method === "upsert"));
  });

  it("saving also refreshes the product details the storefront needs (handle, titles, image)", async () => {
    const admin = {
      graphql: async () => ({
        json: async () => ({
          data: {
            nodes: [
              {
                id: "gid://shopify/ProductVariant/77",
                title: "Red",
                price: "1890.00",
                image: null,
                product: { id: "gid://shopify/Product/7", title: "Socks", handle: "socks", featuredImage: { url: "https://cdn/x.jpg" } },
              },
            ],
          },
        }),
      }),
    };
    const { upsell } = await withLiveUpsellPrice(admin, { upsell: { ...savedUpsell, productTitle: "old" } });
    assert.deepEqual(
      [upsell.productHandle, upsell.productTitle, upsell.variantTitle, upsell.productId, upsell.imageUrl],
      ["socks", "Socks", "Red", "gid://shopify/Product/7", "https://cdn/x.jpg"],
    );
  });

  it("products/update keeps the stored handle in sync even when the price is unchanged", async () => {
    overrides.offerSettings = {
      findUnique: async () => ({
        quantityOffersJson: "{}",
        upsellJson: JSON.stringify({ ...savedUpsell, productHandle: "old-handle" }),
        promoCodesJson: "{}",
      }),
    };
    const updated = await syncUpsellPriceFromProduct("s.myshopify.com", {
      handle: "new-handle",
      variants: [{ admin_graphql_api_id: "gid://shopify/ProductVariant/77", price: "1500.00" }],
    });
    assert.equal(updated.upsell.productHandle, "new-handle");
    assert.equal(updated.upsell.originalPrice, 1500);
  });
});

describe("createCodOrder: an accepted upsell is never dropped silently", () => {
  beforeEach(reset);

  const upsellOffers = (upsell) => ({
    findUnique: async () => ({
      quantityOffersJson: "{}",
      promoCodesJson: "{}",
      upsellJson: JSON.stringify({ variantId: "gid://shopify/ProductVariant/77", originalPrice: 1500, ...upsell }),
    }),
  });

  function adminWithUpsell(upsellVariant) {
    const base = fakeAdmin(() => okOrder);
    return {
      created: base.created,
      graphql: async (query, opts) => {
        if (query.includes("CodUpsellVariant")) {
          return { json: async () => ({ data: { productVariant: upsellVariant } }) };
        }
        return base.graphql(query, opts);
      },
    };
  }

  it("refuses the order when the upsell variant is sold out", async () => {
    overrides.offerSettings = upsellOffers({ enabled: true });
    const admin = adminWithUpsell({ id: "gid://shopify/ProductVariant/77", title: "Default Title", price: "1500.00", availableForSale: false, product: { title: "Socks" } });
    await assert.rejects(
      createCodOrder({ admin, shop: "s.myshopify.com", input: { ...baseInput, upsellAccepted: true }, ip: null }),
      (err) => err.code === "upsell",
    );
    assert.equal(admin.created.length, 0);
  });

  it("refuses the order when the upsell product was deleted or the offer turned off", async () => {
    overrides.offerSettings = upsellOffers({ enabled: true });
    await assert.rejects(
      createCodOrder({ admin: adminWithUpsell(null), shop: "s.myshopify.com", input: { ...baseInput, upsellAccepted: true }, ip: null }),
      (err) => err.code === "upsell",
    );
    overrides.offerSettings = upsellOffers({ enabled: false });
    await assert.rejects(
      createCodOrder({ admin: adminWithUpsell(null), shop: "s.myshopify.com", input: { ...baseInput, upsellAccepted: true }, ip: null }),
      (err) => err.code === "upsell",
    );
  });

  it("adds the upsell line when it is available, and ignores it when not accepted", async () => {
    overrides.offerSettings = upsellOffers({ enabled: true, discountType: "percent", discountValue: 20 });
    const live = { id: "gid://shopify/ProductVariant/77", title: "Default Title", price: "1500.00", availableForSale: true, product: { title: "Socks" } };
    let admin = adminWithUpsell(live);
    await createCodOrder({ admin, shop: "s.myshopify.com", input: { ...baseInput, upsellAccepted: true }, ip: null });
    assert.equal(admin.created[0].lineItems.length, 2);
    assert.equal(admin.created[0].lineItems[1].priceSet.shopMoney.amount, "1200.00");
    admin = adminWithUpsell(live);
    await createCodOrder({ admin, shop: "s.myshopify.com", input: { ...baseInput, phone: "0550123457" }, ip: null });
    assert.equal(admin.created[0].lineItems.length, 1);
  });
});

describe("upsell with several variants (sizes, colors…)", () => {
  beforeEach(reset);

  const SIZES = [
    { id: "gid://shopify/ProductVariant/39", title: "39", price: 4500 },
    { id: "gid://shopify/ProductVariant/40", title: "40", price: 4500 },
    { id: "gid://shopify/ProductVariant/41", title: "41", price: 4800 },
  ];
  const offersWithSizes = (extra = {}) => ({
    findUnique: async () => ({
      quantityOffersJson: "{}",
      promoCodesJson: "{}",
      upsellJson: JSON.stringify({
        enabled: true,
        variants: SIZES,
        discountType: "percent",
        discountValue: 20,
        ...extra,
      }),
    }),
  });
  function adminFor(liveVariants) {
    const base = fakeAdmin(() => okOrder);
    const asked = [];
    return {
      created: base.created,
      asked,
      graphql: async (query, opts) => {
        if (query.includes("CodUpsellVariant")) {
          asked.push(opts.variables.id);
          const v = liveVariants[opts.variables.id] || null;
          return { json: async () => ({ data: { productVariant: v } }) };
        }
        return base.graphql(query, opts);
      },
    };
  }
  const live = (id, title, price, availableForSale = true) => ({
    id, title, price, availableForSale, product: { title: "Derby" },
  });

  it("keeps every variant, the first is the default, and publishes them", () => {
    const offers = normalizeOffers({ upsellJson: JSON.stringify({ enabled: true, variants: SIZES }) });
    assert.deepEqual(offers.upsell.variants.map((v) => v.title), ["39", "40", "41"]);
    assert.equal(offers.upsell.variantId, SIZES[0].id);
    assert.equal(offers.upsell.originalPrice, 4500);
    assert.equal(toPublicOffers(offers).upsell.variants.length, 3);
  });

  it("offers saved with a single variantId still work (one variant)", () => {
    const offers = normalizeOffers({
      upsellJson: JSON.stringify({ enabled: true, variantId: "gid://shopify/ProductVariant/77", variantTitle: "Red", originalPrice: 1500 }),
    });
    assert.deepEqual(offers.upsell.variants, [
      { id: "gid://shopify/ProductVariant/77", title: "Red", price: 1500, imageUrl: "" },
    ]);
  });

  it("removing the product clears every variant", () => {
    const offers = normalizeOffers({ upsellJson: JSON.stringify({ enabled: false, variants: [], variantId: "" }) });
    assert.equal(offers.upsell.variants.length, 0);
    assert.equal(offers.upsell.variantId, "");
  });

  it("charges the size the customer chose, at its own live price", async () => {
    overrides.offerSettings = offersWithSizes();
    const admin = adminFor({ [SIZES[2].id]: live(SIZES[2].id, "41", "4800.00") });
    await createCodOrder({
      admin,
      shop: "s.myshopify.com",
      input: { ...baseInput, upsellAccepted: true, upsellVariantId: "gid://shopify/ProductVariant/41" },
      ip: null,
    });
    assert.deepEqual(admin.asked, [SIZES[2].id]);
    const line = admin.created[0].lineItems[1];
    assert.equal(line.variantId, SIZES[2].id);
    assert.equal(line.priceSet.shopMoney.amount, "3840.00");
  });

  it("accepts the numeric id the storefront sends, and the default when none is sent", async () => {
    overrides.offerSettings = offersWithSizes();
    let admin = adminFor({ [SIZES[1].id]: live(SIZES[1].id, "40", "4500.00") });
    await createCodOrder({ admin, shop: "s.myshopify.com", input: { ...baseInput, upsellAccepted: true, upsellVariantId: "40" }, ip: null });
    assert.equal(admin.created[0].lineItems[1].variantId, SIZES[1].id);
    admin = adminFor({ [SIZES[0].id]: live(SIZES[0].id, "39", "4500.00") });
    await createCodOrder({ admin, shop: "s.myshopify.com", input: { ...baseInput, phone: "0550123457", upsellAccepted: true }, ip: null });
    assert.equal(admin.created[0].lineItems[1].variantId, SIZES[0].id);
  });

  it("a price raised in Shopify is not charged until the offers know it: the customer pays what was shown", async () => {
    overrides.offerSettings = offersWithSizes();
    let admin = adminFor({ [SIZES[0].id]: live(SIZES[0].id, "39", "5000.00") });
    await createCodOrder({ admin, shop: "s.myshopify.com", input: { ...baseInput, upsellAccepted: true, upsellVariantId: SIZES[0].id }, ip: null });
    assert.equal(admin.created[0].lineItems[1].priceSet.shopMoney.amount, "3600.00", "4500 shown -20%");
    // a lowered price is passed on at once
    admin = adminFor({ [SIZES[0].id]: live(SIZES[0].id, "39", "4000.00") });
    await createCodOrder({ admin, shop: "s.myshopify.com", input: { ...baseInput, phone: "0550123457", upsellAccepted: true, upsellVariantId: SIZES[0].id }, ip: null });
    assert.equal(admin.created[0].lineItems[1].priceSet.shopMoney.amount, "3200.00");
  });

  it("the order records the upsell's price (to tell it apart in the Edit window)", async () => {
    overrides.offerSettings = offersWithSizes();
    const admin = adminFor({ [SIZES[1].id]: live(SIZES[1].id, "40", "4500.00") });
    await createCodOrder({ admin, shop: "s.myshopify.com", input: { ...baseInput, upsellAccepted: true, upsellVariantId: SIZES[1].id }, ip: null });
    const created = calls.find((c) => c.model === "codOrder" && c.method === "create");
    assert.equal(JSON.parse(created.args[0].data.attribution).offers.upsellPrice, 3600);
  });

  it("refuses a variant that is not part of the offer (never sold at the upsell price)", async () => {
    overrides.offerSettings = offersWithSizes();
    const admin = adminFor({ "gid://shopify/ProductVariant/42": live("gid://shopify/ProductVariant/42", "42", "4500.00") });
    await assert.rejects(
      createCodOrder({ admin, shop: "s.myshopify.com", input: { ...baseInput, upsellAccepted: true, upsellVariantId: "gid://shopify/ProductVariant/42" }, ip: null }),
      (err) => err.code === "upsell",
    );
    assert.equal(admin.asked.length, 0);
    assert.equal(admin.created.length, 0);
  });

  it("refuses the order when the chosen size sold out", async () => {
    overrides.offerSettings = offersWithSizes();
    const admin = adminFor({ [SIZES[1].id]: live(SIZES[1].id, "40", "4500.00", false) });
    await assert.rejects(
      createCodOrder({ admin, shop: "s.myshopify.com", input: { ...baseInput, upsellAccepted: true, upsellVariantId: SIZES[1].id }, ip: null }),
      (err) => err.code === "upsell",
    );
  });

  it("saving reads every chosen variant from Shopify and drops deleted ones", async () => {
    let asked;
    const admin = {
      graphql: async (_q, { variables }) => {
        asked = variables.ids;
        return {
          json: async () => ({
            data: {
              nodes: [
                { id: SIZES[0].id, title: "39", price: "4600.00", image: { url: "https://cdn/39.jpg" }, product: { id: "gid://shopify/Product/1", title: "Derby", handle: "derby", featuredImage: { url: "https://cdn/p.jpg" } } },
                null,
                { id: SIZES[2].id, title: "41", price: "4900.00", image: null, product: { id: "gid://shopify/Product/1", title: "Derby", handle: "derby", featuredImage: { url: "https://cdn/p.jpg" } } },
              ],
            },
          }),
        };
      },
    };
    const { upsell } = await withLiveUpsellPrice(admin, { upsell: { enabled: true, variants: SIZES } });
    assert.deepEqual(asked, SIZES.map((v) => v.id));
    assert.deepEqual(upsell.variants, [
      { id: SIZES[0].id, title: "39", price: 4600, imageUrl: "https://cdn/39.jpg" },
      { id: SIZES[2].id, title: "41", price: 4900, imageUrl: "" },
    ]);
    assert.equal(upsell.variantId, SIZES[0].id);
    assert.equal(upsell.originalPrice, 4600);
    assert.equal(upsell.productHandle, "derby");
    assert.equal(upsell.imageUrl, "https://cdn/p.jpg");
  });

  it("products/update updates the price of each upsell variant", async () => {
    overrides.offerSettings = offersWithSizes({ productHandle: "derby" });
    const updated = await syncUpsellPriceFromProduct("s.myshopify.com", {
      handle: "derby",
      variants: [
        { admin_graphql_api_id: SIZES[0].id, price: "4500.00" },
        { admin_graphql_api_id: SIZES[1].id, price: "4700.00" },
        { admin_graphql_api_id: SIZES[2].id, price: "4800.00" },
      ],
    });
    assert.deepEqual(updated.upsell.variants.map((v) => v.price), [4500, 4700, 4800]);
  });
});

describe("listOrders: delivery status filter", () => {
  beforeEach(reset);

  it("filters parcels by delivery-company status group", async () => {
    overrides.codOrder = { groupBy: async () => [] };
    await listOrders({ shop: "s.myshopify.com", carrierGroup: "returns" });
    const where = calls.find((c) => c.model === "codOrder" && c.method === "findMany").args[0].where;
    assert.deepEqual(where.trackingNumber, { not: "" });
    assert.ok(where.carrierStatus.in.includes("retour_chez_livreur"));
    assert.ok(!where.carrierStatus.in.includes("livre"));
  });

  it("ignores an unknown group", async () => {
    overrides.codOrder = { groupBy: async () => [] };
    await listOrders({ shop: "s.myshopify.com", carrierGroup: "nope" });
    const where = calls.find((c) => c.model === "codOrder" && c.method === "findMany").args[0].where;
    assert.equal(where.carrierStatus, undefined);
  });
});

describe("changes made at the delivery company come back into the app", () => {
  const order = {
    customerName: "anouar",
    phone: "0654833050",
    address: "Ouargla",
    commune: "Ouargla",
    wilayaCode: 30,
    total: 5000,
    productTitle: "Derby salviano",
    variantTitle: "",
    quantity: 1,
    upsellTitle: "",
  };
  // a /get/orders row equal to what was uploaded
  const same = {
    tracking: "T1",
    client: "anouar",
    phone: "0654833050",
    adresse: "Ouargla",
    commune: "Ouargla",
    wilaya_id: 30,
    montant: "5000",
    products: "Derby salviano",
  };

  it("finds nothing when the parcel is unchanged", () => {
    assert.equal(parcelChangesFor(order, same), null);
    assert.equal(parcelChangesFor(order, null), null);
  });

  it("takes the amount, phone, address and commune edited on the company's website", () => {
    const changes = parcelChangesFor(order, {
      ...same,
      montant: "4500",
      phone: "0770 12 34 56",
      adresse: "Cité 500 logements",
      commune: "Rouissat",
    });
    assert.deepEqual(changes, {
      total: 4500,
      phone: "0770123456",
      address: "Cité 500 logements",
      commune: "Rouissat",
    });
  });

  it("keeps product, variant and quantity when the label is still the uploaded one", () => {
    const withVariant = { ...order, variantTitle: "Black / 42", quantity: 2, upsellTitle: "Belt" };
    assert.equal(
      parcelChangesFor(withVariant, { ...same, products: "Derby salviano (Black / 42) x2 + Belt" }),
      null,
    );
    const changed = parcelChangesFor(withVariant, { ...same, products: "Derby noir" });
    assert.equal(changed.productTitle, "Derby noir");
    assert.equal(changed.variantTitle, "");
  });

  it("an uploaded parcel can no longer be written to from the app", async () => {
    const svc = await import("../app/models/carrierOrders.server.js");
    assert.equal(svc.updateCarrierOrder, undefined);
    assert.equal(svc.CARRIER_EDITABLE_FIELDS, undefined);
  });

  it("syncs everything DHD sends (shapes from the live API)", () => {
    const order = {
      customerName: "ilyes", phone: "0669962078", phone2: "", address: ".",
      commune: "Old", wilayaCode: 34, deliveryType: "desk", total: 4800,
      productTitle: "42 accesoire", variantTitle: "", quantity: 1, upsellTitle: "",
      note: "", carrierFee: 0, carrierPaid: false, deliveredAt: null,
      carrierUpdatedAt: null, carrierLastEvent: "", driverName: "", driverPhone: "",
      labelPrinted: false,
    };
    // /get/orders row: no commune name, no remarque
    const row = {
      tracking: "T", client: "ilyes", phone: "0669962078", phone_2: null, adresse: ".",
      stop_desk: 0, commune_id: 334, wilaya_id: 34, montant: "4800",
      tarif_prestation: "800", tarif_retour: "50", payment_id: 721484,
      livred_at: "2026-12-09 15:35:44", last_updated_at: "2026-12-10 10:31:37",
      products: "42 accesoire", status: "encaissé_non_payé",
      status_reason: [
        { remarque: "Client ne répond pas", commentaires: "", station: "34 - BBA 34", livreur: "Fouad" },
      ],
    };
    // /get/trackings/info OrderInfo
    const info = {
      commune: "Bordj Bou Arreridj", remarque: "appeler avant", produit: "42 accesoire",
      driver_name: "Fouad", driver_phone: "0560055453", stop_desk: 0, phone_2: null,
    };
    const changes = parcelChangesFor(order, row, info);
    assert.equal(changes.commune, "Bordj Bou Arreridj");
    assert.equal(changes.deliveryType, "home");
    assert.equal(changes.note, "appeler avant");
    assert.equal(changes.carrierFee, 800);
    assert.equal(changes.carrierPaid, true);
    assert.equal(changes.deliveredAt.toISOString(), "2026-12-09T14:35:44.000Z");
    assert.equal(changes.carrierLastEvent, "Client ne répond pas (34 - BBA 34, Fouad)");
    assert.equal(changes.driverName, "Fouad");
    assert.equal(changes.driverPhone, "0560055453");
    assert.equal(changes.phone2, undefined);
    assert.equal(changes.total, undefined);
    assert.equal(changes.labelPrinted, undefined);
    // same data again: nothing to change
    const synced = { ...order, ...changes };
    assert.equal(parcelChangesFor(synced, row, info), null);
  });

  it("marks a delivered COD order as paid in Shopify, once", async () => {
    const fakeAdmin = (canMarkAsPaid, userErrors = []) => {
      const calls = [];
      return {
        calls,
        async graphql(query, { variables }) {
          calls.push(query.includes("orderMarkAsPaid") ? "pay" : "read");
          const data = query.includes("orderMarkAsPaid")
            ? { orderMarkAsPaid: { order: { id: variables.input.id }, userErrors } }
            : { order: { canMarkAsPaid, displayFinancialStatus: canMarkAsPaid ? "PENDING" : "PAID" } };
          return { json: async () => ({ data }) };
        },
      };
    };
    const pending = fakeAdmin(true);
    assert.equal(await markShopifyOrderPaid(pending, "gid://shopify/Order/1"), true);
    assert.deepEqual(pending.calls, ["read", "pay"]);

    const alreadyPaid = fakeAdmin(false);
    assert.equal(await markShopifyOrderPaid(alreadyPaid, "gid://shopify/Order/1"), true);
    assert.deepEqual(alreadyPaid.calls, ["read"]);

    const refused = fakeAdmin(true, [{ field: ["id"], message: "nope" }]);
    assert.equal(await markShopifyOrderPaid(refused, "gid://shopify/Order/1"), false);
    assert.equal(await markShopifyOrderPaid(null, "gid://shopify/Order/1"), false);
  });

  it("sees a label printed on the company's website", () => {
    assert.equal(labelPrintedFromCarrier({ tracking: "T1", label_printed: 1 }), true);
    assert.equal(labelPrintedFromCarrier({ imprime_le: "2026-12-11 15:35:00" }), true);
    assert.equal(
      labelPrintedFromCarrier({ activity: [{ status: "Étiquette imprimée", date: "2026-12-11" }] }),
      true,
    );
    // not signs of a print
    assert.equal(labelPrintedFromCarrier({ label_printed: 0, label_url: "https://x/label.pdf" }), false);
    assert.equal(labelPrintedFromCarrier({ activity: [{ label: "Commande créée" }] }), false);
    assert.equal(labelPrintedFromCarrier(null, undefined), false);
  });
});

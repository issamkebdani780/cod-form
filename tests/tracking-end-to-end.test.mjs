// The whole tracking chain, from the form's payload to the HTTP request that
// reaches Meta: the attribution kept with the order, and the one event id
// shared by the browser event and the server event so the platform counts a
// single conversion.
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

process.env.CARRIER_ENCRYPTION_KEY = "d".repeat(64);

const store = { codOrder: [], pixelConfig: [] };
const overrides = {};
function model(name) {
  const defaults = {
    findFirst: async () => null,
    findUnique: async () => null,
    findMany: async ({ where } = {}) =>
      (store[name] || []).filter((r) =>
        Object.entries(where || {}).every(([k, v]) =>
          v && typeof v === "object" && "not" in v ? r[k] !== v.not : r[k] === v,
        ),
      ),
    count: async () => 0,
    create: async ({ data }) => {
      const row = { id: `${name}_1`, ...data };
      (store[name] = store[name] || []).push(row);
      return row;
    },
    update: async ({ data }) => ({ id: `${name}_1`, ...data }),
    upsert: async ({ create }) => ({ id: `${name}_1`, ...create }),
    deleteMany: async () => ({ count: 0 }),
  };
  return new Proxy({}, {
    get: (_t, method) => (...args) =>
      (overrides[name]?.[method] || defaults[method])(...args),
  });
}
globalThis.prismaGlobal = new Proxy({}, { get: (_t, n) => model(String(n)) });

// capture the calls the app makes to the ad platforms
let capiCalls = [];
let waitForCapi = null;
globalThis.fetch = async (url, init) => {
  capiCalls.push({ url: String(url), body: JSON.parse(init.body) });
  if (waitForCapi) waitForCapi();
  return new Response(JSON.stringify({}), {
    status: 200, headers: { "content-type": "application/json" },
  });
};
const capiArrives = () =>
  new Promise((resolve) => {
    if (capiCalls.length) return resolve();
    waitForCapi = resolve;
  });

const { encryptSecret } = await import("../app/models/crypto.server.js");
const { createCodOrder, updateOrderStatus } = await import("../app/models/order.server.js");

const SHOP = "shop.myshopify.com";
const VARIANT = {
  id: "gid://shopify/ProductVariant/1", title: "42 / Black", price: "4500",
  availableForSale: true,
  sku: "D-42", image: null, product: { id: "gid://shopify/Product/7", title: "Derby" },
};
const admin = {
  graphql: async (query, { variables } = {}) => {
    if (query.includes("CodVariant")) {
      return { json: async () => ({ data: { productVariant: VARIANT, shop: { currencyCode: "DZD" } } }) };
    }
    if (query.includes("CodCreateOrder")) {
      return {
        json: async () => ({
          data: {
            orderCreate: {
              order: {
                id: "gid://shopify/Order/9", name: "#1083",
                totalPriceSet: { shopMoney: { amount: "4500.0" } },
              },
              userErrors: [],
            },
          },
        }),
      };
    }
    throw new Error(`unexpected query ${query.slice(0, 50)}`);
  },
};
const metaPixel = (trigger, over = {}) => ({
  id: "px1", shop: SHOP, platform: "meta", pixelId: "123456789012345",
  accessTokenCipher: encryptSecret("TOKEN"), testEventCode: "", enabled: true,
  purchaseTrigger: trigger,
  catalogIdFormat: "product", catalogCountry: "", ...over,
});
const formInput = {
  productId: "gid://shopify/Product/7",
  variantId: "gid://shopify/ProductVariant/1",
  quantity: 1, name: "Anouar", phone: "0654833050",
  wilayaCode: 30, wilayaName: "Ouargla", commune: "Ouargla", address: "Ouargla",
  eventId: "cod_browser_123",
  attribution: {
    fbp: "fb.1.1700000000.111", fbc: "fb.1.1700000000.abc",
    ttp: "ttp-9", scid: "scid-9",
    sourceUrl: "https://shop.example/products/derby",
  },
};

beforeEach(() => {
  store.codOrder = [];
  store.pixelConfig = [];
  capiCalls = [];
  waitForCapi = null;
  for (const k of Object.keys(overrides)) delete overrides[k];
});

describe("tracking, end to end", () => {
  it("keeps the ad cookies with the order and sends one Purchase with the browser's id", async () => {
    store.pixelConfig = [metaPixel("on_submit")];
    const res = await createCodOrder({
      admin, shop: SHOP, input: formInput,
      ip: "197.200.10.5", userAgent: "Mozilla/5.0 (Android)",
    });

    // the id the browser gets back is the one it fires Purchase with
    assert.equal(res.eventId, "cod_browser_123");
    assert.equal(res.orderName, "#1083");

    // what was stored with the order
    const saved = JSON.parse(store.codOrder[0].attribution);
    assert.equal(saved.eventId, "cod_browser_123");
    assert.equal(saved.fbp, "fb.1.1700000000.111");
    assert.equal(saved.fbc, "fb.1.1700000000.abc");
    assert.equal(saved.ttp, "ttp-9");
    assert.equal(saved.scid, "scid-9");
    assert.equal(saved.ip, "197.200.10.5");
    assert.equal(saved.userAgent, "Mozilla/5.0 (Android)");
    assert.equal(saved.sourceUrl, "https://shop.example/products/derby");

    // and what the server sent to Meta
    await capiArrives();
    assert.equal(capiCalls.length, 1);
    const ev = capiCalls[0].body.data[0];
    assert.equal(ev.event_name, "Purchase");
    assert.equal(ev.event_id, res.eventId, "same id in the browser and on the server");
    assert.equal(ev.user_data.fbp, "fb.1.1700000000.111");
    assert.equal(ev.user_data.fbc, "fb.1.1700000000.abc");
    assert.equal(ev.user_data.client_ip_address, "197.200.10.5");
    assert.equal(ev.custom_data.value, 4500);
    assert.equal(ev.custom_data.order_id, "#1083");
  });

  it("keeps the variant with the order so the catalogue id can be built", async () => {
    store.pixelConfig = [
      metaPixel("on_submit", { catalogIdFormat: "shopify_catalog", catalogCountry: "DZ" }),
    ];
    await createCodOrder({ admin, shop: SHOP, input: formInput, ip: "1.2.3.4" });
    const saved = JSON.parse(store.codOrder[0].attribution);
    assert.equal(saved.productId, "gid://shopify/Product/7");
    assert.equal(saved.variantId, "gid://shopify/ProductVariant/1");

    await capiArrives();
    // the same id the browser sends for this order, so the catalogue matches
    assert.deepEqual(capiCalls[0].body.data[0].custom_data.content_ids, ["shopify_DZ_7_1"]);
  });

  it("makes its own event id when the browser sends none", async () => {
    store.pixelConfig = [metaPixel("on_submit")];
    const { eventId, ...rest } = formInput;
    const res = await createCodOrder({ admin, shop: SHOP, input: rest, ip: "1.2.3.4" });
    assert.match(res.eventId, /^cod_[0-9a-f]{20}$/);
    await capiArrives();
    assert.equal(capiCalls[0].body.data[0].event_id, res.eventId);
  });

  it("sends nothing on submit when the pixel waits for confirmation", async () => {
    store.pixelConfig = [metaPixel("on_confirm")];
    await createCodOrder({ admin, shop: SHOP, input: formInput, ip: "1.2.3.4" });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(capiCalls.length, 0, "the browser does not fire it either, so nothing is counted yet");
  });

  it("sends Purchase when the order is confirmed, with a different id", async () => {
    store.pixelConfig = [metaPixel("on_confirm")];
    overrides.codOrder = {
      findFirst: async () => ({
        id: "o1", shop: SHOP, status: "new", trackingNumber: "",
        orderName: "#1083", customerName: "Anouar", phone: "0654833050",
        wilayaName: "Ouargla", commune: "Ouargla", productTitle: "Derby",
        quantity: 1, total: 4500,
        attribution: JSON.stringify({
          eventId: "cod_browser_123", fbp: "fb.1.1700000000.111",
          ip: "197.200.10.5", userAgent: "UA", sourceUrl: "https://shop.example/p",
        }),
      }),
      update: async ({ data }) => ({ id: "o1", ...data }),
    };
    const ok = await updateOrderStatus({ shop: SHOP, id: "o1", status: "confirmed" });
    assert.equal(ok, true);
    await capiArrives();
    const ev = capiCalls[0].body.data[0];
    assert.equal(ev.event_id, "cod_browser_123_confirmed");
    assert.notEqual(ev.event_id, "cod_browser_123", "not the id of a browser event");
    // the cookies collected at submit time are reused, so matching stays good
    assert.equal(ev.user_data.fbp, "fb.1.1700000000.111");
    assert.equal(ev.custom_data.value, 4500);
  });

  it("confirming twice sends the event only once", async () => {
    store.pixelConfig = [metaPixel("on_confirm")];
    overrides.codOrder = {
      findFirst: async () => ({
        id: "o1", shop: SHOP, status: "confirmed", trackingNumber: "",
        orderName: "#1083", customerName: "A", phone: "0654833050",
        wilayaName: "Ouargla", commune: "Ouargla", productTitle: "D",
        quantity: 1, total: 4500, attribution: "{}",
      }),
      update: async ({ data }) => ({ id: "o1", ...data }),
    };
    await updateOrderStatus({ shop: SHOP, id: "o1", status: "confirmed" });
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(capiCalls.length, 0, "it was already confirmed");
  });

  it("an order still succeeds when the ad platform is down", async () => {
    store.pixelConfig = [metaPixel("on_submit")];
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new Error("meta down"); };
    try {
      const res = await createCodOrder({ admin, shop: SHOP, input: formInput, ip: "1.2.3.4" });
      assert.equal(res.orderName, "#1083", "the customer's order is not affected");
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

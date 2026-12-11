// Server-side Conversions API: what is actually sent to Meta, TikTok and
// Snapchat, which pixels are picked, and what is recorded afterwards.
// A fake Prisma client and a fake fetch are installed before the app loads.
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

process.env.CARRIER_ENCRYPTION_KEY = "b".repeat(64);
const sha = (v) => createHash("sha256").update(v).digest("hex");

const db = { pixelConfig: [] };
const updates = [];
globalThis.prismaGlobal = {
  pixelConfig: {
    findMany: async ({ where }) =>
      db.pixelConfig.filter((p) =>
        Object.entries(where).every(([k, v]) =>
          v && typeof v === "object" && "not" in v ? p[k] !== v.not : p[k] === v,
        ),
      ),
    findFirst: async ({ where }) =>
      db.pixelConfig.find((p) => p.id === where.id && p.shop === where.shop) || null,
    update: async ({ where, data }) => {
      updates.push({ id: where.id, data });
      const row = db.pixelConfig.find((p) => p.id === where.id);
      Object.assign(row, data);
      return row;
    },
  },
};

const sent = [];
let reply = () => ({ status: 200, body: {} });
globalThis.fetch = async (url, init) => {
  const call = { url: String(url), headers: init.headers, body: JSON.parse(init.body) };
  sent.push(call);
  const r = reply(call);
  return new Response(JSON.stringify(r.body), {
    status: r.status,
    headers: { "content-type": "application/json" },
  });
};

const { encryptSecret } = await import("../app/models/crypto.server.js");
const { dispatchPurchaseCapi, sendTestPixelEvent } = await import("../app/models/capi.server.js");

const SHOP = "shop.myshopify.com";
const pixel = (over = {}) => ({
  id: "p1", shop: SHOP, platform: "meta", pixelId: "123456789012345",
  accessTokenCipher: encryptSecret("TOKEN123"), tokenHint: "N123", testEventCode: "",
  enabled: true, purchaseTrigger: "on_submit",
  lastEventAt: null, lastError: "", catalogIdFormat: "product", catalogCountry: "", ...over,
});
const payload = {
  eventId: "cod_abc123", orderId: "o1", orderName: "#1083",
  customerName: "Anouar Benali", phone: "0654833050", wilayaName: "Ouargla",
  commune: "Ouargla", productId: "gid://shopify/Product/7", productTitle: "Derby",
  variantId: "gid://shopify/ProductVariant/44", quantity: 2, total: 4500,
  currency: "DZD", ip: "197.200.10.5",
  userAgent: "Mozilla/5.0", fbp: "fb.1.1.1", fbc: "fb.1.1.c",
  ttp: "ttp-1", scid: "scid-1", sourceUrl: "https://shop.example/products/derby",
};

beforeEach(() => {
  db.pixelConfig = [];
  sent.length = 0;
  updates.length = 0;
  reply = () => ({ status: 200, body: {} });
});

describe("Conversions API", () => {
  it("sends Meta Purchase with hashed data and the browser's event id", async () => {
    // a test code left on the pixel must never reach real orders
    db.pixelConfig = [pixel({ testEventCode: "TEST42" })];
    const res = await dispatchPurchaseCapi({ shop: SHOP, trigger: "on_submit", payload });
    assert.deepEqual(res, { sent: 1, failed: 0 });
    assert.equal(sent.length, 1);

    const url = new URL(sent[0].url);
    assert.equal(url.origin + url.pathname, "https://graph.facebook.com/v25.0/123456789012345/events");
    assert.equal(url.searchParams.get("access_token"), "TOKEN123");

    const ev = sent[0].body.data[0];
    assert.equal(ev.event_name, "Purchase");
    assert.equal(ev.event_id, "cod_abc123", "same id as the browser event, so Meta de-duplicates");
    assert.equal(ev.action_source, "website");
    assert.equal(ev.event_source_url, payload.sourceUrl);
    assert.equal("test_event_code" in sent[0].body, false, "real orders are never test traffic");

    // phone becomes 213... before hashing, and nothing is sent in clear
    assert.deepEqual(ev.user_data.ph, [sha("213654833050")]);
    assert.deepEqual(ev.user_data.fn, [sha("anouar")]);
    assert.deepEqual(ev.user_data.ln, [sha("benali")]);
    assert.deepEqual(ev.user_data.ct, [sha("ouargla")]);
    assert.deepEqual(ev.user_data.st, [sha("ouargla")]);
    assert.deepEqual(ev.user_data.country, [sha("dz")]);
    // the same buyer always gets the same external id
    assert.deepEqual(ev.user_data.external_id, [sha("213654833050")]);
    assert.deepEqual(ev.custom_data.content_ids, ["7"], "plain product id by default");
    assert.deepEqual(ev.custom_data.contents, [{ id: "7", quantity: 2 }]);
    assert.equal(ev.user_data.client_ip_address, "197.200.10.5");
    assert.equal(ev.user_data.fbp, "fb.1.1.1");
    assert.equal(ev.user_data.fbc, "fb.1.1.c");
    const asText = JSON.stringify(sent[0].body);
    assert.ok(!asText.includes("0654833050"), "the phone is never sent in clear");
    assert.ok(!asText.includes("Anouar"), "the name is never sent in clear");

    assert.equal(ev.custom_data.value, 4500);
    assert.equal(ev.custom_data.currency, "DZD");
    assert.equal(ev.custom_data.num_items, 2);
    assert.equal(ev.custom_data.order_id, "#1083");

    // success is recorded on the pixel
    assert.equal(updates[0].data.lastError, "");
    assert.ok(updates[0].data.lastEventAt instanceof Date);
  });

  it("sends TikTok CompletePayment with the token header", async () => {
    db.pixelConfig = [pixel({ platform: "tiktok", pixelId: "TT123456" })];
    reply = () => ({ status: 200, body: { code: 0, message: "OK" } });
    const res = await dispatchPurchaseCapi({ shop: SHOP, trigger: "on_submit", payload });
    assert.deepEqual(res, { sent: 1, failed: 0 });
    assert.equal(sent[0].url, "https://business-api.tiktok.com/open_api/v1.3/event/track/");
    assert.equal(sent[0].headers["Access-Token"], "TOKEN123");
    const ev = sent[0].body.data[0];
    assert.equal(sent[0].body.event_source_id, "TT123456");
    assert.equal(ev.event, "CompletePayment");
    assert.equal(ev.event_id, "cod_abc123");
    assert.equal(ev.user.phone, sha("+213654833050"));
    assert.equal(ev.user.ttp, "ttp-1");
    assert.equal(ev.user.external_id, sha("213654833050"));
    assert.equal(ev.properties.value, 4500);
    assert.equal(ev.properties.order_id, "#1083");
    assert.equal(ev.properties.contents[0].quantity, 2);
    assert.equal(ev.properties.contents[0].price, 2250, "unit price");
  });

  it("sends Snapchat PURCHASE", async () => {
    db.pixelConfig = [pixel({ platform: "snapchat", pixelId: "snap-pixel-1234" })];
    reply = () => ({ status: 200, body: { status: "SUCCESS" } });
    const res = await dispatchPurchaseCapi({ shop: SHOP, trigger: "on_submit", payload });
    assert.deepEqual(res, { sent: 1, failed: 0 });
    assert.ok(sent[0].url.startsWith("https://tr.snapchat.com/v3/snap-pixel-1234/events?"));
    const ev = sent[0].body.data[0];
    assert.equal(ev.event_name, "PURCHASE");
    assert.equal(ev.event_id, "cod_abc123");
    assert.deepEqual(ev.user_data.ph, [sha("213654833050")]);
    assert.equal(ev.user_data.sc_cookie1, "scid-1");
    assert.equal(ev.custom_data.value, "4500");
  });

  it("sends the product id in the format of each platform's catalogue", async () => {
    const feed = { catalogIdFormat: "shopify_catalog", catalogCountry: "DZ" };
    db.pixelConfig = [pixel(feed)];
    await dispatchPurchaseCapi({ shop: SHOP, trigger: "on_submit", payload });
    assert.deepEqual(sent[0].body.data[0].custom_data.content_ids, ["shopify_DZ_7_44"]);

    sent.length = 0;
    db.pixelConfig = [pixel({ ...feed, platform: "tiktok", pixelId: "TT123456" })];
    reply = () => ({ status: 200, body: { code: 0 } });
    await dispatchPurchaseCapi({ shop: SHOP, trigger: "on_submit", payload });
    assert.equal(sent[0].body.data[0].properties.contents[0].content_id, "shopify_DZ_7_44");

    sent.length = 0;
    db.pixelConfig = [pixel({ ...feed, platform: "snapchat", pixelId: "snap-pixel-1234" })];
    reply = () => ({ status: 200, body: { status: "SUCCESS" } });
    await dispatchPurchaseCapi({ shop: SHOP, trigger: "on_submit", payload });
    assert.deepEqual(sent[0].body.data[0].custom_data.content_ids, ["shopify_DZ_7_44"]);

    // a pixel left on the plain product id keeps sending that
    sent.length = 0;
    db.pixelConfig = [pixel()];
    reply = () => ({ status: 200, body: {} });
    await dispatchPurchaseCapi({ shop: SHOP, trigger: "on_submit", payload });
    assert.deepEqual(sent[0].body.data[0].custom_data.content_ids, ["7"]);
  });

  it("only picks pixels that are enabled, have a token and match the trigger", async () => {
    db.pixelConfig = [
      pixel({ id: "ok", platform: "meta" }),
      pixel({ id: "off", enabled: false }),
      pixel({ id: "noToken", accessTokenCipher: "" }),
      pixel({ id: "confirmOnly", purchaseTrigger: "on_confirm" }),
    ];
    const res = await dispatchPurchaseCapi({ shop: SHOP, trigger: "on_submit", payload });
    assert.deepEqual(res, { sent: 1, failed: 0 });
    assert.equal(sent.length, 1);

    sent.length = 0;
    const confirm = await dispatchPurchaseCapi({ shop: SHOP, trigger: "on_confirm", payload });
    assert.deepEqual(confirm, { sent: 1, failed: 0 });
    assert.equal(sent.length, 1);
  });

  it("records the reason when a platform refuses the event", async () => {
    db.pixelConfig = [pixel()];
    reply = () => ({ status: 400, body: { error: { message: "Invalid access token" } } });
    const res = await dispatchPurchaseCapi({ shop: SHOP, trigger: "on_submit", payload });
    assert.deepEqual(res, { sent: 0, failed: 1 });
    assert.equal(updates[0].data.lastError, "Invalid access token");
    assert.equal(db.pixelConfig[0].lastEventAt, null);
  });

  it("never throws when the network fails", async () => {
    db.pixelConfig = [pixel()];
    const realFetch = globalThis.fetch;
    globalThis.fetch = async () => { throw new Error("network down"); };
    try {
      const res = await dispatchPurchaseCapi({ shop: SHOP, trigger: "on_submit", payload });
      assert.deepEqual(res, { sent: 0, failed: 1 });
      assert.match(db.pixelConfig[0].lastError, /network down/);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("does nothing when the shop has no pixel", async () => {
    const res = await dispatchPurchaseCapi({ shop: SHOP, trigger: "on_submit", payload });
    assert.deepEqual(res, { sent: 0, failed: 0 });
    assert.equal(sent.length, 0);
  });

  it("test event: needs a token and a test code, and is only sent as a test", async () => {
    db.pixelConfig = [pixel({ id: "p1", accessTokenCipher: "" })];
    const no = await sendTestPixelEvent({ shop: SHOP, pixelId: "p1" });
    assert.equal(no.ok, false);
    assert.match(no.error, /access token/i);
    assert.equal(sent.length, 0);

    // without a test code the test would be counted as a real 2500 DZD sale
    db.pixelConfig = [pixel({ id: "p1" })];
    const noCode = await sendTestPixelEvent({ shop: SHOP, pixelId: "p1" });
    assert.equal(noCode.ok, false);
    assert.match(noCode.error, /test event code/i);
    assert.equal(sent.length, 0);

    db.pixelConfig = [pixel({ id: "p1", testEventCode: "TEST8619" })];
    const yes = await sendTestPixelEvent({ shop: SHOP, pixelId: "p1" });
    assert.equal(yes.ok, true);
    assert.equal(sent[0].body.test_event_code, "TEST8619");
    assert.equal(sent[0].body.data[0].event_name, "Purchase");
    assert.equal(sent[0].body.data[0].custom_data.value, 2500);

    const missing = await sendTestPixelEvent({ shop: SHOP, pixelId: "nope" });
    assert.equal(missing.ok, false);
  });

  it("test event: passes on what Meta says about it", async () => {
    db.pixelConfig = [pixel({ id: "p1", testEventCode: "TEST8619" })];
    reply = () => ({
      status: 200,
      body: { events_received: 1, messages: ["test_event_code does not match an active Test Events session"] },
    });
    const res = await sendTestPixelEvent({ shop: SHOP, pixelId: "p1" });
    assert.equal(res.ok, true);
    assert.match(res.warning, /active Test Events session/);
  });

  it("test event: Snapchat uses its validate endpoint, so nothing is counted", async () => {
    db.pixelConfig = [pixel({ id: "s1", platform: "snapchat", pixelId: "snap-pixel-1234" })];
    reply = () => ({ status: 200, body: { status: "VALID" } });
    const ok = await sendTestPixelEvent({ shop: SHOP, pixelId: "s1" });
    assert.equal(ok.ok, true);
    assert.ok(sent[0].url.startsWith("https://tr.snapchat.com/v3/snap-pixel-1234/events/validate?"));

    reply = () => ({ status: 400, body: { status: "INVALID", reason: "insufficient PII" } });
    const bad = await sendTestPixelEvent({ shop: SHOP, pixelId: "s1" });
    assert.equal(bad.ok, false);
    assert.equal(bad.error, "insufficient PII");
  });

  it("normalises names and places the way Meta asks before hashing", async () => {
    db.pixelConfig = [pixel()];
    await dispatchPurchaseCapi({
      shop: SHOP, trigger: "on_submit",
      payload: { ...payload, customerName: "  Ben-Ali   El Hadj ", commune: "Bordj Bou Arréridj", wilayaName: "Tizi-Ouzou" },
    });
    const ud = sent[0].body.data[0].user_data;
    assert.deepEqual(ud.fn, [sha("benali")]);
    assert.deepEqual(ud.ln, [sha("elhadj")]);
    assert.deepEqual(ud.ct, [sha("bordjbouarréridj")]);
    assert.deepEqual(ud.st, [sha("tiziouzou")]);
  });
});

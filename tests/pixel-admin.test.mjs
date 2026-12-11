// Saving pixels in the admin: validation, the CAPI token, the automatic
// catalogue format, and exactly what reaches the storefront.
// A fake Prisma client is installed before loading.
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

process.env.CARRIER_ENCRYPTION_KEY = "c".repeat(64);

let rows = [];
let seq = 0;
const matches = (r, where) =>
  Object.entries(where).every(([k, v]) => r[k] === v);
globalThis.prismaGlobal = {
  pixelConfig: {
    count: async ({ where }) => rows.filter((r) => matches(r, where)).length,
    findMany: async ({ where }) => rows.filter((r) => matches(r, where)),
    findFirst: async ({ where }) => rows.find((r) => matches(r, where)) || null,
    create: async ({ data }) => {
      const row = {
        id: `p${++seq}`, createdAt: new Date(), lastEventAt: null, lastError: "",
        accessTokenCipher: "", tokenHint: "", ...data,
      };
      rows.push(row);
      return row;
    },
    update: async ({ where, data }) => {
      const row = rows.find((r) => r.id === where.id);
      Object.assign(row, data);
      return row;
    },
    updateMany: async ({ where, data }) => {
      const hit = rows.filter((r) => matches(r, where));
      hit.forEach((r) => Object.assign(r, data));
      return { count: hit.length };
    },
    deleteMany: async ({ where }) => {
      const before = rows.length;
      rows = rows.filter((r) => !matches(r, where));
      return { count: before - rows.length };
    },
  },
};

const {
  savePixel, togglePixel, deletePixel, getPublicPixels, listPixels,
  catalogContentId, catalogSettingsFor, fillMissingCatalogCountry,
  removePixelToken, PixelError,
} = await import("../app/models/pixels.server.js");
const { decryptSecret } = await import("../app/models/crypto.server.js");
const { scriptSafeJson } = await import("../app/lib/shippingRules.js");

const SHOP = "shop.myshopify.com";
const base = { platform: "meta", pixelId: "123456789012345" };
beforeEach(() => { rows = []; seq = 0; });

describe("pixels in the admin", () => {
  it("checks the id format of each platform", async () => {
    await assert.rejects(() => savePixel({ shop: SHOP, input: { ...base, pixelId: "" } }), PixelError);
    await assert.rejects(() => savePixel({ shop: SHOP, input: { ...base, pixelId: "abc" } }), PixelError);
    await assert.rejects(
      () => savePixel({ shop: SHOP, input: { platform: "tiktok", pixelId: "x" } }), PixelError);
    await assert.rejects(
      () => savePixel({ shop: SHOP, input: { platform: "google", pixelId: "123456" } }), PixelError);

    const meta = await savePixel({ shop: SHOP, input: { ...base, pixelId: " 2425735311186143 " } });
    assert.equal(meta.pixelId, "2425735311186143", "spaces around a pasted id are removed");
    assert.equal(meta.enabled, true);
    assert.equal(meta.purchaseTrigger, "on_submit");
    const tt = await savePixel({ shop: SHOP, input: { platform: "tiktok", pixelId: "TT_123456" } });
    assert.equal(tt.platform, "tiktok");
    const sc = await savePixel({ shop: SHOP, input: { platform: "snapchat", pixelId: "abcd1234-ef56" } });
    assert.equal(sc.platform, "snapchat");
  });

  it("refuses the same pixel twice", async () => {
    await savePixel({ shop: SHOP, input: base });
    await assert.rejects(
      () => savePixel({ shop: SHOP, input: base }),
      (e) => e instanceof PixelError && /already/i.test(e.message),
    );
    // editing the pixel itself is fine
    await savePixel({ shop: SHOP, id: rows[0].id, input: base });
  });

  it("encrypts the CAPI token, shows only its last 4 and never returns it", async () => {
    const saved = await savePixel({ shop: SHOP, input: { ...base, accessToken: "SECRET-TOKEN-9876" } });
    assert.equal(saved.hasCapi, true);
    assert.equal(saved.tokenHint, "9876");
    assert.equal("accessToken" in saved, false);
    assert.equal("accessTokenCipher" in saved, false);

    const stored = rows[0].accessTokenCipher;
    assert.ok(!stored.includes("SECRET-TOKEN-9876"), "stored encrypted");
    assert.equal(decryptSecret(stored), "SECRET-TOKEN-9876");

    // saving again without a token keeps the old one
    const again = await savePixel({ shop: SHOP, id: rows[0].id, input: { ...base, testEventCode: "TEST1" } });
    assert.equal(again.hasCapi, true);
    assert.equal(decryptSecret(rows[0].accessTokenCipher), "SECRET-TOKEN-9876");

    // a token with spaces inside is a bad copy
    await assert.rejects(
      () => savePixel({ shop: SHOP, id: rows[0].id, input: { ...base, accessToken: "EAA abc" } }),
      PixelError,
    );

    // and it can be removed on purpose
    const cleared = await removePixelToken({ shop: SHOP, id: rows[0].id });
    assert.equal(cleared.hasCapi, false);
    assert.equal(cleared.tokenHint, "");
  });

  it("requires a token when Purchase is sent on confirmation", async () => {
    await assert.rejects(
      () => savePixel({ shop: SHOP, input: { ...base, purchaseTrigger: "on_confirm" } }),
      (e) => e instanceof PixelError && /access token/i.test(e.message),
    );
    const ok = await savePixel({
      shop: SHOP, input: { ...base, purchaseTrigger: "on_confirm", accessToken: "TKN1234" },
    });
    assert.equal(ok.purchaseTrigger, "on_confirm");

    // removing the token puts Purchase back on submit, so nothing is lost
    const cleared = await removePixelToken({ shop: SHOP, id: ok.id });
    assert.equal(cleared.purchaseTrigger, "on_submit");
  });

  it("stops at 15 pixels per shop", async () => {
    for (let i = 0; i < 15; i++) {
      await savePixel({ shop: SHOP, input: { ...base, pixelId: `10000000000000${i}` } });
    }
    await assert.rejects(() => savePixel({ shop: SHOP, input: { ...base, pixelId: "999999" } }), PixelError);
    // editing an existing one still works
    const edited = await savePixel({ shop: SHOP, id: rows[0].id, input: { ...base, pixelId: rows[0].pixelId, testEventCode: "T2" } });
    assert.equal(edited.testEventCode, "T2");
  });

  it("publishes only public fields, and only for enabled pixels", async () => {
    await savePixel({
      shop: SHOP, shopCountry: "DZ",
      input: { ...base, accessToken: "SECRET-TOKEN-9876", testEventCode: "TEST42" },
    });
    const off = await savePixel({ shop: SHOP, input: { ...base, pixelId: "999999999999999" } });
    await togglePixel({ shop: SHOP, id: off.id, enabled: false });

    const published = await getPublicPixels(SHOP);
    assert.equal(published.length, 1, "a disabled pixel is not published");
    assert.deepEqual(Object.keys(published[0]).sort(), [
      "catalogCountry", "catalogIdFormat", "pixelId", "platform", "purchaseTrigger",
    ]);
    const text = scriptSafeJson(published);
    for (const secret of ["SECRET-TOKEN-9876", "TEST42", "9876", "accessToken"]) {
      assert.ok(!text.includes(secret), `${secret} must not reach the storefront`);
    }
    // the page prints this inside a <script> tag
    assert.ok(!text.includes("<") && !text.includes(">") && !text.includes("&"));
    assert.deepEqual(JSON.parse(text), published, "still valid JSON for the browser");
  });

  it("picks the catalogue id format by itself", async () => {
    const meta = await savePixel({ shop: SHOP, shopCountry: "dz", input: base });
    assert.equal(rows[0].catalogIdFormat, "shopify_catalog");
    assert.equal(rows[0].catalogCountry, "DZ");
    assert.equal(meta.platform, "meta");

    await savePixel({ shop: SHOP, shopCountry: "DZ", input: { platform: "tiktok", pixelId: "TT_123456" } });
    assert.equal(rows[1].catalogIdFormat, "product", "TikTok feeds use the product id");

    // the country unknown: plain product id, which always matches the product
    await savePixel({ shop: SHOP, input: { ...base, pixelId: "555555555555" } });
    assert.equal(rows[2].catalogIdFormat, "product");
    // and it is filled in later, once the country is known
    assert.equal(await fillMissingCatalogCountry(SHOP, "DZ"), 1);
    assert.equal(rows[2].catalogIdFormat, "shopify_catalog");
    assert.equal(rows[2].catalogCountry, "DZ");
    assert.equal(await fillMissingCatalogCountry(SHOP, ""), 0);

    // an edit keeps the country already stored when it cannot be read again
    await savePixel({ shop: SHOP, id: rows[0].id, input: base });
    assert.equal(rows[0].catalogCountry, "DZ");

    assert.deepEqual(catalogSettingsFor("snapchat", "DZ"), { catalogIdFormat: "product", catalogCountry: "" });
  });

  it("builds the product id the catalogue feed uses", () => {
    const feed = { catalogIdFormat: "shopify_catalog", catalogCountry: "DZ" };
    const item = { productId: "15556699488333", variantId: "4455" };
    assert.equal(catalogContentId(feed, item), "shopify_DZ_15556699488333_4455");
    // a Shopify gid works just as well as a bare number
    assert.equal(
      catalogContentId(feed, {
        productId: "gid://shopify/Product/15556699488333",
        variantId: "gid://shopify/ProductVariant/4455",
      }),
      "shopify_DZ_15556699488333_4455",
    );
    // without a variant the feed id cannot be built: send the product id
    assert.equal(catalogContentId(feed, { productId: "999" }), "999");
    assert.equal(catalogContentId(feed, {}), "");

    assert.equal(catalogContentId({ catalogIdFormat: "product" }, item), "15556699488333");
    assert.equal(catalogContentId({ catalogIdFormat: "variant" }, item), "4455");
    assert.equal(catalogContentId({}, item), "15556699488333");
    assert.equal(catalogContentId(null, item), "15556699488333");
  });

  it("toggle and delete only touch the shop's own pixels", async () => {
    const mine = await savePixel({ shop: SHOP, input: base });
    rows.push({ id: "other", shop: "someone-else.myshopify.com", platform: "meta", pixelId: "1", enabled: true });

    await assert.rejects(() => togglePixel({ shop: SHOP, id: "other", enabled: false }), PixelError);
    await assert.rejects(() => removePixelToken({ shop: SHOP, id: "other" }), PixelError);
    assert.equal(await deletePixel({ shop: SHOP, id: "other" }), false);
    assert.equal(rows.some((r) => r.id === "other"), true);

    assert.equal(await deletePixel({ shop: SHOP, id: mine.id }), true);
    assert.equal((await listPixels(SHOP)).some((p) => p.id === mine.id), false);
  });
});

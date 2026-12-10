import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { normalizeBlockedValue, BlockedError } from "../app/models/blocked.server.js";
import { normalizePhone, toE164 } from "../app/models/order.server.js";
import { toPublicPixelConfig } from "../app/models/pixels.server.js";
import { normalizeOffers, toPublicOffers } from "../app/models/offers.server.js";

describe("Phone Normalization & Anti-Fraud Validation", () => {
  it("normalizes Algerian mobile numbers across formats", () => {
    assert.equal(normalizePhone("0555 12 34 56"), "0555123456");
    assert.equal(normalizePhone("0512 34 56 78"), "0512345678");
    assert.equal(normalizePhone("+213 661-22-33-44"), "0661223344");
    assert.equal(normalizePhone("213770112233"), "0770112233");
    assert.equal(normalizePhone("٠٥٥٥١٢٣٤٥٦"), "0555123456");
    assert.equal(normalizePhone("٠٧٨١٢٤٣٩٦٦"), "0781243966");
    assert.equal(toE164("0555123456"), "+213555123456");
    assert.equal(normalizePhone("021123456"), null); // landline rejected
    assert.equal(normalizePhone("0812345678"), null); // invalid prefix
  });

  it("validates phone and IP blocklist inputs", () => {
    assert.equal(normalizeBlockedValue("phone", "+213 550 11 22 33"), "0550112233");
    assert.equal(normalizeBlockedValue("ip", "197.200.10.5"), "197.200.10.5");
    assert.equal(normalizeBlockedValue("ip", "2001:DB8::1"), "2001:db8::1");
    assert.throws(() => normalizeBlockedValue("phone", "12345"), BlockedError);
    assert.throws(() => normalizeBlockedValue("ip", "not-an-ip"), BlockedError);
  });
});

describe("Pixels Public Projection Security", () => {
  it("strips accessTokenCipher, tokenHint, and testEventCode before publishing to storefront", () => {
    const publicList = toPublicPixelConfig([
      {
        platform: "meta",
        pixelId: "123456789012345",
        accessTokenCipher: "ENCRYPTED_SECRET",
        tokenHint: "ABCD",
        testEventCode: "TEST99",
        enabled: true,
        trackPurchase: true,
        trackInitiateCheckout: true,
        trackAddToCart: false,
        trackViewContent: false,
        purchaseTrigger: "on_confirm",
      },
      {
        platform: "tiktok",
        pixelId: "TT123456",
        enabled: false,
      },
    ]);

    assert.equal(publicList.length, 1);
    assert.equal(publicList[0].pixelId, "123456789012345");
    assert.equal(publicList[0].purchaseTrigger, "on_confirm");
    assert.equal("accessTokenCipher" in publicList[0], false);
    assert.equal("tokenHint" in publicList[0], false);
    assert.equal("testEventCode" in publicList[0], false);
  });
});

describe("Offers Normalization & Public Gating", () => {
  it("preserves upsell.enabled in admin state while gating storefront publishing on variantId", () => {
    const normalized = normalizeOffers({
      quantityOffersJson: JSON.stringify({ enabled: false }),
      upsellJson: JSON.stringify({ enabled: true, variantId: "" }),
      promoCodesJson: JSON.stringify({ enabled: false, codes: [] }),
    });
    assert.equal(normalized.upsell.enabled, true);
    assert.equal(toPublicOffers(normalized), null);

    const ready = normalizeOffers({
      quantityOffersJson: JSON.stringify({ enabled: false }),
      upsellJson: JSON.stringify({
        enabled: true,
        variantId: "gid://shopify/ProductVariant/123",
        productTitle: "Belt",
        originalPrice: 1500,
      }),
      promoCodesJson: JSON.stringify({ enabled: false, codes: [] }),
    });
    const pub = toPublicOffers(ready);
    assert.equal(pub.upsell.enabled, true);
    assert.equal(pub.upsell.variantId, "gid://shopify/ProductVariant/123");
  });
});

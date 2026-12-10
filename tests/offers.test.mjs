import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_QUANTITY_OFFERS,
  computeQuantityOffer,
  computeUpsellPrice,
  evaluatePromoCode,
  normalizePromoCode,
} from "../app/lib/offers.js";

describe("Smart Offers — Quantity Breaks", () => {
  const enabledOffers = { ...DEFAULT_QUANTITY_OFFERS, enabled: true };

  it("returns full price with zero discount when disabled", () => {
    const res = computeQuantityOffer({
      unitPrice: 3000,
      quantity: 3,
      quantityOffers: { ...DEFAULT_QUANTITY_OFFERS, enabled: false },
    });
    assert.equal(res.gross, 9000);
    assert.equal(res.discount, 0);
    assert.equal(res.net, 9000);
    assert.equal(res.freeShipping, false);
  });

  it("matches exact tier and calculates percent discount + free shipping", () => {
    const tier2 = computeQuantityOffer({
      unitPrice: 2000,
      quantity: 2,
      quantityOffers: enabledOffers,
    });
    assert.equal(tier2.gross, 4000);
    assert.equal(tier2.discount, 600); // 15% of 4000
    assert.equal(tier2.net, 3400);
    assert.equal(tier2.freeShipping, false);

    const tier3 = computeQuantityOffer({
      unitPrice: 2000,
      quantity: 3,
      quantityOffers: enabledOffers,
    });
    assert.equal(tier3.gross, 6000);
    assert.equal(tier3.discount, 1500); // 25% of 6000
    assert.equal(tier3.net, 4500);
    assert.equal(tier3.freeShipping, true);
  });

  it("falls back to highest eligible tier when quantity exceeds max tier", () => {
    const res = computeQuantityOffer({
      unitPrice: 1000,
      quantity: 5,
      quantityOffers: enabledOffers,
    });
    assert.equal(res.gross, 5000);
    assert.equal(res.discount, 1250); // 25% from tier-3
    assert.equal(res.freeShipping, true);
  });

  it("caps fixed discount at gross amount and percent at 90%", () => {
    const fixedRes = computeQuantityOffer({
      unitPrice: 500,
      quantity: 1,
      quantityOffers: {
        enabled: true,
        tiers: [{ quantity: 1, discountType: "fixed", discountValue: 9999 }],
      },
    });
    assert.equal(fixedRes.discount, 500);
    assert.equal(fixedRes.net, 0);

    const pctRes = computeQuantityOffer({
      unitPrice: 1000,
      quantity: 1,
      quantityOffers: {
        enabled: true,
        tiers: [{ quantity: 1, discountType: "percent", discountValue: 150 }],
      },
    });
    assert.equal(pctRes.discount, 900);
    assert.equal(pctRes.net, 100);
  });
});

describe("Smart Offers — 1-Click Upsell Pricing", () => {
  it("computes percent and fixed upsell discounts safely", () => {
    const pct = computeUpsellPrice({
      originalPrice: 2500,
      discountType: "percent",
      discountValue: 20,
    });
    assert.deepEqual(pct, { originalPrice: 2500, discount: 500, finalPrice: 2000 });

    const fixed = computeUpsellPrice({
      originalPrice: 1000,
      discountType: "fixed",
      discountValue: 2000,
    });
    assert.deepEqual(fixed, { originalPrice: 1000, discount: 1000, finalPrice: 0 });
  });
});

describe("Smart Offers — Promo Codes", () => {
  const promos = {
    enabled: true,
    codes: [
      { code: "DZ10", type: "percent", value: 10, minSubtotal: 0, enabled: true },
      { code: "SAVE500", type: "fixed", value: 500, minSubtotal: 3000, enabled: true },
      { code: "FREESHIP", type: "free_shipping", value: 0, minSubtotal: 0, enabled: true },
      { code: "PAUSED", type: "percent", value: 50, minSubtotal: 0, enabled: false },
    ],
  };

  it("normalizes whitespace and casing", () => {
    assert.equal(normalizePromoCode("  dz 10 "), "DZ10");
  });

  it("applies valid percent, fixed, and free_shipping codes", () => {
    const r1 = evaluatePromoCode({ rawCode: " dz10 ", subtotal: 4000, promos });
    assert.equal(r1.valid, true);
    assert.equal(r1.discount, 400);
    assert.equal(r1.freeShipping, false);

    const r2 = evaluatePromoCode({ rawCode: "SAVE500", subtotal: 3500, promos });
    assert.equal(r2.valid, true);
    assert.equal(r2.discount, 500);

    const r3 = evaluatePromoCode({ rawCode: "freeship", subtotal: 1000, promos });
    assert.equal(r3.valid, true);
    assert.equal(r3.discount, 0);
    assert.equal(r3.freeShipping, true);
  });

  it("rejects below minSubtotal, paused, or disabled promo config", () => {
    const minErr = evaluatePromoCode({ rawCode: "SAVE500", subtotal: 2000, promos });
    assert.equal(minErr.valid, false);
    assert.equal(minErr.reason, "min_subtotal");

    const paused = evaluatePromoCode({ rawCode: "PAUSED", subtotal: 5000, promos });
    assert.equal(paused.valid, false);

    const off = evaluatePromoCode({
      rawCode: "DZ10",
      subtotal: 5000,
      promos: { ...promos, enabled: false },
    });
    assert.equal(off.valid, false);
  });
});

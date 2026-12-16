import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_PROMOS,
  DEFAULT_QUANTITY_OFFERS,
  DEFAULT_UPSELL,
  buildFormLayoutItems,
  computeQuantityOffer,
  computeUpsellPrice,
  evaluatePromoCode,
  moveOfferBlock,
  normalizePromoCode,
  offersProblem,
  promoCodeProblem,
  resetOfferPositions,
  sanitizeOfferOrder,
  sanitizeOfferPosition,
} from "../app/lib/offers.js";
import {
  normalizeOffers,
  offersPublishStatus,
  toPublicOffers,
} from "../app/models/offers.server.js";

describe("Smart Offers — discounts beyond what customers get are refused", () => {
  it("a bundle tier above 90%", () => {
    const offers = { quantityOffers: { tiers: [{ quantity: 2, discountType: "percent", discountValue: 150 }] } };
    assert.match(offersProblem(offers), /Bundle tier 2x: .* at most 90%/);
    offers.quantityOffers.tiers[0].discountValue = 90;
    assert.equal(offersProblem(offers), "");
    // a fixed amount is not a percentage
    assert.equal(offersProblem({ quantityOffers: { tiers: [{ quantity: 2, discountType: "fixed", discountValue: 5000 }] } }), "");
  });

  it("an upsell above 95%", () => {
    assert.match(offersProblem({ upsell: { discountType: "percent", discountValue: 96 } }), /Upsell: .* at most 95%/);
    assert.equal(offersProblem({ upsell: { discountType: "percent", discountValue: 95 } }), "");
  });

  it("promo codes: 0 or nothing, or above 90%; free shipping needs no value", () => {
    assert.match(promoCodeProblem({ code: "dz0", type: "percent", value: 0 }), /DZ0: enter a discount above 0/);
    assert.match(promoCodeProblem({ code: "x", type: "fixed", value: "" }), /above 0/);
    assert.match(promoCodeProblem({ code: "big", type: "percent", value: 95 }), /BIG: .* at most 90%/);
    assert.equal(promoCodeProblem({ code: "ok", type: "fixed", value: 5000 }), "");
    assert.equal(promoCodeProblem({ code: "ship", type: "free_shipping", value: 0 }), "");
    assert.match(
      offersProblem({ promos: { codes: [{ code: "A", type: "percent", value: 10 }, { code: "B", type: "percent", value: 0 }] } }),
      /Promo code B/,
    );
  });
});

describe("Smart Offers — save validation (offersProblem)", () => {
  const withTiers = (quantities) => ({
    quantityOffers: { enabled: true, tiers: quantities.map((quantity, i) => ({ id: `t${i}`, quantity })) },
    upsell: { enabled: false },
  });

  it("accepts distinct tier quantities", () => {
    assert.equal(offersProblem(withTiers([1, 2, 3])), "");
    assert.equal(offersProblem({}), "");
  });

  it("refuses two tiers with the same quantity, counted the way they are saved", () => {
    assert.match(offersProblem(withTiers([1, 2, 2])), /same quantity \(2\)/);
    assert.match(offersProblem(withTiers(["3", 3])), /same quantity \(3\)/);
    // both clamp to 50 when saved
    assert.match(offersProblem(withTiers([60, 50])), /same quantity \(50\)/);
  });

  it("refuses an enabled upsell without a product", () => {
    assert.match(offersProblem({ upsell: { enabled: true, variantId: "" } }), /Choose an upsell product/);
    assert.equal(offersProblem({ upsell: { enabled: false, variantId: "" } }), "");
  });
});

describe("Smart Offers — publish status", () => {
  const saved = normalizeOffers({
    quantityOffersJson: JSON.stringify({ ...DEFAULT_QUANTITY_OFFERS, enabled: true }),
    upsellJson: "{}",
    promoCodesJson: "{}",
  });

  it("is live when the storefront has the same public offers (any key order)", () => {
    const value = JSON.stringify(toPublicOffers(saved));
    assert.equal(offersPublishStatus(saved, value), "live");
    const reordered = Object.fromEntries(Object.entries(JSON.parse(value)).reverse());
    assert.equal(offersPublishStatus(saved, JSON.stringify(reordered)), "live");
  });

  it("is stale when the storefront has nothing, other offers, or junk", () => {
    assert.equal(offersPublishStatus(saved, null), "stale");
    assert.equal(offersPublishStatus(saved, "{bad"), "stale");
    const other = normalizeOffers({ quantityOffersJson: JSON.stringify({ ...DEFAULT_QUANTITY_OFFERS, enabled: true, heading: "x" }) });
    assert.equal(offersPublishStatus(saved, JSON.stringify(toPublicOffers(other))), "stale");
  });

  it("nothing enabled and nothing published is live; nothing enabled but something published is stale", () => {
    const off = normalizeOffers(null);
    assert.equal(offersPublishStatus(off, null), "live");
    assert.equal(offersPublishStatus(off, JSON.stringify(toPublicOffers(saved))), "stale");
  });

  it("keeps the upsell product handle (used by the storefront stock check)", () => {
    const o = normalizeOffers({ upsellJson: JSON.stringify({ enabled: true, variantId: "gid://shopify/ProductVariant/1", productHandle: "socks" }) });
    assert.equal(o.upsell.productHandle, "socks");
    assert.equal(toPublicOffers(o).upsell.productHandle, "socks");
  });
});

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

describe("Smart Offers — Form Placement & Reordering", () => {
  const sampleElements = [
    { id: "name", type: "text", label: "Full name", visible: true },
    { id: "phone", type: "phone", label: "Phone", visible: true },
    { id: "wilaya", type: "wilaya", label: "Wilaya", visible: true },
    { id: "commune", type: "commune", label: "Commune", visible: false },
    { id: "quantity", type: "quantity", label: "Quantity", visible: true },
  ];

  const baseOffers = () => ({
    quantityOffers: { ...DEFAULT_QUANTITY_OFFERS, enabled: true },
    upsell: { ...DEFAULT_UPSELL, enabled: true, variantId: "gid://shopify/ProductVariant/1" },
    promos: {
      ...DEFAULT_PROMOS,
      enabled: true,
      codes: [{ code: "DZ10", type: "percent", value: 10, minSubtotal: 0, enabled: true }],
    },
  });

  const idsOf = (items) =>
    items.map((x) => (x.kind === "offer" ? `offer:${x.key}` : `${x.kind}:${x.id}`));

  it("sanitizes position and order values safely", () => {
    assert.equal(sanitizeOfferPosition("top"), "top");
    assert.equal(sanitizeOfferPosition("after:phone"), "after:phone");
    assert.equal(sanitizeOfferPosition("after_summary"), "after_summary");
    assert.equal(sanitizeOfferPosition("after:bad space!", "top"), "top");
    assert.equal(sanitizeOfferOrder(25), 25);
    assert.equal(sanitizeOfferOrder("invalid", 10), 10);
  });

  it("builds default layout hiding quantity when Quantity Breaks are enabled", () => {
    const items = buildFormLayoutItems(sampleElements, baseOffers());
    assert.deepEqual(idsOf(items), [
      "offer:quantityOffers",
      "field:name",
      "field:phone",
      "field:wilaya",
      "offer:upsell",
      "offer:promos",
      "anchor:summary",
    ]);
  });

  it("moves offers smoothly with up/down arrows across offers, fields, and summary", () => {
    let offers = baseOffers();

    // Move promos UP above upsell (same slot, order swaps)
    offers = moveOfferBlock(sampleElements, offers, "promos", -1);
    assert.deepEqual(idsOf(buildFormLayoutItems(sampleElements, offers)), [
      "offer:quantityOffers",
      "field:name",
      "field:phone",
      "field:wilaya",
      "offer:promos",
      "offer:upsell",
      "anchor:summary",
    ]);
    assert.equal(offers.promos.position, "before_summary");
    assert.equal(offers.upsell.position, "before_summary");
    assert.ok(offers.promos.order < offers.upsell.order);

    // Move promos UP above wilaya -> placed after:phone
    offers = moveOfferBlock(sampleElements, offers, "promos", -1);
    assert.equal(offers.promos.position, "after:phone");
    assert.deepEqual(idsOf(buildFormLayoutItems(sampleElements, offers)), [
      "offer:quantityOffers",
      "field:name",
      "field:phone",
      "offer:promos",
      "field:wilaya",
      "offer:upsell",
      "anchor:summary",
    ]);

    // Move upsell DOWN below Order summary -> after_summary
    offers = moveOfferBlock(sampleElements, offers, "upsell", 1);
    assert.equal(offers.upsell.position, "after_summary");
    assert.deepEqual(idsOf(buildFormLayoutItems(sampleElements, offers)), [
      "offer:quantityOffers",
      "field:name",
      "field:phone",
      "offer:promos",
      "field:wilaya",
      "anchor:summary",
      "offer:upsell",
    ]);

    // Move quantityOffers DOWN below Full name -> after:name
    offers = moveOfferBlock(sampleElements, offers, "quantityOffers", 1);
    assert.equal(offers.quantityOffers.position, "after:name");
    assert.deepEqual(idsOf(buildFormLayoutItems(sampleElements, offers)), [
      "field:name",
      "offer:quantityOffers",
      "field:phone",
      "offer:promos",
      "field:wilaya",
      "anchor:summary",
      "offer:upsell",
    ]);

    // Reset restores defaults cleanly
    const reset = resetOfferPositions(offers);
    assert.equal(reset.quantityOffers.position, "top");
    assert.equal(reset.upsell.position, "before_summary");
    assert.equal(reset.promos.position, "before_summary");
  });

  it("falls back to before_summary when target field is hidden or deleted", () => {
    const offers = baseOffers();
    offers.upsell.position = "after:commune"; // commune is visible:false
    const items = buildFormLayoutItems(sampleElements, offers);
    const upIdx = items.findIndex((i) => i.kind === "offer" && i.key === "upsell");
    const sumIdx = items.findIndex((i) => i.kind === "anchor" && i.id === "summary");
    assert.ok(upIdx >= 0 && upIdx < sumIdx);
  });

  it("preserves position and order through normalizeOffers and toPublicOffers", () => {
    const normalized = normalizeOffers({
      quantityOffersJson: JSON.stringify({
        ...DEFAULT_QUANTITY_OFFERS,
        enabled: true,
        position: "after:phone",
        order: 15,
      }),
      upsellJson: JSON.stringify({
        ...DEFAULT_UPSELL,
        enabled: true,
        variantId: "gid://shopify/ProductVariant/99",
        position: "after_summary",
        order: 10,
      }),
      promoCodesJson: JSON.stringify({
        ...DEFAULT_PROMOS,
        enabled: true,
        position: "top",
        order: 5,
        codes: [{ code: "VIP10", type: "percent", value: 10, enabled: true }],
      }),
    });
    const pub = toPublicOffers(normalized);
    assert.equal(pub.quantityOffers.position, "after:phone");
    assert.equal(pub.quantityOffers.order, 15);
    assert.equal(pub.upsell.position, "after_summary");
    assert.equal(pub.upsell.order, 10);
    assert.equal(pub.promos.position, "top");
    assert.equal(pub.promos.order, 5);
  });

  it("never publishes the promo codes themselves to the storefront", () => {
    const normalized = normalizeOffers({
      quantityOffersJson: "{}",
      upsellJson: "{}",
      promoCodesJson: JSON.stringify({
        ...DEFAULT_PROMOS,
        enabled: true,
        codes: [{ code: "SECRET50", type: "percent", value: 50, enabled: true }],
      }),
    });
    const pub = toPublicOffers(normalized);
    assert.equal(pub.promos.enabled, true);
    assert.equal(pub.promos.codes, undefined);
    assert.ok(!JSON.stringify(pub).includes("SECRET50"));
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  communeAllowed,
  communeHasDesk,
  compileShipping,
  parsePrice,
  scriptSafeJson,
} from "../app/lib/shippingRules.js";
import {
  extractOrderOffers,
  formatCarrierStatus,
  normalizeStatusKey,
  shopifyEventForCarrierStatus,
} from "../app/lib/orders.js";
import {
  checkRateLimit,
  resetRateLimitStore,
} from "../app/lib/rateLimit.server.js";
import { decryptSecret, encryptSecret } from "../app/models/crypto.server.js";
import { normalizeConfig } from "../app/models/template.server.js";

describe("Shipping Rules", () => {
  const locations = [
    {
      code: 16,
      name: "Alger",
      communes: ["Alger Centre", "Bab El Oued"],
      desk: ["Alger Centre"],
    },
    {
      code: 1,
      name: "Adrar",
      communes: ["Adrar"],
      desk: [],
    },
  ];

  it("parses valid, zero, empty, and negative prices", () => {
    assert.equal(parsePrice("450"), 450);
    assert.equal(parsePrice("0"), 0);
    assert.equal(parsePrice(""), null);
    assert.equal(parsePrice("-100"), null);
    assert.equal(parsePrice("abc"), null);
  });

  it("compiles province rates and strips stop desk where unavailable", () => {
    const compiled = compileShipping({
      settings: {
        mode: "province",
        homeEnabled: true,
        deskEnabled: true,
        homeLabel: "Domicile",
        deskLabel: "Bureau",
      },
      rates: {
        16: { home: 500, desk: 350 },
        1: { home: 1200, desk: 900 }, // Adrar has no desk commune
      },
      locations,
    });
    assert.deepEqual(compiled.rates[16], { home: 500, desk: 350 });
    assert.deepEqual(compiled.rates[1], { home: 1200, desk: null });
    assert.equal(communeAllowed(locations, 16, "Alger Centre"), true);
    assert.equal(communeAllowed(locations, 16, "Fake"), false);
    assert.equal(communeHasDesk(locations, 16, "Alger Centre"), true);
    assert.equal(communeHasDesk(locations, 16, "Bab El Oued"), false);
  });

  it("escapes </script> safely in scriptSafeJson", () => {
    const out = scriptSafeJson({ text: "</script><img &>" });
    assert.ok(!out.includes("</script>"));
    assert.ok(!out.includes("<"));
    assert.ok(!out.includes(">"));
    assert.ok(!out.includes("&"));
    assert.deepEqual(JSON.parse(out), { text: "</script><img &>" });
  });
});

describe("Order & Carrier Status Helpers", () => {
  it("normalizes accented French Ecotrack statuses and maps Shopify events", () => {
    assert.equal(normalizeStatusKey("Payé et archivé"), "paye_et_archive");
    assert.equal(normalizeStatusKey("Prête à expédier"), "prete_a_expedier");
    assert.equal(shopifyEventForCarrierStatus("Livré"), "DELIVERED");
    assert.equal(shopifyEventForCarrierStatus("En livraison"), "OUT_FOR_DELIVERY");
    assert.equal(shopifyEventForCarrierStatus("Retour reçu"), "FAILURE");
    assert.equal(formatCarrierStatus("payé_et_archivé")?.tone, "success");
  });

  it("extracts Smart Offer and Promo Code indicators safely from order attribution", () => {
    assert.equal(extractOrderOffers(""), null);
    assert.equal(extractOrderOffers("not-json"), null);
    assert.equal(extractOrderOffers(JSON.stringify({ fbp: "fb.1.123" })), null);

    const parsed = extractOrderOffers(
      JSON.stringify({
        eventId: "cod_123",
        offers: {
          tierTitle: "2 pièces — -15%",
          tierQuantity: 2,
          tierDiscount: 1200,
          tierFreeShipping: true,
          promoCode: "DZ10",
          promoType: "percent",
          promoValue: 10,
          promoDiscount: 680,
          promoFreeShipping: false,
          upsellDiscount: 300,
        },
      }),
    );
    assert.deepEqual(parsed, {
      tierTitle: "2 pièces — -15%",
      tierQuantity: 2,
      tierDiscount: 1200,
      tierFreeShipping: true,
      promoCode: "DZ10",
      promoType: "percent",
      promoValue: 10,
      promoDiscount: 680,
      promoFreeShipping: false,
      upsellDiscount: 300,
      upsellPrice: null, // not recorded on older orders
      mainUnitDiscount: null, // not recorded on older orders
    });
    assert.equal(
      extractOrderOffers(JSON.stringify({ offers: { upsellPrice: 3600 } })).upsellPrice,
      3600,
    );
  });
});

describe("Rate Limiter", () => {
  it("enforces sliding window limit and isolates keys", () => {
    resetRateLimitStore();
    for (let i = 0; i < 3; i++) {
      const r = checkRateLimit("ip:shop:1.2.3.4", { limit: 3, windowMs: 60_000 });
      assert.equal(r.ok, true);
    }
    const blocked = checkRateLimit("ip:shop:1.2.3.4", {
      limit: 3,
      windowMs: 60_000,
    });
    assert.equal(blocked.ok, false);
    assert.ok(blocked.retryAfterSec >= 1);

    // Different IP is unaffected
    const other = checkRateLimit("ip:shop:5.6.7.8", {
      limit: 3,
      windowMs: 60_000,
    });
    assert.equal(other.ok, true);
  });
});

describe("Secret Encryption (AES-256-GCM)", () => {
  process.env.CARRIER_ENCRYPTION_KEY =
    "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";

  it("encrypts and decrypts secrets roundtrip with random IVs", () => {
    const a = encryptSecret("my-ecotrack-token-123");
    const b = encryptSecret("my-ecotrack-token-123");
    assert.notEqual(a, b);
    assert.equal(decryptSecret(a), "my-ecotrack-token-123");
    assert.equal(decryptSecret(b), "my-ecotrack-token-123");
  });

  it("throws cleanly on tampered or truncated ciphertext", () => {
    assert.throws(() => decryptSecret(""));
    assert.throws(() => decryptSecret("short"));
    const cipher = encryptSecret("secret");
    const tampered = cipher.slice(0, -2) + (cipher.endsWith("AA") ? "BB" : "AA");
    assert.throws(() => decryptSecret(tampered));
  });
});

describe("Form Template v1 -> v2 Normalization", () => {
  it("upgrades legacy v1 configs while preserving merchant choices", () => {
    const legacy = {
      appearance: "popup",
      language: "fr",
      title: "Mon Formulaire",
      elements: [
        { id: "name", type: "text", label: "Nom", required: true, visible: true },
        { id: "address", type: "text", label: "Old Address", visible: true },
      ],
      design: { buttonColor: "#ff0000" },
      thankYou: { mode: "shopify", text: "Merci!" },
    };

    const upgraded = normalizeConfig(legacy);
    assert.equal(upgraded.schemaVersion, 2);
    assert.equal(upgraded.appearance, "popup");
    assert.equal(upgraded.title, "Mon Formulaire");
    assert.equal(upgraded.design.buttonColor, "#ff0000");
    assert.equal(upgraded.thankYou.mode, "message");
    assert.ok(!upgraded.elements.some((e) => e.id === "address"));
    assert.ok(upgraded.elements.some((e) => e.id === "phone"));
    assert.ok(upgraded.summary.enabled);
    assert.ok(Array.isArray(upgraded.trustBadges.items));
  });

  it("preserves multiple custom fields up to MAX_CUSTOM_FIELDS and normalizes types", () => {
    const customList = Array.from({ length: 10 }, (_, i) => ({
      id: i === 0 ? "custom" : `custom_${i}`,
      type: i === 2 ? "invalid_type" : i === 3 ? "select" : "text",
      label: `Extra ${i + 1}`,
      options: i === 3 ? ["A", "B"] : [],
      visible: true,
    }));
    const upgraded = normalizeConfig({ elements: customList });
    const keptCustom = upgraded.elements.filter(
      (e) => e.id === "custom" || e.id.startsWith("custom_"),
    );
    assert.equal(keptCustom.length, 8);
    assert.equal(keptCustom[2].type, "text");
    assert.equal(keptCustom[3].optionsText, "A\nB");
  });
});

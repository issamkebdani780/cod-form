// Shared Smart Offers, Quantity Breaks, Order Bump Upsell, and Promo Code
// schema & calculation helpers. Keep free of server-only imports so both
// server-side pricing validation and Admin UI live previews match 100%.

export const DEFAULT_QUANTITY_OFFERS = {
  enabled: false,
  heading: "اختر العرض المناسب لك",
  tiers: [
    {
      id: "tier-1",
      quantity: 1,
      title: "قطعة واحدة",
      subtitle: "السعر العادي",
      badge: "",
      discountType: "percent", // percent | fixed
      discountValue: 0,
      freeShipping: false,
      isDefault: false,
    },
    {
      id: "tier-2",
      quantity: 2,
      title: "قطعتان — وفر 15%",
      subtitle: "وفر أكثر على الطلب الثاني",
      badge: "الأكثر طلباً",
      discountType: "percent",
      discountValue: 15,
      freeShipping: false,
      isDefault: true,
    },
    {
      id: "tier-3",
      quantity: 3,
      title: "3 قطع — وفر 25% + توصيل مجاني",
      subtitle: "أفضل قيمة مع توصيل مجاني لـ 58 ولاية",
      badge: "أفضل عرض",
      discountType: "percent",
      discountValue: 25,
      freeShipping: true,
      isDefault: false,
    },
  ],
};

export const FR_QUANTITY_OFFERS = {
  enabled: true,
  heading: "Choisissez votre offre",
  tiers: [
    {
      id: "tier-1",
      quantity: 1,
      title: "1 pièce",
      subtitle: "Prix standard",
      badge: "",
      discountType: "percent",
      discountValue: 0,
      freeShipping: false,
      isDefault: false,
    },
    {
      id: "tier-2",
      quantity: 2,
      title: "2 pièces — Économisez 15%",
      subtitle: "Idéal pour économiser",
      badge: "Plus populaire",
      discountType: "percent",
      discountValue: 15,
      freeShipping: false,
      isDefault: true,
    },
    {
      id: "tier-3",
      quantity: 3,
      title: "3 pièces — -25% + Livraison gratuite",
      subtitle: "Meilleur rapport qualité/prix",
      badge: "Meilleure offre",
      discountType: "percent",
      discountValue: 25,
      freeShipping: true,
      isDefault: false,
    },
  ],
};

export const DEFAULT_UPSELL = {
  enabled: false,
  heading: "عرض خاص لإضافة قطعة ثانية",
  badge: "خصم حصري",
  description: "أضف هذا المنتج لطلبك الآن بخصم خاص بدون مصاريف توصيل إضافية!",
  productId: "",
  variantId: "",
  productTitle: "",
  variantTitle: "",
  imageUrl: "",
  originalPrice: 0, // major currency units (e.g. DZD)
  discountType: "percent", // percent | fixed
  discountValue: 20,
  preselected: false,
};

export const DEFAULT_PROMOS = {
  enabled: false,
  placeholder: "أدخل كود التخفيض (اختياري)",
  codes: [],
};

export function normalizePromoCode(raw) {
  return String(raw || "")
    .trim()
    .toUpperCase()
    .replace(/\s+/g, "")
    .slice(0, 32);
}

/**
 * Computes unit discount and total discount for a given item price + quantity
 * using the active Quantity Break tier (if enabled and matched).
 */
export function computeQuantityOffer({
  unitPrice,
  quantity,
  quantityOffers,
}) {
  const qty = Math.max(1, Number(quantity) || 1);
  const price = Math.max(0, Number(unitPrice) || 0);
  const gross = price * qty;

  if (!quantityOffers?.enabled || !Array.isArray(quantityOffers.tiers)) {
    return {
      gross,
      discount: 0,
      net: gross,
      freeShipping: false,
      tier: null,
    };
  }

  // Exact quantity match first; fallback to highest tier <= qty if none exact
  const sorted = [...quantityOffers.tiers]
    .filter((t) => Number(t.quantity) > 0)
    .sort((a, b) => Number(a.quantity) - Number(b.quantity));
  let matched = sorted.find((t) => Number(t.quantity) === qty) || null;
  if (!matched) {
    for (const t of sorted) {
      if (Number(t.quantity) <= qty) matched = t;
    }
  }

  if (!matched) {
    return { gross, discount: 0, net: gross, freeShipping: false, tier: null };
  }

  const val = Math.max(0, Number(matched.discountValue) || 0);
  let discount = 0;
  if (matched.discountType === "fixed") {
    discount = Math.min(gross, Math.round(val));
  } else {
    const pct = Math.min(90, val);
    discount = Math.round((gross * pct) / 100);
  }

  return {
    gross,
    discount,
    net: Math.max(0, gross - discount),
    freeShipping: Boolean(matched.freeShipping),
    tier: matched,
  };
}

/**
 * Computes final price and savings for the 1-click Order Bump upsell.
 */
export function computeUpsellPrice({ originalPrice, discountType, discountValue }) {
  const base = Math.max(0, Number(originalPrice) || 0);
  const val = Math.max(0, Number(discountValue) || 0);
  let discount = 0;
  if (discountType === "fixed") {
    discount = Math.min(base, Math.round(val));
  } else {
    const pct = Math.min(95, val);
    discount = Math.round((base * pct) / 100);
  }
  return {
    originalPrice: base,
    discount,
    finalPrice: Math.max(0, base - discount),
  };
}

/**
 * Evaluates a promo code against the order subtotal (after tier discount).
 */
export function evaluatePromoCode({ rawCode, subtotal, promos }) {
  const code = normalizePromoCode(rawCode);
  if (!code || !promos?.enabled || !Array.isArray(promos.codes)) {
    return { valid: false, discount: 0, freeShipping: false, promo: null };
  }
  const match = promos.codes.find(
    (c) => c.enabled !== false && normalizePromoCode(c.code) === code,
  );
  if (!match) {
    return { valid: false, discount: 0, freeShipping: false, promo: null };
  }
  const minSub = Math.max(0, Number(match.minSubtotal) || 0);
  if (subtotal < minSub) {
    return {
      valid: false,
      reason: "min_subtotal",
      minSubtotal: minSub,
      discount: 0,
      freeShipping: false,
      promo: null,
    };
  }

  const val = Math.max(0, Number(match.value) || 0);
  let discount = 0;
  let freeShipping = false;
  if (match.type === "free_shipping") {
    freeShipping = true;
  } else if (match.type === "fixed") {
    discount = Math.min(subtotal, Math.round(val));
  } else {
    const pct = Math.min(90, val);
    discount = Math.round((subtotal * pct) / 100);
  }

  return {
    valid: true,
    discount,
    freeShipping,
    promo: match,
  };
}

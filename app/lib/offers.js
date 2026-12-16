// Shared Smart Offers, Quantity Breaks, Order Bump Upsell, and Promo Code
// schema & calculation helpers. Keep free of server-only imports so both
// server-side pricing validation and Admin UI live previews match 100%.

export const DEFAULT_OFFER_POSITIONS = {
  quantityOffers: { position: "top", order: 10 },
  upsell: { position: "before_summary", order: 20 },
  promos: { position: "before_summary", order: 30 },
};

export const OFFER_BLOCK_KEYS = ["quantityOffers", "upsell", "promos"];

const AFTER_FIELD_RE = /^after:[a-zA-Z0-9_-]{1,64}$/;

export function sanitizeOfferPosition(raw, fallback = "before_summary") {
  const val = String(raw || "").trim();
  if (
    val === "top" ||
    val === "before_summary" ||
    val === "after_summary" ||
    AFTER_FIELD_RE.test(val)
  ) {
    return val;
  }
  return fallback;
}

export function sanitizeOfferOrder(raw, fallback = 20) {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(0, Math.min(1000, Math.round(n)));
}

export const DEFAULT_QUANTITY_OFFERS = {
  enabled: false,
  position: DEFAULT_OFFER_POSITIONS.quantityOffers.position,
  order: DEFAULT_OFFER_POSITIONS.quantityOffers.order,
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
  position: DEFAULT_OFFER_POSITIONS.quantityOffers.position,
  order: DEFAULT_OFFER_POSITIONS.quantityOffers.order,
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

// most variants an upsell offers (sizes, colors…)
export const MAX_UPSELL_VARIANTS = 50;

export const DEFAULT_UPSELL = {
  enabled: false,
  position: DEFAULT_OFFER_POSITIONS.upsell.position,
  order: DEFAULT_OFFER_POSITIONS.upsell.order,
  heading: "عرض خاص لإضافة قطعة ثانية",
  badge: "خصم حصري",
  description: "أضف هذا المنتج لطلبك الآن بخصم خاص بدون مصاريف توصيل إضافية!",
  productId: "",
  variantId: "",
  variants: [], // [{ id, title, price, imageUrl }], the first is the default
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
  position: DEFAULT_OFFER_POSITIONS.promos.position,
  order: DEFAULT_OFFER_POSITIONS.promos.order,
  placeholder: "أدخل كود التخفيض (اختياري)",
  codes: [],
};

// the quantity a tier is saved with (normalizeOffers clamps it the same way)
export function tierQuantity(raw) {
  return Math.min(50, Math.max(1, parseInt(raw, 10) || 1));
}

// Settings that can't be saved as they are. Checked by the offers page before
// saving and again by the save action. Returns a message, or "".
export function offersProblem(offers) {
  const tiers = Array.isArray(offers?.quantityOffers?.tiers)
    ? offers.quantityOffers.tiers
    : [];
  const seen = new Set();
  for (const tier of tiers) {
    const qty = tierQuantity(tier?.quantity);
    if (seen.has(qty)) {
      return `Two bundle tiers have the same quantity (${qty}). Give each tier a different quantity.`;
    }
    seen.add(qty);
  }
  for (const tier of tiers) {
    if (tier?.discountType !== "fixed" && Number(tier?.discountValue) > MAX_TIER_PERCENT) {
      return `Bundle tier ${tierQuantity(tier.quantity)}x: a percentage discount can be at most ${MAX_TIER_PERCENT}%.`;
    }
  }
  const upsell = offers?.upsell;
  if (upsell?.enabled && !upsell?.variantId) {
    return "Choose an upsell product from your store before enabling 1-Click Upsell.";
  }
  if (upsell?.discountType !== "fixed" && Number(upsell?.discountValue) > MAX_UPSELL_PERCENT) {
    return `1-Click Upsell: a percentage discount can be at most ${MAX_UPSELL_PERCENT}%.`;
  }
  const codes = Array.isArray(offers?.promos?.codes) ? offers.promos.codes : [];
  for (const code of codes) {
    const problem = promoCodeProblem(code);
    if (problem) return problem;
  }
  return "";
}

// what the storefront and the server never go beyond (they cap at these)
export const MAX_TIER_PERCENT = 90;
export const MAX_PROMO_PERCENT = 90;
export const MAX_UPSELL_PERCENT = 95;

/** Why a promo code can't be offered as it is, or "" when it can. */
export function promoCodeProblem(promo) {
  const code = normalizePromoCode(promo?.code) || "This code";
  if (promo?.type === "free_shipping") return "";
  const value = Number(promo?.value);
  if (!Number.isFinite(value) || value <= 0) {
    return `Promo code ${code}: enter a discount above 0.`;
  }
  if (promo?.type !== "fixed" && value > MAX_PROMO_PERCENT) {
    return `Promo code ${code}: a percentage discount can be at most ${MAX_PROMO_PERCENT}%.`;
  }
  return "";
}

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

export function getVisibleFormFields(formElements, offers) {
  const qtyBreaksOn = Boolean(offers?.quantityOffers?.enabled);
  return (Array.isArray(formElements) ? formElements : []).filter(
    (el) => el && el.visible && !(el.type === "quantity" && qtyBreaksOn),
  );
}

/**
 * Builds the ordered list of form sections (visible fields, Smart Offer blocks,
 * and Order Summary anchor) matching the exact storefront render order.
 */
export function buildFormLayoutItems(formElements, offers) {
  const visibleFields = getVisibleFormFields(formElements, offers);
  const visibleIds = new Set(visibleFields.map((f) => f.id));

  const offerEntries = OFFER_BLOCK_KEYS.map((key, defaultIdx) => {
    const cfg = offers?.[key] || {};
    const def = DEFAULT_OFFER_POSITIONS[key];
    return {
      kind: "offer",
      key,
      enabled: Boolean(cfg.enabled),
      position: sanitizeOfferPosition(cfg.position, def.position),
      order: sanitizeOfferOrder(cfg.order, def.order),
      defaultIdx,
    };
  }).sort((a, b) => a.order - b.order || a.defaultIdx - b.defaultIdx);

  const buckets = {
    top: [],
    before_summary: [],
    after_summary: [],
  };
  const afterField = {};

  for (const entry of offerEntries) {
    if (entry.position === "top") {
      buckets.top.push(entry);
    } else if (entry.position === "after_summary") {
      buckets.after_summary.push(entry);
    } else if (entry.position.startsWith("after:")) {
      const targetId = entry.position.slice("after:".length);
      if (visibleIds.has(targetId)) {
        if (!afterField[targetId]) afterField[targetId] = [];
        afterField[targetId].push(entry);
      } else {
        buckets.before_summary.push(entry);
      }
    } else {
      buckets.before_summary.push(entry);
    }
  }

  const items = [...buckets.top];
  for (const field of visibleFields) {
    items.push({
      kind: "field",
      id: field.id,
      type: field.type,
      label: field.label || field.id,
    });
    if (afterField[field.id]) {
      items.push(...afterField[field.id]);
    }
  }
  items.push(...buckets.before_summary);
  items.push({ kind: "anchor", id: "summary", label: "Order summary" });
  items.push(...buckets.after_summary);
  return items;
}

/**
 * Converts a reordered layout list back into position + order values on offers.
 */
export function applyLayoutItemsToOffers(items, offers) {
  let lastFieldIndex = -1;
  for (let i = 0; i < items.length; i++) {
    if (items[i]?.kind === "field") lastFieldIndex = i;
  }

  let lastFieldId = null;
  let seenSummary = false;
  const slotCounts = {};
  const updates = {};

  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (!item) continue;
    if (item.kind === "field") {
      lastFieldId = item.id;
      continue;
    }
    if (item.kind === "anchor" && item.id === "summary") {
      seenSummary = true;
      continue;
    }
    if (item.kind === "offer") {
      let position;
      if (seenSummary) {
        position = "after_summary";
      } else if (lastFieldIndex === -1) {
        position = "before_summary";
      } else if (lastFieldId === null) {
        position = "top";
      } else if (i > lastFieldIndex) {
        position = "before_summary";
      } else {
        position = `after:${lastFieldId}`;
      }
      slotCounts[position] = (slotCounts[position] || 0) + 1;
      updates[item.key] = {
        position,
        order: slotCounts[position] * 10,
      };
    }
  }

  return {
    ...offers,
    quantityOffers: {
      ...offers.quantityOffers,
      ...(updates.quantityOffers || {}),
    },
    upsell: {
      ...offers.upsell,
      ...(updates.upsell || {}),
    },
    promos: {
      ...offers.promos,
      ...(updates.promos || {}),
    },
  };
}

/**
 * Moves a Smart Offer block up (delta = -1) or down (delta = +1) by one slot
 * inside the unified form layout.
 */
export function moveOfferBlock(formElements, offers, blockKey, delta) {
  const items = buildFormLayoutItems(formElements, offers);
  const idx = items.findIndex(
    (item) => item.kind === "offer" && item.key === blockKey,
  );
  const target = idx + delta;
  if (idx < 0 || target < 0 || target >= items.length) return offers;
  const next = [...items];
  [next[idx], next[target]] = [next[target], next[idx]];
  return applyLayoutItemsToOffers(next, offers);
}

export function resetOfferPositions(offers) {
  return {
    ...offers,
    quantityOffers: {
      ...offers.quantityOffers,
      ...DEFAULT_OFFER_POSITIONS.quantityOffers,
    },
    upsell: {
      ...offers.upsell,
      ...DEFAULT_OFFER_POSITIONS.upsell,
    },
    promos: {
      ...offers.promos,
      ...DEFAULT_OFFER_POSITIONS.promos,
    },
  };
}

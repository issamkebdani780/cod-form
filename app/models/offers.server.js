import prisma from "../db.server";
import {
  DEFAULT_OFFER_POSITIONS,
  DEFAULT_PROMOS,
  DEFAULT_QUANTITY_OFFERS,
  DEFAULT_UPSELL,
  normalizePromoCode,
  sanitizeOfferOrder,
  sanitizeOfferPosition,
} from "../lib/offers";

function safeParse(raw, fallback) {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : fallback;
  } catch {
    return fallback;
  }
}

function cleanTiers(rawTiers) {
  if (!Array.isArray(rawTiers) || rawTiers.length === 0) {
    return DEFAULT_QUANTITY_OFFERS.tiers;
  }
  const seen = new Set();
  const list = [];
  for (let i = 0; i < rawTiers.length && list.length < 5; i++) {
    const t = rawTiers[i] || {};
    const quantity = Math.min(50, Math.max(1, parseInt(t.quantity, 10) || 1));
    if (seen.has(quantity)) continue;
    seen.add(quantity);
    list.push({
      id: String(t.id || `tier-${quantity}`).slice(0, 32),
      quantity,
      title: String(t.title || `${quantity}x`).trim().slice(0, 80),
      subtitle: String(t.subtitle || "").trim().slice(0, 120),
      badge: String(t.badge || "").trim().slice(0, 36),
      discountType: t.discountType === "fixed" ? "fixed" : "percent",
      discountValue: Math.max(0, Math.min(100000, Number(t.discountValue) || 0)),
      freeShipping: Boolean(t.freeShipping),
      isDefault: Boolean(t.isDefault),
    });
  }
  return list.sort((a, b) => a.quantity - b.quantity);
}

function cleanPromos(rawCodes) {
  if (!Array.isArray(rawCodes)) return [];
  const seen = new Set();
  const list = [];
  for (const item of rawCodes) {
    if (list.length >= 30) break;
    const code = normalizePromoCode(item?.code);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    const type = ["percent", "fixed", "free_shipping"].includes(item?.type)
      ? item.type
      : "percent";
    list.push({
      code,
      type,
      value:
        type === "free_shipping"
          ? 0
          : Math.max(0, Math.min(100000, Number(item?.value) || 0)),
      minSubtotal: Math.max(0, Math.round(Number(item?.minSubtotal) || 0)),
      enabled: item?.enabled !== false,
    });
  }
  return list;
}

export function normalizeOffers(row) {
  const qRaw = row ? safeParse(row.quantityOffersJson, {}) : {};
  const uRaw = row ? safeParse(row.upsellJson, {}) : {};
  const pRaw = row ? safeParse(row.promoCodesJson, {}) : {};

  const quantityOffers = {
    enabled: Boolean(qRaw.enabled),
    position: sanitizeOfferPosition(
      qRaw.position,
      DEFAULT_OFFER_POSITIONS.quantityOffers.position,
    ),
    order: sanitizeOfferOrder(
      qRaw.order,
      DEFAULT_OFFER_POSITIONS.quantityOffers.order,
    ),
    heading: String(qRaw.heading || DEFAULT_QUANTITY_OFFERS.heading).slice(0, 80),
    tiers: cleanTiers(qRaw.tiers),
  };

  const upsell = {
    ...DEFAULT_UPSELL,
    ...uRaw,
    enabled: Boolean(uRaw.enabled),
    position: sanitizeOfferPosition(
      uRaw.position,
      DEFAULT_OFFER_POSITIONS.upsell.position,
    ),
    order: sanitizeOfferOrder(
      uRaw.order,
      DEFAULT_OFFER_POSITIONS.upsell.order,
    ),
    heading: String(uRaw.heading || DEFAULT_UPSELL.heading).slice(0, 100),
    badge: String(uRaw.badge || DEFAULT_UPSELL.badge).slice(0, 36),
    description: String(uRaw.description || DEFAULT_UPSELL.description).slice(
      0,
      180,
    ),
    productId: String(uRaw.productId || "").slice(0, 80),
    variantId: String(uRaw.variantId || "").slice(0, 80),
    productTitle: String(uRaw.productTitle || "").slice(0, 140),
    variantTitle: String(uRaw.variantTitle || "").slice(0, 100),
    imageUrl: String(uRaw.imageUrl || "").slice(0, 500),
    originalPrice: Math.max(0, Number(uRaw.originalPrice) || 0),
    discountType: uRaw.discountType === "fixed" ? "fixed" : "percent",
    discountValue: Math.max(0, Math.min(100000, Number(uRaw.discountValue) || 0)),
    preselected: Boolean(uRaw.preselected),
  };

  const promos = {
    enabled: Boolean(pRaw.enabled),
    position: sanitizeOfferPosition(
      pRaw.position,
      DEFAULT_OFFER_POSITIONS.promos.position,
    ),
    order: sanitizeOfferOrder(
      pRaw.order,
      DEFAULT_OFFER_POSITIONS.promos.order,
    ),
    placeholder: String(pRaw.placeholder || DEFAULT_PROMOS.placeholder).slice(
      0,
      80,
    ),
    codes: cleanPromos(pRaw.codes),
  };

  return { quantityOffers, upsell, promos };
}

export async function getOfferSettings(shop) {
  const row = await prisma.offerSettings.findUnique({ where: { shop } });
  return normalizeOffers(row);
}

export async function saveOfferSettings(shop, payload) {
  const normalized = normalizeOffers({
    quantityOffersJson: JSON.stringify(payload.quantityOffers || {}),
    upsellJson: JSON.stringify(payload.upsell || {}),
    promoCodesJson: JSON.stringify(payload.promos || {}),
  });

  await prisma.offerSettings.upsert({
    where: { shop },
    create: {
      shop,
      quantityOffersJson: JSON.stringify(normalized.quantityOffers),
      upsellJson: JSON.stringify(normalized.upsell),
      promoCodesJson: JSON.stringify(normalized.promos),
    },
    update: {
      quantityOffersJson: JSON.stringify(normalized.quantityOffers),
      upsellJson: JSON.stringify(normalized.upsell),
      promoCodesJson: JSON.stringify(normalized.promos),
    },
  });

  return normalized;
}

function sameVariant(a, b) {
  const digits = (v) => String(v || "").replace(/\D/g, "");
  return Boolean(digits(a)) && digits(a) === digits(b);
}

/**
 * Reads the upsell variant's live price from Shopify, so the price shown in the
 * form is the one the order will charge (createCodOrder uses the live price).
 * Returns the payload with upsell.originalPrice updated.
 */
export async function withLiveUpsellPrice(admin, payload) {
  const variantId = payload?.upsell?.variantId;
  if (!variantId) return payload;
  const gid = String(variantId).startsWith("gid://")
    ? variantId
    : `gid://shopify/ProductVariant/${String(variantId).replace(/\D/g, "")}`;
  const response = await admin.graphql(
    `#graphql
    query CodUpsellPrice($id: ID!) {
      productVariant(id: $id) {
        price
      }
    }`,
    { variables: { id: gid } },
  );
  const json = await response.json();
  const price = json.data?.productVariant?.price;
  if (price === undefined || price === null) return payload;
  return {
    ...payload,
    upsell: { ...payload.upsell, originalPrice: Number(price) || 0 },
  };
}

/**
 * products/update webhook: when the upsell variant's price changed, store the
 * new price. Returns the new offers when they changed (to republish), else null.
 */
export async function syncUpsellPriceFromProduct(shop, product) {
  const row = await prisma.offerSettings.findUnique({ where: { shop } });
  if (!row) return null;
  const offers = normalizeOffers(row);
  if (!offers.upsell.variantId) return null;

  const variant = (Array.isArray(product?.variants) ? product.variants : []).find(
    (v) => sameVariant(v.admin_graphql_api_id || v.id, offers.upsell.variantId),
  );
  if (!variant) return null;

  const price = Number(variant.price);
  if (!Number.isFinite(price) || price === offers.upsell.originalPrice) {
    return null;
  }
  return saveOfferSettings(shop, {
    ...offers,
    upsell: { ...offers.upsell, originalPrice: price },
  });
}

// Public projection published to app.metafields.cod.offers
export function toPublicOffers(offers) {
  const activePromos = (offers.promos?.codes || []).filter((c) => c.enabled);
  const upsellReady = Boolean(offers.upsell?.enabled && offers.upsell?.variantId);
  const hasAnything =
    offers.quantityOffers.enabled ||
    upsellReady ||
    (offers.promos.enabled && activePromos.length > 0);

  if (!hasAnything) return null;

  return {
    quantityOffers: offers.quantityOffers.enabled
      ? offers.quantityOffers
      : { enabled: false, tiers: [] },
    upsell: upsellReady
      ? offers.upsell
      : { enabled: false },
    // the codes themselves stay private: the form checks a code through
    // the app proxy (/apps/cod/promo), never against a list in the page
    promos:
      offers.promos.enabled && activePromos.length > 0
        ? {
            enabled: true,
            position: offers.promos.position,
            order: offers.promos.order,
            placeholder: offers.promos.placeholder,
          }
        : { enabled: false },
  };
}

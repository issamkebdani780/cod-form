import prisma from "../db.server";
import {
  DEFAULT_OFFER_POSITIONS,
  DEFAULT_PROMOS,
  DEFAULT_QUANTITY_OFFERS,
  DEFAULT_UPSELL,
  MAX_UPSELL_VARIANTS,
  normalizePromoCode,
  sanitizeOfferOrder,
  sanitizeOfferPosition,
  tierQuantity,
} from "../lib/offers";
import { stableStringify } from "../lib/stableJson";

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
    const quantity = tierQuantity(t.quantity);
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

const variantLabel = (title) =>
  title && title !== "Default Title" ? String(title).slice(0, 100) : "";

/**
 * The variants the customer can choose for the upsell, the first one being the
 * default. Offers saved before variants were a list have only variantId: that
 * one variant becomes the list (removing the product clears both).
 */
function cleanUpsellVariants(uRaw) {
  const raw =
    Array.isArray(uRaw.variants) && uRaw.variants.length
      ? uRaw.variants
    : uRaw.variantId
      ? [
          {
            id: uRaw.variantId,
            title: uRaw.variantTitle,
            price: uRaw.originalPrice,
            imageUrl: "",
          },
        ]
      : [];
  const seen = new Set();
  const list = [];
  for (const v of raw) {
    if (list.length >= MAX_UPSELL_VARIANTS) break;
    const id = String(v?.id || "").slice(0, 80);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    list.push({
      id,
      title: variantLabel(v.title),
      price: Math.max(0, Number(v.price) || 0),
      imageUrl: String(v.imageUrl || "").slice(0, 500),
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

  const upsellVariants = cleanUpsellVariants(uRaw);
  const firstVariant = upsellVariants[0] || null;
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
    productId: firstVariant ? String(uRaw.productId || "").slice(0, 80) : "",
    // variantId / variantTitle / originalPrice: the default (first) variant,
    // kept for older storefront scripts that know a single variant
    variants: upsellVariants,
    variantId: firstVariant ? firstVariant.id : "",
    // the storefront checks stock with /products/<handle>.js
    productHandle: firstVariant
      ? String(uRaw.productHandle || "").slice(0, 255)
      : "",
    productTitle: firstVariant
      ? String(uRaw.productTitle || "").slice(0, 140)
      : "",
    variantTitle: firstVariant ? firstVariant.title : "",
    imageUrl: firstVariant ? String(uRaw.imageUrl || "").slice(0, 500) : "",
    originalPrice: firstVariant ? firstVariant.price : 0,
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

const toVariantGid = (id) =>
  String(id).startsWith("gid://")
    ? String(id)
    : `gid://shopify/ProductVariant/${String(id).replace(/\D/g, "")}`;

/**
 * Reads the upsell variants from Shopify: their live price (the price the
 * order charges, see createCodOrder), titles and images, and the product
 * details shown in the form, including the handle the storefront uses to
 * check stock. Variants deleted in Shopify, or of another product than the
 * first one, are dropped. Returns the payload with those upsell fields updated.
 */
export async function withLiveUpsellPrice(admin, payload) {
  const upsell = payload?.upsell;
  const wanted = cleanUpsellVariants(upsell || {});
  if (wanted.length === 0) return payload;
  const response = await admin.graphql(
    `#graphql
    query CodUpsellPrice($ids: [ID!]!) {
      nodes(ids: $ids) {
        ... on ProductVariant {
          id
          title
          price
          image {
            url(transform: { maxWidth: 160 })
          }
          product {
            id
            title
            handle
            featuredImage {
              url(transform: { maxWidth: 160 })
            }
          }
        }
      }
    }`,
    { variables: { ids: wanted.map((v) => toVariantGid(v.id)) } },
  );
  const json = await response.json();
  const found = (json.data?.nodes || []).filter(
    (v) => v?.id && v.price !== undefined && v.price !== null,
  );
  if (found.length === 0) return payload;
  const product = found[0].product || {};
  const variants = found
    .filter((v) => !product.id || v.product?.id === product.id)
    .map((v) => ({
      id: v.id,
      title: variantLabel(v.title),
      price: Number(v.price) || 0,
      imageUrl: v.image?.url || "",
    }));
  return {
    ...payload,
    upsell: {
      ...upsell,
      variants,
      variantId: variants[0].id,
      originalPrice: variants[0].price,
      variantTitle: variants[0].title,
      ...(product.id ? { productId: product.id } : {}),
      ...(product.handle ? { productHandle: product.handle } : {}),
      ...(product.title ? { productTitle: product.title } : {}),
      imageUrl:
        product.featuredImage?.url ||
        variants[0].imageUrl ||
        upsell.imageUrl ||
        "",
    },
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
  if (offers.upsell.variants.length === 0) return null;

  const productVariants = Array.isArray(product?.variants) ? product.variants : [];
  let matched = false;
  let priceChanged = false;
  const variants = offers.upsell.variants.map((stored) => {
    const variant = productVariants.find((v) =>
      sameVariant(v.admin_graphql_api_id || v.id, stored.id),
    );
    if (!variant) return stored;
    matched = true;
    const price = Number(variant.price);
    if (!Number.isFinite(price) || price === stored.price) return stored;
    priceChanged = true;
    return { ...stored, price };
  });
  if (!matched) return null;

  const handle = String(product.handle || "") || offers.upsell.productHandle;
  if (!priceChanged && handle === offers.upsell.productHandle) return null;
  return saveOfferSettings(shop, {
    ...offers,
    upsell: { ...offers.upsell, variants, productHandle: handle },
  });
}

// Compares saved offers with what the storefront uses (the raw "offers"
// metafield value, null when absent): "live" or "stale".
export function offersPublishStatus(offers, publishedValue) {
  const expected = toPublicOffers(offers);
  if (!publishedValue) return expected ? "stale" : "live";
  let published;
  try {
    published = JSON.parse(publishedValue);
  } catch {
    return "stale";
  }
  return expected && stableStringify(expected) === stableStringify(published)
    ? "live"
    : "stale";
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

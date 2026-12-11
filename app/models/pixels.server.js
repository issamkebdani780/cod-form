import prisma from "../db.server";
import { encryptSecret } from "./crypto.server";

export const PIXEL_PLATFORMS = ["meta", "tiktok", "snapchat"];
export const PURCHASE_TRIGGERS = ["on_submit", "on_confirm"];
// How the platform's catalogue feed names a product. Ads that use a catalogue
// (Advantage+, dynamic retargeting) only match when the id we send is the id
// the feed uses. The merchant never picks this: see catalogSettingsFor.
//   product          the Shopify product id
//   variant          the Shopify variant id
//   shopify_catalog  shopify_<COUNTRY>_<product>_<variant>, which is how the
//                    Shopify Facebook & Instagram channel builds a Meta feed
export const CATALOG_ID_FORMATS = ["product", "variant", "shopify_catalog"];
const MAX_PIXELS = 15;

// a Shopify id may arrive as a number or as gid://shopify/Product/123
export function numericShopifyId(value) {
  const text = String(value ?? "").trim();
  if (!text) return "";
  const last = text.split("/").pop();
  return /^\d+$/.test(last) ? last : "";
}

/**
 * The product id to send to the platform, in its catalogue's format.
 * @param {{ catalogIdFormat?: string, catalogCountry?: string } | null} pixel
 * @param {{ productId?: any, variantId?: any }} [item]
 */
export function catalogContentId(pixel, item = {}) {
  const { productId, variantId } = item;
  const product = numericShopifyId(productId);
  const variant = numericShopifyId(variantId);
  const format = pixel?.catalogIdFormat;
  if (format === "variant") return variant || product;
  if (format === "shopify_catalog") {
    const country = String(pixel?.catalogCountry || "").trim().toUpperCase();
    // without the country or the variant the feed id cannot be built: send
    // the product id rather than an id that matches nothing
    if (country && product && variant) {
      return `shopify_${country}_${product}_${variant}`;
    }
    return product;
  }
  return product;
}

/**
 * The catalogue id format a pixel uses, chosen automatically: a Meta catalogue
 * synced by Shopify names products shopify_<COUNTRY>_<product>_<variant>;
 * TikTok and Snapchat feeds use the product id.
 */
export function catalogSettingsFor(platform, shopCountry) {
  const country = String(shopCountry || "").trim().toUpperCase();
  if (platform === "meta" && /^[A-Z]{2}$/.test(country)) {
    return { catalogIdFormat: "shopify_catalog", catalogCountry: country };
  }
  return { catalogIdFormat: "product", catalogCountry: "" };
}

export class PixelError extends Error {
  constructor(message) {
    super(message);
  }
}

function cleanPixelId(platform, raw) {
  const value = String(raw || "").trim();
  if (!value) throw new PixelError("Enter your Pixel ID.");
  if (platform === "meta" && !/^\d{5,25}$/.test(value)) {
    throw new PixelError("A Meta Pixel ID is digits only (e.g. 123456789012345).");
  }
  if (platform === "tiktok" && !/^[A-Za-z0-9_-]{6,40}$/.test(value)) {
    throw new PixelError("This TikTok Pixel ID looks wrong (e.g. CXXXXXXXXXXXXXXX).");
  }
  if (platform === "snapchat" && !/^[A-Za-z0-9-]{8,64}$/.test(value)) {
    throw new PixelError("This Snapchat Pixel ID looks wrong (e.g. xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx).");
  }
  return value;
}

function toSummary(row) {
  return {
    id: row.id,
    platform: row.platform,
    pixelId: row.pixelId,
    hasCapi: Boolean(row.accessTokenCipher),
    tokenHint: row.tokenHint,
    testEventCode: row.testEventCode,
    enabled: row.enabled,
    purchaseTrigger: row.purchaseTrigger,
    lastEventAt: row.lastEventAt ? row.lastEventAt.toISOString() : null,
    lastError: row.lastError,
  };
}

// Public-only projection safe to publish to storefront metafields (NO secrets!)
export function toPublicPixelConfig(rows) {
  return rows
    .filter((r) => r.enabled)
    .map((r) => ({
      platform: r.platform,
      pixelId: r.pixelId,
      purchaseTrigger: r.purchaseTrigger === "on_confirm" ? "on_confirm" : "on_submit",
      catalogIdFormat: CATALOG_ID_FORMATS.includes(r.catalogIdFormat)
        ? r.catalogIdFormat
        : "product",
      catalogCountry: String(r.catalogCountry || "").toUpperCase(),
    }));
}

export async function listPixels(shop) {
  const rows = await prisma.pixelConfig.findMany({
    where: { shop },
    orderBy: { createdAt: "desc" },
  });
  return rows.map(toSummary);
}

export async function getPublicPixels(shop) {
  const rows = await prisma.pixelConfig.findMany({
    where: { shop, enabled: true },
    orderBy: { createdAt: "asc" },
  });
  return toPublicPixelConfig(rows);
}

/**
 * Meta pixels saved before the shop's country was known send the plain
 * product id; give them the Shopify catalogue format. Returns how many changed.
 */
export async function fillMissingCatalogCountry(shop, shopCountry) {
  const settings = catalogSettingsFor("meta", shopCountry);
  if (settings.catalogIdFormat !== "shopify_catalog") return 0;
  const result = await prisma.pixelConfig.updateMany({
    where: { shop, platform: "meta", catalogCountry: "" },
    data: settings,
  });
  return result.count;
}

/**
 * Adds or updates a pixel. Only what the merchant must decide is asked:
 * platform, Pixel ID, an optional Conversions API token, an optional test
 * code and whether Purchase waits for the order to be confirmed.
 */
export async function savePixel({ shop, id = "", input, shopCountry = "" }) {
  const platform = String(input.platform || "").toLowerCase();
  if (!PIXEL_PLATFORMS.includes(platform)) {
    throw new PixelError("Choose Meta, TikTok, or Snapchat.");
  }

  const pixelId = cleanPixelId(platform, input.pixelId);
  const testEventCode = String(input.testEventCode || "").trim().slice(0, 80);
  const purchaseTrigger = PURCHASE_TRIGGERS.includes(input.purchaseTrigger)
    ? input.purchaseTrigger
    : "on_submit";
  const rawToken = String(input.accessToken || "").trim();
  if (rawToken && /\s/.test(rawToken)) {
    throw new PixelError("The access token must not contain spaces. Copy it again.");
  }

  const existing = id
    ? await prisma.pixelConfig.findFirst({ where: { id: String(id), shop } })
    : null;
  if (id && !existing) throw new PixelError("Pixel not found.");

  const duplicate = await prisma.pixelConfig.findFirst({
    where: { shop, platform, pixelId },
  });
  if (duplicate && duplicate.id !== existing?.id) {
    throw new PixelError("This pixel is already added.");
  }

  if (!existing) {
    const count = await prisma.pixelConfig.count({ where: { shop } });
    if (count >= MAX_PIXELS) {
      throw new PixelError(`You can add up to ${MAX_PIXELS} pixels.`);
    }
  }

  const willHaveToken = Boolean(rawToken || existing?.accessTokenCipher);
  if (purchaseTrigger === "on_confirm" && !willHaveToken) {
    throw new PixelError(
      "Add the Conversions API access token to send Purchase when you confirm the order.",
    );
  }

  const data = {
    platform,
    pixelId,
    testEventCode,
    purchaseTrigger,
    ...catalogSettingsFor(platform, shopCountry || existing?.catalogCountry),
    ...(rawToken
      ? { accessTokenCipher: encryptSecret(rawToken), tokenHint: rawToken.slice(-4) }
      : {}),
  };

  if (existing) {
    // a new token is a fresh start: forget the previous error
    const updated = await prisma.pixelConfig.update({
      where: { id: existing.id },
      data: rawToken ? { ...data, lastError: "" } : data,
    });
    return toSummary(updated);
  }

  const created = await prisma.pixelConfig.create({
    data: { shop, enabled: true, ...data },
  });
  return toSummary(created);
}

export async function removePixelToken({ shop, id }) {
  const existing = await prisma.pixelConfig.findFirst({
    where: { id: String(id || ""), shop },
  });
  if (!existing) throw new PixelError("Pixel not found.");
  const updated = await prisma.pixelConfig.update({
    where: { id: existing.id },
    // without a token the server cannot send Purchase on confirmation
    data: {
      accessTokenCipher: "",
      tokenHint: "",
      lastError: "",
      purchaseTrigger: "on_submit",
    },
  });
  return toSummary(updated);
}

export async function togglePixel({ shop, id, enabled }) {
  const existing = await prisma.pixelConfig.findFirst({
    where: { id: String(id || ""), shop },
  });
  if (!existing) throw new PixelError("Pixel not found.");

  const updated = await prisma.pixelConfig.update({
    where: { id: existing.id },
    data: { enabled: Boolean(enabled) },
  });
  return toSummary(updated);
}

export async function deletePixel({ shop, id }) {
  const result = await prisma.pixelConfig.deleteMany({
    where: { id: String(id || ""), shop },
  });
  return result.count > 0;
}

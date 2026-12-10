import prisma from "../db.server";
import { encryptSecret } from "./crypto.server";

export const PIXEL_PLATFORMS = ["meta", "tiktok", "snapchat"];
export const PURCHASE_TRIGGERS = ["on_submit", "on_confirm"];

export class PixelError extends Error {
  constructor(message) {
    super(message);
  }
}

function cleanPixelId(platform, raw) {
  const value = String(raw || "").trim();
  if (!value) throw new PixelError("Enter a Pixel ID.");
  if (platform === "meta" && !/^\d{5,25}$/.test(value)) {
    throw new PixelError("Meta Pixel ID should be digits only (e.g. 123456789012345).");
  }
  if (platform === "tiktok" && !/^[A-Za-z0-9_-]{6,40}$/.test(value)) {
    throw new PixelError("TikTok Pixel ID format looks invalid.");
  }
  if (platform === "snapchat" && !/^[A-Za-z0-9-]{8,64}$/.test(value)) {
    throw new PixelError("Snapchat Pixel ID format looks invalid.");
  }
  return value;
}

function toSummary(row) {
  return {
    id: row.id,
    platform: row.platform,
    label: row.label,
    pixelId: row.pixelId,
    hasCapi: Boolean(row.accessTokenCipher),
    tokenHint: row.tokenHint,
    testEventCode: row.testEventCode,
    enabled: row.enabled,
    trackPurchase: row.trackPurchase,
    trackInitiateCheckout: row.trackInitiateCheckout,
    trackAddToCart: row.trackAddToCart,
    trackViewContent: row.trackViewContent,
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
      trackPurchase: Boolean(r.trackPurchase),
      trackInitiateCheckout: Boolean(r.trackInitiateCheckout),
      trackAddToCart: Boolean(r.trackAddToCart),
      trackViewContent: Boolean(r.trackViewContent),
      purchaseTrigger: r.purchaseTrigger === "on_confirm" ? "on_confirm" : "on_submit",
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

export async function savePixel({ shop, id = "", input }) {
  const platform = String(input.platform || "").toLowerCase();
  if (!PIXEL_PLATFORMS.includes(platform)) {
    throw new PixelError("Choose Meta, TikTok, or Snapchat.");
  }

  const pixelId = cleanPixelId(platform, input.pixelId);
  const label = String(input.label || "").trim().slice(0, 60);
  const testEventCode = String(input.testEventCode || "").trim().slice(0, 80);
  const purchaseTrigger = PURCHASE_TRIGGERS.includes(input.purchaseTrigger)
    ? input.purchaseTrigger
    : "on_submit";
  const rawToken = String(input.accessToken || "").trim();
  const clearToken = Boolean(input.clearToken);

  const count = await prisma.pixelConfig.count({ where: { shop } });
  if (!id && count >= 15) {
    throw new PixelError("Maximum of 15 pixels per store reached.");
  }

  const common = {
    platform,
    label,
    pixelId,
    testEventCode,
    enabled: input.enabled !== false,
    trackPurchase: Boolean(input.trackPurchase),
    trackInitiateCheckout: Boolean(input.trackInitiateCheckout),
    trackAddToCart: Boolean(input.trackAddToCart),
    trackViewContent: Boolean(input.trackViewContent),
    purchaseTrigger,
  };

  if (id) {
    const existing = await prisma.pixelConfig.findFirst({
      where: { id: String(id), shop },
    });
    if (!existing) throw new PixelError("Pixel configuration not found.");

    const willHaveToken =
      !clearToken && Boolean(rawToken || existing.accessTokenCipher);
    if (purchaseTrigger === "on_confirm" && !willHaveToken) {
      throw new PixelError(
        'Server CAPI Access Token is required when Purchase trigger is set to "On order confirmation".',
      );
    }

    const tokenPatch = clearToken
      ? { accessTokenCipher: "", tokenHint: "" }
      : rawToken
        ? {
            accessTokenCipher: encryptSecret(rawToken),
            tokenHint: rawToken.slice(-4),
          }
        : {};

    const updated = await prisma.pixelConfig.update({
      where: { id: existing.id },
      data: { ...common, ...tokenPatch },
    });
    return toSummary(updated);
  }

  if (purchaseTrigger === "on_confirm" && !rawToken) {
    throw new PixelError(
      'Server CAPI Access Token is required when Purchase trigger is set to "On order confirmation".',
    );
  }

  const created = await prisma.pixelConfig.create({
    data: {
      shop,
      ...common,
      accessTokenCipher: rawToken ? encryptSecret(rawToken) : "",
      tokenHint: rawToken ? rawToken.slice(-4) : "",
    },
  });
  return toSummary(created);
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

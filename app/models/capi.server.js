// Server-side Conversions API (CAPI) dispatcher for Meta, TikTok, and Snapchat.
// Hashes customer PII with SHA-256 and forwards matching event_id + cookies
// (_fbp, _fbc, _ttp, _scid) for high Event Match Quality and deduplication.
import { createHash, randomUUID } from "node:crypto";
import prisma from "../db.server";
import { decryptSecret } from "./crypto.server";

const REQUEST_TIMEOUT_MS = 8000;

function sha256(value) {
  const normalized = String(value || "")
    .trim()
    .toLowerCase();
  if (!normalized) return undefined;
  return createHash("sha256").update(normalized).digest("hex");
}

function normalizeDigitsPhone(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (!digits) return "";
  if (digits.startsWith("0") && digits.length === 10) return `213${digits.slice(1)}`;
  return digits;
}

function splitName(fullName) {
  const parts = String(fullName || "")
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  return {
    firstName: parts[0] || "",
    lastName: parts.slice(1).join(" ") || "",
  };
}

async function postJson(url, { headers = {}, body }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...headers },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const text = await response.text();
    let json = null;
    try {
      json = text ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    return { ok: response.ok, status: response.status, data: json, raw: text };
  } finally {
    clearTimeout(timer);
  }
}

async function sendMetaPurchase(pixel, token, payload) {
  const { firstName, lastName } = splitName(payload.customerName);
  const phoneDigits = normalizeDigitsPhone(payload.phone);
  const userData = {
    ...(phoneDigits ? { ph: [sha256(phoneDigits)] } : {}),
    ...(firstName ? { fn: [sha256(firstName)] } : {}),
    ...(lastName ? { ln: [sha256(lastName)] } : {}),
    ...(payload.wilayaName ? { st: [sha256(payload.wilayaName)] } : {}),
    ...(payload.commune ? { ct: [sha256(payload.commune)] } : {}),
    country: [sha256("dz")],
    ...(payload.orderId ? { external_id: [sha256(payload.orderId)] } : {}),
    ...(payload.ip ? { client_ip_address: payload.ip } : {}),
    ...(payload.userAgent ? { client_user_agent: payload.userAgent } : {}),
    ...(payload.fbp ? { fbp: payload.fbp } : {}),
    ...(payload.fbc ? { fbc: payload.fbc } : {}),
  };

  const body = {
    data: [
      {
        event_name: "Purchase",
        event_time: Math.floor(Date.now() / 1000),
        event_id: payload.eventId,
        action_source: "website",
        ...(payload.sourceUrl ? { event_source_url: payload.sourceUrl } : {}),
        user_data: userData,
        custom_data: {
          currency: payload.currency || "DZD",
          value: Number(payload.total || 0),
          content_type: "product",
          content_name: payload.productTitle || undefined,
          content_ids: payload.productId ? [String(payload.productId)] : undefined,
          num_items: Number(payload.quantity || 1),
          order_id: payload.orderName || undefined,
        },
      },
    ],
    ...(pixel.testEventCode ? { test_event_code: pixel.testEventCode } : {}),
  };

  const url = `https://graph.facebook.com/v21.0/${encodeURIComponent(pixel.pixelId)}/events?access_token=${encodeURIComponent(token)}`;
  const res = await postJson(url, { body });
  if (res.ok && !res.data?.error) {
    return { ok: true };
  }
  const msg =
    res.data?.error?.error_user_msg ||
    res.data?.error?.message ||
    `Meta CAPI HTTP ${res.status}`;
  return { ok: false, error: msg };
}

async function sendTikTokPurchase(pixel, token, payload) {
  const phoneDigits = normalizeDigitsPhone(payload.phone);
  const body = {
    event_source: "web",
    event_source_id: pixel.pixelId,
    ...(pixel.testEventCode ? { test_event_code: pixel.testEventCode } : {}),
    data: [
      {
        event: "CompletePayment",
        event_time: Math.floor(Date.now() / 1000),
        event_id: payload.eventId,
        user: {
          ...(phoneDigits ? { phone: sha256(`+${phoneDigits}`) } : {}),
          ...(payload.orderId ? { external_id: sha256(payload.orderId) } : {}),
          ...(payload.ip ? { ip: payload.ip } : {}),
          ...(payload.userAgent ? { user_agent: payload.userAgent } : {}),
          ...(payload.ttp ? { ttp: payload.ttp } : {}),
        },
        page: {
          ...(payload.sourceUrl ? { url: payload.sourceUrl } : {}),
        },
        properties: {
          currency: payload.currency || "DZD",
          value: Number(payload.total || 0),
          contents: [
            {
              content_id: String(payload.productId || payload.orderName || "cod"),
              content_type: "product",
              content_name: payload.productTitle || "COD Product",
              quantity: Number(payload.quantity || 1),
              price: Number(payload.total || 0),
            },
          ],
        },
      },
    ],
  };

  const res = await postJson(
    "https://business-api.tiktok.com/open_api/v1.3/event/track/",
    {
      headers: { "Access-Token": token },
      body,
    },
  );
  if (res.ok && (res.data?.code === 0 || res.data?.code === undefined)) {
    return { ok: true };
  }
  return {
    ok: false,
    error: res.data?.message || `TikTok Events API HTTP ${res.status}`,
  };
}

async function sendSnapchatPurchase(pixel, token, payload) {
  const phoneDigits = normalizeDigitsPhone(payload.phone);
  const body = {
    data: [
      {
        event_name: "PURCHASE",
        action_source: "WEB",
        event_time: Math.floor(Date.now() / 1000),
        event_id: payload.eventId,
        ...(payload.sourceUrl ? { event_source_url: payload.sourceUrl } : {}),
        user_data: {
          ...(phoneDigits ? { ph: [sha256(phoneDigits)] } : {}),
          ...(payload.ip ? { client_ip_address: payload.ip } : {}),
          ...(payload.userAgent ? { client_user_agent: payload.userAgent } : {}),
          ...(payload.scid ? { sc_cookie1: payload.scid } : {}),
        },
        custom_data: {
          currency: payload.currency || "DZD",
          value: String(Number(payload.total || 0)),
          num_items: String(Number(payload.quantity || 1)),
          order_id: payload.orderName || undefined,
        },
      },
    ],
  };

  const url = `https://tr.snapchat.com/v3/${encodeURIComponent(pixel.pixelId)}/events?access_token=${encodeURIComponent(token)}`;
  const res = await postJson(url, { body });
  if (res.ok && res.data?.status !== "FAILED") {
    return { ok: true };
  }
  return {
    ok: false,
    error: res.data?.reason || res.data?.message || `Snapchat CAPI HTTP ${res.status}`,
  };
}

async function dispatchToPixel(pixel, payload) {
  if (!pixel.accessTokenCipher) {
    return { ok: false, skipped: true, error: "No server CAPI token configured." };
  }
  let token;
  try {
    token = decryptSecret(pixel.accessTokenCipher);
  } catch {
    return { ok: false, error: "Could not decrypt CAPI token." };
  }

  let res;
  try {
    if (pixel.platform === "meta") {
      res = await sendMetaPurchase(pixel, token, payload);
    } else if (pixel.platform === "tiktok") {
      res = await sendTikTokPurchase(pixel, token, payload);
    } else if (pixel.platform === "snapchat") {
      res = await sendSnapchatPurchase(pixel, token, payload);
    } else {
      return { ok: false, error: `Unsupported platform ${pixel.platform}` };
    }
  } catch (error) {
    res = { ok: false, error: error?.message || "CAPI network request failed" };
  }

  await prisma.pixelConfig
    .update({
      where: { id: pixel.id },
      data: res.ok
        ? { lastEventAt: new Date(), lastError: "" }
        : { lastError: String(res.error || "Unknown error").slice(0, 240) },
    })
    .catch(() => {});

  return res;
}

/**
 * Fires server-side Purchase events to all active CAPI-configured pixels for
 * the shop matching `trigger` ("on_submit" | "on_confirm").
 * Safe to invoke fire-and-forget: never throws.
 */
export async function dispatchPurchaseCapi({ shop, trigger = "on_submit", payload }) {
  try {
    const pixels = await prisma.pixelConfig.findMany({
      where: {
        shop,
        enabled: true,
        trackPurchase: true,
        purchaseTrigger: trigger,
        accessTokenCipher: { not: "" },
      },
    });
    if (pixels.length === 0) return { sent: 0, failed: 0 };

    const enriched = {
      ...payload,
      eventId: payload.eventId || `cod_${randomUUID()}`,
    };

    const results = await Promise.all(
      pixels.map((pixel) => dispatchToPixel(pixel, enriched)),
    );
    const sent = results.filter((r) => r.ok).length;
    return { sent, failed: results.length - sent };
  } catch (error) {
    console.error("CAPI dispatch error:", error);
    return { sent: 0, failed: 1 };
  }
}

/**
 * Sends a single synthetic test Purchase event for a specific PixelConfig so
 * merchants can verify their CAPI token in Meta / TikTok / Snapchat Events Manager.
 */
export async function sendTestPixelEvent({ shop, pixelId: rowId }) {
  const pixel = await prisma.pixelConfig.findFirst({
    where: { id: String(rowId || ""), shop },
  });
  if (!pixel) return { ok: false, error: "Pixel not found." };
  if (!pixel.accessTokenCipher) {
    return {
      ok: false,
      error: "Add a Server CAPI Access Token to this pixel before testing.",
    };
  }

  return dispatchToPixel(pixel, {
    eventId: `cod_test_${Date.now()}`,
    orderId: "test-order",
    orderName: "#COD-TEST",
    customerName: "Test Customer",
    phone: "0550000000",
    wilayaName: "Alger",
    commune: "Alger Centre",
    productId: "test-product",
    productTitle: "Test COD Order",
    quantity: 1,
    total: 2500,
    currency: "DZD",
    sourceUrl: `https://${shop}/products/test`,
  });
}

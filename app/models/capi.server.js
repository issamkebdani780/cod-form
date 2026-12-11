// Server-side Conversions API (CAPI) dispatcher for Meta, TikTok, and Snapchat.
// Normalises and hashes customer PII with SHA-256 and forwards the browser's
// event_id + ad cookies (_fbp, _fbc, _ttp, _scid) so the platform matches the
// buyer well and counts the browser and server Purchase as one conversion.
import { createHash, randomUUID } from "node:crypto";
import prisma from "../db.server";
import { decryptSecret } from "./crypto.server";
import { catalogContentId } from "./pixels.server";

const REQUEST_TIMEOUT_MS = 8000;
export const META_GRAPH_VERSION = "v25.0";

function sha256(normalized) {
  if (!normalized) return undefined;
  return createHash("sha256").update(normalized).digest("hex");
}

// Meta: lowercase, no spaces or punctuation (letters of any alphabet are kept)
function normalizeText(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFC")
    .replace(/[^\p{L}\p{N}]/gu, "");
}

// digits with the country code (Algeria by default for a local 0XXXXXXXXX)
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
    firstName: normalizeText(parts[0]),
    lastName: normalizeText(parts.slice(1).join("")),
  };
}

const unixNow = () => Math.floor(Date.now() / 1000);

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

/** @typedef {{ testEventCode?: string, validateOnly?: boolean }} SendOptions */

/** @param {SendOptions} [options] */
async function sendMetaPurchase(pixel, token, payload, options = {}) {
  const { testEventCode } = options;
  const contentId = catalogContentId(pixel, payload);
  const quantity = Number(payload.quantity || 1);
  const { firstName, lastName } = splitName(payload.customerName);
  const phoneDigits = normalizeDigitsPhone(payload.phone);
  const userData = {
    ...(phoneDigits ? { ph: [sha256(phoneDigits)] } : {}),
    ...(firstName ? { fn: [sha256(firstName)] } : {}),
    ...(lastName ? { ln: [sha256(lastName)] } : {}),
    ...(normalizeText(payload.wilayaName) ? { st: [sha256(normalizeText(payload.wilayaName))] } : {}),
    ...(normalizeText(payload.commune) ? { ct: [sha256(normalizeText(payload.commune))] } : {}),
    country: [sha256("dz")],
    // the same buyer always gets the same id, which is what external_id is for
    ...(phoneDigits ? { external_id: [sha256(phoneDigits)] } : {}),
    ...(payload.ip ? { client_ip_address: payload.ip } : {}),
    ...(payload.userAgent ? { client_user_agent: payload.userAgent } : {}),
    ...(payload.fbp ? { fbp: payload.fbp } : {}),
    ...(payload.fbc ? { fbc: payload.fbc } : {}),
  };

  const body = {
    data: [
      {
        event_name: "Purchase",
        event_time: unixNow(),
        event_id: payload.eventId,
        action_source: "website",
        ...(payload.sourceUrl ? { event_source_url: payload.sourceUrl } : {}),
        user_data: userData,
        custom_data: {
          currency: payload.currency || "DZD",
          value: Number(payload.total || 0),
          content_type: "product",
          content_name: payload.productTitle || undefined,
          content_ids: contentId ? [contentId] : undefined,
          contents: contentId ? [{ id: contentId, quantity }] : undefined,
          num_items: quantity,
          order_id: payload.orderName || undefined,
        },
      },
    ],
    ...(testEventCode ? { test_event_code: testEventCode } : {}),
  };

  const url = `https://graph.facebook.com/${META_GRAPH_VERSION}/${encodeURIComponent(pixel.pixelId)}/events?access_token=${encodeURIComponent(token)}`;
  const res = await postJson(url, { body });
  if (res.ok && !res.data?.error) {
    // Meta accepts the event but may still explain a problem (e.g. a test
    // code that matches no open Test Events session)
    const messages = Array.isArray(res.data?.messages) ? res.data.messages : [];
    return { ok: true, warning: messages.join(" ") };
  }
  const msg =
    res.data?.error?.error_user_msg ||
    res.data?.error?.message ||
    `Meta CAPI HTTP ${res.status}`;
  return { ok: false, error: msg };
}

/** @param {SendOptions} [options] */
async function sendTikTokPurchase(pixel, token, payload, options = {}) {
  const { testEventCode } = options;
  const contentId = catalogContentId(pixel, payload);
  const phoneDigits = normalizeDigitsPhone(payload.phone);
  const quantity = Number(payload.quantity || 1);
  const total = Number(payload.total || 0);
  const body = {
    event_source: "web",
    event_source_id: pixel.pixelId,
    ...(testEventCode ? { test_event_code: testEventCode } : {}),
    data: [
      {
        event: "CompletePayment",
        event_time: unixNow(),
        event_id: payload.eventId,
        user: {
          // E.164 before hashing
          ...(phoneDigits ? { phone: sha256(`+${phoneDigits}`) } : {}),
          ...(phoneDigits ? { external_id: sha256(phoneDigits) } : {}),
          ...(payload.ip ? { ip: payload.ip } : {}),
          ...(payload.userAgent ? { user_agent: payload.userAgent } : {}),
          ...(payload.ttp ? { ttp: payload.ttp } : {}),
        },
        page: {
          ...(payload.sourceUrl ? { url: payload.sourceUrl } : {}),
        },
        properties: {
          currency: payload.currency || "DZD",
          value: total,
          content_type: "product",
          ...(payload.orderName ? { order_id: payload.orderName } : {}),
          contents: [
            {
              content_id: contentId || String(payload.orderName || "cod"),
              content_type: "product",
              content_name: payload.productTitle || "COD Product",
              quantity,
              price: quantity > 0 ? total / quantity : total,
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

/** @param {SendOptions} [options] */
async function sendSnapchatPurchase(pixel, token, payload, options = {}) {
  const { validateOnly } = options;
  const contentId = catalogContentId(pixel, payload);
  const phoneDigits = normalizeDigitsPhone(payload.phone);
  const body = {
    data: [
      {
        event_name: "PURCHASE",
        action_source: "WEB",
        event_time: unixNow(),
        event_id: payload.eventId,
        ...(payload.sourceUrl ? { event_source_url: payload.sourceUrl } : {}),
        user_data: {
          ...(phoneDigits ? { ph: [sha256(phoneDigits)] } : {}),
          ...(phoneDigits ? { external_id: [sha256(phoneDigits)] } : {}),
          ...(payload.ip ? { client_ip_address: payload.ip } : {}),
          ...(payload.userAgent ? { client_user_agent: payload.userAgent } : {}),
          ...(payload.scid ? { sc_cookie1: payload.scid } : {}),
        },
        custom_data: {
          currency: payload.currency || "DZD",
          value: String(Number(payload.total || 0)),
          num_items: String(Number(payload.quantity || 1)),
          order_id: payload.orderName || undefined,
          ...(contentId ? { content_ids: [contentId] } : {}),
        },
      },
    ],
  };

  // the validate endpoint checks the event without counting it
  const path = validateOnly ? "events/validate" : "events";
  const url = `https://tr.snapchat.com/v3/${encodeURIComponent(pixel.pixelId)}/${path}?access_token=${encodeURIComponent(token)}`;
  const res = await postJson(url, { body });
  if (res.ok && res.data?.status !== "FAILED" && res.data?.status !== "INVALID") {
    return { ok: true };
  }
  return {
    ok: false,
    error: res.data?.reason || res.data?.message || `Snapchat CAPI HTTP ${res.status}`,
  };
}

/** @param {SendOptions} [options] */
async function dispatchToPixel(pixel, payload, options = {}) {
  if (!pixel.accessTokenCipher) {
    return { ok: false, skipped: true, error: "No Conversions API token." };
  }
  let token;
  try {
    token = decryptSecret(pixel.accessTokenCipher);
  } catch {
    return { ok: false, error: "Could not read the saved token. Paste it again." };
  }

  let res;
  try {
    if (pixel.platform === "meta") {
      res = await sendMetaPurchase(pixel, token, payload, options);
    } else if (pixel.platform === "tiktok") {
      res = await sendTikTokPurchase(pixel, token, payload, options);
    } else if (pixel.platform === "snapchat") {
      res = await sendSnapchatPurchase(pixel, token, payload, options);
    } else {
      return { ok: false, error: `Unsupported platform ${pixel.platform}` };
    }
  } catch (error) {
    res = {
      ok: false,
      error:
        error?.name === "AbortError"
          ? "The ad platform did not answer in time."
          : error?.message || "CAPI network request failed",
    };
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
 * Fires server-side Purchase events to all active pixels with a token for
 * the shop matching `trigger` ("on_submit" | "on_confirm").
 * Safe to invoke fire-and-forget: never throws.
 */
export async function dispatchPurchaseCapi({ shop, trigger = "on_submit", payload }) {
  try {
    const pixels = await prisma.pixelConfig.findMany({
      where: {
        shop,
        enabled: true,
        purchaseTrigger: trigger,
        accessTokenCipher: { not: "" },
      },
    });
    if (pixels.length === 0) return { sent: 0, failed: 0 };

    const enriched = {
      ...payload,
      eventId: payload.eventId || `cod_${randomUUID()}`,
    };

    // real orders never carry the test code: a forgotten code would turn
    // every sale into test traffic that the ad platform does not count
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

const TEST_CODE_HELP = {
  meta: "Events Manager → your pixel → Test events → copy the test code",
  tiktok: "TikTok Events Manager → your pixel → Test events → copy the test code",
};

/**
 * Sends one test Purchase so the merchant can check the token. It is only sent
 * as a test (Meta / TikTok test code, Snapchat validate endpoint), so it never
 * counts as a real sale.
 */
export async function sendTestPixelEvent({ shop, pixelId: rowId }) {
  const pixel = await prisma.pixelConfig.findFirst({
    where: { id: String(rowId || ""), shop },
  });
  if (!pixel) return { ok: false, error: "Pixel not found." };
  if (!pixel.accessTokenCipher) {
    return {
      ok: false,
      error: "Add the Conversions API access token to this pixel before testing.",
    };
  }
  if (pixel.platform !== "snapchat" && !pixel.testEventCode) {
    return {
      ok: false,
      error: `Add a test event code first (${TEST_CODE_HELP[pixel.platform]}), so the test is not counted as a real sale.`,
    };
  }

  return dispatchToPixel(
    pixel,
    {
      eventId: `cod_test_${Date.now()}`,
      orderName: "#COD-TEST",
      customerName: "Test Customer",
      phone: "0550000000",
      wilayaName: "Alger",
      commune: "Alger Centre",
      productId: "0",
      variantId: "0",
      productTitle: "Test COD Order",
      quantity: 1,
      total: 2500,
      currency: "DZD",
      sourceUrl: `https://${shop}/products/test`,
    },
    pixel.platform === "snapchat"
      ? { validateOnly: true }
      : { testEventCode: pixel.testEventCode },
  );
}

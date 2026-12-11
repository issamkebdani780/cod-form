import { authenticate } from "../shopify.server";
import { createCodOrder, OrderError } from "../models/order.server";
import {
  checkRateLimit,
  clientIp,
  rateLimitedResponse as rateLimited,
} from "../lib/rateLimit.server";

// Storefront URL:  https://<shop>/apps/cod/submit
// Shopify forwards it to: <app proxy url>/submit  (this route), signed by Shopify.

// Visiting the URL in a browser is a quick health check for the app proxy.
export const loader = async ({ request }) => {
  await authenticate.public.appProxy(request);
  return Response.json({ ok: true, message: "COD app proxy is working" });
};

// The IP is only a hint (see clientIp): the per-IP limit is keyed with the
// browser's user agent too, and the phone number gets its own limit.

export const action = async ({ request }) => {
  // verifies Shopify's signature, so only real storefront requests get through
  const { admin, session } = await authenticate.public.appProxy(request);

  if (!admin || !session) {
    return Response.json({ ok: false, error: "unavailable" }, { status: 401 });
  }

  const ip = clientIp(request);
  const userAgent = request.headers.get("user-agent") || "";
  const shopRate = checkRateLimit(`shop:${session.shop}`, {
    limit: 120,
    windowMs: 60_000,
  });
  if (!shopRate.ok) return rateLimited(shopRate);
  if (ip) {
    const ipRate = checkRateLimit(`ip:${session.shop}:${ip}:${userAgent}`, {
      limit: 6,
      windowMs: 60_000,
    });
    if (!ipRate.ok) return rateLimited(ipRate);
  }

  let input;
  try {
    input = await request.json();
  } catch {
    return Response.json({ ok: false, error: "invalid" }, { status: 400 });
  }
  if (!input || typeof input !== "object") {
    return Response.json({ ok: false, error: "invalid" }, { status: 400 });
  }

  const phoneDigits = String(input.phone || "").replace(/\D/g, "").slice(-9);
  if (phoneDigits) {
    const phoneRate = checkRateLimit(`phone:${session.shop}:${phoneDigits}`, {
      limit: 3,
      windowMs: 60_000,
    });
    if (!phoneRate.ok) return rateLimited(phoneRate);
  }

  try {
    const result = await createCodOrder({
      admin,
      shop: session.shop,
      input,
      ip,
      userAgent,
    });
    return Response.json({
      ok: true,
      orderName: result.orderName,
      eventId: result.eventId,
      total: result.total,
    });
  } catch (error) {
    if (error instanceof OrderError) {
      const status =
        error.code === "shopify" ? 502 : error.code === "blocked" ? 403 : 400;
      return Response.json({ ok: false, error: error.code }, { status });
    }
    console.error(error);
    return Response.json({ ok: false, error: "server" }, { status: 500 });
  }
};

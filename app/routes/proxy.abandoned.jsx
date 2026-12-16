import { authenticate } from "../shopify.server";
import { OrderError } from "../models/order.server";
import { saveAbandonedOrder } from "../models/abandoned.server";
import {
  checkRateLimit,
  clientIp,
  rateLimitedResponse as rateLimited,
} from "../lib/rateLimit.server";

// Storefront URL:  https://<shop>/apps/cod/abandoned   (POST, the form's data)
// The form sends what the customer typed once the phone number is complete,
// then again when it changes (at most every few seconds): the merchant sees it
// as an abandoned order until the customer orders.
export const action = async ({ request }) => {
  const { admin, session } = await authenticate.public.appProxy(request);
  if (!admin || !session) {
    return Response.json({ ok: false, error: "unavailable" }, { status: 401 });
  }

  const shopRate = checkRateLimit(`abandoned-shop:${session.shop}`, {
    limit: 300,
    windowMs: 60_000,
  });
  if (!shopRate.ok) return rateLimited(shopRate);

  const ip = clientIp(request);
  const userAgent = request.headers.get("user-agent") || "";
  if (ip) {
    const ipRate = checkRateLimit(`abandoned:${session.shop}:${ip}:${userAgent}`, {
      limit: 20,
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

  try {
    const res = await saveAbandonedOrder({
      admin,
      shop: session.shop,
      input,
      ip,
      userAgent,
    });
    return Response.json({ ok: true, saved: res.saved });
  } catch (error) {
    if (error instanceof OrderError) {
      return Response.json({ ok: false, error: error.code }, { status: 400 });
    }
    console.error("Saving an abandoned order failed:", error);
    return Response.json({ ok: false, error: "server" }, { status: 500 });
  }
};

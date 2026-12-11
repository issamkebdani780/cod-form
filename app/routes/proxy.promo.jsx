import { authenticate } from "../shopify.server";
import { getOfferSettings } from "../models/offers.server";
import { normalizePromoCode } from "../lib/offers";
import {
  checkRateLimit,
  clientIp,
  rateLimitedResponse,
} from "../lib/rateLimit.server";

// Storefront URL:  https://<shop>/apps/cod/promo   (POST { code })
// Checks one promo code, so the codes never have to be published in the page.
// The order itself re-checks the code (createCodOrder), this only drives the form.
export const action = async ({ request }) => {
  const { session } = await authenticate.public.appProxy(request);
  if (!session) {
    return Response.json({ ok: false, error: "unavailable" }, { status: 401 });
  }

  const shopRate = checkRateLimit(`promo-shop:${session.shop}`, {
    limit: 300,
    windowMs: 60_000,
  });
  if (!shopRate.ok) return rateLimitedResponse(shopRate);

  const ip = clientIp(request);
  const userAgent = request.headers.get("user-agent") || "";
  const ipRate = checkRateLimit(`promo:${session.shop}:${ip}:${userAgent}`, {
    limit: 10,
    windowMs: 60_000,
  });
  if (!ipRate.ok) return rateLimitedResponse(ipRate);

  let input;
  try {
    input = await request.json();
  } catch {
    return Response.json({ ok: false, error: "invalid" }, { status: 400 });
  }

  const code = normalizePromoCode(input?.code);
  const offers = await getOfferSettings(session.shop);
  const match =
    code && offers.promos.enabled
      ? offers.promos.codes.find((c) => c.enabled && c.code === code)
      : null;
  if (!match) {
    return Response.json({ ok: false, error: "invalid" });
  }

  return Response.json({
    ok: true,
    promo: {
      code: match.code,
      type: match.type,
      value: match.value,
      minSubtotal: match.minSubtotal,
    },
  });
};

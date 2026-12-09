import { authenticate } from "../shopify.server";
import { createCodOrder, OrderError } from "../models/order.server";

// Storefront URL:  https://<shop>/apps/cod/submit
// Shopify forwards it to: <app proxy url>/submit  (this route), signed by Shopify.

// Visiting the URL in a browser is a quick health check for the app proxy.
export const loader = async ({ request }) => {
  await authenticate.public.appProxy(request);
  return Response.json({ ok: true, message: "COD app proxy is working" });
};

function clientIp(request) {
  // best effort: the first address in X-Forwarded-For
  const header = request.headers.get("x-forwarded-for") || "";
  return header.split(",")[0].trim() || null;
}

export const action = async ({ request }) => {
  // verifies Shopify's signature, so only real storefront requests get through
  const { admin, session } = await authenticate.public.appProxy(request);

  if (!admin || !session) {
    return Response.json({ ok: false, error: "unavailable" }, { status: 401 });
  }

  let input;
  try {
    input = await request.json();
  } catch {
    return Response.json({ ok: false, error: "invalid" }, { status: 400 });
  }

  try {
    const result = await createCodOrder({
      admin,
      shop: session.shop,
      input,
      ip: clientIp(request),
    });
    return Response.json({ ok: true, orderName: result.orderName });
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

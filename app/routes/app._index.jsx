import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { getCarrierSummary } from "../models/carrier.server";
import { getSettings } from "../models/shipping.server";
import { ensureDefaultTemplate } from "../models/template.server";

// First visit: nothing connected and nothing saved -> start with the delivery
// company (the app then loads wilayas, communes, stop desks and prices).
// Afterwards there is only one form, so the app opens straight on its builder.
export const loader = async ({ request }) => {
  const { session, redirect } = await authenticate.admin(request);
  const shop = session.shop;

  const [carrier, settings] = await Promise.all([
    getCarrierSummary(shop),
    getSettings(shop),
  ]);
  if (!carrier && !settings.exists) return redirect("/app/shipping");

  const template = await ensureDefaultTemplate(shop);
  return redirect(`/app/templates/${template.id}`);
};

export default function Index() {
  return null;
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};

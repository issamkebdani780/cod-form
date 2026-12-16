// The form builder used to live at /app/templates/:id. It moved to
// /app/builder/:id so Shopify's app menu highlights "Form builder" while it is
// open; old links and bookmarks land on the new address.
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";

export const loader = async ({ request, params }) => {
  const { redirect } = await authenticate.admin(request);
  return redirect(`/app/builder/${encodeURIComponent(params.id || "")}`);
};

export default function OldTemplateAddress() {
  return null;
}

export const headers = (headersArgs) => boundary.headers(headersArgs);

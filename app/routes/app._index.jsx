import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { ensureDefaultTemplate } from "../models/template.server";

// There is only one form: opening the app goes straight to its builder.
export const loader = async ({ request }) => {
  const { session, redirect } = await authenticate.admin(request);
  const template = await ensureDefaultTemplate(session.shop);
  return redirect(`/app/templates/${template.id}`);
};

export default function Index() {
  return null;
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { ensureDefaultTemplate } from "../models/template.server";

export const loader = async ({ request }) => {
  const { session, redirect } = await authenticate.admin(request);
  const template = await ensureDefaultTemplate(session.shop);
  return redirect(`/app/templates/${template.id}`);
};

export default function BuilderRedirect() {
  return null;
}

export const headers = (headersArgs) => boundary.headers(headersArgs);

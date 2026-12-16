import { Outlet, useLoaderData, useRouteError } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { AppProvider } from "@shopify/shopify-app-react-router/react";
import { authenticate } from "../shopify.server";
import uiStyles from "../styles/ui.css?url";

// the look shared by every admin page (see components/ui.jsx)
export const links = () => [{ rel: "stylesheet", href: uiStyles }];

export const loader = async ({ request }) => {
  await authenticate.admin(request);

  // eslint-disable-next-line no-undef
  return { apiKey: process.env.SHOPIFY_API_KEY || "" };
};

export default function App() {
  const { apiKey } = useLoaderData();

  return (
    <AppProvider apiKey={apiKey}>
      <s-app-nav>
        {/* @ts-expect-error rel="home" marks the App Bridge nav home link; it is missing from the Polaris types */}
        <s-link href="/app" rel="home">Home</s-link>
        <s-link href="/app/builder">Form builder</s-link>
        <s-link href="/app/offers">Smart offers &amp; upsells</s-link>
        <s-link href="/app/orders">Orders</s-link>
        <s-link href="/app/shipping">Shipping &amp; delivery</s-link>
        <s-link href="/app/pixels">Pixels &amp; tracking</s-link>
        <s-link href="/app/google-sheets">Google Sheets</s-link>
        <s-link href="/app/blocked">Anti-fraud</s-link>
      </s-app-nav>
      <Outlet />
    </AppProvider>
  );
}

// Shopify needs React Router to catch some thrown responses, so that their headers are included in the response.
export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};

/* eslint-disable react/prop-types */
import { useFetcher, useLoaderData, useRouteError } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { createCodOrder, OrderError } from "../models/order.server";

const MESSAGES = {
  name: "Enter a name.",
  phone: "Invalid phone number. Use an Algerian mobile number (05, 06 or 07).",
  wilaya: "Enter a wilaya code.",
  commune: "Enter a commune.",
  product: "The product or variant was not found.",
  unavailable: "This product is out of stock.",
  blocked: "This phone number is blocked.",
  area: "We do not deliver to this wilaya (no price set on the Shipping fees page).",
  desk: "Stop desk delivery is not available for this commune.",
  duplicate:
    "An order with this phone number was placed in the last 10 minutes. Use a different number to test again.",
};

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);

  const response = await admin.graphql(
    `#graphql
    query CodTestProduct {
      products(first: 25) {
        nodes {
          id
          title
          isGiftCard
          variants(first: 25) {
            nodes {
              id
              title
              availableForSale
            }
          }
        }
      }
    }`,
  );
  const json = await response.json();
  const products = json.data?.products?.nodes ?? [];

  // pick the first in-stock variant, preferring normal products over gift cards
  const pick = (allowGiftCards) => {
    for (const p of products) {
      if (p.isGiftCard && !allowGiftCards) continue;
      const v = p.variants.nodes.find((x) => x.availableForSale);
      if (v) return { first: p, variant: v };
    }
    return null;
  };
  const picked = pick(false) || pick(true);
  const first = picked?.first ?? null;
  const variant = picked?.variant ?? null;

  const orders = await prisma.codOrder.findMany({
    where: { shop: session.shop },
    orderBy: { createdAt: "desc" },
    take: 10,
  });

  return {
    product:
      first && variant
        ? {
            id: first.id,
            title: first.title,
            variantId: variant.id,
            variantTitle: variant.title,
          }
        : null,
    orders: orders.map((o) => ({
      id: o.id,
      orderName: o.orderName,
      customerName: o.customerName,
      phone: o.phone,
      wilayaCode: o.wilayaCode,
      commune: o.commune,
      total: o.total,
      status: o.status,
      createdAt: o.createdAt.toISOString().replace("T", " ").slice(0, 16),
    })),
  };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const form = await request.formData();

  try {
    const result = await createCodOrder({
      admin,
      shop: session.shop,
      input: Object.fromEntries(form),
    });
    return { ok: true, orderName: result.orderName };
  } catch (error) {
    if (error instanceof OrderError) {
      const text =
        error.code === "shopify"
          ? `Shopify said: ${error.message}`
          : MESSAGES[error.code] || error.code;
      return { ok: false, error: text };
    }
    console.error(error);
    return {
      ok: false,
      error: "Unexpected error. Check the terminal for details.",
    };
  }
};

const inputStyle = {
  width: "100%",
  padding: "8px 10px",
  border: "1px solid #c9cccf",
  borderRadius: 8,
  fontSize: 14,
  boxSizing: "border-box",
};

function Field({ label, name, defaultValue, type = "text" }) {
  return (
    <label style={{ display: "block", marginBottom: 12, fontSize: 13 }}>
      <div style={{ marginBottom: 4 }}>{label}</div>
      <input
        style={inputStyle}
        type={type}
        name={name}
        defaultValue={defaultValue}
      />
    </label>
  );
}

export default function TestOrder() {
  const { product, orders } = useLoaderData();
  const fetcher = useFetcher();
  const busy = fetcher.state !== "idle";
  const result = fetcher.data;

  return (
    <s-page heading="Test order">
      <s-section heading="Create a test order">
        {!product ? (
          <s-paragraph>
            No in-stock product was found in your dev store. Add a product with
            inventory in Products, then reload this page.
          </s-paragraph>
        ) : (
          <fetcher.Form method="post">
            <input type="hidden" name="productId" value={product.id} />
            <input type="hidden" name="variantId" value={product.variantId} />
            <s-paragraph>
              Product: {product.title} ({product.variantTitle})
            </s-paragraph>
            <div style={{ height: 8 }} />
            <Field label="Name" name="name" defaultValue="Test Client" />
            <Field label="Phone" name="phone" defaultValue="0550123456" />
            <Field label="Wilaya code" name="wilayaCode" defaultValue="16" />
            <Field label="Wilaya name" name="wilayaName" defaultValue="Alger" />
            <Field label="Commune" name="commune" defaultValue="Alger Centre" />
            <Field
              label="Custom field (optional)"
              name="custom"
              defaultValue="Call me after 5 pm"
            />
            <input type="hidden" name="customLabel" value="Note" />
            <Field
              label="Quantity"
              name="quantity"
              type="number"
              defaultValue="1"
            />
            <label style={{ display: "block", marginBottom: 12, fontSize: 13 }}>
              <div style={{ marginBottom: 4 }}>Delivery type</div>
              <select style={inputStyle} name="deliveryType">
                <option value="home">Home delivery</option>
                <option value="desk">Stop desk</option>
              </select>
            </label>
            <button type="submit" disabled={busy}>
              {busy ? "Creating..." : "Create test order"}
            </button>
          </fetcher.Form>
        )}

        {result && (
          <div style={{ marginTop: 16 }}>
            <s-banner tone={result.ok ? "success" : "critical"}>
              {result.ok
                ? `Order ${result.orderName} created. Check Orders in your Shopify admin.`
                : result.error}
            </s-banner>
          </div>
        )}
      </s-section>

      <s-section heading="Latest orders created by the app">
        {orders.length === 0 ? (
          <s-paragraph>No orders yet.</s-paragraph>
        ) : (
          <div style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", fontSize: 13, textAlign: "left" }}>
              <thead>
                <tr>
                  <th>Order</th>
                  <th>Customer</th>
                  <th>Phone</th>
                  <th>Wilaya</th>
                  <th>Commune</th>
                  <th>Total</th>
                  <th>Status</th>
                  <th>Created</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id}>
                    <td>{o.orderName}</td>
                    <td>{o.customerName}</td>
                    <td>{o.phone}</td>
                    <td>{o.wilayaCode}</td>
                    <td>{o.commune}</td>
                    <td>{o.total}</td>
                    <td>{o.status}</td>
                    <td>{o.createdAt}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </s-section>
    </s-page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
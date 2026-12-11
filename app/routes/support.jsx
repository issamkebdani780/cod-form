import { useLoaderData } from "react-router";
import { supportEmail } from "../lib/support.server";

export const loader = () => ({ email: supportEmail() });

const pageStyle = {
  maxWidth: 760,
  margin: "40px auto",
  padding: "0 20px 60px",
  fontFamily:
    'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  lineHeight: 1.6,
  color: "#1f2937",
};

export default function Support() {
  const { email } = useLoaderData();
  return (
    <main style={pageStyle}>
      <h1>COD Form — Merchant Support</h1>
      <p>
        Need help setting up your Cash-on-Delivery form, shipping prices, or
        Ecotrack delivery company connection?
      </p>

      <h2>Contact us</h2>
      {email ? (
        <p>
          Email <a href={`mailto:${email}`}>{email}</a>. We answer within one
          business day. Please include your store address
          (your-store.myshopify.com) and, for an order problem, the order
          number.
        </p>
      ) : (
        <p>Contact details are being set up.</p>
      )}

      <h2>Quick Setup Checklist</h2>
      <ol>
        <li>
          <strong>Shipping &amp; delivery:</strong> Connect your Ecotrack
          delivery company (such as DHD) with your API token, or configure the
          built-in Algerian wilaya prices directly.
        </li>
        <li>
          <strong>Form builder:</strong> Customize your form fields, design, and
          thank-you settings, then click <strong>Save</strong> to publish to
          your storefront.
        </li>
        <li>
          <strong>Theme editor:</strong> Open{" "}
          <em>Online Store &rarr; Themes &rarr; Customize</em>, navigate to a
          Product page, click <strong>Add block &rarr; Apps &rarr; COD Form</strong>,
          and save.
        </li>
      </ol>

      <h2>Marketing pixels</h2>
      <p>
        Open <strong>Pixels</strong> in the app, pick Meta, TikTok or Snapchat,
        paste your Pixel ID and save. Add the Conversions API access token too,
        so orders are also reported from our server (they are then counted
        even with ad blockers). To check it, add the test code from your
        platform&apos;s Test events page and click <strong>Send test</strong>.
      </p>

      <h2>Orders &amp; Delivery</h2>
      <p>
        Orders submitted through the form appear in both your Shopify Admin{" "}
        <strong>Orders</strong> and the app&apos;s <strong>Orders</strong> page.
        Confirm an order, then select <strong>Upload to delivery</strong> to
        create the parcel and print its PDF label.
      </p>

      <p style={{ marginTop: 32, fontSize: 14, color: "#6b7280" }}>
        <a href="/privacy">Privacy Policy</a>
      </p>
    </main>
  );
}

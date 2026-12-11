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

export default function PrivacyPolicy() {
  const { email } = useLoaderData();
  return (
    <main style={pageStyle}>
      <h1>Privacy Policy — COD Form</h1>
      <p style={{ color: "#6b7280", fontSize: 14 }}>
        Last updated: December 2026
      </p>

      <h2>1. Information We Collect</h2>
      <p>
        When a merchant installs COD Form, we receive store session information
        from Shopify (store domain and OAuth access token). Merchants may also
        configure shipping rates, form layouts, and optional delivery carrier
        API credentials (stored encrypted with AES-256-GCM).
      </p>
      <p>
        When a customer submits a cash-on-delivery order through the storefront
        form, we collect the order details entered by the customer: full name,
        phone number, wilaya, commune, address, selected product/variant,
        quantity, delivery method, optional custom field response (including an
        optional uploaded image), and IP address for anti-spam and
        blocked-number checks.
      </p>
      <p>
        When the merchant connects a marketing pixel, the storefront form also
        reads the advertising cookies already set by Meta, TikTok or Snapchat
        (<code>_fbp</code>, <code>_fbc</code>, <code>_ttp</code>,{" "}
        <code>_scid</code>), the ad click id in the page address (such as{" "}
        <code>fbclid</code>), the page address and the browser&apos;s user
        agent, and keeps them with the order.
      </p>

      <h2>2. How We Use Information</h2>
      <ul>
        <li>
          To create pending-payment orders in the merchant&apos;s Shopify Admin.
        </li>
        <li>
          To display COD orders in the merchant&apos;s app dashboard and, when
          triggered by the merchant, dispatch parcels and sync delivery status
          with their connected delivery carrier.
        </li>
        <li>To prevent duplicate or abusive submissions.</li>
        <li>
          When the merchant connects a marketing pixel, to report store visits
          and orders to that advertising platform so the merchant can measure
          their ads (see Marketing pixels below).
        </li>
      </ul>

      <h2>3. Marketing Pixels &amp; Conversions API</h2>
      <p>
        This feature is off until the merchant adds a pixel for Meta (Facebook
        &amp; Instagram), TikTok or Snapchat. Then:
      </p>
      <ul>
        <li>
          <strong>In the customer&apos;s browser</strong>, the platform&apos;s
          own pixel script loads on product pages with the COD form and reports
          page views, form views, checkout starts and purchases (product, price,
          quantity and currency). The platform may set its own cookies; its own
          privacy policy applies to that data.
        </li>
        <li>
          <strong>From our server</strong>, if the merchant adds a Conversions
          API access token, we send the purchase to that platform when the order
          is placed or, if the merchant chooses, when they confirm it. We send
          the order value, product, order number, the advertising cookies and
          click id listed above, the IP address and user agent, and the
          following <strong>hashed with SHA-256</strong> (never in clear text):
          phone number, first and last name, commune, wilaya and country.
        </li>
      </ul>
      <p>
        Access tokens are stored encrypted (AES-256-GCM) and are never sent to
        the storefront. Data goes only to the platforms the merchant connected,
        for ad measurement. Merchants are responsible for obtaining any consent
        their customers&apos; laws require for advertising tracking.
      </p>

      <h2>4. Data Sharing</h2>
      <p>
        We never sell merchant or customer data. Order delivery details are
        shared only with Shopify, the delivery carrier explicitly connected by
        the merchant and, as described above, the advertising platforms the
        merchant connected.
      </p>

      <h2>5. Data Retention &amp; Deletion</h2>
      <p>
        When a merchant uninstalls COD Form, we immediately delete their Shopify
        sessions, encrypted carrier API tokens, cached carrier data, and
        uploaded order images. All remaining store and order data is permanently
        deleted when Shopify&apos;s <code>shop/redact</code> webhook is received
        (48 hours after uninstall). Customer data requests and redactions are
        handled automatically via Shopify&apos;s{" "}
        <code>customers/data_request</code> and <code>customers/redact</code>{" "}
        compliance webhooks.
      </p>

      <h2>6. Contact</h2>
      <p>
        For privacy inquiries or data deletion requests,{" "}
        {email ? (
          <>
            email <a href={`mailto:${email}`}>{email}</a> or visit our{" "}
          </>
        ) : (
          "visit our "
        )}
        <a href="/support">Support page</a>.
      </p>
    </main>
  );
}

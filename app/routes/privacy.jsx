const pageStyle = {
  maxWidth: 760,
  margin: "40px auto",
  padding: "0 20px 60px",
  fontFamily:
    'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  lineHeight: 1.65,
  color: "#1f2937",
};

const SUPPORT_EMAIL = "kebdaniissam780@gmail.com";

export default function PrivacyPolicy() {
  return (
    <main style={pageStyle}>
      <h1>Privacy Policy — CODTrack</h1>
      <p style={{ color: "#6b7280", fontSize: 14 }}>
        Last updated: December 2026
      </p>

      <h2>1. Information We Collect</h2>
      <p>
        When a merchant installs <strong>CODTrack</strong>, we receive store
        session information from Shopify (store domain and OAuth access token).
        Merchants may also configure form layouts, shipping rates, smart offers
        and promo codes, delivery carrier API credentials, and optional ad
        platform Conversions API tokens (all third-party API tokens are stored
        encrypted at rest with AES-256-GCM).
      </p>
      <p>
        When a customer submits a cash-on-delivery order through the storefront
        form, we collect the order details entered by the customer: full name,
        phone number (and optional secondary phone synced from the delivery
        carrier), wilaya, commune, address, selected product/variant, quantity,
        delivery method, applied offer or promo code, optional custom field
        responses (including an optional uploaded image), IP address, user
        agent, and ad attribution cookies (<code>_fbp</code>, <code>_fbc</code>,{" "}
        <code>_ttp</code>, <code>_scid</code>) for anti-spam protection and
        conversion tracking when enabled by the merchant.
      </p>
      <p>
        If a customer types a complete phone number in the form but leaves
        without ordering, the details typed so far (the same fields as above,
        without uploaded images) are saved as an &quot;abandoned order&quot;
        so the merchant can call the customer back. It is removed when the
        customer orders, when the merchant deletes it, and automatically after
        30 days.
      </p>

      <p>
        If the merchant connects Google Sheets, we store the email address of
        their Google account and an encrypted access token. CODTrack uses the
        <code>drive.file</code> permission only: it can open the spreadsheets
        it creates and the ones the merchant picks, and nothing else in their
        Google Drive. It only writes the merchant&apos;s orders to those
        sheets. Google data is never sold, shared, or used for advertising,
        and it is deleted when the merchant disconnects Google or uninstalls
        the app. Our use of information received from Google APIs adheres to
        the{" "}
        <a href="https://developers.google.com/terms/api-services-user-data-policy">
          Google API Services User Data Policy
        </a>
        , including the Limited Use requirements.
      </p>

      <h2>2. How We Use Information</h2>
      <ul>
        <li>
          To create pending-payment orders in the merchant&apos;s Shopify Admin
          and automatically sync fulfillment tracking and payment status when
          delivered.
        </li>
        <li>
          To display COD orders in the merchant&apos;s CODTrack dashboard and,
          when triggered by the merchant, dispatch parcels, generate shipping
          labels, and sync delivery statuses with their connected delivery
          carrier.
        </li>
        <li>
          When explicitly configured by the merchant, to send SHA-256 hashed
          conversion events (such as Purchase) to the merchant&apos;s Meta,
          TikTok, or Snapchat Conversions API endpoints.
        </li>
        <li>
          To prevent duplicate, spam, or blocked-number/IP submissions.
        </li>
        <li>
          To show the merchant the customers who started an order without
          finishing it (abandoned orders), so they can call them back.
        </li>
      </ul>

      <h2>3. Data Sharing</h2>
      <p>
        We never sell merchant or customer data. Customer order data is shared
        only with:
      </p>
      <ul>
        <li>
          <strong>Shopify</strong>, to create, update, fulfill, and mark COD
          orders as paid.
        </li>
        <li>
          <strong>Delivery carriers</strong> (such as Ecotrack partners)
          explicitly connected and triggered by the merchant.
        </li>
        <li>
          <strong>Ad platforms</strong> (Meta, TikTok, Snapchat) only when the
          merchant configures their own Pixel ID and Conversions API token in
          CODTrack, using SHA-256 hashed customer parameters.
        </li>
      </ul>

      <h2>4. Data Retention &amp; Deletion</h2>
      <p>
        When a merchant uninstalls CODTrack, we immediately delete their Shopify
        sessions, encrypted carrier API tokens, encrypted Conversions API
        tokens, cached carrier data, and uploaded order images. All remaining
        store and order data is permanently deleted when Shopify&apos;s{" "}
        <code>shop/redact</code> webhook is received (48 hours after uninstall).
        Customer data requests and redactions are handled automatically via
        Shopify&apos;s <code>customers/data_request</code> and{" "}
        <code>customers/redact</code> compliance webhooks.
      </p>

      <h2>5. Contact</h2>
      <p>
        For privacy inquiries, security reports, or data deletion requests,
        email us at{" "}
        <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a> or visit our{" "}
        <a href="/support">Support page</a>.
      </p>
    </main>
  );
}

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
        phone number, wilaya, commune, selected product/variant, quantity,
        delivery method, optional custom field response (including an optional
        uploaded image), and IP address for anti-spam and blocked-number checks.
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
      </ul>

      <h2>3. Data Sharing</h2>
      <p>
        We never sell merchant or customer data. Order delivery details are
        shared only with Shopify and the delivery carrier explicitly connected
        by the merchant.
      </p>

      <h2>4. Data Retention &amp; Deletion</h2>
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

      <h2>5. Contact</h2>
      <p>
        For privacy inquiries or data deletion requests, visit our{" "}
        <a href="/support">Support page</a>.
      </p>
    </main>
  );
}

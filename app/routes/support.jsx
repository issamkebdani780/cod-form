const pageStyle = {
  maxWidth: 760,
  margin: "40px auto",
  padding: "0 20px 60px",
  fontFamily:
    'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
  lineHeight: 1.65,
  color: "#1f2937",
};

const cardStyle = {
  background: "#f9fafb",
  border: "1px solid #e5e7eb",
  borderRadius: 12,
  padding: "16px 20px",
  margin: "20px 0",
};

const SUPPORT_EMAIL = "kebdaniissam780@gmail.com";

export default function Support() {
  return (
    <main style={pageStyle}>
      <h1>CODTrack — Merchant Support</h1>
      <p>
        Need help setting up your Cash-on-Delivery form, 58-wilaya shipping
        rates, Smart Offers &amp; Upsells, Marketing Pixels/CAPI, or Ecotrack
        delivery integration? We are here to help.
      </p>

      <div style={cardStyle}>
        <h2 style={{ marginTop: 0, fontSize: 18 }}>Contact Support</h2>
        <p style={{ margin: "6px 0" }}>
          Email:{" "}
          <a
            href={`mailto:${SUPPORT_EMAIL}?subject=CODTrack%20Support`}
            style={{ color: "#059669", fontWeight: 600 }}
          >
            {SUPPORT_EMAIL}
          </a>
        </p>
        <p style={{ margin: "6px 0 0", fontSize: 14, color: "#6b7280" }}>
          We typically respond within 24 hours. Please include your Shopify
          store domain (<code>your-store.myshopify.com</code>) so we can assist
          you faster.
        </p>
      </div>

      <h2>Quick Setup Checklist</h2>
      <ol>
        <li>
          <strong>Shipping &amp; delivery:</strong> Connect your Ecotrack
          delivery company (such as DHD, Anderson, Kazitour, or any custom
          Ecotrack domain) with your API token, or configure the built-in
          58-wilaya Algerian rates directly.
        </li>
        <li>
          <strong>Form builder:</strong> Customize your fields, language (Arabic
          RTL, French, or English), styling presets, and thank-you message, then
          click <strong>Save &amp; Publish</strong>.
        </li>
        <li>
          <strong>Smart offers &amp; upsells (optional):</strong> Enable
          Quantity Breaks, 1-Click In-Form Upsell, or Promo Codes and choose
          their exact position in your form.
        </li>
        <li>
          <strong>Pixels &amp; tracking (optional):</strong> Add your Meta,
          TikTok, or Snapchat Pixel ID and Conversions API token for accurate
          deduplicated Purchase tracking.
        </li>
        <li>
          <strong>Theme editor:</strong> Open{" "}
          <em>Online Store &rarr; Themes &rarr; Customize</em>, navigate to a
          Product page, click{" "}
          <strong>Add block &rarr; Apps &rarr; COD Form</strong>, and save.
        </li>
      </ol>

      <h2>Orders &amp; Delivery</h2>
      <p>
        Orders submitted through the form appear in both your Shopify Admin{" "}
        <strong>Orders</strong> and CODTrack&apos;s <strong>Orders</strong>{" "}
        page. Confirm orders, upload them individually or in bulk to your
        delivery company, print merged PDF shipping labels, and let CODTrack
        automatically sync parcel statuses and mark delivered orders as paid in
        Shopify.
      </p>

      <p style={{ marginTop: 32, fontSize: 14, color: "#6b7280" }}>
        <a href="/privacy">Privacy Policy</a>
      </p>
    </main>
  );
}

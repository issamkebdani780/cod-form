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
  return (
    <main style={pageStyle}>
      <h1>COD Form — Merchant Support</h1>
      <p>
        Need help setting up your Cash-on-Delivery form, shipping prices, or
        Ecotrack delivery company connection?
      </p>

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

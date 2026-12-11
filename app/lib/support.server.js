// The public contact shown on the Privacy and Support pages (Shopify App Store
// review requires one). Set SUPPORT_EMAIL in the server's environment.
export function supportEmail() {
  const email = String(process.env.SUPPORT_EMAIL || "").trim();
  if (/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return email;
  if (process.env.NODE_ENV === "production") {
    console.error("SUPPORT_EMAIL is not set: the Support and Privacy pages show no contact.");
  }
  return "";
}

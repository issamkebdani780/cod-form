import { Buffer } from "node:buffer";
import { PDFDocument } from "pdf-lib";
import { authenticate } from "../shopify.server";
import { fetchBulkLabels } from "../models/carrierOrders.server";

// GET /app/orders/labels?ids=a,b,c -> one PDF with every label, ready to print.
// It is fetched by the app page (fetch adds the Shopify session token), never
// opened as a plain link: a new tab has no session and cannot be authenticated.
export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const orderIds = (url.searchParams.get("ids") || "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);

  const res = await fetchBulkLabels({ shop: session.shop, orderIds });
  if (!res.ok) {
    return new Response(res.error || "Could not load labels.", {
      status: res.status || 400,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const merged = await PDFDocument.create();
  const errors = [...res.errors];
  for (const label of res.labels) {
    try {
      const source = await PDFDocument.load(Buffer.from(label.base64, "base64"), {
        ignoreEncryption: true,
      });
      const pages = await merged.copyPages(source, source.getPageIndices());
      for (const page of pages) merged.addPage(page);
    } catch {
      errors.push(`${label.orderName}: the delivery company did not send a valid PDF`);
    }
  }

  if (merged.getPageCount() === 0) {
    return new Response(errors[0] || "Could not load labels.", {
      status: 502,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  const bytes = await merged.save();
  return new Response(Buffer.from(bytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="labels-${res.count}.pdf"`,
      "Cache-Control": "no-store",
      // labels that could not be added, shown to the merchant by the page
      "X-Label-Errors": encodeURIComponent(errors.join(" · ").slice(0, 1500)),
    },
  });
};

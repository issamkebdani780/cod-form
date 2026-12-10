import { Buffer } from "node:buffer";
import { authenticate } from "../shopify.server";
import { fetchBulkLabels } from "../models/carrierOrders.server";

function esc(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const rawIds = url.searchParams.get("ids") || "";
  const orderIds = rawIds
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);

  const res = await fetchBulkLabels({
    shop: session.shop,
    orderIds,
  });

  if (!res.ok) {
    return new Response(res.error || "Could not load labels.", {
      status: res.status || 400,
      headers: { "Content-Type": "text/plain; charset=utf-8" },
    });
  }

  // If only 1 order was selected, return the raw PDF directly.
  if (res.labels.length === 1) {
    const single = res.labels[0];
    return new Response(Buffer.from(single.base64, "base64"), {
      headers: {
        "Content-Type": single.contentType || "application/pdf",
        "Content-Disposition": `inline; filename="label-${single.trackingNumber}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  }

  const cards = res.labels
    .map(
      (l) => `
      <section class="card">
        <header class="card-head">
          <div>
            <strong>${esc(l.orderName)}</strong> — ${esc(l.customerName)} (${esc(l.wilayaName)})
            <div class="sub">Tracking: ${esc(l.trackingNumber)}</div>
          </div>
          <a class="btn" download="label-${esc(l.trackingNumber)}.pdf" href="data:${esc(l.contentType)};base64,${l.base64}">
            Download PDF
          </a>
        </header>
        <iframe class="pdf" title="Label ${esc(l.trackingNumber)}" src="data:${esc(l.contentType)};base64,${l.base64}"></iframe>
      </section>`,
    )
    .join("");

  const warnings =
    res.errors.length > 0
      ? `<div class="warn">Some labels could not be loaded: ${esc(res.errors.join(" · "))}</div>`
      : "";

  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <title>COD Shipping Labels (${res.count})</title>
  <style>
    body { margin: 0; font-family: system-ui, -apple-system, sans-serif; background: #f3f4f6; color: #111827; }
    .bar { position: sticky; top: 0; z-index: 10; background: #111827; color: #fff; padding: 12px 20px; display: flex; justify-content: space-between; align-items: center; }
    .btn { padding: 8px 14px; border-radius: 8px; background: #059669; color: #fff; text-decoration: none; font-size: 13px; font-weight: 600; border: 0; cursor: pointer; }
    .wrap { max-width: 960px; margin: 20px auto; padding: 0 16px; display: grid; gap: 16px; }
    .warn { background: #fef3c7; border: 1px solid #f59e0b; padding: 10px 14px; border-radius: 8px; font-size: 13px; }
    .card { background: #fff; border: 1px solid #e5e7eb; border-radius: 10px; overflow: hidden; break-after: page; }
    .card-head { padding: 12px 16px; display: flex; justify-content: space-between; align-items: center; border-bottom: 1px solid #e5e7eb; }
    .sub { font-size: 12px; color: #6b7280; margin-top: 2px; }
    .pdf { width: 100%; height: 640px; border: 0; display: block; }
    @media print { .bar, .card-head .btn { display: none; } body { background: #fff; } .wrap { margin: 0; max-width: none; padding: 0; } }
  </style>
</head>
<body>
  <div class="bar">
    <strong>Loaded ${res.count} shipping label(s)</strong>
    <button class="btn" onclick="window.print()">Print Page</button>
  </div>
  <main class="wrap">
    ${warnings}
    ${cards}
  </main>
</body>
</html>`;

  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
};

import { Buffer } from "node:buffer";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { getShopCarrierClient } from "../models/carrierOrders.server";

// GET /app/orders/:id/label -> the parcel label PDF. Fetched by the app page
// (see app/lib/openPdf.js), which sends the Shopify session token.
const TEXT = { "Content-Type": "text/plain; charset=utf-8" };

export const loader = async ({ request, params }) => {
  const { session } = await authenticate.admin(request);
  const order = await prisma.codOrder.findFirst({
    where: { id: String(params.id || ""), shop: session.shop },
  });

  if (!order || !order.trackingNumber) {
    return new Response("Label not available for this order.", {
      status: 404,
      headers: TEXT,
    });
  }

  const conn = await getShopCarrierClient(session.shop);
  if (!conn) {
    return new Response("Delivery company is not connected.", {
      status: 400,
      headers: TEXT,
    });
  }

  try {
    const label = await conn.client.getOrderLabel(order.trackingNumber);
    if (!label.ok) {
      return new Response(label.error || "Could not load label.", {
        status: 502,
        headers: TEXT,
      });
    }

    // some companies send the PDF as application/octet-stream
    const isPdf = Buffer.from(label.bytes).subarray(0, 5).toString("latin1") === "%PDF-";
    if (!isPdf) {
      return new Response("The delivery company did not send a PDF label.", {
        status: 502,
        headers: TEXT,
      });
    }

    await prisma.codOrder.update({
      where: { id: order.id },
      data: { labelPrinted: true },
    });

    return new Response(label.bytes, {
      headers: {
        "Content-Type": "application/pdf",
        "Content-Disposition": `inline; filename="label-${order.trackingNumber}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return new Response(error?.message || "Could not load label.", {
      status: 502,
      headers: TEXT,
    });
  }
};

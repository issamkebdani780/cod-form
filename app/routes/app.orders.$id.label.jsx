import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { getShopCarrierClient } from "../models/carrierOrders.server";

export const loader = async ({ request, params }) => {
  const { session } = await authenticate.admin(request);
  const order = await prisma.codOrder.findFirst({
    where: { id: String(params.id || ""), shop: session.shop },
  });

  if (!order || !order.trackingNumber) {
    return new Response("Label not available for this order.", { status: 404 });
  }

  const conn = await getShopCarrierClient(session.shop);
  if (!conn) {
    return new Response("Delivery company is not connected.", { status: 400 });
  }

  try {
    const label = await conn.client.getOrderLabel(order.trackingNumber);
    if (!label.ok) {
      return new Response(label.error || "Could not load label.", {
        status: 502,
      });
    }

    await prisma.codOrder.update({
      where: { id: order.id },
      data: { labelPrinted: true },
    });

    return new Response(label.bytes, {
      headers: {
        "Content-Type": label.contentType || "application/pdf",
        "Content-Disposition": `inline; filename="label-${order.trackingNumber}.pdf"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return new Response(error?.message || "Could not load label.", {
      status: 502,
    });
  }
};

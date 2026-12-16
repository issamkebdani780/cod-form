import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { REDACTED_CUSTOMER_NAME, REDACTED_PHONE } from "../lib/orders";

function extractUploadTokens(orders) {
  const tokens = [];
  for (const order of orders) {
    const matches = String(order.note || "").matchAll(/\/files\/([A-Za-z0-9_-]+)/g);
    for (const match of matches) {
      if (match?.[1]) tokens.push(match[1]);
    }
  }
  return [...new Set(tokens)];
}

function orderGidsFromPayload(ids) {
  if (!Array.isArray(ids)) return [];
  return ids
    .map((id) => String(id || "").replace(/\D/g, ""))
    .filter(Boolean)
    .map((id) => `gid://shopify/Order/${id}`);
}

export const action = async ({ request }) => {
  const { shop, topic, payload } = await authenticate.webhook(request);

  if (topic === "CUSTOMERS_DATA_REQUEST") {
    const orderGids = orderGidsFromPayload(payload?.orders_requested);
    const matching = orderGids.length
      ? await prisma.codOrder.findMany({
          where: { shop, shopifyOrderId: { in: orderGids } },
          select: { id: true, orderName: true, createdAt: true },
        })
      : [];
    console.log(
      `[GDPR] customers/data_request for ${shop}: ${matching.length} matching COD order(s).`,
    );
    return new Response(null, { status: 200 });
  }

  if (topic === "CUSTOMERS_REDACT") {
    const orderGids = orderGidsFromPayload(payload?.orders_to_redact);
    if (orderGids.length > 0) {
      const orders = await prisma.codOrder.findMany({
        where: { shop, shopifyOrderId: { in: orderGids } },
        select: { id: true, note: true },
      });
      const tokens = extractUploadTokens(orders);
      await prisma.$transaction([
        ...(tokens.length
          ? [prisma.upload.deleteMany({ where: { shop, token: { in: tokens } } })]
          : []),
        prisma.codOrder.updateMany({
          where: { shop, shopifyOrderId: { in: orderGids } },
          data: {
            customerName: REDACTED_CUSTOMER_NAME,
            phone: REDACTED_PHONE,
            // second number written back by the delivery company's sync
            phone2: "",
            address: "",
            note: "",
            // holds the ad cookies, IP address and browser of the buyer
            attribution: "",
          },
        }),
      ]);
    }
    console.log(`[GDPR] customers/redact completed for ${shop}.`);
    return new Response(null, { status: 200 });
  }

  if (topic === "SHOP_REDACT") {
    await prisma.$transaction([
      prisma.upload.deleteMany({ where: { shop } }),
      prisma.codOrder.deleteMany({ where: { shop } }),
      prisma.blocked.deleteMany({ where: { shop } }),
      prisma.pixelConfig.deleteMany({ where: { shop } }),
      prisma.googleSheets.deleteMany({ where: { shop } }),
      prisma.offerSettings.deleteMany({ where: { shop } }),
      prisma.shippingRate.deleteMany({ where: { shop } }),
      prisma.shippingSettings.deleteMany({ where: { shop } }),
      prisma.carrierData.deleteMany({ where: { shop } }),
      prisma.carrier.deleteMany({ where: { shop } }),
      prisma.templateProduct.deleteMany({ where: { shop } }),
      prisma.formTemplate.deleteMany({ where: { shop } }),
      prisma.session.deleteMany({ where: { shop } }),
    ]);
    console.log(`[GDPR] shop/redact completed for ${shop}.`);
    return new Response(null, { status: 200 });
  }

  return new Response(null, { status: 200 });
};

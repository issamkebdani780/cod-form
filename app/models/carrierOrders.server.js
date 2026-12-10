import prisma from "../db.server";
import { createCarrierClient } from "../carriers/index.server";
import {
  FINAL_CARRIER_STATUSES,
  normalizeStatusKey,
  shopifyEventForCarrierStatus,
} from "../lib/orders";
import { decryptSecret } from "./crypto.server";

const AUTO_SYNC_COOLDOWN_MS = 15 * 60 * 1000;
const lastAutoSyncByShop = new Map();

const NOT_SHIPPED = new Set([
  "en_preparation",
  "en_preparation_stock",
  "prete_a_expedier",
  "annule",
  "supprime",
]);

export async function getShopCarrierClient(shop) {
  const carrier = await prisma.carrier.findUnique({ where: { shop } });
  if (!carrier || !carrier.tokenCipher) return null;
  const token = decryptSecret(carrier.tokenCipher);
  const client = createCarrierClient({
    provider: carrier.provider || "ecotrack",
    baseUrl: carrier.baseUrl,
    token,
  });
  return { carrier, client };
}

async function syncTrackingToShopify(
  admin,
  { shopifyOrderId, carrierName, trackingNumber },
) {
  if (!admin || !shopifyOrderId || !trackingNumber) {
    return { synced: false, warning: "" };
  }
  try {
    const foResponse = await admin.graphql(
      `#graphql
      query CodOrderFulfillmentOrders($id: ID!) {
        order(id: $id) {
          id
          fulfillmentOrders(first: 10) {
            nodes {
              id
              status
            }
          }
        }
      }`,
      { variables: { id: shopifyOrderId } },
    );
    const foJson = await foResponse.json();
    if (foJson.errors?.length) {
      return { synced: false, warning: foJson.errors[0].message };
    }

    const fulfillmentOrders =
      foJson.data?.order?.fulfillmentOrders?.nodes ?? [];
    const openOrders = fulfillmentOrders.filter(
      (fo) => fo.status === "OPEN" || fo.status === "IN_PROGRESS",
    );
    if (openOrders.length === 0) {
      return { synced: false, warning: "No open fulfillment order in Shopify" };
    }

    const createResponse = await admin.graphql(
      `#graphql
      mutation CodFulfillOrder($fulfillment: FulfillmentInput!) {
        fulfillmentCreate(fulfillment: $fulfillment) {
          fulfillment {
            id
            status
          }
          userErrors {
            field
            message
          }
        }
      }`,
      {
        variables: {
          fulfillment: {
            lineItemsByFulfillmentOrder: openOrders.map((fo) => ({
              fulfillmentOrderId: fo.id,
            })),
            notifyCustomer: false,
            trackingInfo: {
              company: carrierName || "Ecotrack",
              number: trackingNumber,
            },
          },
        },
      },
    );
    const createJson = await createResponse.json();
    const userErrors = createJson.data?.fulfillmentCreate?.userErrors ?? [];
    if (userErrors.length > 0) {
      return { synced: false, warning: userErrors[0].message };
    }
    return { synced: Boolean(createJson.data?.fulfillmentCreate?.fulfillment) };
  } catch (error) {
    return {
      synced: false,
      warning: error?.message || "Shopify fulfillment sync failed",
    };
  }
}

async function syncStatusEventToShopify(
  admin,
  { shopifyOrderId, carrierStatus },
) {
  const eventStatus = shopifyEventForCarrierStatus(carrierStatus);
  if (!admin || !shopifyOrderId || !eventStatus) return false;
  try {
    const res = await admin.graphql(
      `#graphql
      query CodOrderFulfillments($id: ID!) {
        order(id: $id) {
          fulfillments(first: 5) {
            id
          }
        }
      }`,
      { variables: { id: shopifyOrderId } },
    );
    const json = await res.json();
    const fulfillment = json.data?.order?.fulfillments?.[0];
    if (!fulfillment?.id) return false;

    const evRes = await admin.graphql(
      `#graphql
      mutation CodFulfillmentEvent($input: FulfillmentEventInput!) {
        fulfillmentEventCreate(input: $input) {
          fulfillmentEvent {
            id
          }
          userErrors {
            message
          }
        }
      }`,
      {
        variables: {
          input: {
            fulfillmentId: fulfillment.id,
            status: eventStatus,
            happenedAt: new Date().toISOString(),
          },
        },
      },
    );
    const ev = await evRes.json();
    return !(
      ev.errors?.length || ev.data?.fulfillmentEventCreate?.userErrors?.length
    );
  } catch {
    return false;
  }
}

export async function uploadOrderToCarrier({ shop, orderId }) {
  const conn = await getShopCarrierClient(shop);
  if (!conn) {
    return {
      ok: false,
      error: "Connect your delivery company in Shipping & delivery first.",
    };
  }

  const order = await prisma.codOrder.findFirst({
    where: { id: String(orderId || ""), shop },
  });
  if (!order) return { ok: false, error: "Order not found." };

  if (order.trackingNumber) {
    return {
      ok: true,
      tracking: order.trackingNumber,
      alreadyUploaded: true,
    };
  }

  if (order.status !== "confirmed") {
    return {
      ok: false,
      error: "Confirm the order before uploading it to the delivery company.",
    };
  }

  let created;
  try {
    created = await conn.client.createOrder(order);
  } catch (error) {
    return { ok: false, error: `Carrier request failed: ${error.message}` };
  }

  if (!created.ok) {
    return { ok: false, error: created.error };
  }

  await prisma.codOrder.update({
    where: { id: order.id },
    data: {
      status: "upload_to_delivery",
      carrier: conn.carrier.name,
      trackingNumber: created.tracking,
      carrierStatus: "prete_a_expedier",
      sentToCarrierAt: new Date(),
    },
  });

  return { ok: true, tracking: created.tracking };
}

export async function uploadConfirmedOrdersBulk({ shop, orderIds = null }) {
  const conn = await getShopCarrierClient(shop);
  if (!conn) {
    return {
      ok: false,
      error: "Connect your delivery company in Shipping & delivery first.",
    };
  }

  const cleanIds = Array.isArray(orderIds)
    ? orderIds.map((v) => String(v || "").trim()).filter(Boolean)
    : [];

  const orders = await prisma.codOrder.findMany({
    where: {
      shop,
      status: "confirmed",
      trackingNumber: "",
      ...(cleanIds.length > 0 ? { id: { in: cleanIds } } : {}),
    },
    orderBy: { createdAt: "asc" },
    take: 50,
  });
  if (orders.length === 0) {
    return {
      ok: false,
      error:
        cleanIds.length > 0
          ? "None of the selected orders are confirmed and waiting to be uploaded."
          : "No confirmed orders waiting to be uploaded.",
    };
  }

  let bulkRes;
  try {
    bulkRes = await conn.client.createOrders(orders);
  } catch (error) {
    return { ok: false, error: `Carrier request failed: ${error.message}` };
  }
  if (!bulkRes.ok) {
    return { ok: false, error: bulkRes.error };
  }

  let sent = 0;
  let failed = 0;
  const errors = [];

  for (const order of orders) {
    const ref = String(order.orderName || order.id).replace(/^#/, "");
    const entry = bulkRes.results[ref];
    if (!entry?.ok || !entry.tracking) {
      failed += 1;
      if (entry?.error) errors.push(`${order.orderName}: ${entry.error}`);
      continue;
    }

    await prisma.codOrder.update({
      where: { id: order.id },
      data: {
        status: "upload_to_delivery",
        carrier: conn.carrier.name,
        trackingNumber: entry.tracking,
        carrierStatus: "prete_a_expedier",
        sentToCarrierAt: new Date(),
      },
    });
    sent += 1;
  }

  return {
    ok: sent > 0,
    sent,
    failed,
    error: errors[0] || (sent === 0 ? "No orders were accepted." : ""),
  };
}

export async function syncCarrierOrderStatuses({
  admin,
  shop,
  orderId = null,
}) {
  const conn = await getShopCarrierClient(shop);
  if (!conn) {
    return {
      ok: false,
      error: "Connect your delivery company in Shipping & delivery first.",
    };
  }

  // Filter out final statuses in the database before limiting, so older
  // active shipments are never starved by newer completed ones.
  const active = await prisma.codOrder.findMany({
    where: {
      shop,
      trackingNumber: { not: "" },
      ...(orderId
        ? { id: orderId }
        : { carrierStatus: { notIn: FINAL_CARRIER_STATUSES } }),
    },
    orderBy: { sentToCarrierAt: "desc" },
    take: 100,
  });

  if (active.length === 0) {
    return { ok: true, updated: 0, message: "No active shipments to sync." };
  }

  let res;
  try {
    res = await conn.client.getOrdersStatus(active.map((o) => o.trackingNumber));
  } catch (error) {
    return { ok: false, error: `Sync failed: ${error.message}` };
  }
  if (!res.ok) return { ok: false, error: res.error };

  let updated = 0;
  for (const order of active) {
    const rawStatus = res.statuses[order.trackingNumber];
    const nextStatus = rawStatus ? normalizeStatusKey(rawStatus) : "";
    const changed = nextStatus && nextStatus !== order.carrierStatus;
    const isShipped = Boolean(nextStatus) && !NOT_SHIPPED.has(nextStatus);
    if (isShipped && !order.carrierValidated) {
      await syncTrackingToShopify(admin, {
        shopifyOrderId: order.shopifyOrderId,
        carrierName: conn.carrier.name,
        trackingNumber: order.trackingNumber,
      });
    }
    await prisma.codOrder.update({
      where: { id: order.id },
      data: {
        ...(nextStatus ? { carrierStatus: nextStatus } : {}),
        ...(isShipped ? { carrierValidated: true } : {}),
        lastSyncedAt: new Date(),
      },
    });
    if (changed) {
      updated += 1;
      await syncStatusEventToShopify(admin, {
        shopifyOrderId: order.shopifyOrderId,
        carrierStatus: nextStatus,
      });
    }
  }

  return { ok: true, updated };
}

async function loadOrderWithClient(shop, orderId) {
  const order = await prisma.codOrder.findFirst({
    where: { id: String(orderId || ""), shop },
  });
  if (!order || !order.trackingNumber) {
    return { error: "Order has no carrier tracking number." };
  }
  const conn = await getShopCarrierClient(shop);
  if (!conn) return { error: "Delivery company is not connected." };
  return { order, ...conn };
}

export async function validCarrierOrder({
  admin,
  shop,
  orderId,
  askCollection = false,
}) {
  const ctx = await loadOrderWithClient(shop, orderId);
  if (ctx.error) return { ok: false, error: ctx.error };

  const res = await ctx.client.validOrder(ctx.order.trackingNumber, askCollection);
  if (!res.ok) return { ok: false, error: res.error };

  await prisma.codOrder.update({
    where: { id: ctx.order.id },
    data: { carrierValidated: true, carrierStatus: "expedie" },
  });

  const shopifySync = await syncTrackingToShopify(admin, {
    shopifyOrderId: ctx.order.shopifyOrderId,
    carrierName: ctx.carrier.name,
    trackingNumber: ctx.order.trackingNumber,
  });

  return {
    ok: true,
    message: res.message,
    shopifySynced: shopifySync.synced,
    shopifyWarning: shopifySync.warning || "",
  };
}

export async function updateCarrierOrder({ shop, orderId, patch }) {
  const ctx = await loadOrderWithClient(shop, orderId);
  if (ctx.error) return { ok: false, error: ctx.error };

  const lockedByLabel = ctx.order.labelPrinted;
  const apiPatch = lockedByLabel ? {} : { type: 1 };
  if (patch.customerName) apiPatch.client = String(patch.customerName).trim();
  if (patch.phone) apiPatch.tel = String(patch.phone).trim();
  if (patch.address) apiPatch.adresse = String(patch.address).trim();
  if (!lockedByLabel && patch.commune) {
    apiPatch.commune = String(patch.commune).trim();
  }
  if (!lockedByLabel && patch.wilayaCode) {
    apiPatch.wilaya = Number(patch.wilayaCode);
  }
  if (patch.total !== undefined && patch.total !== "") {
    apiPatch.montant = Number(patch.total);
  }
  if (patch.note !== undefined) apiPatch.remarque = String(patch.note).slice(0, 255);
  if (patch.productTitle) apiPatch.product = String(patch.productTitle).slice(0, 255);
  if (
    !lockedByLabel &&
    (patch.deliveryType === "home" || patch.deliveryType === "desk")
  ) {
    apiPatch.stop_desk = patch.deliveryType === "desk" ? 1 : 0;
  }

  const res = await ctx.client.updateOrder(ctx.order.trackingNumber, apiPatch);
  if (!res.ok) return { ok: false, error: res.error };

  await prisma.codOrder.update({
    where: { id: ctx.order.id },
    data: {
      ...(patch.customerName ? { customerName: apiPatch.client } : {}),
      ...(patch.phone ? { phone: apiPatch.tel } : {}),
      ...(patch.address ? { address: apiPatch.adresse } : {}),
      ...(!lockedByLabel && patch.commune ? { commune: apiPatch.commune } : {}),
      ...(!lockedByLabel && patch.wilayaCode
        ? { wilayaCode: apiPatch.wilaya }
        : {}),
      ...(!lockedByLabel && patch.wilayaName
        ? { wilayaName: String(patch.wilayaName) }
        : {}),
      ...(apiPatch.montant !== undefined
        ? { total: Math.round(apiPatch.montant) }
        : {}),
      ...(patch.note !== undefined ? { note: String(patch.note).slice(0, 500) } : {}),
      ...(patch.productTitle ? { productTitle: apiPatch.product } : {}),
      ...(!lockedByLabel &&
      (patch.deliveryType === "home" || patch.deliveryType === "desk")
        ? { deliveryType: patch.deliveryType }
        : {}),
    },
  });
  return { ok: true, message: res.message };
}

export async function deleteCarrierOrder({ shop, orderId }) {
  const ctx = await loadOrderWithClient(shop, orderId);
  if (ctx.error) return { ok: false, error: ctx.error };

  const res = await ctx.client.deleteOrder(ctx.order.trackingNumber);
  if (!res.ok) return { ok: false, error: res.error };

  await prisma.codOrder.update({
    where: { id: ctx.order.id },
    data: {
      status: "new",
      carrier: "",
      trackingNumber: "",
      carrierStatus: "",
      carrierValidated: false,
      labelPrinted: false,
      sentToCarrierAt: null,
      lastSyncedAt: null,
    },
  });
  return { ok: true, message: res.message };
}

export async function addCarrierMaj({ shop, orderId, content }) {
  const ctx = await loadOrderWithClient(shop, orderId);
  if (ctx.error) return { ok: false, error: ctx.error };

  const text = String(content || "").trim();
  if (!text) return { ok: false, error: "Enter a tracking update message." };

  return ctx.client.addMaj(ctx.order.trackingNumber, text);
}

export async function askCarrierReturn({ shop, orderId }) {
  const ctx = await loadOrderWithClient(shop, orderId);
  if (ctx.error) return { ok: false, error: ctx.error };

  const res = await ctx.client.askForOrderReturn(ctx.order.trackingNumber);
  if (!res.ok) return { ok: false, error: res.error };

  await prisma.codOrder.update({
    where: { id: ctx.order.id },
    data: { carrierStatus: "retour_demande" },
  });
  return { ok: true, message: res.message };
}

export async function validCarrierReturn({ shop, orderId }) {
  const ctx = await loadOrderWithClient(shop, orderId);
  if (ctx.error) return { ok: false, error: ctx.error };

  const res = await ctx.client.validReturns([ctx.order.trackingNumber]);
  if (!res.ok) return { ok: false, error: res.error };

  await prisma.codOrder.update({
    where: { id: ctx.order.id },
    data: { carrierStatus: "retour_recu" },
  });
  return { ok: true, message: res.message };
}

export async function getCarrierOrderDetails({ shop, orderId }) {
  const ctx = await loadOrderWithClient(shop, orderId);
  if (ctx.error) return { ok: false, error: ctx.error };

  const [trackingRes, majRes] = await Promise.all([
    ctx.client.getTrackingInfo(ctx.order.trackingNumber),
    ctx.client.getMaj(ctx.order.trackingNumber),
  ]);

  return {
    ok: true,
    tracking: ctx.order.trackingNumber,
    info: trackingRes.ok ? trackingRes.info : null,
    infoError: trackingRes.ok ? "" : trackingRes.error,
    maj: majRes.ok ? majRes.items : [],
  };
}

// Lightweight auto-sync when viewing the orders table: refreshes active carrier
// shipments at most once every 15 minutes per shop so Ecotrack rate limits are respected.
export async function syncCarrierStatusesIfStale({ admin, shop }) {
  const now = Date.now();
  const last = lastAutoSyncByShop.get(shop) || 0;
  if (now - last < AUTO_SYNC_COOLDOWN_MS) return { skipped: true };

  const staleThreshold = new Date(now - AUTO_SYNC_COOLDOWN_MS);
  const hasStale = await prisma.codOrder.findFirst({
    where: {
      shop,
      trackingNumber: { not: "" },
      carrierStatus: { notIn: FINAL_CARRIER_STATUSES },
      OR: [{ lastSyncedAt: null }, { lastSyncedAt: { lt: staleThreshold } }],
    },
    select: { id: true },
  });

  lastAutoSyncByShop.set(shop, now);
  if (!hasStale) return { skipped: true };

  return syncCarrierOrderStatuses({ admin, shop });
}

// Fetches PDF labels for up to 30 selected orders and marks successfully
// fetched orders as labelPrinted = true. Returns base64 PDFs for the print deck.
export async function fetchBulkLabels({ shop, orderIds }) {
  const cleanIds = Array.isArray(orderIds)
    ? [...new Set(orderIds.map((v) => String(v || "").trim()).filter(Boolean))].slice(0, 30)
    : [];
  if (cleanIds.length === 0) {
    return { ok: false, status: 400, error: "Select at least one uploaded order." };
  }

  const conn = await getShopCarrierClient(shop);
  if (!conn) {
    return { ok: false, status: 400, error: "Delivery company is not connected." };
  }

  const orders = await prisma.codOrder.findMany({
    where: { shop, id: { in: cleanIds }, trackingNumber: { not: "" } },
    orderBy: { createdAt: "desc" },
  });
  if (orders.length === 0) {
    return {
      ok: false,
      status: 404,
      error: "None of the selected orders have a tracking number yet.",
    };
  }

  const labels = [];
  const printedIds = [];
  const errors = [];

  for (const order of orders) {
    try {
      const label = await conn.client.getOrderLabel(order.trackingNumber);
      if (!label.ok || !label.bytes) {
        errors.push(`${order.orderName}: ${label.error || "Label unavailable"}`);
        continue;
      }
      labels.push({
        id: order.id,
        orderName: order.orderName,
        trackingNumber: order.trackingNumber,
        customerName: order.customerName,
        wilayaName: order.wilayaName,
        contentType: label.contentType || "application/pdf",
        base64: Buffer.from(label.bytes).toString("base64"),
      });
      printedIds.push(order.id);
    } catch (error) {
      errors.push(`${order.orderName}: ${error?.message || "Invalid PDF"}`);
    }
  }

  if (printedIds.length === 0) {
    return {
      ok: false,
      status: 502,
      error: errors[0] || "Could not load labels from the delivery company.",
    };
  }

  await prisma.codOrder.updateMany({
    where: { shop, id: { in: printedIds } },
    data: { labelPrinted: true },
  });

  return {
    ok: true,
    labels,
    errors,
    count: printedIds.length,
  };
}

import prisma from "../db.server";
import { queueSheetRefresh } from "./googleSheets.server";
import { createCarrierClient } from "../carriers/index.server";
import { carrierProductLabel } from "../carriers/ecotrack.server";
import {
  FINAL_CARRIER_STATUSES,
  normalizeStatusKey,
  REDACTED_CUSTOMER_NAME,
  shopifyEventForCarrierStatus,
} from "../lib/orders";
import { decryptSecret } from "./crypto.server";
import { normalizePhone } from "./order.server";

// bulk carrier actions run one request per parcel: keep them short
// (Ecotrack allows 50 requests per minute)
const MAX_BULK_PARCELS = 30;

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

// Cash on delivery: once the company reports the parcel delivered, the
// customer has paid, so the Shopify order is marked as paid. Returns true when
// the order is paid in Shopify afterwards (also when it already was).
export async function markShopifyOrderPaid(admin, shopifyOrderId) {
  if (!admin || !shopifyOrderId) return false;
  try {
    const res = await admin.graphql(
      `#graphql
      query CodOrderPayable($id: ID!) {
        order(id: $id) {
          canMarkAsPaid
          displayFinancialStatus
        }
      }`,
      { variables: { id: shopifyOrderId } },
    );
    const json = await res.json();
    const order = json.data?.order;
    if (!order) return false;
    // already paid (or refunded / voided): nothing to do
    if (!order.canMarkAsPaid) return true;

    const payRes = await admin.graphql(
      `#graphql
      mutation CodOrderMarkAsPaid($input: OrderMarkAsPaidInput!) {
        orderMarkAsPaid(input: $input) {
          order {
            id
            displayFinancialStatus
          }
          userErrors {
            field
            message
          }
        }
      }`,
      { variables: { input: { id: shopifyOrderId } } },
    );
    const pay = await payRes.json();
    return !(pay.errors?.length || pay.data?.orderMarkAsPaid?.userErrors?.length);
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
  queueSheetRefresh(shop, order.id);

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
    queueSheetRefresh(shop, order.id);
    sent += 1;
  }

  return {
    ok: sent > 0,
    sent,
    failed,
    error: errors[0] || (sent === 0 ? "No orders were accepted." : ""),
  };
}

// parcels asked about one by one in a sync (the company limits the requests)
const MAX_GONE_CHECKS = 10;

export async function syncCarrierOrderStatuses({
  admin,
  shop,
  orderId = null,
  orderIds = null,
}) {
  const ids = Array.isArray(orderIds)
    ? orderIds.map((v) => String(v || "").trim()).filter(Boolean)
    : [];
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
        : ids.length > 0
          ? { id: { in: ids } }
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

  // details changed on the company's website (phone, address, amount...)
  let parcels = {};
  try {
    parcels = await fetchParcels(
      conn.client,
      active.map((o) => o.trackingNumber),
      active.reduce(
        (min, o) => (o.sentToCarrierAt && (!min || o.sentToCarrierAt < min) ? o.sentToCarrierAt : min),
        null,
      ),
    );
  } catch {
    parcels = {};
  }
  let infos = {};
  try {
    infos = await fetchParcelInfos(conn.client, active.map((o) => o.trackingNumber));
  } catch {
    infos = {};
  }

  // Deleted on the company's website: the company reports the parcel nowhere.
  // That alone is no proof (archived parcels are not listed either), so each
  // one is asked once more, and only "Commande inexistante" frees the order.
  const freedIds = new Set();
  const unreported = active
    .filter(
      (o) =>
        sentWithConnectedCompany(o, conn.carrier) &&
        !res.statuses[o.trackingNumber] &&
        !parcels[o.trackingNumber] &&
        !infos[o.trackingNumber],
    )
    .slice(0, MAX_GONE_CHECKS);
  for (const order of unreported) {
    let check;
    try {
      check = await conn.client.getTrackingInfo(order.trackingNumber);
    } catch {
      continue;
    }
    if (check && !check.ok && check.missing) {
      await freeOrder(order.id);
      freedIds.add(order.id);
    }
  }

  let updated = 0;
  let detailsUpdated = 0;
  let markedPaid = 0;
  for (const order of active) {
    if (freedIds.has(order.id)) continue;
    const parcelChanges = parcelChangesFor(
      order,
      parcels[order.trackingNumber],
      infos[order.trackingNumber],
    );
    if (countsAsDetailChange(parcelChanges)) detailsUpdated += 1;
    // /get/orders also carries the status: use it when the status call missed one
    const rawStatus =
      res.statuses[order.trackingNumber] || parcels[order.trackingNumber]?.status;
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
        ...(parcelChanges || {}),
        ...(nextStatus ? { carrierStatus: nextStatus } : {}),
        ...(isShipped ? { carrierValidated: true } : {}),
        lastSyncedAt: new Date(),
      },
    });
    queueSheetRefresh(shop, order.id);
    if (changed) {
      updated += 1;
      await syncStatusEventToShopify(admin, {
        shopifyOrderId: order.shopifyOrderId,
        carrierStatus: nextStatus,
      });
    }
    // delivered (livré, encaissé, payé...): the customer paid the driver
    const status = nextStatus || order.carrierStatus;
    if (
      !order.shopifyMarkedPaid &&
      shopifyEventForCarrierStatus(status) === "DELIVERED" &&
      (await markShopifyOrderPaid(admin, order.shopifyOrderId))
    ) {
      markedPaid += 1;
      await prisma.codOrder.update({
        where: { id: order.id },
        data: { shopifyMarkedPaid: true },
      });
    }
  }

  return { ok: true, updated, detailsUpdated, markedPaid, freed: freedIds.size };
}

// /get/orders lists the parcels in process (40 per page, archived ones
// excluded). Pages are read until every wanted tracking is found.
const MAX_PARCEL_PAGES = 10;

async function fetchParcels(client, trackings, since) {
  const wanted = new Set(trackings.filter(Boolean));
  const found = {};
  const startDate = since
    ? new Date(new Date(since).getTime() - 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
    : undefined;
  for (let page = 1; page <= MAX_PARCEL_PAGES && wanted.size > 0; page++) {
    const res = await client.getOrders({ page, startDate });
    if (!res.ok || res.orders.length === 0) break;
    for (const row of res.orders) {
      if (wanted.has(row.tracking)) {
        found[row.tracking] = row;
        wanted.delete(row.tracking);
      }
    }
    if (res.orders.length < 40) break;
  }
  return found;
}

// /get/trackings/info for many parcels: the commune name, the remark and the
// driver, which /get/orders does not give. 50 trackings per request.
async function fetchParcelInfos(client, trackings) {
  const found = {};
  const list = [...new Set(trackings.filter(Boolean))];
  for (let i = 0; i < list.length; i += 50) {
    const res = await client.getTrackingsInfo(list.slice(i, i + 50));
    if (!res.ok || !res.data || typeof res.data !== "object") break;
    for (const [tracking, entry] of Object.entries(res.data)) {
      if (entry && typeof entry === "object" && entry.OrderInfo) found[tracking] = entry.OrderInfo;
    }
  }
  return found;
}

// The document has no "label printed" field, but a label printed on the
// company's website locks the parcel there. Look for any sign of it in what
// the company sends: a field named like label / etiquette / imprime / lock
// with a value, or a tracking event such as "Étiquette imprimée".
const PRINT_KEY = /(label|etiquette|étiquette|print|imprim|verrou|lock)/i;
const PRINT_TEXT =
  /((étiquette|etiquette|label)\W+(\w+\W+){0,3}(imprim|print))|(imprim\w*\W+(\w+\W+){0,3}(étiquette|etiquette|label))|verrouill/i;
function isSet(value) {
  if (value === true) return true;
  if (typeof value === "number") return value > 0;
  if (typeof value === "string") {
    // a flag or a date, never free text such as a status label
    const v = value.trim().toLowerCase();
    return ["1", "true", "oui", "yes"].includes(v) || /^\d{4}-\d{2}-\d{2}/.test(v);
  }
  return false;
}
export function labelPrintedFromCarrier(...sources) {
  const seen = new Set();
  const walk = (value, depth) => {
    if (!value || typeof value !== "object" || depth > 5 || seen.has(value)) return false;
    seen.add(value);
    for (const [key, val] of Object.entries(value)) {
      // a link to the label is not a sign that it was printed
      if (PRINT_KEY.test(key) && !/(url|link|lien)/i.test(key) && isSet(val)) return true;
      if (typeof val === "string" && PRINT_TEXT.test(val)) return true;
      if (typeof val === "object" && walk(val, depth + 1)) return true;
    }
    return false;
  };
  return sources.some((source) => walk(source, 0));
}

// DHD sends its dates in Algerian time (UTC+1) without a zone
function carrierDate(value) {
  const v = String(value ?? "").trim();
  if (!v) return null;
  const iso = /[zZ]|[+-]\d{2}:?\d{2}$/.test(v) ? v : `${v.replace(" ", "T")}+01:00`;
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? null : date;
}
const sameTime = (a, b) => (a ? new Date(a).getTime() : 0) === (b ? b.getTime() : 0);

// the company's last remark on the parcel (delivery attempt, MAJ...)
function lastCarrierEvent(row) {
  const reasons = Array.isArray(row?.status_reason) ? row.status_reason : [];
  const last = reasons[reasons.length - 1];
  if (!last) return "";
  const text = [last.remarque, last.commentaires].map((v) => String(v ?? "").trim()).filter(Boolean);
  const where = [last.station, last.livreur].map((v) => String(v ?? "").trim()).filter(Boolean);
  return `${text.join(" - ")}${where.length ? ` (${where.join(", ")})` : ""}`.slice(0, 300);
}

// Changes that only follow the company's side (fees, payment, driver...):
// not counted as "details changed by the merchant".
const CARRIER_META_FIELDS = new Set([
  "carrierFee",
  "carrierPaid",
  "deliveredAt",
  "carrierUpdatedAt",
  "carrierLastEvent",
  "driverName",
  "driverPhone",
  "labelPrinted",
]);
export function countsAsDetailChange(changes) {
  return Boolean(changes) && Object.keys(changes).some((k) => !CARRIER_META_FIELDS.has(k));
}

// Fields of our order that differ from the company's parcel, or null.
// row: a /get/orders row (fees, payment, delivery date, remarks; no commune
// name). info: the OrderInfo of /get/trackings/info (commune name, remarque,
// driver). The product is only taken when it is no longer the label we sent,
// so an unchanged parcel keeps its product, variant and quantity.
export function parcelChangesFor(order, row, info = null) {
  if (!row && !info) return null;
  const text = (v) => String(v ?? "").trim();
  const pick = (...keys) => {
    for (const [src, key] of keys) {
      if (src && src[key] !== undefined && src[key] !== null) return src[key];
    }
    return undefined;
  };
  const changes = {};

  const name = text(pick([row, "client"], [info, "client"]));
  if (name && name !== order.customerName) changes.customerName = name.slice(0, 100);

  const phone = normalizePhone(text(pick([row, "phone"], [info, "phone"])));
  if (phone && phone !== order.phone) changes.phone = phone;

  const phone2Raw = pick([row, "phone_2"], [info, "phone_2"]);
  if (row || info) {
    const phone2 = normalizePhone(text(phone2Raw)) || "";
    if (phone2 !== (order.phone2 || "")) changes.phone2 = phone2;
  }

  const address = text(pick([row, "adresse"], [info, "adresse"]));
  if (address && address !== order.address) changes.address = address.slice(0, 300);

  const commune = text(pick([info, "commune"], [row, "commune"]));
  if (commune && commune !== order.commune) changes.commune = commune.slice(0, 80);

  const wilaya = Number(pick([row, "wilaya_id"], [info, "wilaya_id"]));
  if (Number.isInteger(wilaya) && wilaya > 0 && wilaya !== order.wilayaCode) {
    changes.wilayaCode = wilaya;
  }

  const stopDesk = pick([row, "stop_desk"], [info, "stop_desk"]);
  if (stopDesk !== undefined && text(stopDesk) !== "") {
    const deliveryType = Number(stopDesk) === 1 ? "desk" : "home";
    if (deliveryType !== order.deliveryType) changes.deliveryType = deliveryType;
  }

  const montantRaw = pick([row, "montant"], [info, "montant"]);
  const montant = Number(montantRaw);
  if (text(montantRaw) !== "" && Number.isFinite(montant) && Math.round(montant) !== order.total) {
    changes.total = Math.round(montant);
  }

  const product = text(pick([row, "products"], [info, "produit"]));
  if (product && product !== carrierProductLabel(order) && product !== order.productTitle) {
    changes.productTitle = product.slice(0, 200);
    changes.variantTitle = "";
  }

  // the remark is only in /get/trackings/info; what we sent is the note cut to 255
  if (info && info.remarque !== undefined && info.remarque !== null) {
    const remarque = text(info.remarque);
    if (remarque !== text(order.note).slice(0, 255)) changes.note = remarque.slice(0, 500);
  }

  const fee = Number(pick([row, "tarif_prestation"], [info, "tarif_prestation"]));
  if (Number.isFinite(fee) && Math.round(fee) !== (order.carrierFee || 0)) {
    changes.carrierFee = Math.round(fee);
  }

  if (row) {
    const paid = row.payment_id !== null && row.payment_id !== undefined && text(row.payment_id) !== "";
    if (paid !== Boolean(order.carrierPaid)) changes.carrierPaid = paid;

    const deliveredAt = carrierDate(row.livred_at);
    if (!sameTime(order.deliveredAt, deliveredAt)) changes.deliveredAt = deliveredAt;

    const updatedAt = carrierDate(row.last_updated_at);
    if (updatedAt && !sameTime(order.carrierUpdatedAt, updatedAt)) changes.carrierUpdatedAt = updatedAt;

    const event = lastCarrierEvent(row);
    if (event && event !== (order.carrierLastEvent || "")) changes.carrierLastEvent = event;
  }

  if (info) {
    const driverName = text(info.driver_name).slice(0, 100);
    const driverPhone = text(info.driver_phone).slice(0, 20);
    if (driverName !== (order.driverName || "")) changes.driverName = driverName;
    if (driverPhone !== (order.driverPhone || "")) changes.driverPhone = driverPhone;
  }

  if (!order.labelPrinted && labelPrintedFromCarrier(row, info)) changes.labelPrinted = true;

  // a redacted buyer stays redacted: the company still has the parcel's
  // contact details, but they must not come back into our records
  if (order.customerName === REDACTED_CUSTOMER_NAME) {
    for (const key of ["customerName", "phone", "phone2", "address", "note"]) {
      delete changes[key];
    }
  }

  return Object.keys(changes).length > 0 ? changes : null;
}

/** @returns {Promise<{ error?: string, order?: any, client?: any, carrier?: any }>} */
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
  queueSheetRefresh(shop, ctx.order.id);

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

// Once an order is uploaded, the delivery company owns the parcel: the app
// never writes its details again, it only reads them back (see
// parcelChangesFor and syncCarrierOrderStatuses). To change an order, either
// change it on the company's website, or delete the parcel and edit the order
// before uploading it again.

// The order without its parcel: back to "confirmed" (it was confirmed to be
// uploaded), ready to be edited and uploaded again. Everything the parcel
// left on the order goes, so nothing points to a parcel that does not exist.
export const FREED_ORDER = {
  status: "confirmed",
  carrier: "",
  trackingNumber: "",
  carrierStatus: "",
  carrierValidated: false,
  labelPrinted: false,
  sentToCarrierAt: null,
  lastSyncedAt: null,
  carrierFee: 0,
  carrierPaid: false,
  deliveredAt: null,
  carrierUpdatedAt: null,
  carrierLastEvent: "",
  driverName: "",
  driverPhone: "",
};

// A parcel sent with another company (the shop changed company since) is
// unknown to the one connected now: that is no proof it was deleted.
function sentWithConnectedCompany(order, carrier) {
  return !order.carrier || order.carrier === carrier?.name;
}

async function freeOrder(orderId) {
  const row = await prisma.codOrder.update({ where: { id: orderId }, data: FREED_ORDER });
  if (row?.shop) queueSheetRefresh(row.shop, orderId);
}

export const PARCEL_GONE_MESSAGE =
  "The parcel was deleted at the delivery company: the order is back to Confirmed, ready to be edited and uploaded again.";

export async function deleteCarrierOrder({ shop, orderId }) {
  const ctx = await loadOrderWithClient(shop, orderId);
  if (ctx.error) return { ok: false, error: ctx.error };

  const res = await ctx.client.deleteOrder(ctx.order.trackingNumber);
  // already deleted on the company's website: free the order here too,
  // otherwise it would keep a tracking number that leads nowhere
  if (!res.ok && !res.missing) return { ok: false, error: res.error };

  await freeOrder(ctx.order.id);
  return {
    ok: true,
    message: res.missing
      ? PARCEL_GONE_MESSAGE
      : `${res.message || "Parcel deleted"}: the order is back to Confirmed.`,
  };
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
  queueSheetRefresh(shop, ctx.order.id);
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
  queueSheetRefresh(shop, ctx.order.id);
  return { ok: true, message: res.message };
}

export async function getCarrierOrderDetails({ shop, orderId }) {
  const ctx = await loadOrderWithClient(shop, orderId);
  if (ctx.error) return { ok: false, error: ctx.error };

  const tracking = ctx.order.trackingNumber;
  const [trackingRes, majRes, statusRes, parcelRes, infoRes] = await Promise.all([
    ctx.client.getTrackingInfo(tracking),
    ctx.client.getMaj(tracking),
    ctx.client.getOrdersStatus([tracking]).catch(() => ({ ok: false })),
    ctx.client
      .getOrders({ tracking })
      .catch(() => ({ ok: false, orders: [] })),
    ctx.client.getTrackingsInfo([tracking]).catch(() => ({ ok: false })),
  ]);
  const orderInfo = infoRes.ok ? infoRes.data?.[tracking]?.OrderInfo || null : null;
  const live = statusRes.ok ? statusRes.details?.[tracking] || null : null;
  // the parcel as the delivery company has it (archived parcels are not listed)
  const row = parcelRes.ok
    ? parcelRes.orders.find((r) => r.tracking === tracking) || null
    : null;
  // Deleted on the company's website: it says the parcel is unknown and sends
  // nothing about it. An archived parcel is missing from the list too, so the
  // list alone is never enough to say it is gone.
  const missing = Boolean(trackingRes.missing) && !row && !orderInfo;
  if (missing && sentWithConnectedCompany(ctx.order, ctx.carrier)) {
    // gone for good: free the order now, no need to press "Delete parcel"
    await freeOrder(ctx.order.id);
    return { ok: true, tracking, missing: true, freed: true, message: PARCEL_GONE_MESSAGE };
  }
  const src = row || orderInfo;
  const parcel = src
    ? {
        customerName: String(src.client || ""),
        phone: String(src.phone || ""),
        phone2: String(src.phone_2 || ""),
        address: String(src.adresse || ""),
        commune: String(orderInfo?.commune || row?.commune || ""),
        wilayaCode: Number(src.wilaya_id) || null,
        total: Number(src.montant),
        productTitle: String(row?.products || orderInfo?.produit || ""),
        note: orderInfo ? String(orderInfo.remarque || "") : null,
        deliveryType:
          src.stop_desk === undefined || src.stop_desk === null
            ? null
            : Number(src.stop_desk) === 1
              ? "desk"
              : "home",
        fee: Number(src.tarif_prestation) || 0,
        returnFee: Number(src.tarif_retour) || 0,
        paid: Boolean(row && row.payment_id),
        deliveredAt: row?.livred_at || null,
        returnAskedAt: row?.return_asked_at || null,
        updatedAt: row?.last_updated_at || null,
        driverName: String(orderInfo?.driver_name || ""),
        driverPhone: String(orderInfo?.driver_phone || ""),
        reasons: Array.isArray(row?.status_reason) ? row.status_reason : [],
      }
    : null;

  // what the company has now is fresher than the last sync: keep it
  const liveKey = live?.status ? normalizeStatusKey(live.status) : "";
  const parcelChanges = parcelChangesFor(ctx.order, row, orderInfo);
  const printedNow =
    !ctx.order.labelPrinted &&
    !parcelChanges?.labelPrinted &&
    labelPrintedFromCarrier(trackingRes.ok ? trackingRes.info : null, live);
  if ((liveKey && liveKey !== ctx.order.carrierStatus) || parcelChanges || printedNow) {
    await prisma.codOrder.update({
      where: { id: ctx.order.id },
      data: {
        ...(parcelChanges || {}),
        ...(liveKey ? { carrierStatus: liveKey } : {}),
        ...(printedNow ? { labelPrinted: true } : {}),
        lastSyncedAt: new Date(),
      },
    });
    queueSheetRefresh(shop, ctx.order.id);
  }

  return {
    ok: true,
    tracking,
    carrierStatus: liveKey || ctx.order.carrierStatus,
    info: trackingRes.ok ? trackingRes.info : null,
    infoError: trackingRes.ok ? "" : trackingRes.error,
    maj: majRes.ok ? majRes.items : [],
    missing,
    attempts: live?.attempts || [],
    desk: live?.desk || null,
    parcel,
    labelPrinted: Boolean(
      ctx.order.labelPrinted || parcelChanges?.labelPrinted || printedNow,
    ),
    // exactly what the company sent, to check by eye
    raw: {
      parcel: row,
      orderInfo,
      status: live,
      tracking: trackingRes.ok ? trackingRes.info : null,
    },
  };
}

// Sync started on its own when the orders page (or one order) is opened, so
// it always shows the real delivery status. Pages are opened often and the
// company allows 50 requests a minute: a shop is synced at most once a minute
// (one order: every 20 s), and a sync already running is shared, never
// started twice.
const SHOP_AUTO_SYNC_GAP_MS = 60 * 1000;
const ORDER_AUTO_SYNC_GAP_MS = 20 * 1000;
const lastAutoSync = new Map();
const runningAutoSync = new Map();

export async function autoSyncCarrierStatuses({ admin, shop, orderId = null }) {
  const key = orderId ? `${shop}#${orderId}` : shop;
  const running = runningAutoSync.get(key);
  if (running) return running;

  const now = Date.now();
  const gap = orderId ? ORDER_AUTO_SYNC_GAP_MS : SHOP_AUTO_SYNC_GAP_MS;
  const recent = (k, ms) => now - (lastAutoSync.get(k) || 0) < ms;
  // the whole shop was just synced: the order is fresh too
  if (recent(key, gap) || (orderId && recent(shop, ORDER_AUTO_SYNC_GAP_MS))) {
    return { ok: true, skipped: true };
  }

  if (lastAutoSync.size > 5000) lastAutoSync.clear();
  lastAutoSync.set(key, now);
  const run = syncCarrierOrderStatuses({ admin, shop, orderId }).finally(() =>
    runningAutoSync.delete(key),
  );
  runningAutoSync.set(key, run);
  return run;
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

function cleanIdList(orderIds) {
  return Array.isArray(orderIds)
    ? [...new Set(orderIds.map((v) => String(v || "").trim()).filter(Boolean))]
    : [];
}

// /valid/order for several uploaded parcels (one request each). Parcels that
// are already shipped are skipped; after shipping they can no longer be edited.
export async function validCarrierOrdersBulk({
  admin,
  shop,
  orderIds,
  askCollection = false,
}) {
  const ids = cleanIdList(orderIds).slice(0, MAX_BULK_PARCELS);
  const conn = await getShopCarrierClient(shop);
  if (!conn) return { ok: false, error: "Delivery company is not connected." };

  const orders = await prisma.codOrder.findMany({
    where: {
      shop,
      id: { in: ids },
      trackingNumber: { not: "" },
      carrierValidated: false,
    },
  });
  if (orders.length === 0) {
    return { ok: false, error: "None of the selected parcels are waiting to be shipped." };
  }

  let sent = 0;
  const errors = [];
  for (const order of orders) {
    let res;
    try {
      res = await conn.client.validOrder(order.trackingNumber, askCollection);
    } catch (error) {
      res = { ok: false, error: error.message };
    }
    if (!res.ok) {
      errors.push(`${order.orderName}: ${res.error}`);
      continue;
    }
    await prisma.codOrder.update({
      where: { id: order.id },
      data: { carrierValidated: true, carrierStatus: "expedie" },
    });
    queueSheetRefresh(shop, order.id);
    await syncTrackingToShopify(admin, {
      shopifyOrderId: order.shopifyOrderId,
      carrierName: conn.carrier.name,
      trackingNumber: order.trackingNumber,
    });
    sent += 1;
  }

  return {
    ok: sent > 0,
    sent,
    failed: errors.length,
    error: errors[0] || "",
  };
}

// /valid/returns takes every tracking in one request, but only answers
// "success" or "fail" for the whole list: the statuses are then synced to see
// which parcels Ecotrack really marked as received.
export async function validCarrierReturnsBulk({ admin, shop, orderIds }) {
  const ids = cleanIdList(orderIds).slice(0, 100);
  const conn = await getShopCarrierClient(shop);
  if (!conn) return { ok: false, error: "Delivery company is not connected." };

  const orders = await prisma.codOrder.findMany({
    where: { shop, id: { in: ids }, trackingNumber: { not: "" } },
    select: { id: true, trackingNumber: true },
  });
  if (orders.length === 0) {
    return { ok: false, error: "Select parcels that have a tracking number." };
  }

  const res = await conn.client.validReturns(orders.map((o) => o.trackingNumber));
  if (!res.ok) return { ok: false, error: res.error };

  await syncCarrierOrderStatuses({
    admin,
    shop,
    orderIds: orders.map((o) => o.id),
  }).catch(() => {});
  return { ok: true, message: `Returns confirmed for ${orders.length} parcel(s)` };
}

/* eslint-disable react/prop-types */
import { useEffect, useState } from "react";
import {
  useFetcher,
  useLoaderData,
  useRevalidator,
  useRouteError,
  useSearchParams,
} from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import {
  deleteCodOrder,
  getOrderVariantOptions,
  listOrders,
  OrderError,
  updateOrderStatus,
  updateShopifyAndCodOrder,
} from "../models/order.server";
import { getCarrierSummary } from "../models/carrier.server";
import { loadShippingContext } from "../models/shipping.server";
import {
  addCarrierMaj,
  askCarrierReturn,
  deleteCarrierOrder,
  getCarrierOrderDetails,
  syncCarrierOrderStatuses,
  updateCarrierOrder,
  uploadConfirmedOrdersBulk,
  uploadOrderToCarrier,
  validCarrierOrder,
  validCarrierReturn,
} from "../models/carrierOrders.server";
import {
  DELIVERY_TYPE_LABELS,
  formatCarrierStatus,
  formatTrackingEvent,
  ORDER_STATUSES,
  ORDER_STATUS_MAP,
} from "../lib/orders";

const PAGE_SIZE = 25;

function formatAlgiersDate(date) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Algiers",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

function whatsappUrl(localPhone) {
  const digits = String(localPhone || "").replace(/\D/g, "");
  if (!digits) return "";
  const intl = digits.startsWith("0") ? `213${digits.slice(1)}` : digits;
  return `https://wa.me/${intl}`;
}

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const url = new URL(request.url);

  const q = url.searchParams.get("q") || "";
  const status = url.searchParams.get("status") || "";
  const wilaya = Number(url.searchParams.get("wilaya")) || 0;
  const delivery = url.searchParams.get("delivery") || "";
  const page = Math.max(
    1,
    parseInt(url.searchParams.get("page") || "1", 10) || 1,
  );

  const [listResult, shippingContext, carrierSummary, shopResponse] =
    await Promise.all([
      listOrders({
        shop: session.shop,
        q,
        status,
        wilayaCode: wilaya,
        deliveryType: delivery,
        page,
        pageSize: PAGE_SIZE,
      }),
      loadShippingContext(session.shop),
      getCarrierSummary(session.shop),
      admin.graphql(
        `#graphql
        query CodOrdersShopCurrency {
          shop {
            currencyCode
          }
        }`,
      ),
    ]);

  const shopJson = await shopResponse.json();
  const currencyCode = shopJson.data?.shop?.currencyCode || "DZD";

  const wilayas = shippingContext.locations.map((w) => ({
    code: w.code,
    name: w.name,
    communes: w.communes || [],
    desk: w.desk || [],
  }));
  const wilayaNames = Object.fromEntries(wilayas.map((w) => [w.code, w.name]));

  return {
    orders: listResult.orders.map((o) => ({
      id: o.id,
      orderName: o.orderName,
      shopifyOrderNumericId: String(o.shopifyOrderId || "").replace(/\D/g, ""),
      createdAt: formatAlgiersDate(o.createdAt),
      customerName: o.customerName,
      phone: o.phone,
      wilayaCode: o.wilayaCode,
      wilayaName: o.wilayaName || wilayaNames[o.wilayaCode] || "",
      commune: o.commune,
      address: o.address,
      productTitle: o.productTitle,
      variantTitle: o.variantTitle,
      quantity: o.quantity,
      deliveryType: o.deliveryType,
      shipping: o.shipping,
      total: o.total,
      note: o.note,
      status: o.status,
      carrier: o.carrier,
      trackingNumber: o.trackingNumber,
      carrierStatus: o.carrierStatus,
      carrierValidated: o.carrierValidated,
      labelPrinted: o.labelPrinted,
    })),
    totalCount: listResult.totalCount,
    statusCounts: listResult.statusCounts,
    page: listResult.page,
    pageSize: listResult.pageSize,
    wilayas,
    currencyCode,
    carrierName: carrierSummary?.name || "",
    carrierConnected: Boolean(carrierSummary),
    filters: { q, status, wilaya, delivery },
  };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = String(form.get("intent") || "");
  const id = String(form.get("id") || "");

  if (intent === "status") {
    const status = String(form.get("status") || "");
    if (status === "upload_to_delivery") {
      const res = await uploadOrderToCarrier({
        shop: session.shop,
        orderId: id,
      });
      if (!res.ok) return { ok: false, error: res.error };
      const message = res.alreadyUploaded
        ? `Status updated (${res.tracking})`
        : `Uploaded to delivery (${res.tracking})`;
      return { ok: true, message };
    }

    try {
      const updated = await updateOrderStatus({
        shop: session.shop,
        id,
        status,
      });
      if (!updated) return { ok: false, error: "Order not found" };
      return { ok: true, message: "Status updated" };
    } catch (error) {
      if (error instanceof OrderError) {
        return { ok: false, error: error.message };
      }
      throw error;
    }
  }

  if (intent === "upload_confirmed") {
    const res = await uploadConfirmedOrdersBulk({ shop: session.shop });
    if (!res.ok) return { ok: false, error: res.error };
    const message =
      res.failed > 0
        ? `Uploaded ${res.sent} order(s) (${res.failed} failed)`
        : `Uploaded ${res.sent} order(s) to delivery`;
    return { ok: true, message };
  }

  if (intent === "sync_carrier") {
    const res = await syncCarrierOrderStatuses({
      admin,
      shop: session.shop,
      orderId: id || null,
    });
    if (!res.ok) return { ok: false, error: res.error };
    return {
      ok: true,
      message: res.updated
        ? `Synced ${res.updated} shipment(s)`
        : res.message || "Delivery statuses are up to date",
    };
  }

  if (intent === "valid_carrier") {
    const askCollection = form.get("askCollection") === "true";
    const res = await validCarrierOrder({
      admin,
      shop: session.shop,
      orderId: id,
      askCollection,
    });
    if (!res.ok) return { ok: false, error: res.error };
    const message = res.shopifySynced
      ? "Validated, shipped & synced to Shopify"
      : res.shopifyWarning
        ? `Validated in carrier (Shopify sync skipped: ${res.shopifyWarning})`
        : res.message || "Order validated & shipped";
    return { ok: true, message };
  }

  if (intent === "update_carrier") {
    const res = await updateCarrierOrder({
      shop: session.shop,
      orderId: id,
      patch: {
        customerName: String(form.get("customerName") || ""),
        phone: String(form.get("phone") || ""),
        address: String(form.get("address") || ""),
        commune: String(form.get("commune") || ""),
        wilayaCode: String(form.get("wilayaCode") || ""),
        wilayaName: String(form.get("wilayaName") || ""),
        total: String(form.get("total") || ""),
        productTitle: String(form.get("productTitle") || ""),
        deliveryType: String(form.get("deliveryType") || ""),
        note: String(form.get("note") || ""),
      },
    });
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true, message: res.message || "Order updated in carrier" };
  }

  if (intent === "delete_carrier") {
    const res = await deleteCarrierOrder({ shop: session.shop, orderId: id });
    if (!res.ok) return { ok: false, error: res.error };
    return {
      ok: true,
      closed: true,
      message: res.message || "Deleted from delivery company",
    };
  }

  if (intent === "add_maj") {
    const content = String(form.get("content") || "");
    const res = await addCarrierMaj({
      shop: session.shop,
      orderId: id,
      content,
    });
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true, refreshDetails: true, message: res.message };
  }

  if (intent === "ask_return") {
    const res = await askCarrierReturn({ shop: session.shop, orderId: id });
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true, message: res.message };
  }

  if (intent === "valid_return") {
    const res = await validCarrierReturn({ shop: session.shop, orderId: id });
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true, message: res.message };
  }

  if (intent === "delete_order") {
    const res = await deleteCodOrder({ admin, shop: session.shop, id });
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true, message: res.message };
  }

  if (intent === "order_edit_options") {
    const res = await getOrderVariantOptions({
      admin,
      shop: session.shop,
      id,
    });
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true, options: res };
  }

  if (intent === "edit_order") {
    const res = await updateShopifyAndCodOrder({
      admin,
      shop: session.shop,
      id,
      input: {
        customerName: String(form.get("customerName") || ""),
        phone: String(form.get("phone") || ""),
        wilayaCode: String(form.get("wilayaCode") || ""),
        wilayaName: String(form.get("wilayaName") || ""),
        commune: String(form.get("commune") || ""),
        address: String(form.get("address") || ""),
        deliveryType: String(form.get("deliveryType") || ""),
        note: String(form.get("note") || ""),
        variantId: String(form.get("variantId") || ""),
        originalVariantId: String(form.get("originalVariantId") || ""),
        variantTitle: String(form.get("variantTitle") || ""),
        quantity: String(form.get("quantity") || ""),
        originalQuantity: String(form.get("originalQuantity") || ""),
      },
    });
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true, closed: true, message: res.message };
  }

  if (intent === "carrier_details") {
    const res = await getCarrierOrderDetails({ shop: session.shop, orderId: id });
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true, details: res };
  }

  return { ok: false, error: "Unsupported action" };
};

const controlStyle = {
  padding: "6px 10px",
  border: "1px solid #c9cccf",
  borderRadius: 6,
  fontSize: 13,
  background: "#fff",
  boxSizing: "border-box",
};

const miniBtnStyle = {
  padding: "3px 8px",
  border: "1px solid #c9cccf",
  borderRadius: 5,
  fontSize: 11,
  background: "#fff",
  cursor: "pointer",
};

const thStyle = {
  padding: "8px 10px",
  fontSize: 12,
  fontWeight: 600,
  color: "#616161",
  borderBottom: "1px solid #e1e3e5",
  whiteSpace: "nowrap",
};

const tdStyle = {
  padding: "10px",
  fontSize: 13,
  borderBottom: "1px solid #f1f2f3",
  verticalAlign: "top",
};

async function openLabelPdf(
  orderId,
  trackingNumber,
  shopify,
  onFallback,
  onLoaded,
) {
  try {
    const res = await fetch(`/app/orders/${orderId}/label`);
    if (!res.ok) {
      const msg = await res.text();
      shopify.toast.show(msg || "Could not load label", { isError: true });
      return;
    }
    if (onLoaded) onLoaded();
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const popup = window.open(url, "_blank", "noopener,noreferrer");
    if (!popup) {
      if (onFallback) {
        onFallback({ url, tracking: trackingNumber });
      } else {
        const a = document.createElement("a");
        a.href = url;
        a.download = `label-${trackingNumber || orderId}.pdf`;
        a.click();
      }
      shopify.toast.show(
        "Popup blocked by browser — use the download link shown.",
      );
    }
    setTimeout(() => URL.revokeObjectURL(url), 120_000);
  } catch {
    shopify.toast.show("Could not load label", { isError: true });
  }
}

function renderOrderNote(note) {
  const match = String(note || "").match(/((?:https?:\/\/[^\s]+)?\/files\/[A-Za-z0-9_-]+)/);
  if (!match) return note;
  const url = match[1];
  const prefix = note.slice(0, match.index).trim();
  return (
    <>
      {prefix ? `${prefix} ` : ""}
      <a href={url} target="_blank" rel="noreferrer">
        View image
      </a>
    </>
  );
}

function CarrierModal({ order, wilayas, onClose }) {
  const opFetcher = useFetcher();
  const detailsFetcher = useFetcher();
  const revalidator = useRevalidator();
  const shopify = useAppBridge();

  const [askCollection, setAskCollection] = useState(false);
  const [majText, setMajText] = useState("");
  const [labelFallback, setLabelFallback] = useState(null);
  const [edit, setEdit] = useState({
    customerName: order.customerName,
    phone: order.phone,
    address: order.address || order.commune,
    wilayaCode: String(order.wilayaCode),
    commune: order.commune,
    total: String(order.total),
    productTitle: order.productTitle,
    deliveryType: order.deliveryType,
    note: order.note,
  });

  const selectedWilaya = wilayas.find(
    (w) => String(w.code) === String(edit.wilayaCode),
  );
  const communeOptions =
    edit.deliveryType === "desk" && selectedWilaya?.desk?.length
      ? selectedWilaya.desk
      : selectedWilaya?.communes || [];

  useEffect(() => {
    detailsFetcher.submit(
      { intent: "carrier_details", id: order.id },
      { method: "POST" },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.id]);

  useEffect(() => {
    const data = opFetcher.data;
    if (!data) return;
    if (data.ok) {
      shopify.toast.show(data.message || "Done");
      if (data.closed) {
        onClose();
        return;
      }
      if (data.refreshDetails) {
        setMajText("");
        detailsFetcher.submit(
          { intent: "carrier_details", id: order.id },
          { method: "POST" },
        );
      }
    } else if (data.ok === false) {
      shopify.toast.show(data.error || "Operation failed", { isError: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opFetcher.data]);

  const isShipped =
    order.carrierValidated ||
    (Boolean(order.carrierStatus) &&
      !["en_preparation", "en_preparation_stock", "prete_a_expedier"].includes(
        order.carrierStatus,
      ));

  const busy = opFetcher.state !== "idle";
  const details = detailsFetcher.data?.details;
  const activity = details?.info?.activity || [];
  const majItems = details?.maj || [];

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        background: "rgba(0,0,0,0.45)",
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        padding: 20,
        overflowY: "auto",
      }}
    >
      <div
        style={{
          background: "#fff",
          borderRadius: 10,
          maxWidth: 760,
          width: "100%",
          padding: 20,
          boxShadow: "0 12px 32px rgba(0,0,0,0.2)",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderBottom: "1px solid #e1e3e5",
            paddingBottom: 12,
            marginBottom: 16,
          }}
        >
          <div>
            <strong style={{ fontSize: 16 }}>
              {order.orderName} — {order.trackingNumber}
            </strong>
            <div style={{ fontSize: 12, color: "#616161" }}>
              {order.carrier || "Delivery company"}
            </div>
          </div>
          <button type="button" style={controlStyle} onClick={onClose}>
            Close
          </button>
        </div>

        {/* Quick Carrier Operations */}
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 8,
            alignItems: "center",
            marginBottom: 16,
            padding: 12,
            background: "#f6f6f7",
            borderRadius: 8,
          }}
        >
          <button
            type="button"
            style={controlStyle}
            onClick={() =>
              openLabelPdf(
                order.id,
                order.trackingNumber,
                shopify,
                setLabelFallback,
                () => revalidator.revalidate(),
              )
            }
          >
            Print label (PDF)
          </button>
          <button
            type="button"
            style={controlStyle}
            disabled={busy}
            onClick={() =>
              opFetcher.submit(
                { intent: "sync_carrier", id: order.id },
                { method: "POST" },
              )
            }
          >
            Sync status
          </button>
          {!isShipped && (
            <>
              <label
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  gap: 4,
                  fontSize: 12,
                }}
              >
                <input
                  type="checkbox"
                  checked={askCollection}
                  onChange={(e) => setAskCollection(e.target.checked)}
                />
                Ask pickup
              </label>
              <button
                type="button"
                style={{
                  ...controlStyle,
                  background: "#111",
                  color: "#fff",
                  borderColor: "#111",
                }}
                disabled={busy}
                onClick={() =>
                  opFetcher.submit(
                    {
                      intent: "valid_carrier",
                      id: order.id,
                      askCollection: String(askCollection),
                    },
                    { method: "POST" },
                  )
                }
              >
                Validate &amp; ship
              </button>
            </>
          )}
          {isShipped && (
            <>
              <button
                type="button"
                style={controlStyle}
                disabled={busy}
                onClick={() =>
                  opFetcher.submit(
                    { intent: "ask_return", id: order.id },
                    { method: "POST" },
                  )
                }
              >
                Ask for return
              </button>
              <button
                type="button"
                style={controlStyle}
                disabled={busy}
                onClick={() =>
                  opFetcher.submit(
                    { intent: "valid_return", id: order.id },
                    { method: "POST" },
                  )
                }
              >
                Validate return receipt
              </button>
            </>
          )}
          {!isShipped && (
            <button
              type="button"
              style={{ ...controlStyle, color: "#b91c1c" }}
              disabled={busy}
              onClick={() =>
                opFetcher.submit(
                  { intent: "delete_carrier", id: order.id },
                  { method: "POST" },
                )
              }
            >
              Delete from carrier
            </button>
          )}
        </div>

        {labelFallback && (
          <div style={{ marginBottom: 12, fontSize: 13 }}>
            <a
              href={labelFallback.url}
              download={`label-${labelFallback.tracking}.pdf`}
              target="_blank"
              rel="noreferrer"
            >
              Download / open label PDF ({labelFallback.tracking})
            </a>
          </div>
        )}

        {/* Update order in carrier (when editable) */}
        {!isShipped && (
          <details style={{ marginBottom: 16 }}>
            <summary
              style={{ cursor: "pointer", fontWeight: 600, fontSize: 13 }}
            >
              Edit order in carrier (before shipping)
            </summary>
            {order.labelPrinted && (
              <div
                style={{
                  marginTop: 8,
                  padding: "8px 10px",
                  borderRadius: 6,
                  background: "#fef3c7",
                  color: "#92400e",
                  fontSize: 12,
                }}
              >
                Label printed: Wilaya, Commune, and Shipping method are locked
                by the carrier. You can still edit Name, Phone, Address, Amount,
                Product, and Note.
              </div>
            )}
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: 8,
                marginTop: 10,
              }}
            >
              <input
                style={controlStyle}
                placeholder="Customer name"
                value={edit.customerName}
                onChange={(e) =>
                  setEdit({ ...edit, customerName: e.target.value })
                }
              />
              <input
                style={controlStyle}
                placeholder="Phone"
                value={edit.phone}
                onChange={(e) => setEdit({ ...edit, phone: e.target.value })}
              />
              <select
                aria-label="Wilaya"
                style={controlStyle}
                disabled={order.labelPrinted}
                value={edit.wilayaCode}
                onChange={(e) => {
                  const nextCode = e.target.value;
                  const nextW = wilayas.find(
                    (w) => String(w.code) === String(nextCode),
                  );
                  const nextList =
                    edit.deliveryType === "desk" && nextW?.desk?.length
                      ? nextW.desk
                      : nextW?.communes || [];
                  setEdit({
                    ...edit,
                    wilayaCode: nextCode,
                    commune: nextList[0] || "",
                  });
                }}
              >
                {wilayas.map((w) => (
                  <option key={w.code} value={w.code}>
                    {String(w.code).padStart(2, "0")} - {w.name}
                  </option>
                ))}
              </select>
              <select
                aria-label="Commune"
                style={controlStyle}
                disabled={order.labelPrinted}
                value={edit.commune}
                onChange={(e) => setEdit({ ...edit, commune: e.target.value })}
              >
                {edit.commune && !communeOptions.includes(edit.commune) && (
                  <option value={edit.commune}>{edit.commune}</option>
                )}
                {communeOptions.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                style={controlStyle}
                placeholder="Address"
                value={edit.address}
                onChange={(e) => setEdit({ ...edit, address: e.target.value })}
              />
              <input
                style={controlStyle}
                type="number"
                placeholder="Amount"
                value={edit.total}
                onChange={(e) => setEdit({ ...edit, total: e.target.value })}
              />
              <input
                style={controlStyle}
                placeholder="Product"
                value={edit.productTitle}
                onChange={(e) =>
                  setEdit({ ...edit, productTitle: e.target.value })
                }
              />
              <select
                aria-label="Shipping method"
                style={controlStyle}
                disabled={order.labelPrinted}
                value={edit.deliveryType}
                onChange={(e) => {
                  const nextType = e.target.value;
                  const nextList =
                    nextType === "desk" && selectedWilaya?.desk?.length
                      ? selectedWilaya.desk
                      : selectedWilaya?.communes || [];
                  const keepCommune = nextList.includes(edit.commune)
                    ? edit.commune
                    : nextList[0] || "";
                  setEdit({
                    ...edit,
                    deliveryType: nextType,
                    commune: keepCommune,
                  });
                }}
              >
                <option value="home">Home delivery</option>
                <option value="desk">Stop desk</option>
              </select>
              <input
                style={{ ...controlStyle, gridColumn: "1 / -1" }}
                placeholder="Remark / note"
                value={edit.note}
                onChange={(e) => setEdit({ ...edit, note: e.target.value })}
              />
              <div>
                <button
                  type="button"
                  disabled={busy}
                  style={{
                    ...controlStyle,
                    background: "#111",
                    color: "#fff",
                    borderColor: "#111",
                  }}
                  onClick={() => {
                    const wilayaObj = wilayas.find(
                      (w) => String(w.code) === String(edit.wilayaCode),
                    );
                    opFetcher.submit(
                      {
                        intent: "update_carrier",
                        id: order.id,
                        ...edit,
                        wilayaName: wilayaObj?.name || "",
                      },
                      { method: "POST" },
                    );
                  }}
                >
                  Save changes to carrier
                </button>
              </div>
            </div>
          </details>
        )}

        {/* Add MAJ / Tracking update (available once shipped) */}
        {isShipped && (
          <div style={{ marginBottom: 16 }}>
            <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>
              Add tracking update (MAJ)
            </div>
            <div style={{ display: "flex", gap: 8 }}>
              <input
                style={{ ...controlStyle, flex: 1 }}
                placeholder="e.g. Call customer before 17:00"
                maxLength={255}
                value={majText}
                onChange={(e) => setMajText(e.target.value)}
              />
              <button
                type="button"
                style={controlStyle}
                disabled={busy || !majText.trim()}
                onClick={() =>
                  opFetcher.submit(
                    { intent: "add_maj", id: order.id, content: majText },
                    { method: "POST" },
                  )
                }
              >
                Send MAJ
              </button>
            </div>
          </div>
        )}

        {/* Tracking History & MAJ List */}
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <div>
            <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>
              Tracking history
            </div>
            {detailsFetcher.state !== "idle" && !details ? (
              <div style={{ fontSize: 12, color: "#616161" }}>Loading...</div>
            ) : activity.length === 0 ? (
              <div style={{ fontSize: 12, color: "#616161" }}>
                {details?.infoError || "No tracking events yet."}
              </div>
            ) : (
              <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12 }}>
                {activity.map((ev, i) => (
                  <li key={i} style={{ marginBottom: 4 }}>
                    <strong>{formatTrackingEvent(ev.status)}</strong> —{" "}
                    {ev.date} {ev.time}
                    {ev.scanLocation ? ` (${ev.scanLocation})` : ""}
                  </li>
                ))}
              </ul>
            )}
          </div>
          <div>
            <div style={{ fontWeight: 600, fontSize: 13, marginBottom: 6 }}>
              Carrier notes / MAJ
            </div>
            {majItems.length === 0 ? (
              <div style={{ fontSize: 12, color: "#616161" }}>No updates.</div>
            ) : (
              <ul style={{ margin: 0, paddingLeft: 16, fontSize: 12 }}>
                {majItems.map((m, i) => (
                  <li key={i} style={{ marginBottom: 4 }}>
                    {m.remarque} —{" "}
                    <span style={{ color: "#616161" }}>{m.created_at}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function EditOrderModal({ order, wilayas, onClose }) {
  const fetcher = useFetcher();
  const optionsFetcher = useFetcher();
  const shopify = useAppBridge();
  const [form, setForm] = useState({
    customerName: order.customerName,
    phone: order.phone,
    wilayaCode: String(order.wilayaCode),
    commune: order.commune,
    address: order.address || order.commune,
    deliveryType: order.deliveryType,
    note: order.note,
    variantId: "",
    variantTitle: order.variantTitle,
    quantity: String(order.quantity || 1),
  });

  useEffect(() => {
    optionsFetcher.submit(
      { intent: "order_edit_options", id: order.id },
      { method: "POST" },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.id]);

  useEffect(() => {
    const opts = optionsFetcher.data?.options;
    if (opts?.ok) {
      setForm((f) => ({
        ...f,
        variantId: opts.currentVariantId || "",
        quantity: String(opts.currentQuantity || f.quantity || 1),
      }));
    }
  }, [optionsFetcher.data]);

  useEffect(() => {
    const data = fetcher.data;
    if (!data) return;
    if (data.ok) {
      shopify.toast.show(data.message || "Updated in Shopify");
      if (data.closed) onClose();
    } else if (data.ok === false) {
      shopify.toast.show(data.error || "Could not update order", {
        isError: true,
      });
    }
  }, [fetcher.data, shopify, onClose]);

  const selectedWilaya = wilayas.find(
    (w) => String(w.code) === String(form.wilayaCode),
  );
  const communeOptions =
    form.deliveryType === "desk" && selectedWilaya?.desk?.length
      ? selectedWilaya.desk
      : selectedWilaya?.communes || [];
  const variants = optionsFetcher.data?.options?.variants || [];
  const loadingVariants = optionsFetcher.state !== "idle" && !variants.length;
  const busy = fetcher.state !== "idle";

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        background: "rgba(0,0,0,0.45)",
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        padding: 20,
        overflowY: "auto",
      }}
    >
      <div
        style={{
          background: "#fff",
          borderRadius: 10,
          maxWidth: 600,
          width: "100%",
          padding: 20,
          boxShadow: "0 12px 32px rgba(0,0,0,0.2)",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            borderBottom: "1px solid #e1e3e5",
            paddingBottom: 12,
            marginBottom: 16,
          }}
        >
          <strong style={{ fontSize: 16 }}>
            Edit {order.orderName} in Shopify
          </strong>
          <button type="button" style={controlStyle} onClick={onClose}>
            Close
          </button>
        </div>

        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: 10,
            marginBottom: 16,
          }}
        >
          <label style={{ fontSize: 12 }}>
            <div style={{ marginBottom: 4 }}>Full name</div>
            <input
              style={{ ...controlStyle, width: "100%" }}
              value={form.customerName}
              onChange={(e) =>
                setForm({ ...form, customerName: e.target.value })
              }
            />
          </label>
          <label style={{ fontSize: 12 }}>
            <div style={{ marginBottom: 4 }}>Phone</div>
            <input
              style={{ ...controlStyle, width: "100%" }}
              value={form.phone}
              onChange={(e) => setForm({ ...form, phone: e.target.value })}
            />
          </label>
          <label style={{ fontSize: 12 }}>
            <div style={{ marginBottom: 4 }}>Wilaya</div>
            <select
              style={{ ...controlStyle, width: "100%" }}
              value={form.wilayaCode}
              onChange={(e) => {
                const nextCode = e.target.value;
                const nextW = wilayas.find(
                  (w) => String(w.code) === String(nextCode),
                );
                const nextList =
                  form.deliveryType === "desk" && nextW?.desk?.length
                    ? nextW.desk
                    : nextW?.communes || [];
                setForm({
                  ...form,
                  wilayaCode: nextCode,
                  commune: nextList[0] || "",
                });
              }}
            >
              {wilayas.map((w) => (
                <option key={w.code} value={w.code}>
                  {String(w.code).padStart(2, "0")} - {w.name}
                </option>
              ))}
            </select>
          </label>
          <label style={{ fontSize: 12 }}>
            <div style={{ marginBottom: 4 }}>Commune</div>
            <select
              style={{ ...controlStyle, width: "100%" }}
              value={form.commune}
              onChange={(e) => setForm({ ...form, commune: e.target.value })}
            >
              {form.commune && !communeOptions.includes(form.commune) && (
                <option value={form.commune}>{form.commune}</option>
              )}
              {communeOptions.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label style={{ fontSize: 12 }}>
            <div style={{ marginBottom: 4 }}>Address</div>
            <input
              style={{ ...controlStyle, width: "100%" }}
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
            />
          </label>
          <label style={{ fontSize: 12 }}>
            <div style={{ marginBottom: 4 }}>Shipping method</div>
            <select
              style={{ ...controlStyle, width: "100%" }}
              value={form.deliveryType}
              onChange={(e) => {
                const nextType = e.target.value;
                const nextList =
                  nextType === "desk" && selectedWilaya?.desk?.length
                    ? selectedWilaya.desk
                    : selectedWilaya?.communes || [];
                const keepCommune = nextList.includes(form.commune)
                  ? form.commune
                  : nextList[0] || "";
                setForm({
                  ...form,
                  deliveryType: nextType,
                  commune: keepCommune,
                });
              }}
            >
              <option value="home">Home delivery</option>
              <option value="desk">Stop desk</option>
            </select>
          </label>
          <label style={{ fontSize: 12 }}>
            <div style={{ marginBottom: 4 }}>
              Variant {order.productTitle ? `(${order.productTitle})` : ""}
            </div>
            <select
              style={{ ...controlStyle, width: "100%" }}
              disabled={loadingVariants || variants.length === 0}
              value={form.variantId}
              onChange={(e) => {
                const picked = variants.find((v) => v.id === e.target.value);
                setForm({
                  ...form,
                  variantId: e.target.value,
                  variantTitle: picked?.title || "",
                });
              }}
            >
              {loadingVariants ? (
                <option value="">Loading variants...</option>
              ) : variants.length === 0 ? (
                <option value="">
                  {order.variantTitle || "Default variant"}
                </option>
              ) : (
                variants.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.title} ({v.price})
                    {!v.available ? " - Out of stock" : ""}
                  </option>
                ))
              )}
            </select>
          </label>
          <label style={{ fontSize: 12 }}>
            <div style={{ marginBottom: 4 }}>Quantity</div>
            <input
              type="number"
              min="1"
              max="99"
              style={{ ...controlStyle, width: "100%" }}
              value={form.quantity}
              onChange={(e) => setForm({ ...form, quantity: e.target.value })}
            />
          </label>
          <label style={{ fontSize: 12, gridColumn: "1 / -1" }}>
            <div style={{ marginBottom: 4 }}>Note</div>
            <input
              style={{ ...controlStyle, width: "100%" }}
              value={form.note}
              onChange={(e) => setForm({ ...form, note: e.target.value })}
            />
          </label>
        </div>

        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <button type="button" style={controlStyle} onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            disabled={busy}
            style={{
              ...controlStyle,
              background: "#111",
              color: "#fff",
              borderColor: "#111",
            }}
            onClick={() =>
              fetcher.submit(
                {
                  intent: "edit_order",
                  id: order.id,
                  ...form,
                  originalVariantId:
                    optionsFetcher.data?.options?.currentVariantId || "",
                  originalQuantity: String(
                    optionsFetcher.data?.options?.currentQuantity ||
                      order.quantity ||
                      1,
                  ),
                  wilayaName: selectedWilaya?.name || "",
                },
                { method: "POST" },
              )
            }
          >
            {busy ? "Saving..." : "Save to Shopify"}
          </button>
        </div>
      </div>
    </div>
  );
}

function OrderRow({ order, currencyCode, carrierConnected, onManage, onEdit }) {
  const fetcher = useFetcher();
  const shopify = useAppBridge();
  const busy = fetcher.state !== "idle";
  const pendingStatus =
    fetcher.formData?.get("intent") === "status"
      ? fetcher.formData.get("status")
      : null;
  const currentStatus = String(pendingStatus || order.status);
  const statusInfo = ORDER_STATUS_MAP[currentStatus] || {
    label: currentStatus,
    tone: "neutral",
  };
  const carrierBadge = formatCarrierStatus(order.carrierStatus);

  useEffect(() => {
    if (fetcher.data?.ok) {
      shopify.toast.show(fetcher.data.message || "Updated");
    } else if (fetcher.data?.ok === false) {
      shopify.toast.show(fetcher.data.error || "Action failed", {
        isError: true,
      });
    }
  }, [fetcher.data, shopify]);

  const wilayaLabel = order.wilayaName
    ? `${String(order.wilayaCode).padStart(2, "0")} - ${order.wilayaName}`
    : String(order.wilayaCode).padStart(2, "0");
  const waHref = whatsappUrl(order.phone);

  return (
    <tr>
      <td style={{ ...tdStyle, whiteSpace: "nowrap", fontWeight: 600 }}>
        {order.shopifyOrderNumericId ? (
          <s-link href={`shopify://admin/orders/${order.shopifyOrderNumericId}`}>
            {order.orderName}
          </s-link>
        ) : (
          order.orderName
        )}
      </td>
      <td style={{ ...tdStyle, whiteSpace: "nowrap", color: "#616161" }}>
        {order.createdAt}
      </td>
      <td style={tdStyle}>{order.customerName}</td>
      <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>
        <div>
          <a
            href={`tel:${order.phone}`}
            style={{ color: "inherit", textDecoration: "none" }}
          >
            {order.phone}
          </a>
        </div>
        {waHref && (
          <a
            href={waHref}
            target="_blank"
            rel="noreferrer"
            style={{ fontSize: 11, color: "#15803d" }}
          >
            WhatsApp
          </a>
        )}
      </td>
      <td style={tdStyle}>
        <div>{wilayaLabel}</div>
        <div style={{ color: "#616161", fontSize: 12 }}>{order.commune}</div>
      </td>
      <td style={tdStyle}>
        <div>{order.productTitle || "—"}</div>
        {order.variantTitle && (
          <div style={{ color: "#616161", fontSize: 12 }}>
            {order.variantTitle}
          </div>
        )}
        {order.note && (
          <div style={{ color: "#616161", fontSize: 11, marginTop: 2 }}>
            {renderOrderNote(order.note)}
          </div>
        )}
      </td>
      <td style={{ ...tdStyle, whiteSpace: "nowrap", textAlign: "center" }}>
        {order.quantity}
      </td>
      <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>
        <div>{DELIVERY_TYPE_LABELS[order.deliveryType] || order.deliveryType}</div>
        <div style={{ color: "#616161", fontSize: 12 }}>
          {order.shipping > 0
            ? `${order.shipping.toLocaleString("en-US")} ${currencyCode}`
            : "Free"}
        </div>
      </td>
      <td style={{ ...tdStyle, whiteSpace: "nowrap", fontWeight: 600 }}>
        {order.total.toLocaleString("en-US")} {currencyCode}
      </td>
      <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <s-badge tone={statusInfo.tone}>{statusInfo.label}</s-badge>
          <select
            aria-label={`Status for ${order.orderName}`}
            value={currentStatus}
            disabled={busy || Boolean(order.trackingNumber)}
            onChange={(e) => {
              fetcher.submit(
                {
                  intent: "status",
                  id: order.id,
                  status: e.target.value,
                },
                { method: "POST" },
              );
            }}
            style={{ ...controlStyle, padding: "4px 6px", fontSize: 12 }}
          >
            {ORDER_STATUSES.filter(
              (s) =>
                s.value !== "upload_to_delivery" ||
                currentStatus === "confirmed" ||
                currentStatus === "upload_to_delivery",
            ).map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
          </select>
        </div>
      </td>
      <td style={{ ...tdStyle, whiteSpace: "nowrap" }}>
        {order.trackingNumber ? (
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <code style={{ fontSize: 12 }}>{order.trackingNumber}</code>
              {carrierBadge && (
                <s-badge tone={carrierBadge.tone}>{carrierBadge.label}</s-badge>
              )}
            </div>
            <div style={{ display: "flex", gap: 4, marginTop: 6 }}>
              <button
                type="button"
                style={miniBtnStyle}
                onClick={() =>
                  openLabelPdf(order.id, order.trackingNumber, shopify)
                }
              >
                Label
              </button>
              <button
                type="button"
                style={miniBtnStyle}
                disabled={busy}
                onClick={() =>
                  fetcher.submit(
                    { intent: "sync_carrier", id: order.id },
                    { method: "POST" },
                  )
                }
              >
                Sync
              </button>
              <button
                type="button"
                style={miniBtnStyle}
                onClick={() => onManage(order)}
              >
                Manage
              </button>
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
            {!carrierConnected && (
              <s-link href="/app/shipping">Connect carrier</s-link>
            )}
            <button
              type="button"
              style={miniBtnStyle}
              disabled={busy}
              onClick={() => onEdit(order)}
            >
              Edit
            </button>
            <button
              type="button"
              style={{ ...miniBtnStyle, color: "#b91c1c" }}
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    `Delete ${order.orderName} from Shopify and the app?`,
                  )
                ) {
                  fetcher.submit(
                    { intent: "delete_order", id: order.id },
                    { method: "POST" },
                  );
                }
              }}
            >
              Delete
            </button>
          </div>
        )}
      </td>
    </tr>
  );
}

export default function Orders() {
  const {
    orders,
    totalCount,
    statusCounts,
    page,
    pageSize,
    wilayas,
    currencyCode,
    carrierName,
    carrierConnected,
    filters,
  } = useLoaderData();
  const [, setSearchParams] = useSearchParams();
  const bulkFetcher = useFetcher();
  const shopify = useAppBridge();
  const [searchInput, setSearchInput] = useState(filters.q);
  const [managedId, setManagedId] = useState(null);
  const [editingId, setEditingId] = useState(null);
  const managedOrder = orders.find((o) => o.id === managedId) || null;
  const editingOrder = orders.find((o) => o.id === editingId) || null;

  useEffect(() => {
    setSearchInput(filters.q);
  }, [filters.q]);

  useEffect(() => {
    if (bulkFetcher.data?.ok) {
      shopify.toast.show(bulkFetcher.data.message || "Done");
    } else if (bulkFetcher.data?.ok === false) {
      shopify.toast.show(bulkFetcher.data.error || "Action failed", {
        isError: true,
      });
    }
  }, [bulkFetcher.data, shopify]);

  const updateParams = (patch) => {
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev);
      for (const [key, value] of Object.entries(patch)) {
        if (value === "" || value === 0 || value === null || value === undefined) {
          next.delete(key);
        } else {
          next.set(key, String(value));
        }
      }
      if (!("page" in patch)) {
        next.delete("page");
      }
      return next;
    });
  };

  const clearFilters = () => {
    setSearchInput("");
    setSearchParams({});
  };

  const hasFilters = Boolean(
    filters.q || filters.status || filters.wilaya || filters.delivery,
  );
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const startItem = totalCount === 0 ? 0 : (page - 1) * pageSize + 1;
  const endItem = Math.min(totalCount, page * pageSize);
  const bulkBusy = bulkFetcher.state !== "idle";

  return (
    <s-page heading="Orders" inlineSize="large">
      {carrierConnected && (
        <>
          <s-button
            slot="primary-action"
            variant="primary"
            disabled={bulkBusy}
            onClick={() =>
              bulkFetcher.submit(
                { intent: "upload_confirmed" },
                { method: "POST" },
              )
            }
          >
            Upload confirmed to {carrierName || "delivery"}
          </s-button>
          <s-button
            slot="secondary-actions"
            disabled={bulkBusy}
            onClick={() =>
              bulkFetcher.submit(
                { intent: "sync_carrier" },
                { method: "POST" },
              )
            }
          >
            Sync delivery statuses
          </s-button>
        </>
      )}

      {!carrierConnected && (
        <s-section>
          <s-banner tone="info">
            Connect your delivery company in{" "}
            <s-link href="/app/shipping">Shipping &amp; delivery</s-link> to
            upload orders, print labels, and sync delivery statuses.
          </s-banner>
        </s-section>
      )}

      <s-section>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 8,
            marginBottom: 12,
          }}
        >
          <s-button
            variant={!filters.status ? "primary" : "secondary"}
            onClick={() => updateParams({ status: "" })}
          >
            All ({statusCounts.all ?? 0})
          </s-button>
          {ORDER_STATUSES.map((s) => (
            <s-button
              key={s.value}
              variant={filters.status === s.value ? "primary" : "secondary"}
              onClick={() => updateParams({ status: s.value })}
            >
              {s.label} ({statusCounts[s.value] ?? 0})
            </s-button>
          ))}
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            updateParams({ q: searchInput.trim() });
          }}
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 8,
            alignItems: "center",
            marginBottom: 16,
          }}
        >
          <input
            type="search"
            placeholder="Search order #, name, phone, wilaya, commune, product..."
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            style={{ ...controlStyle, minWidth: 260, flex: "1 1 260px" }}
          />
          <select
            aria-label="Filter by wilaya"
            value={filters.wilaya || ""}
            onChange={(e) => updateParams({ wilaya: e.target.value })}
            style={controlStyle}
          >
            <option value="">All wilayas</option>
            {wilayas.map((w) => (
              <option key={w.code} value={w.code}>
                {String(w.code).padStart(2, "0")} - {w.name}
              </option>
            ))}
          </select>
          <select
            aria-label="Filter by shipping method"
            value={filters.delivery || ""}
            onChange={(e) => updateParams({ delivery: e.target.value })}
            style={controlStyle}
          >
            <option value="">All shipping methods</option>
            <option value="home">Home delivery</option>
            <option value="desk">Stop desk</option>
          </select>
          <button type="submit" style={{ ...controlStyle, cursor: "pointer" }}>
            Search
          </button>
          {hasFilters && (
            <s-button variant="tertiary" onClick={clearFilters}>
              Clear
            </s-button>
          )}
        </form>

        {orders.length === 0 ? (
          <s-banner tone="info">
            {hasFilters
              ? "No COD orders match your current filters."
              : "No COD orders yet. Orders placed through your COD form will appear here."}
          </s-banner>
        ) : (
          <>
            <div style={{ overflowX: "auto" }}>
              <table
                style={{
                  width: "100%",
                  borderCollapse: "collapse",
                  textAlign: "left",
                }}
              >
                <thead>
                  <tr>
                    <th style={thStyle}>Order</th>
                    <th style={thStyle}>Date &amp; time</th>
                    <th style={thStyle}>Full name</th>
                    <th style={thStyle}>Phone</th>
                    <th style={thStyle}>Wilaya / Commune</th>
                    <th style={thStyle}>Product</th>
                    <th style={{ ...thStyle, textAlign: "center" }}>Qty</th>
                    <th style={thStyle}>Shipping</th>
                    <th style={thStyle}>Total</th>
                    <th style={thStyle}>Status</th>
                    <th style={thStyle}>Delivery / Tracking</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.map((order) => (
                    <OrderRow
                      key={order.id}
                      order={order}
                      currencyCode={currencyCode}
                      carrierConnected={carrierConnected}
                      onManage={(o) => setManagedId(o.id)}
                      onEdit={(o) => setEditingId(o.id)}
                    />
                  ))}
                </tbody>
              </table>
            </div>

            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginTop: 14,
                fontSize: 13,
                color: "#616161",
              }}
            >
              <span>
                Showing {startItem}–{endItem} of {totalCount} orders
              </span>
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <s-button
                  disabled={page <= 1}
                  onClick={() => updateParams({ page: page - 1 })}
                >
                  Previous
                </s-button>
                <span>
                  Page {page} of {totalPages}
                </span>
                <s-button
                  disabled={page >= totalPages}
                  onClick={() => updateParams({ page: page + 1 })}
                >
                  Next
                </s-button>
              </div>
            </div>
          </>
        )}
      </s-section>

      {managedOrder && (
        <CarrierModal
          order={managedOrder}
          wilayas={wilayas}
          onClose={() => setManagedId(null)}
        />
      )}

      {editingOrder && (
        <EditOrderModal
          order={editingOrder}
          wilayas={wilayas}
          onClose={() => setEditingId(null)}
        />
      )}
    </s-page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};

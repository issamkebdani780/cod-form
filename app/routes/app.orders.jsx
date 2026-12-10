/* eslint-disable react/prop-types */
import { useEffect, useMemo, useState } from "react";
import {
  useFetcher,
  useLoaderData,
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
import { BlockedError, addBlocked } from "../models/blocked.server";
import { getCarrierSummary } from "../models/carrier.server";
import { loadShippingContext } from "../models/shipping.server";
import {
  addCarrierMaj,
  askCarrierReturn,
  deleteCarrierOrder,
  getCarrierOrderDetails,
  syncCarrierOrderStatuses,
  syncCarrierStatusesIfStale,
  updateCarrierOrder,
  uploadConfirmedOrdersBulk,
  uploadOrderToCarrier,
  validCarrierOrder,
  validCarrierReturn,
} from "../models/carrierOrders.server";
import {
  DELIVERY_TYPE_LABELS,
  MANUAL_ORDER_STATUSES,
  ORDER_STATUSES,
  ORDER_STATUS_MAP,
  formatCarrierStatus,
} from "../lib/orders";
import { CarrierDetailsModal } from "../components/orders/CarrierDetailsModal";
import { EditOrderModal } from "../components/orders/EditOrderModal";
import { ConfirmModal } from "../components/ConfirmModal";
import { PSearchField, PSelect } from "../components/PolarisControls";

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

function formatMoney(amount, currency) {
  try {
    return new Intl.NumberFormat("fr-DZ", {
      style: "currency",
      currency: currency || "DZD",
      maximumFractionDigits: 0,
    }).format(Number(amount || 0));
  } catch {
    return `${Number(amount || 0).toLocaleString()} ${currency || "DZD"}`;
  }
}

function whatsappConfirmUrl(order, currencyCode) {
  const digits = String(order.phone || "").replace(/\D/g, "");
  if (!digits) return "";
  const intl = digits.startsWith("0") ? `213${digits.slice(1)}` : digits;
  const msg = `مرحباً ${order.customerName}، نؤكد طلبك رقم ${order.orderName} (${order.productTitle} ×${order.quantity}) إلى ${order.wilayaName} (${order.commune}) بمبلغ ${order.total} ${currencyCode}. هل نرسل الطلب؟`;
  return `https://wa.me/${intl}?text=${encodeURIComponent(msg)}`;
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

  // Best-effort throttled auto-sync (at most once every 15 min) so active
  // shipments stay fresh without exceeding Ecotrack rate limits.
  await syncCarrierStatusesIfStale({ admin, shop: session.shop }).catch(
    () => { },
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
      discount: o.discount || 0,
      upsellTitle: o.upsellTitle || "",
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
    const idsRaw = String(form.get("ids") || "");
    const orderIds = idsRaw
      ? idsRaw
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean)
      : null;
    const res = await uploadConfirmedOrdersBulk({
      shop: session.shop,
      orderIds,
    });
    if (!res.ok) return { ok: false, error: res.error };
    const message =
      res.failed > 0
        ? `Uploaded ${res.sent} order(s) (${res.failed} failed)`
        : `Uploaded ${res.sent} order(s) to delivery`;
    return { ok: true, message };
  }

  if (intent === "block_phone") {
    try {
      const entry = await addBlocked({
        shop: session.shop,
        type: "phone",
        value: String(form.get("phone") || ""),
        reason: String(form.get("reason") || "Blocked from Orders page"),
      });
      return { ok: true, message: `Blocked phone ${entry.value}` };
    } catch (error) {
      if (error instanceof BlockedError) {
        return { ok: false, error: error.message };
      }
      throw error;
    }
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

export default function OrdersPage() {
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

  const [searchParams, setSearchParams] = useSearchParams();
  const bulkFetcher = useFetcher();
  const rowFetcher = useFetcher();
  const shopify = useAppBridge();

  const [searchInput, setSearchInput] = useState(filters.q);
  const [selectedIds, setSelectedIds] = useState([]);
  const [carrierModalId, setCarrierModalId] = useState(null);
  const [editModalId, setEditModalId] = useState(null);
  const [confirmState, setConfirmState] = useState(null);

  useEffect(() => {
    setSearchInput(filters.q);
  }, [filters.q]);

  useEffect(() => {
    // Keep only selected IDs that are still visible on this page
    const visible = new Set(orders.map((o) => o.id));
    setSelectedIds((prev) => prev.filter((id) => visible.has(id)));
  }, [orders]);

  useEffect(() => {
    for (const data of [bulkFetcher.data, rowFetcher.data]) {
      if (!data) continue;
      if (data.ok && data.message) shopify.toast.show(data.message);
      else if (data.ok === false && data.error) {
        shopify.toast.show(data.error, { isError: true });
      }
    }
  }, [bulkFetcher.data, rowFetcher.data, shopify]);

  const setFilter = (patch) => {
    const next = new URLSearchParams(searchParams);
    Object.entries(patch).forEach(([k, v]) => {
      if (v) next.set(k, String(v));
      else next.delete(k);
    });
    if (!("page" in patch)) next.delete("page");
    setSearchParams(next);
  };

  const selectedOrders = useMemo(
    () => orders.filter((o) => selectedIds.includes(o.id)),
    [orders, selectedIds],
  );
  const selectedConfirmedIds = selectedOrders
    .filter((o) => o.status === "confirmed" && !o.trackingNumber)
    .map((o) => o.id);
  const selectedLabelIds = selectedOrders
    .filter((o) => Boolean(o.trackingNumber))
    .map((o) => o.id);

  const allSelected =
    orders.length > 0 && selectedIds.length === orders.length;
  const totalPages = Math.max(1, Math.ceil(totalCount / pageSize));
  const bulkBusy = bulkFetcher.state !== "idle";

  const toggleAll = (checked) => {
    setSelectedIds(checked ? orders.map((o) => o.id) : []);
  };
  const toggleOne = (id, checked) => {
    setSelectedIds((prev) =>
      checked ? [...new Set([...prev, id])] : prev.filter((v) => v !== id),
    );
  };

  const carrierModalOrder =
    orders.find((o) => o.id === carrierModalId) || null;
  const editModalOrder = orders.find((o) => o.id === editModalId) || null;
  const allCount = Number(statusCounts.all || 0);

  return (
    <s-page heading="COD Orders" inlineSize="large">
      <s-button
        slot="primary-action"
        variant="primary"
        loading={bulkBusy || undefined}
        disabled={
          !carrierConnected ||
          bulkBusy ||
          (statusCounts.confirmed || 0) === 0 ||
          undefined
        }
        onClick={() =>
          bulkFetcher.submit({ intent: "upload_confirmed" }, { method: "POST" })
        }
      >
        Upload confirmed ({statusCounts.confirmed || 0})
      </s-button>
      <s-button
        slot="secondary-actions"
        disabled={!carrierConnected || bulkBusy || undefined}
        onClick={() =>
          bulkFetcher.submit({ intent: "sync_carrier" }, { method: "POST" })
        }
      >
        Sync carrier statuses
      </s-button>

      {!carrierConnected && (
        <s-section>
          <s-banner tone="warning" heading="No delivery company connected">
            Connect your Ecotrack carrier in Shipping &amp; delivery to upload
            orders, print PDF labels, and auto-sync parcel tracking to Shopify.
            <s-button slot="secondary-action" href="/app/shipping">
              Connect carrier
            </s-button>
          </s-banner>
        </s-section>
      )}

      <s-section>
        {/* Status tabs */}
        <s-stack
          direction="inline"
          gap="small-200"
          alignItems="center"
          paddingBlockEnd="base"
        >
          <s-button
            variant={!filters.status ? "primary" : "secondary"}
            onClick={() => setFilter({ status: "" })}
          >
            All ({allCount})
          </s-button>
          {ORDER_STATUSES.map((s) => (
            <s-button
              key={s.value}
              variant={filters.status === s.value ? "primary" : "secondary"}
              onClick={() => setFilter({ status: s.value })}
            >
              {s.label} ({statusCounts[s.value] || 0})
            </s-button>
          ))}
        </s-stack>

        {/* Search & filters */}
        <s-grid
          gridTemplateColumns="minmax(220px, 2fr) minmax(160px, 1fr) minmax(150px, 1fr) auto"
          gap="small"
          alignItems="end"
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setFilter({ q: searchInput.trim() });
            }}
          >
            <PSearchField
              label="Search orders"
              labelAccessibilityVisibility="exclusive"
              placeholder="Search order #, customer, phone, tracking..."
              value={searchInput}
              onChange={(val) => setSearchInput(val)}
            />
          </form>

          <PSelect
            label="Wilaya"
            labelAccessibilityVisibility="exclusive"
            value={filters.wilaya ? String(filters.wilaya) : ""}
            onChange={(val) => setFilter({ wilaya: val })}
          >
            <s-option value="">All wilayas</s-option>
            {wilayas.map((w) => (
              <s-option key={w.code} value={String(w.code)}>
                {String(w.code).padStart(2, "0")} - {w.name}
              </s-option>
            ))}
          </PSelect>

          <PSelect
            label="Delivery type"
            labelAccessibilityVisibility="exclusive"
            value={filters.delivery}
            onChange={(val) => setFilter({ delivery: val })}
          >
            <s-option value="">All delivery types</s-option>
            <s-option value="home">Home delivery</s-option>
            <s-option value="desk">Stop desk</s-option>
          </PSelect>

          <s-stack direction="inline" gap="small-200">
            <s-button
              variant="secondary"
              onClick={() => setFilter({ q: searchInput.trim() })}
            >
              Apply
            </s-button>
            {(filters.q || filters.status || filters.wilaya || filters.delivery) && (
              <s-button
                variant="tertiary"
                onClick={() => {
                  setSearchInput("");
                  setSearchParams({});
                }}
              >
                Reset
              </s-button>
            )}
          </s-stack>
        </s-grid>

        {/* Contextual bulk selection bar */}
        {selectedIds.length > 0 && (
          <s-box
            padding="small-100"
            border="base"
            borderRadius="base"
            background="subdued"
            marginBlockStart="base"
          >
            <s-stack
              direction="inline"
              justifyContent="space-between"
              alignItems="center"
              gap="small"
            >
              <s-text fontweight="semibold">
                {selectedIds.length} order(s) selected
              </s-text>
              <s-stack direction="inline" gap="small">
                {selectedConfirmedIds.length > 0 && carrierConnected && (
                  <s-button
                    variant="primary"
                    disabled={bulkBusy || undefined}
                    onClick={() =>
                      bulkFetcher.submit(
                        {
                          intent: "upload_confirmed",
                          ids: selectedConfirmedIds.join(","),
                        },
                        { method: "POST" },
                      )
                    }
                  >
                    Upload selected ({selectedConfirmedIds.length})
                  </s-button>
                )}
                {selectedLabelIds.length > 0 && carrierConnected && (
                  <s-button
                    variant="secondary"
                    href={`/app/orders/labels?ids=${encodeURIComponent(selectedLabelIds.join(","))}`}
                    target="_blank"
                  >
                    Print combined PDF labels ({selectedLabelIds.length})
                  </s-button>
                )}
                <s-button
                  variant="tertiary"
                  onClick={() => setSelectedIds([])}
                >
                  Clear selection
                </s-button>
              </s-stack>
            </s-stack>
          </s-box>
        )}

        {/* Orders index table */}
        <s-box paddingBlockStart="base">
          {orders.length === 0 ? (
            <s-empty-state heading="No matching COD orders">
              <s-paragraph>
                {allCount === 0
                  ? "Orders placed through your storefront COD form will show up here automatically."
                  : "Try clearing or adjusting your search and status filters."}
              </s-paragraph>
            </s-empty-state>
          ) : (
            <s-table
              paginate={totalPages > 1 || undefined}
              hasPreviousPage={page > 1 || undefined}
              hasNextPage={page < totalPages || undefined}
              onPreviousPage={() => setFilter({ page: page - 1 })}
              onNextPage={() => setFilter({ page: page + 1 })}
            >
              <s-table-header-row slot="header">
                <s-table-header>
                  <input
                    type="checkbox"
                    aria-label="Select all orders"
                    checked={allSelected}
                    onChange={(e) => toggleAll(e.target.checked)}
                  />
                </s-table-header>
                <s-table-header>Order</s-table-header>
                <s-table-header>Customer</s-table-header>
                <s-table-header>Location</s-table-header>
                <s-table-header>Product</s-table-header>
                <s-table-header format="numeric">Total</s-table-header>
                <s-table-header>Status</s-table-header>
                <s-table-header>Carrier ({carrierName || "Delivery"})</s-table-header>
                <s-table-header>Actions</s-table-header>
              </s-table-header-row>

              <s-table-body>
                {orders.map((order) => {
                  const statusMeta = ORDER_STATUS_MAP[order.status] || {
                    label: order.status,
                    tone: "neutral",
                  };
                  const carrierMeta = formatCarrierStatus(order.carrierStatus);
                  const isChecked = selectedIds.includes(order.id);
                  const waHref = whatsappConfirmUrl(order, currencyCode);

                  return (
                    <s-table-row key={order.id}>
                      <s-table-cell>
                        <input
                          type="checkbox"
                          aria-label={`Select ${order.orderName}`}
                          checked={isChecked}
                          onChange={(e) =>
                            toggleOne(order.id, e.target.checked)
                          }
                        />
                      </s-table-cell>

                      <s-table-cell>
                        <s-stack direction="block" gap="none">
                          <s-text fontweight="semibold">
                            {order.orderName}
                          </s-text>
                          <s-text tone="subdued" fontSize="small">
                            {order.createdAt}
                          </s-text>
                        </s-stack>
                      </s-table-cell>

                      <s-table-cell>
                        <s-stack direction="block" gap="none">
                          <s-text fontweight="semibold">
                            {order.customerName}
                          </s-text>
                          <s-stack direction="inline" gap="small-200">
                            <s-text tone="subdued" fontSize="small">
                              {order.phone}
                            </s-text>
                            {waHref && (
                              <a
                                href={waHref}
                                target="_blank"
                                rel="noreferrer"
                                style={{
                                  fontSize: 11,
                                  color: "#059669",
                                  fontWeight: 600,
                                  textDecoration: "none",
                                }}
                              >
                                WhatsApp
                              </a>
                            )}
                          </s-stack>
                        </s-stack>
                      </s-table-cell>

                      <s-table-cell>
                        <s-stack direction="block" gap="none">
                          <s-text>
                            {String(order.wilayaCode).padStart(2, "0")}{" "}
                            {order.wilayaName}
                          </s-text>
                          <s-text tone="subdued" fontSize="small">
                            {order.commune} ·{" "}
                            {DELIVERY_TYPE_LABELS[order.deliveryType] ||
                              order.deliveryType}
                          </s-text>
                        </s-stack>
                      </s-table-cell>

                      <s-table-cell>
                        <s-stack direction="block" gap="none">
                          <s-text>
                            {order.productTitle} ×{order.quantity}
                          </s-text>
                          {order.variantTitle && (
                            <s-text tone="subdued" fontSize="small">
                              {order.variantTitle}
                            </s-text>
                          )}
                          {order.upsellTitle && (
                            <s-badge tone="success">
                              + {order.upsellTitle}
                            </s-badge>
                          )}
                          {order.note && (
                            <s-text tone="subdued" fontSize="small">
                              Note: {order.note.slice(0, 48)}
                            </s-text>
                          )}
                        </s-stack>
                      </s-table-cell>

                      <s-table-cell>
                        <s-stack direction="block" gap="none">
                          <s-text fontweight="semibold">
                            {formatMoney(order.total, currencyCode)}
                          </s-text>
                          <s-text tone="subdued" fontSize="small">
                            Ship: {order.shipping} {currencyCode}
                            {order.discount > 0 ? ` · -${order.discount}` : ""}
                          </s-text>
                        </s-stack>
                      </s-table-cell>

                      <s-table-cell>
                        {order.trackingNumber ? (
                          <s-badge tone={statusMeta.tone}>
                            {statusMeta.label}
                          </s-badge>
                        ) : (
                          <select
                            aria-label={`Status for ${order.orderName}`}
                            value={order.status}
                            style={{
                              padding: "5px 8px",
                              borderRadius: 6,
                              border: "1px solid #c9cccf",
                              fontSize: 12,
                              background: "#fff",
                            }}
                            onChange={(e) =>
                              rowFetcher.submit(
                                {
                                  intent: "status",
                                  id: order.id,
                                  status: e.target.value,
                                },
                                { method: "POST" },
                              )
                            }
                          >
                            {MANUAL_ORDER_STATUSES.map((code) => (
                              <option key={code} value={code}>
                                {ORDER_STATUS_MAP[code]?.label || code}
                              </option>
                            ))}
                          </select>
                        )}
                      </s-table-cell>

                      <s-table-cell>
                        {order.trackingNumber ? (
                          <s-stack direction="block" gap="small-200">
                            <s-text fontweight="semibold" fontSize="small">
                              {order.trackingNumber}
                            </s-text>
                            <s-stack direction="inline" gap="small-200">
                              {carrierMeta && (
                                <s-badge tone={carrierMeta.tone}>
                                  {carrierMeta.label}
                                </s-badge>
                              )}
                              {order.labelPrinted && (
                                <s-badge tone="neutral">Printed</s-badge>
                              )}
                            </s-stack>
                          </s-stack>
                        ) : order.status === "confirmed" && carrierConnected ? (
                          <s-button
                            variant="secondary"
                            onClick={() =>
                              rowFetcher.submit(
                                {
                                  intent: "status",
                                  id: order.id,
                                  status: "upload_to_delivery",
                                },
                                { method: "POST" },
                              )
                            }
                          >
                            Upload
                          </s-button>
                        ) : (
                          <s-text tone="subdued" fontSize="small">
                            —
                          </s-text>
                        )}
                      </s-table-cell>

                      <s-table-cell>
                        <s-stack direction="inline" gap="small-200">
                          {order.trackingNumber ? (
                            <>
                              <s-button
                                variant="secondary"
                                onClick={() => setCarrierModalId(order.id)}
                              >
                                Parcel
                              </s-button>
                              <s-button
                                variant="tertiary"
                                href={`/app/orders/${order.id}/label`}
                                target="_blank"
                              >
                                Label
                              </s-button>
                            </>
                          ) : (
                            <s-button
                              variant="secondary"
                              onClick={() => setEditModalId(order.id)}
                            >
                              Edit
                            </s-button>
                          )}
                          <s-button
                            variant="tertiary"
                            tone="critical"
                            onClick={() =>
                              setConfirmState({
                                type: "block",
                                order,
                              })
                            }
                          >
                            Block
                          </s-button>
                          {!order.trackingNumber && (
                            <s-button
                              variant="tertiary"
                              tone="critical"
                              onClick={() =>
                                setConfirmState({
                                  type: "delete",
                                  order,
                                })
                              }
                            >
                              Delete
                            </s-button>
                          )}
                        </s-stack>
                      </s-table-cell>
                    </s-table-row>
                  );
                })}
              </s-table-body>
            </s-table>
          )}
        </s-box>
      </s-section>

      {carrierModalOrder && (
        <CarrierDetailsModal
          order={carrierModalOrder}
          wilayas={wilayas}
          onClose={() => setCarrierModalId(null)}
        />
      )}

      {editModalOrder && (
        <EditOrderModal
          order={editModalOrder}
          wilayas={wilayas}
          onClose={() => setEditModalId(null)}
        />
      )}

      <ConfirmModal
        open={Boolean(confirmState)}
        title={
          confirmState?.type === "block"
            ? "Block customer phone?"
            : "Delete COD order?"
        }
        message={
          confirmState?.type === "block"
            ? `Block ${confirmState.order.phone} (${confirmState.order.customerName}) from placing future COD orders?`
            : `Delete ${confirmState?.order?.orderName} from the app and remove it in Shopify? This action cannot be undone.`
        }
        confirmLabel={
          confirmState?.type === "block" ? "Block phone" : "Delete order"
        }
        destructive
        onCancel={() => setConfirmState(null)}
        onConfirm={() => {
          if (confirmState?.type === "block") {
            rowFetcher.submit(
              {
                intent: "block_phone",
                phone: confirmState.order.phone,
                reason: `Blocked from ${confirmState.order.orderName}`,
              },
              { method: "POST" },
            );
          } else if (confirmState?.type === "delete") {
            rowFetcher.submit(
              { intent: "delete_order", id: confirmState.order.id },
              { method: "POST" },
            );
          }
          setConfirmState(null);
        }}
      />
    </s-page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => boundary.headers(headersArgs);

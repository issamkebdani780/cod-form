/* eslint-disable react/prop-types */
import { useEffect, useMemo, useState } from "react";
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
  uploadConfirmedOrdersBulk,
  uploadOrderToCarrier,
  validCarrierOrder,
  validCarrierOrdersBulk,
  validCarrierReturn,
  validCarrierReturnsBulk,
} from "../models/carrierOrders.server";
import {
  CARRIER_STATUS_GROUPS,
  DELIVERY_TYPE_LABELS,
  MANUAL_ORDER_STATUSES,
  ORDER_STATUSES,
  ORDER_STATUS_MAP,
  canConfirmCarrierReturn,
  extractOrderOffers,
  formatCarrierStatus,
} from "../lib/orders";
import { CarrierDetailsModal } from "../components/orders/CarrierDetailsModal";
import { EditOrderModal } from "../components/orders/EditOrderModal";
import { ConfirmModal } from "../components/ConfirmModal";
import { PCheckbox, PSearchField, PSelect } from "../components/PolarisControls";
import { openPdf } from "../lib/openPdf";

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

const STATUS_SELECT_STYLES = {
  new: { background: "#eff6ff", borderColor: "#bfdbfe", color: "#1d4ed8" },
  confirmed: { background: "#ecfdf5", borderColor: "#a7f3d0", color: "#047857" },
  no_answer: { background: "#fffbeb", borderColor: "#fde68a", color: "#b45309" },
  cancelled: { background: "#fef2f2", borderColor: "#fecaca", color: "#b91c1c" },
};

function OfferPill({ children, bg, color, border, title }) {
  return (
    <span
      title={title}
      style={{
        display: "inline-flex",
        alignItems: "center",
        maxWidth: 220,
        padding: "2px 8px",
        borderRadius: 999,
        fontSize: 11,
        fontWeight: 600,
        lineHeight: 1.35,
        background: bg,
        color,
        border: `1px solid ${border}`,
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
      }}
    >
      {children}
    </span>
  );
}

function formatPromoBenefit(offerMeta, currencyCode) {
  if (!offerMeta?.promoCode) return "";
  if (offerMeta.promoFreeShipping || offerMeta.promoType === "free_shipping") {
    return "Free ship";
  }
  if (offerMeta.promoType === "percent" && offerMeta.promoValue > 0) {
    return `-${offerMeta.promoValue}%`;
  }
  if (offerMeta.promoType === "fixed" && offerMeta.promoValue > 0) {
    return `-${formatMoney(offerMeta.promoValue, currencyCode)}`;
  }
  if (offerMeta.promoDiscount > 0) {
    return `-${formatMoney(offerMeta.promoDiscount, currencyCode)}`;
  }
  return "";
}

function telHrefFor(phone) {
  const cleaned = String(phone || "").replace(/[^\d+]/g, "");
  return cleaned ? `tel:${cleaned}` : "";
}

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const url = new URL(request.url);

  const q = url.searchParams.get("q") || "";
  const status = url.searchParams.get("status") || "";
  const wilaya = Number(url.searchParams.get("wilaya")) || 0;
  const delivery = url.searchParams.get("delivery") || "";
  const carrier = url.searchParams.get("carrier") || "";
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
        carrierGroup: carrier,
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
      offerMeta: extractOrderOffers(o.attribution),
      total: o.total,
      note: o.note,
      status: o.status,
      carrier: o.carrier,
      trackingNumber: o.trackingNumber,
      carrierStatus: o.carrierStatus,
      carrierValidated: o.carrierValidated,
      labelPrinted: o.labelPrinted,
      phone2: o.phone2,
      carrierPaid: o.carrierPaid,
      carrierLastEvent: o.carrierLastEvent,
    })),
    totalCount: listResult.totalCount,
    statusCounts: listResult.statusCounts,
    page: listResult.page,
    pageSize: listResult.pageSize,
    wilayas,
    currencyCode,
    carrierName: carrierSummary?.name || "",
    carrierConnected: Boolean(carrierSummary),
    filters: { q, status, wilaya, delivery, carrier },
  };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = String(form.get("intent") || "");
  const id = String(form.get("id") || "");
  const ids = String(form.get("ids") || "")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);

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
      orderIds: ids.length > 0 ? ids : null,
    });
    if (!res.ok) return { ok: false, error: res.error };
    return {
      ok: true,
      refreshDetails: Boolean(id),
      message:
        res.updated || res.detailsUpdated || res.markedPaid
          ? `Synced: ${res.updated || 0} status change(s), ${res.detailsUpdated || 0} order(s) with new details` +
            (res.markedPaid ? `, ${res.markedPaid} order(s) marked as paid in Shopify` : "")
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

  if (intent === "valid_carrier_bulk") {
    const res = await validCarrierOrdersBulk({
      admin,
      shop: session.shop,
      orderIds: ids,
      askCollection: form.get("askCollection") === "true",
    });
    if (!res.ok) return { ok: false, error: res.error };
    return {
      ok: true,
      message:
        res.failed > 0
          ? `Shipped ${res.sent} parcel(s), ${res.failed} failed: ${res.error}`
          : `Shipped ${res.sent} parcel(s)`,
    };
  }

  if (intent === "valid_return_bulk") {
    const res = await validCarrierReturnsBulk({
      admin,
      shop: session.shop,
      orderIds: ids,
    });
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true, message: res.message };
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
    return { ok: true, refreshDetails: true, message: res.message };
  }

  if (intent === "valid_return") {
    const res = await validCarrierReturn({ shop: session.shop, orderId: id });
    if (!res.ok) return { ok: false, error: res.error };
    return { ok: true, refreshDetails: true, message: res.message };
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
  const selectedShipIds = selectedOrders
    .filter((o) => o.trackingNumber && !o.carrierValidated)
    .map((o) => o.id);
  const selectedReturnIds = selectedOrders
    .filter((o) => o.trackingNumber && canConfirmCarrierReturn(o.carrierStatus))
    .map((o) => o.id);
  const [bulkAskCollection, setBulkAskCollection] = useState(false);
  const revalidator = useRevalidator();

  // labels are fetched by the page (with the Shopify session), see openPdf
  const printLabels = (url) =>
    openPdf(url, {
      onError: (message) => shopify.toast.show(message, { isError: true }),
      onDone: (warnings) => {
        if (warnings) shopify.toast.show(warnings, { isError: true });
        revalidator.revalidate(); // shows the "Printed" badge
      },
    });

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
        Sync with delivery company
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
          gridTemplateColumns="minmax(220px, 2fr) minmax(150px, 1fr) minmax(140px, 1fr) minmax(150px, 1fr) auto"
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

          <PSelect
            label="Delivery status"
            labelAccessibilityVisibility="exclusive"
            value={filters.carrier}
            onChange={(val) => setFilter({ carrier: val })}
          >
            <s-option value="">All delivery statuses</s-option>
            {CARRIER_STATUS_GROUPS.map((g) => (
              <s-option key={g.value} value={g.value}>
                {g.label}
              </s-option>
            ))}
          </PSelect>

          <s-stack direction="inline" gap="small-200">
            <s-button
              variant="secondary"
              onClick={() => setFilter({ q: searchInput.trim() })}
            >
              Apply
            </s-button>
            {(filters.q || filters.status || filters.wilaya || filters.delivery || filters.carrier) && (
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
        {/* s-box has no margin props: the wrapper gives the spacing */}
        {selectedIds.length > 0 && (
          <div style={{ marginBlockStart: 16 }}>
          <s-box
            padding="small-100"
            border="base"
            borderRadius="base"
            background="subdued"
          >
            <s-stack
              direction="inline"
              justifyContent="space-between"
              alignItems="center"
              gap="small"
            >
              <s-text fontWeight="semibold">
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
                    onClick={() =>
                      printLabels(
                        `/app/orders/labels?ids=${encodeURIComponent(selectedLabelIds.join(","))}`,
                      )
                    }
                  >
                    Print combined PDF labels ({selectedLabelIds.length})
                  </s-button>
                )}
                {selectedShipIds.length > 0 && carrierConnected && (
                  <>
                    <s-button
                      variant="secondary"
                      disabled={bulkBusy || undefined}
                      onClick={() =>
                        bulkFetcher.submit(
                          {
                            intent: "valid_carrier_bulk",
                            ids: selectedShipIds.join(","),
                            askCollection: String(bulkAskCollection),
                          },
                          { method: "POST" },
                        )
                      }
                    >
                      Validate &amp; ship ({selectedShipIds.length})
                    </s-button>
                    <PCheckbox
                      label="Request pickup"
                      checked={bulkAskCollection}
                      onChange={(checked) => setBulkAskCollection(checked)}
                    />
                  </>
                )}
                {selectedLabelIds.length > 0 && carrierConnected && (
                  <s-button
                    variant="secondary"
                    disabled={bulkBusy || undefined}
                    onClick={() =>
                      bulkFetcher.submit(
                        { intent: "sync_carrier", ids: selectedLabelIds.join(",") },
                        { method: "POST" },
                      )
                    }
                  >
                    Refresh statuses ({selectedLabelIds.length})
                  </s-button>
                )}
                {selectedReturnIds.length > 0 && carrierConnected && (
                  <s-button
                    variant="secondary"
                    disabled={bulkBusy || undefined}
                    onClick={() =>
                      bulkFetcher.submit(
                        { intent: "valid_return_bulk", ids: selectedReturnIds.join(",") },
                        { method: "POST" },
                      )
                    }
                  >
                    Confirm returns received ({selectedReturnIds.length})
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
          </div>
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
                <s-table-header>Product &amp; Offers</s-table-header>
                <s-table-header>Total</s-table-header>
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
                  const telHref = telHrefFor(order.phone);
                  const offerMeta = order.offerMeta;
                  const hasSmartOffer = Boolean(
                    offerMeta &&
                      (offerMeta.tierDiscount > 0 ||
                        offerMeta.tierFreeShipping ||
                        (offerMeta.tierTitle && offerMeta.tierQuantity > 1)),
                  );
                  const hasPromo = Boolean(offerMeta?.promoCode);
                  const promoBenefit = formatPromoBenefit(
                    offerMeta,
                    currencyCode,
                  );
                  const freeShipByOffer = Boolean(
                    offerMeta?.tierFreeShipping || offerMeta?.promoFreeShipping,
                  );
                  const hasLegacyDiscountOnly =
                    order.discount > 0 && !hasSmartOffer && !hasPromo;
                  const hasAnyBadge =
                    hasSmartOffer ||
                    Boolean(order.upsellTitle) ||
                    hasPromo ||
                    hasLegacyDiscountOnly;
                  const selectColors = STATUS_SELECT_STYLES[order.status] || {
                    background: "#ffffff",
                    borderColor: "#d1d5db",
                    color: "#111827",
                  };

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
                        <div
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: 2,
                            whiteSpace: "nowrap",
                          }}
                        >
                          <s-text fontWeight="semibold">
                            {order.orderName}
                          </s-text>
                          <s-text color="subdued" fontSize="small">
                            {order.createdAt}
                          </s-text>
                        </div>
                      </s-table-cell>

                      <s-table-cell>
                        <div
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: 2,
                          }}
                        >
                          <s-text fontWeight="semibold">
                            {order.customerName}
                          </s-text>
                          {telHref ? (
                            <a
                              href={telHref}
                              title={`Call ${order.phone}`}
                              style={{
                                fontSize: 12,
                                color: "#2563eb",
                                fontWeight: 500,
                                textDecoration: "none",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {order.phone}
                            </a>
                          ) : (
                            <s-text color="subdued" fontSize="small">
                              {order.phone || "—"}
                            </s-text>
                          )}
                        </div>
                      </s-table-cell>

                      <s-table-cell>
                        <div
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: 2,
                          }}
                        >
                          <s-text>
                            {String(order.wilayaCode).padStart(2, "0")}{" "}
                            {order.wilayaName}
                          </s-text>
                          <s-text color="subdued" fontSize="small">
                            {order.commune} ·{" "}
                            {DELIVERY_TYPE_LABELS[order.deliveryType] ||
                              order.deliveryType}
                          </s-text>
                        </div>
                      </s-table-cell>

                      <s-table-cell>
                        <div
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: 3,
                            minWidth: 160,
                          }}
                        >
                          <s-text fontWeight="semibold">
                            {order.productTitle} ×{order.quantity}
                          </s-text>
                          {order.variantTitle && (
                            <s-text color="subdued" fontSize="small">
                              {order.variantTitle}
                            </s-text>
                          )}
                          {hasAnyBadge && (
                            <div
                              style={{
                                display: "flex",
                                flexWrap: "wrap",
                                gap: 4,
                                marginTop: 2,
                              }}
                            >
                              {hasSmartOffer && (
                                <OfferPill
                                  bg="#eff6ff"
                                  color="#1d4ed8"
                                  border="#bfdbfe"
                                  title={
                                    offerMeta.tierTitle ||
                                    `Bundle ×${offerMeta.tierQuantity}`
                                  }
                                >
                                  Offer:{" "}
                                  {offerMeta.tierTitle ||
                                    `${offerMeta.tierQuantity}×`}
                                </OfferPill>
                              )}
                              {order.upsellTitle && (
                                <OfferPill
                                  bg="#ecfdf5"
                                  color="#047857"
                                  border="#a7f3d0"
                                  title={`1-Click Upsell: ${order.upsellTitle}`}
                                >
                                  Upsell: {order.upsellTitle}
                                </OfferPill>
                              )}
                              {hasPromo && (
                                <OfferPill
                                  bg="#fffbeb"
                                  color="#b45309"
                                  border="#fde68a"
                                  title={`Promo code ${offerMeta.promoCode}${promoBenefit ? ` (${promoBenefit})` : ""}`}
                                >
                                  Promo: {offerMeta.promoCode}
                                  {promoBenefit ? ` (${promoBenefit})` : ""}
                                </OfferPill>
                              )}
                              {hasLegacyDiscountOnly && (
                                <OfferPill
                                  bg="#fffbeb"
                                  color="#b45309"
                                  border="#fde68a"
                                  title={`Discount applied: -${formatMoney(order.discount, currencyCode)}`}
                                >
                                  {order.upsellTitle
                                    ? `Discount -${formatMoney(order.discount, currencyCode)}`
                                    : `Offer / Promo (-${formatMoney(order.discount, currencyCode)})`}
                                </OfferPill>
                              )}
                            </div>
                          )}
                          {order.note && (
                            <s-text color="subdued" fontSize="small">
                              Note: {order.note.slice(0, 48)}
                            </s-text>
                          )}
                        </div>
                      </s-table-cell>

                      <s-table-cell>
                        <div
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: 2,
                            whiteSpace: "nowrap",
                          }}
                        >
                          <s-text fontWeight="semibold">
                            {formatMoney(order.total, currencyCode)}
                          </s-text>
                          <span style={{ fontSize: 12, color: "#6b7280" }}>
                            {order.shipping === 0 ? (
                              <span
                                style={{ color: "#059669", fontWeight: 600 }}
                              >
                                Free shipping
                                {freeShipByOffer ? " (Offer)" : ""}
                              </span>
                            ) : (
                              `Ship: ${formatMoney(order.shipping, currencyCode)}`
                            )}
                          </span>
                          {order.discount > 0 && (
                            <span
                              style={{
                                fontSize: 11,
                                color: "#059669",
                                fontWeight: 600,
                              }}
                            >
                              Saved: -{formatMoney(order.discount, currencyCode)}
                            </span>
                          )}
                        </div>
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
                              minWidth: 108,
                              height: 30,
                              padding: "0 8px",
                              borderRadius: 8,
                              border: `1px solid ${selectColors.borderColor}`,
                              fontSize: 12,
                              fontWeight: 600,
                              background: selectColors.background,
                              color: selectColors.color,
                              cursor: "pointer",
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
                          <div
                            style={{
                              display: "flex",
                              flexDirection: "column",
                              gap: 4,
                              whiteSpace: "nowrap",
                            }}
                          >
                            <s-text fontWeight="semibold" fontSize="small">
                              {order.trackingNumber}
                            </s-text>
                            <div
                              style={{
                                display: "flex",
                                alignItems: "center",
                                gap: 4,
                              }}
                            >
                              {carrierMeta && (
                                <s-badge tone={carrierMeta.tone}>
                                  {carrierMeta.label}
                                </s-badge>
                              )}
                              {order.labelPrinted && (
                                <s-badge tone="neutral">Printed</s-badge>
                              )}
                              {/* payment_id: in a payment slip (the status says when it is paid) */}
                              {order.carrierPaid &&
                                !["paye", "paye_et_archive"].includes(order.carrierStatus) && (
                                  <s-badge tone="success">In payment</s-badge>
                                )}
                            </div>
                            {order.carrierLastEvent && (
                              <div
                                title={order.carrierLastEvent}
                                style={{
                                  maxWidth: 220,
                                  overflow: "hidden",
                                  textOverflow: "ellipsis",
                                }}
                              >
                                <s-text color="subdued" fontSize="small">
                                  {order.carrierLastEvent}
                                </s-text>
                              </div>
                            )}
                          </div>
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
                          <s-text color="subdued" fontSize="small">
                            —
                          </s-text>
                        )}
                      </s-table-cell>

                      <s-table-cell>
                        <div
                          style={{
                            display: "flex",
                            alignItems: "center",
                            gap: 6,
                            flexWrap: "nowrap",
                            whiteSpace: "nowrap",
                          }}
                        >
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
                                onClick={() =>
                                  printLabels(`/app/orders/${order.id}/label`)
                                }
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
                        </div>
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

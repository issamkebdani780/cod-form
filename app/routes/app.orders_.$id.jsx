/* eslint-disable react/prop-types */
// The page of one COD order: everything about it, with a big Call button.
// Phones reach it by tapping an order in the Orders list. The file name ends
// "orders_" so this page is not drawn inside the Orders list page.
// All changes are sent to the Orders page action (/app/orders), so both pages
// behave the same.
import { useEffect, useState } from "react";
import {
  useFetcher,
  useLoaderData,
  useLocation,
  useNavigate,
  useRevalidator,
  useRouteError,
} from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import { getCarrierSummary } from "../models/carrier.server";
import { loadShippingContext } from "../models/shipping.server";
import {
  ABANDONED_STATUS,
  DELIVERY_TYPE_LABELS,
  MANUAL_ORDER_STATUSES,
  ORDER_STATUS_MAP,
  STATUS_SELECT_STYLES,
  formatAlgiersDate,
  formatCarrierStatus,
  formatMoney,
  telHrefFor,
  toOrderView,
} from "../lib/orders";
import { CarrierDetailsModal } from "../components/orders/CarrierDetailsModal";
import { EditOrderModal } from "../components/orders/EditOrderModal";
import {
  OrderOfferBadges,
  getOrderOfferFlags,
} from "../components/orders/OrderOfferBadges";
import { PhoneIcon } from "../components/orders/MobileOrderList";
import { SectionHeader } from "../components/ui";
import { ConfirmModal } from "../components/ConfirmModal";
import {
  confirmLabel,
  confirmMessage,
  confirmTitle,
} from "../components/orders/confirmText";
import { openPdf } from "../lib/openPdf";
import { shippingSetupFor } from "../lib/shippingRules";

const ORDERS_ACTION = "/app/orders";

export const loader = async ({ request, params }) => {
  const { admin, session } = await authenticate.admin(request);

  const row = await prisma.codOrder.findFirst({
    where: { id: String(params.id || ""), shop: session.shop },
  });
  // deleted, or another shop's order: the page says so (no error screen)
  if (!row) return { order: null };

  const [shippingContext, carrierSummary, shopResponse] = await Promise.all([
    loadShippingContext(session.shop),
    getCarrierSummary(session.shop),
    admin.graphql(
      `#graphql
      query CodOrderShopCurrency {
        shop {
          currencyCode
        }
      }`,
    ),
  ]);
  const shopJson = await shopResponse.json();

  const wilayas = shippingContext.locations.map((w) => ({
    code: w.code,
    name: w.name,
    communes: w.communes || [],
    desk: w.desk || [],
  }));
  const wilayaNames = Object.fromEntries(wilayas.map((w) => [w.code, w.name]));

  return {
    order: {
      ...toOrderView(row, wilayaNames),
      driverName: row.driverName,
      driverPhone: row.driverPhone,
      deliveredAt: row.deliveredAt ? formatAlgiersDate(row.deliveredAt) : "",
    },
    wilayas,
    shippingSetup: shippingSetupFor(shippingContext),
    currencyCode: shopJson.data?.shop?.currencyCode || "DZD",
    carrierName: carrierSummary?.name || "",
    carrierConnected: Boolean(carrierSummary),
  };
};

// The background sync started on opening the order reloads it only when it
// really asked the delivery company (not when it was skipped).
export const shouldRevalidate = ({ formData, actionResult, defaultShouldRevalidate }) => {
  if (formData?.get("intent") === "auto_sync") return Boolean(actionResult?.synced);
  return defaultShouldRevalidate;
};

function CallButton({ phone, label }) {
  const href = telHrefFor(phone);
  if (!href) return null;
  return (
    <a
      href={href}
      target="_top"
      aria-label={`${label} ${phone}`}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        minHeight: 44,
        padding: "10px 16px",
        borderRadius: 10,
        background: "#047857",
        color: "#ffffff",
        fontSize: 15,
        fontWeight: 650,
        textDecoration: "none",
        WebkitTapHighlightColor: "transparent",
      }}
    >
      <span style={{ display: "inline-flex", width: 18, height: 18 }}>
        <PhoneIcon />
      </span>
      {label} {phone}
    </a>
  );
}

function InfoRow({ label, children }) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "baseline",
        gap: 12,
      }}
    >
      <s-text color="subdued">{label}</s-text>
      <div style={{ textAlign: "end", minWidth: 0, overflowWrap: "anywhere" }}>
        {children}
      </div>
    </div>
  );
}

export default function OrderPage() {
  const {
    order,
    wilayas,
    shippingSetup,
    currencyCode,
    carrierName,
    carrierConnected,
  } = useLoaderData();
  const location = useLocation();
  // back to the list with the same filters and page, when we came from it
  const backHref = `/app/orders${location.state?.listSearch || ""}`;

  if (!order) {
    return (
      <s-page heading="Order not found">
        <s-link slot="breadcrumb-actions" href={backHref}>
          Orders
        </s-link>
        <s-section>
          <s-paragraph>
            This order no longer exists. It may have been deleted.
          </s-paragraph>
          <s-button href={backHref}>Back to orders</s-button>
        </s-section>
      </s-page>
    );
  }

  return (
    <OrderDetails
      order={order}
      wilayas={wilayas}
      shippingSetup={shippingSetup}
      currencyCode={currencyCode}
      carrierName={carrierName}
      carrierConnected={carrierConnected}
      backHref={backHref}
    />
  );
}

function OrderDetails({
  order,
  wilayas,
  shippingSetup,
  currencyCode,
  carrierName,
  carrierConnected,
  backHref,
}) {
  const fetcher = useFetcher();
  const deleteFetcher = useFetcher();
  const shopify = useAppBridge();
  const navigate = useNavigate();
  const revalidator = useRevalidator();
  const [modal, setModal] = useState(null); // "edit" | "parcel"
  const [confirm, setConfirm] = useState(null); // "block" | "delete" | "recover"

  // On opening the order, ask the delivery company for the real status of
  // its parcel, in the background: the page refreshes by itself when done.
  const syncFetcher = useFetcher();
  const hasParcel = Boolean(order.trackingNumber);
  useEffect(() => {
    if (!carrierConnected || !hasParcel) return;
    syncFetcher.submit(
      { intent: "auto_sync", id: order.id },
      { method: "POST", action: ORDERS_ACTION },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.id, carrierConnected, hasParcel]);
  useEffect(() => {
    if (syncFetcher.data?.message) shopify.toast.show(syncFetcher.data.message);
  }, [syncFetcher.data, shopify]);

  useEffect(() => {
    const data = fetcher.data;
    if (!data) return;
    if (data.ok && data.message) shopify.toast.show(data.message);
    else if (data.ok === false && data.error) {
      shopify.toast.show(data.error, { isError: true });
    }
  }, [fetcher.data, shopify]);

  useEffect(() => {
    const data = deleteFetcher.data;
    if (!data) return;
    if (data.ok) {
      shopify.toast.show(data.message || "Order deleted");
      navigate(backHref);
    } else if (data.error) {
      shopify.toast.show(data.error, { isError: true });
    }
  }, [deleteFetcher.data, shopify, navigate, backHref]);

  const send = (data) =>
    fetcher.submit(data, { method: "POST", action: ORDERS_ACTION });
  const busy = fetcher.state !== "idle" || deleteFetcher.state !== "idle";

  const statusMeta = ORDER_STATUS_MAP[order.status] || {
    label: order.status,
    tone: "neutral",
  };
  const carrierMeta = order.trackingNumber
    ? formatCarrierStatus(order.carrierStatus)
    : null;
  const selectColors = STATUS_SELECT_STYLES[order.status] || {
    background: "#ffffff",
    borderColor: "#d1d5db",
    color: "#111827",
  };
  const { freeShipByOffer } = getOrderOfferFlags(order);
  // an abandoned order is not in Shopify: it can only be created or deleted
  const abandoned = order.status === ABANDONED_STATUS;
  const canEdit = !order.trackingNumber && !abandoned;
  const canDelete = !order.trackingNumber;

  const printLabel = () =>
    openPdf(`/app/orders/${order.id}/label`, {
      onError: (message) => shopify.toast.show(message, { isError: true }),
      onDone: (warnings) => {
        if (warnings) shopify.toast.show(warnings, { isError: true });
        revalidator.revalidate(); // shows the "Printed" badge
      },
    });

  return (
    <s-page heading={order.orderName}>
      <s-link slot="breadcrumb-actions" href={backHref}>
        Orders
      </s-link>
      {canEdit && (
        <s-button slot="secondary-actions" onClick={() => setModal("edit")}>
          Edit
        </s-button>
      )}
      {order.shopifyOrderNumericId && (
        <s-button
          slot="secondary-actions"
          href={`shopify://admin/orders/${order.shopifyOrderNumericId}`}
          target="_top"
        >
          Open in Shopify
        </s-button>
      )}

      {/* Customer: who to call, and the order status */}
      <s-section>
        <SectionHeader
          icon="user"
          tone="blue"
          title="Customer"
          subtitle="Who to call, and the order status."
        />
        <s-stack direction="block" gap="base">
          <s-stack direction="block" gap="small-300">
            <s-text fontWeight="semibold">{order.customerName || "—"}</s-text>
            <s-text color="subdued">
              {abandoned ? "Left the form" : "Ordered"} {order.createdAt}
            </s-text>
          </s-stack>

          <CallButton phone={order.phone} label="Call" />
          {order.phone2 && order.phone2 !== order.phone && (
            <CallButton phone={order.phone2} label="Call 2nd number" />
          )}

          <s-stack direction="block" gap="small-300">
            <s-text color="subdued">Status</s-text>
            {order.trackingNumber || abandoned ? (
              <s-stack direction="inline" gap="small-200">
                <s-badge tone={statusMeta.tone}>{statusMeta.label}</s-badge>
                {carrierMeta && (
                  <s-badge tone={carrierMeta.tone}>{carrierMeta.label}</s-badge>
                )}
              </s-stack>
            ) : (
              <select
                aria-label={`Status for ${order.orderName}`}
                value={order.status}
                disabled={busy}
                style={{
                  width: "100%",
                  height: 44,
                  padding: "0 12px",
                  borderRadius: 10,
                  border: `1px solid ${selectColors.borderColor}`,
                  fontSize: 15,
                  fontWeight: 600,
                  background: selectColors.background,
                  color: selectColors.color,
                }}
                onChange={(e) =>
                  send({ intent: "status", id: order.id, status: e.target.value })
                }
              >
                {MANUAL_ORDER_STATUSES.map((code) => (
                  <option key={code} value={code}>
                    {ORDER_STATUS_MAP[code]?.label || code}
                  </option>
                ))}
              </select>
            )}
          </s-stack>

          {abandoned && (
            <s-stack direction="block" gap="small-200">
              <s-text color="subdued">
                This customer typed their phone number but did not order:
                nothing is in Shopify yet. Call them, then create the order
                when they confirm.
              </s-text>
              <s-button
                variant="primary"
                disabled={busy || undefined}
                loading={deleteFetcher.state !== "idle" || undefined}
                onClick={() => setConfirm("recover")}
              >
                Create order
              </s-button>
            </s-stack>
          )}

          {order.status === "confirmed" &&
            !order.trackingNumber &&
            carrierConnected && (
              <s-button
                variant="primary"
                disabled={busy || undefined}
                loading={fetcher.state !== "idle" || undefined}
                onClick={() =>
                  send({
                    intent: "status",
                    id: order.id,
                    status: "upload_to_delivery",
                  })
                }
              >
                Upload to {carrierName || "delivery company"}
              </s-button>
            )}
        </s-stack>
      </s-section>

      <s-section>
        <SectionHeader icon="package" tone="purple" title="Product" />
        <s-stack direction="block" gap="small-200">
          <s-text fontWeight="semibold">
            {order.productTitle} ×{order.quantity}
          </s-text>
          {order.variantTitle && (
            <s-text color="subdued">{order.variantTitle}</s-text>
          )}
          <OrderOfferBadges order={order} currencyCode={currencyCode} />
          {order.note && (
            <s-box
              padding="small-100"
              background="subdued"
              borderRadius="base"
            >
              <s-text>Note: {order.note}</s-text>
            </s-box>
          )}
        </s-stack>
      </s-section>

      <s-section>
        <SectionHeader icon="pin" tone="orange" title="Delivery address" />
        <s-stack direction="block" gap="small-200">
          <InfoRow label="Wilaya">
            <s-text>
              {String(order.wilayaCode).padStart(2, "0")} {order.wilayaName}
            </s-text>
          </InfoRow>
          <InfoRow label="Commune">
            <s-text>{order.commune || "—"}</s-text>
          </InfoRow>
          <InfoRow label="Address">
            <s-text>{order.address || "—"}</s-text>
          </InfoRow>
          <InfoRow label="Delivery">
            <s-text>
              {DELIVERY_TYPE_LABELS[order.deliveryType] || order.deliveryType}
            </s-text>
          </InfoRow>
        </s-stack>
      </s-section>

      <s-section>
        <SectionHeader icon="money" tone="green" title="Payment" subtitle="Cash on delivery." />
        <s-stack direction="block" gap="small-200">
          <InfoRow label="Shipping">
            {order.shipping === 0 ? (
              <s-text tone="success">
                Free{freeShipByOffer ? " (Offer)" : ""}
              </s-text>
            ) : (
              <s-text>{formatMoney(order.shipping, currencyCode)}</s-text>
            )}
          </InfoRow>
          {order.discount > 0 && (
            <InfoRow label="Discount">
              <s-text tone="success">
                -{formatMoney(order.discount, currencyCode)}
              </s-text>
            </InfoRow>
          )}
          <s-divider />
          <InfoRow label="To collect (COD)">
            <s-text fontWeight="bold">
              {formatMoney(order.total, currencyCode)}
            </s-text>
          </InfoRow>
        </s-stack>
      </s-section>

      {order.trackingNumber && (
        <s-section>
          <SectionHeader
            icon="truck"
            tone="teal"
            title={carrierName || "Delivery company"}
            badge={carrierMeta ? <s-badge tone={carrierMeta.tone}>{carrierMeta.label}</s-badge> : null}
          />
          <s-stack direction="block" gap="base">
            <s-stack direction="block" gap="small-200">
              <InfoRow label="Tracking">
                <s-text fontWeight="semibold">{order.trackingNumber}</s-text>
              </InfoRow>
              {order.carrierLastEvent && (
                <InfoRow label="Last update">
                  <s-text>{order.carrierLastEvent}</s-text>
                </InfoRow>
              )}
              {order.deliveredAt && (
                <InfoRow label="Delivered">
                  <s-text>{order.deliveredAt}</s-text>
                </InfoRow>
              )}
              {(order.labelPrinted || order.carrierPaid) && (
                <s-stack direction="inline" gap="small-200">
                  {order.labelPrinted && (
                    <s-badge tone="neutral">Label printed</s-badge>
                  )}
                  {order.carrierPaid &&
                    !["paye", "paye_et_archive"].includes(
                      order.carrierStatus,
                    ) && <s-badge tone="success">In payment</s-badge>}
                </s-stack>
              )}
              {order.driverName && (
                <InfoRow label="Driver">
                  <s-text>{order.driverName}</s-text>
                </InfoRow>
              )}
            </s-stack>
            {order.driverPhone && (
              <CallButton phone={order.driverPhone} label="Call driver" />
            )}
            <div className="ct-cluster">
              <s-button variant="secondary" onClick={() => setModal("parcel")}>
                Parcel details
              </s-button>
              <s-button variant="secondary" onClick={printLabel}>
                Print label
              </s-button>
            </div>
          </s-stack>
        </s-section>
      )}

      <s-section>
        <SectionHeader icon="sliders" tone="gray" title="More actions" />
        <div className="ct-cluster">
          {canEdit && (
            <s-button onClick={() => setModal("edit")}>Edit order</s-button>
          )}
          <s-button
            tone="critical"
            disabled={busy || undefined}
            onClick={() => setConfirm("block")}
          >
            Block phone
          </s-button>
          {canDelete && (
            <s-button
              tone="critical"
              disabled={busy || undefined}
              onClick={() => setConfirm("delete")}
            >
              Delete order
            </s-button>
          )}
        </div>
      </s-section>

      {modal === "edit" && (
        <EditOrderModal
          order={order}
          wilayas={wilayas}
          shippingSetup={shippingSetup}
          currencyCode={currencyCode}
          actionPath={ORDERS_ACTION}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "parcel" && (
        <CarrierDetailsModal
          order={order}
          wilayas={wilayas}
          actionPath={ORDERS_ACTION}
          onClose={() => setModal(null)}
        />
      )}

      <ConfirmModal
        open={Boolean(confirm)}
        title={confirmTitle(confirm, order)}
        message={confirm ? confirmMessage(confirm, order) : ""}
        confirmLabel={confirmLabel(confirm)}
        destructive={confirm !== "recover" || undefined}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          if (confirm === "recover") {
            // the abandoned order is replaced by the new one: back to the list
            deleteFetcher.submit(
              { intent: "recover_order", id: order.id },
              { method: "POST", action: ORDERS_ACTION },
            );
          } else if (confirm === "block") {
            send({
              intent: "block_phone",
              phone: order.phone,
              reason: `Blocked from ${order.orderName}`,
            });
          } else if (confirm === "delete") {
            deleteFetcher.submit(
              { intent: "delete_order", id: order.id },
              { method: "POST", action: ORDERS_ACTION },
            );
          }
          setConfirm(null);
        }}
      />
    </s-page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => boundary.headers(headersArgs);

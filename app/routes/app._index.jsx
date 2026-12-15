/* eslint-disable react/prop-types */
import { useState } from "react";
import {
  useLoaderData,
  useNavigation,
  useRouteError,
  useSearchParams,
} from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { getDashboardData } from "../models/dashboard.server";
import {
  DELIVERY_TYPE_LABELS,
  ORDER_STATUS_MAP,
  formatCarrierStatus,
} from "../lib/orders";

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

function formatDate(date) {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: "Africa/Algiers",
    month: "short",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date);
}

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const url = new URL(request.url);
  const rawRange = url.searchParams.get("range") || "30d";
  const range = ["today", "7d", "30d", "all"].includes(rawRange)
    ? rawRange
    : "30d";

  const [dashboard, shopResponse] = await Promise.all([
    getDashboardData({ shop: session.shop, range, admin }),
    admin.graphql(
      `#graphql
      query CodDashboardShop {
        shop {
          name
          currencyCode
        }
      }`,
    ),
  ]);

  const shopJson = await shopResponse.json();
  const currencyCode = shopJson.data?.shop?.currencyCode || "DZD";
  const shopName = shopJson.data?.shop?.name || session.shop;
  // eslint-disable-next-line no-undef
  const apiKey = process.env.SHOPIFY_API_KEY || "";
  const themeEditorUrl = apiKey
    ? `https://${session.shop}/admin/themes/current/editor?template=product&addAppBlockId=${encodeURIComponent(apiKey)}/cod_form&target=mainSection`
    : `https://${session.shop}/admin/themes/current/editor?template=product`;

  return {
    shopName,
    currencyCode,
    themeEditorUrl,
    ...dashboard,
    recentOrders: dashboard.recentOrders.map((o) => ({
      id: o.id,
      orderName: o.orderName,
      customerName: o.customerName,
      phone: o.phone,
      wilayaName: o.wilayaName,
      wilayaCode: o.wilayaCode,
      productTitle: o.productTitle,
      quantity: o.quantity,
      deliveryType: o.deliveryType,
      total: o.total,
      status: o.status,
      trackingNumber: o.trackingNumber,
      carrierStatus: o.carrierStatus,
      createdAt: formatDate(o.createdAt),
    })),
  };
};

function MetricCard({ label, value, subtext, tone = undefined }) {
  return (
    <s-box
      padding="base"
      border="base"
      borderRadius="base"
      background="subdued"
    >
      <s-stack direction="block" gap="small-200">
        <s-text color="subdued" fontSize="small">
          {label}
        </s-text>
        <s-heading fontSize="large">{value}</s-heading>
        {subtext && (
          <s-text
            tone={tone === "success" || tone === "critical" ? tone : undefined}
            color={tone ? undefined : "subdued"}
            fontSize="small"
          >
            {subtext}
          </s-text>
        )}
      </s-stack>
    </s-box>
  );
}

export default function DashboardPage() {
  const {
    shopName,
    currencyCode,
    themeEditorUrl,
    range,
    carrier,
    defaultTemplateId,
    blockedCount,
    pixelCount,
    kpis,
    queue,
    onboarding,
    recentOrders,
  } = useLoaderData();
  const [searchParams, setSearchParams] = useSearchParams();
  const navigation = useNavigation();
  const [hideGuide, setHideGuide] = useState(
    onboarding.completed === onboarding.total,
  );

  // While the new numbers load, the period the merchant picked is already
  // shown as selected (with a spinner), so the click is never "lost".
  const loadingHere =
    navigation.state === "loading" &&
    navigation.location?.pathname.replace(/\/+$/, "") === "/app";
  const pendingRange = loadingHere
    ? new URLSearchParams(navigation.location.search).get("range") || "30d"
    : null;
  const activeRange = pendingRange || range;

  const setRange = (nextRange) => {
    if (nextRange === activeRange) return;
    // Change only "range": Shopify's own parameters (shop, host, embedded,
    // id_token) must stay in the URL, the server needs them to know the shop
    // when the page has just been opened.
    const next = new URLSearchParams(searchParams);
    if (nextRange === "30d") next.delete("range");
    else next.set("range", nextRange);
    setSearchParams(next, { preventScrollReset: true });
  };

  const progressPct = Math.round((onboarding.completed / onboarding.total) * 100);

  return (
    <s-page heading={`COD Command Center — ${shopName}`}>
      <s-button
        slot="primary-action"
        variant="primary"
        href={`/app/templates/${defaultTemplateId}`}
      >
        Customize COD Form
      </s-button>
      <s-button
        slot="secondary-actions"
        href={themeEditorUrl}
        target="_blank"
      >
        Open Theme Editor
      </s-button>

      {!hideGuide && (
        <s-section heading="Setup guide">
          <s-stack
            direction="inline"
            justifyContent="space-between"
            alignItems="center"
            paddingBlockEnd="small"
          >
            <s-stack direction="inline" gap="small" alignItems="center">
              <s-badge
                tone={
                  onboarding.completed === onboarding.total ? "success" : "info"
                }
              >
                {onboarding.completed} of {onboarding.total} completed ({progressPct}%)
              </s-badge>
              <s-text color="subdued">
                Follow these steps to start receiving COD orders and syncing
                with your delivery company.
              </s-text>
            </s-stack>
            <s-button
              variant="tertiary"
              onClick={() => setHideGuide(true)}
            >
              Dismiss
            </s-button>
          </s-stack>

          <s-stack direction="block" gap="small">
            {onboarding.steps.map((step, index) => (
              <s-box
                key={step.id}
                padding="base"
                border="base"
                borderRadius="base"
                background={step.done ? "subdued" : "base"}
              >
                <s-stack
                  direction="inline"
                  justifyContent="space-between"
                  alignItems="center"
                  gap="base"
                >
                  <s-stack direction="inline" gap="small" alignItems="center">
                    <s-badge tone={step.done ? "success" : "neutral"}>
                      {step.done ? "Done" : `Step ${index + 1}`}
                    </s-badge>
                    <s-stack direction="block" gap="none">
                      <s-text fontWeight="semibold">{step.title}</s-text>
                      <s-text color="subdued" fontSize="small">
                        {step.description}
                      </s-text>
                    </s-stack>
                  </s-stack>

                  {step.external ? (
                    <s-button
                      variant={step.done ? "secondary" : "primary"}
                      href={themeEditorUrl}
                      target="_blank"
                    >
                      {step.cta}
                    </s-button>
                  ) : (
                    <s-button
                      variant={step.done ? "secondary" : "primary"}
                      href={step.href}
                    >
                      {step.cta}
                    </s-button>
                  )}
                </s-stack>
              </s-box>
            ))}
          </s-stack>
        </s-section>
      )}

      <s-section heading="COD Performance">
        <s-stack
          direction="inline"
          justifyContent="space-between"
          alignItems="center"
          paddingBlockEnd="base"
        >
          <s-stack direction="inline" gap="small-200">
            {[
              { id: "today", label: "Today" },
              { id: "7d", label: "Last 7 days" },
              { id: "30d", label: "Last 30 days" },
              { id: "all", label: "All time" },
            ].map((item) => (
              <s-button
                key={item.id}
                variant={activeRange === item.id ? "primary" : "secondary"}
                loading={pendingRange === item.id || undefined}
                onClick={() => setRange(item.id)}
              >
                {item.label}
              </s-button>
            ))}
          </s-stack>

          {hideGuide && (
            <s-button variant="tertiary" onClick={() => setHideGuide(false)}>
              Show setup guide
            </s-button>
          )}
        </s-stack>

        <s-grid
          gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 190px), 1fr))"
          gap="base"
        >
          <MetricCard
            label="COD Orders"
            value={String(kpis.totalOrders)}
            subtext={`${kpis.confirmedCount} confirmed or shipped`}
          />
          <MetricCard
            label="Gross COD Revenue"
            value={formatMoney(kpis.revenue, currencyCode)}
            subtext="Products only · no shipping, no cancelled orders"
          />
          <MetricCard
            label="Confirmation Rate"
            value={`${kpis.confirmationRate}%`}
            subtext={`${kpis.confirmedCount} of ${kpis.totalOrders} orders`}
            tone={kpis.confirmationRate >= 60 ? "success" : undefined}
          />
          <MetricCard
            label="Delivery Success"
            value={kpis.shippedCount ? `${kpis.deliveryRate}%` : "—"}
            subtext={
              kpis.shippedCount
                ? `${kpis.deliveredCount} delivered · ${kpis.rtoRate}% RTO`
                : "No shipped parcels yet"
            }
            tone={kpis.rtoRate > 30 ? "critical" : "success"}
          />
        </s-grid>
      </s-section>

      <s-grid
        gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 300px), 1fr))"
        gap="base"
      >
        <s-section heading="Action queue">
          <s-stack direction="block" gap="small">
            <s-box padding="small-100" border="base" borderRadius="base">
              <s-stack
                direction="inline"
                justifyContent="space-between"
                alignItems="center"
              >
                <s-stack direction="block" gap="none">
                  <s-text fontWeight="semibold">
                    {queue.pendingNew} new order(s) waiting confirmation
                  </s-text>
                  <s-text color="subdued" fontSize="small">
                    Call or message via WhatsApp to confirm
                  </s-text>
                </s-stack>
                <s-button variant="secondary" href="/app/orders?status=new">
                  Confirm
                </s-button>
              </s-stack>
            </s-box>

            <s-box padding="small-100" border="base" borderRadius="base">
              <s-stack
                direction="inline"
                justifyContent="space-between"
                alignItems="center"
              >
                <s-stack direction="block" gap="none">
                  <s-text fontWeight="semibold">
                    {queue.readyToUpload} confirmed order(s) ready to upload
                  </s-text>
                  <s-text color="subdued" fontSize="small">
                    Push in bulk directly to your carrier
                  </s-text>
                </s-stack>
                <s-button
                  variant={queue.readyToUpload > 0 ? "primary" : "secondary"}
                  href="/app/orders?status=confirmed"
                >
                  Upload
                </s-button>
              </s-stack>
            </s-box>

            <s-box padding="small-100" border="base" borderRadius="base">
              <s-stack
                direction="inline"
                justifyContent="space-between"
                alignItems="center"
              >
                <s-stack direction="block" gap="none">
                  <s-text fontWeight="semibold">
                    {queue.unprintedLabels} shipment(s) with unprinted labels
                  </s-text>
                  <s-text color="subdued" fontSize="small">
                    Select and print combined PDF bordereaux
                  </s-text>
                </s-stack>
                <s-button
                  variant="secondary"
                  href="/app/orders?status=upload_to_delivery"
                >
                  Print labels
                </s-button>
              </s-stack>
            </s-box>
          </s-stack>
        </s-section>

        <s-section heading="Logistics & Protection">
          <s-stack direction="block" gap="small">
            <s-box padding="small-100" border="base" borderRadius="base">
              <s-stack
                direction="inline"
                justifyContent="space-between"
                alignItems="center"
              >
                <s-stack direction="block" gap="none">
                  <s-stack direction="inline" gap="small-200" alignItems="center">
                    <s-text fontWeight="semibold">
                      {carrier ? carrier.name : "No delivery company connected"}
                    </s-text>
                    <s-badge
                      tone={
                        carrier?.status === "connected"
                          ? "success"
                          : carrier
                            ? "critical"
                            : "warning"
                      }
                    >
                      {carrier?.status === "connected"
                        ? "Connected"
                        : carrier
                          ? "Token issue"
                          : "Not connected"}
                    </s-badge>
                  </s-stack>
                  <s-text color="subdued" fontSize="small">
                    {carrier
                      ? `${carrier.summary.wilayas} wilayas · ${carrier.summary.communes} communes · ${carrier.summary.deskCommunes} stop desks`
                      : "Connect DHD, Anderson, Kazitour or any Ecotrack carrier"}
                  </s-text>
                </s-stack>
                <s-button variant="secondary" href="/app/shipping">
                  Manage
                </s-button>
              </s-stack>
            </s-box>

            <s-box padding="small-100" border="base" borderRadius="base">
              <s-stack
                direction="inline"
                justifyContent="space-between"
                alignItems="center"
              >
                <s-stack direction="block" gap="none">
                  <s-stack direction="inline" gap="small-200" alignItems="center">
                    <s-text fontWeight="semibold">Marketing Pixels &amp; CAPI</s-text>
                    <s-badge tone={pixelCount > 0 ? "success" : "neutral"}>
                      {pixelCount > 0 ? `${pixelCount} active` : "Not set"}
                    </s-badge>
                  </s-stack>
                  <s-text color="subdued" fontSize="small">
                    Meta Pixel + CAPI, TikTok Events API &amp; Snapchat with
                    event deduplication
                  </s-text>
                </s-stack>
                <s-button variant="secondary" href="/app/pixels">
                  Configure
                </s-button>
              </s-stack>
            </s-box>

            <s-box padding="small-100" border="base" borderRadius="base">
              <s-stack
                direction="inline"
                justifyContent="space-between"
                alignItems="center"
              >
                <s-stack direction="block" gap="none">
                  <s-stack direction="inline" gap="small-200" alignItems="center">
                    <s-text fontWeight="semibold">Anti-fraud shield</s-text>
                    <s-badge tone="success">Active</s-badge>
                  </s-stack>
                  <s-text color="subdued" fontSize="small">
                    {blockedCount} blocked phone/IP rule(s) · 10-min duplicate
                    guard &amp; rate limiting on
                  </s-text>
                </s-stack>
                <s-button variant="secondary" href="/app/blocked">
                  Manage
                </s-button>
              </s-stack>
            </s-box>
          </s-stack>
        </s-section>
      </s-grid>

      <s-section heading="Recent COD orders">
        {recentOrders.length === 0 ? (
          <s-empty-state heading="No COD orders yet">
            <s-paragraph>
              Once customers submit orders through your product page COD form,
              they will appear here and sync with Shopify automatically.
            </s-paragraph>
            <s-button
              slot="primary-action"
              variant="primary"
              href={`/app/templates/${defaultTemplateId}`}
            >
              Preview your COD form
            </s-button>
          </s-empty-state>
        ) : (
          <>
            <s-table>
              <s-table-header-row slot="header">
                <s-table-header>Order</s-table-header>
                <s-table-header>Customer</s-table-header>
                <s-table-header>Wilaya</s-table-header>
                <s-table-header>Product</s-table-header>
                <s-table-header>Status</s-table-header>
                <s-table-header format="numeric">Total</s-table-header>
              </s-table-header-row>
              <s-table-body>
                {recentOrders.map((order) => {
                  const statusMeta = ORDER_STATUS_MAP[order.status] || {
                    label: order.status,
                    tone: "neutral",
                  };
                  const carrierMeta = formatCarrierStatus(order.carrierStatus);
                  return (
                    <s-table-row key={order.id}>
                      <s-table-cell>
                        <s-stack direction="block" gap="none">
                          <s-text fontWeight="semibold">{order.orderName}</s-text>
                          <s-text color="subdued" fontSize="small">
                            {order.createdAt}
                          </s-text>
                        </s-stack>
                      </s-table-cell>
                      <s-table-cell>
                        <s-stack direction="block" gap="none">
                          <s-text>{order.customerName}</s-text>
                          <s-text color="subdued" fontSize="small">
                            {order.phone}
                          </s-text>
                        </s-stack>
                      </s-table-cell>
                      <s-table-cell>
                        <s-stack direction="block" gap="none">
                          <s-text>
                            {order.wilayaCode} - {order.wilayaName}
                          </s-text>
                          <s-text color="subdued" fontSize="small">
                            {DELIVERY_TYPE_LABELS[order.deliveryType] ||
                              order.deliveryType}
                          </s-text>
                        </s-stack>
                      </s-table-cell>
                      <s-table-cell>
                        {order.productTitle} ×{order.quantity}
                      </s-table-cell>
                      <s-table-cell>
                        <s-stack direction="inline" gap="small-200">
                          <s-badge tone={statusMeta.tone}>
                            {statusMeta.label}
                          </s-badge>
                          {carrierMeta && (
                            <s-badge tone={carrierMeta.tone}>
                              {carrierMeta.label}
                            </s-badge>
                          )}
                        </s-stack>
                      </s-table-cell>
                      <s-table-cell>
                        <s-text fontWeight="semibold">
                          {formatMoney(order.total, currencyCode)}
                        </s-text>
                      </s-table-cell>
                    </s-table-row>
                  );
                })}
              </s-table-body>
            </s-table>
            <s-box paddingBlockStart="base">
              <s-button variant="secondary" href="/app/orders">
                View all orders
              </s-button>
            </s-box>
          </>
        )}
      </s-section>
    </s-page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => boundary.headers(headersArgs);

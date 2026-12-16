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
import { Icon, SectionHeader, Segmented, StatCard, Tile } from "../components/ui";
import { MobileOrderList } from "../components/orders/MobileOrderList";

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

  const ranges = [
    { value: "today", label: "Today" },
    { value: "7d", label: "Last 7 days" },
    { value: "30d", label: "Last 30 days" },
    { value: "all", label: "All time" },
  ];
  const carrierBadge = (
    <s-badge
      tone={carrier?.status === "connected" ? "success" : carrier ? "critical" : "warning"}
    >
      {carrier?.status === "connected" ? "Connected" : carrier ? "Token issue" : "Not connected"}
    </s-badge>
  );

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
        <s-section>
          <SectionHeader
            icon="list"
            tone="blue"
            title="Setup guide"
            badge={
              <s-badge tone={onboarding.completed === onboarding.total ? "success" : "info"}>
                {onboarding.completed} of {onboarding.total} completed
              </s-badge>
            }
            subtitle="Follow these steps to start receiving COD orders and syncing with your delivery company."
            actions={
              <s-button variant="tertiary" onClick={() => setHideGuide(true)}>
                Dismiss
              </s-button>
            }
          />
          <div className="ct-progress" aria-label={`${progressPct}% completed`} style={{ marginBottom: 14 }}>
            <span style={{ width: `${progressPct}%` }} />
          </div>
          <div className="ct-list">
            {onboarding.steps.map((step, index) => (
              <Tile
                key={step.id}
                done={step.done}
                picture={
                  step.done ? (
                    <Icon name="check" />
                  ) : (
                    <span style={{ fontWeight: 700, fontSize: 14 }}>{index + 1}</span>
                  )
                }
                tone={step.done ? "green" : "gray"}
                title={step.title}
                badge={step.done ? <s-badge tone="success">Done</s-badge> : null}
                subtitle={step.description}
                actions={
                  step.external ? (
                    <s-button
                      variant={step.done ? "secondary" : "primary"}
                      href={themeEditorUrl}
                      target="_blank"
                    >
                      {step.cta}
                    </s-button>
                  ) : (
                    <s-button variant={step.done ? "secondary" : "primary"} href={step.href}>
                      {step.cta}
                    </s-button>
                  )
                }
              />
            ))}
          </div>
        </s-section>
      )}

      <s-section>
        <SectionHeader
          icon="chart"
          tone="green"
          title="COD performance"
          subtitle="Orders placed through your COD form and what happened to them."
          actions={
            hideGuide ? (
              <s-button variant="tertiary" onClick={() => setHideGuide(false)}>
                Show setup guide
              </s-button>
            ) : null
          }
        />
        <div style={{ marginBottom: 16 }}>
          <Segmented label="Period" options={ranges} value={activeRange} onChange={setRange} />
        </div>
        <div className="ct-stats" style={{ opacity: pendingRange ? 0.6 : 1, transition: "opacity .15s" }}>
          <StatCard
            icon="package"
            tone="blue"
            label="COD orders"
            value={String(kpis.totalOrders)}
            subtext={`${kpis.confirmedCount} confirmed or shipped`}
          />
          <StatCard
            icon="money"
            tone="green"
            label="Gross COD revenue"
            value={formatMoney(kpis.revenue, currencyCode)}
            subtext="Products only · no shipping, no cancelled orders"
          />
          <StatCard
            icon="check"
            tone="purple"
            label="Confirmation rate"
            value={`${kpis.confirmationRate}%`}
            subtext={`${kpis.confirmedCount} of ${kpis.totalOrders} orders`}
            status={kpis.confirmationRate >= 60 ? "success" : undefined}
          />
          <StatCard
            icon="truck"
            tone="orange"
            label="Delivery success"
            value={kpis.shippedCount ? `${kpis.deliveryRate}%` : "—"}
            subtext={
              kpis.shippedCount
                ? `${kpis.deliveredCount} delivered · ${kpis.rtoRate}% RTO`
                : "No shipped parcels yet"
            }
            status={kpis.shippedCount ? (kpis.rtoRate > 30 ? "critical" : "success") : undefined}
          />
        </div>
      </s-section>

      <div className="ct-grid-2">
        <s-section>
          <SectionHeader
            icon="zap"
            tone="orange"
            title="Action queue"
            subtitle="What needs you today."
          />
          <div className="ct-list">
            <Tile
              icon="phone"
              tone="blue"
              title={`${queue.pendingNew} new order(s) waiting confirmation`}
              subtitle="Call or message via WhatsApp to confirm"
              actions={
                <s-button variant="secondary" href="/app/orders?status=new">
                  Confirm
                </s-button>
              }
            />
            <Tile
              icon="upload"
              tone="green"
              title={`${queue.readyToUpload} confirmed order(s) ready to upload`}
              subtitle="Push in bulk directly to your carrier"
              actions={
                <s-button
                  variant={queue.readyToUpload > 0 ? "primary" : "secondary"}
                  href="/app/orders?status=confirmed"
                >
                  Upload
                </s-button>
              }
            />
            <Tile
              icon="printer"
              tone="purple"
              title={`${queue.unprintedLabels} shipment(s) with unprinted labels`}
              subtitle="Select and print combined PDF bordereaux"
              actions={
                <s-button variant="secondary" href="/app/orders?status=upload_to_delivery">
                  Print labels
                </s-button>
              }
            />
          </div>
        </s-section>

        <s-section>
          <SectionHeader
            icon="shield"
            tone="teal"
            title="Logistics & protection"
            subtitle="Your delivery company, tracking pixels and fraud guard."
          />
          <div className="ct-list">
            <Tile
              icon="truck"
              tone="orange"
              title={carrier ? carrier.name : "No delivery company connected"}
              badge={carrierBadge}
              subtitle={
                carrier
                  ? `${carrier.summary.wilayas} wilayas · ${carrier.summary.communes} communes · ${carrier.summary.deskCommunes} stop desks`
                  : "Connect DHD, Anderson, Kazitour or any Ecotrack carrier"
              }
              actions={
                <s-button variant="secondary" href="/app/shipping">
                  Manage
                </s-button>
              }
            />
            <Tile
              icon="target"
              tone="pink"
              title="Marketing Pixels & CAPI"
              badge={
                <s-badge tone={pixelCount > 0 ? "success" : "neutral"}>
                  {pixelCount > 0 ? `${pixelCount} active` : "Not set"}
                </s-badge>
              }
              subtitle="Meta Pixel + CAPI, TikTok Events API & Snapchat with event deduplication"
              actions={
                <s-button variant="secondary" href="/app/pixels">
                  Configure
                </s-button>
              }
            />
            <Tile
              icon="ban"
              tone="red"
              title="Anti-fraud shield"
              badge={<s-badge tone="success">Active</s-badge>}
              subtitle={`${blockedCount} blocked phone/IP rule(s) · 10-min duplicate guard & rate limiting on`}
              actions={
                <s-button variant="secondary" href="/app/blocked">
                  Manage
                </s-button>
              }
            />
          </div>
        </s-section>
      </div>

      <s-section>
        <SectionHeader
          icon="package"
          tone="blue"
          title="Recent COD orders"
          subtitle="The latest orders from your form."
          actions={
            recentOrders.length > 0 ? (
              <s-button variant="secondary" href="/app/orders">
                View all orders
              </s-button>
            ) : null
          }
        />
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
            <div className="cod-orders-desktop">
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
            </div>
            <MobileOrderList orders={recentOrders} page={1} totalPages={1} onPage={() => {}} />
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

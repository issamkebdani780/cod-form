/* eslint-disable react/prop-types */
import { Link, useLocation } from "react-router";
import {
  ORDER_STATUS_MAP,
  formatCarrierStatus,
  telHrefFor,
} from "../../lib/orders";

// Below this width the Orders page shows this list instead of the table.
// Kept in one place so the table and the list never show together.
const PHONE_MAX_WIDTH = 750;

const STYLES = `
.cod-orders-mobile { display: none; }
@media (max-width: ${PHONE_MAX_WIDTH}px) {
  .cod-orders-desktop { display: none; }
  .cod-orders-mobile { display: block; }
}
.cod-m-list {
  list-style: none;
  margin: 0;
  padding: 0;
  background: #fff;
  border: 1px solid #e3e3e3;
  border-radius: 12px;
  overflow: hidden;
}
.cod-m-row {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 12px;
  border-top: 1px solid #ebebeb;
}
.cod-m-row:first-child { border-top: 0; }
.cod-m-row:active { background: #f7f7f7; }
.cod-m-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
  color: inherit;
  text-decoration: none;
  -webkit-tap-highlight-color: transparent;
}
.cod-m-top {
  display: flex;
  align-items: baseline;
  gap: 8px;
}
.cod-m-name {
  flex: 1;
  min-width: 0;
  font-size: 14px;
  font-weight: 650;
  color: #303030;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cod-m-num {
  flex-shrink: 0;
  font-size: 12px;
  color: #616161;
}
.cod-m-product {
  font-size: 13px;
  color: #303030;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.cod-m-variant { color: #616161; }
.cod-m-badges {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}
.cod-m-call {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 44px;
  height: 44px;
  border-radius: 50%;
  color: #047857;
  background: #ecfdf5;
  border: 1px solid #a7f3d0;
  -webkit-tap-highlight-color: transparent;
}
.cod-m-call:active { background: #d1fae5; }
.cod-m-call svg { width: 20px; height: 20px; }
.cod-m-pager {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 12px;
  font-size: 13px;
  color: #616161;
}
`;

export function PhoneIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.8 19.8 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.8 19.8 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.13.96.36 1.9.7 2.81a2 2 0 0 1-.45 2.11L8.1 9.9a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.9.34 1.85.57 2.81.7A2 2 0 0 1 22 16.92z" />
    </svg>
  );
}

function MobileOrderRow({ order, listSearch }) {
  const statusMeta = ORDER_STATUS_MAP[order.status] || {
    label: order.status,
    tone: "neutral",
  };
  const carrierMeta = order.trackingNumber
    ? formatCarrierStatus(order.carrierStatus)
    : null;
  const telHref = telHrefFor(order.phone);

  return (
    <li className="cod-m-row">
      <Link
        to={`/app/orders/${order.id}`}
        state={{ listSearch }}
        className="cod-m-main"
      >
        <span className="cod-m-top">
          <span className="cod-m-name">{order.customerName || "—"}</span>
          <span className="cod-m-num">{order.orderName}</span>
        </span>
        <span className="cod-m-product">
          {order.productTitle} ×{order.quantity}
          {order.variantTitle && (
            <span className="cod-m-variant"> · {order.variantTitle}</span>
          )}
        </span>
        <span className="cod-m-badges">
          <s-badge tone={statusMeta.tone}>{statusMeta.label}</s-badge>
          {carrierMeta && (
            <s-badge tone={carrierMeta.tone}>{carrierMeta.label}</s-badge>
          )}
        </span>
      </Link>
      {telHref && (
        <a
          className="cod-m-call"
          href={telHref}
          target="_top"
          aria-label={`Call ${order.customerName} (${order.phone})`}
        >
          <PhoneIcon />
        </a>
      )}
    </li>
  );
}

/** The Orders list on phones: one compact row per order. */
export function MobileOrderList({ orders, page, totalPages, onPage }) {
  // the order page's back link returns to this same filtered page
  const { search } = useLocation();
  return (
    <div className="cod-orders-mobile">
      <style>{STYLES}</style>
      <ul className="cod-m-list">
        {orders.map((order) => (
          <MobileOrderRow key={order.id} order={order} listSearch={search} />
        ))}
      </ul>
      {totalPages > 1 && (
        <div className="cod-m-pager">
          <s-button
            variant="secondary"
            disabled={page <= 1 || undefined}
            onClick={() => onPage(page - 1)}
          >
            Previous
          </s-button>
          <span>
            Page {page} of {totalPages}
          </span>
          <s-button
            variant="secondary"
            disabled={page >= totalPages || undefined}
            onClick={() => onPage(page + 1)}
          >
            Next
          </s-button>
        </div>
      )}
    </div>
  );
}

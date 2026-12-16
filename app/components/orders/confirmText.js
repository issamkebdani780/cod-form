import { ABANDONED_STATUS } from "../../lib/orders";

// The confirmation window of the Orders list and of the order page.
export function confirmTitle(type, order) {
  if (type === "block") return "Block customer phone?";
  if (type === "recover") return "Create this order?";
  return order?.status === ABANDONED_STATUS
    ? "Delete abandoned order?"
    : "Delete COD order?";
}

export function confirmMessage(type, order) {
  if (!order) return "";
  if (type === "block") {
    return `Block ${order.phone} (${order.customerName || "this customer"}) from placing future COD orders?`;
  }
  if (type === "recover") {
    return `Create the order of ${order.customerName || order.phone} in Shopify with what they chose (${order.productTitle} ×${order.quantity}), at today's prices? Do it once they have confirmed on the phone.`;
  }
  return order.status === ABANDONED_STATUS
    ? `Delete the abandoned order of ${order.customerName || order.phone}? This action cannot be undone.`
    : `Delete ${order.orderName} from the app and remove it in Shopify? This action cannot be undone.`;
}

export function confirmLabel(type) {
  if (type === "block") return "Block phone";
  if (type === "recover") return "Create order";
  return "Delete order";
}

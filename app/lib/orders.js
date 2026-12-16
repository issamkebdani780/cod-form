// Order statuses and carrier (Ecotrack) status knowledge, shared by the server
// and the admin UI. Keep this file free of server-only imports.

/** @typedef {"info" | "success" | "warning" | "critical" | "caution" | "neutral"} BadgeTone */

/** @type {{ value: string, label: string, tone: BadgeTone }[]} */
export const ORDER_STATUSES = [
  { value: "new", label: "New", tone: "info" },
  { value: "confirmed", label: "Confirmed", tone: "success" },
  { value: "no_answer", label: "No answer", tone: "warning" },
  { value: "cancelled", label: "Cancelled", tone: "critical" },
  { value: "upload_to_delivery", label: "Upload to delivery", tone: "info" },
  { value: "abandoned", label: "Abandoned", tone: "neutral" },
];

// The customer typed their phone number in the form but did not order: no
// Shopify order exists yet. Kept out of "All", the stats and the carrier; the
// merchant can call them and create the order (or delete it).
export const ABANDONED_STATUS = "abandoned";

export const ORDER_STATUS_MAP = Object.fromEntries(
  ORDER_STATUSES.map((s) => [s.value, s]),
);

export const VALID_ORDER_STATUSES = ORDER_STATUSES.map((s) => s.value);

// customers/redact (GDPR) replaces the buyer's name with this; such an order
// must never get its personal data back from the delivery company's sync
export const REDACTED_CUSTOMER_NAME = "Redacted";
export const REDACTED_PHONE = "0000000000";

// statuses the merchant can pick by hand (upload_to_delivery is reached by
// uploading the order, and only from "confirmed")
export const MANUAL_ORDER_STATUSES = ["new", "confirmed", "no_answer", "cancelled"];

export const DELIVERY_TYPE_LABELS = {
  home: "Home delivery",
  desk: "Stop desk",
};

// "payé_et_archivé" -> "paye_et_archive". Carrier statuses are always stored
// in this form so that database filters (notIn) match.
export function normalizeStatusKey(raw) {
  return String(raw || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\s-]+/g, "_");
}

// label, badge tone and the Shopify fulfillment event it corresponds to
// (null = no event). Keys are normalized Ecotrack statuses.
/** @type {Record<string, { label: string, tone: BadgeTone, event: string | null }>} */
const CARRIER_STATUSES = {
  en_preparation: { label: "En préparation", tone: "info", event: "CONFIRMED" },
  en_preparation_stock: { label: "En préparation (stock)", tone: "info", event: "CONFIRMED" },
  prete_a_expedier: { label: "Prêt à expédier", tone: "info", event: "CONFIRMED" },
  expedie: { label: "Expédié", tone: "info", event: "IN_TRANSIT" },
  en_ramassage: { label: "En ramassage", tone: "info", event: "IN_TRANSIT" },
  vers_hub: { label: "Vers hub", tone: "info", event: "IN_TRANSIT" },
  en_hub: { label: "En hub", tone: "info", event: "IN_TRANSIT" },
  vers_wilaya: { label: "Vers wilaya", tone: "info", event: "IN_TRANSIT" },
  en_livraison: { label: "En livraison", tone: "warning", event: "OUT_FOR_DELIVERY" },
  suspendu: { label: "Suspendu", tone: "caution", event: "DELAYED" },
  livre_non_encaisse: { label: "Livré non encaissé", tone: "success", event: "DELIVERED" },
  livre: { label: "Livré", tone: "success", event: "DELIVERED" },
  livree: { label: "Livré", tone: "success", event: "DELIVERED" },
  encaisse: { label: "Encaissé", tone: "success", event: "DELIVERED" },
  encaisse_non_paye: { label: "Encaissé non payé", tone: "success", event: "DELIVERED" },
  paiements_prets: { label: "Paiement prêt", tone: "success", event: "DELIVERED" },
  paye: { label: "Payé", tone: "success", event: "DELIVERED" },
  paye_et_archive: { label: "Payé et archivé", tone: "success", event: "DELIVERED" },
  retour_demande: { label: "Retour demandé", tone: "warning", event: "FAILURE" },
  retour_chez_livreur: { label: "Retour chez livreur", tone: "critical", event: "FAILURE" },
  retour_en_traitement: { label: "Retour en traitement", tone: "critical", event: "FAILURE" },
  retour_transit_entrepot: { label: "Retour vers entrepôt", tone: "critical", event: "FAILURE" },
  retour: { label: "Retour", tone: "critical", event: "FAILURE" },
  retourne: { label: "Retourné", tone: "critical", event: "FAILURE" },
  retour_recu: { label: "Retour reçu", tone: "critical", event: "FAILURE" },
  retour_archive: { label: "Retour archivé", tone: "critical", event: "FAILURE" },
  annule: { label: "Annulé", tone: "critical", event: "FAILURE" },
  supprime: { label: "Supprimé", tone: "neutral", event: null },
};

// no more changes expected from the carrier: these are not synced again
export const FINAL_CARRIER_STATUSES = [
  "paye",
  "paye_et_archive",
  "retour_recu",
  "retour_archive",
  "annule",
  "supprime",
];

/** @returns {{ label: string, tone: BadgeTone } | null} */
export function formatCarrierStatus(raw) {
  const key = normalizeStatusKey(raw);
  if (!key) return null;
  const known = CARRIER_STATUSES[key];
  return known
    ? { label: known.label, tone: known.tone }
    : { label: String(raw).trim(), tone: "neutral" };
}

// Delivery-status filter of the Orders page. Keys are the normalized statuses
// of /api/v1/get/orders/status (and "expedie", set by us after shipping).
export const CARRIER_STATUS_GROUPS = [
  {
    value: "preparing",
    label: "Waiting / preparing",
    statuses: ["prete_a_expedier", "en_preparation", "en_preparation_stock", "en_ramassage"],
  },
  {
    value: "transit",
    label: "In transit",
    statuses: ["expedie", "vers_hub", "en_hub", "vers_wilaya"],
  },
  { value: "out_for_delivery", label: "Out for delivery", statuses: ["en_livraison"] },
  { value: "suspended", label: "Suspended", statuses: ["suspendu"] },
  {
    value: "delivered",
    label: "Delivered / paid",
    statuses: [
      "livre", "livree", "livre_non_encaisse", "encaisse", "encaisse_non_paye",
      "paiements_prets", "paye", "paye_et_archive",
    ],
  },
  {
    value: "returns",
    label: "Returns",
    statuses: [
      "retour_demande", "retour_chez_livreur", "retour_en_traitement",
      "retour_transit_entrepot", "retour", "retourne", "retour_recu", "retour_archive",
    ],
  },
  { value: "cancelled", label: "Cancelled", statuses: ["annule", "supprime"] },
];

export function carrierStatusesOfGroup(group) {
  return CARRIER_STATUS_GROUPS.find((g) => g.value === group)?.statuses || null;
}

// Ecotrack accepts a return request only while the parcel is on its way
// (/ask/for/order/return), and a return can be confirmed once it is coming back.
export function canAskCarrierReturn(rawStatus) {
  const key = normalizeStatusKey(rawStatus);
  return ["expedie", "vers_hub", "en_hub", "vers_wilaya", "en_livraison", "suspendu"].includes(key);
}

export function canConfirmCarrierReturn(rawStatus) {
  const key = normalizeStatusKey(rawStatus);
  return key.startsWith("retour") && key !== "retour_recu" && key !== "retour_archive";
}

export function shopifyEventForCarrierStatus(raw) {
  return CARRIER_STATUSES[normalizeStatusKey(raw)]?.event ?? null;
}

// events of /get/tracking/info, shown in the order's tracking history
const TRACKING_EVENTS = {
  order_information_received_by_carrier: "Commande reçue par le transporteur",
  notification_on_order: "Notification sur la commande",
  picked: "Colis ramassé",
  accepted_by_carrier: "Accepté par le transporteur",
  dispatched_to_driver: "Remis au livreur",
  attempt_delivery: "Tentative de livraison",
  livred: "Livré",
  delivered: "Livré",
  return_asked: "Retour demandé",
  return_in_transit: "Retour en transit",
  return_received: "Retour reçu",
  encaissed: "Encaissé",
  payed: "Payé",
};

export function formatTrackingEvent(code) {
  const key = normalizeStatusKey(code);
  return TRACKING_EVENTS[key] || formatCarrierStatus(code)?.label || code;
}

export function extractOrderOffers(attributionRaw) {
  if (!attributionRaw) return null;
  try {
    const parsed =
      typeof attributionRaw === "string"
        ? JSON.parse(attributionRaw)
        : attributionRaw;
    const o = parsed?.offers;
    if (!o || typeof o !== "object") return null;
    return {
      tierTitle: String(o.tierTitle || "").trim(),
      tierQuantity: Number(o.tierQuantity) || 0,
      tierDiscount: Math.max(0, Math.round(Number(o.tierDiscount) || 0)),
      tierFreeShipping: Boolean(o.tierFreeShipping),
      promoCode: String(o.promoCode || "").trim(),
      promoType: String(o.promoType || "").trim(),
      promoValue: Math.max(0, Number(o.promoValue) || 0),
      promoDiscount: Math.max(0, Math.round(Number(o.promoDiscount) || 0)),
      promoFreeShipping: Boolean(o.promoFreeShipping),
      upsellDiscount: Math.max(0, Math.round(Number(o.upsellDiscount) || 0)),
      // the upsell line's unit price (orders since it was recorded), else null
      upsellPrice:
        Number.isFinite(Number(o.upsellPrice)) && o.upsellPrice !== null && o.upsellPrice !== undefined
          ? Number(o.upsellPrice)
          : null,
      // the offer discount (bundle + promo code) on one unit of the main
      // product (orders since it was recorded), else null
      mainUnitDiscount:
        Number.isFinite(Number(o.mainUnitDiscount)) &&
        o.mainUnitDiscount !== null &&
        o.mainUnitDiscount !== undefined
          ? Math.max(0, Number(o.mainUnitDiscount))
          : null,
    };
  } catch {
    return null;
  }
}

// ---- Display helpers shared by the Orders list and the order page ----

export function formatAlgiersDate(date) {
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

export function formatMoney(amount, currency) {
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

export function telHrefFor(phone) {
  const cleaned = String(phone || "").replace(/[^\d+]/g, "");
  return cleaned ? `tel:${cleaned}` : "";
}

export function formatPromoBenefit(offerMeta, currencyCode) {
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

// colours of the status picker, per order status
export const STATUS_SELECT_STYLES = {
  new: { background: "#eff6ff", borderColor: "#bfdbfe", color: "#1d4ed8" },
  confirmed: { background: "#ecfdf5", borderColor: "#a7f3d0", color: "#047857" },
  no_answer: { background: "#fffbeb", borderColor: "#fde68a", color: "#b45309" },
  cancelled: { background: "#fef2f2", borderColor: "#fecaca", color: "#b91c1c" },
};

/**
 * The fields of a CodOrder row that the admin UI shows, ready to send to the
 * browser. `wilayaNames` maps a wilaya code to its name (for old orders).
 */
export function toOrderView(o, wilayaNames = {}) {
  return {
    id: o.id,
    orderName:
      o.orderName || (o.status === ABANDONED_STATUS ? "Abandoned cart" : ""),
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
  };
}

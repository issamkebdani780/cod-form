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
];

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
    };
  } catch {
    return null;
  }
}

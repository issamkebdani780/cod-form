// What a Google Sheet column can hold, and how an order fills it. Shared by the
// Google Sheets page (the column editor) and the export (googleSheets.server).
// Keep this file free of server-only imports.
import { ORDER_STATUS_MAP, formatCarrierStatus } from "./orders";

/** The two sheets a merchant can link. */
export const SHEET_KINDS = ["placed", "abandoned"];

export const SHEET_KIND_LABELS = {
  placed: "Placed orders",
  abandoned: "Abandoned orders",
};

// A new spreadsheet has 26 columns (A to Z)
export const MAX_SHEET_COLUMNS = 26;

export const SHEET_FIELD_GROUPS = [
  { id: "order", label: "Order" },
  { id: "customer", label: "Customer" },
  { id: "delivery", label: "Delivery" },
  { id: "product", label: "Product" },
  { id: "price", label: "Price & offers" },
  { id: "form", label: "Form fields" },
];

/** @type {{ key: string, label: string, group: string, hint?: string }[]} */
export const SHEET_FIELDS = [
  { key: "empty", label: "Empty column", group: "order", hint: "Left blank, for your own notes" },
  { key: "date", label: "Date & time", group: "order" },
  { key: "order_number", label: "Order number", group: "order" },
  { key: "status", label: "Status", group: "order", hint: "Updated when it changes" },
  { key: "shopify_id", label: "Shopify order ID", group: "order" },
  { key: "source_url", label: "Page URL", group: "order" },
  { key: "full_name", label: "Full name", group: "customer" },
  { key: "first_name", label: "First name", group: "customer" },
  { key: "last_name", label: "Last name", group: "customer" },
  { key: "phone", label: "Phone", group: "customer", hint: "0550 12 34 56 as typed" },
  { key: "phone_intl", label: "Phone (+213)", group: "customer" },
  { key: "wilaya", label: "Wilaya", group: "delivery", hint: "16 - Alger" },
  { key: "wilaya_name", label: "Wilaya name", group: "delivery" },
  { key: "wilaya_code", label: "Wilaya code", group: "delivery" },
  { key: "commune", label: "Commune", group: "delivery" },
  { key: "address", label: "Address", group: "delivery" },
  { key: "delivery_type", label: "Delivery method", group: "delivery" },
  { key: "tracking", label: "Tracking number", group: "delivery" },
  { key: "carrier_status", label: "Delivery status", group: "delivery", hint: "From the delivery company" },
  { key: "carrier", label: "Delivery company", group: "delivery" },
  { key: "product", label: "Product", group: "product" },
  { key: "variant", label: "Variant", group: "product" },
  { key: "product_variant", label: "Product + variant", group: "product" },
  { key: "quantity", label: "Quantity", group: "product" },
  { key: "upsell", label: "Upsell", group: "product" },
  { key: "product_id", label: "Product ID", group: "product" },
  { key: "variant_id", label: "Variant ID", group: "product" },
  { key: "products_total", label: "Products total", group: "price", hint: "Total without delivery" },
  { key: "shipping", label: "Delivery price", group: "price" },
  { key: "discount", label: "Discount", group: "price" },
  { key: "total", label: "Total to collect", group: "price" },
  { key: "offer", label: "Bundle offer", group: "price" },
  { key: "promo_code", label: "Promo code", group: "price" },
  { key: "form_fields", label: "All form fields", group: "form", hint: "Your extra fields, one per line" },
];

const FIELD_MAP = Object.fromEntries(SHEET_FIELDS.map((f) => [f.key, f]));

// one of the merchant's own form fields: "field:<its label>"
const FORM_FIELD_PREFIX = "field:";
export const formFieldKey = (label) => `${FORM_FIELD_PREFIX}${String(label || "").trim()}`;
const formFieldLabel = (key) => key.slice(FORM_FIELD_PREFIX.length);

export const DEFAULT_SHEET_COLUMNS = {
  placed: [
    "date",
    "order_number",
    "status",
    "full_name",
    "phone",
    "wilaya",
    "commune",
    "delivery_type",
    "product",
    "variant",
    "quantity",
    "total",
  ],
  abandoned: [
    "date",
    "full_name",
    "phone",
    "wilaya",
    "commune",
    "product",
    "variant",
    "quantity",
    "total",
  ],
};

/** "A", "B", … "Z", "AA" for a 0-based column index. */
export function columnLetter(index) {
  let n = index + 1;
  let out = "";
  while (n > 0) {
    const rest = (n - 1) % 26;
    out = String.fromCharCode(65 + rest) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function isKnownField(key) {
  const k = String(key || "");
  return Boolean(FIELD_MAP[k]) || (k.startsWith(FORM_FIELD_PREFIX) && formFieldLabel(k).length > 0);
}

/** The name of a field, as shown in the column editor. */
export function fieldLabel(key) {
  const k = String(key || "");
  if (FIELD_MAP[k]) return FIELD_MAP[k].label;
  if (k.startsWith(FORM_FIELD_PREFIX)) return formFieldLabel(k);
  return "Empty column";
}

/** The column names written in row 1 (an empty column keeps its letter). */
export function headerRow(columns) {
  return columns.map((key, i) =>
    key === "empty" || !isKnownField(key) ? `Column ${columnLetter(i)}` : fieldLabel(key),
  );
}

/** A saved column list, cleaned: known fields only, at most MAX_SHEET_COLUMNS. */
export function cleanColumns(raw, kind = "placed") {
  const list = Array.isArray(raw) ? raw : null;
  if (!list || list.length === 0) return [...(DEFAULT_SHEET_COLUMNS[kind] || DEFAULT_SHEET_COLUMNS.placed)];
  return list
    .slice(0, MAX_SHEET_COLUMNS)
    .map((k) => (isKnownField(k) ? String(k).slice(0, 80) : "empty"));
}

// Other names a merchant (or another app) gives these columns: en / fr / ar.
const FIELD_ALIASES = {
  date: ["date", "date time", "datetime", "date et heure", "created at", "order date", "time", "التاريخ"],
  order_number: ["order", "order number", "order no", "order name", "order id", "commande", "numero de commande", "n commande", "رقم الطلب"],
  status: ["status", "order status", "statut", "etat", "الحالة"],
  full_name: ["name", "full name", "customer", "customer name", "client", "nom", "nom complet", "nom et prenom", "الاسم", "الاسم الكامل"],
  first_name: ["first name", "prenom"],
  last_name: ["last name", "nom de famille"],
  phone: ["phone", "phone number", "telephone", "tel", "mobile", "numero", "numero de telephone", "الهاتف", "رقم الهاتف"],
  wilaya: ["wilaya", "province", "state", "region", "الولاية"],
  commune: ["commune", "city", "ville", "البلدية"],
  address: ["address", "adresse", "العنوان"],
  delivery_type: ["delivery", "delivery method", "delivery type", "shipping method", "livraison", "type de livraison", "mode de livraison", "التوصيل"],
  tracking: ["tracking", "tracking number", "tracking code", "suivi"],
  product: ["product", "product title", "product name", "produit", "nom du produit", "المنتج"],
  variant: ["variant", "variant title", "variante", "option"],
  quantity: ["quantity", "qty", "quantite", "qte", "الكمية"],
  shipping: ["shipping", "shipping price", "shipping fee", "shipping cost", "delivery price", "delivery fee", "frais de livraison", "سعر التوصيل"],
  discount: ["discount", "remise", "reduction", "التخفيض"],
  total: ["total", "total price", "total amount", "amount", "price", "prix", "prix total", "montant", "المجموع", "السعر"],
  products_total: ["subtotal", "sous total"],
  promo_code: ["promo code", "coupon", "discount code", "code promo"],
  offer: ["offer", "bundle", "offre"],
};

// "Téléphone :" -> "telephone"
const headerKey = (text) =>
  String(text || "")
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();

/**
 * Matches the names in row 1 of an existing tab to our fields. A name we
 * don't know is an empty column (left to the merchant). Each field once.
 * `formFields` = the labels of the merchant's own form fields.
 */
export function guessColumns(headers, formFields = []) {
  const names = new Map();
  const add = (name, key) => {
    const k = headerKey(name);
    if (k && !names.has(k)) names.set(k, key);
  };
  SHEET_FIELDS.forEach((f) => f.key !== "empty" && add(f.label, f.key));
  formFields.forEach((label) => add(label, formFieldKey(label)));
  Object.entries(FIELD_ALIASES).forEach(([key, list]) => FIELD_MAP[key] && list.forEach((n) => add(n, key)));

  const used = new Set();
  return (Array.isArray(headers) ? headers : []).slice(0, MAX_SHEET_COLUMNS).map((name) => {
    const key = names.get(headerKey(name));
    if (!key || used.has(key)) return "empty";
    used.add(key);
    return key;
  });
}

function parseAttribution(raw) {
  try {
    return typeof raw === "string" ? JSON.parse(raw || "{}") : raw || {};
  } catch {
    return {};
  }
}

// "Pointure: 42\nCouleur: noir" -> { Pointure: "42", Couleur: "noir" }
function formFieldValues(note) {
  const out = {};
  for (const line of String(note || "").split("\n")) {
    const cut = line.indexOf(": ");
    if (cut > 0) out[line.slice(0, cut).trim()] = line.slice(cut + 2).trim();
  }
  return out;
}

/** 2026-12-16 12:44 (Algiers time). */
export function sheetDate(date) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return "";
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone: "Africa/Algiers",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day} ${parts.hour}:${parts.minute}`;
}

/**
 * The cells of one order (a CodOrder row) for these columns. Every cell is
 * text or a number; a missing value is "".
 */
export function sheetRowFor(columns, order) {
  const attr = parseAttribution(order.attribution);
  const offers = attr.offers || {};
  const name = String(order.customerName || "").trim();
  const [first, ...rest] = name.split(/\s+/);
  const phone = String(order.phone || "");
  const form = formFieldValues(order.note);
  const values = {
    empty: "",
    date: sheetDate(order.createdAt),
    order_number: order.orderName || "",
    status: ORDER_STATUS_MAP[order.status]?.label || String(order.status || ""),
    tracking: order.trackingNumber || "",
    carrier_status: formatCarrierStatus(order.carrierStatus)?.label || "",
    carrier: order.carrier || "",
    shopify_id: String(order.shopifyOrderId || "").replace(/\D/g, ""),
    source_url: attr.sourceUrl || "",
    full_name: name,
    first_name: first || "",
    last_name: rest.join(" "),
    phone,
    phone_intl: /^0\d{9}$/.test(phone) ? `+213${phone.slice(1)}` : phone,
    wilaya: order.wilayaCode
      ? `${String(order.wilayaCode).padStart(2, "0")} - ${order.wilayaName || ""}`.trim()
      : "",
    wilaya_name: order.wilayaName || "",
    wilaya_code: order.wilayaCode || "",
    commune: order.commune || "",
    address: order.address || "",
    delivery_type: order.deliveryType === "desk" ? "Stop desk" : "Home delivery",
    product: order.productTitle || "",
    variant: order.variantTitle || "",
    product_variant: [order.productTitle, order.variantTitle].filter(Boolean).join(" - "),
    quantity: Number(order.quantity) || 0,
    upsell: order.upsellTitle || "",
    product_id: attr.productId || "",
    variant_id: attr.variantId || "",
    products_total: Math.max(0, (Number(order.total) || 0) - (Number(order.shipping) || 0)),
    shipping: Number(order.shipping) || 0,
    discount: Number(order.discount) || 0,
    total: Number(order.total) || 0,
    offer: offers.tierTitle || "",
    promo_code: offers.promoCode || "",
    form_fields: String(order.note || ""),
  };
  return columns.map((key) => {
    const k = String(key || "");
    if (k.startsWith(FORM_FIELD_PREFIX)) return form[formFieldLabel(k)] ?? "";
    return values[k] ?? "";
  });
}

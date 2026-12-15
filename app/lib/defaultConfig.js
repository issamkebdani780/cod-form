// Form configuration schema (v2) + high-converting presets shared by
// the Form Builder UI, backend normalizer, and storefront renderer.

export const CUSTOM_FIELD_TYPES = [
  "text",
  "textarea",
  "number",
  "select",
  "radio",
  "checkboxes",
  "checkbox",
  "image",
];

export const MAX_CUSTOM_FIELDS = 8;

// custom field types where the customer picks from the merchant's choices
export const CHOICE_FIELD_TYPES = ["select", "radio", "checkboxes"];

export function isSafeRedirectUrl(raw) {
  const val = String(raw || "").trim();
  if (!val) return true;
  if (/^https?:\/\/\S+$/i.test(val)) return true;
  if (/^\/(?!\/)\S*$/.test(val)) return true;
  return false;
}

// wa.me only works with the international number: country code first, no
// leading 0 ("0780…" must be written "+213780…")
export function isValidWhatsappNumber(raw) {
  return /^[1-9]\d{7,14}$/.test(String(raw || "").replace(/\D/g, ""));
}

export function isCustomElement(el) {
  const id = String(el?.id || "");
  return id === "custom" || id.startsWith("custom_");
}

export function hasChoices(el) {
  return (
    Array.isArray(el?.options) &&
    el.options.some((o) => String(o ?? "").trim() !== "")
  );
}

export function thankYouPageUrlProblem(thankYou) {
  if (thankYou?.mode !== "page") return "";
  const url = String(thankYou.pageUrl || "").trim();
  if (!url) return "Enter the Thank You page URL";
  if (!isSafeRedirectUrl(url)) {
    return "URL must start with https://, http://, or /";
  }
  return "";
}

export function whatsappNumberProblem(thankYou) {
  if (thankYou?.mode !== "whatsapp") return "";
  return isValidWhatsappNumber(thankYou.whatsappNumber)
    ? ""
    : "Use the international format with country code, e.g. +213780392055";
}

// Settings that would break the storefront form. Checked by the builder page
// before saving and again by the save action. Returns a message, or "".
export function builderConfigProblem(config) {
  const urlProblem = thankYouPageUrlProblem(config?.thankYou);
  if (urlProblem) return `Thank You page: ${urlProblem}`;
  const waProblem = whatsappNumberProblem(config?.thankYou);
  if (waProblem) return `WhatsApp number: ${waProblem}`;
  const elements = Array.isArray(config?.elements) ? config.elements : [];
  const stuck = elements.find(
    (el) =>
      isCustomElement(el) &&
      el.visible &&
      el.required &&
      CHOICE_FIELD_TYPES.includes(el.type) &&
      !hasChoices(el),
  );
  if (stuck) {
    const label = String(stuck.label || "").trim() || "Custom field";
    return `"${label}" is required but has no choices. Add choices or untick "Require customer answer".`;
  }
  return "";
}

export function createCustomField(lang = "ar", existingCount = 0) {
  const labels = {
    ar: `حقل إضافي ${existingCount + 1}`,
    fr: `Champ personnalisé ${existingCount + 1}`,
    en: `Custom field ${existingCount + 1}`,
  };
  return {
    id: `custom_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    type: "text",
    label: labels[lang] || labels.en,
    placeholder: "",
    options: [],
    optionsText: "",
    required: false,
    visible: true,
  };
}

export const LANGUAGE_DEFAULTS = {
  ar: {
    title: "أكمل طلبك الآن",
    subtitle: "الدفع نقداً عند الاستلام — التوصيل متوفر لـ 58 ولاية",
    buttonText: "تأكيد الطلب الآن",
    thankYouText: "شكراً لك! تم استلام طلبك بنجاح وسنتصل بك قريباً لتأكيده.",
    trustBadges: ["الدفع عند الاستلام", "توصيل لـ 58 ولاية", "منتج مضمون"],
    fields: {
      name: { label: "الاسم الكامل", placeholder: "أدخل اسمك الكامل" },
      phone: { label: "رقم الهاتف", placeholder: "05 / 06 / 07 XX XX XX XX" },
      wilaya: { label: "الولاية", placeholder: "اختر الولاية" },
      commune: { label: "البلدية", placeholder: "اختر البلدية" },
      delivery: { label: "طريقة التوصيل", placeholder: "" },
      variant: { label: "الخيار", placeholder: "" },
      quantity: { label: "الكمية", placeholder: "" },
      custom: { label: "ملاحظة إضافية", placeholder: "" },
    },
  },
  fr: {
    title: "Commandez en 1 clic",
    subtitle: "Paiement à la livraison — Disponible dans 58 wilayas",
    buttonText: "Confirmer ma commande",
    thankYouText:
      "Merci ! Votre commande a bien été enregistrée. Nous vous contacterons très vite.",
    trustBadges: [
      "Paiement à la livraison",
      "Livraison 58 wilayas",
      "Qualité garantie",
    ],
    fields: {
      name: { label: "Nom complet", placeholder: "Entrez votre nom complet" },
      phone: { label: "Téléphone", placeholder: "05 / 06 / 07 XX XX XX XX" },
      wilaya: { label: "Wilaya", placeholder: "Choisissez votre wilaya" },
      commune: { label: "Commune", placeholder: "Choisissez votre commune" },
      delivery: { label: "Mode de livraison", placeholder: "" },
      variant: { label: "Option", placeholder: "" },
      quantity: { label: "Quantité", placeholder: "" },
      custom: { label: "Remarque supplémentaire", placeholder: "" },
    },
  },
  en: {
    title: "Complete your COD order",
    subtitle: "Pay cash on delivery — Fast shipping across 58 wilayas",
    buttonText: "Confirm Order Now",
    thankYouText:
      "Thank you! Your order has been received. We will call you shortly to confirm.",
    trustBadges: [
      "Cash on Delivery",
      "58 Wilayas Delivery",
      "Quality Guaranteed",
    ],
    fields: {
      name: { label: "Full name", placeholder: "Enter your full name" },
      phone: { label: "Phone number", placeholder: "05 / 06 / 07 XX XX XX XX" },
      wilaya: { label: "Wilaya", placeholder: "Select your wilaya" },
      commune: { label: "Commune", placeholder: "Select your commune" },
      delivery: { label: "Shipping method", placeholder: "" },
      variant: { label: "Option", placeholder: "" },
      quantity: { label: "Quantity", placeholder: "" },
      custom: { label: "Extra note", placeholder: "" },
    },
  },
};

export const DESIGN_PRESETS = [
  {
    id: "conversion",
    name: "Bold Conversion",
    description: "High-contrast emerald CTA with pulse — top performer in DZ/MENA",
    swatch: ["#ffffff", "#059669", "#111827"],
    design: {
      preset: "conversion",
      bg: "#ffffff",
      bgOpacity: 100,
      textColor: "#111827",
      mutedColor: "#6b7280",
      accentColor: "#059669",
      borderColor: "#e5e7eb",
      borderWidth: 1,
      radius: 14,
      shadow: 3,
      fieldBg: "#f9fafb",
      fieldRadius: 10,
      fieldBorder: 1,
      fieldHeight: 48,
      buttonColor: "#059669",
      buttonTextColor: "#ffffff",
      buttonAnimation: "pulse",
      showIcons: false,
    },
  },
  {
    id: "modern",
    name: "Clean Modern",
    description: "Crisp Shopify-native aesthetic with slate borders and dark CTA",
    swatch: ["#ffffff", "#111827", "#2563eb"],
    design: {
      preset: "modern",
      bg: "#ffffff",
      bgOpacity: 100,
      textColor: "#0f172a",
      mutedColor: "#64748b",
      accentColor: "#2563eb",
      borderColor: "#e2e8f0",
      borderWidth: 1,
      radius: 12,
      shadow: 2,
      fieldBg: "#ffffff",
      fieldRadius: 10,
      fieldBorder: 1,
      fieldHeight: 48,
      buttonColor: "#111827",
      buttonTextColor: "#ffffff",
      buttonAnimation: "none",
      showIcons: false,
    },
  },
  {
    id: "luxury",
    name: "Minimal Luxury",
    description: "Refined monochrome card with sharp lines for fashion & beauty",
    swatch: ["#fcfbf9", "#1c1917", "#a16207"],
    design: {
      preset: "luxury",
      bg: "#fcfbf9",
      bgOpacity: 100,
      textColor: "#1c1917",
      mutedColor: "#78716c",
      accentColor: "#1c1917",
      borderColor: "#d6d3d1",
      borderWidth: 1,
      radius: 6,
      shadow: 1,
      fieldBg: "#ffffff",
      fieldRadius: 6,
      fieldBorder: 1,
      fieldHeight: 48,
      buttonColor: "#1c1917",
      buttonTextColor: "#ffffff",
      buttonAnimation: "none",
      showIcons: false,
    },
  },
  {
    id: "dark",
    name: "Dark Express",
    description: "Sleek dark surface with high-visibility CTA for tech & streetwear",
    swatch: ["#111827", "#10b981", "#f9fafb"],
    design: {
      preset: "dark",
      bg: "#111827",
      bgOpacity: 100,
      textColor: "#f9fafb",
      mutedColor: "#9ca3af",
      accentColor: "#10b981",
      borderColor: "#374151",
      borderWidth: 1,
      radius: 14,
      shadow: 4,
      fieldBg: "#1f2937",
      fieldRadius: 10,
      fieldBorder: 1,
      fieldHeight: 48,
      buttonColor: "#10b981",
      buttonTextColor: "#06281e",
      buttonAnimation: "pulse",
      showIcons: false,
    },
  },
];

export const defaultConfig = {
  schemaVersion: 2,
  appearance: "direct", // direct | popup
  language: "ar",
  title: LANGUAGE_DEFAULTS.ar.title,
  subtitle: LANGUAGE_DEFAULTS.ar.subtitle,
  elements: [
    {
      id: "name",
      type: "text",
      label: "الاسم الكامل",
      placeholder: "أدخل اسمك الكامل",
      required: true,
      visible: true,
    },
    {
      id: "phone",
      type: "phone",
      label: "رقم الهاتف",
      placeholder: "05 / 06 / 07 XX XX XX XX",
      required: true,
      visible: true,
    },
    {
      id: "wilaya",
      type: "wilaya",
      label: "الولاية",
      placeholder: "اختر الولاية",
      required: true,
      visible: true,
    },
    {
      id: "commune",
      type: "commune",
      label: "البلدية",
      placeholder: "اختر البلدية",
      required: true,
      visible: true,
    },
    {
      id: "delivery",
      type: "delivery",
      label: "طريقة التوصيل",
      required: false,
      visible: true,
    },
    {
      id: "variant",
      type: "variant",
      label: "الخيار",
      required: true,
      visible: true,
    },
    {
      id: "quantity",
      type: "quantity",
      label: "الكمية",
      required: true,
      visible: true,
    },
    {
      id: "custom",
      type: "text",
      label: "ملاحظة إضافية",
      placeholder: "",
      options: [],
      optionsText: "",
      required: false,
      visible: false,
    },
  ],
  design: { ...DESIGN_PRESETS[0].design },
  button: { text: LANGUAGE_DEFAULTS.ar.buttonText },
  summary: {
    enabled: true,
    showProduct: true,
    showShipping: true,
  },
  stickyBar: {
    enabled: true,
    text: "",
  },
  trustBadges: {
    enabled: true,
    items: [...LANGUAGE_DEFAULTS.ar.trustBadges],
  },
  thankYou: {
    mode: "message", // message | page | whatsapp
    pageUrl: "",
    whatsappNumber: "",
    text: LANGUAGE_DEFAULTS.ar.thankYouText,
  },
};

export function buildDefaultElements(lang = "ar") {
  const fields = LANGUAGE_DEFAULTS[lang]?.fields || LANGUAGE_DEFAULTS.ar.fields;
  return defaultConfig.elements.map((el) => {
    const copy = fields[el.id];
    return {
      ...el,
      ...(el.options ? { options: [...el.options] } : {}),
      ...(copy ? { label: copy.label, placeholder: copy.placeholder } : {}),
    };
  });
}

export function buildDefaultConfig(lang = "ar") {
  const safeLang = LANGUAGE_DEFAULTS[lang] ? lang : "ar";
  const d = LANGUAGE_DEFAULTS[safeLang];
  return {
    ...defaultConfig,
    language: safeLang,
    title: d.title,
    subtitle: d.subtitle,
    elements: buildDefaultElements(safeLang),
    design: { ...defaultConfig.design },
    button: { text: d.buttonText },
    summary: { ...defaultConfig.summary },
    stickyBar: { ...defaultConfig.stickyBar },
    trustBadges: { enabled: true, items: [...d.trustBadges] },
    thankYou: { ...defaultConfig.thankYou, text: d.thankYouText },
  };
}

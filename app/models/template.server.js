import prisma from "../db.server";
import {
  CUSTOM_FIELD_TYPES,
  MAX_CUSTOM_FIELDS,
  defaultConfig,
  isCustomElement,
  isSafeRedirectUrl,
} from "../lib/defaultConfig";

const BUILTIN_IDS = defaultConfig.elements
  .filter((e) => !isCustomElement(e))
  .map((e) => e.id);

const VALID_APPEARANCES = new Set(["direct", "popup"]);
const VALID_LANGUAGES = new Set(["ar", "fr", "en"]);
const VALID_ANIMATIONS = new Set(["none", "pulse", "shake"]);
const VALID_THANK_YOU_MODES = new Set(["message", "page", "whatsapp"]);

// Templates saved by older versions are brought up to date when they are opened:
// removed built-ins (address, note) are dropped, new built-ins are inserted,
// up to MAX_CUSTOM_FIELDS custom fields ("custom" and "custom_*") are preserved,
// and the removed "Shopify order status page" option becomes the message.
export function normalizeConfig(rawConfig) {
  const config =
    rawConfig && typeof rawConfig === "object" && !Array.isArray(rawConfig)
      ? rawConfig
      : {};
  const isV2 = Number(config.schemaVersion) >= 2 && Array.isArray(config.elements);
  const saved = Array.isArray(config.elements) ? config.elements : [];
  const seenIds = new Set();
  let customCount = 0;
  const elements = [];

  for (const el of saved) {
    if (!el || typeof el !== "object") continue;
    const id = String(el.id || "").trim();
    if (!id || seenIds.has(id)) continue;

    if (BUILTIN_IDS.includes(id)) {
      seenIds.add(id);
      elements.push({ ...el });
    } else if (isCustomElement(el) && customCount < MAX_CUSTOM_FIELDS) {
      seenIds.add(id);
      customCount += 1;
      const type = CUSTOM_FIELD_TYPES.includes(el.type) ? el.type : "text";
      const options = Array.isArray(el.options)
        ? el.options
            .map((o) => String(o || "").trim().slice(0, 80))
            .filter(Boolean)
            .slice(0, 20)
        : [];
      elements.push({
        ...el,
        id,
        type,
        label: String(el.label || "Custom field").slice(0, 80),
        placeholder: typeof el.placeholder === "string" ? el.placeholder : "",
        options,
        optionsText:
          typeof el.optionsText === "string"
            ? el.optionsText
            : options.join("\n"),
        required: Boolean(el.required),
        visible: Boolean(el.visible),
      });
    }
  }

  defaultConfig.elements.forEach((def, index) => {
    if (isCustomElement(def)) {
      // Only seed the default hidden custom field for legacy v1 configs that have none
      if (isV2 || customCount > 0) return;
      customCount += 1;
    }
    if (elements.some((e) => e.id === def.id)) return;
    const previous = defaultConfig.elements[index - 1];
    const after = previous
      ? elements.findIndex((e) => e.id === previous.id)
      : -1;
    elements.splice(
      after >= 0 ? after + 1 : elements.length,
      0,
      JSON.parse(JSON.stringify(def)),
    );
  });

  const thankYou = { ...defaultConfig.thankYou, ...(config.thankYou || {}) };
  if (thankYou.mode === "shopify" || !VALID_THANK_YOU_MODES.has(thankYou.mode)) {
    thankYou.mode = "message";
  }
  const rawPageUrl = String(thankYou.pageUrl || "").trim();
  thankYou.pageUrl = isSafeRedirectUrl(rawPageUrl) ? rawPageUrl : "";
  thankYou.whatsappNumber = String(thankYou.whatsappNumber || "").trim().slice(0, 40);
  thankYou.text = String(thankYou.text ?? defaultConfig.thankYou.text).slice(0, 600);

  const rawTrust = {
    ...defaultConfig.trustBadges,
    ...(config.trustBadges || {}),
  };
  const trustItems = Array.isArray(rawTrust.items)
    ? rawTrust.items
        .map((s) => String(s || "").trim().slice(0, 48))
        .filter(Boolean)
        .slice(0, 3)
    : [...defaultConfig.trustBadges.items];
  const trustBadges = {
    enabled: Boolean(rawTrust.enabled),
    items: trustItems,
  };

  const design = { ...defaultConfig.design, ...(config.design || {}) };
  if (!VALID_ANIMATIONS.has(design.buttonAnimation)) {
    design.buttonAnimation = defaultConfig.design.buttonAnimation;
  }

  const appearance = VALID_APPEARANCES.has(config.appearance)
    ? config.appearance
    : defaultConfig.appearance;
  const language = VALID_LANGUAGES.has(config.language)
    ? config.language
    : defaultConfig.language;

  return {
    ...defaultConfig,
    ...config,
    schemaVersion: 2,
    appearance,
    language,
    elements,
    design,
    button: { ...defaultConfig.button, ...(config.button || {}) },
    summary: { ...defaultConfig.summary, ...(config.summary || {}) },
    stickyBar: { ...defaultConfig.stickyBar, ...(config.stickyBar || {}) },
    trustBadges,
    thankYou,
  };
}

// Strips admin-only fields (such as raw textarea strings) before publishing to
// the storefront metafield.
export function toPublishedConfig(config) {
  const normalized = normalizeConfig(config);
  return {
    ...normalized,
    elements: normalized.elements.map((el) => {
      if (!("optionsText" in el)) return el;
      const copy = { ...el };
      delete copy.optionsText;
      return copy;
    }),
  };
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value)
      .filter((k) => value[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

// Compares a saved config with what the storefront uses (the raw metafield
// value from readPublishedConfig):
//   "never"  nothing published yet: customers see no form
//   "stale"  the storefront shows another version (e.g. a publish failed)
//   "live"   the storefront shows exactly this config
export function publishStatus(config, publishedValue) {
  if (!publishedValue) return "never";
  let published;
  try {
    published = JSON.parse(publishedValue);
  } catch {
    return "stale";
  }
  return stableStringify(toPublishedConfig(config)) ===
    stableStringify(published)
    ? "live"
    : "stale";
}

export async function listTemplates(shop) {
  return prisma.formTemplate.findMany({
    where: { shop },
    orderBy: { updatedAt: "desc" },
  });
}

export async function getTemplate(shop, id) {
  const t = await prisma.formTemplate.findFirst({ where: { id, shop } });
  return t ? { ...t, config: normalizeConfig(JSON.parse(t.config)) } : null;
}

export async function ensureDefaultTemplate(shop) {
  const existing = await prisma.formTemplate.findFirst({
    where: { shop, isDefault: true },
  });
  if (existing) return existing;
  return prisma.formTemplate.create({
    data: {
      shop,
      name: "Default template",
      isDefault: true,
      config: JSON.stringify(defaultConfig),
    },
  });
}

export async function createTemplate(shop, name) {
  return prisma.formTemplate.create({
    data: { shop, name, config: JSON.stringify(defaultConfig) },
  });
}

export async function saveTemplate(shop, id, name, config) {
  return prisma.formTemplate.updateMany({
    where: { id, shop },
    data: { name, config: JSON.stringify(config) },
  });
}
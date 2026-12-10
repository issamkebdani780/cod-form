import prisma from "../db.server";
import {
  CUSTOM_FIELD_TYPES,
  MAX_CUSTOM_FIELDS,
  defaultConfig,
  isCustomElement,
} from "../lib/defaultConfig";

const BUILTIN_IDS = defaultConfig.elements
  .filter((e) => !isCustomElement(e))
  .map((e) => e.id);

// Templates saved by older versions are brought up to date when they are opened:
// removed built-ins (address, note) are dropped, new built-ins are inserted,
// up to MAX_CUSTOM_FIELDS custom fields ("custom" and "custom_*") are preserved,
// and the removed "Shopify order status page" option becomes the message.
export function normalizeConfig(config) {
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
      const options = Array.isArray(el.options) ? el.options.slice(0, 20) : [];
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
      // Only add the default hidden custom field if the template has none at all
      if (customCount > 0) return;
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

  const thankYou = { ...defaultConfig.thankYou, ...config.thankYou };
  if (thankYou.mode === "shopify") thankYou.mode = "message";

  const trustBadges = {
    ...defaultConfig.trustBadges,
    ...(config.trustBadges || {}),
  };
  if (!Array.isArray(trustBadges.items)) {
    trustBadges.items = [...defaultConfig.trustBadges.items];
  }

  return {
    ...defaultConfig,
    ...config,
    schemaVersion: 2,
    elements,
    design: { ...defaultConfig.design, ...config.design },
    button: { ...defaultConfig.button, ...config.button },
    summary: { ...defaultConfig.summary, ...(config.summary || {}) },
    stickyBar: { ...defaultConfig.stickyBar, ...(config.stickyBar || {}) },
    trustBadges,
    thankYou,
  };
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
import prisma from "../db.server";
import { defaultConfig } from "../lib/defaultConfig";

const FIELD_IDS = defaultConfig.elements.map((e) => e.id);

// Templates saved by older versions are brought up to date when they are opened:
// fields we no longer offer (address, note) are dropped, new ones (delivery,
// custom) are added after the field that comes before them in the default form,
// and the removed "Shopify order status page" option becomes the message.
export function normalizeConfig(config) {
  const saved = Array.isArray(config.elements) ? config.elements : [];
  const elements = saved.filter((e) => FIELD_IDS.includes(e.id));

  defaultConfig.elements.forEach((def, index) => {
    if (elements.some((e) => e.id === def.id)) return;
    const previous = defaultConfig.elements[index - 1];
    const after = previous
      ? elements.findIndex((e) => e.id === previous.id)
      : -1;
    elements.splice(after >= 0 ? after + 1 : elements.length, 0, { ...def });
  });

  const thankYou = { ...defaultConfig.thankYou, ...config.thankYou };
  if (thankYou.mode === "shopify") thankYou.mode = "message";

  return {
    ...defaultConfig,
    ...config,
    elements,
    design: { ...defaultConfig.design, ...config.design },
    button: { ...defaultConfig.button, ...config.button },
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
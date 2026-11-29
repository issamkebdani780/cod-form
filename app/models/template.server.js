import prisma from "../db.server";
import { defaultConfig } from "../lib/defaultConfig";

export async function listTemplates(shop) {
  return prisma.formTemplate.findMany({
    where: { shop },
    orderBy: { updatedAt: "desc" },
  });
}

export async function getTemplate(shop, id) {
  const t = await prisma.formTemplate.findFirst({ where: { id, shop } });
  return t ? { ...t, config: JSON.parse(t.config) } : null;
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

export async function saveTemplate(shop, id, name, config) {
  return prisma.formTemplate.updateMany({
    where: { id, shop },
    data: { name, config: JSON.stringify(config) },
  });
}

export async function createTemplate(shop, name) {
  return prisma.formTemplate.create({
    data: { shop, name, config: JSON.stringify(defaultConfig) },
  });
}
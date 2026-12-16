// The merchant's delivery company: connect, check the token, download the
// wilayas / communes / stop desks / prices, keep them up to date.
import prisma from "../db.server";
import { decryptSecret, encryptSecret } from "./crypto.server";
import {
  CarrierError,
  buildLocations,
  normalizeBaseUrl,
} from "../carriers/ecotrack.server";
import { createCarrierClient } from "../carriers/index.server";
import { NOT_OFFERED } from "../lib/shippingRules";

function safeParse(text, fallback) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

function describe(data) {
  return {
    wilayas: data.locations.length,
    communes: data.locations.reduce((sum, w) => sum + w.communes.length, 0),
    deskCommunes: data.locations.reduce((sum, w) => sum + w.desk.length, 0),
    desks: data.desks.length,
  };
}

// everything the page needs, never the token itself
export async function getCarrierSummary(shop) {
  const [carrier, data] = await Promise.all([
    prisma.carrier.findUnique({ where: { shop } }),
    prisma.carrierData.findUnique({ where: { shop } }),
  ]);
  if (!carrier) return null;
  const locations = data ? safeParse(data.locations, []) : [];
  const stored = {
    locations,
    fees: data ? safeParse(data.fees, {}) : {},
    desks: data ? safeParse(data.desks, []) : [],
  };
  return {
    provider: carrier.provider || "ecotrack",
    name: carrier.name,
    host: new URL(carrier.baseUrl).hostname,
    tokenHint: carrier.tokenHint,
    status: carrier.status,
    lastSyncAt: carrier.lastSyncAt ? carrier.lastSyncAt.toISOString() : null,
    summary: describe(stored),
    fees: stored.fees,
    wilayas: locations.map((w) => ({
      code: w.code,
      name: w.name,
      communes: w.communes.length,
      desks: w.desk.length,
      deskNames: w.desk,
      // with a company: only its own stop desks can be chosen
      deskPool: w.desk,
    })),
  };
}

// asks the company for everything we need (about 4 requests)
async function downloadCarrierData(client) {
  const wilayas = await client.getWilayas();
  const fees = await client.getFees();
  const communes = await client.getCommunes(wilayas.map((w) => w.code));
  let desks = [];
  try {
    desks = await client.getDesks();
  } catch {
    // the list of desks is optional: the stop desk communes already come with the communes
  }
  const locations = buildLocations(wilayas, communes);
  if (locations.length === 0) throw new CarrierError("empty");
  return { locations, fees, desks };
}

async function storeData(shop, data) {
  const values = {
    locations: JSON.stringify(data.locations),
    fees: JSON.stringify(data.fees),
    desks: JSON.stringify(data.desks),
  };
  await prisma.carrierData.upsert({
    where: { shop },
    create: { shop, ...values },
    update: values,
  });
}

// The merchant's prices start from the company's prices.
// overwrite=false keeps prices the merchant already changed and only adds new wilayas.
async function seedPrices(shop, fees, overwrite) {
  const existing = await prisma.shippingRate.findMany({ where: { shop } });
  const have = new Set(existing.map((r) => r.wilayaCode));
  const operations = [];
  for (const [codeText, fee] of Object.entries(fees)) {
    const wilayaCode = Number(codeText);
    if (!overwrite && have.has(wilayaCode)) continue;
    const homePrice = fee.home > 0 ? Math.round(fee.home) : NOT_OFFERED;
    const deskPrice = fee.desk > 0 ? Math.round(fee.desk) : NOT_OFFERED;
    operations.push(
      prisma.shippingRate.upsert({
        where: { shop_wilayaCode: { shop, wilayaCode } },
        // a new company has its own stop desks: the old choice no longer applies
        update: { homePrice, deskPrice, deskOff: "", deskCommunes: "" },
        create: { shop, wilayaCode, homePrice, deskPrice },
      }),
    );
  }
  if (operations.length) await prisma.$transaction(operations);
}

// 1. checks the token with the company, 2. downloads the data, 3. saves everything
export async function connectCarrier({
  shop,
  provider = "ecotrack",
  name,
  baseUrl,
  token,
  client = undefined,
}) {
  const cleanToken = String(token || "").trim();
  if (!cleanToken) throw new CarrierError("token");
  const base = normalizeBaseUrl(baseUrl);
  const api =
    client || createCarrierClient({ provider, baseUrl: base, token: cleanToken });

  const check = await api.validateToken();
  if (!check.ok) throw new CarrierError(check.reason);

  const data = await downloadCarrierData(api);

  const previous = await prisma.carrier.findUnique({ where: { shop } });
  const values = {
    provider: String(provider || "ecotrack").slice(0, 40),
    name: String(name || new URL(base).hostname).trim().slice(0, 60),
    baseUrl: base,
    tokenCipher: encryptSecret(cleanToken),
    tokenHint: cleanToken.slice(-4),
    status: "connected",
    lastSyncAt: new Date(),
    syncError: "",
  };
  await prisma.carrier.upsert({
    where: { shop },
    create: { shop, ...values },
    update: values,
  });
  await storeData(shop, data);
  // a different company means different prices: start again from its prices
  await seedPrices(shop, data.fees, !previous || previous.baseUrl !== base);
  return describe(data);
}

// refreshes the wilayas, communes, stop desks and prices from the company;
// the merchant's own prices are kept (new wilayas get the company's price)
/**
 * @param {string} shop
 * @param {{ client?: any }} [options]
 */
export async function syncCarrier(shop, { client } = {}) {
  const carrier = await prisma.carrier.findUnique({ where: { shop } });
  if (!carrier) throw new CarrierError("not_connected");

  const api =
    client ||
    createCarrierClient({
      provider: carrier.provider || "ecotrack",
      baseUrl: carrier.baseUrl,
      token: decryptSecret(carrier.tokenCipher),
    });

  try {
    const check = await api.validateToken();
    if (!check.ok) throw new CarrierError(check.reason);
    const data = await downloadCarrierData(api);
    await storeData(shop, data);
    await seedPrices(shop, data.fees, false);
    await prisma.carrier.update({
      where: { shop },
      data: { status: "connected", lastSyncAt: new Date(), syncError: "" },
    });
    return describe(data);
  } catch (error) {
    await prisma.carrier.update({
      where: { shop },
      data: {
        status: error.code === "invalid" || error.code === "not_allowed" ? "invalid" : carrier.status,
        syncError: String(error.code || "error"),
      },
    });
    throw error;
  }
}

export async function disconnectCarrier(shop) {
  await prisma.$transaction([
    prisma.carrierData.deleteMany({ where: { shop } }),
    prisma.carrier.deleteMany({ where: { shop } }),
  ]);
}
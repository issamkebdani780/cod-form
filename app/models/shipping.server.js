// Delivery settings and prices of a shop (what the merchant chose on the
// Shipping & delivery page), and the publishing of them to the storefront.
import prisma from "../db.server";
import defaultAlgeria from "../data/default-algeria.json";
import {
  DEFAULT_SETTINGS,
  NOT_OFFERED,
  compileShipping,
  parsePrice,
} from "../lib/shippingRules";
import { clearShipping, publishShipping } from "./publish.server";

export function getDefaultShippingSource() {
  return {
    name: "DHD (default)",
    isDefault: true,
    fees: defaultAlgeria.fees,
    wilayas: defaultAlgeria.locations.map((w) => ({
      code: w.code,
      name: w.name,
      communes: w.communes.length,
      desks: w.desk.length,
    })),
  };
}

function safeParse(text, fallback) {
  try {
    return JSON.parse(text);
  } catch {
    return fallback;
  }
}

function pickSettings(row) {
  return {
    mode: row.mode === "free" ? "free" : "province",
    homeEnabled: Boolean(row.homeEnabled),
    deskEnabled: Boolean(row.deskEnabled),
    homeLabel: String(row.homeLabel || ""),
    deskLabel: String(row.deskLabel || ""),
  };
}

// exists: false until the merchant has saved (or skipped) the delivery setup
export async function getSettings(shop) {
  const row = await prisma.shippingSettings.findUnique({ where: { shop } });
  return row
    ? { ...pickSettings(row), exists: true }
    : { ...DEFAULT_SETTINGS, exists: false };
}

export async function saveSettings(shop, settings) {
  const values = pickSettings({ ...DEFAULT_SETTINGS, ...settings });
  values.homeLabel = values.homeLabel.trim().slice(0, 40);
  values.deskLabel = values.deskLabel.trim().slice(0, 40);
  await prisma.shippingSettings.upsert({
    where: { shop },
    create: { shop, ...values },
    update: values,
  });
  return values;
}

function ratesFromRows(rows) {
  const rates = {};
  for (const row of rows) {
    rates[row.wilayaCode] = {
      home: row.homePrice < 0 ? null : row.homePrice,
      desk: row.deskPrice < 0 ? null : row.deskPrice,
    };
  }
  return rates;
}

// { "16": { home: 450, desk: 300 | null } }  (null = not offered)
export async function getRates(shop) {
  return ratesFromRows(await prisma.shippingRate.findMany({ where: { shop } }));
}

// rows: { "16": { home: "450", desk: "" } }   blank = not offered
export async function saveRates(shop, rows) {
  const operations = [];
  for (const [codeText, row] of Object.entries(rows)) {
    const wilayaCode = Number(codeText);
    if (!Number.isInteger(wilayaCode) || wilayaCode <= 0) continue;
    const homePrice = parsePrice(row?.home) ?? NOT_OFFERED;
    const deskPrice = parsePrice(row?.desk) ?? NOT_OFFERED;
    operations.push(
      prisma.shippingRate.upsert({
        where: { shop_wilayaCode: { shop, wilayaCode } },
        update: { homePrice, deskPrice },
        create: { shop, wilayaCode, homePrice, deskPrice },
      }),
    );
  }
  if (operations.length) await prisma.$transaction(operations);
}

// everything needed to price and check an order
export async function loadShippingContext(shop) {
  const [settingsRow, rateRows, dataRow] = await Promise.all([
    prisma.shippingSettings.findUnique({ where: { shop } }),
    prisma.shippingRate.findMany({ where: { shop } }),
    prisma.carrierData.findUnique({ where: { shop } }),
  ]);
  const hasCarrierData = Boolean(dataRow);
  return {
    // nothing saved at all: the app has not been set up yet
    configured: Boolean(settingsRow || dataRow || rateRows.length),
    hasCarrierData,
    settings: settingsRow
      ? pickSettings(settingsRow)
      : { ...DEFAULT_SETTINGS },
    rates: ratesFromRows(rateRows),
    locations: dataRow
      ? safeParse(dataRow.locations, [])
      : defaultAlgeria.locations,
  };
}

// compiles the settings + prices + company data and sends them to the storefront
export async function publishShippingData(admin, shop) {
  const context = await loadShippingContext(shop);
  if (!context.configured) {
    await clearShipping(admin);
    return;
  }
  const { mode, labels, rates } = compileShipping(context);
  await publishShipping(admin, {
    shipping: { mode, labels, rates },
    locations: context.hasCarrierData ? context.locations : [],
  });
}

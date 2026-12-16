// Delivery settings and prices of a shop (what the merchant chose on the
// Shipping & delivery page), and the publishing of them to the storefront.
import prisma from "../db.server";
import defaultAlgeria from "../data/default-algeria.json";
import {
  DEFAULT_SETTINGS,
  NOT_OFFERED,
  applyDeskChoices,
  cleanDeskList,
  compileShipping,
  parsePrice,
} from "../lib/shippingRules";
import { stableStringify } from "../lib/stableJson";
import {
  clearShipping,
  publishShipping,
  readPublishedShipping,
} from "./publish.server";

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
      deskNames: w.desk,
      // no company: any commune can be chosen as a stop desk
      deskPool: w.communes,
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
      // the stop desk communes chosen (null: the company's or built-in list)
      deskCommunes: row.deskCommunes
        ? cleanDeskList(safeParse(row.deskCommunes, []))
        : null,
      // older pages saved the desks switched off instead
      deskOff: cleanDeskList(safeParse(row.deskOff || "[]", [])),
    };
  }
  return rates;
}

// { "16": { home: 450, desk: 300 | null, deskCommunes: ["Kouba"] | null, deskOff: [] } }
//   null price = not offered
export async function getRates(shop) {
  return ratesFromRows(await prisma.shippingRate.findMany({ where: { shop } }));
}

// rows: { "16": { home: "450", desk: "", deskCommunes: ["Kouba"] | null } }
//   blank price = not offered; deskCommunes null = the company's or built-in desks
export async function saveRates(shop, rows) {
  const operations = [];
  for (const [codeText, row] of Object.entries(rows)) {
    const wilayaCode = Number(codeText);
    if (!Number.isInteger(wilayaCode) || wilayaCode <= 0) continue;
    const homePrice = parsePrice(row?.home) ?? NOT_OFFERED;
    const deskPrice = parsePrice(row?.desk) ?? NOT_OFFERED;
    const chosen = Array.isArray(row?.deskCommunes);
    const deskCommunes = chosen
      ? JSON.stringify(cleanDeskList(row.deskCommunes))
      : "";
    // a choice replaces the older "switched off" list
    const off = chosen ? [] : cleanDeskList(row?.deskOff);
    const deskOff = off.length ? JSON.stringify(off) : "";
    const values = { homePrice, deskPrice, deskCommunes, deskOff };
    operations.push(
      prisma.shippingRate.upsert({
        where: { shop_wilayaCode: { shop, wilayaCode } },
        update: values,
        create: { shop, wilayaCode, ...values },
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
  const rates = ratesFromRows(rateRows);
  const allLocations = dataRow
    ? safeParse(dataRow.locations, [])
    : defaultAlgeria.locations;
  return {
    // nothing saved at all: the app has not been set up yet
    configured: Boolean(settingsRow || dataRow || rateRows.length),
    hasCarrierData,
    settings: settingsRow ? pickSettings(settingsRow) : { ...DEFAULT_SETTINGS },
    rates,
    // only the stop desks the merchant kept: the form, the order checks and
    // the order editor all use this list
    locations: applyDeskChoices(allLocations, rates, !hasCarrierData),
  };
}

// compiles the settings + prices + company data and sends them to the storefront
export async function publishShippingData(admin, shop) {
  const context = await loadShippingContext(shop);
  if (!context.configured) {
    await clearShipping(admin);
    return;
  }
  await publishShipping(admin, {
    shipping: publicShipping(context),
    locations: context.hasCarrierData ? context.locations : [],
  });
}

// what goes to the storefront's "shipping" metafield
function publicShipping(context) {
  const { mode, labels, rates, desks } = compileShipping(context);
  return { mode, labels, rates, desks };
}

// Compares the saved delivery settings with what the storefront uses (the raw
// "shipping" metafield value, null when absent): "live" or "stale".
export function shippingPublishStatus(context, publishedValue) {
  if (!context.configured) return publishedValue ? "stale" : "live";
  if (!publishedValue) return "stale";
  let published;
  try {
    published = JSON.parse(publishedValue);
  } catch {
    return "stale";
  }
  // through JSON first, so the expected value has the same shape (string keys)
  const expected = JSON.parse(JSON.stringify(publicShipping(context)));
  return stableStringify(expected) === stableStringify(published)
    ? "live"
    : "stale";
}

// "live" | "stale" | "unknown" (Shopify could not be read)
export async function getShippingPublishStatus(admin, shop) {
  try {
    const [context, published] = await Promise.all([
      loadShippingContext(shop),
      readPublishedShipping(admin),
    ]);
    return shippingPublishStatus(context, published);
  } catch (error) {
    console.error("Reading the published delivery settings failed:", error);
    return "unknown";
  }
}

// wilaya code -> name, for messages (the company's list, or the built-in one)
export async function wilayaNames(shop) {
  const { locations } = await loadShippingContext(shop);
  const names = new Map(locations.map((w) => [String(w.code), w.name]));
  return (code) => names.get(String(Number(code))) || "";
}

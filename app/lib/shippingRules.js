// Pure shipping rules (no database): shared by the Shipping page, the order
// logic and the storefront data, so they can never disagree.

// stored in the database when a delivery method is not offered in a wilaya
export const NOT_OFFERED = -1;

export const DEFAULT_SETTINGS = {
  mode: "province", // "free" | "province"
  homeEnabled: true,
  deskEnabled: true,
  homeLabel: "",
  deskLabel: "",
};

// "450" -> 450, "" -> null, "abc" / negative -> null
export function parsePrice(value) {
  const text = String(value ?? "").trim();
  if (text === "") return null;
  const number = Number(text);
  return Number.isFinite(number) && number >= 0 ? Math.round(number) : null;
}

// What the storefront and the order logic use.
//   settings:  { mode, homeEnabled, deskEnabled, homeLabel, deskLabel }
//   rates:     { "16": { home: 450, desk: 300 | null } }  (the merchant's prices)
//   locations: [{ code, name, communes: [...], desk: [...] }]  (from the company)
// Result: { mode, labels, rates: { "16": { home: number|null, desk: number|null } }, open, knownDesks }
//   - null means "not offered"
//   - open: no restriction at all (free delivery and no company data)
export function compileShipping({ settings, rates, locations }) {
  const labels = {
    home: settings.homeLabel || "",
    desk: settings.deskLabel || "",
  };
  const free = settings.mode === "free";
  const out = {};

  if (!locations.length) {
    // the merchant did not connect a company: only the prices we have, no commune checks
    if (!free) {
      for (const [code, row] of Object.entries(rates)) {
        const home = settings.homeEnabled ? (row.home ?? null) : null;
        const desk = settings.deskEnabled ? (row.desk ?? null) : null;
        if (home !== null || desk !== null) out[code] = { home, desk };
      }
    }
    return { mode: settings.mode, labels, rates: out, open: free, knownDesks: false };
  }

  for (const wilaya of locations) {
    const row = rates[wilaya.code];
    const hasDeskCommune = (wilaya.desk || []).length > 0;
    let home = null;
    let desk = null;
    if (free) {
      home = settings.homeEnabled ? 0 : null;
      desk = settings.deskEnabled && hasDeskCommune ? 0 : null;
    } else if (row) {
      home = settings.homeEnabled ? (row.home ?? null) : null;
      desk =
        settings.deskEnabled && hasDeskCommune ? (row.desk ?? null) : null;
    }
    if (home !== null || desk !== null) out[wilaya.code] = { home, desk };
  }
  return { mode: settings.mode, labels, rates: out, open: false, knownDesks: true };
}

export function findWilaya(locations, code) {
  return locations.find((w) => w.code === Number(code)) || null;
}

export function communeAllowed(locations, wilayaCode, commune) {
  const wilaya = findWilaya(locations, wilayaCode);
  return !!wilaya && wilaya.communes.includes(commune);
}

export function communeHasDesk(locations, wilayaCode, commune) {
  const wilaya = findWilaya(locations, wilayaCode);
  return !!wilaya && (wilaya.desk || []).includes(commune);
}

/**
 * The delivery price of an address, by the merchant's rules (the same ones as
 * a new order). Used when an order's address or method is edited.
 *   setup: { configured, compiled: compileShipping(...), locations }
 *   address: { wilayaCode, commune, deliveryType: "home" | "desk" }
 * Returns { price } or { error: "area" | "desk" }.
 */
export function shippingPriceFor(setup, { wilayaCode, commune, deliveryType }) {
  const code = Number(wilayaCode);
  const { configured, compiled, locations = [] } = setup || {};
  // never set up, or free delivery everywhere: free, like new orders
  if (!configured || !compiled || compiled.open || !(code > 0)) {
    return { price: 0 };
  }
  const entry = compiled.rates[code];
  if (!entry) return { error: "area" };
  if (commune && locations.length > 0 && !communeAllowed(locations, code, commune)) {
    return { error: "area" };
  }
  if (deliveryType === "desk") {
    if (
      entry.desk === null ||
      (commune && compiled.knownDesks && !communeHasDesk(locations, code, commune))
    ) {
      return { error: "desk" };
    }
    return { price: entry.desk };
  }
  if (entry.home === null) return { error: "area" };
  return { price: entry.home };
}

// what the admin pages need to price an address (the locations are sent apart)
export function shippingSetupFor(context) {
  const { open, knownDesks, rates } = compileShipping(context);
  return {
    configured: Boolean(context.configured),
    compiled: { open, knownDesks, rates },
  };
}

export const SHIPPING_ERROR_MESSAGES = {
  area: "You do not deliver to this wilaya or commune with this method (see Shipping & delivery).",
  desk: "There is no stop desk for this commune: pick another commune or Home delivery.",
};

// JSON that is safe to place inside <script type="application/json"> in Liquid:
// "<", ">" and "&" are written as \u escapes, so "</script>" can never appear.
export function scriptSafeJson(value) {
  return JSON.stringify(value)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}
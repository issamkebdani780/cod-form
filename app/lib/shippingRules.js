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

// a delivery price above this is a typing mistake (DZD)
export const MAX_SHIPPING_PRICE = 100000;

// Why a typed price can't be used ("" when it can, or when it is blank,
// which means "not offered").
export function priceProblem(value) {
  const text = String(value ?? "").trim();
  if (text === "") return "";
  const number = Number(text);
  if (!Number.isFinite(number)) return "is not a number";
  if (number < 0) return "can't be negative";
  if (number > MAX_SHIPPING_PRICE) {
    return `is above the maximum of ${MAX_SHIPPING_PRICE} DZD`;
  }
  return "";
}

// The first price the merchant typed that can't be used, for the methods they
// offer, as a sentence ("" when every price is fine). Without this a typo
// would silently switch the method off in that wilaya.
//   rows: { "16": { home: "450", desk: "" } }
//   wilayaName(code): the wilaya's name, for the message
/** @param {(code: string) => string} [wilayaName] */
export function ratesProblem(settings, rows, wilayaName = () => "") {
  if (!settings || settings.mode !== "province") return "";
  const codes = Object.keys(rows || {}).sort((a, b) => Number(a) - Number(b));
  const methods = [
    ["home", settings.homeEnabled, "home delivery"],
    ["desk", settings.deskEnabled, "stop desk"],
  ];
  for (const code of codes) {
    const row = rows[code] || {};
    for (const [key, enabled, label] of methods) {
      if (!enabled) continue;
      const why = priceProblem(row[key]);
      if (why) {
        const name = wilayaName(code);
        return `Wilaya ${String(code).padStart(2, "0")}${name ? ` ${name}` : ""}: the ${label} price "${String(row[key]).trim()}" ${why}.`;
      }
    }
  }
  return "";
}

// A list of commune names from the page, cleaned (strings, trimmed, no
// duplicates, bounded).
export function cleanDeskList(value) {
  if (!Array.isArray(value)) return [];
  const out = [];
  for (const item of value) {
    const name = String(item ?? "")
      .trim()
      .slice(0, 80);
    if (name && !out.includes(name)) out.push(name);
    if (out.length >= 300) break;
  }
  return out;
}

// The stop desk communes of one wilaya, as the merchant chose them:
//   rate.deskCommunes: the communes they chose (null: not chosen, the
//     company's or the built-in list is used as it is)
//   rate.deskOff: older pages saved the desks switched off instead
//   pool: the communes that may have a stop desk (every commune of the wilaya
//     without a company, the company's desks with one)
//   defaults: the stop desks before any choice
export function chosenDesks(rate, pool, defaults) {
  if (Array.isArray(rate?.deskCommunes)) {
    return pool.filter((c) => rate.deskCommunes.includes(c));
  }
  const off = Array.isArray(rate?.deskOff) ? rate.deskOff : [];
  return defaults.filter((c) => !off.includes(c));
}

// The locations with the stop desks the merchant chose.
//   anyCommune: no company connected, so any commune of the wilaya can be
//   chosen as a stop desk (with a company: only its own desks)
export function applyDeskChoices(locations, rates, anyCommune = false) {
  return locations.map((w) => {
    const rate = rates?.[w.code];
    if (!Array.isArray(rate?.deskCommunes) && !rate?.deskOff?.length) return w;
    const pool = anyCommune ? w.communes || [] : w.desk || [];
    return { ...w, desk: chosenDesks(rate, pool, w.desk || []) };
  });
}

// A stop desk price in a wilaya without any stop desk chosen: customers could
// never pick one, so it is refused ("" when fine).
//   wilayas: [{ code, name, deskPool: [...], deskNames: [...] }]
export function deskChoiceProblem(settings, rows, wilayas) {
  if (!settings || settings.mode !== "province" || !settings.deskEnabled) {
    return "";
  }
  for (const w of wilayas || []) {
    const row = rows?.[w.code];
    if (!row) continue;
    if (String(row.desk ?? "").trim() === "") continue;
    const desks = chosenDesks(
      {
        deskCommunes: Array.isArray(row.deskCommunes)
          ? cleanDeskList(row.deskCommunes)
          : null,
        deskOff: cleanDeskList(row.deskOff),
      },
      w.deskPool || w.deskNames || [],
      w.deskNames || [],
    );
    if (desks.length === 0) {
      return `Wilaya ${String(w.code).padStart(2, "0")} ${w.name}: no stop desk is chosen. Choose at least one commune, or leave the stop desk price empty.`;
    }
  }
  return "";
}

// What the storefront and the order logic use.
//   settings:  { mode, homeEnabled, deskEnabled, homeLabel, deskLabel }
//   rates:     { "16": { home: 450, desk: 300 | null } }  (the merchant's prices)
//   locations: [{ code, name, communes: [...], desk: [...] }]  (from the company)
// Result: { mode, labels, rates: { "16": { home: number|null, desk: number|null } }, desks, open, knownDesks }
//   - desks: { "16": ["Bab Ezzouar", ...] } the stop desks customers can pick
//     where stop desk is offered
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
    return {
      mode: settings.mode,
      labels,
      rates: out,
      desks: {},
      open: free,
      knownDesks: false,
    };
  }

  const desks = {};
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
      desk = settings.deskEnabled && hasDeskCommune ? (row.desk ?? null) : null;
    }
    if (home !== null || desk !== null) out[wilaya.code] = { home, desk };
    if (desk !== null) desks[wilaya.code] = [...wilaya.desk];
  }
  return {
    mode: settings.mode,
    labels,
    rates: out,
    desks,
    open: false,
    knownDesks: true,
  };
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
  if (
    commune &&
    locations.length > 0 &&
    !communeAllowed(locations, code, commune)
  ) {
    return { error: "area" };
  }
  if (deliveryType === "desk") {
    if (
      entry.desk === null ||
      (commune &&
        compiled.knownDesks &&
        !communeHasDesk(locations, code, commune))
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

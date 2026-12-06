// Client for delivery companies that run on the Ecotrack platform (DHD and many
// others). They all share the same API; only the web address differs.
//
// Security: the address is typed by the merchant, so before the server calls it
// we only accept a public https domain name, we refuse addresses that point to
// private networks, and we never follow redirects.
import dns from "node:dns/promises";
import net from "node:net";

export class CarrierError extends Error {
  constructor(code, detail) {
    super(detail || code);
    this.code = code;
  }
}

// Companies whose address we know. Any other Ecotrack company is added by its address.
export const KNOWN_CARRIERS = [
  { id: "dhd", name: "DHD", baseUrl: "https://platform.dhd-dz.com" },
];

/* ------------------------------------------------------------ address safety */

export function normalizeBaseUrl(input) {
  let url;
  try {
    url = new URL(String(input || "").trim());
  } catch {
    throw new CarrierError("url", "This is not a valid web address.");
  }
  if (url.protocol !== "https:") {
    throw new CarrierError("url", "The address must start with https://");
  }
  if (url.username || url.password) {
    throw new CarrierError("url", "The address must not contain a login.");
  }
  if (url.port && url.port !== "443") {
    throw new CarrierError("url", "Custom ports are not allowed.");
  }
  const host = url.hostname.toLowerCase();
  if (
    net.isIP(host) ||
    host.startsWith("[") ||
    host === "localhost" ||
    !host.includes(".") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".localhost")
  ) {
    throw new CarrierError(
      "url",
      "Use the company's web address (a domain name), not an IP address.",
    );
  }
  return `https://${host}`; // only the domain is kept; the API paths are added by us
}

export function isPrivateAddress(address) {
  if (net.isIPv4(address)) {
    const [a, b] = address.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 100 && b >= 64 && b <= 127) ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      a >= 224
    );
  }
  const v6 = String(address).toLowerCase();
  const mapped = v6.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateAddress(mapped[1]);
  return (
    v6 === "::" ||
    v6 === "::1" ||
    /^f[cd]/.test(v6) || // unique local
    /^fe[89ab]/.test(v6) // link local
  );
}

export async function assertPublicHost(hostname, lookup = dns.lookup) {
  let addresses;
  try {
    addresses = await lookup(hostname, { all: true });
  } catch {
    throw new CarrierError("unreachable");
  }
  if (!addresses.length || addresses.some((a) => isPrivateAddress(a.address))) {
    throw new CarrierError("url", "This address is not allowed.");
  }
}

/* ---------------------------------------------------------------- normalizers */

function cleanText(value, max = 120) {
  return String(value ?? "")
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f]/g, "")
    .trim()
    .slice(0, max);
}

const truthy = (value) => value === 1 || value === true || value === "1";

function toList(data) {
  if (Array.isArray(data)) return data;
  if (data && typeof data === "object") return Object.values(data);
  return [];
}

export function normalizeWilayas(data) {
  const seen = new Set();
  return toList(data)
    .map((w) => ({ code: Number(w?.wilaya_id), name: cleanText(w?.wilaya_name) }))
    .filter((w) => Number.isInteger(w.code) && w.code > 0 && w.name)
    .filter((w) => (seen.has(w.code) ? false : seen.add(w.code)))
    .sort((a, b) => a.code - b.code);
}

// { wilayaId, name, postalCode, stopDesk, active }
export function normalizeCommunes(data) {
  return toList(data)
    .map((c) => ({
      wilayaId: Number(c?.wilaya_id),
      name: cleanText(c?.nom),
      postalCode: cleanText(c?.code_postal, 12),
      stopDesk: truthy(c?.has_stop_desk),
      // some companies do not send is_active: then the commune is active
      active: c?.is_active === undefined ? true : truthy(c.is_active),
    }))
    .filter((c) => Number.isInteger(c.wilayaId) && c.wilayaId > 0 && c.name);
}

// the company's own prices for deliveries: { "16": { home: 450, desk: 300 } }
// desk 0 means "no stop desk in this wilaya"
export function normalizeFees(data) {
  const rows = Array.isArray(data?.livraison)
    ? data.livraison
    : Array.isArray(data)
      ? data
      : [];
  const fees = {};
  for (const row of rows) {
    const code = Number(row?.wilaya_id);
    const home = Number(row?.tarif);
    const desk = Number(row?.tarif_stopdesk);
    if (!Number.isInteger(code) || code <= 0 || !Number.isFinite(home)) continue;
    fees[code] = { home, desk: Number.isFinite(desk) ? desk : 0 };
  }
  return fees;
}

export function normalizeDesks(data) {
  const desks = [];
  const add = (name, wilaya, wilayaCode, commune, address, phone, map) => {
    if (!name) return;
    desks.push({
      name: cleanText(name),
      wilaya: cleanText(wilaya),
      wilayaCode: Number(wilayaCode) || null,
      commune: cleanText(commune),
      address: cleanText(address, 200),
      phone: cleanText(phone, 30),
      map: cleanText(map, 300),
    });
  };
  const mine = data?.my_desk;
  if (mine) {
    add(
      mine.hub_name,
      mine.location?.wilaya,
      null,
      mine.location?.commune,
      mine.location?.adresse,
      mine.location?.phone,
      mine.location?.map,
    );
  }
  for (const d of Array.isArray(data?.other_desks) ? data.other_desks : []) {
    add(d?.name, d?.wilaya, d?.code_wilaya, d?.commune, d?.adresse, d?.phone, d?.map);
  }
  return desks;
}

// the list the form uses: [{ code, name, communes: [names], desk: [names with a stop desk] }]
// only active communes are kept, and wilayas without any are dropped
export function buildLocations(wilayas, communes) {
  const byName = (a, b) => a.localeCompare(b, "fr");
  return wilayas
    .map((w) => {
      const active = communes.filter((c) => c.wilayaId === w.code && c.active);
      const names = [...new Set(active.map((c) => c.name))].sort(byName);
      const desk = [
        ...new Set(active.filter((c) => c.stopDesk).map((c) => c.name)),
      ].sort(byName);
      return { code: w.code, name: w.name, communes: names, desk };
    })
    .filter((w) => w.communes.length > 0);
}

/* ---------------------------------------------------------------------- client */

export function createEcotrackClient({
  baseUrl,
  token,
  fetchImpl,
  lookup,
  sleep,
  timeoutMs = 15000,
}) {
  const base = normalizeBaseUrl(baseUrl);
  const host = new URL(base).hostname;
  const doFetch = fetchImpl || ((...args) => fetch(...args));
  const wait = sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  let hostChecked = false;

  // the company allows 50 requests per minute: wait and retry on "429"
  async function request(path, query) {
    if (!hostChecked) {
      await assertPublicHost(host, lookup);
      hostChecked = true;
    }
    const url = new URL(base + path);
    for (const [key, value] of Object.entries(query || {})) {
      url.searchParams.set(key, value);
    }

    let response;
    for (let attempt = 1; attempt <= 4; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        response = await doFetch(url.toString(), {
          method: "GET",
          headers: {
            Accept: "application/json",
            Authorization: `Bearer ${token}`,
          },
          redirect: "manual",
          signal: controller.signal,
        });
      } catch {
        throw new CarrierError("unreachable");
      } finally {
        clearTimeout(timer);
      }
      if (response.status === 429 && attempt < 4) {
        await wait(attempt * 4000);
        continue;
      }
      break;
    }
    if (response.status >= 300 && response.status < 400) {
      throw new CarrierError("redirect");
    }
    return response;
  }

  async function getJson(path, query) {
    const response = await request(path, query);
    if (response.status === 401 || response.status === 403) {
      throw new CarrierError("invalid");
    }
    if (response.status === 404) throw new CarrierError("not_ecotrack");
    if (response.status === 429) throw new CarrierError("rate_limited");
    if (!response.ok) {
      throw new CarrierError("unreachable", `HTTP ${response.status}`);
    }
    try {
      return JSON.parse(await response.text());
    } catch {
      throw new CarrierError("bad_response");
    }
  }

  return {
    // { ok: true } or { ok: false, reason: "invalid" | "not_allowed" | "not_ecotrack" | "unreachable" }
    async validateToken() {
      const response = await request("/api/v1/validate/token", {
        api_token: token,
      });
      if (response.status === 404) return { ok: false, reason: "not_ecotrack" };
      if (response.status === 429) throw new CarrierError("rate_limited");
      if (response.status >= 500) return { ok: false, reason: "unreachable" };
      const text = await response.text();
      if (/TOKEN_NOT_ALLOWED/.test(text)) return { ok: false, reason: "not_allowed" };
      if (/INVALID_TOKEN/.test(text) || response.status === 401 || response.status === 403) {
        return { ok: false, reason: "invalid" };
      }
      if (/(^|[^A-Za-z_])VALID_TOKEN/.test(text)) return { ok: true };
      return { ok: false, reason: "not_ecotrack" };
    },

    async getWilayas() {
      return normalizeWilayas(await getJson("/api/v1/get/wilayas"));
    },

    async getFees() {
      return normalizeFees(await getJson("/api/v1/get/fees"));
    },

    async getDesks() {
      return normalizeDesks(await getJson("/api/v1/get/desks"));
    },

    // One request returns every commune. If the company answers only for some
    // wilayas, the missing ones are asked one by one (slowly, because of the limit).
    async getCommunes(wilayaCodes = []) {
      let all = [];
      try {
        all = normalizeCommunes(await getJson("/api/v1/get/communes"));
      } catch (error) {
        if (["invalid", "rate_limited", "unreachable"].includes(error.code)) {
          throw error;
        }
      }
      const covered = new Set(all.map((c) => c.wilayaId));
      const missing = wilayaCodes.filter((code) => !covered.has(code));
      if (missing.length > Math.ceil(wilayaCodes.length * 0.1)) {
        for (const code of missing) {
          await wait(1300);
          all.push(
            ...normalizeCommunes(
              await getJson("/api/v1/get/communes", { wilaya_id: code }),
            ),
          );
        }
      }
      return all;
    },
  };
}
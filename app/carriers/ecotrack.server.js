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

// Companies whose Ecotrack address we know. Any other Ecotrack company can be
// added by its subdomain or web address (https://<company>.ecotrack.dz).
export const KNOWN_CARRIERS = [
  { id: "dhd", name: "DHD Livraison", baseUrl: "https://platform.dhd-dz.com" },
  { id: "anderson", name: "Anderson Delivery", baseUrl: "https://anderson.ecotrack.dz" },
  { id: "kazitour", name: "Kazitour Express", baseUrl: "https://kazitour.ecotrack.dz" },
  { id: "maystro_eco", name: "Ecotrack (custom subdomain)", baseUrl: "" },
].filter((c) => Boolean(c.baseUrl));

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

// one parcel of /get/orders/status: delivery attempts and stop-desk contact
export function normalizeStatusDetails(entry) {
  const attempts = (Array.isArray(entry?.activity) ? entry.activity : [])
    .map((a) => ({
      reason: cleanText(a?.reason, 200),
      details: cleanText(a?.details, 300),
      station: cleanText(a?.station),
      driver: cleanText(a?.driver),
      date: cleanText(a?.date, 20),
      time: cleanText(a?.time, 20),
      postponedTo: cleanText(a?.postponed_to, 20),
    }))
    .filter((a) => a.reason || a.details);
  const desk = {
    commune: cleanText(entry?.desk_commune),
    address: cleanText(entry?.desk_address, 200),
    phone: cleanText(entry?.desk_phone, 30),
    map: cleanText(entry?.desk_map_link, 300),
  };
  return {
    status: cleanText(entry?.status, 60),
    attempts,
    desk: desk.commune || desk.address || desk.phone || desk.map ? desk : null,
  };
}

function formatValidationErrors(errors) {
  if (!errors || typeof errors !== "object") return "";
  return Object.values(errors)
    .flat()
    .filter(Boolean)
    .join(" ");
}

// The company answers { success: false, error: 10000, message: "Commande
// inexistante" } for a parcel that was deleted on its side.
export function isMissingParcel(data) {
  if (!data || typeof data !== "object") return false;
  return (
    Number(data.error) === 10000 ||
    /inexistante|n'existe pas|not found/i.test(String(data.message || ""))
  );
}

// Stricter: only the company's own "Commande inexistante" answer. Used where
// the answer frees the order on its own, so a generic "not found" (a wrong
// address, a page that moved) can never pass for a deleted parcel.
export function isDeletedParcel(data) {
  if (!data || typeof data !== "object") return false;
  return Number(data.error) === 10000 || /inexistante/i.test(String(data.message || ""));
}

function extractApiError(data, status) {
  if (!data || typeof data !== "object") {
    return `Carrier API returned HTTP ${status}`;
  }
  const fieldErrors = formatValidationErrors(data.errors);
  if (fieldErrors) return fieldErrors;
  if (data.message) return String(data.message);
  return `Carrier API returned HTTP ${status}`;
}

// Seconds (or an HTTP date) from the Retry-After header, as milliseconds.
function retryAfterMs(response, attempt) {
  const header = response.headers?.get?.("retry-after");
  const seconds = Number(header);
  if (header && Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds, 60) * 1000;
  }
  const date = header ? Date.parse(header) : NaN;
  if (Number.isFinite(date)) {
    return Math.min(Math.max(date - Date.now(), 0), 60000);
  }
  return attempt * 4000;
}

// the "produit" label sent when the order is uploaded
export function carrierProductLabel(order) {
  const base = order.variantTitle
    ? `${order.productTitle} (${order.variantTitle})`
    : order.productTitle || "Order item";
  // "quantite" is only read by the carrier for stock orders (stock=1), so the
  // quantity goes in the product label for the driver to see
  const quantity = Number(order.quantity || 1);
  const mainLabel = quantity > 1 ? `${base} x${quantity}` : base;
  return (order.upsellTitle
    ? `${mainLabel} + ${order.upsellTitle}`
    : mainLabel
  ).slice(0, 255);
}

function buildCreatePayload(order) {
  const productLabel = carrierProductLabel(order);

  const payload = {
    reference: String(order.orderName || order.id).replace(/^#/, ""),
    nom_client: order.customerName,
    telephone: order.phone,
    adresse: order.address || order.commune,
    commune: order.commune,
    code_wilaya: Number(order.wilayaCode),
    montant: Number(order.total),
    produit: productLabel.slice(0, 255),
    type: 1,
    stop_desk: order.deliveryType === "desk" ? 1 : 0,
  };

  if (order.postalCode) payload.code_postal = order.postalCode;
  if (order.note) payload.remarque = String(order.note).slice(0, 255);
  if (order.fragile !== undefined) payload.fragile = order.fragile ? 1 : 0;
  return payload;
}

/* ---------------------------------------------------------------------- client */

/**
 * @param {{ baseUrl: string, token: string, fetchImpl?: typeof fetch, lookup?: typeof import("node:dns/promises").lookup, sleep?: (ms: number) => Promise<void>, timeoutMs?: number }} options
 */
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
  const doFetch = fetchImpl || ((input, init) => fetch(input, init));
  const wait = sleep || ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
  let hostChecked = false;

  // the company allows 50 requests per minute: wait and retry on "429"
  /**
   * @param {string} path
   * @param {Record<string, any>} [query]
   * @param {{ method?: string, body?: any, accept?: string, allowRedirect?: boolean }} [options]
   */
  async function request(
    path,
    query,
    { method = "GET", body, accept, allowRedirect = false } = {},
  ) {
    if (!hostChecked) {
      await assertPublicHost(host, lookup);
      hostChecked = true;
    }
    const url = new URL(base + path);
    for (const [key, value] of Object.entries(query || {})) {
      if (Array.isArray(value)) {
        for (const item of value) url.searchParams.append(key, String(item));
      } else if (value !== undefined && value !== null && value !== "") {
        url.searchParams.set(key, String(value));
      }
    }

    let response;
    for (let attempt = 1; attempt <= 4; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        response = await doFetch(url.toString(), {
          method,
          headers: {
            Accept: accept || "application/json",
            Authorization: `Bearer ${token}`,
            ...(body ? { "Content-Type": "application/json" } : {}),
          },
          body: body ? JSON.stringify(body) : undefined,
          redirect: "manual",
          signal: controller.signal,
        });
      } catch {
        throw new CarrierError("unreachable");
      } finally {
        clearTimeout(timer);
      }
      if (response.status === 429 && attempt < 4) {
        await wait(retryAfterMs(response, attempt));
        continue;
      }
      break;
    }
    if (!allowRedirect && response.status >= 300 && response.status < 400) {
      throw new CarrierError("redirect");
    }
    return response;
  }

  /**
   * @param {string} method
   * @param {string} path
   * @param {{ query?: Record<string, any>, body?: any }} [options]
   */
  async function requestJson(method, path, { query, body } = {}) {
    const response = await request(path, query, { method, body });
    const text = await response.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    return { ok: response.ok, status: response.status, data, raw: text };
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

    /* ---------------------------------------------------- order operations */

    async createOrder(order) {
      const res = await requestJson("POST", "/api/v1/create/order", {
        body: buildCreatePayload(order),
      });
      if (res.ok && res.data?.success === true && res.data?.tracking) {
        return { ok: true, tracking: String(res.data.tracking) };
      }
      return {
        ok: false,
        error: extractApiError(res.data, res.status),
        code: res.data?.error ?? null,
      };
    },

    // At most 100 orders per request. The answer's "results" are keyed by each
    // order's reference. A 422 can still hold created parcels next to the
    // rejected ones, so "results" is read whatever the HTTP status.
    async createOrders(orders) {
      if (orders.length > 100) {
        throw new CarrierError("too_many", "At most 100 orders per request.");
      }
      const keyed = {};
      orders.forEach((order, index) => {
        keyed[String(index)] = buildCreatePayload(order);
      });
      const res = await requestJson("POST", "/api/v1/create/orders", {
        body: { orders: keyed },
      });
      const resultsMap = res.data?.results;
      if (!resultsMap || typeof resultsMap !== "object") {
        return {
          ok: false,
          error: extractApiError(res.data, res.status),
          results: {},
        };
      }
      const parsed = {};
      for (const [ref, entry] of Object.entries(resultsMap)) {
        if (entry?.success === true && entry?.tracking) {
          parsed[ref] = { ok: true, tracking: String(entry.tracking) };
        } else {
          const msg =
            formatValidationErrors(entry) || entry?.message || "Failed";
          parsed[ref] = { ok: false, error: msg };
        }
      }
      return { ok: true, results: parsed };
    },

    async updateOrder(tracking, patch) {
      const res = await requestJson("POST", "/api/v1/update/order", {
        query: { tracking, ...patch },
      });
      if (res.ok && res.data?.success === true) {
        return { ok: true, message: res.data.message || "Commande modifiée" };
      }
      return {
        ok: false,
        error: extractApiError(res.data, res.status),
        code: res.data?.error ?? null,
      };
    },

    async deleteOrder(tracking) {
      const res = await requestJson("DELETE", "/api/v1/delete/order", {
        query: { tracking },
      });
      const succeeded =
        res.ok &&
        res.data?.success !== false &&
        !res.data?.error &&
        !res.data?.errors;
      if (succeeded) {
        return {
          ok: true,
          message: res.data?.message || "Commande supprimée",
        };
      }
      return {
        ok: false,
        error: extractApiError(res.data, res.status),
        code: res.data?.error ?? null,
        missing: isMissingParcel(res.data),
      };
    },

    async validOrder(tracking, askCollection = 0) {
      const res = await requestJson("POST", "/api/v1/valid/order", {
        query: { tracking, ask_collection: askCollection ? 1 : 0 },
      });
      if (res.ok && res.data?.success === true) {
        return { ok: true, message: res.data.message || "Commande expédiée" };
      }
      return { ok: false, error: extractApiError(res.data, res.status) };
    },

    // answers { "returned": "success" } or { "returned": "fail" }
    async validReturns(trackings) {
      const res = await requestJson("POST", "/api/v1/valid/returns", {
        body: { trackings: trackings.filter(Boolean) },
      });
      if (res.ok && res.data?.returned === "success") {
        return { ok: true, message: "Retours validés" };
      }
      return {
        ok: false,
        error:
          res.data?.returned === "fail"
            ? "No eligible parcel found (already received or not returned yet)."
            : extractApiError(res.data, res.status),
      };
    },

    async getOrderLabel(tracking) {
      let response = await request(
        "/api/v1/get/order/label",
        { tracking, api_token: token },
        {
          accept: "application/pdf, application/json",
          allowRedirect: true,
        },
      );

      // Some Ecotrack carriers redirect /get/order/label to a signed PDF URL.
      // Follow at most one HTTPS redirect after verifying the target host is public.
      if (response.status >= 300 && response.status < 400) {
        const loc = response.headers.get("location");
        if (!loc) return { ok: false, error: "Label redirect missing location." };
        const target = new URL(loc, base);
        normalizeBaseUrl(target.origin);
        await assertPublicHost(target.hostname, lookup);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), timeoutMs);
        try {
          response = await doFetch(target.toString(), {
            method: "GET",
            headers: {
              Accept: "application/pdf, application/json",
              ...(target.hostname === host
                ? { Authorization: `Bearer ${token}` }
                : {}),
            },
            redirect: "manual",
            signal: controller.signal,
          });
        } catch {
          return { ok: false, error: "Could not download label PDF." };
        } finally {
          clearTimeout(timer);
        }
      }

      const contentType = response.headers.get("content-type") || "";
      if (!response.ok) {
        const text = await response.text();
        let data = null;
        try {
          data = text ? JSON.parse(text) : null;
        } catch {
          data = null;
        }
        return { ok: false, error: extractApiError(data, response.status) };
      }
      if (contentType.includes("application/json")) {
        const data = await response.json();
        if (data?.pdf) {
          return {
            ok: true,
            contentType: "application/pdf",
            bytes: Buffer.from(data.pdf, "base64"),
          };
        }
        return { ok: false, error: extractApiError(data, response.status) };
      }
      return {
        ok: true,
        contentType: contentType || "application/pdf",
        bytes: Buffer.from(await response.arrayBuffer()),
      };
    },

    async addMaj(tracking, content) {
      const res = await requestJson("POST", "/api/v1/add/maj", {
        query: { tracking, content: String(content || "").slice(0, 255) },
      });
      if (res.ok && res.data?.success === true) {
        return { ok: true, message: res.data.message || "Mise à jour ajoutée" };
      }
      return { ok: false, error: extractApiError(res.data, res.status) };
    },

    async getMaj(tracking) {
      const res = await requestJson("GET", "/api/v1/get/maj", {
        query: { tracking },
      });
      if (res.ok && Array.isArray(res.data)) {
        return { ok: true, items: res.data };
      }
      return {
        ok: false,
        error: extractApiError(res.data, res.status),
        items: [],
      };
    },

    async askForOrderReturn(tracking) {
      const res = await requestJson("POST", "/api/v1/ask/for/order/return", {
        query: { tracking },
      });
      if (res.ok && res.data?.success === true) {
        return { ok: true, message: res.data.message || "Retour demandé" };
      }
      return {
        ok: false,
        error: extractApiError(res.data, res.status),
        code: res.data?.error ?? null,
      };
    },

    async getTrackingInfo(tracking) {
      const res = await requestJson("GET", "/api/v1/get/tracking/info", {
        query: { tracking },
      });
      if (res.ok && res.data && !res.data.errors && res.data.success !== false) {
        return { ok: true, info: res.data };
      }
      return {
        ok: false,
        error: extractApiError(res.data, res.status),
        missing: isDeletedParcel(res.data),
      };
    },

    async getTrackingsInfo(trackings) {
      const list = trackings.filter(Boolean);
      const res = await requestJson("GET", "/api/v1/get/trackings/info", {
        query: { "trackings[]": list },
      });
      if (res.ok && res.data && !res.data.errors) {
        return { ok: true, data: res.data };
      }
      return { ok: false, error: extractApiError(res.data, res.status) };
    },

    /** @param {{ page?: number, startDate?: string, endDate?: string, tracking?: string }} [options] */
    async getOrders({ page = 1, startDate, endDate, tracking } = {}) {
      const res = await requestJson("GET", "/api/v1/get/orders", {
        query: {
          page,
          start_date: startDate,
          end_date: endDate,
          tracking,
        },
      });
      if (!res.ok) {
        return {
          ok: false,
          error: extractApiError(res.data, res.status),
          orders: [],
        };
      }
      const rows = Array.isArray(res.data)
        ? res.data
        : Array.isArray(res.data?.data)
          ? res.data.data
          : [];
      return { ok: true, orders: rows };
    },

    // /get/orders/status: up to 100 trackings per request, and "status" is
    // required ("all" = every status). Besides the status, each parcel comes
    // with its delivery attempts (reason, driver, postponed date) and, for a
    // stop desk, the desk's contact details.
    async getOrdersStatus(trackings, statusFilter = "all") {
      const list = [...new Set(trackings.filter(Boolean))];
      if (list.length === 0) return { ok: true, statuses: {}, details: {} };

      const statuses = {};
      const details = {};
      let apiFailed = false;
      for (let i = 0; i < list.length; i += 100) {
        const chunk = list.slice(i, i + 100);
        const res = await requestJson("GET", "/api/v1/get/orders/status", {
          query: {
            api_token: token,
            trackings: chunk.join(","),
            status: statusFilter || "all",
          },
        });
        const data = res.data?.data;
        if (!res.ok || !data || typeof data !== "object" || Array.isArray(data)) {
          apiFailed = true;
          break;
        }
        for (const tracking of chunk) {
          const entry = data[tracking];
          if (!entry) continue;
          if (entry.status) statuses[tracking] = String(entry.status).trim();
          details[tracking] = normalizeStatusDetails(entry);
        }
      }
      if (!apiFailed) return { ok: true, statuses, details };

      // fallback: /api/v1/get/orders?tracking=... one parcel at a time
      // (slow because of the rate limit, so only for small batches)
      for (const tracking of list.slice(0, 20)) {
        const single = await this.getOrders({ tracking });
        if (!single.ok) return { ok: false, error: single.error, statuses };
        const match = single.orders.find((r) => r.tracking === tracking);
        if (match?.status) statuses[tracking] = String(match.status).trim();
      }
      return { ok: true, statuses, details };
    },
  };
}
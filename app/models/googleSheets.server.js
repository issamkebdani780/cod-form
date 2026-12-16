// Google Sheets: the merchant signs in with Google, links a spreadsheet for the
// placed orders and one for the abandoned orders, and chooses what goes in
// each column. Orders are then written to the sheet as they arrive.
//
// Google access uses the drive.file scope only: the app can open the
// spreadsheets it creates and the ones the merchant picks in Google's file
// picker, nothing else in their Drive. The refresh token is stored encrypted.
//
// Server settings (Google Cloud console):
//   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET  OAuth client (web application),
//       redirect URI: <SHOPIFY_APP_URL>/google/callback
//   GOOGLE_API_KEY, GOOGLE_APP_ID           for "Use existing" (Google Picker):
//       an API key and the project number
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import prisma from "../db.server";
import { decryptSecret, encryptSecret } from "./crypto.server";
import {
  DEFAULT_SHEET_COLUMNS,
  SHEET_KINDS,
  cleanColumns,
  headerRow,
  sheetRowFor,
} from "../lib/sheetFields";

const AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const REVOKE_URL = "https://oauth2.googleapis.com/revoke";
const USERINFO_URL = "https://openidconnect.googleapis.com/v1/userinfo";
const SHEETS_URL = "https://sheets.googleapis.com/v4/spreadsheets";
const DRIVE_FILE_SCOPE = "https://www.googleapis.com/auth/drive.file";
const SCOPES = ["openid", "email", DRIVE_FILE_SCOPE];
const STATE_TTL_MS = 60 * 60 * 1000;

// the tab the app writes to, in a spreadsheet it creates or one the merchant picked
const TAB_TITLES = { placed: "Orders", abandoned: "Abandoned orders" };
const LINKED_TAB_TITLES = { placed: "CODTrack orders", abandoned: "CODTrack abandoned" };

export class SheetsError extends Error {
  constructor(message, status = 0) {
    super(message);
    this.status = status;
  }
}

/* ------------------------------------------------------------ settings */
const appUrl = () => String(process.env.SHOPIFY_APP_URL || "").replace(/\/+$/, "");
export const appOrigin = () => {
  try {
    return new URL(appUrl()).origin;
  } catch {
    return "";
  }
};
export const redirectUri = () => `${appUrl()}/google/callback`;

export function googleSetup() {
  const clientId = process.env.GOOGLE_CLIENT_ID || "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET || "";
  const apiKey = process.env.GOOGLE_API_KEY || "";
  const appId = process.env.GOOGLE_APP_ID || "";
  return {
    clientId,
    clientSecret,
    apiKey,
    appId,
    ready: Boolean(clientId && clientSecret && appUrl()),
    pickerReady: Boolean(clientId && clientSecret && apiKey && appId),
  };
}

/* --------------------------------------------------------------- state */
// The popups (Google sign-in, file picker) are opened outside Shopify, so
// they carry a signed, short-lived note of the shop instead of a session.
function stateKey() {
  const secret = process.env.SHOPIFY_API_SECRET;
  if (!secret) throw new SheetsError("SHOPIFY_API_SECRET is not set.");
  return createHmac("sha256", secret).update("cod-form:google-state").digest();
}

export function signState(payload) {
  const body = Buffer.from(
    JSON.stringify({ ...payload, n: randomBytes(8).toString("hex"), exp: Date.now() + STATE_TTL_MS }),
  ).toString("base64url");
  const sig = createHmac("sha256", stateKey()).update(body).digest("base64url");
  return `${body}.${sig}`;
}

/** The payload of a state made by signState for this purpose, else null. */
export function readState(token, purpose) {
  const [body, sig] = String(token || "").split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", stateKey()).update(body).digest();
  const given = Buffer.from(sig, "base64url");
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (data.p !== purpose || !data.shop || !(data.exp > Date.now())) return null;
    return data;
  } catch {
    return null;
  }
}

/** The Google sign-in page for this shop (opened in a popup). */
export function googleAuthUrl(shop) {
  const { clientId } = googleSetup();
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri(),
    response_type: "code",
    scope: SCOPES.join(" "),
    access_type: "offline",
    // always a refresh token, even when the merchant connected before
    prompt: "consent select_account",
    include_granted_scopes: "true",
    state: signState({ p: "connect", shop }),
  });
  return `${AUTH_URL}?${params}`;
}

/** The file picker popup for this shop and sheet kind. */
export function pickerUrl(shop, kind) {
  return `/google/picker?state=${encodeURIComponent(signState({ p: "pick", shop, kind }))}`;
}

/* ------------------------------------------------------- stored settings */
function parseTarget(raw, kind) {
  if (!raw) return null;
  try {
    const t = JSON.parse(raw);
    if (!t?.spreadsheetId) return null;
    return {
      spreadsheetId: String(t.spreadsheetId),
      title: String(t.title || ""),
      url: String(t.url || ""),
      tab: String(t.tab || TAB_TITLES[kind]),
      sheetId: Number(t.sheetId) || 0,
      columns: cleanColumns(t.columns, kind),
    };
  } catch {
    return null;
  }
}

const targetField = (kind) => (kind === "abandoned" ? "abandonedJson" : "placedJson");
const checkKind = (kind) => {
  if (!SHEET_KINDS.includes(kind)) throw new SheetsError("Unknown sheet.");
};

/** What the Google Sheets page shows. */
export async function getSheetsState(shop) {
  const row = await prisma.googleSheets.findUnique({ where: { shop } });
  const connected = Boolean(row?.refreshToken);
  return {
    connected,
    email: connected ? row.email : "",
    lastError: row?.lastError || "",
    lastErrorAt: row?.lastErrorAt ? row.lastErrorAt.toISOString() : "",
    lastSyncAt: row?.lastSyncAt ? row.lastSyncAt.toISOString() : "",
    sheets: Object.fromEntries(
      SHEET_KINDS.map((kind) => [kind, connected ? parseTarget(row?.[targetField(kind)], kind) : null]),
    ),
  };
}

async function saveTarget(shop, kind, target) {
  await prisma.googleSheets.update({
    where: { shop },
    data: { [targetField(kind)]: target ? JSON.stringify(target) : "" },
  });
}

/* --------------------------------------------------------------- tokens */
const tokenCache = new Map(); // shop -> { token, exp }

async function postForm(url, fields) {
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(fields),
  });
  const json = await res.json().catch(() => ({}));
  return { ok: res.ok, json };
}

async function accessTokenFor(shop) {
  const cached = tokenCache.get(shop);
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;

  const row = await prisma.googleSheets.findUnique({ where: { shop } });
  if (!row?.refreshToken) throw new SheetsError("Sign in with Google first.");
  const { clientId, clientSecret } = googleSetup();
  const { ok, json } = await postForm(TOKEN_URL, {
    client_id: clientId,
    client_secret: clientSecret,
    refresh_token: decryptSecret(row.refreshToken),
    grant_type: "refresh_token",
  });
  if (!ok || !json.access_token) {
    if (json.error === "invalid_grant") {
      // the merchant removed the app's access in their Google account
      tokenCache.delete(shop);
      await prisma.googleSheets.update({
        where: { shop },
        data: {
          refreshToken: "",
          lastError: "Google access was removed. Sign in with Google again.",
          lastErrorAt: new Date(),
        },
      });
      throw new SheetsError("Google access was removed. Sign in with Google again.", 401);
    }
    throw new SheetsError(json.error_description || "Google did not give access.", 502);
  }
  tokenCache.set(shop, {
    token: json.access_token,
    exp: Date.now() + (Number(json.expires_in) || 3600) * 1000,
  });
  return json.access_token;
}

/** The token the file picker needs (the merchant's own, drive.file only). */
export const pickerToken = (shop) => accessTokenFor(shop);

async function google(shop, method, url, body) {
  const token = await accessTokenFor(shop);
  const res = await fetch(url, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401) tokenCache.delete(shop);
    const message =
      res.status === 404
        ? "The spreadsheet was not found: it may have been deleted."
        : res.status === 403
          ? "Google refused access to this spreadsheet."
          : json.error?.message || `Google Sheets error (${res.status}).`;
    throw new SheetsError(message, res.status);
  }
  return json;
}

/* -------------------------------------------------------------- connect */
/** Finishes the Google sign-in (the popup's callback). */
export async function connectFromCode(shop, code) {
  const { clientId, clientSecret } = googleSetup();
  if (!code) throw new SheetsError("Google did not send a sign-in code.");
  const { ok, json } = await postForm(TOKEN_URL, {
    code,
    client_id: clientId,
    client_secret: clientSecret,
    redirect_uri: redirectUri(),
    grant_type: "authorization_code",
  });
  if (!ok || !json.access_token) {
    throw new SheetsError(json.error_description || "Google sign-in failed. Try again.");
  }
  if (!String(json.scope || "").split(" ").includes(DRIVE_FILE_SCOPE)) {
    throw new SheetsError(
      "Allow CODTrack to see and edit its Google Sheets (the box on Google's screen), then try again.",
    );
  }
  if (!json.refresh_token) {
    throw new SheetsError("Google did not give lasting access. Try again.");
  }
  let email = "";
  try {
    const res = await fetch(USERINFO_URL, {
      headers: { Authorization: `Bearer ${json.access_token}` },
    });
    email = String((await res.json()).email || "").slice(0, 200);
  } catch {
    email = "";
  }

  const before = await prisma.googleSheets.findUnique({ where: { shop } });
  // another Google account can't open the first one's spreadsheets
  const sameAccount = before && before.email && before.email === email;
  const data = {
    email,
    refreshToken: encryptSecret(json.refresh_token),
    lastError: "",
    lastErrorAt: null,
    ...(sameAccount ? {} : { placedJson: "", abandonedJson: "" }),
  };
  await prisma.googleSheets.upsert({
    where: { shop },
    create: { shop, ...data },
    update: data,
  });
  tokenCache.set(shop, {
    token: json.access_token,
    exp: Date.now() + (Number(json.expires_in) || 3600) * 1000,
  });
  return { email };
}

/** Forgets the Google account (and asks Google to cancel the access). */
export async function disconnectGoogle(shop) {
  const row = await prisma.googleSheets.findUnique({ where: { shop } });
  tokenCache.delete(shop);
  if (row?.refreshToken) {
    try {
      await postForm(REVOKE_URL, { token: decryptSecret(row.refreshToken) });
    } catch {
      // the access is forgotten here anyway
    }
  }
  if (row) {
    await prisma.googleSheets.update({
      where: { shop },
      data: { refreshToken: "", email: "", placedJson: "", abandonedJson: "", lastError: "" },
    });
  }
}

/* --------------------------------------------------------------- sheets */
const quoteTab = (tab) => `'${String(tab).replace(/'/g, "''")}'`;
const valuesUrl = (id, range, suffix = "") =>
  `${SHEETS_URL}/${encodeURIComponent(id)}/values/${encodeURIComponent(range)}${suffix}`;

// Row 1 holds the column names (in bold, frozen).
async function writeHeader(shop, target) {
  await google(shop, "POST", valuesUrl(target.spreadsheetId, `${quoteTab(target.tab)}!1:1`, ":clear"), {});
  await google(
    shop,
    "PUT",
    valuesUrl(target.spreadsheetId, `${quoteTab(target.tab)}!A1`, "?valueInputOption=RAW"),
    { values: [headerRow(target.columns)] },
  );
  try {
    await google(shop, "POST", `${SHEETS_URL}/${encodeURIComponent(target.spreadsheetId)}:batchUpdate`, {
      requests: [
        {
          repeatCell: {
            range: { sheetId: target.sheetId, startRowIndex: 0, endRowIndex: 1 },
            cell: { userEnteredFormat: { textFormat: { bold: true } } },
            fields: "userEnteredFormat.textFormat.bold",
          },
        },
        {
          updateSheetProperties: {
            properties: { sheetId: target.sheetId, gridProperties: { frozenRowCount: 1 } },
            fields: "gridProperties.frozenRowCount",
          },
        },
      ],
    });
  } catch {
    // only the look of the header
  }
}

function previousColumns(state, kind) {
  return state?.[targetField(kind)] ? parseTarget(state[targetField(kind)], kind)?.columns : null;
}

/** Creates a new spreadsheet for this kind of orders and links it. */
export async function createSheet(shop, kind, title) {
  checkKind(kind);
  const name = String(title || "").trim().slice(0, 100) ||
    (kind === "abandoned" ? "Abandoned orders" : "COD orders");
  const row = await prisma.googleSheets.findUnique({ where: { shop } });
  const created = await google(shop, "POST", SHEETS_URL, {
    properties: { title: name },
    sheets: [{ properties: { title: TAB_TITLES[kind] } }],
  });
  const tab = created.sheets?.[0]?.properties;
  const target = {
    spreadsheetId: created.spreadsheetId,
    title: created.properties?.title || name,
    url: created.spreadsheetUrl || "",
    tab: tab?.title || TAB_TITLES[kind],
    sheetId: Number(tab?.sheetId) || 0,
    columns: previousColumns(row, kind) || [...DEFAULT_SHEET_COLUMNS[kind]],
  };
  await writeHeader(shop, target);
  await saveTarget(shop, kind, target);
  return target;
}

/**
 * Links a spreadsheet the merchant picked. The orders go to a tab of their
 * own (added if missing), so nothing the merchant wrote is overwritten.
 */
export async function linkSheet(shop, kind, spreadsheetId) {
  checkKind(kind);
  const id = String(spreadsheetId || "").trim();
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(id)) throw new SheetsError("Not a Google Sheet.");
  const row = await prisma.googleSheets.findUnique({ where: { shop } });
  const meta = await google(
    shop,
    "GET",
    `${SHEETS_URL}/${encodeURIComponent(id)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title)`,
  );
  const tabTitle = LINKED_TAB_TITLES[kind];
  let tab = (meta.sheets || []).map((s) => s.properties).find((p) => p?.title === tabTitle);
  if (!tab) {
    const added = await google(shop, "POST", `${SHEETS_URL}/${encodeURIComponent(id)}:batchUpdate`, {
      requests: [{ addSheet: { properties: { title: tabTitle } } }],
    });
    tab = added.replies?.[0]?.addSheet?.properties || { title: tabTitle, sheetId: 0 };
  }
  const target = {
    spreadsheetId: meta.spreadsheetId || id,
    title: meta.properties?.title || "",
    url: meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${id}/edit`,
    tab: tab.title,
    sheetId: Number(tab.sheetId) || 0,
    columns: previousColumns(row, kind) || [...DEFAULT_SHEET_COLUMNS[kind]],
  };
  await writeHeader(shop, target);
  await saveTarget(shop, kind, target);
  return target;
}

/** Stops writing to this spreadsheet (it stays in the merchant's Drive). */
export async function unlinkSheet(shop, kind) {
  checkKind(kind);
  await saveTarget(shop, kind, null);
}

/** Saves the columns and rewrites the column names in row 1. */
export async function saveColumns(shop, kind, columns) {
  checkKind(kind);
  const state = await getSheetsState(shop);
  const target = state.sheets[kind];
  if (!target) throw new SheetsError("Choose a spreadsheet first.");
  const next = { ...target, columns: cleanColumns(columns, kind) };
  await writeHeader(shop, next);
  await saveTarget(shop, kind, next);
  return next;
}

/* --------------------------------------------------------------- export */
async function recordError(shop, message) {
  await prisma.googleSheets
    .updateMany({
      where: { shop },
      data: { lastError: String(message).slice(0, 300), lastErrorAt: new Date() },
    })
    .catch(() => {});
}

// "'Orders'!A12:K12" -> 12
const rowOfRange = (range) => {
  const m = /![A-Z]+(\d+)/.exec(String(range || ""));
  return m ? Number(m[1]) : 0;
};

/**
 * Writes one order to its sheet. A placed order is added once at the bottom;
 * an abandoned order keeps its row, which is rewritten as the customer goes on.
 * Returns what happened ("off" when no sheet is linked).
 */
export async function syncOrderToSheet(shop, orderId, kind) {
  const row = await prisma.googleSheets.findUnique({ where: { shop } });
  if (!row?.refreshToken) return "off";
  const target = parseTarget(row[targetField(kind)], kind);
  if (!target) return "off";
  const order = await prisma.codOrder.findFirst({ where: { id: orderId, shop } });
  if (!order) return "gone";

  const values = [sheetRowFor(target.columns, order)];
  const [savedSheet, savedRow] = String(order.sheetRange || "").split("|");
  const rowNumber = savedSheet === target.spreadsheetId ? Number(savedRow) || 0 : 0;

  if (rowNumber > 1) {
    if (kind === "placed") return "done";
    await google(
      shop,
      "PUT",
      valuesUrl(target.spreadsheetId, `${quoteTab(target.tab)}!A${rowNumber}`, "?valueInputOption=RAW"),
      { values },
    );
  } else {
    const res = await google(
      shop,
      "POST",
      valuesUrl(
        target.spreadsheetId,
        `${quoteTab(target.tab)}!A1`,
        ":append?valueInputOption=RAW&insertDataOption=INSERT_ROWS",
      ),
      { values },
    );
    const added = rowOfRange(res.updates?.updatedRange);
    if (added > 0) {
      await prisma.codOrder.updateMany({
        where: { id: order.id },
        data: { sheetRange: `${target.spreadsheetId}|${added}` },
      });
    }
  }
  await prisma.googleSheets.update({
    where: { shop },
    data: { lastSyncAt: new Date(), lastError: "", lastErrorAt: null },
  });
  return rowNumber > 1 ? "updated" : "added";
}

// One write at a time per order: an abandoned order saved twice quickly gets
// one row, not two.
const queues = new Map();

/** Writes the order to its sheet in the background (never throws). */
export function queueSheetSync(shop, orderId, kind) {
  const key = `${shop}:${orderId}`;
  const next = (queues.get(key) || Promise.resolve())
    .then(() => syncOrderToSheet(shop, orderId, kind))
    .catch(async (error) => {
      console.error("Google Sheets export failed:", error?.message || error);
      await recordError(shop, error?.message || "Google Sheets export failed.");
      return "error";
    });
  queues.set(key, next);
  next.finally(() => {
    if (queues.get(key) === next) queues.delete(key);
  });
  return next;
}

/* ------------------------------------------------------------ popup page */
const escapeHtml = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/** The page shown in a popup at the end: tells the app page, then closes. */
export function popupPage({ ok, message }) {
  const payload = JSON.stringify({ type: "cod-google", ok: Boolean(ok), message }).replace(/</g, "\\u003c");
  const origin = JSON.stringify(appOrigin()).replace(/</g, "\\u003c");
  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>CODTrack · Google Sheets</title>
<style>body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;color:#202223;display:flex;min-height:90vh;align-items:center;justify-content:center;margin:0;padding:24px;text-align:center}
.box{max-width:360px}.icon{font-size:40px;margin-bottom:8px}p{line-height:1.5}button{margin-top:12px;padding:8px 16px;border-radius:8px;border:1px solid #c9cccf;background:#fff;cursor:pointer}</style></head>
<body><div class="box"><div class="icon">${ok ? "✅" : "⚠️"}</div><p>${escapeHtml(message)}</p>
<button type="button" onclick="window.close()">Close this window</button></div>
<script>
try { if (window.opener) window.opener.postMessage(${payload}, ${origin}); } catch (e) {}
${ok ? "setTimeout(function () { window.close(); }, 1500);" : ""}
</script></body></html>`;
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}

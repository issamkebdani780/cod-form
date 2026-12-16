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
//   GOOGLE_API_KEY                          for "Use existing" (Google Picker),
//       an API key of the same project (the project number is read from
//       the client id; GOOGLE_APP_ID is only needed if it can't be)
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import prisma from "../db.server";
import { decryptSecret, encryptSecret } from "./crypto.server";
import {
  DEFAULT_SHEET_COLUMNS,
  SHEET_KINDS,
  cleanColumns,
  guessColumns,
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
  // pasted values often carry spaces or quotes
  const env = (name) => String(process.env[name] || "").trim().replace(/^["']|["']$/g, "");
  const clientId = env("GOOGLE_CLIENT_ID");
  const clientSecret = env("GOOGLE_CLIENT_SECRET");
  const apiKey = env("GOOGLE_API_KEY");
  // The picker's app id is the Cloud project NUMBER of the OAuth client, which
  // starts its client id ("123456789012-abc.apps.googleusercontent.com"):
  // taken from there, so it always matches. GOOGLE_APP_ID is only a fallback.
  const appId = /^(\d+)-/.exec(clientId)?.[1] || env("GOOGLE_APP_ID");
  return {
    clientId,
    clientSecret,
    apiKey,
    appId,
    ready: Boolean(clientId && clientSecret && appUrl()),
    // the app id is the Cloud project NUMBER (digits): with anything else the
    // picker opens, but the file picked is not shared with the app
    pickerReady: Boolean(clientId && clientSecret && apiKey && /^\d+$/.test(appId)),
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
      // one of the merchant's own tabs (its row 1 is theirs: names kept)
      adopted: Boolean(t.adopted),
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
    // Google's own words, for the server log
    if (res.status >= 400) {
      console.error(`Google API ${method} ${res.status}:`, json.error?.message || "");
    }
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

// Row 1 holds the column names (in bold, frozen). In one of the merchant's
// own tabs only the names of our fields are written: the other cells of
// row 1 are theirs (`previous` = the columns before, to clear a moved name).
async function writeHeader(shop, target, previous = target.columns) {
  if (target.adopted) {
    await google(
      shop,
      "PUT",
      valuesUrl(target.spreadsheetId, `${quoteTab(target.tab)}!A1`, "?valueInputOption=RAW"),
      { values: [cellsForUpdate(target.columns, headerRow(target.columns), previous)] },
    );
    return;
  }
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

// the columns chosen before (not the ones matched to a merchant's own tab)
function previousColumns(state, kind) {
  const before = parseTarget(state?.[targetField(kind)], kind);
  return before && !before.adopted ? before.columns : null;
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
  let meta;
  try {
    meta = await readMeta(shop, id);
  } catch (error) {
    // the file exists (it was just picked): Google did not share it with the app
    if (error instanceof SheetsError && (error.status === 404 || error.status === 403)) {
      console.error(
        "A picked spreadsheet was not shared with the app: check that GOOGLE_API_KEY belongs to the same Cloud project as GOOGLE_CLIENT_ID.",
      );
      throw new SheetsError(
        "Google did not give CODTrack access to this spreadsheet. Choose it again; if it keeps happening, create a new spreadsheet instead.",
        error.status,
      );
    }
    throw error;
  }
  const tab = await appTab(shop, id, kind, meta);
  const target = {
    spreadsheetId: meta.spreadsheetId || id,
    title: meta.properties?.title || "",
    url: meta.spreadsheetUrl || `https://docs.google.com/spreadsheets/d/${id}/edit`,
    tab: tab.title,
    sheetId: tab.sheetId,
    columns: previousColumns(row, kind) || [...DEFAULT_SHEET_COLUMNS[kind]],
    adopted: false,
  };
  await writeHeader(shop, target);
  await saveTarget(shop, kind, target);
  return target;
}

const readMeta = (shop, id) =>
  google(
    shop,
    "GET",
    `${SHEETS_URL}/${encodeURIComponent(id)}?fields=spreadsheetId,spreadsheetUrl,properties.title,sheets.properties(sheetId,title)`,
  );

const tabsOf = (meta) =>
  (meta?.sheets || [])
    .map((s) => s.properties)
    .filter((p) => p && p.title)
    .map((p) => ({ sheetId: Number(p.sheetId) || 0, title: String(p.title) }));

// The app's own tab in a spreadsheet the merchant picked (added if missing).
async function appTab(shop, id, kind, meta) {
  const title = LINKED_TAB_TITLES[kind];
  const found = tabsOf(meta).find((t) => t.title === title);
  if (found) return found;
  const added = await google(shop, "POST", `${SHEETS_URL}/${encodeURIComponent(id)}:batchUpdate`, {
    requests: [{ addSheet: { properties: { title } } }],
  });
  const p = added.replies?.[0]?.addSheet?.properties;
  return { title: p?.title || title, sheetId: Number(p?.sheetId) || 0 };
}

async function currentTarget(shop, kind) {
  checkKind(kind);
  const target = (await getSheetsState(shop)).sheets[kind];
  if (!target) throw new SheetsError("Choose a spreadsheet first.");
  return target;
}

// the tab the app wrote to before the merchant chose one of theirs
const isAppTab = (target, tab, kind) =>
  tab.title === LINKED_TAB_TITLES[kind] || (!target.adopted && tab.sheetId === target.sheetId);

/** The tabs of the linked spreadsheet, to choose the one the orders go to. */
export async function listTabs(shop, kind) {
  const target = await currentTarget(shop, kind);
  const tabs = tabsOf(await readMeta(shop, target.spreadsheetId)).map((t) => ({
    ...t,
    app: isAppTab(target, t, kind),
  }));
  // the app's tab can be (re)added
  if (!tabs.some((t) => t.app)) tabs.push({ sheetId: -1, title: LINKED_TAB_TITLES[kind], app: true });
  return { current: target.sheetId, tabs };
}

/**
 * The orders now go to this tab. In one of the merchant's tabs, row 1 is
 * read and its names matched to our fields (their names are kept); new
 * orders go under it, and the rows already there are not touched.
 * sheetId -1 = the app's own tab (added again if it was deleted).
 */
export async function chooseTab(shop, kind, sheetId, formFields = []) {
  const target = await currentTarget(shop, kind);
  const meta = await readMeta(shop, target.spreadsheetId);
  const wanted = Number(sheetId);
  const tab = tabsOf(meta).find((t) => wanted >= 0 && t.sheetId === wanted);
  if (wanted >= 0 && !tab) throw new SheetsError("This tab is no longer in the spreadsheet.");

  if (!tab || isAppTab(target, tab, kind)) {
    const own = tab || (await appTab(shop, target.spreadsheetId, kind, meta));
    const next = {
      ...target,
      tab: own.title,
      sheetId: own.sheetId,
      columns: target.adopted ? [...DEFAULT_SHEET_COLUMNS[kind]] : target.columns,
      adopted: false,
    };
    await writeHeader(shop, next);
    await saveTarget(shop, kind, next);
    return next;
  }

  const res = await google(shop, "GET", valuesUrl(target.spreadsheetId, `${quoteTab(tab.title)}!1:1`));
  const names = (res.values?.[0] || []).map((v) => String(v ?? ""));
  const guessed = guessColumns(names, formFields);
  const matched = guessed.some((k) => k !== "empty");
  const next = {
    ...target,
    tab: tab.title,
    sheetId: tab.sheetId,
    // nothing recognised (or row 1 is blank): our columns go after theirs
    columns: cleanColumns(matched ? guessed : [...guessed, ...DEFAULT_SHEET_COLUMNS[kind]], kind),
    adopted: true,
  };
  if (!matched) await writeHeader(shop, next, guessed);
  await saveTarget(shop, kind, next);
  return next;
}

/** Stops writing to this spreadsheet (it stays in the merchant's Drive). */
export async function unlinkSheet(shop, kind) {
  checkKind(kind);
  await saveTarget(shop, kind, null);
}

/**
 * Saves the columns and rewrites the column names in row 1. The orders
 * already in the sheet are then rewritten in the new order (in the
 * background: it can be thousands of rows).
 */
export async function saveColumns(shop, kind, columns) {
  checkKind(kind);
  const state = await getSheetsState(shop);
  const target = state.sheets[kind];
  if (!target) throw new SheetsError("Choose a spreadsheet first.");
  const next = { ...target, columns: cleanColumns(columns, kind) };
  await writeHeader(shop, next, target.columns);
  await saveTarget(shop, kind, next);
  if (JSON.stringify(next.columns) !== JSON.stringify(target.columns)) {
    runQueued(shop, () => rewriteSheetRows(shop, kind, next, target.columns));
  }
  return next;
}

/* --------------------------------------------------------------- export */
// New orders go at the top (row 2, under the column names). Each order's row
// carries a hidden marker (developer metadata) that moves with it when rows
// are added above or deleted, so the row can be found again to update it.
const ROW_KEY = "codtrack_order";
const REFRESH_DELAY_MS = 2000;
const BATCH_SIZE = 100;

// The marker's value: "<order id>:<tab id>", as the marker is seen from the
// whole spreadsheet (an order written to two tabs has two rows).
// Rows written before tabs could be chosen carry the order id alone.
const rowValue = (orderId, sheetId) => `${orderId}:${sheetId}`;
const rowFilter = (value) => ({
  developerMetadataLookup: {
    metadataKey: ROW_KEY,
    metadataValue: String(value),
    locationType: "ROW",
  },
});
const isLegacyMarker = (order) => /\|row$/.test(String(order.sheetRange || ""));
const orderRowFilter = (order, target) =>
  rowFilter(isLegacyMarker(order) ? order.id : rowValue(order.id, target.sheetId));
const batchUrl = (id) => `${SHEETS_URL}/${encodeURIComponent(id)}:batchUpdate`;
// "<spreadsheet id>|row|<tab id>": the order has a marked row in that tab.
// "<spreadsheet id>|row" (before tabs could be chosen) = in the app's tab.
const MARKED = "row";
const markerOf = (target) => `${target.spreadsheetId}|${MARKED}|${target.sheetId}`;
const markersOf = (target) =>
  target.adopted ? [markerOf(target)] : [markerOf(target), `${target.spreadsheetId}|${MARKED}`];
const markedIn = (order, target) => markersOf(target).includes(order.sheetRange);
// An empty column is the merchant's: never written over (null = left as is).
// After a change of columns (previous = the old ones), a cell that held one
// of our fields and is now empty, or past the last column, is cleared.
const isEmptyAt = (columns, i) => i >= columns.length || columns[i] === "empty";
function cellsForUpdate(columns, values, previous = columns) {
  const width = Math.max(columns.length, previous.length);
  return Array.from({ length: width }, (_, i) => {
    if (!isEmptyAt(columns, i)) return values[i] ?? "";
    return isEmptyAt(previous, i) ? null : "";
  });
}
const kindOf = (order) => (order.status === "abandoned" ? "abandoned" : "placed");

async function recordError(shop, message) {
  await prisma.googleSheets
    .updateMany({
      where: { shop },
      data: { lastError: String(message).slice(0, 300), lastErrorAt: new Date() },
    })
    .catch(() => {});
}

async function recordSuccess(shop) {
  await prisma.googleSheets.updateMany({
    where: { shop },
    data: { lastSyncAt: new Date(), lastError: "", lastErrorAt: null },
  });
}

async function linkedTarget(shop, kind) {
  const row = await prisma.googleSheets.findUnique({ where: { shop } });
  if (!row?.refreshToken) return null;
  return parseTarget(row[targetField(kind)], kind);
}

async function insertTopRow(shop, target, orderId, values) {
  const sheetId = target.sheetId;
  const rows = { startIndex: 1, endIndex: 2 };
  await google(shop, "POST", batchUrl(target.spreadsheetId), {
    requests: [
      {
        insertDimension: {
          range: { sheetId, dimension: "ROWS", ...rows },
          // like the rows below it, not like the bold column names
          inheritFromBefore: false,
        },
      },
      {
        updateCells: {
          start: { sheetId, rowIndex: 1, columnIndex: 0 },
          rows: [
            {
              values: values.map((v) =>
                typeof v === "number"
                  ? { userEnteredValue: { numberValue: v } }
                  : { userEnteredValue: { stringValue: String(v ?? "") } },
              ),
            },
          ],
          fields: "userEnteredValue",
        },
      },
      {
        createDeveloperMetadata: {
          developerMetadata: {
            metadataKey: ROW_KEY,
            metadataValue: rowValue(orderId, sheetId),
            location: { dimensionRange: { sheetId, dimension: "ROWS", ...rows } },
            visibility: "PROJECT",
          },
        },
      },
    ],
  });
}

/** Rewrites the marked rows of these orders; returns how many were found. */
async function updateMarkedRows(shop, target, orders, previous = target.columns) {
  let updated = 0;
  for (let i = 0; i < orders.length; i += BATCH_SIZE) {
    const res = await google(
      shop,
      "POST",
      `${SHEETS_URL}/${encodeURIComponent(target.spreadsheetId)}/values:batchUpdateByDataFilter`,
      {
        valueInputOption: "RAW",
        data: orders.slice(i, i + BATCH_SIZE).map((order) => ({
          dataFilter: orderRowFilter(order, target),
          majorDimension: "ROWS",
          values: [cellsForUpdate(target.columns, sheetRowFor(target.columns, order), previous)],
        })),
      },
    );
    updated += Number(res.totalUpdatedRows) || 0;
  }
  return updated;
}

/**
 * Writes one order to its sheet: a new row at the top the first time, then
 * the same row is rewritten (an abandoned order while the customer types).
 * A row the merchant deleted is not added back.
 */
export async function syncOrderToSheet(shop, orderId, kind) {
  const target = await linkedTarget(shop, kind);
  if (!target) return "off";
  const order = await prisma.codOrder.findFirst({ where: { id: orderId, shop } });
  if (!order) return "gone";

  let result;
  if (markedIn(order, target)) {
    result = (await updateMarkedRows(shop, target, [order])) > 0 ? "updated" : "deleted";
  } else {
    await insertTopRow(shop, target, order.id, sheetRowFor(target.columns, order));
    await prisma.codOrder.updateMany({
      where: { id: order.id },
      data: { sheetRange: markerOf(target) },
    });
    result = "added";
  }
  await recordSuccess(shop);
  return result;
}

/**
 * Brings the rows of these orders up to date (status, delivery, edits).
 * Only orders already in the linked sheet: none is added.
 */
export async function refreshSheetRows(shop, orderIds) {
  const ids = [...new Set((orderIds || []).map(String))];
  if (ids.length === 0) return 0;
  const row = await prisma.googleSheets.findUnique({ where: { shop } });
  if (!row?.refreshToken) return 0;
  const orders = await prisma.codOrder.findMany({ where: { shop, id: { in: ids } } });
  let updated = 0;
  for (const kind of SHEET_KINDS) {
    const target = parseTarget(row[targetField(kind)], kind);
    if (!target) continue;
    const mine = orders.filter((o) => kindOf(o) === kind && markedIn(o, target));
    if (mine.length > 0) updated += await updateMarkedRows(shop, target, mine);
  }
  if (updated > 0) await recordSuccess(shop);
  return updated;
}

/**
 * The columns changed: every order already in the sheet is rewritten with
 * the new columns (`previous` = the old ones, to clear what moved away).
 */
export async function rewriteSheetRows(shop, kind, columnsTarget, previous) {
  const target = await linkedTarget(shop, kind);
  // another sheet or tab was chosen meanwhile: its rows are not these
  if (
    !target ||
    target.spreadsheetId !== columnsTarget.spreadsheetId ||
    target.sheetId !== columnsTarget.sheetId
  ) {
    return 0;
  }
  const orders = await prisma.codOrder.findMany({
    where: {
      shop,
      sheetRange: { in: markersOf(target) },
      status: kind === "abandoned" ? "abandoned" : { not: "abandoned" },
    },
  });
  if (orders.length === 0) return 0;
  const updated = await updateMarkedRows(
    shop,
    { ...target, columns: columnsTarget.columns },
    orders,
    previous,
  );
  await recordSuccess(shop);
  return updated;
}

/** Deletes the rows of these orders from the sheet (abandoned orders that were ordered). */
export async function removeSheetRows(shop, orderIds, kind) {
  const ids = [...new Set((orderIds || []).map(String))];
  const target = ids.length > 0 ? await linkedTarget(shop, kind) : null;
  if (!target) return 0;
  const found = await google(
    shop,
    "POST",
    `${SHEETS_URL}/${encodeURIComponent(target.spreadsheetId)}/developerMetadata:search`,
    {
      // in the linked tab (and rows from before tabs could be chosen)
      dataFilters: ids.flatMap((id) =>
        target.adopted
          ? [rowFilter(rowValue(id, target.sheetId))]
          : [rowFilter(rowValue(id, target.sheetId)), rowFilter(id)],
      ),
    },
  );
  const ranges = (found.matchedDeveloperMetadata || [])
    .map((m) => m.developerMetadata?.location?.dimensionRange)
    .filter((r) => r && Number.isInteger(r.startIndex))
    // from the bottom up, so the rows still to delete do not move
    .sort((a, b) => b.startIndex - a.startIndex);
  if (ranges.length === 0) return 0;
  await google(shop, "POST", batchUrl(target.spreadsheetId), {
    requests: ranges.map((r) => ({
      deleteDimension: {
        range: { sheetId: r.sheetId, dimension: "ROWS", startIndex: r.startIndex, endIndex: r.endIndex },
      },
    })),
  });
  return ranges.length;
}

// One Google job at a time per shop, in order: a row is added before it is
// updated, and two quick saves of an abandoned order make one row.
const queues = new Map();

function runQueued(shop, job) {
  const next = (queues.get(shop) || Promise.resolve())
    .then(job)
    .catch(async (error) => {
      console.error("Google Sheets export failed:", error?.message || error);
      await recordError(shop, error?.message || "Google Sheets export failed.");
      return "error";
    });
  queues.set(shop, next);
  next.finally(() => {
    if (queues.get(shop) === next) queues.delete(shop);
  });
  return next;
}

/** Writes the order to its sheet in the background (never throws). */
export function queueSheetSync(shop, orderId, kind) {
  return runQueued(shop, () => syncOrderToSheet(shop, orderId, kind));
}

/** Removes the rows of these orders in the background (never throws). */
export function queueSheetRemove(shop, orderIds, kind) {
  if (!orderIds?.length) return Promise.resolve(0);
  return runQueued(shop, () => removeSheetRows(shop, orderIds, kind));
}

// Changes are gathered for a moment and sent together: a delivery sync that
// changes 30 parcels updates their rows in one request.
const pendingRefresh = new Map(); // shop -> { ids, timer }

/** The order(s) changed: their rows are updated a moment later (never throws). */
export function queueSheetRefresh(shop, orderIds) {
  const list = (Array.isArray(orderIds) ? orderIds : [orderIds]).filter(Boolean).map(String);
  if (!shop || list.length === 0) return;
  const pending = pendingRefresh.get(shop) || { ids: new Set(), timer: null };
  list.forEach((id) => pending.ids.add(id));
  clearTimeout(pending.timer);
  pending.timer = setTimeout(() => flushSheetRefresh(shop), REFRESH_DELAY_MS);
  pending.timer.unref?.();
  pendingRefresh.set(shop, pending);
}

/** Sends the waiting updates of this shop now (also used by the tests). */
export function flushSheetRefresh(shop) {
  const pending = pendingRefresh.get(shop);
  if (!pending) return queues.get(shop) || Promise.resolve(0);
  pendingRefresh.delete(shop);
  clearTimeout(pending.timer);
  const ids = [...pending.ids];
  return runQueued(shop, () => refreshSheetRows(shop, ids));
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

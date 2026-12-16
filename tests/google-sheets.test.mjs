// Google Sheets export: sign in with Google, link a spreadsheet, choose the
// columns, and orders written to the sheet as they arrive.
// A fake Prisma client and a fake Google (fetch) are used: no network.
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

process.env.SHOPIFY_API_SECRET ||= "test-secret";
process.env.SHOPIFY_APP_URL = "https://codtrack.example";
process.env.GOOGLE_CLIENT_ID = "client-id.apps.googleusercontent.com";
process.env.GOOGLE_CLIENT_SECRET = "client-secret";
process.env.GOOGLE_API_KEY = "api-key";
process.env.GOOGLE_APP_ID = "123456789";

/* ------------------------------------------------------------ fake Prisma */
const SHOP = "test.myshopify.com";
let db;
const matches = (row, where = {}) => Object.entries(where).every(([k, v]) => row[k] === v);
const table = (name) => ({
  findUnique: async ({ where }) => (db[name] || []).find((r) => matches(r, where)) || null,
  findFirst: async ({ where }) => (db[name] || []).find((r) => matches(r, where)) || null,
  upsert: async ({ where, create, update }) => {
    const row = (db[name] || []).find((r) => matches(r, where));
    if (row) return Object.assign(row, update);
    (db[name] ||= []).push({ ...create });
    return create;
  },
  update: async ({ where, data }) => Object.assign(db[name].find((r) => matches(r, where)), data),
  updateMany: async ({ where, data }) => {
    const rows = (db[name] || []).filter((r) => matches(r, where));
    rows.forEach((r) => Object.assign(r, data));
    return { count: rows.length };
  },
});
globalThis.prismaGlobal = new Proxy({}, { get: (_t, name) => table(String(name)) });

const sheets = await import("../app/models/googleSheets.server.js");
const fields = await import("../app/lib/sheetFields.js");
const { encryptSecret, decryptSecret } = await import("../app/models/crypto.server.js");

/* ------------------------------------------------------------ fake Google */
let calls;
let google; // what the fake answers
const answer = (status, body) => ({ ok: status < 400, status, json: async () => body });
globalThis.fetch = async (url, opts = {}) => {
  const u = String(url);
  const method = opts.method || "GET";
  const body =
    opts.body instanceof URLSearchParams
      ? Object.fromEntries(opts.body)
      : opts.body
        ? JSON.parse(opts.body)
        : null;
  calls.push({ method, url: decodeURIComponent(u), body });
  if (u.startsWith("https://oauth2.googleapis.com/token")) {
    if (body.grant_type === "refresh_token") return google.refresh();
    return google.exchange(body);
  }
  if (u.startsWith("https://oauth2.googleapis.com/revoke")) return answer(200, {});
  if (u.startsWith("https://openidconnect.googleapis.com")) return answer(200, { email: google.email });
  if (u.endsWith("/v4/spreadsheets") && method === "POST") {
    return answer(200, {
      spreadsheetId: "SHEET_NEW_0123456789abcdef",
      spreadsheetUrl: "https://docs.google.com/spreadsheets/d/SHEET_NEW/edit",
      properties: { title: body.properties.title },
      sheets: [{ properties: { sheetId: 0, title: body.sheets[0].properties.title } }],
    });
  }
  if (u.includes(":append")) {
    google.rows += 1;
    return answer(200, { updates: { updatedRange: `'Orders'!A${google.rows}:K${google.rows}` } });
  }
  if (u.includes("?fields=")) return answer(google.metaStatus || 200, google.meta);
  if (u.includes(":batchUpdate") && body.requests[0].addSheet) {
    return answer(200, { replies: [{ addSheet: { properties: { sheetId: 77, title: body.requests[0].addSheet.properties.title } } }] });
  }
  return answer(200, {});
};

const connected = (extra = {}) => {
  db.googleSheets = [
    {
      shop: SHOP,
      email: "merchant@example.com",
      refreshToken: encryptSecret("refresh-1"),
      placedJson: "",
      abandonedJson: "",
      lastError: "",
      ...extra,
    },
  ];
};
const linked = (kind, columns) =>
  JSON.stringify({ spreadsheetId: "SHEET_A_0123456789abcdef", title: "Orders", url: "u", tab: "Orders", sheetId: 0, columns });
const order = (patch = {}) => ({
  id: "o1",
  shop: SHOP,
  orderName: "#2001",
  createdAt: new Date("2026-12-16T11:44:00Z"),
  customerName: "Amine Ben Ali",
  phone: "0550123456",
  wilayaCode: 16,
  wilayaName: "Alger",
  commune: "Bab Ezzouar",
  address: "",
  deliveryType: "desk",
  productTitle: "Sneakers",
  variantTitle: "42",
  quantity: 2,
  upsellTitle: "",
  shipping: 400,
  discount: 780,
  total: 7420,
  note: "Pointure: 42 large\nCouleur: noir",
  shopifyOrderId: "gid://shopify/Order/555",
  attribution: JSON.stringify({ productId: "7", variantId: "61", sourceUrl: "https://shop/p", offers: { tierTitle: "2 pieces -10%", promoCode: "" } }),
  sheetRange: "",
  status: "new",
  ...patch,
});
const sheetCalls = () => calls.filter((c) => c.url.includes("sheets.googleapis.com"));

beforeEach(() => {
  db = { googleSheets: [], codOrder: [], formTemplate: [] };
  calls = [];
  google = {
    email: "merchant@example.com",
    rows: 1,
    meta: null,
    refresh: () => answer(200, { access_token: "access-1", expires_in: 3600 }),
    exchange: () =>
      answer(200, {
        access_token: "access-1",
        expires_in: 3600,
        refresh_token: "refresh-new",
        scope: "openid https://www.googleapis.com/auth/userinfo.email https://www.googleapis.com/auth/drive.file",
      }),
  };
});

/* ----------------------------------------------------------------- tests */
describe("the columns and the cells of an order", () => {
  it("each field gives the order's value; a phone keeps its leading 0", () => {
    const row = fields.sheetRowFor(
      ["date", "order_number", "full_name", "first_name", "last_name", "phone", "phone_intl", "wilaya", "commune", "delivery_type", "product_variant", "quantity", "products_total", "total", "offer", "field:Pointure", "empty", "shopify_id", "variant_id"],
      order(),
    );
    assert.deepEqual(row, [
      "2026-12-16 12:44", "#2001", "Amine Ben Ali", "Amine", "Ben Ali", "0550123456", "+213550123456",
      "16 - Alger", "Bab Ezzouar", "Stop desk", "Sneakers - 42", 2, 7020, 7420, "2 pieces -10%",
      "42 large", "", "555", "61",
    ]);
  });

  it("column names: the field's name, an empty column keeps its letter", () => {
    assert.deepEqual(fields.headerRow(["date", "empty", "field:Pointure"]), ["Date & time", "Column B", "Pointure"]);
    assert.equal(fields.columnLetter(0), "A");
    assert.equal(fields.columnLetter(25), "Z");
    assert.equal(fields.columnLetter(26), "AA");
  });

  it("saved columns are cleaned: unknown fields become empty, defaults when none", () => {
    assert.deepEqual(fields.cleanColumns(["date", "hack", "field:"]), ["date", "empty", "empty"]);
    assert.deepEqual(fields.cleanColumns([], "abandoned"), fields.DEFAULT_SHEET_COLUMNS.abandoned);
    assert.equal(fields.cleanColumns(Array(40).fill("date")).length, fields.MAX_SHEET_COLUMNS);
  });
});

describe("the popups' signed links", () => {
  it("a state is read back for its purpose only, and can't be changed", () => {
    const token = sheets.signState({ p: "pick", shop: SHOP, kind: "placed" });
    assert.equal(sheets.readState(token, "pick").shop, SHOP);
    assert.equal(sheets.readState(token, "connect"), null);
    const [body, sig] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body, "base64url")), shop: "other.myshopify.com" })).toString("base64url");
    assert.equal(sheets.readState(`${forged}.${sig}`, "pick"), null);
    assert.equal(sheets.readState("nonsense", "pick"), null);
  });

  it("the Google sign-in asks for drive.file only, offline, back to the app", () => {
    const url = new URL(sheets.googleAuthUrl(SHOP));
    assert.equal(url.searchParams.get("scope"), "openid email https://www.googleapis.com/auth/drive.file");
    assert.equal(url.searchParams.get("access_type"), "offline");
    assert.equal(url.searchParams.get("redirect_uri"), "https://codtrack.example/google/callback");
    assert.equal(sheets.readState(url.searchParams.get("state"), "connect").shop, SHOP);
  });
});

describe("signing in with Google", () => {
  it("keeps the email and the refresh token (encrypted)", async () => {
    const res = await sheets.connectFromCode(SHOP, "code-1");
    assert.equal(res.email, "merchant@example.com");
    const row = db.googleSheets[0];
    assert.notEqual(row.refreshToken, "refresh-new");
    assert.equal(decryptSecret(row.refreshToken), "refresh-new");
    assert.equal((await sheets.getSheetsState(SHOP)).connected, true);
  });

  it("refused when the merchant unticks the Sheets access", async () => {
    google.exchange = () => answer(200, { access_token: "a", refresh_token: "r", scope: "openid email" });
    await assert.rejects(sheets.connectFromCode(SHOP, "code-1"), /Allow CODTrack/);
    assert.equal(db.googleSheets.length, 0);
  });

  it("another Google account: the linked sheets are forgotten (it can't open them)", async () => {
    connected({ placedJson: linked("placed", ["date"]) });
    google.email = "other@example.com";
    await sheets.connectFromCode(SHOP, "code-2");
    assert.equal((await sheets.getSheetsState(SHOP)).sheets.placed, null);
  });

  it("disconnect: access revoked at Google, token and sheets forgotten", async () => {
    connected({ placedJson: linked("placed", ["date"]) });
    await sheets.disconnectGoogle(SHOP);
    assert.ok(calls.some((c) => c.url.startsWith("https://oauth2.googleapis.com/revoke")));
    const state = await sheets.getSheetsState(SHOP);
    assert.equal(state.connected, false);
    assert.equal(db.googleSheets[0].placedJson, "");
  });
});

describe("choosing the spreadsheet", () => {
  it("Create new: the spreadsheet is made with the default columns in row 1", async () => {
    connected();
    const target = await sheets.createSheet(SHOP, "placed", "COD 2026");
    assert.equal(target.title, "COD 2026");
    assert.equal(target.tab, "Orders");
    assert.deepEqual(target.columns, fields.DEFAULT_SHEET_COLUMNS.placed);
    const header = sheetCalls().find((c) => c.method === "PUT");
    assert.match(header.url, /'Orders'!A1\?valueInputOption=RAW$/);
    assert.deepEqual(header.body.values[0], fields.headerRow(fields.DEFAULT_SHEET_COLUMNS.placed));
    assert.equal(JSON.parse(db.googleSheets[0].placedJson).spreadsheetId, "SHEET_NEW_0123456789abcdef");
  });

  it("Use existing: the orders get a tab of their own (nothing overwritten)", async () => {
    connected();
    google.meta = {
      spreadsheetId: "SHEET_MINE_0123456789abcdef",
      spreadsheetUrl: "https://docs.google.com/spreadsheets/d/SHEET_MINE/edit",
      properties: { title: "My shop" },
      sheets: [{ properties: { sheetId: 0, title: "Stock" } }],
    };
    const target = await sheets.linkSheet(SHOP, "abandoned", "SHEET_MINE_0123456789abcdef");
    assert.equal(target.tab, "CODTrack abandoned");
    assert.equal(target.sheetId, 77);
    assert.ok(!sheetCalls().some((c) => c.url.includes("'Stock'")), "the merchant's tab is not touched");
  });

  it("Use existing again: the app's tab is reused", async () => {
    connected();
    google.meta = {
      spreadsheetId: "SHEET_MINE_0123456789abcdef",
      properties: { title: "My shop" },
      sheets: [{ properties: { sheetId: 9, title: "CODTrack orders" } }],
    };
    const target = await sheets.linkSheet(SHOP, "placed", "SHEET_MINE_0123456789abcdef");
    assert.equal(target.sheetId, 9);
    assert.ok(!sheetCalls().some((c) => c.body?.requests?.[0]?.addSheet));
  });

  it("not a spreadsheet id: refused before asking Google", async () => {
    connected();
    await assert.rejects(sheets.linkSheet(SHOP, "placed", "../../x"), /Not a Google Sheet/);
  });

  it("saving the columns rewrites row 1", async () => {
    connected({ placedJson: linked("placed", ["date"]) });
    await sheets.saveColumns(SHOP, "placed", ["phone", "field:Pointure", "nope"]);
    assert.deepEqual(JSON.parse(db.googleSheets[0].placedJson).columns, ["phone", "field:Pointure", "empty"]);
    const header = sheetCalls().find((c) => c.method === "PUT");
    assert.deepEqual(header.body.values[0], ["Phone", "Pointure", "Column C"]);
  });
});

describe("orders written to the sheet", () => {
  it("a placed order is added once, at the bottom", async () => {
    connected({ placedJson: linked("placed", ["order_number", "phone", "total"]) });
    db.codOrder = [order()];
    assert.equal(await sheets.syncOrderToSheet(SHOP, "o1", "placed"), "added");
    const append = sheetCalls().find((c) => c.url.includes(":append"));
    assert.match(append.url, /'Orders'!A1:append\?valueInputOption=RAW&insertDataOption=INSERT_ROWS/);
    assert.deepEqual(append.body.values, [["#2001", "0550123456", 7420]]);
    assert.equal(db.codOrder[0].sheetRange, "SHEET_A_0123456789abcdef|2");
    assert.equal(await sheets.syncOrderToSheet(SHOP, "o1", "placed"), "done");
    assert.equal(sheetCalls().filter((c) => c.url.includes(":append")).length, 1);
  });

  it("an abandoned order keeps its row: later changes rewrite it", async () => {
    connected({ abandonedJson: linked("abandoned", ["full_name", "phone"]) });
    db.codOrder = [order({ status: "abandoned", orderName: "" })];
    await sheets.syncOrderToSheet(SHOP, "o1", "abandoned");
    db.codOrder[0].customerName = "Amine B";
    assert.equal(await sheets.syncOrderToSheet(SHOP, "o1", "abandoned"), "updated");
    const put = sheetCalls().filter((c) => c.method === "PUT").pop();
    assert.match(put.url, /'Orders'!A2\?valueInputOption=RAW$/);
    assert.deepEqual(put.body.values, [["Amine B", "0550123456"]]);
  });

  it("nothing linked, or not connected: nothing is sent", async () => {
    connected();
    db.codOrder = [order()];
    assert.equal(await sheets.syncOrderToSheet(SHOP, "o1", "placed"), "off");
    db.googleSheets = [];
    assert.equal(await sheets.syncOrderToSheet(SHOP, "o1", "placed"), "off");
    assert.equal(sheetCalls().length, 0);
  });

  it("access removed in Google: the page asks to sign in again", async () => {
    connected({ placedJson: linked("placed", ["phone"]) });
    db.codOrder = [order()];
    google.refresh = () => answer(400, { error: "invalid_grant" });
    // a fresh shop name: no access token cached by the earlier tests
    db.googleSheets[0].shop = "other.myshopify.com";
    db.codOrder[0].shop = "other.myshopify.com";
    assert.equal(await sheets.queueSheetSync("other.myshopify.com", "o1", "placed"), "error");
    assert.equal(db.googleSheets[0].refreshToken, "");
    assert.match(db.googleSheets[0].lastError, /Sign in with Google again/);
  });

  it("a Google error is shown on the page, never thrown at the order", async () => {
    connected({ placedJson: linked("placed", ["phone"]) });
    db.codOrder = [order()];
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) =>
      String(url).includes(":append") ? answer(404, { error: { message: "gone" } }) : realFetch(url, opts);
    try {
      assert.equal(await sheets.queueSheetSync(SHOP, "o1", "placed"), "error");
      assert.match(db.googleSheets[0].lastError, /not found/);
    } finally {
      globalThis.fetch = realFetch;
    }
  });
});

const callback = await import("../app/routes/google.callback.js");
const picker = await import("../app/routes/google.picker.js");

describe("the popups", () => {
  const get = (route, query) => route.loader({ request: new Request(`https://codtrack.example/google/x?${query}`) });

  it("sign-in callback: connects the shop of the signed state, tells the app page", async () => {
    const state = sheets.signState({ p: "connect", shop: SHOP });
    const res = await get(callback, `code=c1&state=${encodeURIComponent(state)}`);
    const html = await res.text();
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.match(html, /Connected as merchant@example.com/);
    assert.match(html, /postMessage\(\{"type":"cod-google","ok":true/);
    assert.match(html, /"https:\/\/codtrack.example"\)/);
    assert.equal(db.googleSheets[0].shop, SHOP);
  });

  it("sign-in callback: a bad state or a refusal connects nothing", async () => {
    const expired = await (await get(callback, "code=c1&state=forged.sig")).text();
    assert.match(expired, /expired/);
    const state = sheets.signState({ p: "connect", shop: SHOP });
    const denied = await (await get(callback, `error=access_denied&state=${encodeURIComponent(state)}`)).text();
    assert.match(denied, /not given/);
    // a picker state can't be used to sign in
    const pick = sheets.signState({ p: "pick", shop: SHOP, kind: "placed" });
    assert.match(await (await get(callback, `code=c&state=${encodeURIComponent(pick)}`)).text(), /expired/);
    assert.equal(db.googleSheets.length, 0);
  });

  it("picker page: loads Google's picker with the shop's token (script-safe)", async () => {
    connected();
    google.refresh = () => answer(200, { access_token: "tok</script><b>", expires_in: 3600 });
    db.googleSheets[0].shop = "picker.myshopify.com";
    const state = sheets.signState({ p: "pick", shop: "picker.myshopify.com", kind: "placed" });
    const html = await (await get(picker, `state=${encodeURIComponent(state)}`)).text();
    assert.match(html, /apis\.google\.com\/js\/api\.js/);
    assert.match(html, /setAppId\(CONFIG\.appId\)/);
    assert.ok(!html.includes("tok</script>"), "the token can't close the script");
    assert.ok(html.includes("tok\\u003c/script>"));
  });

  it("picker: the picked file is linked for the state's shop and sheet", async () => {
    connected();
    google.meta = { spreadsheetId: "PICKED_0123456789abcdefgh", properties: { title: "Mine" }, sheets: [] };
    const state = sheets.signState({ p: "pick", shop: SHOP, kind: "abandoned" });
    const res = await picker.action({
      request: new Request("https://codtrack.example/google/picker", {
        method: "POST",
        body: JSON.stringify({ state, fileId: "PICKED_0123456789abcdefgh" }),
      }),
    });
    assert.deepEqual(await res.json(), { ok: true, title: "Mine" });
    assert.equal(JSON.parse(db.googleSheets[0].abandonedJson).spreadsheetId, "PICKED_0123456789abcdefgh");
    const bad = await picker.action({
      request: new Request("https://codtrack.example/google/picker", { method: "POST", body: JSON.stringify({ state: "x.y", fileId: "PICKED_0123456789abcdefgh" }) }),
    });
    assert.equal(bad.status, 403);
  });
});

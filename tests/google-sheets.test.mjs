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
const holds = (value, cond) => {
  if (cond && typeof cond === "object") {
    if ("not" in cond) return value !== cond.not;
    if ("in" in cond) return cond.in.includes(value);
  }
  return value === cond;
};
const matches = (row, where = {}) =>
  Object.entries(where).every(([k, v]) =>
    k === "OR" ? v.some((w) => matches(row, w)) : holds(row[k], v),
  );
const table = (name) => ({
  findMany: async ({ where }) => (db[name] || []).filter((r) => matches(r, where)),
  deleteMany: async ({ where }) => {
    const before = (db[name] || []).length;
    db[name] = (db[name] || []).filter((r) => !matches(r, where));
    return { count: before - db[name].length };
  },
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
  // the sheet's rows under the column names: [{ id, values }], newest first
  if (u.endsWith(":batchUpdate") && body.requests.some((r) => r.createDeveloperMetadata)) {
    const cells = body.requests.find((r) => r.updateCells).updateCells.rows[0].values;
    const value = body.requests.find((r) => r.createDeveloperMetadata).createDeveloperMetadata.developerMetadata.metadataValue;
    google.sheet.unshift({ id: value.split(":")[0], value, values: cells.map((c) => c.userEnteredValue.numberValue ?? c.userEnteredValue.stringValue) });
    return answer(200, {});
  }
  if (u.endsWith(":batchUpdate") && body.requests[0].deleteDimension) {
    for (const r of body.requests) google.sheet.splice(r.deleteDimension.range.startIndex - 1, 1);
    return answer(200, {});
  }
  if (u.includes("values:batchUpdateByDataFilter")) {
    let totalUpdatedRows = 0;
    for (const d of body.data) {
      const row = google.sheet.find((r) => r.value === d.dataFilter.developerMetadataLookup.metadataValue);
      if (!row) continue;
      d.values[0].forEach((v, i) => { if (v !== null) row.values[i] = v; });
      totalUpdatedRows += 1;
    }
    return answer(200, { totalUpdatedRows });
  }
  if (u.includes("developerMetadata:search")) {
    const matched = body.dataFilters
      .map((f) => google.sheet.findIndex((r) => r.value === f.developerMetadataLookup.metadataValue))
      .filter((i) => i >= 0)
      .map((i) => ({ developerMetadata: { location: { dimensionRange: { sheetId: 0, dimension: "ROWS", startIndex: i + 1, endIndex: i + 2 } } } }));
    return answer(200, { matchedDeveloperMetadata: matched });
  }
  if (u.includes("?fields=")) return answer(google.metaStatus || 200, google.meta);
  // row 1 of a tab
  if (u.includes("/values/") && method === "GET") return answer(200, google.header ? { values: [google.header] } : {});
  if (u.endsWith(":batchUpdate") && body.requests[0].addSheet) {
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
    sheet: [],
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

  it("saving the columns rewrites the orders already in the sheet in the new order", async () => {
    connected({ placedJson: linked("placed", ["order_number", "empty", "phone", "total"]) });
    db.codOrder = [
      order(),
      order({ id: "o2", orderName: "#2002", phone: "0661000000" }),
      order({ id: "a1", status: "abandoned" }),
      order({ id: "o3", orderName: "#2003" }), // never written to this sheet
    ];
    await sheets.syncOrderToSheet(SHOP, "o1", "placed");
    await sheets.syncOrderToSheet(SHOP, "o2", "placed");
    db.codOrder[2].sheetRange = "SHEET_A_0123456789abcdef|row|0"; // an abandoned order: not this sheet's
    google.sheet.find((r) => r.id === "o1").values[1] = "my note";

    await sheets.saveColumns(SHOP, "placed", ["phone", "empty", "order_number"]);
    await sheets.flushSheetRefresh(SHOP);

    const rows = Object.fromEntries(google.sheet.map((r) => [r.id, r.values]));
    // the merchant's empty column B is kept; the old "total" column D is cleared
    assert.deepEqual(rows.o1, ["0550123456", "my note", "#2001", ""]);
    assert.deepEqual(rows.o2, ["0661000000", "", "#2002", ""]);
    const rewrite = sheetCalls().filter((c) => c.url.includes("batchUpdateByDataFilter")).pop();
    assert.deepEqual(rewrite.body.data.map((d) => d.dataFilter.developerMetadataLookup.metadataValue).sort(), ["o1:0", "o2:0"]);
    assert.equal(rewrite.body.data[0].values[0][1], null, "an empty column stays the merchant's");
  });

  it("saving the same columns again does not rewrite the rows", async () => {
    connected({ placedJson: linked("placed", ["order_number", "phone"]) });
    db.codOrder = [order()];
    await sheets.syncOrderToSheet(SHOP, "o1", "placed");
    await sheets.saveColumns(SHOP, "placed", ["order_number", "phone"]);
    await sheets.flushSheetRefresh(SHOP);
    assert.ok(!sheetCalls().some((c) => c.url.includes("batchUpdateByDataFilter")));
  });
});

describe("orders written to the sheet", () => {
  const ids = () => google.sheet.map((r) => r.id);
  const values = (id) => google.sheet.find((r) => r.id === id)?.values;

  it("a new order goes at the top, under the column names, with its marker", async () => {
    connected({ placedJson: linked("placed", ["order_number", "phone", "total"]) });
    db.codOrder = [order(), order({ id: "o2", orderName: "#2002" })];
    assert.equal(await sheets.syncOrderToSheet(SHOP, "o1", "placed"), "added");
    assert.equal(await sheets.syncOrderToSheet(SHOP, "o2", "placed"), "added");
    assert.deepEqual(ids(), ["o2", "o1"], "newest first");
    assert.deepEqual(values("o1"), ["#2001", "0550123456", 7420]);
    const insert = sheetCalls().find((c) => c.body?.requests?.[0]?.insertDimension);
    assert.deepEqual(insert.body.requests[0].insertDimension.range, { sheetId: 0, dimension: "ROWS", startIndex: 1, endIndex: 2 });
    assert.equal(insert.body.requests[0].insertDimension.inheritFromBefore, false);
    assert.equal(insert.body.requests[2].createDeveloperMetadata.developerMetadata.visibility, "PROJECT");
    assert.equal(db.codOrder[0].sheetRange, "SHEET_A_0123456789abcdef|row|0", "the tab is in the marker");
    assert.equal(insert.body.requests[2].createDeveloperMetadata.developerMetadata.metadataValue, "o1:0");
  });

  it("an abandoned order keeps its row even when new rows were added above it", async () => {
    connected({ abandonedJson: linked("abandoned", ["full_name", "variant"]) });
    db.codOrder = [order({ status: "abandoned", orderName: "" }), order({ id: "o2", status: "abandoned" })];
    await sheets.syncOrderToSheet(SHOP, "o1", "abandoned");
    await sheets.syncOrderToSheet(SHOP, "o2", "abandoned");
    db.codOrder[0].variantTitle = "44";
    assert.equal(await sheets.syncOrderToSheet(SHOP, "o1", "abandoned"), "updated");
    assert.deepEqual(ids(), ["o2", "o1"]);
    assert.deepEqual(values("o1"), ["Amine Ben Ali", "44"]);
  });

  it("a status change updates the row; the merchant's own column is kept", async () => {
    connected({ placedJson: linked("placed", ["order_number", "status", "empty", "carrier_status"]) });
    db.codOrder = [order(), order({ id: "o2", orderName: "#2002" })];
    await sheets.syncOrderToSheet(SHOP, "o1", "placed");
    await sheets.syncOrderToSheet(SHOP, "o2", "placed");
    assert.deepEqual(values("o1"), ["#2001", "New", "", ""]);
    google.sheet.find((r) => r.id === "o1").values[2] = "called twice";

    Object.assign(db.codOrder[0], { status: "upload_to_delivery", carrierStatus: "en_livraison" });
    db.codOrder[1].status = "confirmed";
    calls = [];
    sheets.queueSheetRefresh(SHOP, "o1");
    sheets.queueSheetRefresh(SHOP, ["o2"]);
    assert.equal(await sheets.flushSheetRefresh(SHOP), 2);
    assert.deepEqual(values("o1"), ["#2001", "Upload to delivery", "called twice", "En livraison"]);
    assert.deepEqual(values("o2"), ["#2002", "Confirmed", "", ""]);
    assert.equal(sheetCalls().length, 1, "both rows in one request");
  });

  it("a row the merchant deleted is not added back", async () => {
    connected({ placedJson: linked("placed", ["order_number", "status"]) });
    db.codOrder = [order()];
    await sheets.syncOrderToSheet(SHOP, "o1", "placed");
    google.sheet = [];
    db.codOrder[0].status = "confirmed";
    sheets.queueSheetRefresh(SHOP, "o1");
    assert.equal(await sheets.flushSheetRefresh(SHOP), 0);
    assert.equal(await sheets.syncOrderToSheet(SHOP, "o1", "placed"), "deleted");
    assert.deepEqual(ids(), []);
  });

  it("orders not written to this sheet are never added by a status change", async () => {
    connected({ placedJson: linked("placed", ["status"]) });
    // before this sheet was linked, or written by an older version (row number)
    db.codOrder = [order({ sheetRange: "" }), order({ id: "o2", sheetRange: "SHEET_A_0123456789abcdef|5" })];
    sheets.queueSheetRefresh(SHOP, ["o1", "o2"]);
    assert.equal(await sheets.flushSheetRefresh(SHOP), 0);
    assert.equal(sheetCalls().length, 0);
  });

  it("an abandoned order that was ordered: its row leaves the abandoned sheet", async () => {
    connected({ abandonedJson: linked("abandoned", ["full_name"]) });
    db.codOrder = ["a1", "a2", "a3"].map((id) => order({ id, status: "abandoned" }));
    for (const id of ["a1", "a2", "a3"]) await sheets.syncOrderToSheet(SHOP, id, "abandoned");
    assert.deepEqual(ids(), ["a3", "a2", "a1"]);
    assert.equal(await sheets.removeSheetRows(SHOP, ["a1", "a3"], "abandoned"), 2);
    assert.deepEqual(ids(), ["a2"]);
    const del = sheetCalls().find((c) => c.body?.requests?.[0]?.deleteDimension);
    assert.deepEqual(del.body.requests.map((r) => r.deleteDimension.range.startIndex), [3, 1], "bottom row first");
  });

  it("a status change in the app reaches the sheet (Orders page)", async () => {
    const { updateOrderStatus } = await import("../app/models/order.server.js");
    connected({ placedJson: linked("placed", ["order_number", "status"]) });
    db.codOrder = [order()];
    await sheets.syncOrderToSheet(SHOP, "o1", "placed");
    await updateOrderStatus({ shop: SHOP, id: "o1", status: "no_answer" });
    await sheets.flushSheetRefresh(SHOP);
    assert.deepEqual(values("o1"), ["#2001", "No answer"]);
  });

  it("the customer ordered: their abandoned order and its row are removed", async () => {
    const { clearAbandonedDrafts } = await import("../app/models/order.server.js");
    connected({ abandonedJson: linked("abandoned", ["full_name"]) });
    db.codOrder = [order({ status: "abandoned" })];
    await sheets.syncOrderToSheet(SHOP, "o1", "abandoned");
    await clearAbandonedDrafts(SHOP, "0550123456", "");
    await sheets.flushSheetRefresh(SHOP);
    assert.equal(db.codOrder.length, 0);
    assert.deepEqual(ids(), []);
  });

  it("nothing linked, or not connected: nothing is sent", async () => {
    connected();
    db.codOrder = [order()];
    assert.equal(await sheets.syncOrderToSheet(SHOP, "o1", "placed"), "off");
    db.googleSheets = [];
    assert.equal(await sheets.syncOrderToSheet(SHOP, "o1", "placed"), "off");
    assert.equal(await sheets.refreshSheetRows(SHOP, ["o1"]), 0);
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
      String(url).includes(":batchUpdate") ? answer(404, { error: { message: "gone" } }) : realFetch(url, opts);
    try {
      assert.equal(await sheets.queueSheetSync(SHOP, "o1", "placed"), "error");
      assert.match(db.googleSheets[0].lastError, /not found/);
    } finally {
      globalThis.fetch = realFetch;
    }
  });

  it("rows written before tabs could be chosen are still updated", async () => {
    connected({ placedJson: linked("placed", ["order_number", "status"]) });
    db.codOrder = [order({ sheetRange: "SHEET_A_0123456789abcdef|row" })];
    google.sheet = [{ id: "o1", value: "o1", values: ["#2001", "New"] }];
    db.codOrder[0].status = "confirmed";
    sheets.queueSheetRefresh(SHOP, "o1");
    assert.equal(await sheets.flushSheetRefresh(SHOP), 1);
    assert.deepEqual(google.sheet[0].values, ["#2001", "Confirmed"]);
  });
});

describe("writing to one of the merchant's own tabs", () => {
  const mine = {
    spreadsheetId: "SHEET_A_0123456789abcdef",
    properties: { title: "orders test" },
    sheets: [
      { properties: { sheetId: 5, title: "Artigiano" } },
      { properties: { sheetId: 0, title: "CODTrack orders" } },
      { properties: { sheetId: 8, title: "Empty" } },
    ],
  };
  const linkedApp = (columns = ["order_number", "phone"]) =>
    JSON.stringify({ spreadsheetId: "SHEET_A_0123456789abcdef", title: "orders test", url: "u", tab: "CODTrack orders", sheetId: 0, columns });

  it("row 1 names are matched to our fields (en / fr / ar), unknown ones left empty", () => {
    assert.deepEqual(
      fields.guessColumns(
        ["Date Time", "Full Name", "Province", "City", "Phone", "Product Title", "Variant Title", "Shipping Method", "Empty column", "Téléphone", "Pointure", "الكمية"],
        ["Pointure"],
      ),
      ["date", "full_name", "wilaya", "commune", "phone", "product", "variant", "delivery_type", "empty", "empty", "field:Pointure", "quantity"],
    );
  });

  it("the tabs are listed, the app's own tab marked", async () => {
    connected({ placedJson: linkedApp() });
    google.meta = mine;
    const { current, tabs } = await sheets.listTabs(SHOP, "placed");
    assert.equal(current, 0);
    assert.deepEqual(tabs.map((t) => [t.title, t.app]), [["Artigiano", false], ["CODTrack orders", true], ["Empty", false]]);
  });

  it("choosing their tab: its names are kept, new orders go at its top", async () => {
    connected({ placedJson: linkedApp() });
    google.meta = mine;
    google.header = ["Date Time", "Full Name", "Province", "City", "Phone", "Notes"];
    db.codOrder = [order({ id: "old", sheetRange: "SHEET_A_0123456789abcdef|row|0" }), order()];

    const target = await sheets.chooseTab(SHOP, "placed", 5);
    assert.equal(target.tab, "Artigiano");
    assert.equal(target.adopted, true);
    assert.deepEqual(target.columns, ["date", "full_name", "wilaya", "commune", "phone", "empty"]);
    assert.ok(!sheetCalls().some((c) => c.method === "PUT" || c.url.includes(":clear")), "row 1 is not rewritten");

    await sheets.syncOrderToSheet(SHOP, "o1", "placed");
    const insert = sheetCalls().find((c) => c.body?.requests?.[0]?.insertDimension);
    assert.equal(insert.body.requests[0].insertDimension.range.sheetId, 5);
    assert.equal(db.codOrder[1].sheetRange, "SHEET_A_0123456789abcdef|row|5");
    assert.deepEqual(google.sheet[0].values, ["2026-12-16 12:44", "Amine Ben Ali", "16 - Alger", "Bab Ezzouar", "0550123456", ""]);

    // an order of the app's old tab is not looked for in this one
    calls = [];
    sheets.queueSheetRefresh(SHOP, "old");
    assert.equal(await sheets.flushSheetRefresh(SHOP), 0);
    assert.equal(sheetCalls().length, 0);
  });

  it("their tab: saving the columns writes our names only, their own names stay", async () => {
    connected({
      placedJson: JSON.stringify({ ...JSON.parse(linkedApp(["date", "empty", "phone"])), tab: "Artigiano", sheetId: 5, adopted: true }),
    });
    await sheets.saveColumns(SHOP, "placed", ["date", "empty", "total"]);
    const header = sheetCalls().find((c) => c.method === "PUT");
    assert.deepEqual(header.body.values[0], ["Date & time", null, "Total to collect"]);
    assert.ok(!sheetCalls().some((c) => c.url.includes(":clear")));
  });

  it("their tab with a blank row 1: our default columns are written", async () => {
    connected({ placedJson: linkedApp() });
    google.meta = mine;
    google.header = null;
    const target = await sheets.chooseTab(SHOP, "placed", 8);
    assert.deepEqual(target.columns, fields.DEFAULT_SHEET_COLUMNS.placed);
    const header = sheetCalls().find((c) => c.method === "PUT");
    assert.deepEqual(header.body.values[0], fields.headerRow(fields.DEFAULT_SHEET_COLUMNS.placed));
  });

  it("back to the app's tab (added again if it was deleted)", async () => {
    connected({
      placedJson: JSON.stringify({ ...JSON.parse(linkedApp(["date"])), tab: "Artigiano", sheetId: 5, adopted: true }),
    });
    google.meta = { ...mine, sheets: [mine.sheets[0]] };
    const { tabs } = await sheets.listTabs(SHOP, "placed");
    assert.deepEqual(tabs.at(-1), { sheetId: -1, title: "CODTrack orders", app: true });
    const target = await sheets.chooseTab(SHOP, "placed", -1);
    assert.equal(target.tab, "CODTrack orders");
    assert.equal(target.sheetId, 77);
    assert.equal(target.adopted, false);
    assert.deepEqual(target.columns, fields.DEFAULT_SHEET_COLUMNS.placed);
  });

  it("a tab that was deleted meanwhile is refused", async () => {
    connected({ placedJson: linkedApp() });
    google.meta = mine;
    await assert.rejects(sheets.chooseTab(SHOP, "placed", 42), /no longer in the spreadsheet/);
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
    const res = await get(picker, `state=${encodeURIComponent(state)}`);
    // the API key's website restriction needs the site, never the signed link
    assert.equal(res.headers.get("Referrer-Policy"), "strict-origin");
    const html = await res.text();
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

describe("a picked sheet Google did not share with the app", () => {
  it("explained as an access problem, not a deleted file", async () => {
    connected();
    google.meta = { error: { message: "Requested entity was not found." } };
    google.metaStatus = 404;
    await assert.rejects(
      sheets.linkSheet(SHOP, "placed", "PICKED_0123456789abcdefgh"),
      /did not give CODTrack access/,
    );
    assert.equal(db.googleSheets[0].placedJson, "");
  });

  it("the picker's app id is the project number taken from the client id", () => {
    const before = { id: process.env.GOOGLE_CLIENT_ID, app: process.env.GOOGLE_APP_ID };
    try {
      // a wrong GOOGLE_APP_ID (the end of the project ID) is not used
      process.env.GOOGLE_CLIENT_ID = "987654321098-abc123.apps.googleusercontent.com";
      process.env.GOOGLE_APP_ID = "517912";
      assert.equal(sheets.googleSetup().appId, "987654321098");
      assert.equal(sheets.googleSetup().pickerReady, true);
      // a client id without it: GOOGLE_APP_ID, digits only
      process.env.GOOGLE_CLIENT_ID = "client-id.apps.googleusercontent.com";
      process.env.GOOGLE_APP_ID = "codtrack-517912";
      assert.equal(sheets.googleSetup().pickerReady, false);
      process.env.GOOGLE_APP_ID = " '123456789012' ";
      assert.equal(sheets.googleSetup().appId, "123456789012");
    } finally {
      process.env.GOOGLE_CLIENT_ID = before.id;
      process.env.GOOGLE_APP_ID = before.app;
    }
  });
});

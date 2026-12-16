// "Use existing": Google's file picker, in a popup opened by the Google Sheets
// page (Google's picker does not run inside the Shopify admin). Picking a
// spreadsheet gives the app access to that file only (drive.file scope).
import {
  SheetsError,
  appOrigin,
  googleSetup,
  linkSheet,
  pickerToken,
  popupPage,
  readState,
} from "../models/googleSheets.server";
import { SHEET_KINDS } from "../lib/sheetFields";
import { POPUP_ICONS, popupHtml } from "../lib/popupStyle";

const json = (value) => JSON.stringify(value).replace(/</g, "\\u003c");

export const loader = async ({ request }) => {
  const url = new URL(request.url);
  const stateToken = url.searchParams.get("state") || "";
  const state = readState(stateToken, "pick");
  if (!state || !SHEET_KINDS.includes(state.kind)) {
    return popupPage({
      ok: false,
      message: "This link has expired. Close this window, reload the Google Sheets page and try again.",
    });
  }
  const setup = googleSetup();
  if (!setup.pickerReady) {
    return popupPage({ ok: false, message: "Choosing an existing sheet is not set up on the server yet." });
  }
  let token;
  try {
    token = await pickerToken(state.shop);
  } catch (err) {
    return popupPage({
      ok: false,
      message: err instanceof SheetsError ? err.message : "Google access failed. Try again.",
    });
  }

  const config = json({
    token,
    apiKey: setup.apiKey,
    appId: setup.appId,
    state: stateToken,
    origin: appOrigin(),
  });
  const icons = json({ check: POPUP_ICONS.check, alert: POPUP_ICONS.alert, sheet: POPUP_ICONS.sheet, spinner: POPUP_ICONS.spinner });
  const html = popupHtml({
    pageTitle: "Choose a Google Sheet",
    state: "loading",
    icon: "spinner",
    title: "Opening Google Drive…",
    message: "Your spreadsheets will show in a moment.",
    actions: '<button type="button" class="btn" id="again" hidden>Choose a spreadsheet</button>',
    script: `<script>
var CONFIG = ${config};
var ICONS = ${icons};
var card = document.getElementById("card");
var icon = document.getElementById("icon");
var title = document.getElementById("title");
var msg = document.getElementById("msg");
var again = document.getElementById("again");
// one look per step: loading, waiting for the choice, done, error
function show(state, iconName, heading, text) {
  card.setAttribute("data-state", state);
  icon.innerHTML = ICONS[iconName] || "";
  title.textContent = heading;
  msg.textContent = text;
}
function tell(ok, text) {
  if (ok) show("ok", "check", "Spreadsheet linked", text);
  else show("error", "alert", "The sheet could not be linked", text);
  try { if (window.opener) window.opener.postMessage({ type: "cod-google", ok: ok, message: text }, CONFIG.origin); } catch (e) {}
  if (ok) setTimeout(function () { window.close(); }, 1500);
}
function picked(data) {
  var P = google.picker;
  if (data[P.Response.ACTION] === P.Action.CANCEL) {
    window.close();
    show("ok", "sheet", "No spreadsheet chosen", "Choose one to send your orders to it, or close this window.");
    again.hidden = false;
    return;
  }
  if (data[P.Response.ACTION] !== P.Action.PICKED) return;
  var doc = data[P.Response.DOCUMENTS][0];
  show("loading", "spinner", "Linking " + (doc[P.Document.NAME] || "the sheet") + "…", "CODTrack is adding its tab to your spreadsheet.");
  fetch(window.location.pathname, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ state: CONFIG.state, fileId: doc[P.Document.ID] })
  }).then(function (r) { return r.json(); }).then(function (r) {
    if (r.ok) tell(true, "Linked: " + r.title + ". You can close this window.");
    else { tell(false, r.error || "The sheet could not be linked."); again.hidden = false; }
  }).catch(function () { tell(false, "The sheet could not be linked. Try again."); again.hidden = false; });
}
function open() {
  again.hidden = true;
  var P = google.picker;
  // Google Sheets files only (an Excel file can't be written to), as tiles
  var view = new P.DocsView(P.ViewId.SPREADSHEETS)
    .setMimeTypes("application/vnd.google-apps.spreadsheet")
    .setMode(P.DocsViewMode.GRID);
  new P.PickerBuilder()
    .addView(view)
    .enableFeature(P.Feature.NAV_HIDDEN)
    .setOAuthToken(CONFIG.token)
    .setDeveloperKey(CONFIG.apiKey)
    .setAppId(CONFIG.appId)
    .setTitle("Choose the spreadsheet for your orders")
    .setSize(Math.max(566, window.innerWidth - 32), Math.max(350, window.innerHeight - 32))
    .setCallback(picked)
    .build()
    .setVisible(true);
  show("ok", "sheet", "Choose a spreadsheet", "Pick it in the Google window. CODTrack adds its own tab: nothing in your sheet is changed.");
}
again.onclick = open;
function start() { gapi.load("picker", { callback: open }); }
</script>`,
    tail: '<script src="https://apis.google.com/js/api.js" onload="start()" async defer></script>',
  });
  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      // Google checks the API key's website restriction against the page's
      // address: send the site (https://codtrack.site/) but never the link,
      // which carries the signed state
      "Referrer-Policy": "strict-origin",
    },
  });
};

// The picked spreadsheet (sent by the page above, with its signed state).
export const action = async ({ request }) => {
  let body;
  try {
    body = await request.json();
  } catch {
    return Response.json({ ok: false, error: "Invalid request." }, { status: 400 });
  }
  const state = readState(body?.state, "pick");
  if (!state || !SHEET_KINDS.includes(state.kind)) {
    return Response.json({ ok: false, error: "This link has expired. Reload the Google Sheets page." }, { status: 403 });
  }
  try {
    const target = await linkSheet(state.shop, state.kind, body.fileId);
    return Response.json({ ok: true, title: target.title });
  } catch (err) {
    if (!(err instanceof SheetsError)) console.error("Linking a sheet failed:", err);
    return Response.json({
      ok: false,
      error: err instanceof SheetsError ? err.message : "The sheet could not be linked.",
    });
  }
};

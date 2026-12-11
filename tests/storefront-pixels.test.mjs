// Runs the real storefront pixel script (cod-pixels.js) against a small fake
// DOM. The official Meta / TikTok / Snapchat loaders queue their calls in
// memory, so the test can read exactly which events each pixel received.
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const SCRIPT = fs.readFileSync(
  new URL("../extensions/cod-form-block/assets/cod-pixels.js", import.meta.url),
  "utf8",
);

function makeDom(pixelsJson, { search = "", cookie = "" } = {}) {
  const listeners = { window: {}, document: {} };
  const el = () => ({ parentNode: null, appendChild() {}, setAttribute() {} });
  const cookies = cookie ? [cookie] : [];
  const document = {
    get cookie() { return cookies.join("; "); },
    set cookie(v) { cookies.push(String(v).split(";")[0]); },
    head: { appendChild() {} },
    createElement: el,
    getElementsByTagName: () => [],
    querySelectorAll: (sel) =>
      sel.includes("data-cod-pixels")
        ? pixelsJson.map((text) => ({ textContent: text }))
        : [],
    addEventListener(name, fn) {
      (listeners.document[name] = listeners.document[name] || []).push(fn);
    },
  };
  const window = {
    document,
    location: { href: "https://shop.example/products/derby" + search, search },
    URLSearchParams,
    addEventListener(name, fn) {
      (listeners.window[name] = listeners.window[name] || []).push(fn);
    },
  };
  window.window = window;
  const ctx = vm.createContext(window);
  vm.runInContext(SCRIPT, ctx);
  return {
    window,
    cookies,
    emit(name, detail) {
      for (const fn of listeners.window[name] || []) fn({ detail });
    },
    sectionLoad() {
      for (const fn of listeners.document["shopify:section:load"] || []) fn();
    },
  };
}

const META = {
  platform: "meta", pixelId: "123456789012345",
  purchaseTrigger: "on_submit", catalogIdFormat: "product", catalogCountry: "",
};
const TIKTOK = { ...META, platform: "tiktok", pixelId: "TT123456" };
const SNAP = { ...META, platform: "snapchat", pixelId: "snap-pixel-1234" };
const cfg = (list) => [JSON.stringify(list)];

// the Meta loader stores every call in fbq.queue
const metaCalls = (w) => Array.from(w.fbq?.queue || [], (a) => Array.from(a));
const metaEvents = (w) => metaCalls(w).filter((c) => c[0] === "trackSingle");
const tiktokEvents = (w, id) => Array.from(w.ttq?._i?.[id] || [], (a) => Array.from(a));
const snapCalls = (w) => Array.from(w.snaptr?.queue || [], (a) => Array.from(a));

const ORDER = {
  eventId: "cod_abc123", orderName: "#1083", productId: "7", variantId: "44",
  quantity: 2, value: 4500, currency: "DZD",
};

describe("storefront pixels", () => {
  it("loads each platform once, from the published config", () => {
    const dom = makeDom(cfg([META, TIKTOK, SNAP]));
    assert.equal(typeof dom.window.fbq, "function");
    assert.equal(typeof dom.window.snaptr, "function");
    assert.ok(dom.window.ttq);
    assert.deepEqual(metaCalls(dom.window)[0], ["init", "123456789012345"]);
    // PageView right away: it also creates the _fbp cookie the server uses
    assert.deepEqual(metaCalls(dom.window)[1], ["trackSingle", "123456789012345", "PageView"]);
    assert.ok(dom.window.ttq._i["TT123456"], "the TikTok pixel is loaded");
    assert.deepEqual(snapCalls(dom.window)[0], ["init", "snap-pixel-1234"]);
    assert.deepEqual(snapCalls(dom.window)[1], ["track", "PAGE_VIEW"]);

    // a second section load must not initialise them again
    const before = metaCalls(dom.window).length;
    const snapBefore = snapCalls(dom.window).length;
    dom.sectionLoad();
    assert.equal(metaCalls(dom.window).length, before);
    assert.equal(snapCalls(dom.window).length, snapBefore);
  });

  it("ignores duplicates and broken config without breaking", () => {
    const dom = makeDom(["not json", JSON.stringify([META, { ...META }, { platform: "meta", pixelId: "" }])]);
    const inits = metaCalls(dom.window).filter((c) => c[0] === "init");
    assert.equal(inits.length, 1, "the same pixel id is only initialised once");
  });

  it("fires Purchase on every platform with the id the server also uses", () => {
    const dom = makeDom(cfg([META, TIKTOK, SNAP]));
    dom.emit("cod:order_created", ORDER);

    const meta = metaEvents(dom.window).find((c) => c[2] === "Purchase");
    assert.ok(meta, "Meta Purchase fired");
    assert.equal(meta[1], "123456789012345");
    assert.equal(meta[3].content_ids.length, 1);
    assert.equal(meta[3].content_ids[0], "7");
    assert.equal(meta[3].value, 4500);
    assert.equal(meta[3].currency, "DZD");
    assert.equal(meta[3].num_items, 2);
    // objects made inside the sandbox: compare their JSON
    assert.equal(JSON.stringify(meta[3].contents), JSON.stringify([{ id: "7", quantity: 2 }]));
    // the event id is what makes the browser and server events one conversion
    assert.equal(meta[4].eventID, "cod_abc123");

    const tt = tiktokEvents(dom.window, "TT123456").find((c) => c[0] === "track");
    assert.equal(tt[1], "CompletePayment");
    assert.equal(tt[2].value, 4500);
    assert.equal(tt[2].contents[0].content_id, "7");
    assert.equal(tt[2].contents[0].quantity, 2);
    assert.equal(tt[3].event_id, "cod_abc123");

    const snap = snapCalls(dom.window).find((c) => c[1] === "PURCHASE");
    assert.equal(snap[2].price, 4500);
    assert.equal(snap[2].transaction_id, "#1083");
    assert.equal(snap[2].client_dedup_id, "cod_abc123");
  });

  it("does not fire Purchase in the browser when the pixel sends it on confirmation", () => {
    const dom = makeDom(cfg([{ ...META, purchaseTrigger: "on_confirm" }]));
    dom.emit("cod:order_created", ORDER);
    assert.equal(
      metaEvents(dom.window).filter((c) => c[2] === "Purchase").length, 0,
      "the server sends it instead, so it is not doubled",
    );
  });

  it("tracks every event by itself, with nothing to switch on", () => {
    const dom = makeDom(cfg([META, SNAP]));
    dom.emit("cod:form_view", { productId: "7", productTitle: "Derby", price: 4500 });
    const vc = metaEvents(dom.window).find((c) => c[2] === "ViewContent");
    assert.ok(vc);
    assert.equal(vc[3].content_name, "Derby");
    assert.equal(vc[3].value, 4500);

    dom.emit("cod:checkout_start", { productId: "7", quantity: 3, value: 13500 });
    const added = metaEvents(dom.window).find((c) => c[2] === "AddToCart");
    assert.equal(added[3].num_items, 3);
    assert.equal(added[3].value, 13500);
    assert.ok(metaEvents(dom.window).some((c) => c[2] === "InitiateCheckout"));
    assert.ok(snapCalls(dom.window).some((c) => c[1] === "VIEW_CONTENT"));
    assert.ok(snapCalls(dom.window).some((c) => c[1] === "ADD_CART"));
    assert.ok(snapCalls(dom.window).some((c) => c[1] === "START_CHECKOUT"));

    // only Purchase carries the event id shared with the server
    assert.equal(added.length, 4);
  });

  it("keeps the ad click id from the landing URL as the _fbc cookie", () => {
    const dom = makeDom(cfg([META]), { search: "?fbclid=IwAR123abc" });
    const fbc = dom.cookies.find((c) => c.startsWith("_fbc="));
    assert.match(decodeURIComponent(fbc.slice(5)), /^fb\.1\.\d{13}\.IwAR123abc$/);

    // the same click already stored keeps its first time
    const same = makeDom(cfg([META]), {
      search: "?fbclid=IwAR123abc", cookie: "_fbc=fb.1.1700000000000.IwAR123abc",
    });
    assert.equal(same.cookies.length, 1);

    // no click id: nothing written
    assert.equal(makeDom(cfg([META])).cookies.length, 0);
  });

  it("counts an event once when several pixels of a platform are set up", () => {
    const dom = makeDom(cfg([
      { ...META, pixelId: "111111111111111" },
      { ...META, pixelId: "222222222222222" },
      { ...TIKTOK, pixelId: "TT_AAA" },
      { ...TIKTOK, pixelId: "TT_BBB" },
      { ...SNAP, pixelId: "snap-aaaa-1111" },
      { ...SNAP, pixelId: "snap-bbbb-2222" },
    ]));
    dom.emit("cod:order_created", ORDER);

    // Meta and TikTok are addressed per pixel, so each gets its own event
    const metaPurchases = metaEvents(dom.window).filter((c) => c[2] === "Purchase");
    assert.equal(metaPurchases.length, 2);
    assert.deepEqual(metaPurchases.map((c) => c[1]).sort(), ["111111111111111", "222222222222222"]);
    assert.equal(tiktokEvents(dom.window, "TT_AAA").filter((c) => c[0] === "track").length, 1);
    assert.equal(tiktokEvents(dom.window, "TT_BBB").filter((c) => c[0] === "track").length, 1);

    // Snapchat has no per-pixel call: sending it twice would count it twice
    const snapPurchases = snapCalls(dom.window).filter((c) => c[1] === "PURCHASE");
    assert.equal(snapPurchases.length, 1);
  });

  it("sends the product id in the catalogue feed's format", () => {
    const feed = { catalogIdFormat: "shopify_catalog", catalogCountry: "DZ" };
    const dom = makeDom(cfg([
      { ...META, ...feed },
      { ...TIKTOK, ...feed },
      { ...SNAP, ...feed },
    ]));
    dom.emit("cod:order_created", ORDER);

    const meta = metaEvents(dom.window).find((c) => c[2] === "Purchase");
    assert.equal(meta[3].content_ids[0], "shopify_DZ_7_44");
    const tt = tiktokEvents(dom.window, "TT123456").find((c) => c[0] === "track");
    assert.equal(tt[2].contents[0].content_id, "shopify_DZ_7_44");
    const snap = snapCalls(dom.window).find((c) => c[1] === "PURCHASE");
    assert.equal(snap[2].item_ids[0], "shopify_DZ_7_44");

    // the browser builds the same id as the server does for the same order
    const plain = makeDom(cfg([META]));
    plain.emit("cod:order_created", ORDER);
    assert.equal(
      metaEvents(plain.window).find((c) => c[2] === "Purchase")[3].content_ids[0],
      "7",
    );

    // a gid, and a missing variant, are both handled
    const gid = makeDom(cfg([{ ...META, ...feed }]));
    gid.emit("cod:order_created", {
      ...ORDER, productId: "gid://shopify/Product/7",
      variantId: "gid://shopify/ProductVariant/44",
    });
    assert.equal(
      metaEvents(gid.window).find((c) => c[2] === "Purchase")[3].content_ids[0],
      "shopify_DZ_7_44",
    );
    const noVariant = makeDom(cfg([{ ...META, ...feed }]));
    noVariant.emit("cod:order_created", { ...ORDER, variantId: "" });
    assert.equal(
      metaEvents(noVariant.window).find((c) => c[2] === "Purchase")[3].content_ids[0],
      "7",
    );
  });

  it("does nothing when the shop published no pixel", () => {
    const dom = makeDom([]);
    assert.equal(dom.window.fbq, undefined);
    dom.emit("cod:order_created", ORDER);
    assert.equal(dom.window.fbq, undefined);
  });
});

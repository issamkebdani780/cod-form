// Shipping & delivery page: typed prices are checked (a typo never switches a
// method off silently) and the page knows when the storefront has older
// settings than the ones saved (a publish failed).
// A fake Prisma client is installed before the app modules load.
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

const db = { settings: null, rates: [], carrier: null };

const prismaFake = {
  shippingSettings: { findUnique: async () => db.settings },
  shippingRate: {
    findMany: async () => db.rates,
    upsert: async ({ where, create, update }) => {
      const code = where.shop_wilayaCode.wilayaCode;
      const row = db.rates.find((r) => r.wilayaCode === code);
      if (row) Object.assign(row, update);
      else db.rates.push({ ...create });
      return {};
    },
  },
  $transaction: async (ops) => Promise.all(ops),
  carrierData: { findUnique: async () => db.carrier },
};
globalThis.prismaGlobal = new Proxy(
  {},
  { get: (_t, name) => prismaFake[name] || {} },
);

const {
  MAX_SHIPPING_PRICE,
  applyDeskChoices,
  chosenDesks,
  cleanDeskList,
  communeHasDesk,
  compileShipping,
  deskChoiceProblem,
  priceProblem,
  ratesProblem,
  shippingPriceFor,
} = await import("../app/lib/shippingRules.js");
const {
  getDefaultShippingSource,
  getRates,
  getShippingPublishStatus,
  loadShippingContext,
  publishShippingData,
  saveRates,
  shippingPublishStatus,
  wilayaNames,
} = await import("../app/models/shipping.server.js");

// a fake Shopify Admin API: keeps the metafields set, like the real one
function fakeAdmin({ failSet = false, failRead = false } = {}) {
  const metafields = {};
  return {
    metafields,
    async graphql(query, { variables } = {}) {
      const reply = (data) => ({ json: async () => ({ data }) });
      if (query.includes("CodAppInstallation")) {
        return reply({ currentAppInstallation: { id: "gid://shopify/AppInstallation/1" } });
      }
      if (query.includes("CodPublish(")) {
        if (failSet) {
          return { json: async () => ({ errors: [{ message: "Throttled" }] }) };
        }
        for (const m of variables.metafields) metafields[m.key] = m.value;
        return reply({ metafieldsSet: { metafields: [], userErrors: [] } });
      }
      if (query.includes("CodUnpublish")) {
        for (const m of variables.metafields) delete metafields[m.key];
        return reply({ metafieldsDelete: { deletedMetafields: [], userErrors: [] } });
      }
      if (query.includes("CodPublishedValue")) {
        if (failRead) throw new Error("network down");
        const value = metafields[variables.key];
        return reply({
          currentAppInstallation: { metafield: value == null ? null : { value } },
        });
      }
      throw new Error(`unexpected query: ${query.slice(0, 60)}`);
    },
  };
}

function province(extra = {}) {
  return {
    shop: "s.myshopify.com",
    mode: "province",
    homeEnabled: true,
    deskEnabled: true,
    homeLabel: "",
    deskLabel: "",
    ...extra,
  };
}

beforeEach(() => {
  db.settings = null;
  db.rates = [];
  db.carrier = null;
});

describe("typed delivery prices", () => {
  it("blank, zero and normal prices are fine", () => {
    for (const ok of ["", "  ", "0", "450", " 600 ", "450.5", String(MAX_SHIPPING_PRICE)]) {
      assert.equal(priceProblem(ok), "", ok);
    }
  });

  it("negative, not a number and absurd prices are refused", () => {
    assert.match(priceProblem("-500"), /negative/);
    assert.match(priceProblem("4-5"), /not a number/);
    assert.match(priceProblem("abc"), /not a number/);
    assert.match(priceProblem(String(MAX_SHIPPING_PRICE + 1)), /maximum/);
  });

  it("names the wilaya and the method of the first bad price", () => {
    const settings = { mode: "province", homeEnabled: true, deskEnabled: true };
    const rows = {
      16: { home: "450", desk: "-300" },
      2: { home: "", desk: "" },
      31: { home: "abc", desk: "" },
    };
    const names = (code) => ({ 16: "Alger", 31: "Oran" })[code] || "";
    assert.equal(
      ratesProblem(settings, rows, names),
      'Wilaya 16 Alger: the stop desk price "-300" can\'t be negative.',
    );
  });

  it("only checks the methods offered, and nothing in free mode", () => {
    const rows = { 16: { home: "450", desk: "-300" } };
    assert.equal(
      ratesProblem({ mode: "province", homeEnabled: true, deskEnabled: false }, rows),
      "",
    );
    assert.equal(
      ratesProblem({ mode: "free", homeEnabled: true, deskEnabled: true }, rows),
      "",
    );
  });

  it("wilaya names come from the built-in list without a company", async () => {
    const name = await wilayaNames("s.myshopify.com");
    assert.ok(name("16"));
    assert.equal(name("999"), "");
  });
});

describe("storefront publish status of the delivery settings", () => {
  it("live right after a publish, stale once the settings change", async () => {
    db.settings = province();
    db.rates = [{ wilayaCode: 16, homePrice: 450, deskPrice: 300 }];
    const admin = fakeAdmin();
    await publishShippingData(admin, "s.myshopify.com");
    assert.ok(admin.metafields.shipping);
    assert.equal(await getShippingPublishStatus(admin, "s.myshopify.com"), "live");

    // saved in the app, but the publish never reached the storefront
    db.rates = [{ wilayaCode: 16, homePrice: 500, deskPrice: 300 }];
    assert.equal(await getShippingPublishStatus(admin, "s.myshopify.com"), "stale");
  });

  it("a failed publish leaves the page stale", async () => {
    db.settings = province();
    db.rates = [{ wilayaCode: 16, homePrice: 450, deskPrice: -1 }];
    const admin = fakeAdmin({ failSet: true });
    await assert.rejects(publishShippingData(admin, "s.myshopify.com"));
    assert.equal(await getShippingPublishStatus(admin, "s.myshopify.com"), "stale");
  });

  it("labels and the mode count, key order does not", async () => {
    db.settings = province({ homeLabel: "Livraison" });
    db.rates = [{ wilayaCode: 16, homePrice: 450, deskPrice: 300 }];
    const context = await loadShippingContext("s.myshopify.com");
    const admin = fakeAdmin();
    await publishShippingData(admin, "s.myshopify.com");
    const value = admin.metafields.shipping;
    assert.equal(shippingPublishStatus(context, value), "live");

    const reordered = JSON.parse(value);
    const swapped = JSON.stringify({ desks: reordered.desks, rates: reordered.rates, labels: reordered.labels, mode: reordered.mode });
    assert.equal(shippingPublishStatus(context, swapped), "live");

    const other = await loadShippingContext("s.myshopify.com");
    other.settings = { ...other.settings, homeLabel: "" };
    assert.equal(shippingPublishStatus(other, value), "stale");
    other.settings = { ...context.settings, mode: "free" };
    assert.equal(shippingPublishStatus(other, value), "stale");
    assert.equal(shippingPublishStatus(context, "not json"), "stale");
  });

  it("nothing set up and nothing published is live", async () => {
    assert.equal(await getShippingPublishStatus(fakeAdmin(), "s.myshopify.com"), "live");
  });

  it("unknown when Shopify can't be read", async () => {
    db.settings = province();
    const admin = fakeAdmin({ failRead: true });
    const original = console.error;
    console.error = () => {};
    try {
      assert.equal(await getShippingPublishStatus(admin, "s.myshopify.com"), "unknown");
    } finally {
      console.error = original;
    }
  });
});

describe("stop desks chosen by the merchant", () => {
  const ALGER = getDefaultShippingSource().wilayas.find((w) => w.code === 16);
  const NO_DESK = ALGER.deskPool.find((c) => !ALGER.deskNames.includes(c));

  it("without a company, any commune of the wilaya can be chosen", () => {
    assert.ok(ALGER.deskNames.length > 2);
    assert.equal(ALGER.deskPool.length, ALGER.communes);
    assert.ok(NO_DESK, "a commune not in the built-in desk list");
  });

  it("the choice is saved, read back and cleaned; not chosen stays null", async () => {
    db.settings = province();
    const [a] = ALGER.deskNames;
    await saveRates("s.myshopify.com", {
      16: { home: "500", desk: "300", deskCommunes: [a, ` ${NO_DESK} `, a, ""] },
      9: { home: "600", desk: "" },
    });
    const rates = await getRates("s.myshopify.com");
    assert.deepEqual(rates[16].deskCommunes, [a, NO_DESK]);
    assert.equal(rates[9].deskCommunes, null);
    assert.equal(db.rates.find((r) => r.wilayaCode === 9).deskCommunes, "");
    assert.deepEqual(cleanDeskList("nope"), []);
  });

  it("only the chosen communes are stop desks: published list, order check and price", async () => {
    db.settings = province();
    const [kept, dropped] = ALGER.deskNames;
    db.rates = [{ wilayaCode: 16, homePrice: 500, deskPrice: 300, deskCommunes: JSON.stringify([kept, NO_DESK]) }];
    const context = await loadShippingContext("s.myshopify.com");
    assert.equal(communeHasDesk(context.locations, 16, dropped), false);
    assert.equal(communeHasDesk(context.locations, 16, kept), true);
    assert.equal(communeHasDesk(context.locations, 16, NO_DESK), true, "a commune the merchant added");

    const admin = fakeAdmin();
    await publishShippingData(admin, "s.myshopify.com");
    const published = JSON.parse(admin.metafields.shipping);
    assert.deepEqual([...published.desks[16]].sort(), [kept, NO_DESK].sort());

    const compiled = compileShipping(context);
    const setup = { configured: true, compiled, locations: context.locations };
    assert.deepEqual(shippingPriceFor(setup, { wilayaCode: 16, commune: dropped, deliveryType: "desk" }), { error: "desk" });
    assert.deepEqual(shippingPriceFor(setup, { wilayaCode: 16, commune: NO_DESK, deliveryType: "desk" }), { price: 300 });
    assert.deepEqual(shippingPriceFor(setup, { wilayaCode: 16, commune: dropped, deliveryType: "home" }), { price: 500 });
  });

  it("a wilaya without built-in desks gets stop desk once the merchant chooses a commune", async () => {
    db.settings = province();
    const empty = getDefaultShippingSource().wilayas.find((w) => w.desks === 0);
    const commune = empty.deskPool[0];
    db.rates = [{ wilayaCode: empty.code, homePrice: 900, deskPrice: 600, deskCommunes: "" }];
    let compiled = compileShipping(await loadShippingContext("s.myshopify.com"));
    assert.equal(compiled.rates[empty.code].desk, null, "no desk before a choice");
    db.rates[0].deskCommunes = JSON.stringify([commune]);
    compiled = compileShipping(await loadShippingContext("s.myshopify.com"));
    assert.equal(compiled.rates[empty.code].desk, 600);
    assert.deepEqual(compiled.desks[empty.code], [commune]);
  });

  it("with a company only its own desks count", () => {
    const locations = [{ code: 16, name: "Alger", communes: ["A", "B", "C"], desk: ["A", "B"] }];
    const rates = { 16: { home: 500, desk: 300, deskCommunes: ["B", "C"] } };
    assert.deepEqual(applyDeskChoices(locations, rates, false)[0].desk, ["B"]);
    assert.deepEqual(applyDeskChoices(locations, rates, true)[0].desk, ["B", "C"]);
  });

  it("an older 'switched off' list still works", () => {
    const locations = [{ code: 16, name: "Alger", communes: ["A", "B", "C"], desk: ["A", "B"] }];
    const rates = { 16: { home: 500, desk: 300, deskCommunes: null, deskOff: ["A"] } };
    assert.deepEqual(applyDeskChoices(locations, rates, true)[0].desk, ["B"]);
    assert.deepEqual(chosenDesks(rates[16], ["A", "B", "C"], ["A", "B"]), ["B"]);
  });

  it("every desk removed: no stop desk in that wilaya", () => {
    const locations = [{ code: 16, name: "Alger", communes: ["A", "B"], desk: ["A", "B"] }];
    const rates = { 16: { home: 500, desk: 300, deskCommunes: [] } };
    const compiled = compileShipping({ settings: { ...province() }, rates, locations: applyDeskChoices(locations, rates, true) });
    assert.equal(compiled.rates[16].desk, null);
    assert.equal(compiled.desks[16], undefined);
  });

  it("a stop desk price without any stop desk chosen is refused", () => {
    const settings = { mode: "province", homeEnabled: true, deskEnabled: true };
    const wilayas = [{ code: 16, name: "Alger", deskNames: ["A", "B"], deskPool: ["A", "B", "C"] }];
    assert.match(
      deskChoiceProblem(settings, { 16: { home: "500", desk: "300", deskCommunes: [] } }, wilayas),
      /Wilaya 16 Alger: no stop desk is chosen/,
    );
    assert.equal(deskChoiceProblem(settings, { 16: { home: "500", desk: "300", deskCommunes: ["C"] } }, wilayas), "");
    assert.equal(deskChoiceProblem(settings, { 16: { home: "500", desk: "300", deskCommunes: null } }, wilayas), "", "the default list");
    assert.equal(deskChoiceProblem(settings, { 16: { home: "500", desk: "", deskCommunes: [] } }, wilayas), "", "no desk price: fine");
    const none = [{ code: 52, name: "Beni Abbes", deskNames: [], deskPool: ["X"] }];
    assert.match(deskChoiceProblem(settings, { 52: { desk: "500", deskCommunes: null } }, none), /no stop desk is chosen/);
  });
});

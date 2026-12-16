// Shipping & delivery page: typed prices are checked (a typo never switches a
// method off silently) and the page knows when the storefront has older
// settings than the ones saved (a publish failed).
// A fake Prisma client is installed before the app modules load.
import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";

const db = { settings: null, rates: [], carrier: null };

const prismaFake = {
  shippingSettings: { findUnique: async () => db.settings },
  shippingRate: { findMany: async () => db.rates },
  carrierData: { findUnique: async () => db.carrier },
};
globalThis.prismaGlobal = new Proxy(
  {},
  { get: (_t, name) => prismaFake[name] || {} },
);

const {
  MAX_SHIPPING_PRICE,
  priceProblem,
  ratesProblem,
} = await import("../app/lib/shippingRules.js");
const {
  getShippingPublishStatus,
  loadShippingContext,
  publishShippingData,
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
    const swapped = JSON.stringify({ rates: reordered.rates, labels: reordered.labels, mode: reordered.mode });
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

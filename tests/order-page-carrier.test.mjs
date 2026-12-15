// End-to-end test of every carrier action the orders page can trigger,
// against a fake delivery company that answers exactly like DHD does
// (response shapes captured from the live platform.dhd-dz.com API).
//
// A fake Prisma client and a fake fetch are installed before the app modules
// load, so no database and no network are used. The host name is real because
// the client checks that the carrier address is public: when DNS is not
// available (offline) the suite skips instead of failing.
import { describe, it, before, beforeEach } from "node:test";
import assert from "node:assert/strict";
import dns from "node:dns/promises";

process.env.CARRIER_ENCRYPTION_KEY = "a".repeat(64);
const BASE = "https://platform.dhd-dz.com";

/* ------------------------------------------------------------ fake Prisma */
const db = { codOrder: [], carrier: [] };

const matches = (row, where = {}) =>
  Object.entries(where).every(([key, cond]) => {
    if (key === "OR") return cond.some((c) => matches(row, c));
    if (cond && typeof cond === "object" && !(cond instanceof Date)) {
      if ("not" in cond) return row[key] !== cond.not;
      if ("in" in cond) return cond.in.includes(row[key]);
      if ("notIn" in cond) return !cond.notIn.includes(row[key]);
      if ("lt" in cond) return row[key] !== null && row[key] < cond.lt;
      return true;
    }
    return row[key] === cond;
  });

function table(name) {
  const rows = () => db[name];
  return {
    findFirst: async ({ where } = {}) => rows().find((r) => matches(r, where)) || null,
    findUnique: async ({ where } = {}) => rows().find((r) => matches(r, where)) || null,
    findMany: async ({ where, take } = {}) => {
      const out = rows().filter((r) => matches(r, where));
      return take ? out.slice(0, take) : out;
    },
    update: async ({ where, data }) => {
      const row = rows().find((r) => matches(r, where));
      Object.assign(row, data);
      return row;
    },
    updateMany: async ({ where, data }) => {
      const hit = rows().filter((r) => matches(r, where));
      for (const r of hit) Object.assign(r, data);
      return { count: hit.length };
    },
    create: async ({ data }) => {
      rows().push({ ...data });
      return data;
    },
  };
}
const tables = { codOrder: table("codOrder"), carrier: table("carrier") };
globalThis.prismaGlobal = new Proxy({}, { get: (_t, n) => tables[String(n)] || table(String(n)) });

/* -------------------------------------------------------- fake DHD server */
const dhd = { parcels: {}, requests: [], printedAtCompany: false };
const record = (method, url) => {
  const u = new URL(url);
  const query = Object.fromEntries(u.searchParams.entries());
  dhd.requests.push({ method, path: u.pathname, query });
  return query;
};
const json = (body, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

function parcelRow(p) {
  return {
    tracking: p.tracking, reference: null, client: p.client, phone: p.phone,
    phone_2: p.phone_2 ?? null, adresse: p.adresse, stop_desk: p.stop_desk,
    commune_id: 1036, wilaya_id: p.wilaya_id, montant: String(p.montant),
    tarif_prestation: "500", tarif_retour: "50", type_id: 1,
    created_at: "2026-12-11 15:30:57", payment_id: p.payment_id ?? null,
    return_id: null, livred_at: p.livred_at ?? null, exchanged_at: null,
    return_asked_at: null, last_updated_at: "2026-12-11 15:30:57",
    products: p.products, status: p.status, global_status: "en_process",
    status_reason: p.status_reason || [], order_products: [],
  };
}

globalThis.fetch = async (input, init = {}) => {
  const url = String(input);
  const method = init.method || "GET";
  const q = record(method, url);
  const path = new URL(url).pathname;
  const parcel = dhd.parcels[q.tracking];

  if (path === "/api/v1/get/orders") {
    // archived parcels are not listed
    const listed = (p) => p && !p.archived;
    const list = q.tracking ? (listed(parcel) ? [parcel] : []) : Object.values(dhd.parcels).filter(listed);
    return json({ current_page: 1, data: list.map(parcelRow), per_page: 40, total: list.length });
  }
  if (path === "/api/v1/get/orders/status") {
    const data = {};
    for (const t of String(q.trackings || "").split(",").filter(Boolean)) {
      if (dhd.parcels[t] && !dhd.parcels[t].archived) {
        data[t] = { status: dhd.parcels[t].status, order_id: "", activity: [] };
      }
    }
    return json({ data });
  }
  if (path === "/api/v1/get/tracking/info") {
    if (!parcel) return json({ success: false, error: 10000, message: "Commande inexistante" });
    return json({ recipientName: parcel.client, shippedBy: "Artigiano", activity: [] });
  }
  if (path === "/api/v1/get/trackings/info") {
    const out = {};
    for (const t of new URL(url).searchParams.getAll("trackings[]")) {
      const p = dhd.parcels[t];
      if (!p || p.archived) continue;
      out[t] = {
        OrderInfo: {
          tracking: t, client: p.client, phone: p.phone, phone_2: p.phone_2 ?? null,
          adresse: p.adresse, wilaya_id: p.wilaya_id, commune: p.commune,
          montant: String(p.montant), remarque: p.remarque || "", produit: p.products,
          driver_name: p.driver_name || "", driver_phone: p.driver_phone || "",
          type_id: 1, tarif_prestation: "500", tarif_retour: "50", stop_desk: p.stop_desk,
        },
        status: p.status, activity: [], deliveryAttempts: [],
      };
    }
    return json(out);
  }
  if (path === "/api/v1/get/maj") return json([]);
  if (path === "/api/v1/get/order/label") {
    return new Response(Buffer.from("%PDF-1.4 fake label"), {
      status: 200, headers: { "content-type": "application/pdf" },
    });
  }
  if (path === "/api/v1/create/order") {
    const tracking = `DHD-NEW-${Object.keys(dhd.parcels).length + 1}`;
    dhd.parcels[tracking] = {
      tracking, client: q.client, phone: q.tel, phone_2: q.tel2 || null,
      adresse: q.adresse, wilaya_id: Number(q.wilaya), commune: q.commune,
      stop_desk: Number(q.stop_desk), montant: Number(q.montant),
      products: q.product, remarque: q.remarque || "", status: "prete_a_expedier",
    };
    return json({ success: true, tracking });
  }
  if (path === "/api/v1/update/order") {
    // always accepted (measured on the live API, even after a print)
    Object.assign(parcel, {
      phone: q.tel, phone_2: q.tel2 || null, adresse: q.adresse,
      products: q.product, remarque: q.remarque || "",
    });
    Object.assign(parcel, {
      client: q.client, wilaya_id: Number(q.wilaya), commune: q.commune,
      stop_desk: Number(q.stop_desk), montant: Number(q.montant),
    });
    return json({ success: true, message: "Commande modifiée" });
  }
  if (path === "/api/v1/valid/order") {
    parcel.status = "expedie";
    return json({ success: true, message: "Commande expédiée" });
  }
  if (path === "/api/v1/add/maj") return json({ success: true, message: "MAJ ajoutée" });
  if (path === "/api/v1/ask/for/order/return") return json({ success: true, message: "Retour demandé" });
  if (path === "/api/v1/valid/returns") return json({ returned: "success" });
  if (path === "/api/v1/delete/order") {
    if (!parcel) return json({ success: false, error: 10000, message: "Commande inexistante" });
    delete dhd.parcels[q.tracking];
    return json({ success: true, message: "Commande supprimée" });
  }
  throw new Error(`unexpected call ${method} ${path}`);
};

/* ------------------------------------------------------------------ setup */
const { encryptSecret } = await import("../app/models/crypto.server.js");
const svc = await import("../app/models/carrierOrders.server.js");

const SHOP = "artigiano-dev.myshopify.com";
const baseOrder = () => ({
  id: "o1", shop: SHOP, shopifyOrderId: "gid://shopify/Order/1", orderName: "#1083",
  status: "upload_to_delivery", customerName: "Anouar", phone: "0654833050", phone2: "",
  wilayaCode: 30, wilayaName: "Ouargla", commune: "Ouargla", address: "Ouargla",
  productTitle: "Derby salviano", variantTitle: "42 / Black", quantity: 1,
  deliveryType: "desk", shipping: 500, discount: 0, upsellTitle: "", total: 4500,
  note: "", carrier: "DHD Livraison", trackingNumber: "T1", carrierStatus: "prete_a_expedier",
  carrierValidated: false, labelPrinted: false, sentToCarrierAt: new Date("2026-12-11"),
  lastSyncedAt: null, carrierFee: 0, carrierPaid: false, deliveredAt: null,
  carrierUpdatedAt: null, carrierLastEvent: "", driverName: "", driverPhone: "",
  shopifyMarkedPaid: false, createdAt: new Date("2026-12-11"),
});
const baseParcel = () => ({
  tracking: "T1", client: "Anouar", phone: "0654833050", phone_2: null,
  adresse: "Ouargla", wilaya_id: 30, commune: "Ouargla", stop_desk: 1,
  montant: 4500, products: "Derby salviano (42 / Black)", remarque: "",
  status: "prete_a_expedier",
});
const lastUpdate = () => [...dhd.requests].reverse().find((r) => r.path === "/api/v1/update/order");
const order = () => db.codOrder[0];

let online = true;
before(async () => {
  try { await dns.lookup("platform.dhd-dz.com"); } catch { online = false; }
});
beforeEach(() => {
  db.codOrder = [baseOrder()];
  db.carrier = [{ shop: SHOP, name: "DHD Livraison", provider: "ecotrack", baseUrl: BASE, tokenCipher: encryptSecret("tok") }];
  dhd.parcels = { T1: baseParcel() };
  dhd.requests = [];
  dhd.printedAtCompany = false;
});

describe("orders page: carrier actions", () => {
  it("never writes parcel details to the delivery company", async (t) => {
    if (!online) return t.skip("no DNS");
    // the app has no way to change an uploaded parcel any more
    assert.equal(svc.updateCarrierOrder, undefined);
    assert.equal(svc.CARRIER_EDITABLE_FIELDS, undefined);
    assert.equal(svc.CARRIER_EDITABLE_AFTER_LABEL, undefined);

    // and nothing it does on an uploaded order calls /update/order
    const admin = { graphql: async () => ({ json: async () => ({ data: { order: { fulfillments: [] } } }) }) };
    await svc.syncCarrierOrderStatuses({ admin, shop: SHOP, orderId: "o1" });
    await svc.getCarrierOrderDetails({ shop: SHOP, orderId: "o1" });
    await svc.fetchBulkLabels({ shop: SHOP, orderIds: ["o1"] });
    await svc.addCarrierMaj({ shop: SHOP, orderId: "o1", content: "note" });
    assert.equal(lastUpdate(), undefined, "no /update/order was sent");
    const parcel = dhd.parcels.T1;
    assert.equal(parcel.client, "Anouar");
    assert.equal(parcel.wilaya_id, 30);
    assert.equal(parcel.commune, "Ouargla");
    assert.equal(parcel.montant, 4500);
  });

  it("syncs status, details and marks a delivered order paid in Shopify", async (t) => {
    if (!online) return t.skip("no DNS");
    Object.assign(dhd.parcels.T1, {
      status: "livré", client: "Anouar K", phone_2: "0661002003",
      commune: "Rouissat", remarque: "laisser chez le voisin",
      driver_name: "Fouad", driver_phone: "0560055453",
      payment_id: 721484, livred_at: "2026-12-12 10:00:00",
      status_reason: [{ remarque: "Client ne répond pas", station: "30 - Ouargla", livreur: "Fouad" }],
    });
    const paid = [];
    const admin = {
      graphql: async (query, { variables }) => ({
        json: async () =>
          query.includes("orderMarkAsPaid")
            ? (paid.push(variables.input.id), { data: { orderMarkAsPaid: { order: {}, userErrors: [] } } })
            : query.includes("canMarkAsPaid")
              ? { data: { order: { canMarkAsPaid: true, displayFinancialStatus: "PENDING" } } }
              : { data: { order: { fulfillments: [] } } },
      }),
    };
    const res = await svc.syncCarrierOrderStatuses({ admin, shop: SHOP, orderId: "o1" });
    assert.equal(res.ok, true, res.error);
    assert.equal(res.updated, 1);
    assert.equal(res.detailsUpdated, 1);
    assert.equal(res.markedPaid, 1);
    assert.deepEqual(paid, ["gid://shopify/Order/1"]);
    const o = order();
    assert.equal(o.carrierStatus, "livre");
    assert.equal(o.carrierValidated, true);
    assert.equal(o.customerName, "Anouar K");
    assert.equal(o.phone2, "0661002003");
    assert.equal(o.commune, "Rouissat");
    assert.equal(o.note, "laisser chez le voisin");
    assert.equal(o.driverName, "Fouad");
    assert.equal(o.carrierFee, 500);
    assert.equal(o.carrierPaid, true);
    assert.equal(o.shopifyMarkedPaid, true);
    assert.match(o.carrierLastEvent, /Client ne répond pas/);
    assert.ok(o.deliveredAt instanceof Date);

    // a second sync must not mark it paid again
    const again = await svc.syncCarrierOrderStatuses({ admin, shop: SHOP, orderId: "o1" });
    assert.equal(again.markedPaid, 0);
    assert.equal(paid.length, 1);
  });

  it("shows the full parcel in the details window", async (t) => {
    if (!online) return t.skip("no DNS");
    Object.assign(dhd.parcels.T1, {
      remarque: "fragile", driver_name: "Fouad", driver_phone: "0560055453",
      payment_id: 721484, livred_at: "2026-12-12 10:00:00",
    });
    const d = await svc.getCarrierOrderDetails({ shop: SHOP, orderId: "o1" });
    assert.equal(d.ok, true, d.error);
    assert.equal(d.tracking, "T1");
    assert.equal(d.parcel.commune, "Ouargla");
    assert.equal(d.parcel.note, "fragile");
    assert.equal(d.parcel.deliveryType, "desk");
    assert.equal(d.parcel.driverName, "Fouad");
    assert.equal(d.parcel.paid, true);
    assert.equal(d.parcel.fee, 500);
    assert.equal(d.labelPrinted, false);
    assert.ok(d.raw.parcel && d.raw.orderInfo, "raw data is exposed for checking");
  });

  it("prints labels and remembers that they are printed", async (t) => {
    if (!online) return t.skip("no DNS");
    const res = await svc.fetchBulkLabels({ shop: SHOP, orderIds: ["o1"] });
    assert.equal(res.ok, true, res.error);
    assert.equal(res.count, 1);
    assert.equal(Buffer.from(res.labels[0].base64, "base64").toString("latin1").slice(0, 5), "%PDF-");
    assert.equal(order().labelPrinted, true);
  });

  it("uploads, validates, adds a note, asks and confirms a return, deletes", async (t) => {
    if (!online) return t.skip("no DNS");
    // upload
    Object.assign(order(), { trackingNumber: "", status: "confirmed", carrier: "" });
    const up = await svc.uploadOrderToCarrier({ shop: SHOP, orderId: "o1" });
    assert.equal(up.ok, true, up.error);
    assert.ok(up.tracking.startsWith("DHD-NEW-"));
    assert.equal(order().carrierStatus, "prete_a_expedier");

    // validate & ship
    const admin = { graphql: async () => ({ json: async () => ({ data: { order: { fulfillments: [] } } }) }) };
    const val = await svc.validCarrierOrder({ admin, shop: SHOP, orderId: "o1", askCollection: true });
    assert.equal(val.ok, true, val.error);
    assert.equal(order().carrierValidated, true);
    assert.equal(order().carrierStatus, "expedie");
    assert.equal(dhd.requests.find((r) => r.path === "/api/v1/valid/order").query.ask_collection, "1");

    // tracking note (MAJ)
    const maj = await svc.addCarrierMaj({ shop: SHOP, orderId: "o1", content: "rappeler demain" });
    assert.equal(maj.ok, true, maj.error);
    assert.equal(await svc.addCarrierMaj({ shop: SHOP, orderId: "o1", content: "  " }).then((r) => r.ok), false);

    // return cycle
    assert.equal((await svc.askCarrierReturn({ shop: SHOP, orderId: "o1" })).ok, true);
    assert.equal(order().carrierStatus, "retour_demande");
    assert.equal((await svc.validCarrierReturn({ shop: SHOP, orderId: "o1" })).ok, true);
    assert.equal(order().carrierStatus, "retour_recu");

    // delete the parcel: the order goes back to new
    const del = await svc.deleteCarrierOrder({ shop: SHOP, orderId: "o1" });
    assert.equal(del.ok, true, del.error);
    assert.equal(order().trackingNumber, "");
    assert.equal(order().status, "confirmed", "ready to be edited and uploaded again");
    assert.equal(order().labelPrinted, false);
  });

  it("frees the order when its window finds the parcel deleted there", async (t) => {
    if (!online) return t.skip("no DNS");
    Object.assign(db.codOrder[0], { labelPrinted: true, carrierLastEvent: "Prête à expédier" });
    dhd.parcels = {}; // deleted there, the app does not know yet

    const d = await svc.getCarrierOrderDetails({ shop: SHOP, orderId: "o1" });
    assert.equal(d.ok, true, d.error);
    assert.equal(d.missing, true, "the window says the parcel is gone");
    assert.equal(d.freed, true);

    const o = order();
    assert.equal(o.status, "confirmed");
    assert.equal(o.trackingNumber, "");
    assert.equal(o.carrierStatus, "");
    assert.equal(o.carrier, "");
    assert.equal(o.labelPrinted, false);
    assert.equal(o.carrierLastEvent, "");
    // the customer's order itself is kept
    assert.equal(o.customerName, "Anouar");
    assert.equal(o.total, 4500);
  });

  it("the sync frees orders whose parcel was deleted there", async (t) => {
    if (!online) return t.skip("no DNS");
    db.codOrder.push({ ...baseOrder(), id: "o2", orderName: "#1002", trackingNumber: "T2" });
    dhd.parcels = { T2: { ...baseParcel(), tracking: "T2" } }; // T1 deleted there

    const admin = { graphql: async () => ({ json: async () => ({ data: { order: { fulfillments: [] } } }) }) };
    const sync = await svc.syncCarrierOrderStatuses({ admin, shop: SHOP });
    assert.equal(sync.ok, true, sync.error);
    assert.equal(sync.freed, 1);

    assert.equal(db.codOrder[0].status, "confirmed");
    assert.equal(db.codOrder[0].trackingNumber, "");
    // the parcel that still exists is untouched
    assert.equal(db.codOrder[1].trackingNumber, "T2");
    assert.equal(db.codOrder[1].carrierStatus, "prete_a_expedier");
  });

  it("never frees an archived parcel (missing from the lists, but still known)", async (t) => {
    if (!online) return t.skip("no DNS");
    dhd.parcels.T1.archived = true;

    const admin = { graphql: async () => ({ json: async () => ({ data: { order: { fulfillments: [] } } }) }) };
    const sync = await svc.syncCarrierOrderStatuses({ admin, shop: SHOP });
    assert.equal(sync.ok, true, sync.error);
    assert.equal(sync.freed, 0);
    assert.equal(order().trackingNumber, "T1");

    const d = await svc.getCarrierOrderDetails({ shop: SHOP, orderId: "o1" });
    assert.equal(d.ok, true, d.error);
    assert.notEqual(d.freed, true);
    assert.equal(order().trackingNumber, "T1");
    assert.equal(order().status, "upload_to_delivery");
  });

  it("a network error is never taken for a deleted parcel", async (t) => {
    if (!online) return t.skip("no DNS");
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) => {
      if (String(input).includes("/get/tracking/info")) throw new Error("network down");
      if (String(input).includes("/get/")) return new Response("{}", { status: 503 });
      return realFetch(input, init);
    };
    try {
      const admin = { graphql: async () => ({ json: async () => ({ data: {} }) }) };
      await svc.syncCarrierOrderStatuses({ admin, shop: SHOP }).catch(() => null);
      await svc.getCarrierOrderDetails({ shop: SHOP, orderId: "o1" }).catch(() => null);
    } finally {
      globalThis.fetch = realFetch;
    }
    assert.equal(order().trackingNumber, "T1");
  });

  it("a generic 'not found' answer is never taken for a deleted parcel", async (t) => {
    if (!online) return t.skip("no DNS");
    dhd.parcels = {};
    const realFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) =>
      String(input).includes("/get/tracking/info")
        ? json({ message: "Not Found" }, 404)
        : realFetch(input, init);
    try {
      const admin = { graphql: async () => ({ json: async () => ({ data: {} }) }) };
      const sync = await svc.syncCarrierOrderStatuses({ admin, shop: SHOP });
      assert.equal(sync.freed || 0, 0);
      const d = await svc.getCarrierOrderDetails({ shop: SHOP, orderId: "o1" });
      assert.notEqual(d.freed, true);
    } finally {
      globalThis.fetch = realFetch;
    }
    assert.equal(order().trackingNumber, "T1");
  });

  it("never frees a parcel sent with another company than the one connected now", async (t) => {
    if (!online) return t.skip("no DNS");
    order().carrier = "Yalidine"; // the shop changed company since
    dhd.parcels = {};

    const admin = { graphql: async () => ({ json: async () => ({ data: {} }) }) };
    const sync = await svc.syncCarrierOrderStatuses({ admin, shop: SHOP });
    assert.equal(sync.ok, true, sync.error);
    assert.equal(sync.freed, 0);
    const d = await svc.getCarrierOrderDetails({ shop: SHOP, orderId: "o1" });
    assert.notEqual(d.freed, true);
    assert.equal(order().trackingNumber, "T1");
    assert.equal(order().status, "upload_to_delivery");
  });

  it("syncs on its own when the page opens, spaced out for the company's limit", async (t) => {
    if (!online) return t.skip("no DNS");
    const shop = "auto-sync.myshopify.com"; // its own shop: the spacing is per shop
    db.carrier.push({ ...db.carrier[0], shop });
    db.codOrder = [{ ...baseOrder(), shop }];
    dhd.parcels = {}; // deleted there
    const admin = { graphql: async () => ({ json: async () => ({ data: {} }) }) };
    const statusCalls = () =>
      dhd.requests.filter((r) => r.path === "/api/v1/get/orders/status").length;

    // the page opened twice at once: one sync, shared
    const [a, b] = await Promise.all([
      svc.autoSyncCarrierStatuses({ admin, shop }),
      svc.autoSyncCarrierStatuses({ admin, shop }),
    ]);
    assert.equal(a.ok, true, a.error);
    assert.equal(a.freed, 1);
    assert.deepEqual(b, a);
    assert.equal(statusCalls(), 1);
    assert.equal(order().status, "confirmed");
    assert.equal(order().trackingNumber, "");

    // opened again right after: nothing asked to the company
    const again = await svc.autoSyncCarrierStatuses({ admin, shop });
    assert.equal(again.skipped, true);
    const one = await svc.autoSyncCarrierStatuses({ admin, shop, orderId: "o1" });
    assert.equal(one.skipped, true, "the whole shop was just synced");
    assert.equal(statusCalls(), 1);
  });

  it("deleting a parcel already deleted there frees the order too", async (t) => {
    if (!online) return t.skip("no DNS");
    dhd.parcels = {};
    const del = await svc.deleteCarrierOrder({ shop: SHOP, orderId: "o1" });
    assert.equal(del.ok, true, del.error);
    assert.match(del.message, /back to Confirmed/);
    assert.equal(order().trackingNumber, "");
    assert.equal(order().status, "confirmed");
  });

  it("reports a clear error when the company is not connected", async () => {
    db.carrier = [];
    const sync = await svc.syncCarrierOrderStatuses({ admin: null, shop: SHOP, orderId: "o1" });
    assert.equal(sync.ok, false);
    assert.match(sync.error, /Connect your delivery company/i);
    const details = await svc.getCarrierOrderDetails({ shop: SHOP, orderId: "o1" });
    assert.equal(details.ok, false);
    assert.match(details.error, /not connected/i);
  });
});

import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  CarrierError,
  assertPublicHost,
  buildLocations,
  createEcotrackClient,
  isPrivateAddress,
  normalizeBaseUrl,
  normalizeCommunes,
  normalizeFees,
  normalizeWilayas,
} from "../app/carriers/ecotrack.server.js";

describe("Ecotrack SSRF & URL Security", () => {
  it("accepts clean HTTPS domains and strips path", () => {
    assert.equal(
      normalizeBaseUrl("https://platform.dhd-dz.com/api/v1/extra"),
      "https://platform.dhd-dz.com",
    );
  });

  it("rejects HTTP, IP addresses, localhost, custom ports, and credentials", () => {
    const bad = [
      "http://platform.dhd-dz.com",
      "https://127.0.0.1",
      "https://192.168.1.1",
      "https://localhost",
      "https://platform.dhd-dz.com:8443",
      "https://user:pass@platform.dhd-dz.com",
      "https://internal.local",
      "not-a-url",
    ];
    for (const url of bad) {
      assert.throws(() => normalizeBaseUrl(url), CarrierError);
    }
  });

  it("detects private IPv4 and IPv6 addresses", async () => {
    assert.equal(isPrivateAddress("10.0.0.1"), true);
    assert.equal(isPrivateAddress("172.16.5.1"), true);
    assert.equal(isPrivateAddress("192.168.0.5"), true);
    assert.equal(isPrivateAddress("169.254.169.254"), true);
    assert.equal(isPrivateAddress("127.0.0.1"), true);
    assert.equal(isPrivateAddress("::1"), true);
    assert.equal(isPrivateAddress("::ffff:127.0.0.1"), true);
    assert.equal(isPrivateAddress("41.111.12.5"), false);

    await assert.rejects(
      () =>
        assertPublicHost("evil.example.com", async () => [
          { address: "169.254.169.254" },
        ]),
      CarrierError,
    );
  });
});

describe("Ecotrack Data Normalizers", () => {
  it("normalizes wilayas, communes, fees, and builds active locations", () => {
    const wilayas = normalizeWilayas([
      { wilaya_id: "16", wilaya_name: "Alger" },
      { wilaya_id: 16, wilaya_name: "Alger duplicate" },
      { wilaya_id: "31", wilaya_name: "Oran" },
    ]);
    assert.equal(wilayas.length, 2);

    const communes = normalizeCommunes([
      { wilaya_id: 16, nom: "Hydra", has_stop_desk: 1, is_active: 1 },
      { wilaya_id: 16, nom: "InactiveTown", has_stop_desk: 0, is_active: 0 },
      { wilaya_id: 31, nom: "Bir El Djir", has_stop_desk: 0 },
    ]);
    const locations = buildLocations(wilayas, communes);
    assert.equal(locations.length, 2);
    assert.deepEqual(locations[0].communes, ["Hydra"]);
    assert.deepEqual(locations[0].desk, ["Hydra"]);

    const fees = normalizeFees({
      livraison: [{ wilaya_id: 16, tarif: "500", tarif_stopdesk: "350" }],
    });
    assert.deepEqual(fees[16], { home: 500, desk: 350 });
  });
});

describe("Ecotrack API Client Operations", () => {
  const publicLookup = async () => [{ address: "41.111.12.5" }];

  it("retries automatically on 429 Too Many Requests and sends upsell in product label", async () => {
    let calls = 0;
    let sentBody = null;
    const client = createEcotrackClient({
      baseUrl: "https://platform.dhd-dz.com",
      token: "test-token",
      lookup: publicLookup,
      sleep: async () => {},
      fetchImpl: async (url, init) => {
        calls += 1;
        if (calls === 1) {
          return new Response(JSON.stringify({ message: "Too Many Attempts" }), {
            status: 429,
            headers: { "Retry-After": "1" },
          });
        }
        sentBody = JSON.parse(init.body);
        return new Response(
          JSON.stringify({ success: true, tracking: "DHD-123456" }),
          { status: 200, headers: { "Content-Type": "application/json" } },
        );
      },
    });

    const res = await client.createOrder({
      orderName: "#1042",
      customerName: "Amine",
      phone: "0555123456",
      commune: "Hydra",
      wilayaCode: 16,
      total: 5200,
      productTitle: "Sneakers",
      variantTitle: "Black / 42",
      quantity: 2,
      upsellTitle: "Leather Belt",
      deliveryType: "desk",
    });

    assert.equal(calls, 2);
    assert.equal(res.ok, true);
    assert.equal(res.tracking, "DHD-123456");
    assert.equal(sentBody.reference, "1042");
    assert.equal(sentBody.stop_desk, 1);
    assert.equal(sentBody.produit, "Sneakers (Black / 42) x2 + Leather Belt");
  });

  it("handles base64 JSON labels cleanly", async () => {
    const fakePdf = Buffer.from("%PDF-1.4 test").toString("base64");
    const client = createEcotrackClient({
      baseUrl: "https://platform.dhd-dz.com",
      token: "test-token",
      lookup: publicLookup,
      fetchImpl: async () =>
        new Response(JSON.stringify({ pdf: fakePdf }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        }),
    });

    const label = await client.getOrderLabel("DHD-123456");
    assert.equal(label.ok, true);
    assert.equal(label.contentType, "application/pdf");
    assert.equal(label.bytes.toString("utf8"), "%PDF-1.4 test");
  });
});

// Each call checked against "ECOTRACK API.postman_collection.json": method,
// path, parameter names, and the document's example answers.
describe("Ecotrack client matches the API document", () => {
  const publicLookup = async () => [{ address: "41.111.12.5" }];

  // answers every request with `reply(url, init)` and records the requests
  function recordingClient(reply) {
    const requests = [];
    const client = createEcotrackClient({
      baseUrl: "https://platform.dhd-dz.com",
      token: "tok",
      lookup: publicLookup,
      sleep: async () => {},
      fetchImpl: async (url, init) => {
        const u = new URL(url);
        requests.push({
          method: init.method,
          path: u.pathname,
          query: u.searchParams,
          body: init.body ? JSON.parse(init.body) : null,
          auth: init.headers.Authorization,
        });
        const [status, json] = reply(u, init);
        return new Response(JSON.stringify(json), {
          status,
          headers: { "Content-Type": "application/json" },
        });
      },
    });
    return { client, requests };
  }

  it("validate/token: GET with api_token, reads VALID_TOKEN / INVALID_TOKEN / TOKEN_NOT_ALLOWED", async () => {
    for (const [message, expected] of [
      ["VALID_TOKEN", { ok: true }],
      ["INVALID_TOKEN", { ok: false, reason: "invalid" }],
      ["TOKEN_NOT_ALLOWED", { ok: false, reason: "not_allowed" }],
    ]) {
      const { client, requests } = recordingClient(() => [200, { success: message === "VALID_TOKEN", message }]);
      assert.deepEqual(await client.validateToken(), expected);
      assert.equal(requests[0].method, "GET");
      assert.equal(requests[0].path, "/api/v1/validate/token");
      assert.equal(requests[0].query.get("api_token"), "tok");
      assert.equal(requests[0].auth, "Bearer tok");
    }
  });

  it("create/order: POST with the documented fields, reads the tracking and the 10002 error", async () => {
    const { client, requests } = recordingClient(() => [200, { success: true, tracking: "ECQFLD2103047673" }]);
    const res = await client.createOrder({
      orderName: "#1001",
      customerName: "Client",
      phone: "0550000000",
      commune: "Hydra",
      wilayaCode: 16,
      total: 3500,
      productTitle: "Shoes",
      deliveryType: "home",
    });
    assert.deepEqual(res, { ok: true, tracking: "ECQFLD2103047673" });
    const r = requests[0];
    assert.equal(r.method, "POST");
    assert.equal(r.path, "/api/v1/create/order");
    // the required fields of the document
    for (const key of ["nom_client", "telephone", "adresse", "commune", "code_wilaya", "montant", "type"]) {
      assert.ok(r.body[key] !== undefined && r.body[key] !== "", `missing ${key}`);
    }
    assert.equal(r.body.type, 1);
    assert.equal(r.body.stop_desk, 0);
    assert.match(String(r.body.telephone), /^\d{9,10}$/);

    const failing = recordingClient(() => [200, { success: false, error: 10002, message: "Pas de livraison pour la wilaya sélectionnée" }]);
    const err = await failing.client.createOrder({ orderName: "#1", customerName: "a", phone: "0550000000", commune: "x", wilayaCode: 1, total: 1 });
    assert.equal(err.ok, false);
    assert.equal(err.code, 10002);
    assert.match(err.error, /Pas de livraison/);
  });

  it("create/orders: keeps the created parcels of a 422 answer (results keyed by reference)", async () => {
    const { client, requests } = recordingClient(() => [
      422,
      {
        results: {
          DEMO852: { telephone: ["Le champ téléphone est obligatoire."] },
          DEMO853: { success: true, tracking: "ECTNYH2407062554" },
        },
      },
    ]);
    const base = { customerName: "c", phone: "0550000000", commune: "x", wilayaCode: 5, total: 5000 };
    const res = await client.createOrders([
      { ...base, orderName: "DEMO852" },
      { ...base, orderName: "DEMO853" },
    ]);
    assert.equal(requests[0].path, "/api/v1/create/orders");
    assert.deepEqual(Object.keys(requests[0].body.orders), ["0", "1"]);
    assert.equal(requests[0].body.orders["1"].reference, "DEMO853");
    assert.equal(res.ok, true);
    assert.deepEqual(res.results.DEMO853, { ok: true, tracking: "ECTNYH2407062554" });
    assert.equal(res.results.DEMO852.ok, false);
    assert.match(res.results.DEMO852.error, /téléphone/);
  });

  it("create/orders: refuses more than the documented 100 orders per request", async () => {
    const { client } = recordingClient(() => [200, { results: {} }]);
    await assert.rejects(() => client.createOrders(new Array(101).fill({})), CarrierError);
  });

  it("update, delete, valid, maj, return: documented methods, paths and parameter names", async () => {
    const { client, requests } = recordingClient(() => [200, { success: true, message: "ok" }]);
    await client.updateOrder("T1", { client: "A", tel: "0550000000", tel2: "0660000000", wilaya: 16, product: "P", stop_desk: 1, fragile: 1, gps_link: "https://g.co/x" });
    await client.deleteOrder("T1");
    await client.validOrder("T1", true);
    await client.addMaj("T1", "Call after 17h");
    await client.askForOrderReturn("T1");

    const [update, del, valid, maj, ret] = requests;
    assert.equal(update.method, "POST");
    assert.equal(update.path, "/api/v1/update/order");
    for (const key of ["tracking", "client", "tel", "tel2", "wilaya", "product", "stop_desk", "fragile", "gps_link"]) {
      assert.ok(update.query.has(key), `update/order is missing ${key}`);
    }
    assert.equal(del.method, "DELETE");
    assert.equal(del.path, "/api/v1/delete/order");
    assert.equal(del.query.get("tracking"), "T1");
    assert.equal(valid.method, "POST");
    assert.equal(valid.path, "/api/v1/valid/order");
    assert.equal(valid.query.get("ask_collection"), "1");
    assert.equal(maj.method, "POST");
    assert.equal(maj.path, "/api/v1/add/maj");
    assert.equal(maj.query.get("content"), "Call after 17h");
    assert.equal(ret.method, "POST");
    assert.equal(ret.path, "/api/v1/ask/for/order/return");
  });

  it("valid/returns: JSON body { trackings: [...] }, reads returned success / fail", async () => {
    const ok = recordingClient(() => [200, { returned: "success" }]);
    assert.equal((await ok.client.validReturns(["ECO1", "ECO2"])).ok, true);
    assert.equal(ok.requests[0].method, "POST");
    assert.equal(ok.requests[0].path, "/api/v1/valid/returns");
    assert.deepEqual(ok.requests[0].body, { trackings: ["ECO1", "ECO2"] });

    const fail = recordingClient(() => [200, { returned: "fail" }]);
    assert.equal((await fail.client.validReturns(["ECO1"])).ok, false);
  });

  it("get/orders/status: sends the required status=all, splits by 100, reads attempts and desk", async () => {
    const trackings = Array.from({ length: 150 }, (_, i) => `ECO${i}`);
    const { client, requests } = recordingClient((u) => {
      const data = {};
      for (const t of u.searchParams.get("trackings").split(",")) {
        data[t] = { status: "en_livraison", order_id: "1", desk_phone: "", desk_commune: "", desk_map_link: "", desk_address: "", activity: [] };
      }
      data.ECO0 = {
        status: "suspendu",
        order_id: "1237",
        desk_phone: "0550 00 00 00",
        desk_commune: "Hydra",
        desk_map_link: "https://maps.app.goo.gl/x",
        desk_address: "Rue 1",
        activity: [
          { reason: "Le client est absent", details: "test", station: "Station principale", driver: "HINI Djamel", date: "2025-07-16", time: "02:09:11", postponed_to: "2025-07-19" },
        ],
      };
      return [200, { data }];
    });

    const res = await client.getOrdersStatus(trackings);
    assert.equal(requests.length, 2);
    assert.equal(requests[0].path, "/api/v1/get/orders/status");
    assert.equal(requests[0].query.get("status"), "all");
    assert.equal(requests[0].query.get("api_token"), "tok");
    assert.equal(requests[0].query.get("trackings").split(",").length, 100);
    assert.equal(requests[1].query.get("trackings").split(",").length, 50);
    assert.equal(Object.keys(res.statuses).length, 150);
    assert.equal(res.statuses.ECO0, "suspendu");
    assert.deepEqual(res.details.ECO0.attempts[0], {
      reason: "Le client est absent",
      details: "test",
      station: "Station principale",
      driver: "HINI Djamel",
      date: "2025-07-16",
      time: "02:09:11",
      postponedTo: "2025-07-19",
    });
    assert.equal(res.details.ECO0.desk.commune, "Hydra");
    assert.equal(res.details.ECO1.desk, null);
  });

  it("tracking/info, trackings/info, get/maj, get/orders: documented paths and parameters", async () => {
    const { client, requests } = recordingClient((u) => {
      if (u.pathname.endsWith("/get/maj")) {
        return [200, [{ remarque: "Test", station: "", livreur: "", created_at: "2021-03-05 11:04:19", tracking: "T1" }]];
      }
      if (u.pathname.endsWith("/get/orders")) {
        return [200, { current_page: 1, data: [{ tracking: "T1", status: "prete_a_expedier" }] }];
      }
      return [200, { recipientName: "client", activity: [{ date: "2021-03-04", time: "22:32:47", status: "picked" }] }];
    });
    const info = await client.getTrackingInfo("T1");
    await client.getTrackingsInfo(["T1", "T2"]);
    const maj = await client.getMaj("T1");
    const list = await client.getOrders({ page: 2, startDate: "2025-01-01", endDate: "2025-01-31", tracking: "T1" });

    assert.equal(info.info.activity[0].status, "picked");
    assert.equal(requests[0].path, "/api/v1/get/tracking/info");
    assert.equal(requests[1].path, "/api/v1/get/trackings/info");
    assert.deepEqual(requests[1].query.getAll("trackings[]"), ["T1", "T2"]);
    assert.equal(maj.items[0].remarque, "Test");
    assert.equal(requests[3].path, "/api/v1/get/orders");
    assert.equal(requests[3].query.get("start_date"), "2025-01-01");
    assert.equal(requests[3].query.get("end_date"), "2025-01-31");
    assert.equal(list.orders[0].status, "prete_a_expedier");
  });

  it("configuration endpoints: wilayas, communes, desks and fees", async () => {
    const { client, requests } = recordingClient((u) => {
      if (u.pathname.endsWith("/get/wilayas")) return [200, [{ wilaya_id: 16, wilaya_name: "Alger" }]];
      if (u.pathname.endsWith("/get/fees")) return [200, { livraison: [{ wilaya_id: 16, tarif: "400", tarif_stopdesk: "250" }] }];
      if (u.pathname.endsWith("/get/desks")) {
        return [200, { my_desk: { hub_name: "Station Batna", location: { wilaya: "Batna", commune: "Batna" } }, other_desks: [{ name: "Station Adrar", code_wilaya: "1", wilaya: "Adrar", commune: "Adrar" }] }];
      }
      return [200, { 0: { nom: "Hydra", wilaya_id: 16, code_postal: "1616", has_stop_desk: 1, is_active: 1 } }];
    });
    assert.deepEqual(await client.getWilayas(), [{ code: 16, name: "Alger" }]);
    assert.deepEqual(await client.getFees(), { 16: { home: 400, desk: 250 } });
    assert.equal((await client.getDesks()).length, 2);
    assert.equal((await client.getCommunes([16]))[0].name, "Hydra");
    assert.deepEqual(
      requests.map((r) => r.path),
      ["/api/v1/get/wilayas", "/api/v1/get/fees", "/api/v1/get/desks", "/api/v1/get/communes"],
    );
  });
});

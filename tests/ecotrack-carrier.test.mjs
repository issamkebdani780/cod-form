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

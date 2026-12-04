// Downloads the wilayas, communes and delivery fees from the DHD (Ecotrack) API
// and generates the files the app needs.
//
// Run from the project root:
//   $env:DHD_TOKEN = "your-token"        (PowerShell, this window only)
//   node scripts/fetch-dhd-data.mjs
//
// The token is read from the environment and is never written to any file.

import { mkdir, writeFile } from "node:fs/promises";

const BASE = process.env.DHD_BASE_URL || "https://platform.dhd-dz.com";
const TOKEN = process.env.DHD_TOKEN;

if (!TOKEN) {
  console.error('Set your token first:  $env:DHD_TOKEN = "your-token"');
  process.exit(1);
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function get(path, attempt = 1) {
  const response = await fetch(`${BASE}${path}`, {
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      Accept: "application/json",
    },
  });

  // too many requests: wait and try again
  if (response.status === 429 && attempt <= 5) {
    console.log(`  rate limited, waiting ${attempt * 2}s...`);
    await sleep(attempt * 2000);
    return get(path, attempt + 1);
  }

  if (!response.ok) {
    const body = (await response.text()).slice(0, 200);
    throw new Error(`${path} -> HTTP ${response.status} ${body}`);
  }
  return response.json();
}

console.log("Downloading wilayas and fees...");
const wilayas = await get("/api/v1/get/wilayas");
await sleep(400);
const feesData = await get("/api/v1/get/fees");

const locations = [];
for (const wilaya of wilayas) {
  await sleep(400); // be gentle with the API (it has a rate limit)
  const communes = await get(
    `/api/v1/get/communes?wilaya_id=${wilaya.wilaya_id}`,
  );
  locations.push({
    code: wilaya.wilaya_id,
    name: wilaya.wilaya_name,
    communes: communes.map((c) => ({
      name: c.nom,
      postalCode: c.code_postal,
      stopDesk: c.has_stop_desk === 1,
    })),
  });
  console.log(
    `  ${String(wilaya.wilaya_id).padStart(2, "0")} ${wilaya.wilaya_name}: ${communes.length} communes`,
  );
}

// fees: what DHD charges the merchant (home delivery and stop desk), per wilaya
const fees = {};
for (const row of feesData.livraison || []) {
  fees[row.wilaya_id] = {
    home: Number(row.tarif),
    desk: Number(row.tarif_stopdesk),
  };
}

await mkdir("app/data", { recursive: true });

// 1. full data for the server (used later for the carrier integration)
await writeFile(
  "app/data/dhd-locations.json",
  JSON.stringify(locations, null, 2),
  "utf8",
);

// 2. delivery fees
await writeFile(
  "app/data/dhd-fees.json",
  JSON.stringify({ fetchedAt: new Date().toISOString(), fees }, null, 2),
  "utf8",
);

// 3. light file for the storefront form: commune names, plus the communes
//    that have a stop desk
const storefront = locations.map((w) => ({
  code: w.code,
  name: w.name,
  communes: w.communes.map((c) => c.name),
  desk: w.communes.filter((c) => c.stopDesk).map((c) => c.name),
}));
await writeFile(
  "extensions/cod-form-block/assets/cod-locations.js",
  "// GENERATED from the DHD API by scripts/fetch-dhd-data.mjs - do not edit by hand.\n" +
    `window.COD_LOCATIONS = ${JSON.stringify(storefront)};\n`,
  "utf8",
);

const communeCount = locations.reduce((sum, w) => sum + w.communes.length, 0);
console.log(
  `\nDone: ${locations.length} wilayas, ${communeCount} communes, ${Object.keys(fees).length} fee rows.`,
);
console.log("Written: app/data/dhd-locations.json, app/data/dhd-fees.json,");
console.log("         extensions/cod-form-block/assets/cod-locations.js");
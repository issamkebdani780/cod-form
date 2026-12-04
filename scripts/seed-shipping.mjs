// Loads the DHD delivery fees (app/data/dhd-fees.json) into the ShippingRate
// table for one store, so orders get a real shipping price.
//
// Run from the project root:
//   node scripts/seed-shipping.mjs artigiano-dev-gyttsl8y.myshopify.com
//
// Note: DHD fees are what the carrier charges YOU. They are used here as the
// starting price for customers; the Shipping Fees page (next sprint) lets the
// merchant change them.

import { readFile } from "node:fs/promises";
import { PrismaClient } from "@prisma/client";

const shop = process.argv[2];
if (!shop) {
  console.error(
    "Usage: node scripts/seed-shipping.mjs <your-store>.myshopify.com",
  );
  process.exit(1);
}

const prisma = new PrismaClient();

try {
  const { fees } = JSON.parse(await readFile("app/data/dhd-fees.json", "utf8"));

  for (const [code, price] of Object.entries(fees)) {
    await prisma.shippingRate.upsert({
      where: { shop_wilayaCode: { shop, wilayaCode: Number(code) } },
      update: { homePrice: price.home, deskPrice: price.desk },
      create: {
        shop,
        wilayaCode: Number(code),
        homePrice: price.home,
        deskPrice: price.desk,
      },
    });
  }

  console.log(`Saved ${Object.keys(fees).length} shipping rates for ${shop}`);
} finally {
  await prisma.$disconnect();
}
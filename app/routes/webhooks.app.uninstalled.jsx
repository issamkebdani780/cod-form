import { authenticate } from "../shopify.server";
import db from "../db.server";

export const action = async ({ request }) => {
  const { shop, topic } = await authenticate.webhook(request);

  console.log(`Received ${topic} webhook for ${shop}`);

  // Webhook requests can trigger multiple times and after an app has already been uninstalled.
  // Immediately wipe sessions, encrypted credentials (carrier + CAPI pixels), cache, and uploads.
  await db.$transaction([
    db.session.deleteMany({ where: { shop } }),
    db.carrier.deleteMany({ where: { shop } }),
    db.carrierData.deleteMany({ where: { shop } }),
    db.pixelConfig.deleteMany({ where: { shop } }),
    db.upload.deleteMany({ where: { shop } }),
  ]);

  return new Response();
};

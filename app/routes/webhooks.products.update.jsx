import { authenticate, unauthenticated } from "../shopify.server";
import {
  syncUpsellPriceFromProduct,
  toPublicOffers,
} from "../models/offers.server";
import { publishOffers } from "../models/publish.server";

// Keeps the upsell price shown in the storefront form equal to the product's
// live Shopify price (the order is always charged the live price).
export const action = async ({ request }) => {
  const { shop, payload } = await authenticate.webhook(request);

  try {
    const updated = await syncUpsellPriceFromProduct(shop, payload);
    if (updated) {
      const { admin } = await unauthenticated.admin(shop);
      await publishOffers(admin, toPublicOffers(updated));
    }
  } catch (error) {
    // a 200 is still returned: Shopify retrying would not fix this
    console.error(`products/update for ${shop} failed:`, error);
  }

  return new Response();
};

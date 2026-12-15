// Prices when an order is edited from the Orders page: shared by the Edit
// window (live preview) and the tests. The server always re-checks them
// against Shopify before saving.

// the titles of the shipping line in Shopify (as set when the order is created)
export const SHIPPING_LINE_TITLES = {
  home: "Home delivery",
  desk: "Stop desk",
};

/**
 * The edited order's prices, before the merchant types a total.
 *   pricing: what Shopify has now (see getOrderVariantOptions):
 *     { mainUnitPrice, mainDiscount, otherLinesTotal, shipping, total }
 *   unitPrice / quantity: the main product as picked in the form
 *   shipping: the delivery price for the address in the form
 *   variantChanged: the main product line is replaced (its price cut goes too)
 * Returns:
 *   products   main product amount (unit price x quantity)
 *   full       products + other items (upsell) + delivery, before any price cut
 *   keptCut    the price cut the merchant gave earlier that stays
 *   suggested  the total to collect if the merchant types nothing
 *   min        the lowest total possible (only the main product can be cut)
 */
export function estimateEditedTotal({
  pricing,
  unitPrice,
  quantity,
  shipping,
  variantChanged,
}) {
  const products = Math.round(Number(unitPrice || 0) * Number(quantity || 0));
  const others = Math.round(Number(pricing?.otherLinesTotal || 0));
  const full = products + others + Math.round(Number(shipping || 0));
  const keptCut = variantChanged
    ? 0
    : Math.min(Math.round(Number(pricing?.mainDiscount || 0)), products);
  return {
    products,
    full,
    keptCut,
    suggested: full - keptCut,
    min: full - products,
  };
}

/** Why a typed total cannot be used, or "" when it can. */
export function totalProblem(total, { full, min }) {
  if (total === null) return "Enter the total to collect.";
  if (total > full) {
    return `It can't be more than ${full} (products + delivery): you can only lower it.`;
  }
  if (total < min) {
    return `It can't be less than ${min} (delivery and other items are not discounted).`;
  }
  return "";
}

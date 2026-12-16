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

const variantName = (title) =>
  title === "Default Title" || title === "Default" ? "" : String(title || "");
const sameText = (a, b) =>
  String(a || "").trim().toLowerCase() === String(b || "").trim().toLowerCase();

/** An upsell line as named in the order: "Derby (42)" (as createCodOrder does). */
export function upsellLabel(productTitle, variantTitle) {
  const v = variantName(variantTitle);
  return `${productTitle || ""}${v ? ` (${v})` : ""}`.slice(0, 180);
}

/**
 * Finds the main product line and the upsell line among an order's lines.
 *   lines: [{ variantId, productTitle, variantTitle, units, unitPrice, ... }]
 *          units: the units still in the order (0: removed by an edit)
 *   order: { productTitle, variantTitle, upsellTitle,
 *            mainVariantId?, upsellVariantId? (the ids the merchant saw),
 *            upsellPrice? (the upsell's unit price, recorded with the order) }
 * Line ids can't be used: an order edit gives the lines other ids. The upsell
 * may be the same product (and size) as the main one: it is the line named
 * like the order's upsell, with 1 unit, at the lower (offer) price.
 * Returns { main, upsell }: items of `lines`, or null.
 */
export function splitOrderLines(lines, order) {
  const active = (lines || []).filter((l) => l?.variantId && Number(l.units) > 0);
  const narrow = (list, keep) => {
    const kept = list.filter(keep);
    return kept.length ? kept : list;
  };

  let upsell = null;
  if (order.upsellTitle) {
    let named = active.filter((l) =>
      sameText(upsellLabel(l.productTitle, l.variantTitle), order.upsellTitle),
    );
    if (named.length) {
      if (order.upsellVariantId) {
        named = narrow(named, (l) => l.variantId === order.upsellVariantId);
      }
      named = narrow(named, (l) => Number(l.units) === 1);
      // the line at the upsell's recorded price; without one (older orders),
      // the cheaper line (the offer price)
      const recorded = Number(order.upsellPrice);
      const score = Number.isFinite(recorded) && order.upsellPrice !== null && order.upsellPrice !== undefined
        ? (l) => Math.abs(Number(l.unitPrice) - recorded)
        : (l) => Number(l.unitPrice);
      upsell = named.reduce((best, l) => (score(l) < score(best) ? l : best));
    }
  }

  let pool = active.filter((l) => l !== upsell);
  if (order.mainVariantId) {
    pool = narrow(pool, (l) => l.variantId === order.mainVariantId);
  }
  pool = narrow(pool, (l) => sameText(l.productTitle, order.productTitle));
  pool = narrow(pool, (l) =>
    sameText(variantName(l.variantTitle), variantName(order.variantTitle)),
  );
  const main = pool[0] || null;

  // an upsell the name no longer finds (product renamed): the one other line
  if (order.upsellTitle && !upsell) {
    const others = active.filter((l) => l !== main);
    if (others.length === 1) upsell = others[0];
  }
  return { main, upsell };
}

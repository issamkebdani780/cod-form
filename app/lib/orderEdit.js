// Prices when an order is edited from the Orders page: shared by the Edit
// window (live preview) and the tests. The server always re-checks them
// against Shopify before saving.

// the titles of the shipping line in Shopify (as set when the order is created)
export const SHIPPING_LINE_TITLES = {
  home: "Home delivery",
  desk: "Stop desk",
};

// A total raised by the merchant: the difference is a line of its own in the
// Shopify order (a custom item, no tax, nothing to ship).
export const PRICE_ADJUSTMENT_TITLE = "Price adjustment (COD Form)";
// a raised total above this many times the price is a typing mistake
export const MAX_RAISE_FACTOR = 5;

/**
 * The edited order's prices, before the merchant types a total.
 *   pricing: what Shopify has now (see getOrderVariantOptions):
 *     { mainUnitPrice, mainDiscount, offerUnitDiscount, otherLinesTotal,
 *       extraCharge, shipping, total }
 *     extraCharge: a price adjustment the merchant added earlier (kept
 *     unless a new total is typed)
 *   unitPrice / quantity: the main product as picked in the form
 *   shipping: the delivery price for the address in the form
 *   variantChanged: the main product line is replaced (a price cut the
 *     merchant gave goes with it; the customer's offer discount per unit stays)
 * Returns:
 *   products   main product amount (unit price x quantity)
 *   full       products + other items (upsell) + delivery, before any price cut
 *   keptCut    the discount that stays: the price cut the merchant gave
 *              earlier, or with a new variant the customer's offer discount
 *   extra      the price adjustment added earlier (stays if nothing is typed)
 *   suggested  the total to collect if the merchant types nothing
 *   min        the lowest total possible (only the main product can be cut)
 *   max        the highest total accepted (a raise is added to the order)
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
  const offerCut = Math.round(
    Math.max(0, Number(pricing?.offerUnitDiscount || 0)) * Number(quantity || 0),
  );
  const keptCut = variantChanged
    ? Math.min(offerCut, products)
    : Math.min(Math.round(Number(pricing?.mainDiscount || 0)), products);
  const extra = Math.max(0, Math.round(Number(pricing?.extraCharge || 0)));
  return {
    products,
    full,
    keptCut,
    extra,
    suggested: full - keptCut + extra,
    min: full - products,
    max: Math.max(full, 1) * MAX_RAISE_FACTOR,
  };
}

/** Why a typed total cannot be used, or "" when it can. */
export function totalProblem(total, { min, max }) {
  if (total === null) return "Enter the total to collect.";
  if (max && total > max) {
    return `It can't be more than ${max} (${MAX_RAISE_FACTOR} times the price): check the amount.`;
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

/**
 * The order's custom attributes in Shopify with the edited ones changed.
 * Shopify replaces the whole list on an update, so everything else the order
 * carries (promo code, offer, upsell, discount, the customer's custom fields)
 * is kept as it is, in the same order; a key the order did not have is added.
 *   existing: [{ key, value }] read from the order
 *   updates:  [{ key, value }] the attributes the edit changes
 */
export function mergeOrderAttributes(existing, updates) {
  const changed = new Map(updates.map((a) => [a.key, String(a.value ?? "")]));
  const out = [];
  const seen = new Set();
  for (const a of existing || []) {
    if (!a || typeof a.key !== "string") continue;
    if (changed.has(a.key)) {
      if (!seen.has(a.key)) out.push({ key: a.key, value: changed.get(a.key) });
    } else {
      out.push({ key: a.key, value: String(a.value ?? "") });
    }
    seen.add(a.key);
  }
  for (const [key, value] of changed) {
    if (!seen.has(key)) out.push({ key, value });
  }
  return out;
}

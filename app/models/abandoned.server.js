// Abandoned orders: the customer typed a complete phone number in the COD form
// but did not order. The form saves what was typed (and updates it as the
// customer goes on); the merchant sees it on the Orders page ("Abandoned"),
// can call the customer and create the order. Nothing is created in Shopify
// until then, and placing the order removes it (createCodOrder).
import prisma from "../db.server";
import { getOfferSettings } from "./offers.server";
import { queueSheetSync } from "./googleSheets.server";
import { loadShippingContext } from "./shipping.server";
import {
  DRAFT_ID_RE,
  DUPLICATE_WINDOW_MS,
  OrderError,
  createCodOrder,
  draftIdMatch,
  normalizePhone,
  orderInFlight,
} from "./order.server";
import {
  computeQuantityOffer,
  computeUpsellPrice,
  evaluatePromoCode,
} from "../lib/offers";
import { MAX_CUSTOM_FIELDS } from "../lib/defaultConfig";
import { ABANDONED_STATUS } from "../lib/orders";
import { upsellLabel } from "../lib/orderEdit";
import { compileShipping } from "../lib/shippingRules";

// abandoned orders older than this are deleted (only kept to call back)
export const ABANDONED_KEEP_MS = 30 * 24 * 60 * 60 * 1000;

const clean = (value, max) => String(value ?? "").trim().slice(0, max);
const digits = (v) => String(v || "").replace(/\D/g, "");

/** What the form sent, kept to create the order later (no photos). */
function draftOf(input, phone) {
  const customFields = Array.isArray(input.customFields)
    ? input.customFields
        .slice(0, MAX_CUSTOM_FIELDS)
        .filter((f) => f && typeof f === "object" && !f.image)
        .map((f) => ({
          id: clean(f.id, 60) || "custom",
          label: clean(f.label, 60) || "Custom field",
          value: clean(f.value, 600),
        }))
        .filter((f) => f.value)
    : [];
  return {
    productId: digits(input.productId).slice(0, 30),
    variantId: digits(input.variantId).slice(0, 30),
    quantity: Math.min(99, Math.max(1, parseInt(input.quantity, 10) || 1)),
    upsellAccepted: input.upsellAccepted === true,
    upsellVariantId: digits(input.upsellVariantId).slice(0, 30),
    promoCode: clean(input.promoCode, 40),
    name: clean(input.name, 100),
    phone,
    wilayaCode: Math.max(0, Number(input.wilayaCode) || 0),
    wilayaName: clean(input.wilayaName, 80),
    commune: clean(input.commune, 80),
    deliveryType: input.deliveryType === "desk" ? "desk" : "home",
    customFields,
  };
}

/**
 * The price the customer was shown, worked out like createCodOrder does
 * (product from Shopify, delivery and offers from the app). Never throws for
 * an area or an offer: an abandoned order is only a reminder to call.
 */
async function priceDraft(admin, shop, draft) {
  const res = await admin.graphql(
    `#graphql
    query CodDraftVariant($id: ID!) {
      productVariant(id: $id) {
        title
        price
        product {
          id
          title
        }
      }
      shop {
        currencyCode
      }
    }`,
    { variables: { id: `gid://shopify/ProductVariant/${draft.variantId}` } },
  );
  const json = await res.json();
  const variant = json.data?.productVariant;
  if (!variant || digits(variant.product?.id) !== draft.productId) {
    throw new OrderError("product");
  }
  const unitPrice = Math.max(0, Number(variant.price) || 0);
  const variantTitle =
    variant.title === "Default Title" ? "" : clean(variant.title, 120);

  let shipping = 0;
  const context = await loadShippingContext(shop);
  if (context.configured && draft.wilayaCode > 0) {
    const compiled = compileShipping(context);
    if (!compiled.open) {
      const entry = compiled.rates[draft.wilayaCode];
      const price = entry
        ? draft.deliveryType === "desk"
          ? entry.desk
          : entry.home
        : null;
      shipping = price ?? 0;
    }
  }

  const offers = await getOfferSettings(shop);
  const qtyCalc = computeQuantityOffer({
    unitPrice,
    quantity: draft.quantity,
    quantityOffers: offers.quantityOffers,
  });

  let upsellNet = 0;
  let upsellDiscount = 0;
  let upsellTitle = "";
  if (draft.upsellAccepted && offers.upsell.enabled) {
    const wanted = draft.upsellVariantId || digits(offers.upsell.variantId);
    const offered = offers.upsell.variants.find((v) => digits(v.id) === wanted);
    if (offered) {
      const pricing = computeUpsellPrice({
        originalPrice: Number(offered.price) || 0,
        discountType: offers.upsell.discountType,
        discountValue: offers.upsell.discountValue,
      });
      upsellNet = pricing.finalPrice;
      upsellDiscount = pricing.discount;
      upsellTitle = upsellLabel(offers.upsell.productTitle, offered.title);
    }
  }

  const promo = evaluatePromoCode({
    rawCode: draft.promoCode,
    subtotal: qtyCalc.net + upsellNet,
    promos: offers.promos,
  });
  const promoDiscount = promo.valid ? promo.discount : 0;
  const wanted = qtyCalc.discount + promoDiscount;
  const mainDiscount = Math.min(qtyCalc.gross, wanted);
  const upsellExtra = Math.min(upsellNet, Math.max(0, wanted - qtyCalc.gross));
  if (qtyCalc.freeShipping || (promo.valid && promo.freeShipping)) shipping = 0;

  return {
    productTitle: clean(variant.product.title, 200),
    variantTitle,
    currency: json.data?.shop?.currencyCode || "DZD",
    shipping,
    upsellTitle,
    discount: Math.round(mainDiscount + upsellDiscount + upsellExtra),
    total: Math.round(qtyCalc.gross - mainDiscount + upsellNet - upsellExtra + shipping),
    offers: {
      tierTitle: qtyCalc.tier ? clean(qtyCalc.tier.title, 80) : "",
      tierQuantity: qtyCalc.tier ? Number(qtyCalc.tier.quantity) || 0 : 0,
      tierDiscount: Math.round(qtyCalc.discount || 0),
      tierFreeShipping: Boolean(qtyCalc.freeShipping),
      promoCode: promo.valid ? promo.promo.code : "",
      promoType: promo.valid ? promo.promo.type : "",
      promoValue: promo.valid ? Number(promo.promo.value) || 0 : 0,
      promoDiscount: Math.round(promoDiscount),
      promoFreeShipping: Boolean(promo.valid && promo.freeShipping),
      upsellDiscount: Math.round(upsellDiscount + upsellExtra),
    },
  };
}

/**
 * Saves (or updates) the abandoned order of a customer who typed a complete
 * phone number. Returns { saved }: false when there is nothing to keep (the
 * customer ordered, or is blocked).
 */
export async function saveAbandonedOrder({ admin, shop, input, ip, userAgent = "" }) {
  if (!input || typeof input !== "object") throw new OrderError("invalid");
  const phone = normalizePhone(clean(input.phone, 40));
  if (!phone) throw new OrderError("phone");
  const draftId = DRAFT_ID_RE.test(String(input.draftId || ""))
    ? String(input.draftId)
    : "";

  // blocked customers are never kept
  const blocked = await prisma.blocked.findFirst({
    where: {
      shop,
      OR: [{ type: "phone", value: phone }, ...(ip ? [{ type: "ip", value: ip }] : [])],
    },
  });
  if (blocked) return { saved: false };

  // the customer is ordering, or just ordered: nothing was abandoned
  if (orderInFlight(shop, phone)) return { saved: false };
  const placed = await prisma.codOrder.findFirst({
    where: {
      shop,
      phone,
      status: { not: ABANDONED_STATUS },
      createdAt: { gte: new Date(Date.now() - DUPLICATE_WINDOW_MS) },
    },
    select: { id: true },
  });
  if (placed) return { saved: false };

  const draft = draftOf(input, phone);
  if (!draft.productId || !draft.variantId) throw new OrderError("product");
  const priced = await priceDraft(admin, shop, draft);

  const rawAttr =
    input.attribution && typeof input.attribution === "object"
      ? input.attribution
      : {};
  const attribution = {
    draftId,
    productId: draft.productId,
    variantId: draft.variantId,
    currency: priced.currency,
    fbp: clean(rawAttr.fbp, 120),
    fbc: clean(rawAttr.fbc, 160),
    ttp: clean(rawAttr.ttp, 120),
    scid: clean(rawAttr.scid, 120),
    sourceUrl: clean(rawAttr.sourceUrl, 500),
    ip: clean(ip, 80),
    userAgent: clean(userAgent, 300),
    offers: priced.offers,
    draft,
  };
  const data = {
    customerName: draft.name,
    phone,
    wilayaCode: draft.wilayaCode,
    wilayaName: draft.wilayaName,
    commune: draft.commune,
    productTitle: priced.productTitle,
    variantTitle: priced.variantTitle,
    quantity: draft.quantity,
    deliveryType: draft.deliveryType,
    shipping: priced.shipping,
    discount: priced.discount,
    upsellTitle: priced.upsellTitle,
    total: priced.total,
    note: draft.customFields
      .map((f) => `${f.label}: ${f.value}`)
      .join("\n")
      .slice(0, 500),
    attribution: JSON.stringify(attribution),
  };

  // one abandoned order per customer: the same form (its draft id) or the
  // same phone number updates it, and it moves to the top of the list
  const existing = await prisma.codOrder.findFirst({
    where: {
      shop,
      status: ABANDONED_STATUS,
      OR: [{ phone }, ...(draftId ? [draftIdMatch(draftId)] : [])],
    },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (existing) {
    await prisma.codOrder.update({
      where: { id: existing.id },
      data: { ...data, createdAt: new Date() },
    });
    queueSheetSync(shop, existing.id, "abandoned");
    return { saved: true, id: existing.id };
  }
  // the old ones are not kept: they were only a reminder to call
  await prisma.codOrder.deleteMany({
    where: {
      shop,
      status: ABANDONED_STATUS,
      createdAt: { lt: new Date(Date.now() - ABANDONED_KEEP_MS) },
    },
  });
  const row = await prisma.codOrder.create({
    data: {
      ...data,
      shop,
      shopifyOrderId: "",
      orderName: "",
      status: ABANDONED_STATUS,
      address: "",
    },
  });
  queueSheetSync(shop, row.id, "abandoned");
  return { saved: true, id: row.id };
}

// what the merchant is told when the order can't be created
const RECOVER_ERRORS = {
  phone: "The phone number is not valid.",
  blocked: "This phone number (or the customer's IP) is blocked.",
  duplicate: "This customer already placed an order in the last 10 minutes.",
  product: "The product or its variant no longer exists.",
  unavailable: "The product is sold out.",
  area: "Delivery to this wilaya or commune is no longer offered: edit your delivery settings, or create the order in Shopify.",
  desk: "Stop desk delivery is no longer offered there.",
};

/**
 * Creates the Shopify order of an abandoned order (the merchant called the
 * customer, who confirmed). A field the customer had not filled in is left
 * empty: the merchant can edit the order afterwards. An upsell that is no
 * longer offered is left out.
 */
export async function recoverAbandonedOrder({ admin, shop, id }) {
  const row = await prisma.codOrder.findFirst({
    where: { id: String(id || ""), shop, status: ABANDONED_STATUS },
  });
  if (!row) return { ok: false, error: "This abandoned order no longer exists." };

  let attr = {};
  try {
    attr = JSON.parse(row.attribution || "{}");
  } catch {
    attr = {};
  }
  const draft = attr.draft;
  if (!draft || typeof draft !== "object") {
    return { ok: false, error: "The details of this abandoned order are missing." };
  }

  const create = (input) =>
    createCodOrder({
      admin,
      shop,
      input: {
        ...input,
        phone: row.phone,
        draftId: attr.draftId || "",
        attribution: {
          fbp: attr.fbp,
          fbc: attr.fbc,
          ttp: attr.ttp,
          scid: attr.scid,
          sourceUrl: attr.sourceUrl,
        },
      },
      ip: attr.ip || null,
      userAgent: attr.userAgent || "",
      byMerchant: true,
    });

  let upsellDropped = false;
  try {
    let result;
    try {
      result = await create(draft);
    } catch (error) {
      if (!(error instanceof OrderError) || error.code !== "upsell") throw error;
      upsellDropped = true;
      result = await create({ ...draft, upsellAccepted: false, upsellVariantId: "" });
    }
    // createCodOrder removed the abandoned order (same phone); an older form
    // may have changed the number: make sure it is gone
    await prisma.codOrder.deleteMany({ where: { id: row.id, status: ABANDONED_STATUS } });
    return {
      ok: true,
      orderName: result.orderName,
      message: upsellDropped
        ? `Order ${result.orderName} created in Shopify, without the upsell (no longer offered).`
        : `Order ${result.orderName} created in Shopify.`,
    };
  } catch (error) {
    if (error instanceof OrderError) {
      return {
        ok: false,
        error:
          error.code === "shopify"
            ? `Shopify could not create the order: ${error.message}`
            : RECOVER_ERRORS[error.code] || "The order could not be created.",
      };
    }
    throw error;
  }
}

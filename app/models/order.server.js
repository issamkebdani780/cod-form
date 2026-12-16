import { randomBytes } from "node:crypto";
import prisma from "../db.server";
import { dispatchPurchaseCapi } from "./capi.server";
import {
  queueSheetRefresh,
  queueSheetRemove,
  queueSheetSync,
} from "./googleSheets.server";
import { getOfferSettings } from "./offers.server";
import {
  computeQuantityOffer,
  computeUpsellPrice,
  evaluatePromoCode,
} from "../lib/offers";
import {
  MAX_CUSTOM_FIELDS,
  isCustomElement,
} from "../lib/defaultConfig";
import {
  ABANDONED_STATUS,
  MANUAL_ORDER_STATUSES,
  VALID_ORDER_STATUSES,
  carrierStatusesOfGroup,
  extractOrderOffers,
} from "../lib/orders";
import {
  SHIPPING_ERROR_MESSAGES,
  communeAllowed,
  communeHasDesk,
  compileShipping,
  parsePrice,
  shippingPriceFor,
} from "../lib/shippingRules";
import {
  MAX_RAISE_FACTOR,
  PRICE_ADJUSTMENT_TITLE,
  SHIPPING_LINE_TITLES,
  mergeOrderAttributes,
  splitOrderLines,
  upsellLabel,
} from "../lib/orderEdit";
import { loadShippingContext } from "./shipping.server";

// Algerian mobile numbers: 05 / 06 / 07 + 8 digits (also +213 / 213)
const PHONE_RE = /^(?:0|\+?213)?([567]\d{8})$/;

// The same phone number cannot place a second order within this window
export const DUPLICATE_WINDOW_MS = 10 * 60 * 1000;

export class OrderError extends Error {
  constructor(code, detail) {
    super(detail || code);
    this.code = code;
  }
}

// Converts Arabic-Indic (٠-٩) and Eastern Arabic/Persian (۰-۹) digits to ASCII 0-9
function toAsciiDigits(raw) {
  return String(raw || "")
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
}

export function normalizePhone(raw) {
  const cleaned = toAsciiDigits(raw).replace(/[\s.()-]/g, "");
  const match = PHONE_RE.exec(cleaned);
  return match ? `0${match[1]}` : null;
}

// Shopify only accepts international (E.164) phone numbers: 0781243966 -> +213781243966
export function toE164(localPhone) {
  return `+213${localPhone.slice(1)}`;
}

function clean(value, max) {
  return String(value ?? "")
    .trim()
    .slice(0, max);
}

function toGid(type, value) {
  const id = String(value || "").replace(/\D/g, "");
  if (!id) throw new OrderError("product");
  return `gid://shopify/${type}/${id}`;
}

const MAX_IMAGE_BYTES = 1_000_000; // the browser shrinks photos far below this

// Accepts only a real JPEG, PNG or WEBP (checked by its first bytes, not by what
// the browser claims). Returns { mime, bytes } or null.
function decodeImage(dataUrl) {
  const text = String(dataUrl || "");
  const marker = ";base64,";
  const cut = text.indexOf(marker);
  if (!text.startsWith("data:image/") || cut === -1) return null;

  const mime = text.slice(5, cut);
  if (!["image/jpeg", "image/png", "image/webp"].includes(mime)) return null;

  const bytes = Buffer.from(text.slice(cut + marker.length), "base64");
  if (bytes.length < 12 || bytes.length > MAX_IMAGE_BYTES) return null;

  const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng =
    bytes.subarray(0, 8).toString("hex") === "89504e470d0a1a0a";
  const isWebp =
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP";
  const matches =
    (mime === "image/jpeg" && isJpeg) ||
    (mime === "image/png" && isPng) ||
    (mime === "image/webp" && isWebp);
  return matches ? { mime, bytes } : null;
}

// Loads the merchant's default form elements so backend validation matches
// which fields the merchant chose to show/require (including custom images).
async function templateFieldsOf(shop) {
  const template = await prisma.formTemplate.findFirst({
    where: { shop, isDefault: true },
  });
  const map = new Map();
  if (!template) return map;
  try {
    const config = JSON.parse(template.config);
    for (const el of config.elements || []) {
      if (el?.id) map.set(el.id, el);
    }
  } catch {
    return map;
  }
  return map;
}

// Phone numbers with an order being created right now. The duplicate check
// reads the database before the order is saved, so without this two quick
// submits could both pass it. (Per process: enough for one server instance.)
const ordersInFlight = new Set();

export const orderInFlight = (shop, phone) => ordersInFlight.has(`${shop}:${phone}`);

// the id the form gives an abandoned order ("draft"), kept in its attribution
export const DRAFT_ID_RE = /^[A-Za-z0-9_-]{10,64}$/;
export const draftIdMatch = (draftId) => ({
  attribution: { contains: `"draftId":${JSON.stringify(draftId)}` },
});

/** Removes the abandoned order(s) of this customer: they ordered after all. */
export async function clearAbandonedDrafts(shop, phone, draftId) {
  const or = [];
  if (phone) or.push({ phone });
  if (DRAFT_ID_RE.test(String(draftId || ""))) or.push(draftIdMatch(draftId));
  if (or.length === 0) return 0;
  const where = { shop, status: ABANDONED_STATUS, OR: or };
  // their rows in the abandoned orders sheet go too
  const inSheet = await prisma.codOrder.findMany({
    where: { ...where, sheetRange: { not: "" } },
    select: { id: true },
  });
  const res = await prisma.codOrder.deleteMany({ where });
  queueSheetRemove(shop, inSheet.map((o) => o.id), "abandoned");
  return res.count;
}

/**
 * Validates the form data and creates a pending-payment (COD) order in Shopify.
 * Prices are never taken from the browser: shipping comes from our database
 * and the product price comes from Shopify.
 */
export async function createCodOrder(args) {
  const phone = normalizePhone(clean(args.input?.phone, 40));
  if (!phone) return createCodOrderUnlocked(args);

  const key = `${args.shop}:${phone}`;
  if (ordersInFlight.has(key)) throw new OrderError("duplicate");
  ordersInFlight.add(key);
  try {
    return await createCodOrderUnlocked(args);
  } finally {
    ordersInFlight.delete(key);
  }
}

async function createCodOrderUnlocked({
  admin,
  shop,
  input,
  ip,
  userAgent = "",
  // the merchant creates an abandoned order after calling the customer: a
  // field the customer had not filled in yet is not required (they can edit
  // the order afterwards)
  byMerchant = false,
}) {
  const templateFields = await templateFieldsOf(shop);
  const fieldActive = (id) => {
    const def = templateFields.get(id);
    return def ? Boolean(def.visible) : true;
  };
  const fieldRequired = (id) => {
    if (byMerchant && id !== "phone") return false;
    const def = templateFields.get(id);
    return def ? Boolean(def.visible && def.required) : true;
  };

  // 1. validate and clean the input according to the merchant's active form fields
  const rawName = clean(input.name, 100);
  if (fieldRequired("name") && !rawName) throw new OrderError("name");
  const name = rawName || "COD Customer";

  const rawPhone = clean(input.phone, 40);
  let phone = "";
  if (rawPhone) {
    const normalized = normalizePhone(rawPhone);
    if (!normalized) throw new OrderError("phone");
    phone = normalized;
  } else if (fieldRequired("phone")) {
    throw new OrderError("phone");
  }

  const wilayaVisible = fieldActive("wilaya");
  const communeVisible = fieldActive("commune");
  const wilayaCode = Number(input.wilayaCode) || 0;
  if (fieldRequired("wilaya") && !wilayaCode) throw new OrderError("wilaya");
  const wilayaName = clean(input.wilayaName, 80);

  const commune = clean(input.commune, 80);
  if (wilayaVisible && fieldRequired("commune") && !commune) {
    throw new OrderError("commune");
  }

  // the form no longer asks for an address: the delivery address is the
  // wilaya + commune (an older page may still send "address" or "note")
  const address = clean(input.address, 300);
  const custom = clean(input.custom, 600);
  const customLabel = clean(input.customLabel, 60) || "Custom field";
  const note = custom ? `${customLabel}: ${custom}` : clean(input.note, 500);
  const quantity = Math.min(99, Math.max(1, parseInt(input.quantity, 10) || 1));
  const deliveryType = input.deliveryType === "desk" ? "desk" : "home";

  const productGid = toGid("Product", input.productId);
  const variantGid = toGid("ProductVariant", input.variantId);

  // 2. blocked phone numbers and IP addresses
  const blockedChecks = [];
  if (phone) blockedChecks.push({ type: "phone", value: phone });
  if (ip) blockedChecks.push({ type: "ip", value: ip });
  if (blockedChecks.length > 0) {
    const blocked = await prisma.blocked.findFirst({
      where: { shop, OR: blockedChecks },
    });
    if (blocked) throw new OrderError("blocked");
  }

  // 3. duplicate orders from the same phone number (cancelled and abandoned
  //    orders do not block ordering)
  if (phone) {
    const duplicate = await prisma.codOrder.findFirst({
      where: {
        shop,
        phone,
        status: { notIn: ["cancelled", ABANDONED_STATUS] },
        createdAt: { gte: new Date(Date.now() - DUPLICATE_WINDOW_MS) },
      },
    });
    if (duplicate) throw new OrderError("duplicate");
  }

  // 4. check the variant belongs to the product and is in stock
  const variantResponse = await admin.graphql(
    `#graphql
    query CodVariant($id: ID!) {
      productVariant(id: $id) {
        id
        title
        price
        availableForSale
        product {
          id
          title
        }
      }
      shop {
        currencyCode
      }
    }`,
    { variables: { id: variantGid } },
  );
  const variantJson = await variantResponse.json();
  const variant = variantJson.data?.productVariant;
  if (!variant || variant.product.id !== productGid) {
    throw new OrderError("product");
  }
  if (!variant.availableForSale) throw new OrderError("unavailable");
  const currencyCode = variantJson.data.shop.currencyCode;
  const unitPrice = Math.max(0, Number(variant.price) || 0);
  const productTitle = clean(variant.product.title, 200);
  const rawVariantTitle = clean(variant.title, 120);
  const variantTitle = rawVariantTitle === "Default Title" ? "" : rawVariantTitle;

  // 5. shipping price, from the merchant's delivery settings (never from the browser)
  //    - nothing set up yet          -> free shipping (the app is not configured)
  //    - free delivery, no company   -> free shipping to any wilaya
  //    - otherwise the wilaya, the commune and the delivery method must be offered
  const context = await loadShippingContext(shop);
  let shipping = 0;
  if (context.configured && wilayaCode > 0) {
    const compiled = compileShipping(context);
    if (!compiled.open) {
      const entry = compiled.rates[wilayaCode];
      if (!entry) throw new OrderError("area");
      if (
        communeVisible &&
        commune &&
        context.locations.length > 0 &&
        !communeAllowed(context.locations, wilayaCode, commune)
      ) {
        throw new OrderError("area");
      }
      if (deliveryType === "desk") {
        if (
          entry.desk === null ||
          (communeVisible &&
            commune &&
            compiled.knownDesks &&
            !communeHasDesk(context.locations, wilayaCode, commune))
        ) {
          throw new OrderError("desk");
        }
        shipping = entry.desk;
      } else {
        if (entry.home === null) throw new OrderError("area");
        shipping = entry.home;
      }
    }
  }

  // 5b. custom fields (multiple supported, including photo uploads)
  const uploadTokens = [];
  const customEntries = [];
  const rawCustomList =
    Array.isArray(input.customFields) && input.customFields.length > 0
      ? input.customFields.slice(0, MAX_CUSTOM_FIELDS)
      : input.custom || input.customImage
        ? [
            {
              id: "custom",
              label: customLabel,
              value: custom,
              image: input.customImage,
            },
          ]
        : [];

  for (const entry of rawCustomList) {
    if (!entry || typeof entry !== "object") continue;
    const entryId = clean(entry.id, 60) || "custom";
    const entryLabel = clean(entry.label, 60) || "Custom field";
    if (entry.image) {
      const def = templateFields.get(entryId);
      if (def && isCustomElement(def) && def.visible && def.type === "image") {
        const image = decodeImage(entry.image);
        if (!image) throw new OrderError("image");
        const token = randomBytes(24).toString("base64url");
        await prisma.upload.create({
          data: { shop, token, mime: image.mime, data: image.bytes },
        });
        uploadTokens.push(token);
        const url = `${process.env.SHOPIFY_APP_URL || ""}/files/${token}`;
        customEntries.push({ label: entryLabel, value: url });
      }
      continue;
    }
    const textVal = clean(entry.value, 600);
    if (textVal) {
      customEntries.push({ label: entryLabel, value: textVal });
    }
  }

  const orderNote =
    customEntries.length > 0
      ? customEntries.map((e) => `${e.label}: ${e.value}`).join("\n")
      : note;

  // 5c. Smart Offers: Quantity breaks, 1-click Order Bump upsell, and Promo codes
  //     Every discount & upsell price is computed authoritatively on the server.
  const offers = await getOfferSettings(shop);
  const qtyCalc = computeQuantityOffer({
    unitPrice,
    quantity,
    quantityOffers: offers.quantityOffers,
  });

  let upsellLineItem = null;
  let upsellTitle = "";
  let upsellDiscount = 0;
  let upsellNet = 0;

  // The customer ticked the upsell and saw it in the total: if it can't be
  // added (sold out, removed, offer turned off) the order is refused so the form
  // can drop the upsell and show the real total, never shipped without it.
  if (input.upsellAccepted === true) {
    if (!offers.upsell.enabled || offers.upsell.variants.length === 0) {
      throw new OrderError("upsell");
    }
    // the variant (size, color…) the customer chose; older forms send none:
    // the default one. Only a variant of the offer can be ordered at this price.
    const digits = (v) => String(v || "").replace(/\D/g, "");
    const wanted = digits(input.upsellVariantId) || digits(offers.upsell.variantId);
    const offered = offers.upsell.variants.find((v) => digits(v.id) === wanted);
    if (!offered) throw new OrderError("upsell");
    const upsellGid = offered.id.startsWith("gid://")
      ? offered.id
      : toGid("ProductVariant", offered.id);
    const upResp = await admin.graphql(
      `#graphql
      query CodUpsellVariant($id: ID!) {
        productVariant(id: $id) {
          id
          title
          price
          availableForSale
          product {
            title
          }
        }
      }`,
      { variables: { id: upsellGid } },
    );
    const upJson = await upResp.json();
    const upVar = upJson.data?.productVariant;
    if (!upVar || !upVar.availableForSale) throw new OrderError("upsell");

    const upPricing = computeUpsellPrice({
      // the price the form showed (saved with the offers) unless Shopify's
      // is lower: a price raised in Shopify reaches the offers a moment later
      // (products/update), and the customer never pays more than shown
      originalPrice:
        offered.price > 0
          ? Math.min(Number(upVar.price) || offered.price, offered.price)
          : Number(upVar.price) || 0,
      discountType: offers.upsell.discountType,
      discountValue: offers.upsell.discountValue,
    });
    upsellDiscount = upPricing.discount;
    upsellNet = upPricing.finalPrice;
    const upVarLabel =
      upVar.title && upVar.title !== "Default Title" ? ` (${upVar.title})` : "";
    upsellTitle = clean(`${upVar.product?.title || offers.upsell.productTitle}${upVarLabel}`, 180);
    upsellLineItem = {
      variantId: upVar.id,
      quantity: 1,
      priceSet: {
        shopMoney: {
          amount: upPricing.finalPrice.toFixed(2),
          currencyCode,
        },
      },
    };
  }

  const promoResult = evaluatePromoCode({
    rawCode: input.promoCode,
    subtotal: qtyCalc.net + upsellNet,
    promos: offers.promos,
  });

  const promoDiscount = promoResult.valid ? promoResult.discount : 0;
  const desiredMainDiscount = qtyCalc.discount + promoDiscount;
  const mainDiscount = Math.min(qtyCalc.gross, desiredMainDiscount);
  const promoSpillover = Math.max(0, desiredMainDiscount - qtyCalc.gross);
  if (upsellLineItem && promoSpillover > 0) {
    const extraOff = Math.min(upsellNet, promoSpillover);
    upsellNet = Math.max(0, upsellNet - extraOff);
    upsellDiscount += extraOff;
    upsellLineItem.priceSet.shopMoney.amount = upsellNet.toFixed(2);
  }
  const totalDiscount = Math.round(mainDiscount + upsellDiscount);
  if (qtyCalc.freeShipping || (promoResult.valid && promoResult.freeShipping)) {
    shipping = 0;
  }

  const mainLineItem = {
    variantId: variantGid,
    quantity,
    ...(mainDiscount > 0
      ? {
          priceSet: {
            shopMoney: {
              amount: Math.max(0, (qtyCalc.gross - mainDiscount) / quantity).toFixed(2),
              currencyCode,
            },
          },
        }
      : {}),
  };
  const lineItems = upsellLineItem ? [mainLineItem, upsellLineItem] : [mainLineItem];

  // 6. create the order in Shopify, payment pending (cash on delivery)
  const [firstName, ...lastNames] = name.split(/\s+/);
  const shopifyPhone = phone ? toE164(phone) : "";
  const orderTags = ["COD", "cod-form"];
  if (upsellLineItem) orderTags.push("cod-upsell");
  if (qtyCalc.tier && qtyCalc.discount > 0) orderTags.push("cod-bundle");
  if (promoResult.valid) orderTags.push(`promo:${promoResult.promo.code}`);

  const orderInput = {
    ...(shopifyPhone ? { phone: shopifyPhone } : {}),
    tags: orderTags,
    financialStatus: "PENDING",
    note: orderNote,
    lineItems,
    shippingAddress: {
      firstName,
      lastName: lastNames.join(" ") || "-",
      address1: address || commune || wilayaName || "Algeria",
      address2: wilayaName,
      city: commune || wilayaName || "Alger",
      countryCode: "DZ",
      ...(shopifyPhone ? { phone: shopifyPhone } : {}),
    },
    shippingLines: [
      {
        title: SHIPPING_LINE_TITLES[deliveryType] || SHIPPING_LINE_TITLES.home,
        priceSet: {
          shopMoney: { amount: String(shipping), currencyCode },
        },
      },
    ],
    customAttributes: [
      ...(phone ? [{ key: "phone", value: phone }] : []),
      ...(wilayaCode ? [{ key: "wilaya_code", value: String(wilayaCode) }] : []),
      ...(wilayaName ? [{ key: "wilaya", value: wilayaName }] : []),
      ...(commune ? [{ key: "commune", value: commune }] : []),
      { key: "delivery_type", value: deliveryType },
      ...(qtyCalc.tier ? [{ key: "offer_tier", value: qtyCalc.tier.title }] : []),
      ...(promoResult.valid ? [{ key: "promo_code", value: promoResult.promo.code }] : []),
      ...(upsellTitle ? [{ key: "upsell_item", value: upsellTitle }] : []),
      ...(totalDiscount > 0 ? [{ key: "cod_discount", value: String(totalDiscount) }] : []),
      ...customEntries.map((e, idx) => ({
        key:
          customEntries.findIndex((other) => other.label === e.label) === idx
            ? e.label
            : `${e.label} (${idx + 1})`,
        value: e.value,
      })),
    ],
  };

  const runOrderCreate = async (payload) => {
    const res = await admin.graphql(
      `#graphql
      mutation CodCreateOrder($order: OrderCreateOrderInput!) {
        orderCreate(order: $order) {
          order {
            id
            name
            totalPriceSet {
              shopMoney {
                amount
              }
            }
          }
          userErrors {
            field
            message
          }
        }
      }`,
      { variables: { order: payload } },
    );
    return res.json();
  };

  let json = await runOrderCreate(orderInput);
  let created = json.data?.orderCreate?.order;
  let userErrors = json.data?.orderCreate?.userErrors ?? [];

  // Shopify's top-level `order.phone` uses strict libphonenumber carrier prefix tables
  // and rejects valid Algerian test or newly allocated 05/07 prefixes. When that happens,
  // retry without top-level `order.phone` while keeping `shippingAddress.phone` & customAttributes.
  // If the address phone is rejected too, retry once more without it: the
  // phone stays in the order's custom attributes and in our own record.
  const isPhoneRejection = () =>
    !created &&
    userErrors.length > 0 &&
    userErrors.some(
      (e) =>
        (Array.isArray(e.field) && e.field.includes("phone")) ||
        /phone/i.test(e.message || ""),
    );

  if (isPhoneRejection()) {
    const withoutOrderPhone = { ...orderInput };
    delete withoutOrderPhone.phone;
    json = await runOrderCreate(withoutOrderPhone);
    created = json.data?.orderCreate?.order;
    userErrors = json.data?.orderCreate?.userErrors ?? [];

    if (isPhoneRejection()) {
      const withoutAnyPhone = {
        ...withoutOrderPhone,
        shippingAddress: { ...withoutOrderPhone.shippingAddress },
      };
      delete withoutAnyPhone.shippingAddress.phone;
      json = await runOrderCreate(withoutAnyPhone);
      created = json.data?.orderCreate?.order;
      userErrors = json.data?.orderCreate?.userErrors ?? [];
    }
  }

  if (!created || userErrors.length > 0) {
    console.error("orderCreate failed:", JSON.stringify(json.errors ?? userErrors));
    if (uploadTokens.length > 0) {
      // no order was created, so uploaded photos are not kept
      await prisma.upload.deleteMany({ where: { token: { in: uploadTokens } } });
    }
    throw new OrderError(
      "shopify",
      userErrors[0]?.message || "Shopify could not create the order",
    );
  }

  const totalAmount = Math.round(Number(created.totalPriceSet.shopMoney.amount));
  const rawAttr =
    input.attribution && typeof input.attribution === "object"
      ? input.attribution
      : {};
  const eventId =
    clean(input.eventId || rawAttr.eventId, 80) ||
    `cod_${randomBytes(10).toString("hex")}`;
  const attribution = {
    eventId,
    productId: clean(input.productId, 40),
    variantId: clean(input.variantId, 60),
    currency: currencyCode,
    fbp: clean(rawAttr.fbp, 120),
    fbc: clean(rawAttr.fbc, 160),
    ttp: clean(rawAttr.ttp, 120),
    scid: clean(rawAttr.scid, 120),
    sourceUrl: clean(rawAttr.sourceUrl, 500),
    ip: clean(ip, 80),
    userAgent: clean(userAgent, 300),
    offers: {
      tierTitle: qtyCalc.tier ? clean(qtyCalc.tier.title, 80) : "",
      tierQuantity: qtyCalc.tier ? Number(qtyCalc.tier.quantity) || 0 : 0,
      tierDiscount: Math.round(qtyCalc.discount || 0),
      tierFreeShipping: Boolean(qtyCalc.freeShipping),
      promoCode: promoResult.valid ? promoResult.promo.code : "",
      promoType: promoResult.valid ? promoResult.promo.type : "",
      promoValue: promoResult.valid ? Number(promoResult.promo.value) || 0 : 0,
      promoDiscount: Math.round(promoDiscount || 0),
      promoFreeShipping: Boolean(promoResult.valid && promoResult.freeShipping),
      upsellDiscount: Math.round(upsellDiscount || 0),
      // the offer discount on one unit of the main product: kept when the
      // merchant changes its size (Edit order window)
      ...(mainDiscount > 0
        ? { mainUnitDiscount: Number((mainDiscount / quantity).toFixed(2)) }
        : {}),
      // the upsell line's price: tells it apart from the main product when
      // both are the same product and size (Edit order window)
      ...(upsellLineItem ? { upsellPrice: Number(upsellNet.toFixed(2)) } : {}),
    },
  };

  // 7. save our own record (used by the Orders page, carriers and the team later)
  const codOrder = await prisma.codOrder.create({
    data: {
      shop,
      shopifyOrderId: created.id,
      orderName: created.name,
      customerName: name,
      phone,
      wilayaCode,
      wilayaName,
      commune,
      address,
      productTitle,
      variantTitle,
      quantity,
      deliveryType,
      shipping,
      discount: totalDiscount,
      upsellTitle,
      total: totalAmount,
      note: clean(orderNote, 500),
      attribution: JSON.stringify(attribution),
    },
  });

  // 7b. the customer ordered: their abandoned order is no longer one
  await clearAbandonedDrafts(shop, phone, input.draftId).catch((error) =>
    console.error("Removing the abandoned order failed:", error),
  );

  // 7c. the merchant's Google Sheet, in the background
  queueSheetSync(shop, codOrder.id, "placed");

  // 8. non-blocking Server-Side Conversions API (Meta / TikTok / Snapchat)
  dispatchPurchaseCapi({
    shop,
    trigger: "on_submit",
    payload: {
      ...attribution,
      orderId: codOrder.id,
      orderName: created.name,
      customerName: name,
      phone,
      wilayaName,
      commune,
      productTitle,
      quantity,
      total: totalAmount,
    },
  }).catch(() => {});

  return {
    orderId: created.id,
    orderName: created.name,
    eventId,
    total: totalAmount,
  };
}

/**
 * Lists COD orders for the admin Orders page with search, filters, pagination,
 * and per-status counts.
 */
export async function listOrders({
  shop,
  q = "",
  status = "",
  wilayaCode = 0,
  deliveryType = "",
  carrierGroup = "",
  page = 1,
  pageSize = 25,
}) {
  const safePageSize = Math.min(100, Math.max(1, Number(pageSize) || 25));
  const safePage = Math.max(1, Number(page) || 1);

  const where = { shop };

  if (VALID_ORDER_STATUSES.includes(status)) {
    where.status = status;
  } else {
    // "All": the orders placed (abandoned ones have their own tab)
    where.status = { not: ABANDONED_STATUS };
  }

  const wilayaNum = Number(wilayaCode);
  if (Number.isInteger(wilayaNum) && wilayaNum > 0) {
    where.wilayaCode = wilayaNum;
  }

  if (deliveryType === "home" || deliveryType === "desk") {
    where.deliveryType = deliveryType;
  }

  // delivery-company status group (parcels only)
  const carrierStatuses = carrierStatusesOfGroup(carrierGroup);
  if (carrierStatuses) {
    where.trackingNumber = { not: "" };
    where.carrierStatus = { in: carrierStatuses };
  }

  const query = String(q || "").trim().slice(0, 100);
  if (query) {
    const digits = query.replace(/\D/g, "");
    const or = [
      { orderName: { contains: query, mode: "insensitive" } },
      { customerName: { contains: query, mode: "insensitive" } },
      { phone: { contains: query, mode: "insensitive" } },
      { commune: { contains: query, mode: "insensitive" } },
      { wilayaName: { contains: query, mode: "insensitive" } },
      { productTitle: { contains: query, mode: "insensitive" } },
      { trackingNumber: { contains: query, mode: "insensitive" } },
      { upsellTitle: { contains: query, mode: "insensitive" } },
    ];
    if (digits && digits !== query) {
      or.push({ phone: { contains: digits, mode: "insensitive" } });
    }
    where.OR = or;
  }

  const [totalCount, orders, grouped] = await Promise.all([
    prisma.codOrder.count({ where }),
    prisma.codOrder.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (safePage - 1) * safePageSize,
      take: safePageSize,
    }),
    prisma.codOrder.groupBy({
      by: ["status"],
      where: { shop },
      _count: { _all: true },
    }),
  ]);

  const statusCounts = { all: 0 };
  for (const s of VALID_ORDER_STATUSES) statusCounts[s] = 0;
  for (const row of grouped) {
    if (row.status !== ABANDONED_STATUS) statusCounts.all += row._count._all;
    statusCounts[row.status] = row._count._all;
  }

  return {
    orders,
    totalCount,
    statusCounts,
    page: safePage,
    pageSize: safePageSize,
  };
}

/**
 * Updates the status of a COD order belonging to the given shop.
 */
export async function updateOrderStatus({ shop, id, status }) {
  if (!MANUAL_ORDER_STATUSES.includes(status)) {
    throw new OrderError("status", "Invalid order status");
  }
  const existing = await prisma.codOrder.findFirst({
    where: { id: String(id || ""), shop },
  });
  if (!existing) return false;
  if (existing.status === ABANDONED_STATUS) {
    throw new OrderError(
      "status",
      "This customer did not order: create the order first (Create order).",
    );
  }
  if (existing.trackingNumber) {
    throw new OrderError(
      "status",
      "Order is already with the delivery company. Open Parcel to follow or cancel it.",
    );
  }
  await prisma.codOrder.update({
    where: { id: existing.id },
    data: { status },
  });
  queueSheetRefresh(shop, existing.id);

  // Fire server-side CAPI "on_confirm" Purchase events when an order becomes confirmed
  if (status === "confirmed" && existing.status !== "confirmed") {
    let attr = {};
    try {
      attr = existing.attribution ? JSON.parse(existing.attribution) : {};
    } catch {
      attr = {};
    }
    dispatchPurchaseCapi({
      shop,
      trigger: "on_confirm",
      payload: {
        ...attr,
        eventId: attr.eventId ? `${attr.eventId}_confirmed` : `cod_cf_${existing.id}`,
        orderId: existing.id,
        orderName: existing.orderName,
        customerName: existing.customerName,
        phone: existing.phone,
        wilayaName: existing.wilayaName,
        commune: existing.commune,
        productTitle: existing.productTitle,
        quantity: existing.quantity,
        total: existing.total,
      },
    }).catch(() => {});
  }
  return true;
}

/**
 * Deletes an order from Shopify (via orderDelete) and removes its CodOrder row.
 */
export async function deleteCodOrder({ admin, shop, id }) {
  const order = await prisma.codOrder.findFirst({
    where: { id: String(id || ""), shop },
  });
  if (!order) return { ok: false, error: "Order not found." };
  if (order.trackingNumber) {
    return {
      ok: false,
      error: "Delete the parcel from the delivery company first.",
    };
  }

  if (order.shopifyOrderId) {
    const res = await admin.graphql(
      `#graphql
      mutation CodDeleteOrder($orderId: ID!) {
        orderDelete(orderId: $orderId) {
          deletedId
          userErrors {
            field
            message
          }
        }
      }`,
      { variables: { orderId: order.shopifyOrderId } },
    );
    const json = await res.json();
    const gqlErrors = json.errors ?? [];
    const userErrors = json.data?.orderDelete?.userErrors ?? [];
    if (gqlErrors.length > 0 || userErrors.length > 0) {
      return {
        ok: false,
        error:
          userErrors[0]?.message ||
          gqlErrors[0]?.message ||
          "Shopify could not delete this order.",
      };
    }
  }

  await prisma.codOrder.delete({ where: { id: order.id } });
  return {
    ok: true,
    message:
      order.status === ABANDONED_STATUS
        ? "Abandoned order deleted."
        : `Order ${order.orderName} deleted.`,
  };
}

// "Default" / "Default Title" is Shopify's name for a product without options
// The offer discount (bundle + promo code) on one unit of the main product:
// a new size keeps it. Orders from before it was recorded: their discount
// less the upsell's, spread over the units.
export function offerUnitDiscount(order) {
  const offers = extractOrderOffers(order?.attribution);
  if (!offers) return 0;
  if (offers.mainUnitDiscount !== null) return offers.mainUnitDiscount;
  const main = Math.max(0, (Number(order.discount) || 0) - offers.upsellDiscount);
  const units = Math.max(1, Number(order.quantity) || 1);
  return main > 0 ? Math.round((main / units) * 100) / 100 : 0;
}

function displayVariantTitle(title) {
  return title === "Default" || title === "Default Title" ? "" : title;
}

/**
 * The order's main product line among Shopify line items. Changing the variant
 * removes the old line (it stays in the order, with no units left) and adds
 * the new one at the end, after any upsell line: so "the first line" is not
 * always the main product. `units` reads a line's current unit count.
 */
export function pickMainLine(lines, productTitle, units = (li) => li.currentQuantity) {
  const active = (lines || []).filter(
    (li) => li?.variant?.id && Number(units(li)) > 0,
  );
  const title = String(productTitle || "").trim().toLowerCase();
  const sameProduct = (li) =>
    Boolean(title) &&
    String(li.variant.product?.title || "").trim().toLowerCase() === title;
  return active.find(sameProduct) || active[0] || null;
}

const amountOf = (set) => {
  const n = Number(set?.shopMoney?.amount);
  return Number.isFinite(n) ? n : null;
};

// price cuts given from the Edit window are manual discounts on the product
const isManualDiscount = (application) =>
  /ManualDiscountApplication$/.test(application?.__typename || "");

// a raise given from the Edit window: a custom line (no product)
const isPriceAdjustment = (li) => !li?.variant && li?.title === PRICE_ADJUSTMENT_TITLE;

/**
 * Loads the current variant, quantity, all available variants and the current
 * prices of an order's product from Shopify, for the Edit order window.
 */
export async function getOrderVariantOptions({ admin, shop, id }) {
  const order = await prisma.codOrder.findFirst({
    where: { id: String(id || ""), shop },
    select: {
      id: true,
      status: true,
      shopifyOrderId: true,
      quantity: true,
      productTitle: true,
      variantTitle: true,
      upsellTitle: true,
      attribution: true,
      discount: true,
    },
  });
  if (!order || !order.shopifyOrderId) {
    return { ok: false, error: "Order not found." };
  }

  const res = await admin.graphql(
    `#graphql
    query CodOrderLineVariants($id: ID!) {
      order(id: $id) {
        currentTotalPriceSet {
          shopMoney {
            amount
          }
        }
        currentShippingPriceSet {
          shopMoney {
            amount
          }
        }
        lineItems(first: 20) {
          nodes {
            id
            title
            variantTitle
            quantity
            currentQuantity
            originalUnitPriceSet {
              shopMoney {
                amount
              }
            }
            discountedUnitPriceAfterAllDiscountsSet {
              shopMoney {
                amount
              }
            }
            discountAllocations {
              allocatedAmountSet {
                shopMoney {
                  amount
                }
              }
              discountApplication {
                __typename
              }
            }
            variant {
              id
              title
              product {
                id
                title
                variants(first: 50) {
                  nodes {
                    id
                    title
                    availableForSale
                    price
                  }
                }
              }
            }
          }
        }
      }
    }`,
    { variables: { id: order.shopifyOrderId } },
  );
  const json = await res.json();
  const shopifyOrder = json.data?.order;
  const lines = shopifyOrder?.lineItems?.nodes || [];
  const { main, upsell } = splitOrderLines(
    lines.map((li) => ({
      li,
      variantId: li.variant?.id,
      // the names at order time, as the order's upsell was named
      productTitle: li.title || li.variant?.product?.title,
      variantTitle: li.variantTitle ?? li.variant?.title,
      units: li.currentQuantity,
      unitPrice: amountOf(li.discountedUnitPriceAfterAllDiscountsSet) ?? 0,
    })),
    {
      ...order,
      upsellPrice: extractOrderOffers(order.attribution)?.upsellPrice ?? null,
    },
  );
  const lineItem = main?.li;
  if (!lineItem?.variant?.product) {
    return { ok: false, error: "Could not load product variants from Shopify." };
  }

  // the other items still in the order (the upsell), at the price paid; a
  // price adjustment the merchant added is counted apart
  const paid = (li) =>
    (amountOf(li.discountedUnitPriceAfterAllDiscountsSet) ?? 0) * Number(li.currentQuantity);
  const others = lines.filter((li) => li !== lineItem && Number(li.currentQuantity) > 0);
  const otherLinesTotal = others
    .filter((li) => !isPriceAdjustment(li))
    .reduce((sum, li) => sum + paid(li), 0);
  const extraCharge = others
    .filter(isPriceAdjustment)
    .reduce((sum, li) => sum + paid(li), 0);
  const mainDiscount = (lineItem.discountAllocations || [])
    .filter((a) => isManualDiscount(a.discountApplication))
    .reduce((sum, a) => sum + (amountOf(a.allocatedAmountSet) ?? 0), 0);

  return {
    ok: true,
    currentVariantId: lineItem.variant.id,
    currentQuantity: lineItem.currentQuantity || order.quantity || 1,
    variants: lineItem.variant.product.variants.nodes.map((v) => ({
      id: v.id,
      title: v.title === "Default Title" ? "Default" : v.title,
      available: Boolean(v.availableForSale),
      price: v.price,
    })),
    // the upsell line: its size can be changed too, at the price it was sold
    upsell: upsell?.li?.variant?.product
      ? {
          currentVariantId: upsell.li.variant.id,
          productTitle: upsell.li.variant.product.title,
          quantity: Number(upsell.units) || 1,
          unitPrice: Math.round(upsell.unitPrice),
          variants: upsell.li.variant.product.variants.nodes.map((v) => ({
            id: v.id,
            title: v.title === "Default Title" ? "Default" : v.title,
            available: Boolean(v.availableForSale),
            price: v.price,
          })),
        }
      : null,
    // what the customer pays now, for the window's price preview
    pricing: {
      mainUnitPrice: amountOf(lineItem.originalUnitPriceSet) ?? 0,
      mainDiscount: Math.round(mainDiscount),
      // the customer's offer discount on one unit, kept on a new size
      offerUnitDiscount: offerUnitDiscount(order),
      otherLinesTotal: Math.round(otherLinesTotal),
      extraCharge: Math.round(extraCharge),
      shipping: Math.round(amountOf(shopifyOrder.currentShippingPriceSet) ?? 0),
      total: Math.round(amountOf(shopifyOrder.currentTotalPriceSet) ?? 0),
    },
  };
}

// a step of an order edit that Shopify refused
class OrderEditStepError extends Error {}

const CALCULATED_TOTAL = `calculatedOrder {
            totalPriceSet {
              shopMoney {
                amount
              }
            }
          }`;

/**
 * Changes a Shopify order in one order-edit session, then commits it:
 *   plan.line      { variantId, quantity }: the main product (variant / units)
 *   plan.offerUnitDiscount  the customer's offer discount on one unit of the
 *                  main product, kept when its variant is changed
 *   plan.upsell    { variantId }: the upsell's new variant, at the price the
 *                  customer pays for it now (never more)
 *   plan.shipping  { price, title }: the delivery line
 *   plan.targetTotal  the total to collect; lower than the full price: the
 *                     difference is taken off the main product; higher: it
 *                     is added as a "Price adjustment" line (replacing an
 *                     earlier one)
 *   plan.originalVariantId / originalUpsellVariantId / productTitle /
 *   variantTitle / upsellTitle: to find the main product and upsell lines
 * Nothing is committed unless Shopify's new total is the one asked for.
 * Returns { ok, changed, total, upsell } or { ok: false, error }; upsell:
 * { title, variantTitle } of the new upsell line when it was changed.
 */
async function editShopifyOrder(admin, orderId, plan) {
  try {
    // A fixed price cut may be counted once per line or once per unit: try
    // per line, and if Shopify's total is not the one asked for (and the
    // product has several units), start a new session per unit.
    let res = await runOrderEdit(admin, orderId, plan, { perUnit: false });
    if (res.retryPerUnit) {
      res = await runOrderEdit(admin, orderId, plan, { perUnit: true });
    }
    return res;
  } catch (error) {
    const msg = error?.message || "Could not edit the order in Shopify.";
    if (/write_order_edits/i.test(msg)) {
      return {
        ok: false,
        error:
          "Missing write_order_edits permission. Restart shopify app dev and accept the updated app permissions in Shopify Admin.",
      };
    }
    return { ok: false, error: msg };
  }
}

async function runOrderEdit(admin, orderId, plan, { perUnit }) {
  const call = async (query, variables) => {
    const res = await admin.graphql(query, { variables });
    return res.json();
  };

  const begin = await call(
    `#graphql
    mutation CodOrderEditBegin($id: ID!) {
      orderEditBegin(id: $id) {
        calculatedOrder {
          id
          totalPriceSet {
            shopMoney {
              amount
              currencyCode
            }
          }
          lineItems(first: 20) {
            nodes {
              id
              title
              variantTitle
              quantity
              discountedUnitPriceSet {
                shopMoney {
                  amount
                }
              }
              variant {
                id
                title
                product {
                  title
                }
              }
              calculatedDiscountAllocations {
                discountApplication {
                  __typename
                  id
                }
              }
            }
          }
          shippingLines {
            id
            stagedStatus
            price {
              shopMoney {
                amount
              }
            }
          }
        }
        userErrors {
          field
          message
        }
      }
    }`,
    { id: orderId },
  );
  const calc = begin.data?.orderEditBegin?.calculatedOrder;
  const beginError =
    begin.errors?.[0]?.message ||
    begin.data?.orderEditBegin?.userErrors?.[0]?.message;
  if (!calc || beginError) {
    return {
      ok: false,
      error: beginError || "Could not start order edit in Shopify.",
    };
  }

  const currencyCode = calc.totalPriceSet?.shopMoney?.currencyCode || "DZD";
  const startTotal = amountOf(calc.totalPriceSet) ?? 0;
  let total = startTotal;
  let staged = false;

  // one staged change; keeps the calculated total up to date
  const stage = async (key, query, variables) => {
    const json = await call(query, { id: calc.id, ...variables });
    const error =
      json.errors?.[0]?.message || json.data?.[key]?.userErrors?.[0]?.message;
    if (error) throw new OrderEditStepError(error);
    const next = amountOf(json.data?.[key]?.calculatedOrder?.totalPriceSet);
    if (next !== null) total = next;
    staged = true;
    return json.data?.[key] || {};
  };

  // the new upsell line, when its variant is changed
  let newUpsell = null;
  try {
    // the line the merchant saw in the edit form; lines removed by an earlier
    // edit are still listed, with quantity 0, and must never be picked
    const calcLines = calc.lineItems?.nodes || [];
    const found = splitOrderLines(
      calcLines.map((li) => ({
        li,
        variantId: li.variant?.id,
        productTitle: li.title || li.variant?.product?.title,
        variantTitle: li.variantTitle ?? li.variant?.title,
        units: li.quantity,
        unitPrice: amountOf(li.discountedUnitPriceSet) ?? 0,
      })),
      {
        productTitle: plan.productTitle,
        variantTitle: plan.variantTitle,
        upsellTitle: plan.upsellTitle,
        mainVariantId: plan.originalVariantId,
        upsellVariantId: plan.originalUpsellVariantId,
        upsellPrice: plan.upsellPrice ?? null,
      },
    );
    const currentItem = found.main?.li || null;
    const upsellItem = found.upsell?.li || null;
    let mainLineId = currentItem?.id || null;
    let mainQuantity = currentItem?.quantity || 0;
    let lineReplaced = false;

    if (plan.line) {
      if (!currentItem) {
        return { ok: false, error: "Order line item not found in Shopify." };
      }
      const { variantId, quantity } = plan.line;
      if (variantId && currentItem.variant.id !== variantId) {
        await stage(
          "orderEditSetQuantity",
          `#graphql
          mutation CodOrderEditRemove($id: ID!, $lineItemId: ID!) {
            orderEditSetQuantity(id: $id, lineItemId: $lineItemId, quantity: 0) {
              ${CALCULATED_TOTAL}
              userErrors {
                message
              }
            }
          }`,
          { lineItemId: currentItem.id },
        );
        // the total without the old line, to read the new line's own price
        const afterRemove = total;
        const added = await stage(
          "orderEditAddVariant",
          `#graphql
          mutation CodOrderEditAdd($id: ID!, $variantId: ID!, $quantity: Int!) {
            orderEditAddVariant(
              id: $id
              variantId: $variantId
              quantity: $quantity
              allowDuplicates: true
            ) {
              calculatedLineItem {
                id
              }
              ${CALCULATED_TOTAL}
              userErrors {
                message
              }
            }
          }`,
          { variantId, quantity },
        );
        mainLineId = added.calculatedLineItem?.id || null;
        mainQuantity = quantity;
        lineReplaced = true;

        // the new size is added at its own price: the customer keeps the
        // discount they got from the offers (bundle, promo code) on each unit
        const listUnit = (total - afterRemove) / quantity;
        const keepUnit = Math.min(
          listUnit,
          Math.max(0, Number(plan.offerUnitDiscount) || 0),
        );
        const cutUnit = Math.floor(keepUnit * 100) / 100;
        if (cutUnit >= 0.01) {
          if (!mainLineId) {
            return { ok: false, error: "The new line was not found in Shopify." };
          }
          await stage(
            "orderEditAddLineItemDiscount",
            `#graphql
            mutation CodOrderEditCut(
              $id: ID!
              $lineItemId: ID!
              $discount: OrderEditAppliedDiscountInput!
            ) {
              orderEditAddLineItemDiscount(
                id: $id
                lineItemId: $lineItemId
                discount: $discount
              ) {
                ${CALCULATED_TOTAL}
                userErrors {
                  message
                }
              }
            }`,
            {
              lineItemId: mainLineId,
              discount: {
                description: "Offer discount kept (COD Form)",
                fixedValue: {
                  amount: (perUnit ? cutUnit : cutUnit * quantity).toFixed(2),
                  currencyCode,
                },
              },
            },
          );
          const expected = afterRemove + (listUnit - cutUnit) * quantity;
          if (Math.abs(total - expected) >= 1) {
            if (!perUnit && quantity > 1) return { ok: false, retryPerUnit: true };
            return {
              ok: false,
              error: `Shopify could not keep the offer discount (total ${Math.round(total)} instead of ${Math.round(expected)}). Nothing was changed.`,
            };
          }
        }
      } else if (currentItem.quantity !== quantity) {
        await stage(
          "orderEditSetQuantity",
          `#graphql
          mutation CodOrderEditQty($id: ID!, $lineItemId: ID!, $quantity: Int!) {
            orderEditSetQuantity(id: $id, lineItemId: $lineItemId, quantity: $quantity) {
              ${CALCULATED_TOTAL}
              userErrors {
                message
              }
            }
          }`,
          { lineItemId: currentItem.id, quantity },
        );
        mainQuantity = quantity;
      }
    }

    if (plan.upsell && upsellItem?.variant?.id !== plan.upsell.variantId) {
      if (!upsellItem) {
        return { ok: false, error: "The upsell line was not found in Shopify." };
      }
      // the new variant is added at its own price, then brought down to the
      // offer price the customer pays now (a cheaper variant keeps its price)
      const units = upsellItem.quantity;
      const paid = amountOf(upsellItem.discountedUnitPriceSet);
      await stage(
        "orderEditSetQuantity",
        `#graphql
        mutation CodOrderEditRemove($id: ID!, $lineItemId: ID!) {
          orderEditSetQuantity(id: $id, lineItemId: $lineItemId, quantity: 0) {
            ${CALCULATED_TOTAL}
            userErrors {
              message
            }
          }
        }`,
        { lineItemId: upsellItem.id },
      );
      const before = total;
      const added = await stage(
        "orderEditAddVariant",
        `#graphql
        mutation CodOrderEditAdd($id: ID!, $variantId: ID!, $quantity: Int!) {
          orderEditAddVariant(
            id: $id
            variantId: $variantId
            quantity: $quantity
            allowDuplicates: true
          ) {
            calculatedLineItem {
              id
              title
              variantTitle
            }
            ${CALCULATED_TOTAL}
            userErrors {
              message
            }
          }
        }`,
        { variantId: plan.upsell.variantId, quantity: units },
      );
      const lineId = added.calculatedLineItem?.id;
      const listUnit = (total - before) / units;
      const keptUnit = paid === null ? listUnit : Math.min(listUnit, paid);
      const cutUnit = Math.round((listUnit - keptUnit) * 100) / 100;
      if (cutUnit >= 0.01) {
        if (!lineId) {
          return { ok: false, error: "The new upsell line was not found in Shopify." };
        }
        await stage(
          "orderEditAddLineItemDiscount",
          `#graphql
          mutation CodOrderEditCut(
            $id: ID!
            $lineItemId: ID!
            $discount: OrderEditAppliedDiscountInput!
          ) {
            orderEditAddLineItemDiscount(
              id: $id
              lineItemId: $lineItemId
              discount: $discount
            ) {
              ${CALCULATED_TOTAL}
              userErrors {
                message
              }
            }
          }`,
          {
            lineItemId: lineId,
            discount: {
              description: "Upsell offer price (COD Form)",
              fixedValue: {
                amount: (perUnit ? cutUnit : cutUnit * units).toFixed(2),
                currencyCode,
              },
            },
          },
        );
      }
      const expected = before + keptUnit * units;
      if (Math.abs(total - expected) >= 1) {
        if (!perUnit && units > 1) return { ok: false, retryPerUnit: true };
        return {
          ok: false,
          error: `Shopify could not keep the upsell price (total ${Math.round(total)} instead of ${Math.round(expected)}). Nothing was changed.`,
        };
      }
      newUpsell = {
        title: added.calculatedLineItem?.title || "",
        variantTitle: added.calculatedLineItem?.variantTitle || "",
        unitPrice: Math.round(keptUnit * 100) / 100,
      };
    }

    if (plan.shipping) {
      // Shopify cannot change the price of the order's own shipping line
      // ("orderEditUpdateShippingLine" only works on a line added in the same
      // edit): the old line is removed and a new one is added.
      const before = total;
      let removedAmount = 0;
      for (const line of calc.shippingLines || []) {
        if (line.stagedStatus !== "NONE") continue;
        try {
          await stage(
            "orderEditRemoveShippingLine",
            `#graphql
            mutation CodOrderEditRemoveShipping($id: ID!, $shippingLineId: ID!) {
              orderEditRemoveShippingLine(id: $id, shippingLineId: $shippingLineId) {
                ${CALCULATED_TOTAL}
                userErrors {
                  message
                }
              }
            }`,
            { shippingLineId: line.id },
          );
          removedAmount += amountOf(line.price) ?? 0;
        } catch (error) {
          if (!(error instanceof OrderEditStepError)) throw error;
          // a line Shopify will not remove (e.g. removed by an earlier edit):
          // the total check below tells whether it still counts
        }
      }
      // the line is always there, even at 0 (like a new order)
      await stage(
        "orderEditAddShippingLine",
        `#graphql
        mutation CodOrderEditAddShipping(
          $id: ID!
          $shippingLine: OrderEditAddShippingLineInput!
        ) {
          orderEditAddShippingLine(id: $id, shippingLine: $shippingLine) {
            ${CALCULATED_TOTAL}
            userErrors {
              message
            }
          }
        }`,
        {
          shippingLine: {
            title: plan.shipping.title,
            price: { amount: String(plan.shipping.price), currencyCode },
          },
        },
      );
      const expected = before - removedAmount + plan.shipping.price;
      if (Math.abs(total - expected) >= 1) {
        return {
          ok: false,
          error: `Shopify did not change the delivery price as expected (total ${Math.round(total)} instead of ${Math.round(expected)}). Nothing was changed.`,
        };
      }
    }

    const target = plan.targetTotal;
    // a total typed by the merchant, when it is not already the order's total
    if (
      target !== null &&
      target !== undefined &&
      (staged || Math.abs(target - startTotal) >= 0.5)
    ) {
      // the price cut given earlier is replaced by the new one (it left with
      // the old line when the variant was changed)
      if (!lineReplaced && currentItem) {
        const ids = new Set(
          (currentItem.calculatedDiscountAllocations || [])
            .map((a) => a.discountApplication)
            .filter(isManualDiscount)
            .map((d) => d.id),
        );
        for (const discountApplicationId of ids) {
          try {
            await stage(
              "orderEditRemoveDiscount",
              `#graphql
              mutation CodOrderEditRemoveCut($id: ID!, $discountApplicationId: ID!) {
                orderEditRemoveDiscount(
                  id: $id
                  discountApplicationId: $discountApplicationId
                ) {
                  ${CALCULATED_TOTAL}
                  userErrors {
                    message
                  }
                }
              }`,
              { discountApplicationId },
            );
          } catch (error) {
            if (!(error instanceof OrderEditStepError)) throw error;
            // kept: the new cut is computed on top of it
          }
        }
      }

      // a raise given earlier is replaced by the new total too
      for (const li of calcLines) {
        if (!isPriceAdjustment(li) || !(Number(li.quantity) > 0)) continue;
        await stage(
          "orderEditSetQuantity",
          `#graphql
          mutation CodOrderEditRemoveRaise($id: ID!, $lineItemId: ID!) {
            orderEditSetQuantity(id: $id, lineItemId: $lineItemId, quantity: 0) {
              ${CALCULATED_TOTAL}
              userErrors {
                message
              }
            }
          }`,
          { lineItemId: li.id },
        );
      }

      const cut = Math.round((total - target) * 100) / 100;
      if (cut <= -0.5) {
        // more than the price: the difference is a line of its own
        if (target > Math.max(total, 1) * MAX_RAISE_FACTOR) {
          return {
            ok: false,
            error: `The total can't be more than ${Math.round(Math.max(total, 1) * MAX_RAISE_FACTOR)} (${MAX_RAISE_FACTOR} times the price): check the amount.`,
          };
        }
        await stage(
          "orderEditAddCustomItem",
          `#graphql
          mutation CodOrderEditRaise(
            $id: ID!
            $title: String!
            $price: MoneyInput!
          ) {
            orderEditAddCustomItem(
              id: $id
              title: $title
              price: $price
              quantity: 1
              taxable: false
              requiresShipping: false
            ) {
              ${CALCULATED_TOTAL}
              userErrors {
                message
              }
            }
          }`,
          {
            title: PRICE_ADJUSTMENT_TITLE,
            price: { amount: (-cut).toFixed(2), currencyCode },
          },
        );
        if (Math.abs(total - target) >= 1) {
          return {
            ok: false,
            error: `Shopify could not set the total to ${target} (it would be ${Math.round(total)}). Nothing was changed.`,
          };
        }
      } else if (cut >= 0.5) {
        if (!mainLineId || !(mainQuantity > 0)) {
          return { ok: false, error: "Order line item not found in Shopify." };
        }
        const value = perUnit ? cut / mainQuantity : cut;
        await stage(
          "orderEditAddLineItemDiscount",
          `#graphql
          mutation CodOrderEditCut(
            $id: ID!
            $lineItemId: ID!
            $discount: OrderEditAppliedDiscountInput!
          ) {
            orderEditAddLineItemDiscount(
              id: $id
              lineItemId: $lineItemId
              discount: $discount
            ) {
              ${CALCULATED_TOTAL}
              userErrors {
                message
              }
            }
          }`,
          {
            lineItemId: mainLineId,
            discount: {
              description: "Price adjusted (COD Form)",
              fixedValue: { amount: value.toFixed(2), currencyCode },
            },
          },
        );
        if (Math.abs(total - target) >= 1) {
          if (!perUnit && mainQuantity > 1) return { ok: false, retryPerUnit: true };
          return {
            ok: false,
            error: `Shopify could not set the total to ${target} (it would be ${Math.round(total)}). Nothing was changed.`,
          };
        }
      }
    }
  } catch (error) {
    if (error instanceof OrderEditStepError) {
      return { ok: false, error: error.message };
    }
    throw error;
  }

  if (!staged) return { ok: true, changed: false };

  const commit = await call(
    `#graphql
    mutation CodOrderEditCommit($id: ID!) {
      orderEditCommit(
        id: $id
        notifyCustomer: false
        staffNote: "Updated via COD Form"
      ) {
        order {
          id
          currentTotalPriceSet {
            shopMoney {
              amount
            }
          }
        }
        userErrors {
          message
        }
      }
    }`,
    { id: calc.id },
  );
  const commitError =
    commit.errors?.[0]?.message ||
    commit.data?.orderEditCommit?.userErrors?.[0]?.message;
  if (commitError) return { ok: false, error: commitError };

  // currentTotalPriceSet: after removed lines. totalPriceSet still counts
  // them, which doubled the total when the variant was changed.
  const newTotal = amountOf(
    commit.data?.orderEditCommit?.order?.currentTotalPriceSet,
  );
  return {
    ok: true,
    changed: true,
    total: newTotal !== null ? Math.round(newTotal) : null,
    upsell: newUpsell,
  };
}

// the order's attribution with the upsell's new unit price (after its variant
// was changed), so the next edit still finds the upsell line
function withUpsellPrice(attributionRaw, unitPrice) {
  let attr = {};
  try {
    attr = attributionRaw ? JSON.parse(attributionRaw) : {};
  } catch {
    attr = {};
  }
  if (!attr || typeof attr !== "object") attr = {};
  if (!Number.isFinite(Number(unitPrice))) return JSON.stringify(attr);
  return JSON.stringify({
    ...attr,
    offers: { ...(attr.offers || {}), upsellPrice: Number(unitPrice) },
  });
}

/**
 * Updates an order's customer/shipping/note/variant info in Shopify
 * and syncs the changes to our CodOrder record.
 */
// The order's custom attributes in Shopify, or null when they can't be read.
async function readOrderAttributes(admin, orderId) {
  try {
    const res = await admin.graphql(
      `#graphql
      query CodOrderAttributes($id: ID!) {
        order(id: $id) {
          customAttributes {
            key
            value
          }
        }
      }`,
      { variables: { id: orderId } },
    );
    const json = await res.json();
    const list = json.data?.order?.customAttributes;
    return Array.isArray(list) ? list : null;
  } catch (error) {
    console.error("Reading the order's attributes failed:", error);
    return null;
  }
}

export async function updateShopifyAndCodOrder({ admin, shop, id, input }) {
  const order = await prisma.codOrder.findFirst({
    where: { id: String(id || ""), shop },
  });
  if (!order) return { ok: false, error: "Order not found." };
  if (order.status === ABANDONED_STATUS) {
    return { ok: false, error: "This customer did not order yet: create the order first (Create order)." };
  }
  if (order.trackingNumber) {
    return {
      ok: false,
      error:
        "This order is at the delivery company: change it on their website, or delete the parcel first.",
    };
  }

  const customerName = clean(input.customerName, 100);
  if (!customerName) return { ok: false, error: "Full name is required." };

  const phone = normalizePhone(input.phone);
  if (!phone) {
    return {
      ok: false,
      error: "Invalid phone number (use an Algerian mobile 05/06/07).",
    };
  }

  const wilayaCode = Number(input.wilayaCode) || 0;
  if (!wilayaCode) return { ok: false, error: "Select a wilaya." };
  const wilayaName = clean(input.wilayaName, 80);

  const commune = clean(input.commune, 80);
  if (!commune) return { ok: false, error: "Select a commune." };

  const address = clean(input.address, 300);
  const note = clean(input.note, 500);
  const deliveryType = input.deliveryType === "desk" ? "desk" : "home";
  const newVariantId = clean(input.variantId, 120);
  const originalVariantId = clean(input.originalVariantId, 120);
  const newVariantTitle = clean(input.variantTitle, 120);
  const newQuantity = Math.min(
    99,
    Math.max(1, parseInt(input.quantity, 10) || order.quantity || 1),
  );
  const originalQuantity = Number(input.originalQuantity) || order.quantity || 1;
  const lineNeedsEdit =
    Boolean(newVariantId) &&
    (newVariantId !== originalVariantId || newQuantity !== originalQuantity);
  // the upsell's variant (e.g. the customer chose the wrong size)
  const newUpsellVariantId = clean(input.upsellVariantId, 120);
  const originalUpsellVariantId = clean(input.originalUpsellVariantId, 120);
  const upsellNeedsEdit =
    Boolean(order.upsellTitle) &&
    Boolean(newUpsellVariantId) &&
    Boolean(originalUpsellVariantId) &&
    newUpsellVariantId !== originalUpsellVariantId;

  // A new wilaya, commune or delivery method: the delivery price is
  // recalculated by the merchant's rules, like for a new order. Free delivery
  // won with an offer (bundle or promo code) stays free.
  let shipping = order.shipping;
  let shippingPlan = null;
  const deliveryChanged =
    wilayaCode !== order.wilayaCode ||
    commune !== order.commune ||
    deliveryType !== order.deliveryType;
  if (deliveryChanged) {
    const offers = extractOrderOffers(order.attribution);
    if (offers?.tierFreeShipping || offers?.promoFreeShipping) {
      shipping = 0;
    } else {
      const context = await loadShippingContext(shop);
      const quote = shippingPriceFor(
        {
          configured: context.configured,
          compiled: compileShipping(context),
          locations: context.locations,
        },
        { wilayaCode, commune, deliveryType },
      );
      if (quote.error) {
        return { ok: false, error: SHIPPING_ERROR_MESSAGES[quote.error] };
      }
      shipping = quote.price;
    }
    if (shipping !== order.shipping || deliveryType !== order.deliveryType) {
      shippingPlan = { price: shipping, title: SHIPPING_LINE_TITLES[deliveryType] };
    }
  }

  // the total to collect, when the merchant typed one (empty: keep prices)
  const targetTotal = parsePrice(input.total);

  let lineEdited = false;
  // the order's new upsell name, when its variant was changed
  let newUpsellTitle = null;
  if (
    order.shopifyOrderId &&
    (lineNeedsEdit || upsellNeedsEdit || shippingPlan || targetTotal !== null)
  ) {
    const editRes = await editShopifyOrder(admin, order.shopifyOrderId, {
      line: lineNeedsEdit
        ? { variantId: newVariantId, quantity: newQuantity }
        : null,
      offerUnitDiscount: offerUnitDiscount(order),
      upsell: upsellNeedsEdit ? { variantId: newUpsellVariantId } : null,
      shipping: shippingPlan,
      targetTotal,
      originalVariantId,
      originalUpsellVariantId,
      productTitle: order.productTitle,
      variantTitle: order.variantTitle,
      upsellTitle: order.upsellTitle,
      upsellPrice: extractOrderOffers(order.attribution)?.upsellPrice ?? null,
    });
    if (!editRes.ok) {
      return { ok: false, error: editRes.error };
    }
    lineEdited = lineNeedsEdit && editRes.changed;
    if (upsellNeedsEdit && editRes.changed) {
      newUpsellTitle = upsellLabel(
        editRes.upsell?.title || clean(input.upsellProductTitle, 140),
        editRes.upsell?.variantTitle || clean(input.upsellVariantTitle, 120),
      );
    }
    if (editRes.changed) {
      // saved at once: the Shopify order has changed, even if the address
      // update below fails
      await prisma.codOrder.update({
        where: { id: order.id },
        data: {
          shipping,
          ...(editRes.total !== null ? { total: editRes.total } : {}),
          ...(lineEdited
            ? {
                variantTitle: displayVariantTitle(newVariantTitle),
                quantity: newQuantity,
              }
            : {}),
          ...(newUpsellTitle
            ? {
                upsellTitle: newUpsellTitle,
                attribution: withUpsellPrice(order.attribution, editRes.upsell?.unitPrice),
              }
            : {}),
        },
      });
      queueSheetRefresh(shop, order.id);
    }
  } else if (!order.shopifyOrderId) {
    shipping = order.shipping;
  }

  let shopifyWarning = "";
  let shopifyTotal = null;
  if (order.shopifyOrderId) {
    const [firstName, ...lastNames] = customerName.split(/\s+/);
    const shopifyPhone = toE164(phone);
    // Shopify replaces the whole list of attributes: the order's are read
    // first and only these change (the promo code, offer, upsell, discount
    // and the customer's custom fields stay). If they can't be read, they are
    // left as they are rather than erased.
    const editedAttributes = [
      { key: "phone", value: phone },
      { key: "wilaya_code", value: String(wilayaCode) },
      { key: "wilaya", value: wilayaName },
      { key: "commune", value: commune },
      { key: "delivery_type", value: deliveryType },
    ];
    const existingAttributes = await readOrderAttributes(
      admin,
      order.shopifyOrderId,
    );
    const customAttributes = existingAttributes
      ? mergeOrderAttributes(existingAttributes, editedAttributes)
      : undefined;
    if (!customAttributes) {
      shopifyWarning =
        "the wilaya and commune details of the Shopify order could not be updated";
    }
    const shippingAddress = {
      firstName,
      lastName: lastNames.join(" ") || "-",
      address1: address || commune,
      address2: wilayaName,
      city: commune,
      countryCode: "DZ",
      phone: shopifyPhone,
    };

    const runOrderUpdate = async (inputPayload) => {
      const res = await admin.graphql(
        `#graphql
        mutation CodOrderUpdate($input: OrderInput!) {
          orderUpdate(input: $input) {
            order {
              id
              currentTotalPriceSet {
                shopMoney {
                  amount
                }
              }
            }
            userErrors {
              field
              message
            }
          }
        }`,
        { variables: { input: inputPayload } },
      );
      return res.json();
    };

    let json = await runOrderUpdate({
      id: order.shopifyOrderId,
      note,
      shippingAddress,
      ...(customAttributes ? { customAttributes } : {}),
    });
    let gqlErrors = json.errors ?? [];
    let userErrors = json.data?.orderUpdate?.userErrors ?? [];

    // Dev stores without Algeria enabled in Shopify Markets reject shippingAddress
    // updates with "Country/region not supported". Fall back to updating note & attributes.
    if (
      userErrors.length > 0 &&
      /country|region/i.test(userErrors[0]?.message || "")
    ) {
      json = await runOrderUpdate({
        id: order.shopifyOrderId,
        note,
        ...(customAttributes ? { customAttributes } : {}),
      });
      gqlErrors = json.errors ?? [];
      userErrors = json.data?.orderUpdate?.userErrors ?? [];
      if (gqlErrors.length === 0 && userErrors.length === 0) {
        shopifyWarning = [
          shopifyWarning,
          "Enable Algeria in Shopify Settings → Markets to also update the shipping address in Shopify.",
        ]
          .filter(Boolean)
          .join("; ");
      }
    }

    if (gqlErrors.length > 0 || userErrors.length > 0) {
      return {
        ok: false,
        error:
          userErrors[0]?.message ||
          gqlErrors[0]?.message ||
          "Shopify could not update this order.",
      };
    }

    // Shopify's total as it is now. Saving an order again also repairs a
    // total that an earlier variant change had doubled.
    const amount =
      json.data?.orderUpdate?.order?.currentTotalPriceSet?.shopMoney?.amount;
    if (amount !== undefined && amount !== null && Number.isFinite(Number(amount))) {
      shopifyTotal = Math.round(Number(amount));
    }
  }

  await prisma.codOrder.update({
    where: { id: order.id },
    data: {
      customerName,
      phone,
      wilayaCode,
      wilayaName,
      commune,
      address,
      deliveryType,
      note,
      shipping,
      ...(lineEdited
        ? {
            variantTitle: displayVariantTitle(newVariantTitle),
            quantity: newQuantity,
          }
        : {}),
      ...(newUpsellTitle ? { upsellTitle: newUpsellTitle } : {}),
      ...(shopifyTotal !== null ? { total: shopifyTotal } : {}),
    },
  });
  queueSheetRefresh(shop, order.id);

  return {
    ok: true,
    message: shopifyWarning
      ? `Order ${order.orderName} updated (${shopifyWarning})`
      : `Order ${order.orderName} updated in Shopify.`,
  };
}

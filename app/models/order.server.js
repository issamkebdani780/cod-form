import { randomBytes } from "node:crypto";
import prisma from "../db.server";
import { dispatchPurchaseCapi } from "./capi.server";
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
  MANUAL_ORDER_STATUSES,
  VALID_ORDER_STATUSES,
  carrierStatusesOfGroup,
} from "../lib/orders";
import {
  communeAllowed,
  communeHasDesk,
  compileShipping,
} from "../lib/shippingRules";
import { loadShippingContext } from "./shipping.server";

// Algerian mobile numbers: 05 / 06 / 07 + 8 digits (also +213 / 213)
const PHONE_RE = /^(?:0|\+?213)?([567]\d{8})$/;

// The same phone number cannot place a second order within this window
const DUPLICATE_WINDOW_MS = 10 * 60 * 1000;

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
}) {
  const templateFields = await templateFieldsOf(shop);
  const fieldActive = (id) => {
    const def = templateFields.get(id);
    return def ? Boolean(def.visible) : true;
  };
  const fieldRequired = (id) => {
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

  // 3. duplicate orders from the same phone number (cancelled orders do not block re-ordering)
  if (phone) {
    const duplicate = await prisma.codOrder.findFirst({
      where: {
        shop,
        phone,
        status: { not: "cancelled" },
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

  if (input.upsellAccepted === true && offers.upsell.enabled && offers.upsell.variantId) {
    const upsellGid = offers.upsell.variantId.startsWith("gid://")
      ? offers.upsell.variantId
      : toGid("ProductVariant", offers.upsell.variantId);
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
    if (upVar && upVar.availableForSale) {
      const upPricing = computeUpsellPrice({
        originalPrice: Number(upVar.price) || offers.upsell.originalPrice,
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
        title: deliveryType === "desk" ? "Stop desk" : "Home delivery",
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
    statusCounts.all += row._count._all;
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
  return { ok: true, message: `Order ${order.orderName} deleted.` };
}

/**
 * Loads the current variant, quantity, and all available variants for an order's
 * product from Shopify so the merchant can swap variants in EditOrderModal.
 */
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

export async function getOrderVariantOptions({ admin, shop, id }) {
  const order = await prisma.codOrder.findFirst({
    where: { id: String(id || ""), shop },
    select: { id: true, shopifyOrderId: true, quantity: true, productTitle: true },
  });
  if (!order || !order.shopifyOrderId) {
    return { ok: false, error: "Order not found." };
  }

  const res = await admin.graphql(
    `#graphql
    query CodOrderLineVariants($id: ID!) {
      order(id: $id) {
        lineItems(first: 20) {
          nodes {
            id
            quantity
            currentQuantity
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
  const lineItem = pickMainLine(
    json.data?.order?.lineItems?.nodes || [],
    order.productTitle,
  );
  if (!lineItem?.variant?.product) {
    return { ok: false, error: "Could not load product variants from Shopify." };
  }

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
  };
}

async function editOrderLineVariant(admin, orderId, newVariantId, newQty, {
  originalVariantId = "",
  productTitle = "",
} = {}) {
  try {
    const beginRes = await admin.graphql(
      `#graphql
      mutation CodOrderEditBegin($id: ID!) {
        orderEditBegin(id: $id) {
          calculatedOrder {
            id
            lineItems(first: 20) {
              nodes {
                id
                quantity
                variant {
                  id
                  product {
                    title
                  }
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
      { variables: { id: orderId } },
    );
    const beginJson = await beginRes.json();
    const beginErrors =
      beginJson.errors ?? beginJson.data?.orderEditBegin?.userErrors ?? [];
    const calc = beginJson.data?.orderEditBegin?.calculatedOrder;
    if (!calc || beginErrors.length > 0) {
      return {
        ok: false,
        error:
          beginErrors[0]?.message || "Could not start order edit in Shopify.",
      };
    }

    // the line the merchant saw in the edit form; lines removed by an earlier
    // edit are still listed, with quantity 0, and must never be picked
    const calcLines = calc.lineItems.nodes || [];
    const currentItem =
      calcLines.find(
        (li) =>
          originalVariantId &&
          li.variant?.id === originalVariantId &&
          li.quantity > 0,
      ) || pickMainLine(calcLines, productTitle, (li) => li.quantity);
    if (!currentItem) {
      return { ok: false, error: "Order line item not found in Shopify." };
    }

    const variantChanged =
      newVariantId && currentItem.variant.id !== newVariantId;
    const qtyChanged = currentItem.quantity !== newQty;
    if (!variantChanged && !qtyChanged) {
      return { ok: true, changed: false };
    }

    if (variantChanged) {
      const removeRes = await admin.graphql(
        `#graphql
        mutation CodOrderEditRemove($id: ID!, $lineItemId: ID!) {
          orderEditSetQuantity(id: $id, lineItemId: $lineItemId, quantity: 0) {
            userErrors {
              message
            }
          }
        }`,
        { variables: { id: calc.id, lineItemId: currentItem.id } },
      );
      const removeJson = await removeRes.json();
      const removeErr =
        removeJson.errors?.[0]?.message ||
        removeJson.data?.orderEditSetQuantity?.userErrors?.[0]?.message;
      if (removeErr) return { ok: false, error: removeErr };

      const addRes = await admin.graphql(
        `#graphql
        mutation CodOrderEditAdd($id: ID!, $variantId: ID!, $quantity: Int!) {
          orderEditAddVariant(
            id: $id
            variantId: $variantId
            quantity: $quantity
            allowDuplicates: false
          ) {
            userErrors {
              message
            }
          }
        }`,
        { variables: { id: calc.id, variantId: newVariantId, quantity: newQty } },
      );
      const addJson = await addRes.json();
      const addErr =
        addJson.errors?.[0]?.message ||
        addJson.data?.orderEditAddVariant?.userErrors?.[0]?.message;
      if (addErr) return { ok: false, error: addErr };
    } else if (qtyChanged) {
      const qtyRes = await admin.graphql(
        `#graphql
        mutation CodOrderEditQty($id: ID!, $lineItemId: ID!, $quantity: Int!) {
          orderEditSetQuantity(id: $id, lineItemId: $lineItemId, quantity: $quantity) {
            userErrors {
              message
            }
          }
        }`,
        {
          variables: { id: calc.id, lineItemId: currentItem.id, quantity: newQty },
        },
      );
      const qtyJson = await qtyRes.json();
      const qtyErr =
        qtyJson.errors?.[0]?.message ||
        qtyJson.data?.orderEditSetQuantity?.userErrors?.[0]?.message;
      if (qtyErr) return { ok: false, error: qtyErr };
    }

    const commitRes = await admin.graphql(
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
      { variables: { id: calc.id } },
    );
    const commitJson = await commitRes.json();
    const commitErr =
      commitJson.errors?.[0]?.message ||
      commitJson.data?.orderEditCommit?.userErrors?.[0]?.message;
    if (commitErr) return { ok: false, error: commitErr };

    // currentTotalPriceSet: after the removed line. totalPriceSet still counts
    // it, which doubled the total when the variant was changed.
    const newTotal =
      commitJson.data?.orderEditCommit?.order?.currentTotalPriceSet?.shopMoney
        ?.amount;
    return {
      ok: true,
      changed: true,
      total: newTotal !== undefined ? Math.round(Number(newTotal)) : null,
    };
  } catch (error) {
    const msg = error?.message || "Could not edit order variant in Shopify.";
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

/**
 * Updates an order's customer/shipping/note/variant info in Shopify
 * and syncs the changes to our CodOrder record.
 */
export async function updateShopifyAndCodOrder({ admin, shop, id, input }) {
  const order = await prisma.codOrder.findFirst({
    where: { id: String(id || ""), shop },
  });
  if (!order) return { ok: false, error: "Order not found." };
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

  let editedTotal = null;
  let lineEdited = false;
  if (order.shopifyOrderId && lineNeedsEdit) {
    const editRes = await editOrderLineVariant(
      admin,
      order.shopifyOrderId,
      newVariantId,
      newQuantity,
      { originalVariantId, productTitle: order.productTitle },
    );
    if (!editRes.ok) {
      return { ok: false, error: editRes.error };
    }
    lineEdited = editRes.changed;
    editedTotal = editRes.total ?? null;
  }

  let shopifyWarning = "";
  let shopifyTotal = null;
  if (order.shopifyOrderId) {
    const [firstName, ...lastNames] = customerName.split(/\s+/);
    const shopifyPhone = toE164(phone);
    const customAttributes = [
      { key: "wilaya_code", value: String(wilayaCode) },
      { key: "wilaya", value: wilayaName },
      { key: "commune", value: commune },
      { key: "delivery_type", value: deliveryType },
    ];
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
      customAttributes,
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
        customAttributes,
      });
      gqlErrors = json.errors ?? [];
      userErrors = json.data?.orderUpdate?.userErrors ?? [];
      if (gqlErrors.length === 0 && userErrors.length === 0) {
        shopifyWarning =
          "Enable Algeria in Shopify Settings → Markets to also update the shipping address in Shopify.";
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

  const total = shopifyTotal ?? (lineEdited ? editedTotal : null);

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
      ...(lineEdited
        ? {
            variantTitle:
              newVariantTitle === "Default" || newVariantTitle === "Default Title"
                ? ""
                : newVariantTitle,
            quantity: newQuantity,
          }
        : {}),
      ...(total !== null ? { total } : {}),
    },
  });

  return {
    ok: true,
    message: shopifyWarning
      ? `Order ${order.orderName} updated (${shopifyWarning})`
      : `Order ${order.orderName} updated in Shopify.`,
  };
}

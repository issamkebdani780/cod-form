import { randomBytes } from "node:crypto";
import prisma from "../db.server";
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

export function normalizePhone(raw) {
  const match = PHONE_RE.exec(String(raw || "").replace(/[\s.-]/g, ""));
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

// the merchant's current custom field settings (a photo is only accepted when
// that field is switched on and set to "Image upload")
async function customFieldOf(shop) {
  const template = await prisma.formTemplate.findFirst({
    where: { shop, isDefault: true },
  });
  if (!template) return null;
  try {
    const config = JSON.parse(template.config);
    return config.elements.find((e) => e.id === "custom") || null;
  } catch {
    return null;
  }
}

/**
 * Validates the form data and creates a pending-payment (COD) order in Shopify.
 * Prices are never taken from the browser: shipping comes from our database
 * and the product price comes from Shopify.
 */
export async function createCodOrder({ admin, shop, input, ip }) {
  // 1. validate and clean the input
  const name = clean(input.name, 100);
  if (!name) throw new OrderError("name");

  const phone = normalizePhone(input.phone);
  if (!phone) throw new OrderError("phone");

  const wilayaCode = Number(input.wilayaCode) || 0;
  if (!wilayaCode) throw new OrderError("wilaya");
  const wilayaName = clean(input.wilayaName, 80);

  const commune = clean(input.commune, 80);
  if (!commune) throw new OrderError("commune");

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
  const blockedChecks = [{ type: "phone", value: phone }];
  if (ip) blockedChecks.push({ type: "ip", value: ip });
  const blocked = await prisma.blocked.findFirst({
    where: { shop, OR: blockedChecks },
  });
  if (blocked) throw new OrderError("blocked");

  // 3. duplicate orders from the same phone number
  const duplicate = await prisma.codOrder.findFirst({
    where: {
      shop,
      phone,
      createdAt: { gte: new Date(Date.now() - DUPLICATE_WINDOW_MS) },
    },
  });
  if (duplicate) throw new OrderError("duplicate");

  // 4. check the variant belongs to the product and is in stock
  const variantResponse = await admin.graphql(
    `#graphql
    query CodVariant($id: ID!) {
      productVariant(id: $id) {
        id
        availableForSale
        product {
          id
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

  // 5. shipping price, from the merchant's delivery settings (never from the browser)
  //    - nothing set up yet          -> free shipping (the app is not configured)
  //    - free delivery, no company   -> free shipping to any wilaya
  //    - otherwise the wilaya, the commune and the delivery method must be offered
  const context = await loadShippingContext(shop);
  let shipping = 0;
  if (context.configured) {
    const compiled = compileShipping(context);
    if (!compiled.open) {
      const entry = compiled.rates[wilayaCode];
      if (!entry) throw new OrderError("area");
      if (
        context.locations.length > 0 &&
        !communeAllowed(context.locations, wilayaCode, commune)
      ) {
        throw new OrderError("area");
      }
      if (deliveryType === "desk") {
        if (
          entry.desk === null ||
          (compiled.knownDesks &&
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

  // 5b. the photo from the custom field: stored by the app, linked in the order
  let imageToken = null;
  let imageUrl = "";
  if (input.customImage) {
    const field = await customFieldOf(shop);
    if (field && field.visible && field.type === "image") {
      const image = decodeImage(input.customImage);
      if (!image) throw new OrderError("image");
      imageToken = randomBytes(24).toString("base64url");
      await prisma.upload.create({
        data: { shop, token: imageToken, mime: image.mime, data: image.bytes },
      });
      imageUrl = `${process.env.SHOPIFY_APP_URL || ""}/files/${imageToken}`;
    }
  }
  const customValue = imageUrl || custom;
  const orderNote = customValue ? `${customLabel}: ${customValue}` : note;

  // 6. create the order in Shopify, payment pending (cash on delivery)
  const [firstName, ...lastNames] = name.split(/\s+/);
  const shopifyPhone = toE164(phone);
  const orderInput = {
    phone: shopifyPhone,
    tags: ["COD", "cod-form"],
    financialStatus: "PENDING",
    note: orderNote,
    lineItems: [{ variantId: variantGid, quantity }],
    shippingAddress: {
      firstName,
      lastName: lastNames.join(" ") || "-",
      address1: address || commune,
      address2: wilayaName,
      city: commune,
      countryCode: "DZ",
      phone: shopifyPhone,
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
      { key: "wilaya_code", value: String(wilayaCode) },
      { key: "wilaya", value: wilayaName },
      { key: "commune", value: commune },
      { key: "delivery_type", value: deliveryType },
      ...(customValue ? [{ key: customLabel, value: customValue }] : []),
    ],
  };

  const response = await admin.graphql(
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
    { variables: { order: orderInput } },
  );
  const json = await response.json();
  const created = json.data?.orderCreate?.order;
  const userErrors = json.data?.orderCreate?.userErrors ?? [];

  if (!created || userErrors.length > 0) {
    console.error("orderCreate failed:", JSON.stringify(json.errors ?? userErrors));
    if (imageToken) {
      // no order was created, so the photo is not kept
      await prisma.upload.deleteMany({ where: { token: imageToken } });
    }
    throw new OrderError(
      "shopify",
      userErrors[0]?.message || "Shopify could not create the order",
    );
  }

  // 7. save our own record (used by the Orders page, carriers and the team later)
  await prisma.codOrder.create({
    data: {
      shop,
      shopifyOrderId: created.id,
      orderName: created.name,
      customerName: name,
      phone,
      wilayaCode,
      commune,
      address,
      deliveryType,
      total: Math.round(Number(created.totalPriceSet.shopMoney.amount)),
    },
  });

  return { orderId: created.id, orderName: created.name };
}

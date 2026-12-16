import net from "node:net";
import prisma from "../db.server";
import { normalizePhone } from "./order.server";
import { ABANDONED_STATUS } from "../lib/orders";

export class BlockedError extends Error {
  constructor(message) {
    super(message);
  }
}

export function normalizeBlockedValue(type, raw) {
  const cleaned = String(raw || "").trim();
  if (!cleaned) throw new BlockedError("Enter a phone number or IP address.");

  if (type === "phone") {
    const normalized = normalizePhone(cleaned);
    if (!normalized) {
      throw new BlockedError(
        "Enter a valid Algerian mobile number (05 / 06 / 07 + 8 digits).",
      );
    }
    return normalized;
  }

  if (type === "ip") {
    if (!net.isIP(cleaned)) {
      throw new BlockedError("Enter a valid IPv4 or IPv6 address.");
    }
    return cleaned.toLowerCase();
  }

  throw new BlockedError("Unsupported block type.");
}

export async function listBlocked({ shop, q = "", type = "" }) {
  const where = { shop };
  if (type === "phone" || type === "ip") where.type = type;
  const query = String(q || "").trim();
  if (query) {
    where.OR = [
      { value: { contains: query, mode: "insensitive" } },
      { reason: { contains: query, mode: "insensitive" } },
    ];
  }

  const [items, phoneCount, ipCount] = await Promise.all([
    prisma.blocked.findMany({
      where,
      orderBy: { createdAt: "desc" },
      take: 200,
    }),
    prisma.blocked.count({ where: { shop, type: "phone" } }),
    prisma.blocked.count({ where: { shop, type: "ip" } }),
  ]);

  return {
    items,
    counts: { all: phoneCount + ipCount, phone: phoneCount, ip: ipCount },
  };
}

// An IP used by this many different customers is shared (a mobile carrier's
// gateway, or a proxy IP sent by Shopify instead of the shopper's own address):
// blocking it would block real customers, so it is refused.
const SHARED_IP_PHONES = 5;
const SHARED_IP_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

export async function distinctPhonesForIp(shop, ip) {
  const orders = await prisma.codOrder.findMany({
    where: {
      shop,
      // abandoned orders: a typo in a phone number is not another customer
      status: { not: ABANDONED_STATUS },
      createdAt: { gte: new Date(Date.now() - SHARED_IP_WINDOW_MS) },
      attribution: { contains: `"ip":${JSON.stringify(ip)}` },
    },
    select: { phone: true },
    take: 500,
  });
  return new Set(orders.map((o) => o.phone).filter(Boolean)).size;
}

export async function addBlocked({ shop, type, value, reason = "" }) {
  const cleanType = type === "ip" ? "ip" : "phone";
  const normalized = normalizeBlockedValue(cleanType, value);
  const cleanReason = String(reason || "").trim().slice(0, 140);

  if (cleanType === "ip") {
    const phones = await distinctPhonesForIp(shop, normalized);
    if (phones >= SHARED_IP_PHONES) {
      throw new BlockedError(
        `This IP is shared by ${phones} different customers in the last 30 days. Blocking it would block real customers, so block their phone numbers instead.`,
      );
    }
  }

  return prisma.blocked.upsert({
    where: { shop_type_value: { shop, type: cleanType, value: normalized } },
    create: {
      shop,
      type: cleanType,
      value: normalized,
      reason: cleanReason,
    },
    update: {
      ...(cleanReason ? { reason: cleanReason } : {}),
    },
  });
}

export async function removeBlocked({ shop, id }) {
  const result = await prisma.blocked.deleteMany({
    where: { id: String(id || ""), shop },
  });
  return result.count > 0;
}

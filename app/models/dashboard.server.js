import prisma from "../db.server";
import { ABANDONED_STATUS, normalizeStatusKey } from "../lib/orders";
import { getCarrierSummary } from "./carrier.server";
import { getSettings } from "./shipping.server";
import { readPublishedConfig } from "./publish.server";
import {
  ensureDefaultTemplate,
  normalizeConfig,
  publishStatus,
} from "./template.server";

const DELIVERED_STATUSES = new Set([
  "livre_non_encaisse",
  "livre",
  "livree",
  "encaisse",
  "encaisse_non_paye",
  "paiements_prets",
  "paye",
  "paye_et_archive",
]);

const RETURNED_STATUSES = new Set([
  "retour_demande",
  "retour_chez_livreur",
  "retour_en_traitement",
  "retour_transit_entrepot",
  "retour",
  "retourne",
  "retour_recu",
  "retour_archive",
]);

function rangeStart(range) {
  const now = new Date();
  if (range === "today") {
    return new Date(now.getFullYear(), now.getMonth(), now.getDate());
  }
  if (range === "7d") {
    return new Date(Date.now() - 7 * 24 * 60 * 60 * 1000);
  }
  if (range === "all") return null;
  return new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
}

function pct(part, total) {
  if (!total) return 0;
  return Math.round((part / total) * 100);
}

// "live" | "never" | "stale", or "unknown" when Shopify can't be read
function formPublishStatus(template, publishedValue) {
  if (publishedValue === undefined) return "unknown";
  try {
    return publishStatus(
      normalizeConfig(JSON.parse(template.config)),
      publishedValue,
    );
  } catch {
    return "stale";
  }
}

export async function getDashboardData({ shop, range = "30d", admin = null }) {
  const since = rangeStart(range);
  const dateFilter = since ? { createdAt: { gte: since } } : {};

  const [
    carrier,
    shippingSettings,
    rateCount,
    defaultTemplate,
    blockedCount,
    pixelCount,
    periodOrders,
    pendingNew,
    readyToUpload,
    unprintedLabels,
    recentOrders,
    publishedConfig,
  ] = await Promise.all([
    getCarrierSummary(shop),
    getSettings(shop),
    prisma.shippingRate.count({ where: { shop } }),
    ensureDefaultTemplate(shop),
    prisma.blocked.count({ where: { shop } }),
    prisma.pixelConfig.count({ where: { shop, enabled: true } }),
    prisma.codOrder.findMany({
      // abandoned orders were never placed
      where: { shop, status: { not: ABANDONED_STATUS }, ...dateFilter },
      select: {
        status: true,
        total: true,
        shipping: true,
        trackingNumber: true,
        carrierStatus: true,
      },
    }),
    prisma.codOrder.count({ where: { shop, status: "new" } }),
    prisma.codOrder.count({
      where: { shop, status: "confirmed", trackingNumber: "" },
    }),
    prisma.codOrder.count({
      where: {
        shop,
        trackingNumber: { not: "" },
        labelPrinted: false,
      },
    }),
    prisma.codOrder.findMany({
      where: { shop, status: { not: ABANDONED_STATUS } },
      orderBy: { createdAt: "desc" },
      take: 6,
    }),
    admin
      ? readPublishedConfig(admin).catch(() => undefined)
      : Promise.resolve(undefined),
  ]);
  const formStatus = formPublishStatus(defaultTemplate, publishedConfig);

  let revenue = 0;
  let confirmedCount = 0;
  let shippedCount = 0;
  let deliveredCount = 0;
  let returnedCount = 0;

  for (const order of periodOrders) {
    if (order.status !== "cancelled") {
      // products only: the order total (discounts already taken off) minus
      // the delivery fee, which goes to the delivery company
      const productsAmount =
        (Number(order.total) || 0) - (Number(order.shipping) || 0);
      revenue += Math.max(0, productsAmount);
    }
    if (order.status === "confirmed" || order.status === "upload_to_delivery") {
      confirmedCount += 1;
    }
    if (order.trackingNumber) {
      shippedCount += 1;
      const carrierKey = normalizeStatusKey(order.carrierStatus);
      if (DELIVERED_STATUSES.has(carrierKey)) deliveredCount += 1;
      if (RETURNED_STATUSES.has(carrierKey)) returnedCount += 1;
    }
  }

  const totalOrders = periodOrders.length;

  const onboardingSteps = [
    {
      id: "carrier",
      title: "Connect your delivery company",
      description:
        "Link your Ecotrack carrier (DHD, Anderson, Kazitour, or custom) to sync 58 wilayas, communes, stop desks and prices.",
      done: Boolean(carrier) || shippingSettings.exists,
      href: "/app/shipping",
      cta: carrier ? "Manage carrier" : "Connect carrier",
    },
    {
      id: "rates",
      title: "Configure shipping fees",
      description:
        "Review Home delivery & Stop desk pricing per wilaya or offer free shipping.",
      done:
        shippingSettings.exists &&
        (shippingSettings.mode === "free" || rateCount > 0),
      href: "/app/shipping",
      cta: "Edit shipping rates",
    },
    {
      id: "builder",
      title: "Customize & publish your COD form",
      description:
        "Pick a high-converting preset, tune Arabic/French labels, and save to publish directly to your storefront.",
      // done once the storefront runs the saved form ("unknown": don't nag)
      done: formStatus === "live" || formStatus === "unknown",
      href: `/app/templates/${defaultTemplate.id}`,
      cta:
        formStatus === "never"
          ? "Publish your form"
          : formStatus === "stale"
            ? "Publish latest changes"
            : "Open Form Builder",
    },
    {
      id: "theme",
      title: "Enable the COD Form block in your Shopify theme",
      description:
        "Open Shopify Theme Editor on your Product page template and add the COD Form app block.",
      done: totalOrders > 0,
      external: true,
      cta: "Open Theme Editor",
    },
  ];

  return {
    range,
    carrier,
    defaultTemplateId: defaultTemplate.id,
    blockedCount,
    pixelCount,
    kpis: {
      totalOrders,
      revenue,
      confirmedCount,
      confirmationRate: pct(confirmedCount, totalOrders),
      shippedCount,
      deliveredCount,
      deliveryRate: pct(deliveredCount, shippedCount),
      returnedCount,
      rtoRate: pct(returnedCount, shippedCount),
    },
    queue: {
      pendingNew,
      readyToUpload,
      unprintedLabels,
    },
    onboarding: {
      completed: onboardingSteps.filter((s) => s.done).length,
      total: onboardingSteps.length,
      steps: onboardingSteps,
    },
    recentOrders,
  };
}

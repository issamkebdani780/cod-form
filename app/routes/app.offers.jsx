/* eslint-disable react/prop-types */
import { useEffect, useState } from "react";
import { useFetcher, useLoaderData, useRouteError } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import {
  getOfferSettings,
  saveOfferSettings,
  toPublicOffers,
} from "../models/offers.server";
import { publishOffers } from "../models/publish.server";
import {
  ensureDefaultTemplate,
  normalizeConfig,
} from "../models/template.server";
import {
  DEFAULT_QUANTITY_OFFERS,
  FR_QUANTITY_OFFERS,
  buildFormLayoutItems,
  computeQuantityOffer,
  computeUpsellPrice,
  moveOfferBlock,
  normalizePromoCode,
  resetOfferPositions,
} from "../lib/offers";
import { ConfirmModal } from "../components/ConfirmModal";
import {
  PCheckbox,
  PNumberField,
  PSelect,
  PSwitch,
  PTextArea,
  PTextField,
} from "../components/PolarisControls";

const FIELD_ADMIN_NAMES = {
  name: "Full name",
  phone: "Phone number",
  wilaya: "Wilaya (Province)",
  commune: "Commune (Municipality)",
  delivery: "Shipping method",
  variant: "Product variant",
  quantity: "Quantity",
};

const OFFER_META = {
  quantityOffers: {
    title: "Quantity Breaks",
    tab: "quantity",
    desc: "Volume bundle discount cards",
  },
  upsell: {
    title: "1-Click Upsell",
    tab: "upsell",
    desc: "In-form order bump offer card",
  },
  promos: {
    title: "Promo Code",
    tab: "promos",
    desc: "Discount code input & apply button",
  },
};

function fieldDisplayLabel(field) {
  const builtin = FIELD_ADMIN_NAMES[field.id];
  if (builtin) {
    return field.label && field.label !== builtin
      ? `${builtin} (${field.label})`
      : builtin;
  }
  return field.label?.trim() || "Custom field";
}

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const [offers, templateRow, catalogResp] = await Promise.all([
    getOfferSettings(session.shop),
    ensureDefaultTemplate(session.shop),
    admin.graphql(
      `#graphql
      query CodOfferCatalog {
        shop {
          currencyCode
        }
        products(first: 50, sortKey: UPDATED_AT, reverse: true) {
          nodes {
            id
            title
            featuredImage {
              url(transform: { maxWidth: 160 })
            }
            variants(first: 10) {
              nodes {
                id
                title
                price
                availableForSale
              }
            }
          }
        }
      }`,
    ),
  ]);

  const templateConfig = normalizeConfig(JSON.parse(templateRow.config));
  const formMeta = {
    language: templateConfig.language || "ar",
    title: templateConfig.title || "أكمل طلبك الآن",
    buttonText: templateConfig.button?.text || "اطلب الآن",
    summaryEnabled: templateConfig.summary?.enabled !== false,
    elements: (templateConfig.elements || []).map((e) => ({
      id: e.id,
      type: e.type,
      label: e.label || "",
      placeholder: e.placeholder || "",
      visible: Boolean(e.visible),
      required: Boolean(e.required),
    })),
  };

  const json = await catalogResp.json();
  const currencyCode = json.data?.shop?.currencyCode || "DZD";
  const products = (json.data?.products?.nodes || []).flatMap((p) =>
    (p.variants?.nodes || [])
      .filter((v) => v.availableForSale)
      .map((v) => ({
        productId: p.id,
        variantId: v.id,
        productTitle: p.title,
        variantTitle: v.title === "Default Title" ? "" : v.title,
        label:
          v.title === "Default Title"
            ? `${p.title} (${Number(v.price)} ${currencyCode})`
            : `${p.title} — ${v.title} (${Number(v.price)} ${currencyCode})`,
        price: Math.round(Number(v.price) || 0),
        imageUrl: p.featuredImage?.url || "",
      })),
  );

  return { offers, products, currencyCode, formMeta };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const form = await request.formData();
  let payload;
  try {
    payload = JSON.parse(String(form.get("payload") || "{}"));
  } catch {
    return { ok: false, error: "Invalid offers payload." };
  }

  if (payload?.upsell?.enabled && !payload?.upsell?.variantId) {
    return {
      ok: false,
      error: "Choose an upsell product from your store before enabling 1-Click Upsell.",
    };
  }

  const saved = await saveOfferSettings(session.shop, payload);
  try {
    await publishOffers(admin, toPublicOffers(saved));
  } catch (error) {
    console.error("Publishing offers failed:", error);
    return {
      ok: true,
      saved,
      warning: `Saved, but publishing to storefront failed: ${error.message}`,
    };
  }
  return {
    ok: true,
    saved,
    message: "Smart offers & upsells saved & published!",
  };
};

function OffersLivePreview({ offers, currencyCode, formMeta }) {
  const defaultQty =
    offers.quantityOffers.tiers.find((t) => t.isDefault)?.quantity ||
    offers.quantityOffers.tiers[0]?.quantity ||
    1;
  const [selectedQty, setSelectedQty] = useState(defaultQty);
  const [bumpOn, setBumpOn] = useState(Boolean(offers.upsell.preselected));

  useEffect(() => {
    setBumpOn(Boolean(offers.upsell.preselected));
  }, [offers.upsell.preselected]);

  useEffect(() => {
    const exists = offers.quantityOffers.tiers.some(
      (t) => t.quantity === selectedQty,
    );
    if (!exists) setSelectedQty(defaultQty);
  }, [offers.quantityOffers.tiers, selectedQty, defaultQty]);

  const sampleUnit = 3500;
  const tierCalc = offers.quantityOffers.enabled
    ? computeQuantityOffer({
        unitPrice: sampleUnit,
        quantity: selectedQty,
        quantityOffers: offers.quantityOffers,
      })
    : { gross: sampleUnit, discount: 0, net: sampleUnit, freeShipping: false };
  const upsellPricing = computeUpsellPrice({
    originalPrice: offers.upsell.originalPrice || 1500,
    discountType: offers.upsell.discountType,
    discountValue: offers.upsell.discountValue,
  });
  const shippingSample = tierCalc.freeShipping ? 0 : 600;
  const totalSample =
    tierCalc.net +
    (offers.upsell.enabled && bumpOn ? upsellPricing.finalPrice : 0) +
    shippingSample;

  const dir = formMeta?.language === "ar" ? "rtl" : "ltr";
  const isAr = formMeta?.language === "ar";
  const layoutItems = buildFormLayoutItems(formMeta?.elements || [], offers);
  const hasAnyOffer =
    offers.quantityOffers.enabled ||
    offers.upsell.enabled ||
    offers.promos.enabled;

  const renderQuantityBlock = () => (
    <div key="offer-quantityOffers">
      <div
        style={{
          fontWeight: 700,
          fontSize: 13,
          marginBottom: 8,
          color: "#111827",
        }}
      >
        {offers.quantityOffers.heading}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {offers.quantityOffers.tiers.map((tier) => {
          const calc = computeQuantityOffer({
            unitPrice: sampleUnit,
            quantity: tier.quantity,
            quantityOffers: { enabled: true, tiers: [tier] },
          });
          const active = selectedQty === tier.quantity;
          return (
            <div
              key={tier.id}
              onClick={() => setSelectedQty(tier.quantity)}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "Enter") setSelectedQty(tier.quantity);
              }}
              style={{
                position: "relative",
                padding: "10px 12px",
                borderRadius: 10,
                background: active ? "#ecfdf5" : "#ffffff",
                border: active ? "2px solid #059669" : "1px solid #d1d5db",
                cursor: "pointer",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 10,
              }}
            >
              {tier.badge && (
                <span
                  style={{
                    position: "absolute",
                    top: -9,
                    left: 12,
                    padding: "2px 8px",
                    borderRadius: 999,
                    background: "#059669",
                    color: "#fff",
                    fontSize: 10,
                    fontWeight: 700,
                  }}
                >
                  {tier.badge}
                </span>
              )}
              <div>
                <div
                  style={{
                    fontWeight: 700,
                    fontSize: 12,
                    color: "#111827",
                  }}
                >
                  {tier.title}
                </div>
                {tier.subtitle && (
                  <div style={{ fontSize: 11, color: "#6b7280" }}>
                    {tier.subtitle}
                  </div>
                )}
                {tier.freeShipping && (
                  <span
                    style={{
                      display: "inline-block",
                      marginTop: 4,
                      padding: "1px 7px",
                      borderRadius: 999,
                      background: "#d1fae5",
                      color: "#065f46",
                      fontSize: 10,
                      fontWeight: 700,
                    }}
                  >
                    {isAr ? "توصيل مجاني ✓" : "Free shipping ✓"}
                  </span>
                )}
              </div>
              <div style={{ textAlign: "left" }} dir="ltr">
                <strong style={{ fontSize: 13, color: "#059669" }}>
                  {calc.net.toLocaleString()} {currencyCode}
                </strong>
                {calc.discount > 0 && (
                  <div
                    style={{
                      fontSize: 10,
                      color: "#9ca3af",
                      textDecoration: "line-through",
                    }}
                  >
                    {calc.gross.toLocaleString()} {currencyCode}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );

  const renderUpsellBlock = () => (
    <div
      key="offer-upsell"
      onClick={() => setBumpOn((b) => !b)}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "Enter") setBumpOn((b) => !b);
      }}
      style={{
        borderRadius: 12,
        border: bumpOn ? "2px solid #059669" : "2px dashed #f59e0b",
        background: "#ffffff",
        overflow: "hidden",
        cursor: "pointer",
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 8,
          padding: "8px 12px",
          background: bumpOn ? "#ecfdf5" : "#fffbeb",
          borderBottom: bumpOn ? "1px solid #a7f3d0" : "1px dashed #fcd34d",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <input type="checkbox" checked={bumpOn} readOnly />
          <strong style={{ fontSize: 12, color: "#111827" }}>
            {offers.upsell.heading}
          </strong>
        </div>
        {offers.upsell.badge && (
          <span
            style={{
              padding: "2px 8px",
              borderRadius: 999,
              background: "#f59e0b",
              color: "#fff",
              fontSize: 10,
              fontWeight: 700,
              flexShrink: 0,
            }}
          >
            {offers.upsell.badge}
          </span>
        )}
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "10px 12px",
        }}
      >
        {offers.upsell.imageUrl ? (
          <img
            src={offers.upsell.imageUrl}
            alt=""
            style={{
              width: 44,
              height: 44,
              borderRadius: 8,
              objectFit: "cover",
              flexShrink: 0,
            }}
          />
        ) : (
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 8,
              background: "#f3f4f6",
              border: "1px solid #e5e7eb",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 11,
              color: "#6b7280",
              flexShrink: 0,
            }}
          >
            IMG
          </div>
        )}
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontWeight: 700, fontSize: 12, color: "#111827" }}>
            {offers.upsell.productTitle || "Select an upsell product"}
          </div>
          <div style={{ fontSize: 11, color: "#6b7280" }}>
            {offers.upsell.description}
          </div>
        </div>
        <div style={{ textAlign: "left", flexShrink: 0 }} dir="ltr">
          <strong style={{ fontSize: 12, color: "#059669" }}>
            +{upsellPricing.finalPrice.toLocaleString()} {currencyCode}
          </strong>
          {upsellPricing.discount > 0 && (
            <div
              style={{
                fontSize: 10,
                color: "#9ca3af",
                textDecoration: "line-through",
              }}
            >
              {upsellPricing.originalPrice.toLocaleString()} {currencyCode}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  const renderPromoBlock = () => (
    <div key="offer-promos" style={{ display: "flex", gap: 8 }}>
      <input
        readOnly
        placeholder={offers.promos.placeholder}
        style={{
          flex: 1,
          minWidth: 0,
          padding: "8px 10px",
          borderRadius: 8,
          border: "1px solid #d1d5db",
          background: "#fff",
          fontSize: 12,
        }}
      />
      <span
        style={{
          padding: "8px 12px",
          borderRadius: 8,
          background: "#111827",
          color: "#fff",
          fontSize: 12,
          fontWeight: 600,
          flexShrink: 0,
        }}
      >
        {isAr ? "تطبيق" : "Apply"}
      </span>
    </div>
  );

  return (
    <s-section heading="Live form placement preview">
      <div
        dir={dir}
        style={{
          background: "#ffffff",
          border: "1px solid #e5e7eb",
          borderRadius: 14,
          padding: 14,
          display: "flex",
          flexDirection: "column",
          gap: 10,
          fontFamily: '"Cairo", system-ui, -apple-system, sans-serif',
        }}
      >
        <div style={{ textAlign: "center", paddingBottom: 4 }}>
          <div style={{ fontWeight: 700, fontSize: 15, color: "#111827" }}>
            {formMeta?.title || "أكمل طلبك الآن"}
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            padding: "8px 10px",
            borderRadius: 10,
            background: "#f9fafb",
            border: "1px solid #e5e7eb",
            fontSize: 12,
          }}
        >
          <span style={{ fontWeight: 600, color: "#111827" }}>
            {isAr ? "منتج تجريبي" : "Sample product"}
          </span>
          <strong dir="ltr" style={{ color: "#059669" }}>
            {sampleUnit.toLocaleString()} {currencyCode}
          </strong>
        </div>

        {!hasAnyOffer && (
          <div
            style={{
              textAlign: "center",
              padding: "10px 12px",
              borderRadius: 8,
              background: "#f9fafb",
              border: "1px dashed #d1d5db",
              color: "#6b7280",
              fontSize: 12,
            }}
          >
            Enable Quantity Breaks, 1-Click Upsell, or Promo Codes on the left
            to preview them inside your form.
          </div>
        )}

        {layoutItems.map((item) => {
          if (item.kind === "offer") {
            if (item.key === "quantityOffers" && offers.quantityOffers.enabled) {
              return renderQuantityBlock();
            }
            if (item.key === "upsell" && offers.upsell.enabled) {
              return renderUpsellBlock();
            }
            if (item.key === "promos" && offers.promos.enabled) {
              return renderPromoBlock();
            }
            return null;
          }

          if (item.kind === "field") {
            return (
              <div
                key={`field-${item.id}`}
                style={{
                  display: "flex",
                  flexDirection: "column",
                  gap: 3,
                  opacity: 0.72,
                }}
              >
                <div
                  style={{
                    fontSize: 11,
                    fontWeight: 600,
                    color: "#374151",
                  }}
                >
                  {item.label}
                </div>
                <div
                  style={{
                    height: 30,
                    borderRadius: 8,
                    border: "1px solid #e5e7eb",
                    background: "#f9fafb",
                    padding: "0 10px",
                    display: "flex",
                    alignItems: "center",
                    fontSize: 11,
                    color: "#9ca3af",
                  }}
                >
                  {item.type === "delivery"
                    ? isAr
                      ? "توصيل للمنزل / المكتب"
                      : "Home / Stop desk"
                    : item.type === "variant"
                      ? "S / M / L"
                      : item.label}
                </div>
              </div>
            );
          }

          if (item.kind === "anchor" && item.id === "summary") {
            if (formMeta?.summaryEnabled === false) return null;
            return (
              <div
                key="anchor-summary"
                style={{
                  padding: "10px 12px",
                  borderRadius: 10,
                  background: "#f9fafb",
                  border: "1px solid #e5e7eb",
                  display: "flex",
                  flexDirection: "column",
                  gap: 5,
                  fontSize: 12,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    color: "#6b7280",
                  }}
                >
                  <span>{isAr ? "التوصيل" : "Shipping"}</span>
                  <span dir="ltr">
                    {shippingSample === 0
                      ? isAr
                        ? "مجاني"
                        : "Free"
                      : `${shippingSample.toLocaleString()} ${currencyCode}`}
                  </span>
                </div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontWeight: 700,
                    color: "#111827",
                    borderTop: "1px solid #e5e7eb",
                    paddingTop: 5,
                  }}
                >
                  <span>{isAr ? "المجموع الكلي" : "Total"}</span>
                  <span dir="ltr" style={{ color: "#059669" }}>
                    {totalSample.toLocaleString()} {currencyCode}
                  </span>
                </div>
              </div>
            );
          }

          return null;
        })}

        <div
          style={{
            padding: "10px 14px",
            borderRadius: 10,
            background: "#059669",
            color: "#ffffff",
            fontWeight: 700,
            fontSize: 13,
            textAlign: "center",
          }}
        >
          {formMeta?.buttonText || "اطلب الآن"}
        </div>
      </div>
    </s-section>
  );
}

export default function OffersPage() {
  const {
    offers: initialOffers,
    products,
    currencyCode,
    formMeta,
  } = useLoaderData();
  const fetcher = useFetcher();
  const shopify = useAppBridge();

  const [tab, setTab] = useState("quantity");
  const [offers, setOffers] = useState(initialOffers);
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    JSON.stringify(initialOffers),
  );
  const [confirmResetPos, setConfirmResetPos] = useState(false);

  const formElements = formMeta?.elements || [];
  const layoutItems = buildFormLayoutItems(formElements, offers);

  // Promo creator draft
  const [newPromo, setNewPromo] = useState({
    code: "",
    type: "percent",
    value: "10",
    minSubtotal: "0",
  });

  const current = JSON.stringify(offers);
  const hasDraftPromo = Boolean(normalizePromoCode(newPromo.code));
  const dirty = current !== savedSnapshot || hasDraftPromo;
  const saving = fetcher.state !== "idle";
  const saveBarId = "offers-save-bar";

  useEffect(() => {
    const data = fetcher.data;
    if (!data) return;
    if (data.ok) {
      if (data.saved) {
        setOffers(data.saved);
        setSavedSnapshot(JSON.stringify(data.saved));
      } else {
        setSavedSnapshot(current);
      }
      shopify.toast.show(data.message || "Offers saved");
    } else if (data.error) {
      shopify.toast.show(data.error, { isError: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetcher.data, shopify]);

  useEffect(() => {
    const run = dirty
      ? shopify.saveBar.show(saveBarId)
      : shopify.saveBar.hide(saveBarId);
    Promise.resolve(run).catch(() => {});
  }, [dirty, shopify]);

  const save = () => {
    let payloadToSave = offers;
    // If the merchant typed a promo code and hit Save directly without pressing
    // "Add code", include it automatically so it is never lost.
    const pendingCode = normalizePromoCode(newPromo.code);
    if (
      pendingCode &&
      !offers.promos.codes.some((c) => c.code === pendingCode)
    ) {
      payloadToSave = {
        ...offers,
        promos: {
          ...offers.promos,
          enabled: true,
          codes: [
            ...offers.promos.codes,
            {
              code: pendingCode,
              type: newPromo.type,
              value:
                newPromo.type === "free_shipping"
                  ? 0
                  : Number(newPromo.value) || 0,
              minSubtotal: Number(newPromo.minSubtotal) || 0,
              enabled: true,
            },
          ],
        },
      };
      setOffers(payloadToSave);
      setNewPromo({ code: "", type: "percent", value: "10", minSubtotal: "0" });
    }
    fetcher.submit(
      { payload: JSON.stringify(payloadToSave) },
      { method: "POST" },
    );
  };

  const discard = () => {
    setOffers(JSON.parse(savedSnapshot));
    setNewPromo({ code: "", type: "percent", value: "10", minSubtotal: "0" });
  };

  const setQty = (patch) =>
    setOffers((o) => ({
      ...o,
      quantityOffers: { ...o.quantityOffers, ...patch },
    }));

  const updateTier = (idx, patch) =>
    setOffers((o) => {
      const tiers = o.quantityOffers.tiers.map((t, i) => {
        if (patch.isDefault === true) {
          return i === idx ? { ...t, ...patch } : { ...t, isDefault: false };
        }
        return i === idx ? { ...t, ...patch } : t;
      });
      return { ...o, quantityOffers: { ...o.quantityOffers, tiers } };
    });

  const addTier = () =>
    setOffers((o) => {
      const tiers = [...o.quantityOffers.tiers];
      if (tiers.length >= 5) return o;
      const maxQty = tiers.reduce(
        (m, t) => Math.max(m, Number(t.quantity) || 1),
        0,
      );
      const nextQty = maxQty + 1;
      tiers.push({
        id: `tier-${Date.now()}`,
        quantity: nextQty,
        title: `${nextQty} pieces — Save 20%`,
        subtitle: "",
        badge: "",
        discountType: "percent",
        discountValue: 20,
        freeShipping: false,
        isDefault: false,
      });
      return { ...o, quantityOffers: { ...o.quantityOffers, tiers } };
    });

  const removeTier = (idx) =>
    setOffers((o) => {
      if (o.quantityOffers.tiers.length <= 1) return o;
      const tiers = o.quantityOffers.tiers.filter((_, i) => i !== idx);
      return { ...o, quantityOffers: { ...o.quantityOffers, tiers } };
    });

  const setUpsell = (patch) =>
    setOffers((o) => ({ ...o, upsell: { ...o.upsell, ...patch } }));

  const setPromos = (patch) =>
    setOffers((o) => ({ ...o, promos: { ...o.promos, ...patch } }));

  const handleMoveOffer = (blockKey, delta) => {
    setOffers((o) => moveOfferBlock(formElements, o, blockKey, delta));
  };

  const handleToggleOffer = (blockKey, enabled) => {
    setOffers((o) => ({
      ...o,
      [blockKey]: { ...o[blockKey], enabled },
    }));
  };

  const handleResetPositions = () => {
    setOffers((o) => resetOfferPositions(o));
    setConfirmResetPos(false);
    shopify.toast.show("Offer positions reset to default");
  };

  const addPromo = () => {
    const code = normalizePromoCode(newPromo.code);
    if (!code) {
      shopify.toast.show("Enter a promo code (e.g. DZ10)", { isError: true });
      return;
    }
    if (offers.promos.codes.some((c) => c.code === code)) {
      shopify.toast.show("This code already exists.", { isError: true });
      return;
    }
    setPromos({
      enabled: true,
      codes: [
        ...offers.promos.codes,
        {
          code,
          type: newPromo.type,
          value:
            newPromo.type === "free_shipping" ? 0 : Number(newPromo.value) || 0,
          minSubtotal: Number(newPromo.minSubtotal) || 0,
          enabled: true,
        },
      ],
    });
    setNewPromo({ code: "", type: "percent", value: "10", minSubtotal: "0" });
  };

  return (
    <s-page heading="Smart Offers & Upsells" inlineSize="large">
      <ui-save-bar id={saveBarId}>
        <button variant="primary" onClick={save}>
          Save &amp; Publish
        </button>
        <button onClick={discard}>Discard</button>
      </ui-save-bar>

      <s-button
        slot="primary-action"
        variant="primary"
        loading={saving || undefined}
        disabled={saving || !dirty || undefined}
        onClick={save}
      >
        Save &amp; Publish
      </s-button>

      {fetcher.data && !fetcher.data.ok && fetcher.data.error && (
        <s-section>
          <s-banner tone="critical">{fetcher.data.error}</s-banner>
        </s-section>
      )}
      {fetcher.data?.warning && (
        <s-section>
          <s-banner tone="warning">{fetcher.data.warning}</s-banner>
        </s-section>
      )}

      <s-grid
        gridTemplateColumns="minmax(360px, 1.25fr) minmax(320px, 0.85fr)"
        gap="base"
        alignItems="start"
      >
        <s-stack direction="block" gap="base">
          <s-section>
            <s-stack direction="inline" gap="small-200">
              <s-button
                variant={tab === "quantity" ? "primary" : "secondary"}
                onClick={() => setTab("quantity")}
              >
                Quantity Breaks {offers.quantityOffers.enabled ? "●" : ""}
              </s-button>
              <s-button
                variant={tab === "upsell" ? "primary" : "secondary"}
                onClick={() => setTab("upsell")}
              >
                1-Click Upsell {offers.upsell.enabled ? "●" : ""}
              </s-button>
              <s-button
                variant={tab === "promos" ? "primary" : "secondary"}
                onClick={() => setTab("promos")}
              >
                Promo Codes ({offers.promos.codes.length})
              </s-button>
              <s-button
                variant={tab === "position" ? "primary" : "secondary"}
                onClick={() => setTab("position")}
              >
                Form Position
              </s-button>
            </s-stack>
          </s-section>

          {tab === "quantity" && (
            <s-section heading="Quantity Breaks (Smart Bundles)">
              <s-stack direction="block" gap="base">
                <PSwitch
                  label="Enable quantity break cards inside COD form"
                  checked={offers.quantityOffers.enabled}
                  onChange={(checked) => setQty({ enabled: checked })}
                />

                <s-stack direction="inline" gap="small">
                  <s-button
                    variant="secondary"
                    onClick={() =>
                      setQty({
                        ...DEFAULT_QUANTITY_OFFERS,
                        position: offers.quantityOffers.position,
                        order: offers.quantityOffers.order,
                        enabled: true,
                      })
                    }
                  >
                    Load Arabic DZ preset (1x / 2x -15% / 3x -25% + Free Ship)
                  </s-button>
                  <s-button
                    variant="secondary"
                    onClick={() =>
                      setQty({
                        ...FR_QUANTITY_OFFERS,
                        position: offers.quantityOffers.position,
                        order: offers.quantityOffers.order,
                      })
                    }
                  >
                    Load French preset
                  </s-button>
                </s-stack>

                <PTextField
                  label="Section heading"
                  value={offers.quantityOffers.heading}
                  onChange={(val) => setQty({ heading: val })}
                />

                <s-stack direction="block" gap="small">
                  {offers.quantityOffers.tiers.map((tier, idx) => (
                    <s-box
                      key={tier.id}
                      padding="base"
                      border="base"
                      borderRadius="base"
                      background="subdued"
                    >
                      <s-stack direction="block" gap="small">
                        <s-stack
                          direction="inline"
                          justifyContent="space-between"
                          alignItems="center"
                        >
                          <s-stack
                            direction="inline"
                            gap="small"
                            alignItems="center"
                          >
                            <s-badge tone="info">Tier {idx + 1}</s-badge>
                            {tier.isDefault && (
                              <s-badge tone="success">Pre-selected</s-badge>
                            )}
                            {tier.freeShipping && (
                              <s-badge tone="success">Free shipping</s-badge>
                            )}
                          </s-stack>
                          {offers.quantityOffers.tiers.length > 1 && (
                            <s-button
                              variant="tertiary"
                              tone="critical"
                              onClick={() => removeTier(idx)}
                            >
                              Remove
                            </s-button>
                          )}
                        </s-stack>

                        <s-grid
                          gridTemplateColumns="repeat(auto-fit, minmax(150px, 1fr))"
                          gap="small"
                        >
                          <PNumberField
                            label="Quantity"
                            value={String(tier.quantity)}
                            min={1}
                            max={50}
                            onChange={(val) =>
                              updateTier(idx, { quantity: Number(val) || 1 })
                            }
                          />
                          <PTextField
                            label="Title"
                            value={tier.title}
                            onChange={(val) => updateTier(idx, { title: val })}
                          />
                          <PTextField
                            label="Badge (optional)"
                            placeholder="الأكثر طلباً"
                            value={tier.badge}
                            onChange={(val) => updateTier(idx, { badge: val })}
                          />
                        </s-grid>

                        <s-grid
                          gridTemplateColumns="repeat(auto-fit, minmax(150px, 1fr))"
                          gap="small"
                        >
                          <PSelect
                            label="Discount type"
                            value={tier.discountType}
                            onChange={(val) =>
                              updateTier(idx, { discountType: val })
                            }
                          >
                            <s-option value="percent">Percentage (%)</s-option>
                            <s-option value="fixed">
                              Fixed amount ({currencyCode})
                            </s-option>
                          </PSelect>
                          <PNumberField
                            label={
                              tier.discountType === "fixed"
                                ? `Discount (${currencyCode})`
                                : "Discount (%)"
                            }
                            value={String(tier.discountValue)}
                            min={0}
                            max={tier.discountType === "fixed" ? 100000 : 90}
                            onChange={(val) =>
                              updateTier(idx, {
                                discountValue: Number(val) || 0,
                              })
                            }
                          />
                          <PTextField
                            label="Subtitle (optional)"
                            value={tier.subtitle}
                            onChange={(val) =>
                              updateTier(idx, { subtitle: val })
                            }
                          />
                        </s-grid>

                        <s-stack direction="inline" gap="base">
                          <PCheckbox
                            label="Unlock Free Shipping"
                            checked={tier.freeShipping}
                            onChange={(checked) =>
                              updateTier(idx, { freeShipping: checked })
                            }
                          />
                          <PCheckbox
                            label="Pre-select by default"
                            checked={tier.isDefault}
                            onChange={(checked) =>
                              updateTier(idx, { isDefault: checked })
                            }
                          />
                        </s-stack>
                      </s-stack>
                    </s-box>
                  ))}
                </s-stack>

                {offers.quantityOffers.tiers.length < 5 && (
                  <div>
                    <s-button variant="secondary" onClick={addTier}>
                      + Add bundle tier
                    </s-button>
                  </div>
                )}
              </s-stack>
            </s-section>
          )}

          {tab === "upsell" && (
            <s-section heading="1-Click In-Form Order Bump (Upsell)">
              <s-stack direction="block" gap="base">
                <PSwitch
                  label="Enable 1-click upsell offer inside COD form"
                  checked={offers.upsell.enabled}
                  onChange={(checked) => setUpsell({ enabled: checked })}
                />

                {products.length === 0 ? (
                  <s-banner tone="warning">
                    No active in-stock products found in your Shopify catalog.
                    Add a product in Shopify first to use it as an upsell.
                  </s-banner>
                ) : (
                  <PSelect
                    label="Upsell product / variant"
                    value={offers.upsell.variantId}
                    onChange={(val) => {
                      const picked = products.find((p) => p.variantId === val);
                      if (!picked) {
                        setUpsell({ variantId: "", productId: "" });
                        return;
                      }
                      setUpsell({
                        productId: picked.productId,
                        variantId: picked.variantId,
                        productTitle: picked.productTitle,
                        variantTitle: picked.variantTitle,
                        imageUrl: picked.imageUrl,
                        originalPrice: picked.price,
                      });
                    }}
                  >
                    <s-option value="">Choose a product from your store</s-option>
                    {products.map((p) => (
                      <s-option key={p.variantId} value={p.variantId}>
                        {p.label}
                      </s-option>
                    ))}
                  </PSelect>
                )}

                <s-grid
                  gridTemplateColumns="repeat(auto-fit, minmax(200px, 1fr))"
                  gap="base"
                >
                  <PTextField
                    label="Offer headline"
                    value={offers.upsell.heading}
                    onChange={(val) => setUpsell({ heading: val })}
                  />
                  <PTextField
                    label="Highlight badge"
                    value={offers.upsell.badge}
                    onChange={(val) => setUpsell({ badge: val })}
                  />
                </s-grid>

                <PTextArea
                  label="Offer description"
                  rows={2}
                  value={offers.upsell.description}
                  onChange={(val) => setUpsell({ description: val })}
                />

                <s-grid
                  gridTemplateColumns="repeat(auto-fit, minmax(180px, 1fr))"
                  gap="base"
                >
                  <PSelect
                    label="Upsell discount type"
                    value={offers.upsell.discountType}
                    onChange={(val) => setUpsell({ discountType: val })}
                  >
                    <s-option value="percent">Percentage (%)</s-option>
                    <s-option value="fixed">
                      Fixed amount ({currencyCode})
                    </s-option>
                  </PSelect>
                  <PNumberField
                    label={
                      offers.upsell.discountType === "fixed"
                        ? `Discount (${currencyCode})`
                        : "Discount (%)"
                    }
                    value={String(offers.upsell.discountValue)}
                    min={0}
                    max={offers.upsell.discountType === "fixed" ? 100000 : 95}
                    onChange={(val) =>
                      setUpsell({ discountValue: Number(val) || 0 })
                    }
                  />
                </s-grid>

                <PCheckbox
                  label="Pre-tick the upsell by default (customers can uncheck)"
                  checked={offers.upsell.preselected}
                  onChange={(checked) => setUpsell({ preselected: checked })}
                />
              </s-stack>
            </s-section>
          )}

          {tab === "promos" && (
            <s-section heading="COD Promo Codes">
              <s-stack direction="block" gap="base">
                <PSwitch
                  label="Show promo code field on COD form"
                  checked={offers.promos.enabled}
                  onChange={(checked) => setPromos({ enabled: checked })}
                />

                <PTextField
                  label="Input placeholder"
                  value={offers.promos.placeholder}
                  onChange={(val) => setPromos({ placeholder: val })}
                />

                <s-box
                  padding="base"
                  border="base"
                  borderRadius="base"
                  background="subdued"
                >
                  <s-grid
                    gridTemplateColumns="repeat(auto-fit, minmax(130px, 1fr))"
                    gap="small"
                    alignItems="end"
                  >
                    <PTextField
                      label="Code"
                      placeholder="DZ10"
                      value={newPromo.code}
                      onChange={(val) =>
                        setNewPromo({ ...newPromo, code: val })
                      }
                    />
                    <PSelect
                      label="Type"
                      value={newPromo.type}
                      onChange={(val) =>
                        setNewPromo({ ...newPromo, type: val })
                      }
                    >
                      <s-option value="percent">% Off</s-option>
                      <s-option value="fixed">Fixed {currencyCode}</s-option>
                      <s-option value="free_shipping">Free shipping</s-option>
                    </PSelect>
                    {newPromo.type !== "free_shipping" && (
                      <PNumberField
                        label="Value"
                        value={newPromo.value}
                        min={1}
                        onChange={(val) =>
                          setNewPromo({ ...newPromo, value: val })
                        }
                      />
                    )}
                    <PNumberField
                      label={`Min order (${currencyCode})`}
                      value={newPromo.minSubtotal}
                      min={0}
                      onChange={(val) =>
                        setNewPromo({ ...newPromo, minSubtotal: val })
                      }
                    />
                    <div>
                      <s-button variant="primary" onClick={addPromo}>
                        Add code
                      </s-button>
                    </div>
                  </s-grid>
                </s-box>

                {offers.promos.codes.length === 0 ? (
                  <s-empty-state heading="No promo codes yet">
                    <s-paragraph>
                      Create COD promo codes for influencers, WhatsApp recovery,
                      or seasonal campaigns (e.g. RAMADAN15 or FREESHIP).
                    </s-paragraph>
                  </s-empty-state>
                ) : (
                  <s-table>
                    <s-table-header-row slot="header">
                      <s-table-header>Code</s-table-header>
                      <s-table-header>Benefit</s-table-header>
                      <s-table-header>Min subtotal</s-table-header>
                      <s-table-header>Active</s-table-header>
                      <s-table-header>Action</s-table-header>
                    </s-table-header-row>
                    <s-table-body>
                      {offers.promos.codes.map((promo) => (
                        <s-table-row key={promo.code}>
                          <s-table-cell>
                            <s-badge tone="info">{promo.code}</s-badge>
                          </s-table-cell>
                          <s-table-cell>
                            {promo.type === "free_shipping"
                              ? "Free shipping"
                              : promo.type === "fixed"
                                ? `-${promo.value} ${currencyCode}`
                                : `-${promo.value}%`}
                          </s-table-cell>
                          <s-table-cell>
                            {promo.minSubtotal > 0
                              ? `${promo.minSubtotal} ${currencyCode}`
                              : "No minimum"}
                          </s-table-cell>
                          <s-table-cell>
                            <PSwitch
                              label="Active"
                              labelAccessibilityVisibility="exclusive"
                              checked={promo.enabled}
                              onChange={(checked) =>
                                setPromos({
                                  codes: offers.promos.codes.map((c) =>
                                    c.code === promo.code
                                      ? { ...c, enabled: checked }
                                      : c,
                                  ),
                                })
                              }
                            />
                          </s-table-cell>
                          <s-table-cell>
                            <s-button
                              variant="tertiary"
                              tone="critical"
                              onClick={() =>
                                setPromos({
                                  codes: offers.promos.codes.filter(
                                    (c) => c.code !== promo.code,
                                  ),
                                })
                              }
                            >
                              Delete
                            </s-button>
                          </s-table-cell>
                        </s-table-row>
                      ))}
                    </s-table-body>
                  </s-table>
                )}
              </s-stack>
            </s-section>
          )}

          {tab === "position" && (
            <s-section heading="Form field & offer order">
              <s-stack direction="block" gap="base">
                <s-stack
                  direction="inline"
                  justifyContent="space-between"
                  alignItems="center"
                  gap="small"
                >
                  <s-text tone="subdued">
                    Use ↑ and ↓ to move Quantity Breaks, 1-Click Upsell, and
                    Promo Code anywhere inside your COD form.
                  </s-text>
                  <s-button
                    variant="secondary"
                    onClick={() => setConfirmResetPos(true)}
                  >
                    Reset positions
                  </s-button>
                </s-stack>

                <s-stack direction="block" gap="small-200">
                  <s-box
                    padding="small-200"
                    border="base"
                    borderRadius="base"
                    background="subdued"
                  >
                    <s-stack
                      direction="inline"
                      justifyContent="space-between"
                      alignItems="center"
                    >
                      <s-text tone="subdued" fontWeight="semibold">
                        Product summary header
                      </s-text>
                      <s-badge tone="neutral">Top fixed</s-badge>
                    </s-stack>
                  </s-box>

                  {layoutItems.map((item, idx) => {
                    if (item.kind === "offer") {
                      const meta = OFFER_META[item.key];
                      const active = Boolean(offers[item.key]?.enabled);
                      return (
                        <s-box
                          key={`pos-offer-${item.key}`}
                          padding="small-100"
                          border="base"
                          borderRadius="base"
                          background={active ? "base" : "subdued"}
                        >
                          <s-stack
                            direction="inline"
                            alignItems="center"
                            justifyContent="space-between"
                            gap="small"
                          >
                            <s-stack
                              direction="inline"
                              alignItems="center"
                              gap="small"
                            >
                              <s-text fontWeight="bold">{meta.title}</s-text>
                              <s-badge tone={active ? "success" : "neutral"}>
                                {active ? "Visible" : "Hidden"}
                              </s-badge>
                              <s-button
                                variant="tertiary"
                                onClick={() => setTab(meta.tab)}
                              >
                                Edit
                              </s-button>
                            </s-stack>

                            <s-stack
                              direction="inline"
                              alignItems="center"
                              gap="small-200"
                            >
                              <PSwitch
                                label={`Enable ${meta.title}`}
                                labelAccessibilityVisibility="exclusive"
                                checked={active}
                                onChange={(checked) =>
                                  handleToggleOffer(item.key, checked)
                                }
                              />
                              <s-button
                                variant="tertiary"
                                disabled={idx === 0 || undefined}
                                onClick={() => handleMoveOffer(item.key, -1)}
                              >
                                ↑
                              </s-button>
                              <s-button
                                variant="tertiary"
                                disabled={
                                  idx === layoutItems.length - 1 || undefined
                                }
                                onClick={() => handleMoveOffer(item.key, 1)}
                              >
                                ↓
                              </s-button>
                            </s-stack>
                          </s-stack>
                        </s-box>
                      );
                    }

                    if (item.kind === "field") {
                      return (
                        <s-box
                          key={`pos-field-${item.id}`}
                          padding="small-200"
                          border="base"
                          borderRadius="base"
                          background="subdued"
                        >
                          <s-stack
                            direction="inline"
                            justifyContent="space-between"
                            alignItems="center"
                            gap="small"
                          >
                            <s-text tone="subdued">
                              {fieldDisplayLabel(item)}
                            </s-text>
                            <s-badge tone="neutral">Form field</s-badge>
                          </s-stack>
                        </s-box>
                      );
                    }

                    return (
                      <s-box
                        key={`pos-anchor-${item.id}`}
                        padding="small-200"
                        border="base"
                        borderRadius="base"
                        background="subdued"
                      >
                        <s-stack
                          direction="inline"
                          justifyContent="space-between"
                          alignItems="center"
                          gap="small"
                        >
                          <s-text tone="subdued" fontWeight="semibold">
                            Order summary
                          </s-text>
                          <s-badge tone="neutral">Summary</s-badge>
                        </s-stack>
                      </s-box>
                    );
                  })}

                  <s-box
                    padding="small-200"
                    border="base"
                    borderRadius="base"
                    background="subdued"
                  >
                    <s-stack
                      direction="inline"
                      justifyContent="space-between"
                      alignItems="center"
                    >
                      <s-text tone="subdued" fontWeight="semibold">
                        Order submit button
                      </s-text>
                      <s-badge tone="neutral">Bottom fixed</s-badge>
                    </s-stack>
                  </s-box>
                </s-stack>

                <s-text tone="subdued" fontSize="small">
                  To reorder your form fields (Name, Phone, Wilaya, etc.), open
                  Form Builder.
                </s-text>
              </s-stack>
            </s-section>
          )}
        </s-stack>

        <div style={{ position: "sticky", top: 16 }}>
          <OffersLivePreview
            offers={offers}
            currencyCode={currencyCode}
            formMeta={formMeta}
          />
        </div>
      </s-grid>

      <ConfirmModal
        open={confirmResetPos}
        title="Reset offer positions?"
        message="Restore Quantity Breaks to the top of the form and 1-Click Upsell and Promo Code above the Order Summary?"
        confirmLabel="Reset positions"
        onConfirm={handleResetPositions}
        onCancel={() => setConfirmResetPos(false)}
      />
    </s-page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => boundary.headers(headersArgs);

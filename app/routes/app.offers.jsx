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
  DEFAULT_QUANTITY_OFFERS,
  FR_QUANTITY_OFFERS,
  computeQuantityOffer,
  computeUpsellPrice,
  normalizePromoCode,
} from "../lib/offers";
import {
  PCheckbox,
  PNumberField,
  PSelect,
  PSwitch,
  PTextArea,
  PTextField,
} from "../components/PolarisControls";

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const [offers, catalogResp] = await Promise.all([
    getOfferSettings(session.shop),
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

  return { offers, products, currencyCode };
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

function OffersLivePreview({ offers, currencyCode }) {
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
  const upsellPricing = computeUpsellPrice({
    originalPrice: offers.upsell.originalPrice || 1500,
    discountType: offers.upsell.discountType,
    discountValue: offers.upsell.discountValue,
  });

  return (
    <s-section heading="Live offers preview">
      <div
        dir="rtl"
        style={{
          background: "#f9fafb",
          border: "1px solid #e5e7eb",
          borderRadius: 12,
          padding: 16,
          display: "flex",
          flexDirection: "column",
          gap: 14,
          fontFamily: '"Cairo", system-ui, -apple-system, sans-serif',
        }}
      >
        {!offers.quantityOffers.enabled &&
          !offers.upsell.enabled &&
          !offers.promos.enabled && (
            <div
              style={{
                textAlign: "center",
                padding: 24,
                color: "#6b7280",
                fontSize: 13,
              }}
            >
              Enable Quantity Breaks, 1-Click Upsell, or Promo Codes on the left
              to preview them here.
            </div>
          )}

        {offers.quantityOffers.enabled && (
          <div>
            <div
              style={{
                fontWeight: 700,
                fontSize: 14,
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
                      padding: "11px 13px",
                      borderRadius: 10,
                      background: active ? "#ecfdf5" : "#ffffff",
                      border: active
                        ? "2px solid #059669"
                        : "1px solid #d1d5db",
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
                          fontSize: 13,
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
                          توصيل مجاني ✓
                        </span>
                      )}
                    </div>
                    <div style={{ textAlign: "left" }}>
                      <strong style={{ fontSize: 14, color: "#059669" }}>
                        {calc.net.toLocaleString()} {currencyCode}
                      </strong>
                      {calc.discount > 0 && (
                        <div
                          style={{
                            fontSize: 11,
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
        )}

        {offers.upsell.enabled && (
          <div
            onClick={() => setBumpOn((b) => !b)}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter") setBumpOn((b) => !b);
            }}
            style={{
              padding: 12,
              borderRadius: 12,
              border: bumpOn ? "2px solid #059669" : "2px dashed #f59e0b",
              background: bumpOn ? "#ecfdf5" : "#fffbeb",
              cursor: "pointer",
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                marginBottom: 8,
              }}
            >
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                <input type="checkbox" checked={bumpOn} readOnly />
                <strong style={{ fontSize: 13, color: "#111827" }}>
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
                  }}
                >
                  {offers.upsell.badge}
                </span>
              )}
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
              {offers.upsell.imageUrl ? (
                <img
                  src={offers.upsell.imageUrl}
                  alt=""
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 8,
                    objectFit: "cover",
                  }}
                />
              ) : (
                <div
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 8,
                    background: "#e5e7eb",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  🎁
                </div>
              )}
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>
                  {offers.upsell.productTitle || "Select an upsell product"}
                </div>
                <div style={{ fontSize: 11, color: "#6b7280" }}>
                  {offers.upsell.description}
                </div>
              </div>
              <div style={{ textAlign: "left" }}>
                <strong style={{ fontSize: 13, color: "#059669" }}>
                  +{upsellPricing.finalPrice.toLocaleString()} {currencyCode}
                </strong>
                {upsellPricing.discount > 0 && (
                  <div
                    style={{
                      fontSize: 11,
                      color: "#9ca3af",
                      textDecoration: "line-through",
                    }}
                  >
                    {upsellPricing.originalPrice.toLocaleString()}{" "}
                    {currencyCode}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {offers.promos.enabled && (
          <div style={{ display: "flex", gap: 8 }}>
            <input
              readOnly
              placeholder={offers.promos.placeholder}
              style={{
                flex: 1,
                padding: "9px 12px",
                borderRadius: 8,
                border: "1px solid #d1d5db",
                background: "#fff",
                fontSize: 13,
              }}
            />
            <span
              style={{
                padding: "9px 14px",
                borderRadius: 8,
                background: "#111827",
                color: "#fff",
                fontSize: 13,
                fontWeight: 600,
              }}
            >
              تطبيق
            </span>
          </div>
        )}
      </div>
    </s-section>
  );
}

export default function OffersPage() {
  const { offers: initialOffers, products, currencyCode } = useLoaderData();
  const fetcher = useFetcher();
  const shopify = useAppBridge();

  const [tab, setTab] = useState("quantity");
  const [offers, setOffers] = useState(initialOffers);
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    JSON.stringify(initialOffers),
  );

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
                        enabled: true,
                      })
                    }
                  >
                    Load Arabic DZ preset (1x / 2x -15% / 3x -25% + Free Ship)
                  </s-button>
                  <s-button
                    variant="secondary"
                    onClick={() => setQty({ ...FR_QUANTITY_OFFERS })}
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
                  label="Show 1-click upsell offer above submit button"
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
        </s-stack>

        <div style={{ position: "sticky", top: 16 }}>
          <OffersLivePreview offers={offers} currencyCode={currencyCode} />
        </div>
      </s-grid>
    </s-page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => boundary.headers(headersArgs);

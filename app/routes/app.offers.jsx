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
  withLiveUpsellPrice,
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
  moveOfferBlock,
  normalizePromoCode,
  resetOfferPositions,
} from "../lib/offers";
import { LiveFormPreview } from "../components/builder/LiveFormPreview";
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

  return { offers, products, currencyCode, templateConfig };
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

  try {
    payload = await withLiveUpsellPrice(admin, payload);
  } catch (error) {
    console.error("Reading the upsell price failed:", error);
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

export default function OffersPage() {
  const {
    offers: initialOffers,
    products,
    currencyCode,
    templateConfig,
  } = useLoaderData();
  const fetcher = useFetcher();
  const shopify = useAppBridge();

  const [tab, setTab] = useState("quantity");
  const [offers, setOffers] = useState(initialOffers);
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    JSON.stringify(initialOffers),
  );
  const [confirmResetPos, setConfirmResetPos] = useState(false);

  const formElements = templateConfig?.elements || [];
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
        gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 340px), 1fr))"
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
                          gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 150px), 1fr))"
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
                          gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 150px), 1fr))"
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
                  gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 200px), 1fr))"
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
                  gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 180px), 1fr))"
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
                    gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 130px), 1fr))"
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
                  <s-text color="subdued">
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
                      <s-text color="subdued" fontWeight="semibold">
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
                            <s-text color="subdued">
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
                          <s-text color="subdued" fontWeight="semibold">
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
                      <s-text color="subdued" fontWeight="semibold">
                        Order submit button
                      </s-text>
                      <s-badge tone="neutral">Bottom fixed</s-badge>
                    </s-stack>
                  </s-box>
                </s-stack>

                <s-text color="subdued" fontSize="small">
                  To reorder your form fields (Name, Phone, Wilaya, etc.), open
                  Form Builder.
                </s-text>
              </s-stack>
            </s-section>
          )}
        </s-stack>

        <div style={{ position: "sticky", top: 16 }}>
          <LiveFormPreview
            config={templateConfig}
            offers={offers}
            currencyCode={currencyCode}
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

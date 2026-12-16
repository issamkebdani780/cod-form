/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
import { useFetcher, useLoaderData, useRouteError } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { getSettings as getShippingSettings } from "../models/shipping.server";
import {
  getOfferSettings,
  offersPublishStatus,
  saveOfferSettings,
  toPublicOffers,
  withLiveUpsellPrice,
} from "../models/offers.server";
import { publishOffers, readPublishedOffers } from "../models/publish.server";
import {
  ensureDefaultTemplate,
  normalizeConfig,
} from "../models/template.server";
import {
  DEFAULT_QUANTITY_OFFERS,
  FR_QUANTITY_OFFERS,
  MAX_UPSELL_VARIANTS,
  buildFormLayoutItems,
  moveOfferBlock,
  normalizePromoCode,
  offersProblem,
  promoCodeProblem,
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
import { PageIntro, SectionHeader, Segmented } from "../components/ui";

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
  const [offers, templateRow, shopResp, published, delivery] =
    await Promise.all([
      getOfferSettings(session.shop),
      ensureDefaultTemplate(session.shop),
      admin.graphql(
        `#graphql
      query CodOfferShop {
        shop {
          currencyCode
        }
      }`,
      ),
      // undefined: Shopify could not be read
      readPublishedOffers(admin).catch(() => undefined),
      getShippingSettings(session.shop),
    ]);

  const templateConfig = normalizeConfig(JSON.parse(templateRow.config));
  const json = await shopResp.json();
  const currencyCode = json.data?.shop?.currencyCode || "DZD";
  const publishStatus =
    published === undefined
      ? "unknown"
      : offersPublishStatus(offers, published);

  return {
    offers,
    currencyCode,
    templateConfig,
    publishStatus,
    // the delivery methods offered, for the preview (null: not set up yet)
    deliveryMethods: delivery.exists ? delivery : null,
  };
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
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { ok: false, error: "Invalid offers payload." };
  }

  const problem = offersProblem(payload);
  if (problem) return { ok: false, error: problem };

  try {
    payload = await withLiveUpsellPrice(admin, payload);
  } catch (error) {
    console.error("Reading the upsell product failed:", error);
  }
  const saved = await saveOfferSettings(session.shop, payload);
  try {
    await publishOffers(admin, toPublicOffers(saved));
  } catch (error) {
    console.error("Publishing offers failed:", error);
    // the page reloads as "stale" and offers Save & Publish again
    return {
      ok: false,
      error: `Saved, but publishing to the storefront failed: ${error.message}`,
    };
  }
  return {
    ok: true,
    saved,
    message: "Smart offers & upsells saved & published!",
  };
};

// "39, 40, 41 · 4500 DZD" (a price range when the variants differ)
function upsellVariantsSummary(variants, currencyCode) {
  if (variants.length === 0) return "";
  const prices = variants.map((v) => v.price);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const titles = variants.map((v) => v.title).filter(Boolean);
  const shown = titles.slice(0, 6).join(", ");
  const more = titles.length > 6 ? ` +${titles.length - 6}` : "";
  return [
    titles.length > 1 ? `${titles.length} options: ${shown}${more}` : shown,
    min === max ? `${min} ${currencyCode}` : `${min}–${max} ${currencyCode}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

export default function OffersPage() {
  const {
    offers: initialOffers,
    currencyCode,
    templateConfig,
    publishStatus,
    deliveryMethods,
  } = useLoaderData();
  const fetcher = useFetcher();
  const shopify = useAppBridge();

  const [tab, setTab] = useState("quantity");
  const [offers, setOffers] = useState(initialOffers);
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    JSON.stringify(initialOffers),
  );
  // the offers sent by the save in progress
  const pendingSnapshot = useRef(null);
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
  // the storefront doesn't have the saved offers (e.g. a publish failed):
  // allow Save & Publish even without edits
  const needsPublish = publishStatus === "stale";
  const canSave = dirty || needsPublish;
  const saveBarId = "offers-save-bar";

  useEffect(() => {
    const data = fetcher.data;
    if (!data) return;
    if (data.ok) {
      const savedJson = JSON.stringify(data.saved);
      // take the server's version (live upsell price, cleaned values) unless
      // the merchant kept editing while it saved: those edits stay, unsaved
      setOffers((cur) =>
        JSON.stringify(cur) === pendingSnapshot.current ? data.saved : cur,
      );
      setSavedSnapshot(savedJson);
      shopify.toast.show(data.message || "Offers saved");
    } else if (data.error) {
      shopify.toast.show(data.error, { isError: true });
    }
  }, [fetcher.data, shopify]);

  useEffect(() => {
    const run = dirty
      ? shopify.saveBar.show(saveBarId)
      : shopify.saveBar.hide(saveBarId);
    Promise.resolve(run).catch(() => {});
  }, [dirty, shopify]);

  const save = () => {
    if (saving) return;
    // a code typed in the promo box but not added: never saved (nor promo
    // codes switched on) behind the merchant's back
    const pendingCode = normalizePromoCode(newPromo.code);
    if (pendingCode) {
      shopify.toast.show(
        `You typed the promo code ${pendingCode} but didn't add it. Click "Add code", or clear the box.`,
        { isError: true },
      );
      return;
    }
    const payloadToSave = offers;
    const problem = offersProblem(payloadToSave);
    if (problem) {
      shopify.toast.show(problem, { isError: true });
      return;
    }
    pendingSnapshot.current = JSON.stringify(payloadToSave);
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

  const upsellVariants = offers.upsell.variants || [];
  const setUpsell = (patch) =>
    setOffers((o) => ({ ...o, upsell: { ...o.upsell, ...patch } }));

  // Shopify's product picker: any product of the store, one or more of its
  // variants (the customer chooses among them in the form, the first one is
  // the default). Prices, titles, handle and images are re-read from Shopify
  // when saving.
  const pickUpsell = async () => {
    let selection;
    try {
      selection = await shopify.resourcePicker({
        type: "product",
        action: "select",
        multiple: false,
        filter: { variants: true, draft: false, archived: false },
        selectionIds: offers.upsell.productId
          ? [
              {
                id: offers.upsell.productId,
                ...(upsellVariants.length
                  ? { variants: upsellVariants.map((v) => ({ id: v.id })) }
                  : {}),
              },
            ]
          : [],
      });
    } catch (error) {
      shopify.toast.show(
        `Could not open the product picker: ${error.message}`,
        {
          isError: true,
        },
      );
      return;
    }
    if (!selection) return; // cancelled
    const product = selection[0];
    const variants = (product?.variants || [])
      .filter((v) => v?.id)
      .slice(0, MAX_UPSELL_VARIANTS)
      .map((v) => ({
        id: v.id,
        title: v.title && v.title !== "Default Title" ? v.title : "",
        price: Number(v.price) || 0,
        imageUrl: v.image?.originalSrc || "",
      }));
    if (!product?.id || variants.length === 0) return;
    if ((product.variants || []).length > MAX_UPSELL_VARIANTS) {
      shopify.toast.show(
        `Only the first ${MAX_UPSELL_VARIANTS} variants are offered.`,
      );
    }
    setUpsell({
      productId: product.id,
      variants,
      variantId: variants[0].id,
      productHandle: product.handle || "",
      productTitle: product.title || "",
      variantTitle: variants[0].title,
      imageUrl: product.images?.[0]?.originalSrc || variants[0].imageUrl || "",
      originalPrice: variants[0].price,
    });
  };

  const setPromos = (patch) =>
    setOffers((o) => ({ ...o, promos: { ...o.promos, ...patch } }));
  // the promo code list (a table on a computer, rows on a phone)
  const promoBenefit = (promo) =>
    promo.type === "free_shipping"
      ? "Free shipping"
      : promo.type === "fixed"
        ? `-${promo.value} ${currencyCode}`
        : `-${promo.value}%`;
  const promoMinimum = (promo) =>
    promo.minSubtotal > 0 ? `${promo.minSubtotal} ${currencyCode}` : "No minimum";
  const setPromoEnabled = (code, enabled) =>
    setPromos({
      codes: offers.promos.codes.map((c) => (c.code === code ? { ...c, enabled } : c)),
    });
  const deletePromo = (code) =>
    setPromos({ codes: offers.promos.codes.filter((c) => c.code !== code) });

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
    const problem = promoCodeProblem({
      code,
      type: newPromo.type,
      value: newPromo.value,
    });
    if (problem) {
      shopify.toast.show(problem, { isError: true });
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
        <button
          variant="primary"
          loading={saving ? "" : undefined}
          disabled={saving || undefined}
          onClick={save}
        >
          Save &amp; Publish
        </button>
        <button disabled={saving || undefined} onClick={discard}>
          Discard
        </button>
      </ui-save-bar>

      <s-section>
        <PageIntro title="Raise the value of every order">
          Bundle prices, a 1-click upsell and promo codes, right inside your COD
          form. Changes reach your storefront when you save them with
          Shopify&apos;s save bar.
        </PageIntro>
      </s-section>

      {needsPublish && (
        <s-section>
          <s-banner tone="warning" heading="Your storefront shows older offers">
            The last publish didn&apos;t reach your storefront. Publish again
            to update it.
            {/* the only save button left on the page: with no edit, Shopify's
                save bar is not shown */}
            <s-button
              slot="secondary-actions"
              loading={saving || undefined}
              disabled={saving || !canSave || undefined}
              onClick={save}
            >
              Save &amp; Publish
            </s-button>
          </s-banner>
        </s-section>
      )}
      {fetcher.data && !fetcher.data.ok && fetcher.data.error && (
        <s-section>
          <s-banner tone="critical">{fetcher.data.error}</s-banner>
        </s-section>
      )}

      <s-grid
        gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 340px), 1fr))"
        gap="base"
        alignItems="start"
      >
        <s-stack direction="block" gap="base">
          <s-section>
            <Segmented
              fill
              label="Offers"
              value={tab}
              onChange={setTab}
              options={[
                {
                  value: "quantity",
                  label: "Quantity Breaks",
                  count: offers.quantityOffers.enabled ? "On" : null,
                },
                {
                  value: "upsell",
                  label: "1-Click Upsell",
                  count: offers.upsell.enabled ? "On" : null,
                },
                {
                  value: "promos",
                  label: "Promo Codes",
                  count: offers.promos.codes.length,
                },
                { value: "position", label: "Form Position" },
              ]}
            />
          </s-section>

          {tab === "quantity" && (
            <s-section>
              <SectionHeader
                title="Quantity Breaks (Smart Bundles)"
                subtitle="Better prices when the customer buys more."
              />
              <s-stack direction="block" gap="base">
                <PSwitch
                  label="Enable quantity break cards inside COD form"
                  checked={offers.quantityOffers.enabled}
                  onChange={(checked) => setQty({ enabled: checked })}
                />

                <div className="ct-tile ct-tile--muted">
                  <div className="ct-tile__body">
                    <div className="ct-tile__title">Start from a preset</div>
                    <div className="ct-tile__sub">
                      Arabic DZ: 1x · 2x −15% · 3x −25% + free shipping
                    </div>
                    <div className="ct-tile__actions">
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
                        Load Arabic DZ preset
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
                    </div>
                  </div>
                </div>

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
                        <div className="ct-split">
                          <div className="ct-cluster">
                            <s-badge tone="info">Tier {idx + 1}</s-badge>
                            {tier.isDefault && (
                              <s-badge tone="success">Pre-selected</s-badge>
                            )}
                            {tier.freeShipping && (
                              <s-badge tone="success">Free shipping</s-badge>
                            )}
                          </div>
                          {offers.quantityOffers.tiers.length > 1 && (
                            <s-button
                              variant="tertiary"
                              tone="critical"
                              onClick={() => removeTier(idx)}
                            >
                              Remove
                            </s-button>
                          )}
                        </div>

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

                        <div className="ct-choices">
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
                        </div>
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
            <s-section>
              <SectionHeader
                title="1-Click In-Form Order Bump (Upsell)"
                subtitle="One more product, added with a single tick."
              />
              <s-stack direction="block" gap="base">
                <PSwitch
                  label="Enable 1-click upsell offer inside COD form"
                  checked={offers.upsell.enabled}
                  onChange={(checked) => setUpsell({ enabled: checked })}
                />

                <s-box
                  padding="small"
                  border="base"
                  borderRadius="base"
                  background="subdued"
                >
                  <s-stack
                    direction="inline"
                    alignItems="center"
                    justifyContent="space-between"
                    gap="small"
                  >
                    <s-stack direction="inline" alignItems="center" gap="small">
                      {offers.upsell.variantId && offers.upsell.imageUrl && (
                        <img
                          src={offers.upsell.imageUrl}
                          alt={offers.upsell.productTitle}
                          style={{
                            width: 44,
                            height: 44,
                            objectFit: "cover",
                            borderRadius: 8,
                            border: "1px solid #e3e3e3",
                          }}
                        />
                      )}
                      <s-stack direction="block" gap="small-500">
                        <s-text fontWeight="semibold">
                          {offers.upsell.variantId
                            ? offers.upsell.productTitle || "Selected product"
                            : "No upsell product chosen"}
                        </s-text>
                        {offers.upsell.variantId && (
                          <s-text color="subdued">
                            {upsellVariantsSummary(
                              upsellVariants,
                              currencyCode,
                            )}
                          </s-text>
                        )}
                      </s-stack>
                    </s-stack>
                    <s-stack direction="inline" gap="small-200">
                      <s-button variant="secondary" onClick={pickUpsell}>
                        {offers.upsell.variantId
                          ? "Change product"
                          : "Choose product"}
                      </s-button>
                      {offers.upsell.variantId && (
                        <s-button
                          variant="tertiary"
                          tone="critical"
                          onClick={() =>
                            setUpsell({
                              enabled: false,
                              productId: "",
                              variants: [],
                              variantId: "",
                              productHandle: "",
                              productTitle: "",
                              variantTitle: "",
                              imageUrl: "",
                              originalPrice: 0,
                            })
                          }
                        >
                          Remove
                        </s-button>
                      )}
                    </s-stack>
                  </s-stack>
                </s-box>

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
            <s-section>
              <SectionHeader
                title="COD Promo Codes"
                subtitle="Codes the customer types in the form."
              />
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
                  <>
                  <div className="ct-hide-phone">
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
                          <s-table-cell>{promoBenefit(promo)}</s-table-cell>
                          <s-table-cell>{promoMinimum(promo)}</s-table-cell>
                          <s-table-cell>
                            <PSwitch
                              label="Active"
                              labelAccessibilityVisibility="exclusive"
                              checked={promo.enabled}
                              onChange={(checked) => setPromoEnabled(promo.code, checked)}
                            />
                          </s-table-cell>
                          <s-table-cell>
                            <s-button
                              variant="tertiary"
                              tone="critical"
                              onClick={() => deletePromo(promo.code)}
                            >
                              Delete
                            </s-button>
                          </s-table-cell>
                        </s-table-row>
                      ))}
                    </s-table-body>
                  </s-table>
                  </div>

                  {/* phones: one row per code (Polaris folds its table into
                      stacked blocks) */}
                  <ul className="ct-show-phone ct-rows">
                    {offers.promos.codes.map((promo) => (
                      <li key={promo.code} className="ct-row">
                        <div className="ct-row__main">
                          <div className="ct-row__title">
                            <span className="ct-row__value">{promo.code}</span>
                            {!promo.enabled && <s-badge>Off</s-badge>}
                          </div>
                          <div className="ct-row__sub">
                            {promoBenefit(promo)} · {promoMinimum(promo)}
                          </div>
                        </div>
                        <PSwitch
                          label={`${promo.code} active`}
                          labelAccessibilityVisibility="exclusive"
                          checked={promo.enabled}
                          onChange={(checked) => setPromoEnabled(promo.code, checked)}
                        />
                        <s-button
                          variant="tertiary"
                          tone="critical"
                          accessibilityLabel={`Delete ${promo.code}`}
                          onClick={() => deletePromo(promo.code)}
                        >
                          Delete
                        </s-button>
                      </li>
                    ))}
                  </ul>
                  </>
                )}
              </s-stack>
            </s-section>
          )}

          {tab === "position" && (
            <s-section>
              <SectionHeader
                title="Form field &amp; offer order"
                subtitle="Where the offers sit in the form."
              />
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
            deliveryMethods={deliveryMethods}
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

/* eslint-disable react/prop-types */
import { useEffect, useState } from "react";
import { useFetcher } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import {
  PNumberField,
  PSelect,
  PTextArea,
  PTextField,
} from "../PolarisControls";
import { DELIVERY_TYPE_LABELS, formatMoney } from "../../lib/orders";
import { estimateEditedTotal, totalProblem } from "../../lib/orderEdit";
import {
  SHIPPING_ERROR_MESSAGES,
  parsePrice,
  shippingPriceFor,
} from "../../lib/shippingRules";

function PriceRow({ label, children }) {
  return (
    <div
      style={{
        display: "flex",
        justifyContent: "space-between",
        alignItems: "baseline",
        gap: 12,
      }}
    >
      <s-text color="subdued">{label}</s-text>
      <div style={{ textAlign: "end" }}>{children}</div>
    </div>
  );
}

// actionPath: the route whose action handles the changes ("" = this page)
// shippingSetup: the merchant's delivery prices (shippingSetupFor), to show
// the new delivery price when the address or the method changes
export function EditOrderModal({
  order,
  wilayas,
  shippingSetup = null,
  currencyCode = "DZD",
  onClose,
  actionPath = "",
}) {
  const fetcher = useFetcher();
  const optionsFetcher = useFetcher();
  const shopify = useAppBridge();

  const [form, setForm] = useState({
    customerName: order.customerName,
    phone: order.phone,
    wilayaCode: String(order.wilayaCode),
    commune: order.commune,
    address: order.address || order.commune,
    deliveryType: order.deliveryType,
    note: order.note,
    variantId: "",
    variantTitle: order.variantTitle,
    quantity: String(order.quantity || 1),
    // the upsell line's variant (when the order has one)
    upsellVariantId: "",
    upsellVariantTitle: "",
  });
  // the total typed by the merchant; null: follow the calculated total
  const [totalText, setTotalText] = useState(null);

  useEffect(() => {
    optionsFetcher.submit(
      { intent: "order_edit_options", id: order.id },
      { method: "POST", action: actionPath },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.id]);

  useEffect(() => {
    const opts = optionsFetcher.data?.options;
    if (opts?.ok) {
      setForm((f) => ({
        ...f,
        variantId: opts.currentVariantId || "",
        quantity: String(opts.currentQuantity || f.quantity || 1),
        upsellVariantId: opts.upsell?.currentVariantId || "",
        upsellVariantTitle:
          opts.upsell?.variants?.find((v) => v.id === opts.upsell.currentVariantId)
            ?.title || "",
      }));
    }
  }, [optionsFetcher.data]);

  useEffect(() => {
    const data = fetcher.data;
    if (!data) return;
    if (data.ok) {
      shopify.toast.show(data.message || "Updated in Shopify");
      if (data.closed) onClose();
    } else if (data.ok === false) {
      shopify.toast.show(data.error || "Could not update order", {
        isError: true,
      });
    }
  }, [fetcher.data, shopify, onClose]);

  const selectedWilaya = wilayas.find(
    (w) => String(w.code) === String(form.wilayaCode),
  );
  const communeOptions =
    form.deliveryType === "desk" && selectedWilaya?.desk?.length
      ? selectedWilaya.desk
      : selectedWilaya?.communes || [];
  const opts = optionsFetcher.data?.options;
  const variants = opts?.variants || [];
  const loadingVariants = optionsFetcher.state !== "idle" && !variants.length;
  const busy = fetcher.state !== "idle";
  const money = (amount) => formatMoney(amount, currencyCode);

  // Delivery price: recalculated from the merchant's prices when the wilaya,
  // commune or method changes (the server checks it again on save).
  const pricing = opts?.ok ? opts.pricing : null;
  const currentShipping = pricing ? pricing.shipping : order.shipping;
  const deliveryChanged =
    Number(form.wilayaCode) !== Number(order.wilayaCode) ||
    form.commune !== order.commune ||
    form.deliveryType !== order.deliveryType;
  const freeByOffer = Boolean(
    order.offerMeta?.tierFreeShipping || order.offerMeta?.promoFreeShipping,
  );
  /** @type {{ price?: number, error?: string }} */
  let quote = { price: currentShipping };
  if (deliveryChanged && freeByOffer) quote = { price: 0 };
  else if (deliveryChanged && shippingSetup) {
    quote = shippingPriceFor(
      { ...shippingSetup, locations: wilayas },
      {
        wilayaCode: form.wilayaCode,
        commune: form.commune,
        deliveryType: form.deliveryType,
      },
    );
  }

  // Prices: products + delivery, and the total the merchant may lower
  const variantChanged =
    Boolean(opts?.currentVariantId) && form.variantId !== opts.currentVariantId;
  const pickedVariant = variants.find((v) => v.id === form.variantId);
  const quantity = Math.min(99, Math.max(1, parseInt(form.quantity, 10) || 1));

  // The upsell: another variant keeps the price the customer pays for it now
  // (a cheaper variant costs its own price)
  const upsell = opts?.ok ? opts.upsell : null;
  const upsellChanged =
    Boolean(upsell) &&
    Boolean(form.upsellVariantId) &&
    form.upsellVariantId !== upsell.currentVariantId;
  const pickedUpsell = upsell?.variants.find((v) => v.id === form.upsellVariantId);
  const upsellUnit = upsellChanged
    ? Math.min(upsell.unitPrice, Math.round(Number(pickedUpsell?.price ?? upsell.unitPrice)))
    : upsell?.unitPrice ?? 0;
  const linePricing =
    pricing && upsellChanged
      ? {
          ...pricing,
          otherLinesTotal:
            pricing.otherLinesTotal -
            (upsell.unitPrice - upsellUnit) * upsell.quantity,
        }
      : pricing;

  const estimate =
    pricing && !quote.error
      ? estimateEditedTotal({
          pricing: linePricing,
          unitPrice: variantChanged
            ? Number(pickedVariant?.price || 0)
            : pricing.mainUnitPrice,
          quantity,
          shipping: quote.price,
          variantChanged,
        })
      : null;
  const typedTotal = totalText === null ? null : parsePrice(totalText);
  const totalError =
    estimate && totalText !== null ? totalProblem(typedTotal, estimate) : "";
  const collected = typedTotal ?? estimate?.suggested ?? 0;
  const cut = estimate ? estimate.full - collected : 0;
  const totalChanged =
    estimate && totalText !== null && typedTotal !== estimate.suggested;

  const handleSave = (e) => {
    e.preventDefault();
    fetcher.submit(
      {
        intent: "edit_order",
        id: order.id,
        ...form,
        wilayaName: selectedWilaya?.name || order.wilayaName,
        originalVariantId: opts?.currentVariantId || "",
        originalQuantity: String(opts?.currentQuantity || order.quantity || 1),
        originalUpsellVariantId: upsell?.currentVariantId || "",
        upsellProductTitle: upsell?.productTitle || "",
        // only a total the merchant typed; otherwise Shopify's prices stay
        total: totalChanged && !totalError ? String(typedTotal) : "",
      },
      { method: "POST", action: actionPath },
    );
  };

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 9999,
        background: "rgba(15, 23, 42, 0.55)",
        display: "flex",
        alignItems: "flex-start",
        justifyContent: "center",
        padding: "clamp(8px, 3vw, 20px)",
        overflowY: "auto",
      }}
    >
      <div
        style={{
          background: "#fff",
          borderRadius: 12,
          maxWidth: 620,
          width: "100%",
          padding: "clamp(14px, 4vw, 22px)",
          boxShadow: "0 20px 50px rgba(0,0,0,0.22)",
        }}
      >
        <s-stack
          direction="inline"
          justifyContent="space-between"
          alignItems="center"
          paddingBlockEnd="base"
        >
          <s-heading fontSize="base">
            Edit {order.orderName} in Shopify
          </s-heading>
          <s-button variant="tertiary" onClick={onClose}>
            Close
          </s-button>
        </s-stack>

        <s-divider />

        <form onSubmit={handleSave}>
          <s-box paddingBlock="base">
            <s-stack direction="block" gap="base">
              <s-grid gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 220px), 1fr))" gap="small">
                <PTextField
                  label="Full name"
                  value={form.customerName}
                  onChange={(val) => setForm({ ...form, customerName: val })}
                />
                <PTextField
                  label="Phone"
                  value={form.phone}
                  onChange={(val) => setForm({ ...form, phone: val })}
                />
                <PSelect
                  label="Wilaya"
                  value={form.wilayaCode}
                  onChange={(nextCode) => {
                    const nextW = wilayas.find(
                      (w) => String(w.code) === String(nextCode),
                    );
                    const nextList =
                      form.deliveryType === "desk" && nextW?.desk?.length
                        ? nextW.desk
                        : nextW?.communes || [];
                    setForm({
                      ...form,
                      wilayaCode: nextCode,
                      commune: nextList[0] || "",
                    });
                  }}
                >
                  {wilayas.map((w) => (
                    <s-option key={w.code} value={String(w.code)}>
                      {String(w.code).padStart(2, "0")} - {w.name}
                    </s-option>
                  ))}
                </PSelect>
                <PSelect
                  label="Commune"
                  value={form.commune}
                  onChange={(val) => setForm({ ...form, commune: val })}
                >
                  {form.commune && !communeOptions.includes(form.commune) && (
                    <s-option value={form.commune}>{form.commune}</s-option>
                  )}
                  {communeOptions.map((c) => (
                    <s-option key={c} value={c}>
                      {c}
                    </s-option>
                  ))}
                </PSelect>
                <PTextField
                  label="Address"
                  value={form.address}
                  onChange={(val) => setForm({ ...form, address: val })}
                />
                <PSelect
                  label="Shipping method"
                  value={form.deliveryType}
                  onChange={(nextType) => {
                    const nextList =
                      nextType === "desk" && selectedWilaya?.desk?.length
                        ? selectedWilaya.desk
                        : selectedWilaya?.communes || [];
                    setForm({
                      ...form,
                      deliveryType: nextType,
                      commune: nextList.includes(form.commune)
                        ? form.commune
                        : nextList[0] || "",
                    });
                  }}
                >
                  <s-option value="home">Home delivery</s-option>
                  <s-option value="desk">Stop desk</s-option>
                </PSelect>

                <PSelect
                  label={`Variant${order.productTitle ? ` (${order.productTitle})` : ""}`}
                  value={form.variantId}
                  disabled={loadingVariants || variants.length === 0}
                  onChange={(val) => {
                    const picked = variants.find((v) => v.id === val);
                    setForm({
                      ...form,
                      variantId: val,
                      variantTitle: picked?.title || "",
                    });
                  }}
                >
                  {loadingVariants ? (
                    <s-option value="">Loading variants...</s-option>
                  ) : variants.length === 0 ? (
                    <s-option value="">
                      {order.variantTitle || "Default"}
                    </s-option>
                  ) : (
                    variants.map((v) => (
                      <s-option key={v.id} value={v.id}>
                        {v.title}
                      </s-option>
                    ))
                  )}
                </PSelect>

                <PNumberField
                  label="Quantity"
                  value={form.quantity}
                  min={1}
                  max={99}
                  onChange={(val) => setForm({ ...form, quantity: val })}
                />

                {upsell && upsell.variants.length > 1 && (
                  <PSelect
                    label={`Upsell variant (${upsell.productTitle})`}
                    value={form.upsellVariantId}
                    details={`Offer price kept: ${money(upsellUnit)}`}
                    onChange={(val) => {
                      const picked = upsell.variants.find((v) => v.id === val);
                      setForm({
                        ...form,
                        upsellVariantId: val,
                        upsellVariantTitle: picked?.title || "",
                      });
                    }}
                  >
                    {upsell.variants.map((v) => (
                      <s-option key={v.id} value={v.id}>
                        {v.title}
                        {v.available ? "" : " (sold out)"}
                      </s-option>
                    ))}
                  </PSelect>
                )}
              </s-grid>

              <s-box
                padding="small-100"
                border="base"
                borderRadius="base"
                background="subdued"
              >
                <s-stack direction="block" gap="small-200">
                  <PriceRow label="Products">
                    <s-text>
                      {estimate
                        ? money(estimate.products + linePricing.otherLinesTotal)
                        : "…"}
                    </s-text>
                  </PriceRow>
                  <PriceRow
                    label={`Delivery · ${DELIVERY_TYPE_LABELS[form.deliveryType] || form.deliveryType}`}
                  >
                    {quote.error ? (
                      <s-text tone="critical">Not offered</s-text>
                    ) : (
                      <s-text>
                        {money(quote.price)}
                        {deliveryChanged && quote.price !== currentShipping
                          ? ` (was ${money(currentShipping)})`
                          : ""}
                        {deliveryChanged && freeByOffer ? " (free with the offer)" : ""}
                      </s-text>
                    )}
                  </PriceRow>
                  {quote.error && (
                    <s-text tone="critical">
                      {SHIPPING_ERROR_MESSAGES[quote.error]}
                    </s-text>
                  )}
                  {estimate && (
                    <>
                      <PriceRow label="Calculated total">
                        <s-text>{money(estimate.full)}</s-text>
                      </PriceRow>
                      <s-divider />
                      <PNumberField
                        label="Total to collect"
                        value={
                          totalText !== null ? totalText : String(estimate.suggested)
                        }
                        min={estimate.min}
                        max={estimate.max}
                        suffix={currencyCode === "DZD" ? "DA" : currencyCode}
                        error={totalError || undefined}
                        details={
                          variantChanged &&
                          estimate.keptCut > 0 &&
                          cut === estimate.keptCut
                            ? `The customer keeps their offer discount (${money(cut)}) on the new variant.`
                            : cut > 0
                              ? `A discount of ${money(cut)} on the product in Shopify.`
                              : cut < 0
                                ? `${money(-cut)} more than the price: added to the order in Shopify as a "Price adjustment" line.`
                                : "Lower it to give the customer a discount, or raise it to charge more."
                        }
                        onChange={(val) => setTotalText(val)}
                      />
                      {totalChanged && (
                        <s-stack direction="inline">
                          <s-button
                            variant="tertiary"
                            onClick={() => setTotalText(null)}
                          >
                            Use the calculated total
                          </s-button>
                        </s-stack>
                      )}
                    </>
                  )}
                </s-stack>
              </s-box>

              <PTextArea
                label="Order note"
                rows={2}
                value={form.note}
                onChange={(val) => setForm({ ...form, note: val })}
              />

              <s-stack direction="inline" gap="small" justifyContent="end">
                <s-button variant="secondary" onClick={onClose}>
                  Cancel
                </s-button>
                <s-button
                  type="submit"
                  variant="primary"
                  loading={busy || undefined}
                  disabled={
                    busy || Boolean(quote.error) || Boolean(totalError) || undefined
                  }
                >
                  Save to Shopify
                </s-button>
              </s-stack>
            </s-stack>
          </s-box>
        </form>
      </div>
    </div>
  );
}

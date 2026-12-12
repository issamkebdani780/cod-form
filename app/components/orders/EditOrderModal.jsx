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

// actionPath: the route whose action handles the changes ("" = this page)
export function EditOrderModal({ order, wilayas, onClose, actionPath = "" }) {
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
  });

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
              </s-grid>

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
                  disabled={busy || undefined}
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

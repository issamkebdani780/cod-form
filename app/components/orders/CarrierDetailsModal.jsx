/* eslint-disable react/prop-types */
import { useEffect, useState } from "react";
import { useFetcher } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { formatCarrierStatus, formatTrackingEvent } from "../../lib/orders";

export function CarrierDetailsModal({ order, wilayas, onClose }) {
  const detailsFetcher = useFetcher();
  const opFetcher = useFetcher();
  const shopify = useAppBridge();

  const [askCollection, setAskCollection] = useState(false);
  const [majText, setMajText] = useState("");
  const [editMode, setEditMode] = useState(false);
  const [form, setForm] = useState({
    customerName: order.customerName,
    phone: order.phone,
    address: order.address || order.commune,
    wilayaCode: String(order.wilayaCode),
    commune: order.commune,
    total: String(order.total),
    productTitle: order.productTitle,
    deliveryType: order.deliveryType,
    note: order.note,
  });

  useEffect(() => {
    detailsFetcher.submit(
      { intent: "carrier_details", id: order.id },
      { method: "POST" },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.id]);

  useEffect(() => {
    const data = opFetcher.data;
    if (!data) return;
    if (data.ok) {
      shopify.toast.show(data.message || "Updated");
      if (data.closed) {
        onClose();
        return;
      }
      if (data.refreshDetails) {
        setMajText("");
        detailsFetcher.submit(
          { intent: "carrier_details", id: order.id },
          { method: "POST" },
        );
      }
    } else if (data.ok === false) {
      shopify.toast.show(data.error || "Carrier action failed", {
        isError: true,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opFetcher.data]);

  const busy = opFetcher.state !== "idle";
  const details = detailsFetcher.data?.details;
  const activity = Array.isArray(details?.info?.activity)
    ? details.info.activity
    : [];
  const majItems = Array.isArray(details?.maj) ? details.maj : [];
  const carrierMeta = formatCarrierStatus(order.carrierStatus);
  const isShipped = Boolean(order.carrierValidated);
  const selectedWilaya = wilayas.find(
    (w) => String(w.code) === String(form.wilayaCode),
  );
  const communeOptions =
    form.deliveryType === "desk" && selectedWilaya?.desk?.length
      ? selectedWilaya.desk
      : selectedWilaya?.communes || [];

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
        padding: 20,
        overflowY: "auto",
      }}
    >
      <div
        style={{
          background: "#fff",
          borderRadius: 12,
          maxWidth: 740,
          width: "100%",
          padding: 22,
          boxShadow: "0 20px 50px rgba(0,0,0,0.22)",
        }}
      >
        <s-stack
          direction="inline"
          justifyContent="space-between"
          alignItems="center"
          paddingBlockEnd="base"
        >
          <s-stack direction="block" gap="small-200">
            <s-stack direction="inline" gap="small" alignItems="center">
              <s-heading fontSize="medium">
                {order.orderName} — {order.carrier || "Carrier"}
              </s-heading>
              {carrierMeta && (
                <s-badge tone={carrierMeta.tone}>{carrierMeta.label}</s-badge>
              )}
              {order.labelPrinted && (
                <s-badge tone="success">Label printed</s-badge>
              )}
            </s-stack>
            <s-text tone="subdued" fontSize="small">
              Tracking: <strong>{order.trackingNumber}</strong> ·{" "}
              {order.customerName} ({order.phone})
            </s-text>
          </s-stack>
          <s-button variant="tertiary" onClick={onClose}>
            Close
          </s-button>
        </s-stack>

        <s-divider />

        <s-box paddingBlock="base">
          <s-stack direction="inline" gap="small" alignItems="center">
            <s-button
              variant="secondary"
              href={`/app/orders/${order.id}/label`}
              target="_blank"
            >
              Print PDF label
            </s-button>
            <s-button
              variant="secondary"
              disabled={busy || undefined}
              onClick={() =>
                opFetcher.submit(
                  { intent: "sync_carrier", id: order.id },
                  { method: "POST" },
                )
              }
            >
              Refresh status
            </s-button>

            {!isShipped && (
              <>
                <s-button
                  variant="primary"
                  disabled={busy || undefined}
                  onClick={() =>
                    opFetcher.submit(
                      {
                        intent: "valid_carrier",
                        id: order.id,
                        askCollection: String(askCollection),
                      },
                      { method: "POST" },
                    )
                  }
                >
                  Validate &amp; Ship
                </s-button>
                <s-checkbox
                  label="Request pickup (ramassage)"
                  checked={askCollection || undefined}
                  onChange={(e) => setAskCollection(e.currentTarget.checked)}
                />
                <s-button
                  variant="secondary"
                  onClick={() => setEditMode((m) => !m)}
                >
                  {editMode ? "Cancel edit" : "Edit in carrier"}
                </s-button>
                <s-button
                  variant="tertiary"
                  tone="critical"
                  disabled={busy || undefined}
                  onClick={() => {
                    if (
                      window.confirm(
                        `Delete ${order.trackingNumber} from ${order.carrier || "carrier"}?`,
                      )
                    ) {
                      opFetcher.submit(
                        { intent: "delete_carrier", id: order.id },
                        { method: "POST" },
                      );
                    }
                  }}
                >
                  Delete parcel
                </s-button>
              </>
            )}

            {isShipped && (
              <>
                <s-button
                  variant="secondary"
                  tone="critical"
                  disabled={busy || undefined}
                  onClick={() =>
                    opFetcher.submit(
                      { intent: "ask_return", id: order.id },
                      { method: "POST" },
                    )
                  }
                >
                  Request return
                </s-button>
                <s-button
                  variant="secondary"
                  disabled={busy || undefined}
                  onClick={() =>
                    opFetcher.submit(
                      { intent: "valid_return", id: order.id },
                      { method: "POST" },
                    )
                  }
                >
                  Confirm return received
                </s-button>
              </>
            )}
          </s-stack>
        </s-box>

        {editMode && !isShipped && (
          <s-box
            padding="base"
            border="base"
            borderRadius="base"
            background="subdued"
            marginBlockEnd="base"
          >
            <s-stack direction="block" gap="small">
              {order.labelPrinted && (
                <s-banner tone="warning">
                  Label already printed: Ecotrack locks wilaya, commune, and
                  stop-desk changes. Name, phone, address, price, product, and
                  note can still be updated.
                </s-banner>
              )}
              <s-grid gridTemplateColumns="1fr 1fr" gap="small">
                <s-text-field
                  label="Customer name"
                  value={form.customerName}
                  onInput={(e) =>
                    setForm({ ...form, customerName: e.currentTarget.value })
                  }
                />
                <s-text-field
                  label="Phone"
                  value={form.phone}
                  onInput={(e) =>
                    setForm({ ...form, phone: e.currentTarget.value })
                  }
                />
                <s-select
                  label="Wilaya"
                  value={form.wilayaCode}
                  disabled={order.labelPrinted || undefined}
                  onChange={(e) => {
                    const code = e.currentTarget.value;
                    const nextW = wilayas.find((w) => String(w.code) === code);
                    const list =
                      form.deliveryType === "desk" && nextW?.desk?.length
                        ? nextW.desk
                        : nextW?.communes || [];
                    setForm({
                      ...form,
                      wilayaCode: code,
                      commune: list[0] || "",
                    });
                  }}
                >
                  {wilayas.map((w) => (
                    <s-option key={w.code} value={String(w.code)}>
                      {String(w.code).padStart(2, "0")} - {w.name}
                    </s-option>
                  ))}
                </s-select>
                <s-select
                  label="Commune"
                  value={form.commune}
                  disabled={order.labelPrinted || undefined}
                  onChange={(e) =>
                    setForm({ ...form, commune: e.currentTarget.value })
                  }
                >
                  {form.commune && !communeOptions.includes(form.commune) && (
                    <s-option value={form.commune}>{form.commune}</s-option>
                  )}
                  {communeOptions.map((c) => (
                    <s-option key={c} value={c}>
                      {c}
                    </s-option>
                  ))}
                </s-select>
                <s-text-field
                  label="Address"
                  value={form.address}
                  onInput={(e) =>
                    setForm({ ...form, address: e.currentTarget.value })
                  }
                />
                <s-select
                  label="Delivery method"
                  value={form.deliveryType}
                  disabled={order.labelPrinted || undefined}
                  onChange={(e) =>
                    setForm({ ...form, deliveryType: e.currentTarget.value })
                  }
                >
                  <s-option value="home">Home delivery</s-option>
                  <s-option value="desk">Stop desk</s-option>
                </s-select>
                <s-number-field
                  label="COD Total (DZD)"
                  value={form.total}
                  min={0}
                  onInput={(e) =>
                    setForm({ ...form, total: e.currentTarget.value })
                  }
                />
                <s-text-field
                  label="Product label"
                  value={form.productTitle}
                  onInput={(e) =>
                    setForm({ ...form, productTitle: e.currentTarget.value })
                  }
                />
              </s-grid>
              <s-text-field
                label="Carrier note"
                value={form.note}
                onInput={(e) =>
                  setForm({ ...form, note: e.currentTarget.value })
                }
              />
              <div>
                <s-button
                  variant="primary"
                  loading={busy || undefined}
                  disabled={busy || undefined}
                  onClick={() =>
                    opFetcher.submit(
                      {
                        intent: "update_carrier",
                        id: order.id,
                        ...form,
                        wilayaName: selectedWilaya?.name || order.wilayaName,
                      },
                      { method: "POST" },
                    )
                  }
                >
                  Save carrier changes
                </s-button>
              </div>
            </s-stack>
          </s-box>
        )}

        {isShipped && (
          <s-box paddingBlockEnd="base">
            <s-stack direction="inline" gap="small" alignItems="end">
              <div style={{ flex: 1 }}>
                <s-text-field
                  label="Add tracking instruction (MAJ)"
                  placeholder="e.g. Call customer after 17:00"
                  maxlength={255}
                  value={majText}
                  onInput={(e) => setMajText(e.currentTarget.value)}
                />
              </div>
              <s-button
                variant="secondary"
                disabled={busy || !majText.trim() || undefined}
                onClick={() =>
                  opFetcher.submit(
                    { intent: "add_maj", id: order.id, content: majText },
                    { method: "POST" },
                  )
                }
              >
                Send MAJ
              </s-button>
            </s-stack>
          </s-box>
        )}

        <s-grid gridTemplateColumns="1fr 1fr" gap="base">
          <s-box padding="small-100" border="base" borderRadius="base">
            <s-text fontweight="semibold">Tracking timeline</s-text>
            <s-box paddingBlockStart="small">
              {detailsFetcher.state !== "idle" && !details ? (
                <s-text tone="subdued" fontSize="small">
                  Loading tracking events...
                </s-text>
              ) : activity.length === 0 ? (
                <s-text tone="subdued" fontSize="small">
                  {details?.infoError || "No tracking events yet."}
                </s-text>
              ) : (
                <s-unordered-list>
                  {activity.map((ev, i) => (
                    <s-list-item key={i}>
                      <strong>{formatTrackingEvent(ev.status)}</strong> —{" "}
                      {ev.date} {ev.time}
                      {ev.scanLocation ? ` (${ev.scanLocation})` : ""}
                    </s-list-item>
                  ))}
                </s-unordered-list>
              )}
            </s-box>
          </s-box>

          <s-box padding="small-100" border="base" borderRadius="base">
            <s-text fontweight="semibold">Carrier notes (MAJ)</s-text>
            <s-box paddingBlockStart="small">
              {majItems.length === 0 ? (
                <s-text tone="subdued" fontSize="small">
                  No updates recorded.
                </s-text>
              ) : (
                <s-unordered-list>
                  {majItems.map((m, i) => (
                    <s-list-item key={i}>
                      {m.remarque} ({m.created_at})
                    </s-list-item>
                  ))}
                </s-unordered-list>
              )}
            </s-box>
          </s-box>
        </s-grid>
      </div>
    </div>
  );
}

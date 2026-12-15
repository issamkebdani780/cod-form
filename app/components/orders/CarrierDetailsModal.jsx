/* eslint-disable react/prop-types */
import { useEffect, useState } from "react";
import { useFetcher, useRevalidator } from "react-router";
import { openPdf } from "../../lib/openPdf";
import { useAppBridge } from "@shopify/app-bridge-react";
import {
  canAskCarrierReturn,
  canConfirmCarrierReturn,
  formatCarrierStatus,
  formatTrackingEvent,
} from "../../lib/orders";
import { ConfirmModal } from "../ConfirmModal";
import { PCheckbox, PTextField } from "../PolarisControls";

// actionPath: the route whose action handles the changes ("" = this page)
export function CarrierDetailsModal({ order, wilayas, onClose, actionPath = "" }) {
  const detailsFetcher = useFetcher();
  const opFetcher = useFetcher();
  const shopify = useAppBridge();
  const revalidator = useRevalidator();

  const [askCollection, setAskCollection] = useState(false);
  const [majText, setMajText] = useState("");
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    detailsFetcher.submit(
      { intent: "carrier_details", id: order.id },
      { method: "POST", action: actionPath },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [order.id]);

  useEffect(() => {
    const data = opFetcher.data;
    if (!data) return;
    if (data.ok) {
      shopify.toast.show(
        data.message || "Updated",
        data.warning ? { isError: true } : undefined,
      );
      if (data.closed) {
        onClose();
        return;
      }
      if (data.refreshDetails) {
        setMajText("");
        detailsFetcher.submit(
          { intent: "carrier_details", id: order.id },
          { method: "POST", action: actionPath },
        );
      }
    } else if (data.ok === false) {
      shopify.toast.show(data.error || "Carrier action failed", {
        isError: true,
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [opFetcher.data]);

  // The parcel was deleted at the delivery company: the server has already
  // put the order back to Confirmed, so there is nothing left to show here.
  useEffect(() => {
    const found = detailsFetcher.data?.details;
    if (found?.freed) {
      shopify.toast.show(found.message || "The parcel no longer exists.");
      onClose();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [detailsFetcher.data]);

  const busy = opFetcher.state !== "idle";
  const details = detailsFetcher.data?.details;

  const activity = Array.isArray(details?.info?.activity)
    ? details.info.activity
    : [];
  const majItems = Array.isArray(details?.maj) ? details.maj : [];
  const attempts = Array.isArray(details?.attempts) ? details.attempts : [];
  const desk = details?.desk || null;
  // the status read live from the company when the window opened
  const carrierStatus = details?.carrierStatus || order.carrierStatus;
  const carrierMeta = formatCarrierStatus(carrierStatus);
  const isShipped = Boolean(order.carrierValidated);
  // the parcel as the delivery company has it: the app only shows it, the
  // delivery company owns it once the order is uploaded
  const parcel = details?.parcel || null;
  const shownWilayaCode = parcel?.wilayaCode || order.wilayaCode;
  const shownWilaya =
    wilayas.find((w) => String(w.code) === String(shownWilayaCode))?.name ||
    order.wilayaName;
  const shownCommune = parcel?.commune || order.commune;
  const shownTotal = Number.isFinite(parcel?.total) ? parcel.total : order.total;
  const shownType = parcel?.deliveryType || order.deliveryType;
  const shownNote = parcel?.note ?? order.note;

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
          maxWidth: 740,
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
          <s-stack direction="block" gap="small-200">
            <s-stack direction="inline" gap="small" alignItems="center">
              <s-heading fontSize="base">
                {order.orderName} — {order.carrier || "Carrier"}
              </s-heading>
              {carrierMeta && (
                <s-badge tone={carrierMeta.tone}>{carrierMeta.label}</s-badge>
              )}
              {order.labelPrinted && (
                <s-badge tone="success">Label printed</s-badge>
              )}
            </s-stack>
            <s-text color="subdued" fontSize="small">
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
              onClick={() =>
                openPdf(`/app/orders/${order.id}/label`, {
                  onError: (message) =>
                    shopify.toast.show(message, { isError: true }),
                  onDone: () => revalidator.revalidate(),
                })
              }
            >
              Print PDF label
            </s-button>
            <s-button
              variant="secondary"
              disabled={busy || undefined}
              onClick={() =>
                opFetcher.submit(
                  { intent: "sync_carrier", id: order.id },
                  { method: "POST", action: actionPath },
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
                      { method: "POST", action: actionPath },
                    )
                  }
                >
                  Validate &amp; Ship
                </s-button>
                <PCheckbox
                  label="Request pickup (ramassage)"
                  checked={askCollection}
                  onChange={(checked) => setAskCollection(checked)}
                />
                <s-button
                  variant="tertiary"
                  tone="critical"
                  disabled={busy || undefined}
                  onClick={() => setConfirmDelete(true)}
                >
                  Delete parcel
                </s-button>
              </>
            )}

            {isShipped && canAskCarrierReturn(carrierStatus) && (
              <s-button
                variant="secondary"
                tone="critical"
                disabled={busy || undefined}
                onClick={() =>
                  opFetcher.submit(
                    { intent: "ask_return", id: order.id },
                    { method: "POST", action: actionPath },
                  )
                }
              >
                Request return
              </s-button>
            )}
            {isShipped && canConfirmCarrierReturn(carrierStatus) && (
              <s-button
                variant="secondary"
                disabled={busy || undefined}
                onClick={() =>
                  opFetcher.submit(
                    { intent: "valid_return", id: order.id },
                    { method: "POST", action: actionPath },
                  )
                }
              >
                Confirm return received
              </s-button>
            )}
          </s-stack>
        </s-box>

        {details?.missing && (
          <div style={{ marginBlockEnd: 16 }}>
            <s-banner tone="critical">
              This parcel no longer exists at the delivery company: it was
              deleted there. Use &ldquo;Delete parcel&rdquo; to free the order,
              then edit it and upload it again.
            </s-banner>
          </div>
        )}

        {/* s-box has no margin props: the wrapper gives the spacing */}
        <div style={{ marginBlockEnd: 16 }}>
          <s-box padding="base" border="base" borderRadius="base" background="subdued">
            <s-stack direction="block" gap="small">
              <s-text fontWeight="semibold">Parcel details</s-text>
              <s-text color="subdued" fontSize="small">
                The delivery company owns the parcel now, so these cannot be
                changed from the app. Change them on the delivery company&rsquo;s
                website and they come back here on the next sync
                {isShipped ? "" : ", or delete the parcel to edit the order again"}.
              </s-text>
              <s-grid gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 220px), 1fr))" gap="small">
                <s-text fontSize="small">
                  <s-text color="subdued">Customer:</s-text>{" "}
                  {parcel?.customerName || order.customerName}
                </s-text>
                <s-text fontSize="small">
                  <s-text color="subdued">Product:</s-text>{" "}
                  {parcel?.productTitle || order.productTitle}
                </s-text>
                <s-text fontSize="small">
                  <s-text color="subdued">Phone 1:</s-text>{" "}
                  {parcel?.phone || order.phone}
                </s-text>
                <s-text fontSize="small">
                  <s-text color="subdued">Phone 2:</s-text>{" "}
                  {parcel?.phone2 || order.phone2 || "-"}
                </s-text>
                <s-text fontSize="small">
                  <s-text color="subdued">Wilaya:</s-text>{" "}
                  {String(shownWilayaCode).padStart(2, "0")} - {shownWilaya}
                </s-text>
                <s-text fontSize="small">
                  <s-text color="subdued">Commune:</s-text> {shownCommune}
                </s-text>
                <s-text fontSize="small">
                  <s-text color="subdued">Delivery:</s-text>{" "}
                  {shownType === "desk" ? "Stop desk" : "Home delivery"}
                </s-text>
                <s-text fontSize="small">
                  <s-text color="subdued">Amount:</s-text> {shownTotal} DZD
                </s-text>
                <s-text fontSize="small">
                  <s-text color="subdued">Address:</s-text>{" "}
                  {parcel?.address || order.address || shownCommune}
                </s-text>
                <s-text fontSize="small">
                  <s-text color="subdued">Note:</s-text> {shownNote || "-"}
                </s-text>
              </s-grid>
            </s-stack>
          </s-box>
        </div>

        {isShipped && (
          <s-box paddingBlockEnd="base">
            <s-stack direction="inline" gap="small" alignItems="end">
              <div style={{ flex: 1 }}>
                <PTextField
                  label="Add tracking instruction (MAJ)"
                  placeholder="e.g. Call customer after 17:00"
                  maxlength={255}
                  value={majText}
                  onChange={(val) => setMajText(val)}
                />
              </div>
              <s-button
                variant="secondary"
                disabled={busy || !majText.trim() || undefined}
                onClick={() =>
                  opFetcher.submit(
                    { intent: "add_maj", id: order.id, content: majText },
                    { method: "POST", action: actionPath },
                  )
                }
              >
                Send MAJ
              </s-button>
            </s-stack>
          </s-box>
        )}

        {parcel && (
          <div style={{ marginBlockEnd: 16 }}>
            <s-box padding="small-100" border="base" borderRadius="base">
              <s-text fontWeight="semibold">At the delivery company</s-text>
              <s-box paddingBlockStart="small">
                <s-grid gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 160px), 1fr))" gap="small">
                  <s-text fontSize="small">
                    Delivery fee: {parcel.fee} DZD · Return fee: {parcel.returnFee} DZD
                  </s-text>
                  <s-text fontSize="small">
                    Payment: {parcel.paid ? "in a payment slip" : "not in a payment yet"}
                    {parcel.deliveredAt ? ` · Delivered ${parcel.deliveredAt}` : ""}
                  </s-text>
                  <s-text fontSize="small">
                    {parcel.driverName
                      ? `Driver: ${parcel.driverName}${parcel.driverPhone ? ` (${parcel.driverPhone})` : ""}`
                      : "No driver assigned yet"}
                  </s-text>
                  {parcel.returnAskedAt && (
                    <s-text fontSize="small">Return asked: {parcel.returnAskedAt}</s-text>
                  )}
                  {parcel.updatedAt && (
                    <s-text fontSize="small" color="subdued">
                      Last change at the company: {parcel.updatedAt}
                    </s-text>
                  )}
                </s-grid>
              </s-box>
            </s-box>
          </div>
        )}

        {(attempts.length > 0 || desk) && (
          <div style={{ marginBlockEnd: 16 }}>
            <s-grid gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 240px), 1fr))" gap="base">
              {attempts.length > 0 && (
                <s-box padding="small-100" border="base" borderRadius="base">
                  <s-text fontWeight="semibold">Delivery attempts</s-text>
                  <s-box paddingBlockStart="small">
                    <s-unordered-list>
                      {attempts.map((a, i) => (
                        <s-list-item key={i}>
                          <strong>{a.reason || "Update"}</strong>
                          {a.details ? ` — ${a.details}` : ""} · {a.date}{" "}
                          {a.time}
                          {a.driver ? ` · ${a.driver}` : ""}
                          {a.station ? ` (${a.station})` : ""}
                          {a.postponedTo ? (
                            <s-text tone="warning">
                              {" "}
                              · Postponed to {a.postponedTo}
                            </s-text>
                          ) : null}
                        </s-list-item>
                      ))}
                    </s-unordered-list>
                  </s-box>
                </s-box>
              )}
              {desk && (
                <s-box padding="small-100" border="base" borderRadius="base">
                  <s-text fontWeight="semibold">Stop desk</s-text>
                  <s-box paddingBlockStart="small">
                    <s-stack direction="block" gap="small-200">
                      {desk.commune && <s-text>{desk.commune}</s-text>}
                      {desk.address && (
                        <s-text color="subdued" fontSize="small">
                          {desk.address}
                        </s-text>
                      )}
                      {desk.phone && (
                        <s-link href={`tel:${desk.phone.replace(/[^\d+]/g, "")}`}>
                          {desk.phone}
                        </s-link>
                      )}
                      {/^https:\/\//i.test(desk.map) && (
                        <s-link href={desk.map} target="_blank">
                          Open in Maps
                        </s-link>
                      )}
                    </s-stack>
                  </s-box>
                </s-box>
              )}
            </s-grid>
          </div>
        )}

        <s-grid gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 220px), 1fr))" gap="base">
          <s-box padding="small-100" border="base" borderRadius="base">
            <s-text fontWeight="semibold">Tracking timeline</s-text>
            <s-box paddingBlockStart="small">
              {detailsFetcher.state !== "idle" && !details ? (
                <s-text color="subdued" fontSize="small">
                  Loading tracking events...
                </s-text>
              ) : activity.length === 0 ? (
                <s-text color="subdued" fontSize="small">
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
            <s-text fontWeight="semibold">Carrier notes (MAJ)</s-text>
            <s-box paddingBlockStart="small">
              {majItems.length === 0 ? (
                <s-text color="subdued" fontSize="small">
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

        {details?.raw && (
          <details style={{ marginTop: 12 }}>
            <summary style={{ cursor: "pointer", fontSize: 13, color: "#616161" }}>
              Raw data from the delivery company
            </summary>
            <pre
              style={{
                fontSize: 11,
                maxHeight: 320,
                overflow: "auto",
                background: "#f6f6f7",
                padding: 8,
                borderRadius: 6,
                whiteSpace: "pre-wrap",
                wordBreak: "break-word",
              }}
            >
              {JSON.stringify(details.raw, null, 2)}
            </pre>
          </details>
        )}
      </div>

      <ConfirmModal
        open={confirmDelete}
        title="Delete parcel from delivery company?"
        message={`Cancel and delete tracking ${order.trackingNumber} from ${order.carrier || "the delivery company"}?`}
        confirmLabel="Delete parcel"
        destructive
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() => {
          setConfirmDelete(false);
          opFetcher.submit(
            { intent: "delete_carrier", id: order.id },
            { method: "POST", action: actionPath },
          );
        }}
      />
    </div>
  );
}

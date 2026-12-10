/* eslint-disable react/prop-types */
import { useEffect } from "react";

export function ConfirmModal({
  open,
  title,
  message,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive = false,
  onConfirm,
  onCancel,
}) {
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") onCancel?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 10000,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 16,
      }}
    >
      <button
        type="button"
        aria-label="Close dialog"
        onClick={onCancel}
        style={{
          position: "absolute",
          inset: 0,
          border: 0,
          padding: 0,
          margin: 0,
          background: "rgba(15, 23, 42, 0.52)",
          backdropFilter: "blur(2px)",
          cursor: "default",
        }}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        style={{
          position: "relative",
          zIndex: 1,
          background: "#ffffff",
          borderRadius: 14,
          width: "100%",
          maxWidth: 440,
          boxShadow: "0 20px 50px rgba(0, 0, 0, 0.24)",
          border: "1px solid #e3e3e3",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            padding: "16px 20px",
            borderBottom: "1px solid #ebebeb",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <s-heading fontSize="medium">{title}</s-heading>
          <s-button variant="tertiary" onClick={onCancel}>
            ✕
          </s-button>
        </div>

        <div style={{ padding: "16px 20px" }}>
          <s-paragraph>{message}</s-paragraph>
        </div>

        <div
          style={{
            padding: "12px 20px",
            borderTop: "1px solid #ebebeb",
            background: "#fafafa",
            display: "flex",
            justifyContent: "flex-end",
            gap: 8,
          }}
        >
          <s-button variant="secondary" onClick={onCancel}>
            {cancelLabel}
          </s-button>
          <s-button
            variant="primary"
            tone={destructive ? "critical" : undefined}
            onClick={onConfirm}
          >
            {confirmLabel}
          </s-button>
        </div>
      </div>
    </div>
  );
}

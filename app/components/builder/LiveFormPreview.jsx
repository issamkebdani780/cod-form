/* eslint-disable react/prop-types */
import { useState } from "react";

function hexToRgba(hex, opacity) {
  const h = String(hex || "#ffffff").replace("#", "");
  const full =
    h.length === 3
      ? h
          .split("")
          .map((c) => c + c)
          .join("")
      : h;
  const n = parseInt(full, 16);
  if (Number.isNaN(n)) return "#ffffff";
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${
    (opacity ?? 100) / 100
  })`;
}

const LABELS = {
  ar: {
    sampleProduct: "حذاء رياضي كلاسيكي",
    sampleVariant: "أسود / 42",
    subtotal: "سعر المنتج",
    shipping: "التوصيل",
    total: "المجموع الكلي",
    home: "التوصيل للمنزل",
    desk: "مكتب شركة التوصيل (Stop Desk)",
    currency: "د.ج",
  },
  fr: {
    sampleProduct: "Baskets Classiques Pro",
    sampleVariant: "Noir / 42",
    subtotal: "Sous-total",
    shipping: "Livraison",
    total: "Total à payer",
    home: "Livraison à domicile",
    desk: "Point relais (Stop Desk)",
    currency: "DA",
  },
  en: {
    sampleProduct: "Classic Runner Sneakers",
    sampleVariant: "Black / 42",
    subtotal: "Subtotal",
    shipping: "Shipping",
    total: "Total",
    home: "Home delivery",
    desk: "Stop desk pickup",
    currency: "DZD",
  },
};

export function LiveFormPreview({ config }) {
  const [viewport, setViewport] = useState("mobile");
  const [delivery, setDelivery] = useState("home");
  const [qty, setQty] = useState(1);

  const d = config.design || {};
  const isRtl = config.language === "ar";
  const t = LABELS[config.language] || LABELS.ar;
  const textColor = d.textColor || "#111827";
  const mutedColor = d.mutedColor || "#6b7280";
  const accentColor = d.accentColor || d.buttonColor || "#059669";
  const fieldBg = d.fieldBg || "#ffffff";

  const itemPrice = 3900;
  const shippingFee = delivery === "desk" ? 400 : 600;
  const total = itemPrice * qty + shippingFee;

  const fieldStyle = {
    width: "100%",
    height: d.fieldHeight || 48,
    borderRadius: d.fieldRadius ?? 10,
    border: `${d.fieldBorder ?? 1}px solid ${d.borderColor || "#e5e7eb"}`,
    background: fieldBg,
    color: textColor,
    padding: "0 12px",
    boxSizing: "border-box",
    fontSize: 14,
  };

  const cardStyle = {
    background: hexToRgba(d.bg || "#ffffff", d.bgOpacity ?? 100),
    color: textColor,
    border: `${d.borderWidth ?? 1}px solid ${d.borderColor || "#e5e7eb"}`,
    borderRadius: d.radius ?? 14,
    boxShadow: `0 ${(d.shadow ?? 2) * 2}px ${(d.shadow ?? 2) * 8}px rgba(15, 23, 42, 0.10)`,
    padding: 18,
    width: "100%",
    boxSizing: "border-box",
  };

  return (
    <s-section heading="Live storefront preview">
      <s-stack
        direction="inline"
        justifyContent="space-between"
        alignItems="center"
        paddingBlockEnd="small"
      >
        <s-stack direction="inline" gap="small-200">
          <s-button
            variant={viewport === "mobile" ? "primary" : "secondary"}
            onClick={() => setViewport("mobile")}
          >
            Mobile
          </s-button>
          <s-button
            variant={viewport === "desktop" ? "primary" : "secondary"}
            onClick={() => setViewport("desktop")}
          >
            Desktop
          </s-button>
        </s-stack>
        <s-badge tone="info">
          {config.appearance === "popup" ? "Popup mode" : "Inline on page"}
        </s-badge>
      </s-stack>

      <div
        style={{
          background: "#f3f4f6",
          borderRadius: 12,
          padding: 16,
          display: "flex",
          justifyContent: "center",
          border: "1px solid #e5e7eb",
        }}
      >
        <div
          dir={isRtl ? "rtl" : "ltr"}
          style={{
            width: "100%",
            maxWidth: viewport === "mobile" ? 375 : 480,
            transition: "max-width 0.2s ease",
            fontFamily:
              isRtl
                ? '"Cairo", system-ui, -apple-system, sans-serif'
                : 'system-ui, -apple-system, "Segoe UI", sans-serif',
          }}
        >
          {config.appearance === "popup" && (
            <div style={{ marginBottom: 12 }}>
              <button
                type="button"
                style={{
                  width: "100%",
                  height: d.fieldHeight || 48,
                  borderRadius: d.fieldRadius ?? 10,
                  background: d.buttonColor || "#059669",
                  color: d.buttonTextColor || "#ffffff",
                  border: 0,
                  fontWeight: 700,
                  fontSize: 15,
                  cursor: "default",
                }}
              >
                {config.button?.text || "Order Now"}
              </button>
              <div
                style={{
                  textAlign: "center",
                  fontSize: 11,
                  color: "#6b7280",
                  marginTop: 4,
                }}
              >
                Trigger button (opens modal below)
              </div>
            </div>
          )}

          <div style={cardStyle}>
            <div style={{ textAlign: "center", marginBottom: 14 }}>
              <div style={{ fontSize: 18, fontWeight: 700, color: textColor }}>
                {config.title}
              </div>
              {config.subtitle && (
                <div
                  style={{ fontSize: 13, color: mutedColor, marginTop: 4 }}
                >
                  {config.subtitle}
                </div>
              )}
            </div>

            {config.summary?.enabled !== false &&
              config.summary?.showProduct !== false && (
                <div
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    padding: 10,
                    borderRadius: Math.max(6, (d.fieldRadius ?? 10) - 2),
                    border: `1px solid ${d.borderColor || "#e5e7eb"}`,
                    background: fieldBg,
                    marginBottom: 14,
                  }}
                >
                  <div
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 8,
                      background:
                        "linear-gradient(135deg, #e5e7eb 0%, #cbd5e1 100%)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      fontSize: 20,
                      flexShrink: 0,
                    }}
                  >
                    👟
                  </div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        fontSize: 13,
                        fontWeight: 600,
                        color: textColor,
                      }}
                    >
                      {t.sampleProduct}
                    </div>
                    <div style={{ fontSize: 12, color: mutedColor }}>
                      {t.sampleVariant} × {qty}
                    </div>
                  </div>
                  <strong style={{ fontSize: 14, color: accentColor }}>
                    {(itemPrice * qty).toLocaleString()} {t.currency}
                  </strong>
                </div>
              )}

            {(config.elements || [])
              .filter((el) => el.visible)
              .map((el) => {
                if (el.type === "delivery") {
                  return (
                    <div key={el.id} style={{ marginBottom: 12 }}>
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: 600,
                          marginBottom: 6,
                          color: textColor,
                        }}
                      >
                        {el.label}
                      </div>
                      <div
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 8,
                        }}
                      >
                        {[
                          { id: "home", label: t.home, price: 600 },
                          { id: "desk", label: t.desk, price: 400 },
                        ].map((opt) => {
                          const active = delivery === opt.id;
                          return (
                            <div
                              key={opt.id}
                              onClick={() => setDelivery(opt.id)}
                              role="button"
                              tabIndex={0}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") setDelivery(opt.id);
                              }}
                              style={{
                                display: "flex",
                                alignItems: "center",
                                justifyContent: "space-between",
                                padding: "10px 12px",
                                borderRadius: d.fieldRadius ?? 10,
                                border: active
                                  ? `2px solid ${accentColor}`
                                  : `1px solid ${d.borderColor || "#e5e7eb"}`,
                                background: fieldBg,
                                cursor: "pointer",
                                fontSize: 13,
                              }}
                            >
                              <span
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  gap: 8,
                                }}
                              >
                                <span
                                  style={{
                                    width: 14,
                                    height: 14,
                                    borderRadius: "50%",
                                    border: active
                                      ? `4px solid ${accentColor}`
                                      : `1px solid ${mutedColor}`,
                                    display: "inline-block",
                                    boxSizing: "border-box",
                                  }}
                                />
                                <span>{opt.label}</span>
                              </span>
                              <strong style={{ color: accentColor }}>
                                {opt.price} {t.currency}
                              </strong>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                }

                if (el.type === "variant") {
                  return (
                    <div key={el.id} style={{ marginBottom: 12 }}>
                      <div
                        style={{
                          fontSize: 13,
                          fontWeight: 600,
                          marginBottom: 6,
                          color: textColor,
                        }}
                      >
                        {el.label}
                      </div>
                      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                        {["41", "42", "43"].map((size, idx) => (
                          <span
                            key={size}
                            style={{
                              padding: "6px 14px",
                              borderRadius: 999,
                              fontSize: 13,
                              fontWeight: 600,
                              border: `1px solid ${idx === 1 ? accentColor : d.borderColor || "#d1d5db"}`,
                              background: idx === 1 ? accentColor : fieldBg,
                              color:
                                idx === 1
                                  ? d.buttonTextColor || "#ffffff"
                                  : textColor,
                            }}
                          >
                            {size}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                }

                if (el.type === "quantity") {
                  return (
                    <div
                      key={el.id}
                      style={{
                        marginBottom: 12,
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                      }}
                    >
                      <span
                        style={{
                          fontSize: 13,
                          fontWeight: 600,
                          color: textColor,
                        }}
                      >
                        {el.label}
                      </span>
                      <div
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 12,
                          padding: "4px 10px",
                          borderRadius: d.fieldRadius ?? 10,
                          border: `1px solid ${d.borderColor || "#d1d5db"}`,
                          background: fieldBg,
                        }}
                      >
                        <button
                          type="button"
                          onClick={() => setQty((q) => Math.max(1, q - 1))}
                          style={{
                            border: 0,
                            background: "transparent",
                            color: textColor,
                            fontSize: 16,
                            cursor: "pointer",
                          }}
                        >
                          −
                        </button>
                        <strong style={{ minWidth: 16, textAlign: "center" }}>
                          {qty}
                        </strong>
                        <button
                          type="button"
                          onClick={() => setQty((q) => Math.min(10, q + 1))}
                          style={{
                            border: 0,
                            background: "transparent",
                            color: textColor,
                            fontSize: 16,
                            cursor: "pointer",
                          }}
                        >
                          +
                        </button>
                      </div>
                    </div>
                  );
                }

                if (el.type === "checkbox") {
                  return (
                    <div key={el.id} style={{ marginBottom: 10 }}>
                      <label
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 8,
                          padding: "9px 12px",
                          borderRadius: d.fieldRadius ?? 10,
                          border: `1px solid ${d.borderColor || "#e5e7eb"}`,
                          background: fieldBg,
                          fontSize: 13,
                          color: textColor,
                        }}
                      >
                        <input type="checkbox" disabled />
                        <span>
                          {el.label}
                          {el.required && (
                            <span style={{ color: "#ef4444" }}> *</span>
                          )}
                        </span>
                      </label>
                    </div>
                  );
                }

                return (
                  <div key={el.id} style={{ marginBottom: 10 }}>
                    <div
                      style={{
                        fontSize: 13,
                        fontWeight: 600,
                        marginBottom: 4,
                        color: textColor,
                      }}
                    >
                      {el.label}
                      {el.required && (
                        <span style={{ color: "#ef4444" }}> *</span>
                      )}
                    </div>
                    {el.type === "textarea" ? (
                      <textarea
                        readOnly
                        placeholder={el.placeholder || ""}
                        style={{
                          ...fieldStyle,
                          height: 74,
                          padding: "10px 12px",
                        }}
                      />
                    ) : el.type === "radio" || el.type === "checkboxes" ? (
                      <div
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 6,
                        }}
                      >
                        {(el.options && el.options.length
                          ? el.options
                          : ["Option 1", "Option 2"]
                        ).map((opt) => (
                          <div
                            key={opt}
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 8,
                              padding: "8px 12px",
                              borderRadius: d.fieldRadius ?? 10,
                              border: `1px solid ${d.borderColor || "#e5e7eb"}`,
                              background: fieldBg,
                              fontSize: 13,
                              color: textColor,
                            }}
                          >
                            <input
                              type={el.type === "radio" ? "radio" : "checkbox"}
                              disabled
                            />
                            <span>{opt}</span>
                          </div>
                        ))}
                      </div>
                    ) : el.type === "image" ? (
                      <div
                        style={{
                          padding: "10px 12px",
                          borderRadius: d.fieldRadius ?? 10,
                          border: `1px dashed ${d.borderColor || "#9ca3af"}`,
                          background: fieldBg,
                          fontSize: 12,
                          color: mutedColor,
                          textAlign: "center",
                        }}
                      >
                        Choose image (JPG, PNG, WEBP)
                      </div>
                    ) : el.type === "wilaya" ||
                      el.type === "commune" ||
                      el.type === "select" ? (
                      <select disabled style={fieldStyle}>
                        <option>{el.placeholder || el.label}</option>
                      </select>
                    ) : (
                      <input
                        readOnly
                        placeholder={el.placeholder || ""}
                        style={fieldStyle}
                      />
                    )}
                  </div>
                );
              })}

            {config.summary?.enabled !== false && (
              <div
                style={{
                  marginTop: 12,
                  marginBottom: 14,
                  padding: 12,
                  borderRadius: Math.max(6, (d.fieldRadius ?? 10) - 2),
                  border: `1px dashed ${d.borderColor || "#d1d5db"}`,
                  background: fieldBg,
                  fontSize: 13,
                }}
              >
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    color: mutedColor,
                    marginBottom: 4,
                  }}
                >
                  <span>{t.subtotal}</span>
                  <span>
                    {(itemPrice * qty).toLocaleString()} {t.currency}
                  </span>
                </div>
                {config.summary?.showShipping !== false && (
                  <div
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      color: mutedColor,
                      marginBottom: 6,
                    }}
                  >
                    <span>{t.shipping}</span>
                    <span>
                      {shippingFee} {t.currency}
                    </span>
                  </div>
                )}
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    borderTop: `1px solid ${d.borderColor || "#e5e7eb"}`,
                    paddingTop: 6,
                    fontSize: 15,
                    fontWeight: 700,
                    color: textColor,
                  }}
                >
                  <span>{t.total}</span>
                  <span style={{ color: accentColor }}>
                    {total.toLocaleString()} {t.currency}
                  </span>
                </div>
              </div>
            )}

            <button
              type="button"
              style={{
                width: "100%",
                height: (d.fieldHeight || 48) + 2,
                borderRadius: d.fieldRadius ?? 10,
                background: d.buttonColor || "#059669",
                color: d.buttonTextColor || "#ffffff",
                border: 0,
                fontWeight: 700,
                fontSize: 15,
                cursor: "default",
                boxShadow: "0 4px 12px rgba(0,0,0,0.12)",
              }}
            >
              {config.button?.text || "Order Now"} — {total.toLocaleString()}{" "}
              {t.currency}
            </button>

            {config.trustBadges?.enabled &&
              (config.trustBadges.items || []).length > 0 && (
                <div
                  style={{
                    display: "flex",
                    justifyContent: "center",
                    flexWrap: "wrap",
                    gap: 8,
                    marginTop: 10,
                    fontSize: 11,
                    color: mutedColor,
                  }}
                >
                  {config.trustBadges.items
                    .filter(Boolean)
                    .map((badge, idx) => (
                      <span key={idx}>✓ {badge}</span>
                    ))}
                </div>
              )}
          </div>

          {config.stickyBar?.enabled && viewport === "mobile" && (
            <div
              style={{
                marginTop: 12,
                padding: "10px 12px",
                borderRadius: 12,
                background: hexToRgba(d.bg || "#ffffff", 98),
                border: `1px solid ${d.borderColor || "#e5e7eb"}`,
                boxShadow: "0 -2px 12px rgba(0,0,0,0.08)",
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 10,
              }}
            >
              <div style={{ fontSize: 12, color: mutedColor }}>
                <div>{t.total}</div>
                <strong style={{ fontSize: 14, color: textColor }}>
                  {total.toLocaleString()} {t.currency}
                </strong>
              </div>
              <span
                style={{
                  padding: "8px 16px",
                  borderRadius: d.fieldRadius ?? 10,
                  background: d.buttonColor || "#059669",
                  color: d.buttonTextColor || "#ffffff",
                  fontSize: 13,
                  fontWeight: 700,
                }}
              >
                {config.stickyBar.text || config.button?.text || "Order Now"}
              </span>
            </div>
          )}
        </div>
      </div>
    </s-section>
  );
}

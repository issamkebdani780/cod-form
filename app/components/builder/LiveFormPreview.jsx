/* eslint-disable react/prop-types */
import { useEffect, useState } from "react";
import {
  buildFormLayoutItems,
  computeQuantityOffer,
  computeUpsellPrice,
} from "../../lib/offers";
import { SectionHeader } from "../ui";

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

// Sample choices for the preview's dropdowns (the storefront loads the real
// wilayas and communes).
const PREVIEW_CHOICES = {
  wilaya: {
    ar: ["01 أدرار", "02 الشلف", "09 البليدة", "16 الجزائر", "19 سطيف", "25 قسنطينة", "31 وهران", "35 بومرداس"],
    fr: ["01 Adrar", "02 Chlef", "09 Blida", "16 Alger", "19 Sétif", "25 Constantine", "31 Oran", "35 Boumerdès"],
    en: ["01 Adrar", "02 Chlef", "09 Blida", "16 Algiers", "19 Setif", "25 Constantine", "31 Oran", "35 Boumerdes"],
  },
  commune: {
    ar: ["الجزائر الوسطى", "باب الوادي", "بئر مراد رايس", "حيدرة", "القبة"],
    fr: ["Alger Centre", "Bab El Oued", "Bir Mourad Raïs", "Hydra", "Kouba"],
    en: ["Algiers Centre", "Bab El Oued", "Bir Mourad Rais", "Hydra", "Kouba"],
  },
};
const PREVIEW_SEARCH = { ar: "بحث", fr: "Rechercher", en: "Search" };

function PreviewChevron({ color, open }) {
  return (
    <svg
      viewBox="0 0 20 20"
      width="16"
      height="16"
      aria-hidden="true"
      style={{
        flexShrink: 0,
        color,
        transform: open ? "rotate(180deg)" : "none",
        transition: "transform 0.15s ease",
      }}
    >
      <path
        d="m5 7.5 5 5 5-5"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// The preview's dropdown, drawn like the storefront's: a field that opens a
// list under it, with a search box for long lists. Picking only changes the
// preview.
function PreviewSelect({ el, language, fieldStyle, design, colors }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState("");
  const lang = PREVIEW_SEARCH[language] ? language : "ar";
  const sample = PREVIEW_CHOICES[el.type];
  const choices = sample
    ? sample[lang]
    : el.options && el.options.length
      ? el.options
      : ["Option 1", "Option 2"];
  const searchable = el.type === "wilaya";
  const radius = design.fieldRadius ?? 10;
  const border = design.borderColor || "#e5e7eb";

  return (
    <div style={{ position: "relative" }}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        style={{
          ...fieldStyle,
          display: "flex",
          alignItems: "center",
          gap: 8,
          textAlign: "start",
          cursor: "pointer",
          font: "inherit",
          fontSize: fieldStyle.fontSize,
          borderColor: open ? colors.accent : undefined,
          boxShadow: open ? `0 0 0 3px ${hexToRgba(colors.accent, 18)}` : "none",
        }}
      >
        <span
          style={{
            flex: 1,
            minWidth: 0,
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
            color: picked ? colors.text : colors.muted,
          }}
        >
          {picked || el.placeholder || el.label}
        </span>
        <PreviewChevron color={colors.muted} open={open} />
      </button>
      {open && (
        <div
          style={{
            position: "absolute",
            top: "calc(100% + 6px)",
            insetInline: 0,
            zIndex: 5,
            background: colors.bg,
            color: colors.text,
            border: `1px solid ${border}`,
            borderRadius: Math.max(10, radius),
            boxShadow: "0 12px 32px rgba(15, 23, 42, 0.14)",
            overflow: "hidden",
          }}
        >
          {searchable && (
            <div style={{ padding: 8, borderBottom: `1px solid ${border}` }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 8,
                  height: 38,
                  padding: "0 10px",
                  borderRadius: Math.max(8, radius - 2),
                  border: `1px solid ${border}`,
                  background: colors.field,
                  color: colors.muted,
                  fontSize: 14,
                }}
              >
                <svg viewBox="0 0 20 20" width="15" height="15" aria-hidden="true">
                  <circle cx="9" cy="9" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.7" />
                  <path d="M13.2 13.2 17 17" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                </svg>
                {PREVIEW_SEARCH[lang]}
              </div>
            </div>
          )}
          <div style={{ padding: 6, maxHeight: 220, overflowY: "auto" }}>
            {choices.map((choice) => {
              const selected = choice === picked;
              return (
                <button
                  key={choice}
                  type="button"
                  onClick={() => {
                    setPicked(choice);
                    setOpen(false);
                  }}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    gap: 10,
                    width: "100%",
                    minHeight: 40,
                    padding: "8px 12px",
                    border: 0,
                    borderRadius: Math.max(6, radius - 4),
                    background: selected ? hexToRgba(colors.text, 6) : "transparent",
                    color: selected ? colors.accent : colors.text,
                    fontWeight: selected ? 600 : 400,
                    font: "inherit",
                    fontSize: 15,
                    textAlign: "start",
                    cursor: "pointer",
                  }}
                >
                  <span style={{ flex: 1 }}>{choice}</span>
                  {selected && (
                    <svg viewBox="0 0 20 20" width="16" height="16" aria-hidden="true">
                      <path
                        d="m5 10.5 3.2 3.2L15 7"
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="2"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </svg>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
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
    onlyDesk: "التوصيل متوفر فقط إلى مكتب شركة التوصيل (Stop desk)",
    onlyHome: "التوصيل متوفر فقط إلى المنزل",
    currency: "د.ج",
    free: "مجاني",
    discount: "التخفيض",
    upsellLine: "إضافة العرض الخاص",
    upsellAdd: "+ أضف للطلب",
    upsellAdded: "✓ تمت الإضافة",
    applyPromo: "تطبيق",
    freeShippingBadge: "توصيل مجاني ✓",
  },
  fr: {
    sampleProduct: "Baskets Classiques Pro",
    sampleVariant: "Noir / 42",
    subtotal: "Sous-total",
    shipping: "Livraison",
    total: "Total à payer",
    home: "Livraison à domicile",
    desk: "Point relais (Stop Desk)",
    onlyDesk: "Livraison disponible uniquement en point relais (Stop desk)",
    onlyHome: "Livraison disponible uniquement à domicile",
    currency: "DA",
    free: "Gratuit",
    discount: "Réduction",
    upsellLine: "Offre spéciale ajoutée",
    upsellAdd: "+ Ajouter",
    upsellAdded: "✓ Ajouté",
    applyPromo: "Appliquer",
    freeShippingBadge: "Livraison gratuite ✓",
  },
  en: {
    sampleProduct: "Classic Runner Sneakers",
    sampleVariant: "Black / 42",
    subtotal: "Subtotal",
    shipping: "Shipping",
    total: "Total",
    home: "Home delivery",
    desk: "Stop desk pickup",
    onlyDesk: "Delivery is only available to a stop desk",
    onlyHome: "Delivery is only available to your home",
    currency: "DZD",
    free: "Free",
    discount: "Discount",
    upsellLine: "Special offer add-on",
    upsellAdd: "+ Add to order",
    upsellAdded: "✓ Added",
    applyPromo: "Apply",
    freeShippingBadge: "Free shipping ✓",
  },
};

const EMPTY_TIERS = [];

// deliveryMethods: the merchant's delivery settings ({ homeEnabled,
// deskEnabled, homeLabel, deskLabel }); null shows both methods
export function LiveFormPreview({
  config,
  offers = null,
  currencyCode = "",
  deliveryMethods = null,
}) {
  const [pickedDelivery, setDelivery] = useState("home");
  const homeOn = deliveryMethods ? Boolean(deliveryMethods.homeEnabled) : true;
  const deskOn = deliveryMethods ? Boolean(deliveryMethods.deskEnabled) : true;
  // with one method, that one is used
  const delivery = homeOn && deskOn ? pickedDelivery : deskOn ? "desk" : "home";

  const qtyOffersEnabled = Boolean(offers?.quantityOffers?.enabled);
  const tiers = offers?.quantityOffers?.tiers || EMPTY_TIERS;
  const defaultTierQty =
    tiers.find((tier) => tier.isDefault)?.quantity || tiers[0]?.quantity || 1;

  const [qty, setQty] = useState(qtyOffersEnabled ? defaultTierQty : 1);
  const [bumpOn, setBumpOn] = useState(Boolean(offers?.upsell?.preselected));

  useEffect(() => {
    setBumpOn(Boolean(offers?.upsell?.preselected));
  }, [offers?.upsell?.preselected]);

  useEffect(() => {
    if (!qtyOffersEnabled) return;
    const exists = tiers.some((tier) => tier.quantity === qty);
    if (!exists) setQty(defaultTierQty);
  }, [qtyOffersEnabled, tiers, qty, defaultTierQty]);

  const d = config.design || {};
  const isRtl = config.language === "ar";
  const t = LABELS[config.language] || LABELS.ar;
  const cur = currencyCode || t.currency;
  const textColor = d.textColor || "#111827";
  const mutedColor = d.mutedColor || "#6b7280";
  const accentColor = d.accentColor || d.buttonColor || "#059669";
  const fieldBg = d.fieldBg || "#ffffff";

  const itemPrice = 3900;
  const activeQty = qtyOffersEnabled ? qty : qty;
  const tierCalc = qtyOffersEnabled
    ? computeQuantityOffer({
        unitPrice: itemPrice,
        quantity: activeQty,
        quantityOffers: offers.quantityOffers,
      })
    : {
        gross: itemPrice * activeQty,
        discount: 0,
        net: itemPrice * activeQty,
        freeShipping: false,
      };

  const upsellEnabled = Boolean(offers?.upsell?.enabled);
  // the variants the customer chooses among (sizes, colors…)
  const upsellChoices = Array.isArray(offers?.upsell?.variants)
    ? offers.upsell.variants
    : [];
  const upsellPricing = upsellEnabled
    ? computeUpsellPrice({
        originalPrice: offers.upsell.originalPrice || 1500,
        discountType: offers.upsell.discountType,
        discountValue: offers.upsell.discountValue,
      })
    : { originalPrice: 0, discount: 0, finalPrice: 0 };
  const upsellCharge = upsellEnabled && bumpOn ? upsellPricing.finalPrice : 0;

  const baseShippingFee =
    !homeOn && !deskOn ? 0 : delivery === "desk" ? 400 : 600;
  const shippingFee = tierCalc.freeShipping ? 0 : baseShippingFee;
  const total = tierCalc.net + upsellCharge + shippingFee;

  /** @type {import("react").CSSProperties} */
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

  /** @type {import("react").CSSProperties} */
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

  const elementsById = new Map((config.elements || []).map((el) => [el.id, el]));
  const layoutItems = offers
    ? buildFormLayoutItems(config.elements || [], offers)
    : [
        ...(config.elements || [])
          .filter((el) => el.visible)
          .map((el) => ({ kind: "field", id: el.id })),
        { kind: "anchor", id: "summary" },
      ];

  const renderQuantityOffersBlock = () => {
    if (!qtyOffersEnabled) return null;
    return (
      <div key="offer-quantityOffers" style={{ margin: "12px 0 14px" }}>
        {offers.quantityOffers.heading && (
          <div
            style={{
              fontWeight: 700,
              fontSize: 13,
              marginBottom: 8,
              color: textColor,
            }}
          >
            {offers.quantityOffers.heading}
          </div>
        )}
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {tiers.map((tier) => {
            const calc = computeQuantityOffer({
              unitPrice: itemPrice,
              quantity: tier.quantity,
              quantityOffers: { enabled: true, tiers: [tier] },
            });
            const active = activeQty === tier.quantity;
            return (
              <div
                key={tier.id}
                onClick={() => setQty(tier.quantity)}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === "Enter") setQty(tier.quantity);
                }}
                style={{
                  position: "relative",
                  padding: "11px 13px",
                  borderRadius: d.fieldRadius ?? 10,
                  background: active ? "rgba(5, 150, 105, 0.07)" : fieldBg,
                  border: active
                    ? `2px solid ${accentColor}`
                    : `1px solid ${d.borderColor || "#d1d5db"}`,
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
                      insetInlineEnd: 12,
                      padding: "2px 8px",
                      borderRadius: 999,
                      background: accentColor,
                      color: d.buttonTextColor || "#ffffff",
                      fontSize: 10,
                      fontWeight: 700,
                    }}
                  >
                    {tier.badge}
                  </span>
                )}
                <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                  <span
                    style={{
                      width: 15,
                      height: 15,
                      borderRadius: "50%",
                      border: active
                        ? `4px solid ${accentColor}`
                        : `1.5px solid ${mutedColor}`,
                      display: "inline-block",
                      flexShrink: 0,
                      boxSizing: "border-box",
                    }}
                  />
                  <div>
                    <div
                      style={{
                        fontWeight: 700,
                        fontSize: 13,
                        color: textColor,
                      }}
                    >
                      {tier.title}
                    </div>
                    {tier.subtitle && (
                      <div style={{ fontSize: 11, color: mutedColor }}>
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
                        {t.freeShippingBadge}
                      </span>
                    )}
                  </div>
                </div>
                <div style={{ textAlign: "end", flexShrink: 0 }} dir="ltr">
                  <strong style={{ fontSize: 13, color: accentColor }}>
                    {calc.net.toLocaleString()} {cur}
                  </strong>
                  {calc.discount > 0 && (
                    <div
                      style={{
                        fontSize: 11,
                        color: mutedColor,
                        textDecoration: "line-through",
                      }}
                    >
                      {calc.gross.toLocaleString()} {cur}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  const renderUpsellBlock = () => {
    if (!upsellEnabled) return null;
    return (
      <div
        key="offer-upsell"
        onClick={() => setBumpOn((b) => !b)}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === "Enter") setBumpOn((b) => !b);
        }}
        style={{
          margin: "12px 0 14px",
          borderRadius: d.fieldRadius ?? 12,
          border: bumpOn ? `2px solid ${accentColor}` : "2px dashed #f59e0b",
          background: fieldBg,
          overflow: "hidden",
          cursor: "pointer",
          boxShadow: bumpOn
            ? "0 4px 14px rgba(5, 150, 105, 0.14)"
            : "0 2px 10px rgba(245, 158, 11, 0.12)",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 8,
            padding: "9px 12px",
            background: bumpOn ? "#ecfdf5" : "#fffbeb",
            borderBottom: bumpOn
              ? "1px solid rgba(5, 150, 105, 0.22)"
              : "1px solid rgba(245, 158, 11, 0.25)",
          }}
        >
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              fontSize: 13,
              fontWeight: 700,
              color: "#111827",
            }}
          >
            <input type="checkbox" checked={bumpOn} readOnly />
            <span>{offers.upsell.heading || t.upsellLine}</span>
          </span>
          {offers.upsell.badge && (
            <span
              style={{
                padding: "2px 9px",
                borderRadius: 999,
                background: bumpOn ? accentColor : "#f59e0b",
                color: "#ffffff",
                fontSize: 10,
                fontWeight: 700,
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
            padding: "11px 12px",
          }}
        >
          {offers.upsell.imageUrl ? (
            <img
              src={offers.upsell.imageUrl}
              alt=""
              style={{
                width: 52,
                height: 52,
                borderRadius: 9,
                objectFit: "cover",
                flexShrink: 0,
                border: `1px solid ${d.borderColor || "#e5e7eb"}`,
              }}
            />
          ) : (
            <div
              style={{
                width: 52,
                height: 52,
                borderRadius: 9,
                background: "#f3f4f6",
                border: `1px solid ${d.borderColor || "#e5e7eb"}`,
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                fontSize: 11,
                color: mutedColor,
                flexShrink: 0,
              }}
            >
              IMG
            </div>
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ fontWeight: 700, fontSize: 13, color: textColor }}>
              {offers.upsell.productTitle || "Select an upsell product"}
            </div>
            {offers.upsell.description && (
              <div
                style={{
                  fontSize: 11,
                  color: mutedColor,
                  marginTop: 2,
                  lineHeight: 1.4,
                }}
              >
                {offers.upsell.description}
              </div>
            )}
            {(upsellChoices.length > 1 || upsellChoices[0]?.title) && (
              <div
                style={{ display: "flex", flexWrap: "wrap", gap: 5, marginTop: 6 }}
              >
                {upsellChoices.map((v, i) => (
                  <span
                    key={v.id}
                    style={{
                      padding: "2px 9px",
                      borderRadius: 999,
                      fontSize: 11,
                      fontWeight: 600,
                      border: `1px solid ${i === 0 ? accentColor : d.borderColor || "#d1d5db"}`,
                      background: i === 0 ? accentColor : fieldBg,
                      color: i === 0 ? d.buttonTextColor || "#ffffff" : textColor,
                    }}
                  >
                    {v.title || "—"}
                  </span>
                ))}
              </div>
            )}
          </div>
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              alignItems: "flex-end",
              gap: 4,
              flexShrink: 0,
            }}
          >
            <strong dir="ltr" style={{ fontSize: 13, color: accentColor }}>
              + {upsellPricing.finalPrice.toLocaleString()} {cur}
            </strong>
            {upsellPricing.discount > 0 && (
              <span
                dir="ltr"
                style={{
                  fontSize: 11,
                  color: mutedColor,
                  textDecoration: "line-through",
                }}
              >
                {upsellPricing.originalPrice.toLocaleString()} {cur}
              </span>
            )}
            <span
              style={{
                padding: "3px 9px",
                borderRadius: 999,
                fontSize: 10,
                fontWeight: 700,
                border: `1px solid ${accentColor}`,
                background: bumpOn ? accentColor : "transparent",
                color: bumpOn ? d.buttonTextColor || "#ffffff" : accentColor,
              }}
            >
              {bumpOn ? t.upsellAdded : t.upsellAdd}
            </span>
          </div>
        </div>
      </div>
    );
  };

  const renderPromoBlock = () => {
    if (!offers?.promos?.enabled) return null;
    return (
      <div
        key="offer-promos"
        style={{ display: "flex", gap: 8, margin: "12px 0" }}
      >
        <input
          readOnly
          placeholder={offers.promos.placeholder || "PROMO"}
          style={{ ...fieldStyle, flex: 1 }}
        />
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            padding: "0 14px",
            height: d.fieldHeight || 48,
            borderRadius: d.fieldRadius ?? 10,
            background: textColor,
            color: "#ffffff",
            fontSize: 13,
            fontWeight: 700,
            flexShrink: 0,
          }}
        >
          {t.applyPromo}
        </span>
      </div>
    );
  };

  const renderField = (el) => {
    if (!el) return null;
    if (el.type === "delivery") {
      const methods = [
        homeOn && {
          id: "home",
          label: deliveryMethods?.homeLabel || t.home,
          price: 600,
        },
        deskOn && {
          id: "desk",
          label: deliveryMethods?.deskLabel || t.desk,
          price: 400,
        },
      ].filter(Boolean);
      // the storefront hides the field when no method is offered
      if (methods.length === 0) return null;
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
            {methods.length === 1 && (
              <div
                style={{
                  padding: "8px 12px",
                  fontSize: 12,
                  fontWeight: 600,
                  color: textColor,
                  background: fieldBg,
                  border: `1px dashed ${accentColor}`,
                  borderRadius: 10,
                }}
              >
                {methods[0].id === "desk" ? t.onlyDesk : t.onlyHome}
              </div>
            )}
            {methods.map((opt) => {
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
                  <strong dir="ltr" style={{ color: accentColor }}>
                    {opt.price} {cur}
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
                    idx === 1 ? d.buttonTextColor || "#ffffff" : textColor,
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
      if (qtyOffersEnabled) return null;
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
              {activeQty}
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
              {el.required && <span style={{ color: "#ef4444" }}> *</span>}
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
          {el.required && <span style={{ color: "#ef4444" }}> *</span>}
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
          <PreviewSelect
            key={`${el.id}-${config.language}`}
            el={el}
            language={config.language}
            fieldStyle={fieldStyle}
            design={d}
            colors={{
              text: textColor,
              muted: mutedColor,
              accent: accentColor,
              field: fieldBg,
              bg: d.bg || "#ffffff",
            }}
          />
        ) : (
          <input
            readOnly
            placeholder={el.placeholder || ""}
            style={fieldStyle}
          />
        )}
      </div>
    );
  };

  const renderSummaryBox = () => {
    if (config.summary?.enabled === false) return null;
    return (
      <div
        key="anchor-summary"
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
          <span dir="ltr">
            {tierCalc.gross.toLocaleString()} {cur}
          </span>
        </div>
        {upsellCharge > 0 && (
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              color: mutedColor,
              marginBottom: 4,
            }}
          >
            <span>{t.upsellLine}</span>
            <span dir="ltr">
              +{upsellCharge.toLocaleString()} {cur}
            </span>
          </div>
        )}
        {tierCalc.discount > 0 && (
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              color: "#059669",
              fontWeight: 600,
              marginBottom: 4,
            }}
          >
            <span>{t.discount}</span>
            <span dir="ltr">
              -{tierCalc.discount.toLocaleString()} {cur}
            </span>
          </div>
        )}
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
            {shippingFee === 0 ? (
              <span
                style={{
                  padding: "1px 8px",
                  borderRadius: 999,
                  background: "#d1fae5",
                  color: "#065f46",
                  fontSize: 11,
                  fontWeight: 700,
                }}
              >
                {t.free}
              </span>
            ) : (
              <span dir="ltr">
                {shippingFee} {cur}
              </span>
            )}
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
          <span dir="ltr" style={{ color: accentColor }}>
            {total.toLocaleString()} {cur}
          </span>
        </div>
      </div>
    );
  };

  const trustItems = (config.trustBadges?.items || []).filter(Boolean);
  const safeBtnColor = /^#[0-9a-fA-F]{3,8}$/.test(d.buttonColor || "")
    ? d.buttonColor
    : "#059669";
  const ctaAnimation =
    d.buttonAnimation === "pulse"
      ? "cod-preview-pulse 2.4s infinite"
      : d.buttonAnimation === "shake"
        ? "cod-preview-shake 3.5s infinite"
        : undefined;

  return (
    <s-section>
      <SectionHeader title="Live storefront preview" subtitle="What your customers see." />
      <style>{`
        @keyframes cod-preview-pulse {
          0%, 100% { box-shadow: 0 4px 12px rgba(0,0,0,0.12), 0 0 0 0 color-mix(in srgb, ${safeBtnColor} 38%, transparent); }
          50% { box-shadow: 0 4px 12px rgba(0,0,0,0.12), 0 0 0 8px transparent; }
        }
        @keyframes cod-preview-shake {
          0%, 84%, 100% { transform: translateX(0); }
          88% { transform: translateX(-3px); }
          92% { transform: translateX(3px); }
          96% { transform: translateX(-2px); }
        }
        @media (prefers-reduced-motion: reduce) {
          .cod-preview-cta { animation: none !important; }
        }
      `}</style>
      <div
        dir={isRtl ? "rtl" : "ltr"}
        style={{
          width: "100%",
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
                className="cod-preview-cta"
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
                  animation: ctaAnimation,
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
                      {t.sampleVariant} × {activeQty}
                    </div>
                  </div>
                  <strong dir="ltr" style={{ fontSize: 14, color: accentColor }}>
                    {tierCalc.net.toLocaleString()} {cur}
                  </strong>
                </div>
              )}

            {layoutItems.map((item) => {
              if (item.kind === "offer") {
                if (item.key === "quantityOffers") {
                  return renderQuantityOffersBlock();
                }
                if (item.key === "upsell") {
                  return renderUpsellBlock();
                }
                if (item.key === "promos") {
                  return renderPromoBlock();
                }
                return null;
              }
              if (item.kind === "field") {
                return renderField(elementsById.get(item.id));
              }
              if (item.kind === "anchor" && item.id === "summary") {
                return renderSummaryBox();
              }
              return null;
            })}

            <button
              type="button"
              className="cod-preview-cta"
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
                animation: ctaAnimation,
              }}
            >
              {config.button?.text || "Order Now"} — {total.toLocaleString()}{" "}
              {cur}
            </button>

            {config.trustBadges?.enabled && trustItems.length > 0 && (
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
                {trustItems.map((badge, idx) => (
                  <span key={idx}>✓ {badge}</span>
                ))}
              </div>
            )}
          </div>

          {config.stickyBar?.enabled && (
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
                <strong dir="ltr" style={{ fontSize: 14, color: textColor }}>
                  {total.toLocaleString()} {cur}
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
    </s-section>
  );
}

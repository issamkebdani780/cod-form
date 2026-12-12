/* eslint-disable react/prop-types */
import { formatMoney, formatPromoBenefit } from "../../lib/orders";

function OfferPill({ children, bg, color, border, title }) {
  return (
    <span
      title={title}
      style={{
        display: "inline-flex",
        alignItems: "center",
        maxWidth: 220,
        padding: "2px 8px",
        borderRadius: 999,
        fontSize: 11,
        fontWeight: 600,
        lineHeight: 1.35,
        background: bg,
        color,
        border: `1px solid ${border}`,
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
      }}
    >
      {children}
    </span>
  );
}

/** What an order got from Smart Offers: bundle, upsell, promo code. */
export function getOrderOfferFlags(order) {
  const offerMeta = order.offerMeta;
  const hasSmartOffer = Boolean(
    offerMeta &&
      (offerMeta.tierDiscount > 0 ||
        offerMeta.tierFreeShipping ||
        (offerMeta.tierTitle && offerMeta.tierQuantity > 1)),
  );
  const hasPromo = Boolean(offerMeta?.promoCode);
  const hasLegacyDiscountOnly =
    order.discount > 0 && !hasSmartOffer && !hasPromo;
  return {
    hasSmartOffer,
    hasPromo,
    hasLegacyDiscountOnly,
    freeShipByOffer: Boolean(
      offerMeta?.tierFreeShipping || offerMeta?.promoFreeShipping,
    ),
    hasAnyBadge:
      hasSmartOffer ||
      Boolean(order.upsellTitle) ||
      hasPromo ||
      hasLegacyDiscountOnly,
  };
}

/** The offer pills of an order, or nothing when it used no offer. */
export function OrderOfferBadges({ order, currencyCode }) {
  const offerMeta = order.offerMeta;
  const { hasSmartOffer, hasPromo, hasLegacyDiscountOnly, hasAnyBadge } =
    getOrderOfferFlags(order);
  if (!hasAnyBadge) return null;
  const promoBenefit = formatPromoBenefit(offerMeta, currencyCode);

  return (
    <div
      style={{
        display: "flex",
        flexWrap: "wrap",
        gap: 4,
        marginTop: 2,
      }}
    >
      {hasSmartOffer && (
        <OfferPill
          bg="#eff6ff"
          color="#1d4ed8"
          border="#bfdbfe"
          title={offerMeta.tierTitle || `Bundle ×${offerMeta.tierQuantity}`}
        >
          Offer: {offerMeta.tierTitle || `${offerMeta.tierQuantity}×`}
        </OfferPill>
      )}
      {order.upsellTitle && (
        <OfferPill
          bg="#ecfdf5"
          color="#047857"
          border="#a7f3d0"
          title={`1-Click Upsell: ${order.upsellTitle}`}
        >
          Upsell: {order.upsellTitle}
        </OfferPill>
      )}
      {hasPromo && (
        <OfferPill
          bg="#fffbeb"
          color="#b45309"
          border="#fde68a"
          title={`Promo code ${offerMeta.promoCode}${promoBenefit ? ` (${promoBenefit})` : ""}`}
        >
          Promo: {offerMeta.promoCode}
          {promoBenefit ? ` (${promoBenefit})` : ""}
        </OfferPill>
      )}
      {hasLegacyDiscountOnly && (
        <OfferPill
          bg="#fffbeb"
          color="#b45309"
          border="#fde68a"
          title={`Discount applied: -${formatMoney(order.discount, currencyCode)}`}
        >
          {order.upsellTitle
            ? `Discount -${formatMoney(order.discount, currencyCode)}`
            : `Offer / Promo (-${formatMoney(order.discount, currencyCode)})`}
        </OfferPill>
      )}
    </div>
  );
}

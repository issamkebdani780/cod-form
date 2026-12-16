/* eslint-disable react/prop-types */
// The order status picker: a pill in the colour of the status (the same tones
// as the status badges), with the browser's own <select> laid over it, so a
// phone opens its native picker. Styles: .ct-status in app/styles/ui.css.
import { MANUAL_ORDER_STATUSES, ORDER_STATUS_MAP } from "../../lib/orders";

/**
 * @param {{ value: string, onChange: (status: string) => void, label: string, disabled?: boolean, size?: "sm" | "lg" }} props
 */
export function StatusSelect({ value, onChange, label, disabled, size = "sm" }) {
  const meta = ORDER_STATUS_MAP[value] || { label: value, tone: "neutral" };
  // a status that can't be picked by hand (e.g. waiting for the upload) is
  // still shown as the current one
  const manual = MANUAL_ORDER_STATUSES.includes(value);
  return (
    <span
      className={`ct-status ct-status--${meta.tone} ct-status--${size}${disabled ? " is-disabled" : ""}`}
    >
      <span className="ct-status__dot" aria-hidden="true" />
      <span className="ct-status__label" aria-hidden="true">
        {meta.label}
      </span>
      <svg className="ct-status__chevron" viewBox="0 0 20 20" aria-hidden="true">
        <path
          d="M6 8l4 4 4-4"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <select
        aria-label={label}
        value={value}
        disabled={disabled || undefined}
        onChange={(e) => onChange(e.target.value)}
      >
        {!manual && (
          <option value={value} disabled>
            {meta.label}
          </option>
        )}
        {MANUAL_ORDER_STATUSES.map((code) => (
          <option key={code} value={code}>
            {ORDER_STATUS_MAP[code]?.label || code}
          </option>
        ))}
      </select>
    </span>
  );
}

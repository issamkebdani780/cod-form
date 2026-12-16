/* eslint-disable react/prop-types */
// The order status picker: a pill in the colour of the status (the same tones
// as the status badges) that opens the app's own list (components/Dropdown.jsx).
// Styles: .ct-status in app/styles/ui.css.
import { MANUAL_ORDER_STATUSES, ORDER_STATUS_MAP } from "../../lib/orders";
import { Dropdown } from "../Dropdown";

/**
 * @param {{ value: string, onChange: (status: string) => void, label: string, disabled?: boolean, size?: "sm" | "lg" }} props
 */
export function StatusSelect({ value, onChange, label, disabled, size = "sm" }) {
  const meta = ORDER_STATUS_MAP[value] || { label: value, tone: "neutral" };
  // a status that can't be picked by hand (e.g. waiting for the upload) is
  // still shown as the current one
  const manual = MANUAL_ORDER_STATUSES.includes(value);
  return (
    <Dropdown
      label={label}
      value={value}
      disabled={disabled}
      onChange={onChange}
      triggerClassName={`ct-status ct-status--${meta.tone} ct-status--${size}`}
      triggerContent={
        <>
          <span className="ct-status__dot" aria-hidden="true" />
          <span className="ct-status__label">{meta.label}</span>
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
        </>
      }
    >
      {!manual && (
        <s-option value={value} disabled>
          {meta.label}
        </s-option>
      )}
      {MANUAL_ORDER_STATUSES.map((code) => (
        <s-option key={code} value={code}>
          {ORDER_STATUS_MAP[code]?.label || code}
        </s-option>
      ))}
    </Dropdown>
  );
}

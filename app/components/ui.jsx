/* eslint-disable react/prop-types */
// The building blocks of the admin pages' look (styles: app/styles/ui.css,
// loaded by routes/app.jsx). Design only: no data, no actions of their own.
// Text-first on purpose: no icon set; a picture (a logo, a step number) only
// where it says something.

/** @typedef {import("react").ReactNode} Node */

/**
 * A small square holding a picture (a logo, a step number...).
 * @param {{ tone?: "neutral" | "done", size?: "sm" | "lg", children?: Node }} props
 */
export function Picture({ tone = "neutral", size, children }) {
  return (
    <span
      className={`ct-pic ct-pic--${tone}${size ? ` ct-pic--${size}` : ""}`}
      aria-hidden="true"
    >
      {children}
    </span>
  );
}

/**
 * The header of a section: title, one line under it, and buttons on the right
 * (under it on a phone).
 * @param {{ picture?: Node, title: Node, badge?: Node, subtitle?: Node, actions?: Node, flush?: boolean }} props
 */
export function SectionHeader({
  picture,
  title,
  badge,
  subtitle,
  actions,
  flush,
}) {
  return (
    <div className={`ct-head${flush ? " ct-head--flush" : ""}`}>
      {picture && <Picture>{picture}</Picture>}
      <div className="ct-head__text">
        <h2 className="ct-head__title">
          {title}
          {badge}
        </h2>
        {subtitle && <p className="ct-head__sub">{subtitle}</p>}
      </div>
      {actions && <div className="ct-head__actions">{actions}</div>}
    </div>
  );
}

/**
 * The first card of a page: what the page is for.
 * @param {{ picture?: Node, title?: Node, children?: Node, actions?: Node }} props
 */
export function PageIntro({ picture, title, children, actions }) {
  return (
    <div className="ct-intro">
      {picture && <Picture size="lg">{picture}</Picture>}
      <div className="ct-intro__text">
        {title && <p className="ct-intro__title">{title}</p>}
        <p className="ct-intro__sub">{children}</p>
      </div>
      {actions && <div className="ct-head__actions">{actions}</div>}
    </div>
  );
}

/**
 * Tabs drawn as pills: the chosen one is dark. Scrolls sideways on a phone
 * (or fills the width with `fill`).
 *   options: [{ value, label, count?, disabled? }]
 * @param {{ options: { value: string, label: Node, count?: Node, disabled?: boolean }[], value: string, onChange: (value: string) => void, label?: string, fill?: boolean }} props
 */
export function Segmented({ options, value, onChange, label, fill }) {
  return (
    <div
      role="tablist"
      aria-label={label}
      className={`ct-seg${fill ? " ct-seg--fill" : ""}`}
    >
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={value === o.value}
          disabled={o.disabled || undefined}
          className="ct-seg__btn"
          onClick={() => onChange(o.value)}
        >
          {o.label}
          {o.count !== undefined && o.count !== null && (
            <span className="ct-seg__count">{o.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

/**
 * A bordered row: title (+ badge), one line under it, then its buttons,
 * aligned left under the text.
 * @param {{ picture?: Node, pictureTone?: "neutral" | "done", title: Node, badge?: Node, subtitle?: Node, actions?: Node, children?: Node, muted?: boolean, done?: boolean }} props
 */
export function Tile({
  picture,
  pictureTone,
  title,
  badge,
  subtitle,
  actions,
  children,
  muted,
  done,
}) {
  return (
    <div
      className={`ct-tile${muted ? " ct-tile--muted" : ""}${done ? " ct-tile--done" : ""}`}
    >
      {picture && <Picture tone={pictureTone}>{picture}</Picture>}
      <div className="ct-tile__body">
        <div className="ct-tile__title">
          {title}
          {badge}
        </div>
        {subtitle && <div className="ct-tile__sub">{subtitle}</div>}
        {children}
        {actions && <div className="ct-tile__actions">{actions}</div>}
      </div>
    </div>
  );
}

/**
 * A metric: label, big value, one line under it.
 * @param {{ label: Node, value: Node, subtext?: Node, status?: "success" | "critical" }} props
 */
export function StatCard({ label, value, subtext, status }) {
  return (
    <div className={`ct-stat${status ? ` ct-stat--${status}` : ""}`}>
      <div className="ct-stat__label">{label}</div>
      <div className="ct-stat__value">{value}</div>
      {subtext && <div className="ct-stat__sub">{subtext}</div>}
    </div>
  );
}

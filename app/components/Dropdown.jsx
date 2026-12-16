/* eslint-disable react/prop-types */
// The admin's dropdown: a field that opens a list under it, with a search box
// when the list is long (wilayas, communes...). Replaces the browser's own
// select everywhere through PSelect (components/PolarisControls.jsx), with the
// same props and <s-option value="...">Label</s-option> children.
// Styles: .ct-dd in app/styles/ui.css.
import {
  Children,
  Fragment,
  isValidElement,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";

// the list gets a search box from this many choices
const SEARCH_FROM = 8;
const PANEL_MAX_HEIGHT = 320;

const textOf = (node) => {
  if (node == null || typeof node === "boolean") return "";
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join("");
  if (isValidElement(node)) return textOf(/** @type {any} */ (node.props).children);
  return "";
};

// the <s-option> children, flattened (they may come from .map() or fragments)
function readOptions(children) {
  const out = [];
  const walk = (nodes) =>
    Children.forEach(nodes, (child) => {
      if (!isValidElement(child)) return;
      const props = /** @type {any} */ (child.props);
      if (child.type === Fragment) return walk(props.children);
      if (child.type === "s-option" || child.type === "option") {
        out.push({
          value: props.value == null ? "" : String(props.value),
          label: textOf(props.children),
          disabled: Boolean(props.disabled),
        });
      }
    });
  walk(children);
  return out;
}

// search: no case, no accents, Arabic letter variants folded
export const foldText = (s) =>
  String(s || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ًͯ-ٰٟ]/g, "")
    .replace(/[أإآ]/g, "ا")
    .replace(/ة/g, "ه")
    .replace(/ى/g, "ي");

function Chevron() {
  return (
    <svg className="ct-dd__chevron" viewBox="0 0 20 20" aria-hidden="true">
      <path
        d="M6 8l4 4 4-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * `triggerClassName` + `triggerContent` draw the button another way (the
 * order status pill); the label is then for screen readers only.
 * @param {{ label: string, value?: string | number | null, onChange?: (value: string) => void, disabled?: boolean, details?: import("react").ReactNode, labelAccessibilityVisibility?: "visible" | "exclusive", placeholder?: string, triggerClassName?: string, triggerContent?: import("react").ReactNode, children?: import("react").ReactNode }} props
 */
export function Dropdown({
  label,
  value,
  onChange,
  disabled = false,
  details,
  labelAccessibilityVisibility,
  placeholder,
  triggerClassName,
  triggerContent,
  children,
}) {
  const uid = useId();
  const ids = {
    label: `${uid}-label`,
    trigger: `${uid}-trigger`,
    list: `${uid}-list`,
    details: `${uid}-details`,
  };
  const options = useMemo(() => readOptions(children), [children]);
  const current = value == null ? "" : String(value);
  const selected = options.find((o) => o.value === current);
  const custom = Boolean(triggerContent);
  const hideLabel = custom || labelAccessibilityVisibility === "exclusive";

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(-1);
  const [place, setPlace] = useState(null); // { top|bottom, left, width, up }
  const triggerRef = useRef(null);
  const panelRef = useRef(null);
  const searchRef = useRef(null);
  const listRef = useRef(null);

  const searchable = options.length >= SEARCH_FROM;
  const shown = useMemo(() => {
    const q = foldText(query.trim());
    return q ? options.filter((o) => foldText(o.label).includes(q)) : options;
  }, [options, query]);

  const measure = useCallback(() => {
    const el = triggerRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const below = window.innerHeight - r.bottom;
    const up = below < Math.min(PANEL_MAX_HEIGHT, 240) && r.top > below;
    // the list stays inside the screen: at least the trigger's width (220px
    // for small triggers), lined up with the trigger's right edge when it
    // would run past the screen's edge
    const gap = 8;
    const room = window.innerWidth - gap * 2;
    const width = Math.min(Math.max(r.width, 220), room);
    let left = r.left;
    if (left + width > window.innerWidth - gap) left = r.right - width;
    left = Math.min(Math.max(left, gap), window.innerWidth - gap - width);
    setPlace({
      left,
      width,
      up,
      top: up ? undefined : r.bottom + 6,
      bottom: up ? window.innerHeight - r.top + 6 : undefined,
      maxHeight: Math.max(160, Math.min(PANEL_MAX_HEIGHT, (up ? r.top : below) - 16)),
    });
  }, []);

  const close = useCallback((refocus) => {
    setOpen(false);
    setQuery("");
    if (refocus) triggerRef.current?.focus();
  }, []);

  const openList = () => {
    if (disabled) return;
    measure();
    setQuery("");
    setActive(Math.max(0, options.findIndex((o) => o.value === current)));
    setOpen(true);
  };

  const choose = (option) => {
    if (!option || option.disabled) return;
    if (option.value !== current) onChange?.(option.value);
    close(true);
  };

  // where the list goes, and keeping it there while the page scrolls
  useLayoutEffect(() => {
    if (!open) return undefined;
    measure();
    const onMove = (e) => {
      if (panelRef.current && panelRef.current.contains(e.target)) return;
      measure();
    };
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open, measure]);

  // a click outside closes it
  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (triggerRef.current?.contains(e.target)) return;
      if (panelRef.current?.contains(e.target)) return;
      close(false);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open, close]);

  // the search (or the list) takes the keyboard when it opens; on a touch
  // screen the search waits for a tap, so the keyboard doesn't cover the list
  useEffect(() => {
    if (!open) return;
    const fine = window.matchMedia?.("(pointer: fine)").matches;
    if (searchable && fine) searchRef.current?.focus();
    else listRef.current?.focus();
  }, [open, searchable]);

  // the active option stays in view
  useEffect(() => {
    if (!open || active < 0) return;
    listRef.current
      ?.querySelector(`[data-index="${active}"]`)
      ?.scrollIntoView?.({ block: "nearest" });
  }, [open, active]);

  const move = (delta) => {
    if (!shown.length) return;
    let i = active;
    for (let n = 0; n < shown.length; n++) {
      i = (i + delta + shown.length) % shown.length;
      if (!shown[i].disabled) break;
    }
    setActive(i);
  };

  const onKeys = (e) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      move(1);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      move(-1);
    } else if (e.key === "Home") {
      e.preventDefault();
      setActive(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActive(shown.length - 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      choose(shown[active]);
    } else if (e.key === "Escape") {
      e.preventDefault();
      close(true);
    } else if (e.key === "Tab") {
      close(false);
    }
  };

  const activeId = open && shown[active] ? `${uid}-opt-${active}` : undefined;

  const panel =
    open && place
      ? createPortal(
          <div
            ref={panelRef}
            className={`ct-dd__panel${place.up ? " is-up" : ""}`}
            style={{
              left: place.left,
              width: place.width,
              top: place.top,
              bottom: place.bottom,
              maxHeight: place.maxHeight,
            }}
          >
            {searchable && (
              <div className="ct-dd__search">
                <svg viewBox="0 0 20 20" aria-hidden="true">
                  <circle cx="9" cy="9" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.7" />
                  <path d="M13.2 13.2 17 17" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" />
                </svg>
                <input
                  ref={searchRef}
                  type="search"
                  placeholder="Search"
                  aria-label={`Search ${label}`}
                  aria-controls={ids.list}
                  aria-activedescendant={activeId}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActive(0);
                  }}
                  onKeyDown={onKeys}
                />
              </div>
            )}
            <ul
              ref={listRef}
              id={ids.list}
              role="listbox"
              tabIndex={-1}
              aria-labelledby={ids.label}
              aria-activedescendant={searchable ? undefined : activeId}
              className="ct-dd__list"
              onKeyDown={onKeys}
            >
              {shown.map((o, i) => (
                // keys are handled by the list (aria-activedescendant)
                // eslint-disable-next-line jsx-a11y/click-events-have-key-events
                <li
                  key={`${o.value}-${i}`}
                  id={`${uid}-opt-${i}`}
                  data-index={i}
                  data-value={o.value}
                  role="option"
                  aria-selected={o.value === current}
                  aria-disabled={o.disabled || undefined}
                  className={`ct-dd__option${i === active ? " is-active" : ""}${o.value === current ? " is-selected" : ""}${o.disabled ? " is-disabled" : ""}`}
                  onPointerEnter={() => setActive(i)}
                  onClick={() => choose(o)}
                >
                  <span className="ct-dd__option-text">{o.label || "—"}</span>
                  {o.value === current && (
                    <svg className="ct-dd__check" viewBox="0 0 20 20" aria-hidden="true">
                      <path d="m5 10.5 3.2 3L15 6.5" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  )}
                </li>
              ))}
            </ul>
            {shown.length === 0 && <div className="ct-dd__empty">No results</div>}
          </div>,
          document.body,
        )
      : null;

  const shownText = selected ? selected.label : placeholder || "";

  return (
    <div
      className={`ct-dd${custom ? " ct-dd--inline" : ""}${disabled ? " is-disabled" : ""}`}
      data-label={label}
    >
      <label
        id={ids.label}
        htmlFor={ids.trigger}
        className={hideLabel ? "ct-visually-hidden" : "ct-dd__label"}
      >
        {label}
      </label>
      <button
        ref={triggerRef}
        id={ids.trigger}
        type="button"
        className={`${custom ? triggerClassName || "" : "ct-dd__trigger"}${open ? " is-open" : ""}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? ids.list : undefined}
        aria-labelledby={`${ids.label} ${ids.trigger}`}
        aria-describedby={details ? ids.details : undefined}
        disabled={disabled || undefined}
        onClick={() => (open ? close(false) : openList())}
        onKeyDown={(e) => {
          if (!open && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
            e.preventDefault();
            openList();
          }
        }}
      >
        {custom ? (
          triggerContent
        ) : (
          <>
            {!hideLabel && (
              <span className="ct-dd__inner-label" aria-hidden="true">
                {label}
              </span>
            )}
            <span className={`ct-dd__value${selected ? "" : " is-placeholder"}`}>
              {shownText || "\u00a0"}
            </span>
            <Chevron />
          </>
        )}
      </button>
      {details && (
        <div id={ids.details} className="ct-dd__details">
          {details}
        </div>
      )}
      {panel}
    </div>
  );
}

/* eslint-disable react/prop-types */
import { useMemo, useRef, useState } from "react";
import { PNumberField, PSearchField } from "../PolarisControls";
import { priceProblem } from "../../lib/shippingRules";

// wilaya | home delivery | stop desk
const COLUMNS =
  "minmax(190px, 1.1fr) minmax(230px, 1.3fr) minmax(290px, 1.6fr)";

/** @type {import("react").CSSProperties} */
const linkStyle = {
  background: "none",
  border: "none",
  padding: 0,
  color: "#005bd3",
  cursor: "pointer",
  fontSize: 14,
  whiteSpace: "nowrap",
};

/** @type {import("react").CSSProperties} */
const rowStyle = {
  display: "grid",
  gridTemplateColumns: COLUMNS,
  gap: 16,
  alignItems: "center",
  padding: "10px 16px",
  borderBottom: "1px solid #ebebeb",
};

// on/off switch (dark when on)
function Toggle({ checked, disabled, label, onChange }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      style={{
        position: "relative",
        width: 40,
        height: 24,
        flexShrink: 0,
        borderRadius: 12,
        border: "none",
        padding: 0,
        background: checked ? "#303030" : "#c9cccf",
        cursor: disabled ? "default" : "pointer",
        opacity: disabled ? 0.45 : 1,
        transition: "background .15s",
      }}
    >
      <span
        style={{
          position: "absolute",
          top: 3,
          left: checked ? 19 : 3,
          width: 18,
          height: 18,
          borderRadius: "50%",
          background: "#fff",
          boxShadow: "0 1px 2px rgba(0,0,0,.25)",
          transition: "left .15s",
        }}
      />
    </button>
  );
}

// "DZD [ 450 ]"; red when the price can't be used (Save refuses it)
function PriceBox({ value, enabled, label, hint, onChange }) {
  const bad = enabled && priceProblem(value) !== "";
  return (
    <div style={{ flex: 1, minWidth: 110 }}>
      <label
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          height: 38,
          padding: "0 12px",
          borderRadius: 8,
          border: bad ? "2px solid #d72c0d" : "1px solid #8a8a8a",
          background: !enabled ? "#f7f7f7" : bad ? "#fff4f4" : "#fdfdfd",
          opacity: enabled ? 1 : 0.6,
          boxSizing: "border-box",
        }}
      >
        <span style={{ color: "#616161", fontSize: 14 }}>DZD</span>
        <input
          type="text"
          inputMode="numeric"
          aria-label={label}
          aria-invalid={bad}
          placeholder="Off"
          disabled={!enabled}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          style={{
            flex: 1,
            minWidth: 0,
            border: "none",
            outline: "none",
            background: "transparent",
            fontSize: 14,
            color: "#303030",
          }}
        />
      </label>
      {hint && (
        <div style={{ fontSize: 11, color: "#8a8a8a", marginTop: 3 }}>
          {hint}
        </div>
      )}
    </div>
  );
}

function ApplyAll({ disabled, label, onClick }) {
  return (
    <button
      type="button"
      style={{ ...linkStyle, opacity: disabled ? 0.4 : 1 }}
      disabled={disabled}
      aria-label={label}
      onClick={onClick}
    >
      Apply All
    </button>
  );
}

export function WilayaRatesTable({
  source,
  form,
  onSetRow,
  onUseCompanyPrices,
  onApplyBulk,
  onAddMargin,
  onSetDeskOn,
  onSetAllDesks,
}) {
  const [search, setSearch] = useState("");
  const [margin, setMargin] = useState("100");
  // wilayas whose communes are shown
  const [open, setOpen] = useState(() => new Set());
  // stop desk switched on but no price typed yet
  const [deskWanted, setDeskWanted] = useState(() => new Set());
  // the stop desk price before it was switched off, to put it back
  const lastDesk = useRef({});
  const feeLabel = source.isDefault ? "Default" : "Company";

  const toggleOpen = (code, value) =>
    setOpen((prev) => {
      const next = new Set(prev);
      const show = value ?? !next.has(code);
      if (show) next.add(code);
      else next.delete(code);
      return next;
    });
  const setWanted = (code, on) =>
    setDeskWanted((prev) => {
      const next = new Set(prev);
      if (on) next.add(code);
      else next.delete(code);
      return next;
    });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return source.wilayas;
    return source.wilayas.filter(
      (w) =>
        String(w.code).padStart(2, "0").includes(q) ||
        w.name.toLowerCase().includes(q),
    );
  }, [source.wilayas, search]);

  const usable = (value) =>
    String(value ?? "").trim() !== "" && priceProblem(value) === "";

  return (
    <s-section>
      <s-stack direction="block" gap="base">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "baseline",
            gap: 12,
          }}
        >
          <s-heading>Manage pricing</s-heading>
          <s-text color="subdued">{source.wilayas.length} wilayas</s-text>
        </div>

        <s-text color="subdued" fontSize="small">
          Leave a price empty to turn that method off in a wilaya; enter{" "}
          <strong>0</strong> for free delivery. Open a wilaya to choose the
          communes where customers can pick up their parcel
          {source.isDefault
            ? " (any commune, since no delivery company is connected)"
            : " (among your delivery company's stop desks)"}
          : customers choose one of them in the form.
        </s-text>

        <s-grid
          gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 260px), 1fr))"
          gap="base"
          alignItems="end"
        >
          <PSearchField
            label="Filter wilayas"
            labelAccessibilityVisibility="exclusive"
            placeholder="Search by wilaya code or name (e.g. 16, Alger, Oran)..."
            value={search}
            onChange={(val) => setSearch(val)}
          />
          <s-stack direction="inline" gap="small" alignItems="end">
            <s-button variant="secondary" onClick={onUseCompanyPrices}>
              {source.isDefault ? "Reset to default" : "Copy carrier rates"}
            </s-button>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 6 }}>
              <PNumberField
                label="Margin over carrier (DZD)"
                value={margin}
                min={-1000}
                max={5000}
                step={50}
                onChange={(val) => setMargin(val)}
              />
              <s-button
                variant="secondary"
                onClick={() => onAddMargin(Number(margin) || 0)}
              >
                Apply margin
              </s-button>
            </div>
          </s-stack>
        </s-grid>

        <div
          style={{
            border: "1px solid #e3e3e3",
            borderRadius: 12,
            maxHeight: 620,
            overflow: "auto",
            background: "#fff",
          }}
        >
          <div style={{ minWidth: 760 }}>
            <div
              style={{
                ...rowStyle,
                position: "sticky",
                top: 0,
                zIndex: 1,
                background: "#f7f7f7",
                fontSize: 13,
                fontWeight: 600,
                color: "#616161",
                padding: "8px 16px",
              }}
            >
              <span>Wilaya</span>
              <span>Home delivery</span>
              <span>Stop desk</span>
            </div>

            {filtered.map((w) => {
              const row = form.rows[w.code] || {
                home: "",
                desk: "",
                deskCommunes: null,
              };
              const fee = source.fees[w.code];
              const pool = w.deskPool || w.deskNames || [];
              const chosen = Array.isArray(row.deskCommunes)
                ? row.deskCommunes
                : w.deskNames || [];
              const isOpen = open.has(w.code);
              const deskOn =
                String(row.desk ?? "").trim() !== "" || deskWanted.has(w.code);
              const canDesk = pool.length > 0;

              const switchDesk = (on) => {
                if (on) {
                  const back =
                    lastDesk.current[w.code] ||
                    (fee && fee.desk > 0 ? String(fee.desk) : "");
                  setWanted(w.code, true);
                  onSetRow(w.code, { desk: back });
                  // no stop desk chosen yet: show the communes to choose from
                  if (chosen.length === 0) toggleOpen(w.code, true);
                } else {
                  lastDesk.current[w.code] = row.desk;
                  setWanted(w.code, false);
                  onSetRow(w.code, { desk: "" });
                }
              };

              return (
                <div key={w.code} data-wilaya={w.code}>
                  <div style={rowStyle}>
                    <div
                      style={{ display: "flex", alignItems: "center", gap: 8 }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, color: "#303030" }}>
                          <span style={{ color: "#8a8a8a", fontWeight: 400 }}>
                            {String(w.code).padStart(2, "0")}
                          </span>{" "}
                          {w.name}
                        </div>
                        <div style={{ fontSize: 12, color: "#8a8a8a" }}>
                          {w.communes} communes
                          {canDesk
                            ? ` · ${chosen.length} stop desk${chosen.length === 1 ? "" : "s"}`
                            : ""}
                        </div>
                      </div>
                      {canDesk && (
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          aria-label={`${isOpen ? "Hide" : "Show"} the communes of ${w.name}`}
                          onClick={() => toggleOpen(w.code)}
                          style={{
                            marginInlineStart: "auto",
                            width: 32,
                            height: 32,
                            flexShrink: 0,
                            borderRadius: 8,
                            border: "1px solid #c9cccf",
                            background: "#fff",
                            cursor: "pointer",
                            fontSize: 12,
                            color: "#303030",
                          }}
                        >
                          {isOpen ? "▲" : "▼"}
                        </button>
                      )}
                    </div>

                    <div
                      style={{ display: "flex", alignItems: "center", gap: 12 }}
                    >
                      <PriceBox
                        value={row.home}
                        enabled={form.homeEnabled}
                        label={`Home delivery price, ${w.name}`}
                        hint={
                          fee && fee.home > 0 ? `${feeLabel}: ${fee.home}` : ""
                        }
                        onChange={(v) => onSetRow(w.code, { home: v })}
                      />
                      <ApplyAll
                        label={`Apply the home delivery price of ${w.name} to all wilayas`}
                        disabled={!form.homeEnabled || !usable(row.home)}
                        onClick={() => onApplyBulk({ home: row.home })}
                      />
                    </div>

                    <div
                      style={{ display: "flex", alignItems: "center", gap: 12 }}
                    >
                      {canDesk ? (
                        <>
                          <Toggle
                            checked={deskOn}
                            disabled={!form.deskEnabled}
                            label={`Stop desk in ${w.name}`}
                            onChange={switchDesk}
                          />
                          <PriceBox
                            value={row.desk}
                            enabled={form.deskEnabled && deskOn}
                            label={`Stop desk price, ${w.name}`}
                            hint={
                              fee && fee.desk > 0
                                ? `${feeLabel}: ${fee.desk}`
                                : ""
                            }
                            onChange={(v) => onSetRow(w.code, { desk: v })}
                          />
                          <ApplyAll
                            label={`Apply the stop desk price of ${w.name} to all wilayas`}
                            disabled={!form.deskEnabled || !usable(row.desk)}
                            onClick={() => onApplyBulk({ desk: row.desk })}
                          />
                        </>
                      ) : (
                        <s-badge tone="neutral">No stop desk</s-badge>
                      )}
                    </div>
                  </div>

                  {isOpen && (
                    <div style={{ background: "#fbfbfb" }}>
                      <div
                        style={{
                          ...rowStyle,
                          padding: "8px 16px 8px 40px",
                          fontSize: 13,
                          color: "#616161",
                        }}
                      >
                        <span>
                          {chosen.length} of {pool.length}{" "}
                          {source.isDefault ? "communes" : "company desks"} are
                          stop desks
                        </span>
                        <span />
                        <span style={{ display: "flex", gap: 16 }}>
                          <button
                            type="button"
                            style={linkStyle}
                            disabled={!form.deskEnabled}
                            onClick={() => onSetAllDesks(w.code, true)}
                          >
                            {source.isDefault
                              ? "Default list"
                              : "All company desks"}
                          </button>
                          <button
                            type="button"
                            style={linkStyle}
                            disabled={!form.deskEnabled}
                            onClick={() => onSetAllDesks(w.code, false)}
                          >
                            None
                          </button>
                        </span>
                      </div>
                      {pool.map((c) => (
                        <div
                          key={c}
                          data-commune={c}
                          style={{
                            ...rowStyle,
                            padding: "8px 16px 8px 40px",
                          }}
                        >
                          <span
                            style={{
                              fontSize: 13,
                              color: "#303030",
                              textTransform: "uppercase",
                            }}
                          >
                            <span style={{ color: "#8a8a8a" }}>↳</span> {c}
                          </span>
                          <span />
                          <span
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 10,
                              fontSize: 13,
                              color: "#616161",
                            }}
                          >
                            <Toggle
                              checked={chosen.includes(c)}
                              disabled={!form.deskEnabled}
                              label={`Stop desk in ${c}`}
                              onChange={(on) => onSetDeskOn(w.code, c, on)}
                            />
                            Stop desk
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      </s-stack>
    </s-section>
  );
}

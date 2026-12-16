/* eslint-disable react/prop-types */
import { useMemo, useState } from "react";
import { PNumberField, PSearchField } from "../PolarisControls";
import { priceProblem } from "../../lib/shippingRules";

/** @type {import("react").CSSProperties} */
const numInputStyle = {
  width: 98,
  padding: "6px 8px",
  border: "1px solid #c9cccf",
  borderRadius: 8,
  fontSize: 13,
  background: "#fff",
  boxSizing: "border-box",
};

// red border on a price that can't be used (Save refuses it)
function inputStyle(enabled, value) {
  const bad = enabled && priceProblem(value) !== "";
  return {
    ...numInputStyle,
    opacity: enabled ? 1 : 0.45,
    ...(bad ? { border: "2px solid #d72c0d", background: "#fff4f4" } : {}),
  };
}

/** @type {import("react").CSSProperties} */
const linkStyle = {
  background: "none",
  border: "none",
  padding: 0,
  color: "#005bd3",
  cursor: "pointer",
  fontSize: 12,
  textAlign: "start",
};

// The stop desks of one wilaya: the merchant chooses the communes where
// customers can pick up their parcel (without a company: any commune of the
// wilaya; with one: among its desks). Customers choose one in the form.
function DeskChoices({
  wilaya,
  chosen,
  hasPrice,
  open,
  disabled,
  defaultLabel,
  onOpen,
  onSetDeskOn,
  onSetAllDesks,
}) {
  const [filter, setFilter] = useState("");
  const pool = wilaya.deskPool || wilaya.deskNames || [];
  const q = filter.trim().toLowerCase();
  const shown = q ? pool.filter((c) => c.toLowerCase().includes(q)) : pool;
  const count = chosen.length;
  return (
    <div style={{ marginTop: 4, maxWidth: 260 }}>
      <button
        type="button"
        style={{
          ...linkStyle,
          color: count === 0 && hasPrice ? "#d72c0d" : linkStyle.color,
        }}
        aria-expanded={open}
        onClick={onOpen}
      >
        {count} stop desk{count === 1 ? "" : "s"} {open ? "▴" : "▾"}
      </button>
      {!open && count > 0 && (
        <div style={{ fontSize: 12, color: "#616161", marginTop: 2 }}>
          {chosen.slice(0, 3).join(", ")}
          {count > 3 ? ` +${count - 3}` : ""}
        </div>
      )}
      {open && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 4,
            marginTop: 6,
          }}
        >
          <div style={{ display: "flex", gap: 10 }}>
            <button
              type="button"
              style={linkStyle}
              disabled={disabled}
              onClick={() => onSetAllDesks(wilaya.code, true)}
            >
              {defaultLabel}
            </button>
            <button
              type="button"
              style={linkStyle}
              disabled={disabled}
              onClick={() => onSetAllDesks(wilaya.code, false)}
            >
              None
            </button>
          </div>
          {pool.length > 10 && (
            <input
              type="search"
              style={{ ...numInputStyle, width: "100%" }}
              placeholder="Search a commune"
              aria-label={`Search a commune, ${wilaya.name}`}
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
            />
          )}
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 4,
              maxHeight: 220,
              overflow: "auto",
            }}
          >
            {shown.map((c) => (
              <label
                key={c}
                style={{
                  display: "flex",
                  gap: 6,
                  alignItems: "center",
                  fontSize: 13,
                }}
              >
                <input
                  type="checkbox"
                  checked={chosen.includes(c)}
                  disabled={disabled}
                  onChange={(e) =>
                    onSetDeskOn(wilaya.code, c, e.target.checked)
                  }
                />
                {c}
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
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
  // wilayas whose list of stop desks is open
  const [openDesks, setOpenDesks] = useState(() => new Set());
  const toggleDesks = (code) =>
    setOpenDesks((prev) => {
      const next = new Set(prev);
      if (next.has(code)) next.delete(code);
      else next.add(code);
      return next;
    });
  const [bulkHome, setBulkHome] = useState("");
  const [bulkDesk, setBulkDesk] = useState("");
  const [margin, setMargin] = useState("100");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return source.wilayas;
    return source.wilayas.filter(
      (w) =>
        String(w.code).padStart(2, "0").includes(q) ||
        w.name.toLowerCase().includes(q),
    );
  }, [source.wilayas, search]);

  return (
    <s-section
      heading={`Shipping rates by wilaya (${source.wilayas.length} wilayas)`}
    >
      <s-stack direction="block" gap="base">
        <s-text color="subdued" fontSize="small">
          Leave a field empty to disable that method in a wilaya. Enter{" "}
          <strong>0</strong> to offer free delivery for that wilaya. Under each
          stop desk price, choose the communes where customers can pick up their
          parcel
          {source.isDefault
            ? " (any commune of the wilaya, since no delivery company is connected)"
            : " (among your delivery company's stop desks)"}
          : customers choose one of them in the form.
        </s-text>

        <s-box
          padding="base"
          border="base"
          borderRadius="base"
          background="subdued"
        >
          <s-stack direction="block" gap="small">
            <s-text fontWeight="semibold" fontSize="small">
              Quick bulk pricing tools
            </s-text>
            <s-stack
              direction="inline"
              gap="small"
              alignItems="end"
              justifyContent="space-between"
            >
              <s-stack direction="inline" gap="small" alignItems="end">
                <s-button variant="secondary" onClick={onUseCompanyPrices}>
                  {source.isDefault ? "Reset to default" : "Copy carrier rates"}
                </s-button>

                <div
                  style={{ display: "flex", alignItems: "flex-end", gap: 6 }}
                >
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

              <s-stack direction="inline" gap="small" alignItems="end">
                <PNumberField
                  label="Flat Home"
                  value={bulkHome}
                  placeholder="600"
                  min={0}
                  onChange={(val) => setBulkHome(val)}
                />
                <PNumberField
                  label="Flat Desk"
                  value={bulkDesk}
                  placeholder="400"
                  min={0}
                  onChange={(val) => setBulkDesk(val)}
                />
                <s-button
                  variant="secondary"
                  onClick={() =>
                    onApplyBulk({ home: bulkHome, desk: bulkDesk })
                  }
                >
                  Apply flat
                </s-button>
              </s-stack>
            </s-stack>
          </s-stack>
        </s-box>

        <PSearchField
          label="Filter wilayas"
          labelAccessibilityVisibility="exclusive"
          placeholder="Search by wilaya code or name (e.g. 16, Alger, Oran)..."
          value={search}
          onChange={(val) => setSearch(val)}
        />

        <div style={{ maxHeight: 540, overflow: "auto" }}>
          <s-table>
            <s-table-header-row slot="header">
              <s-table-header>Wilaya</s-table-header>
              <s-table-header>Home delivery (DZD)</s-table-header>
              <s-table-header>Stop desk (DZD)</s-table-header>
              <s-table-header>Carrier fee (Home / Desk)</s-table-header>
              <s-table-header>Diff (Home)</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {filtered.map((w) => {
                const row = form.rows[w.code] || { home: "", desk: "" };
                const fee = source.fees[w.code];
                const homeVal = row.home === "" ? null : Number(row.home);
                const diff =
                  homeVal !== null &&
                  Number.isFinite(homeVal) &&
                  fee &&
                  fee.home > 0
                    ? homeVal - fee.home
                    : null;

                return (
                  <s-table-row key={w.code}>
                    <s-table-cell>
                      <s-stack direction="block" gap="none">
                        <s-text fontWeight="semibold">
                          {String(w.code).padStart(2, "0")} — {w.name}
                        </s-text>
                        <s-text color="subdued" fontSize="small">
                          {w.communes} communes
                        </s-text>
                      </s-stack>
                    </s-table-cell>
                    <s-table-cell>
                      <input
                        style={inputStyle(form.homeEnabled, row.home)}
                        type="text"
                        inputMode="numeric"
                        aria-label={`Home delivery price, ${w.name}`}
                        aria-invalid={
                          form.homeEnabled && priceProblem(row.home) !== ""
                        }
                        placeholder="Off"
                        disabled={!form.homeEnabled}
                        value={row.home}
                        onChange={(e) =>
                          onSetRow(w.code, { home: e.target.value })
                        }
                      />
                    </s-table-cell>
                    <s-table-cell>
                      {(w.deskPool || []).length > 0 || w.desks > 0 ? (
                        <>
                          <input
                            style={inputStyle(form.deskEnabled, row.desk)}
                            type="text"
                            inputMode="numeric"
                            aria-label={`Stop desk price, ${w.name}`}
                            aria-invalid={
                              form.deskEnabled && priceProblem(row.desk) !== ""
                            }
                            placeholder="Off"
                            disabled={!form.deskEnabled}
                            value={row.desk}
                            onChange={(e) =>
                              onSetRow(w.code, { desk: e.target.value })
                            }
                          />
                          <DeskChoices
                            wilaya={w}
                            chosen={
                              Array.isArray(row.deskCommunes)
                                ? row.deskCommunes
                                : w.deskNames || []
                            }
                            hasPrice={String(row.desk ?? "").trim() !== ""}
                            defaultLabel={
                              source.isDefault
                                ? "Default list"
                                : "All company desks"
                            }
                            open={openDesks.has(w.code)}
                            disabled={!form.deskEnabled}
                            onOpen={() => toggleDesks(w.code)}
                            onSetDeskOn={onSetDeskOn}
                            onSetAllDesks={onSetAllDesks}
                          />
                        </>
                      ) : (
                        <s-badge tone="neutral">No stop desk</s-badge>
                      )}
                    </s-table-cell>
                    <s-table-cell>
                      <s-text color="subdued">
                        {fee
                          ? `${fee.home > 0 ? fee.home : "—"} / ${fee.desk > 0 ? fee.desk : "—"}`
                          : "—"}
                      </s-text>
                    </s-table-cell>
                    <s-table-cell>
                      {diff === null ? (
                        <s-text color="subdued">—</s-text>
                      ) : diff > 0 ? (
                        <s-badge tone="success">+{diff} DZD</s-badge>
                      ) : diff < 0 ? (
                        <s-badge tone="warning">{diff} DZD</s-badge>
                      ) : (
                        <s-badge tone="neutral">Exact</s-badge>
                      )}
                    </s-table-cell>
                  </s-table-row>
                );
              })}
            </s-table-body>
          </s-table>
        </div>
      </s-stack>
    </s-section>
  );
}

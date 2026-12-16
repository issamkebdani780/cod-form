/* eslint-disable react/prop-types */
// Google Sheets: sign in with Google, link a spreadsheet for the placed orders
// and one for the abandoned orders, and choose what goes in each column.
import { useEffect, useMemo, useState } from "react";
import {
  useFetcher,
  useLoaderData,
  useRevalidator,
  useRouteError,
} from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import prisma from "../db.server";
import {
  SheetsError,
  createSheet,
  disconnectGoogle,
  getSheetsState,
  googleAuthUrl,
  googleSetup,
  listTabs,
  pickerUrl,
  saveColumns,
  unlinkSheet,
  chooseTab,
} from "../models/googleSheets.server";
import { isCustomElement } from "../lib/defaultConfig";
import {
  DEFAULT_SHEET_COLUMNS,
  MAX_SHEET_COLUMNS,
  SHEET_FIELDS,
  SHEET_FIELD_GROUPS,
  SHEET_KINDS,
  SHEET_KIND_LABELS,
  columnLetter,
  fieldLabel,
  formFieldKey,
} from "../lib/sheetFields";
import { ConfirmModal } from "../components/ConfirmModal";
import { PTextField } from "../components/PolarisControls";

// the merchant's own form fields (custom fields of the default form)
async function formFieldsOf(shop) {
  const template = await prisma.formTemplate.findFirst({
    where: { shop, isDefault: true },
    select: { config: true },
  });
  try {
    const config = JSON.parse(template?.config || "{}");
    const labels = (config.elements || [])
      .filter((el) => isCustomElement(el) && String(el.label || "").trim())
      .map((el) => String(el.label).trim());
    return [...new Set(labels)];
  } catch {
    return [];
  }
}

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const setup = googleSetup();
  const [state, formFields] = await Promise.all([getSheetsState(shop), formFieldsOf(shop)]);
  return {
    ready: setup.ready,
    pickerReady: setup.pickerReady,
    connectUrl: setup.ready ? googleAuthUrl(shop) : "",
    pickerUrls: Object.fromEntries(
      SHEET_KINDS.map((k) => [k, setup.pickerReady && state.connected ? pickerUrl(shop, k) : ""]),
    ),
    formFields,
    ...state,
  };
};

export const action = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const form = await request.formData();
  const intent = String(form.get("intent") || "");
  const kind = String(form.get("kind") || "");
  try {
    if (intent === "create_sheet") {
      const target = await createSheet(shop, kind, String(form.get("title") || ""));
      return { ok: true, message: `Spreadsheet "${target.title}" created` };
    }
    if (intent === "unlink") {
      await unlinkSheet(shop, kind);
      return { ok: true, message: "Sheet unlinked (it stays in your Google Drive)" };
    }
    if (intent === "save_columns") {
      let columns = [];
      try {
        columns = JSON.parse(String(form.get("columns") || "[]"));
      } catch {
        columns = [];
      }
      await saveColumns(shop, kind, columns);
      return {
        ok: true,
        message: "Columns saved: the column names and the orders already in the sheet are being updated",
      };
    }
    if (intent === "list_tabs") {
      return { ok: true, ...(await listTabs(shop, kind)) };
    }
    if (intent === "use_tab") {
      const target = await chooseTab(shop, kind, Number(form.get("sheetId")), await formFieldsOf(shop));
      return {
        ok: true,
        message: target.adopted
          ? `Orders now go to "${target.tab}": check the matched columns`
          : `Orders now go to "${target.tab}"`,
      };
    }
    if (intent === "disconnect") {
      await disconnectGoogle(shop);
      return { ok: true, message: "Google account disconnected" };
    }
  } catch (error) {
    if (error instanceof SheetsError) return { ok: false, error: error.message };
    throw error;
  }
  return { ok: false, error: "Unsupported action" };
};

const openPopup = (url) =>
  window.open(url, "cod-google", "popup,width=560,height=720");

function GoogleIcon() {
  return (
    <svg width="28" height="28" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z" />
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z" />
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z" />
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z" />
    </svg>
  );
}

function SheetIcon({ size = 28 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path fill="#0F9D58" d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path fill="#87CEAC" d="M14 2v6h6z" />
      <path fill="#F1F1F1" d="M7 11h10v7H7zm1.2 1.2v1.7h3.2v-1.7zm4.4 0v1.7h3.2v-1.7zm-4.4 2.9v1.7h3.2v-1.7zm4.4 0v1.7h3.2v-1.7z" />
    </svg>
  );
}

/* ------------------------------------------------------------ field picker */
function FieldPicker({ columns, index, formFields, onPick, onClose, onMove }) {
  const [group, setGroup] = useState("all");
  const [choice, setChoice] = useState(columns[index]);
  useEffect(() => setChoice(columns[index]), [columns, index]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const options = useMemo(
    () => [
      ...SHEET_FIELDS,
      ...formFields.map((label) => ({ key: formFieldKey(label), label, group: "form" })),
    ],
    [formFields],
  );
  const groups = SHEET_FIELD_GROUPS.filter((g) => options.some((o) => o.group === g.id));
  const shown = options.filter((o) => group === "all" || o.group === group);
  const used = new Set(columns.filter((k, i) => i !== index && k !== "empty"));

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 10000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        style={{ position: "absolute", inset: 0, border: 0, background: "rgba(15,23,42,.52)", cursor: "default" }}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`Field of column ${columnLetter(index)}`}
        style={{ position: "relative", background: "#fff", borderRadius: 14, width: "min(720px, 100%)", maxHeight: "86vh", display: "flex", flexDirection: "column", boxShadow: "0 20px 50px rgba(15,23,42,.25)" }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "14px 18px", borderBottom: "1px solid #e3e3e3" }}>
          <strong style={{ fontSize: 15 }}>Choose the field of</strong>
          <button type="button" aria-label="Previous column" disabled={index === 0} onClick={() => onMove(index - 1, choice)} style={navBtn(index === 0)}>‹</button>
          <strong style={{ fontSize: 15, minWidth: 74, textAlign: "center" }}>Column {columnLetter(index)}</strong>
          <button type="button" aria-label="Next column" disabled={index >= columns.length - 1} onClick={() => onMove(index + 1, choice)} style={navBtn(index >= columns.length - 1)}>›</button>
          <span style={{ flex: 1 }} />
          <button type="button" aria-label="Close" onClick={onClose} style={{ border: 0, background: "none", fontSize: 20, cursor: "pointer", color: "#616161" }}>×</button>
        </div>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap", padding: "12px 18px 4px" }}>
          {[{ id: "all", label: "All" }, ...groups].map((g) => (
            <button
              key={g.id}
              type="button"
              aria-pressed={group === g.id}
              onClick={() => setGroup(g.id)}
              style={{
                padding: "6px 12px",
                borderRadius: 8,
                border: `1px solid ${group === g.id ? "#303030" : "#d4d4d4"}`,
                background: group === g.id ? "#303030" : "#fff",
                color: group === g.id ? "#fff" : "#303030",
                fontWeight: 600,
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              {g.label}
            </button>
          ))}
        </div>
        <div style={{ overflowY: "auto", padding: "8px 18px 12px" }}>
          {groups
            .filter((g) => group === "all" || g.id === group)
            .map((g) => (
              <div key={g.id} style={{ marginTop: 10 }}>
                <div style={{ fontSize: 12, fontWeight: 700, color: "#616161", textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 6 }}>
                  {g.label}
                </div>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(190px, 1fr))", gap: 6 }}>
                  {shown
                    .filter((o) => o.group === g.id)
                    .map((o) => (
                      <label
                        key={o.key}
                        style={{
                          display: "flex",
                          gap: 8,
                          alignItems: "flex-start",
                          padding: "8px 10px",
                          borderRadius: 8,
                          cursor: "pointer",
                          border: `1px solid ${choice === o.key ? "#303030" : "transparent"}`,
                          background: choice === o.key ? "#f1f1f1" : "transparent",
                        }}
                      >
                        <input
                          type="radio"
                          name="sheet-field"
                          checked={choice === o.key}
                          onChange={() => setChoice(o.key)}
                          style={{ marginTop: 3 }}
                        />
                        <span>
                          <span style={{ fontSize: 14 }}>{o.label}</span>
                          {used.has(o.key) && (
                            <span style={{ display: "block", fontSize: 11, color: "#8a6116" }}>Already in another column</span>
                          )}
                          {o.hint && !used.has(o.key) && (
                            <span style={{ display: "block", fontSize: 11, color: "#8a8a8a" }}>{o.hint}</span>
                          )}
                        </span>
                      </label>
                    ))}
                </div>
              </div>
            ))}
        </div>
        <div style={{ display: "flex", gap: 8, padding: "12px 18px", borderTop: "1px solid #e3e3e3" }}>
          <s-button tone="critical" variant="secondary" onClick={() => onPick("empty")}>
            Clear
          </s-button>
          <span style={{ flex: 1 }} />
          <s-button variant="secondary" onClick={onClose}>
            Cancel
          </s-button>
          <s-button variant="primary" onClick={() => onPick(choice)}>
            Select
          </s-button>
        </div>
      </div>
    </div>
  );
}

const navBtn = (disabled) => ({
  width: 30,
  height: 30,
  borderRadius: 8,
  border: "1px solid #d4d4d4",
  background: disabled ? "#f6f6f6" : "#fff",
  color: disabled ? "#b5b5b5" : "#303030",
  fontSize: 18,
  lineHeight: "26px",
  cursor: disabled ? "default" : "pointer",
});

/* --------------------------------------------------------- columns editor */
function ColumnsEditor({ kind, sheet, formFields, fetcher }) {
  const [columns, setColumns] = useState(sheet.columns);
  const [editing, setEditing] = useState(null);
  useEffect(() => setColumns(sheet.columns), [sheet.columns]);

  const changed = JSON.stringify(columns) !== JSON.stringify(sheet.columns);
  const busy = fetcher.state !== "idle";
  const isDefault = JSON.stringify(columns) === JSON.stringify(DEFAULT_SHEET_COLUMNS[kind]);

  const setAt = (i, key) => setColumns((cols) => cols.map((c, j) => (j === i ? key : c)));
  const remove = (i) => setColumns((cols) => cols.filter((_, j) => j !== i));

  return (
    <s-stack direction="block" gap="base">
      <s-text color="subdued">
        Click a column to choose what it shows. Row 1 of the sheet holds the
        column names; each {kind === "abandoned" ? "abandoned order" : "new order"} gets a row below.
      </s-text>
      <div style={{ overflowX: "auto", paddingBottom: 6 }}>
        <div style={{ display: "flex", gap: 8, minWidth: "min-content" }}>
          {columns.map((key, i) => (
            <div
              key={i}
              data-column={columnLetter(i)}
              style={{ width: 150, flex: "0 0 150px", border: "1px solid #e3e3e3", borderRadius: 10, background: "#fff", overflow: "hidden" }}
            >
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", padding: "6px 8px", background: "#f6f6f7", fontWeight: 600, fontSize: 13 }}>
                <span>Column {columnLetter(i)}</span>
                <button
                  type="button"
                  aria-label={`Remove column ${columnLetter(i)}`}
                  onClick={() => remove(i)}
                  disabled={columns.length <= 1}
                  style={{ border: 0, background: "none", color: "#8a8a8a", cursor: "pointer", fontSize: 16, lineHeight: 1 }}
                >
                  ×
                </button>
              </div>
              <button
                type="button"
                onClick={() => setEditing(i)}
                aria-label={`Column ${columnLetter(i)}: ${fieldLabel(key)}. Change`}
                style={{
                  display: "block",
                  width: "calc(100% - 16px)",
                  margin: 8,
                  padding: "8px 6px",
                  borderRadius: 8,
                  border: "1px solid #c9cccf",
                  background: key === "empty" ? "#fafafa" : "#fff",
                  color: key === "empty" ? "#8a8a8a" : "#202223",
                  fontSize: 13,
                  fontWeight: 600,
                  cursor: "pointer",
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {fieldLabel(key)}
              </button>
            </div>
          ))}
          {columns.length < MAX_SHEET_COLUMNS && (
            <button
              type="button"
              onClick={() => {
                setColumns((cols) => [...cols, "empty"]);
                setEditing(columns.length);
              }}
              style={{ flex: "0 0 120px", border: "1px dashed #b5b5b5", borderRadius: 10, background: "#fafafa", color: "#303030", fontWeight: 600, cursor: "pointer" }}
            >
              + Add column
            </button>
          )}
        </div>
      </div>
      <s-stack direction="inline" gap="small-200">
        <s-button
          variant="primary"
          disabled={!changed || busy || undefined}
          loading={(busy && fetcher.formData?.get("intent") === "save_columns") || undefined}
          onClick={() =>
            fetcher.submit(
              { intent: "save_columns", kind, columns: JSON.stringify(columns) },
              { method: "POST" },
            )
          }
        >
          Save columns
        </s-button>
        {changed && (
          <s-button variant="secondary" disabled={busy || undefined} onClick={() => setColumns(sheet.columns)}>
            Undo changes
          </s-button>
        )}
        {!isDefault && (
          <s-button variant="tertiary" disabled={busy || undefined} onClick={() => setColumns([...DEFAULT_SHEET_COLUMNS[kind]])}>
            Use the default columns
          </s-button>
        )}
      </s-stack>
      {editing !== null && editing < columns.length && (
        <FieldPicker
          columns={columns}
          index={editing}
          formFields={formFields}
          onClose={() => setEditing(null)}
          onPick={(key) => {
            setAt(editing, key);
            setEditing(null);
          }}
          onMove={(next, current) => {
            setAt(editing, current);
            setEditing(next);
          }}
        />
      )}
    </s-stack>
  );
}

/* ------------------------------------------------------------- tab choice */
function TabChooser({ kind, sheet, fetcher, onClose }) {
  const tabsFetcher = useFetcher();
  const [choice, setChoice] = useState(sheet.sheetId);
  useEffect(() => {
    tabsFetcher.submit({ intent: "list_tabs", kind }, { method: "POST" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const tabs = tabsFetcher.data?.tabs || [];
  const loading = tabsFetcher.state !== "idle" || !tabsFetcher.data;
  const picked = tabs.find((t) => t.sheetId === choice);
  const busy = fetcher.state !== "idle";

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 10000, display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        style={{ position: "absolute", inset: 0, border: 0, background: "rgba(15,23,42,.52)", cursor: "default" }}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Tab the orders go to"
        style={{ position: "relative", background: "#fff", borderRadius: 14, width: "min(520px, 100%)", maxHeight: "86vh", display: "flex", flexDirection: "column", boxShadow: "0 20px 50px rgba(15,23,42,.25)" }}
      >
        <div style={{ display: "flex", alignItems: "center", padding: "14px 18px", borderBottom: "1px solid #e3e3e3" }}>
          <strong style={{ fontSize: 15, flex: 1 }}>Which tab do the {kind === "abandoned" ? "abandoned orders" : "orders"} go to?</strong>
          <button type="button" aria-label="Close" onClick={onClose} style={{ border: 0, background: "none", fontSize: 20, cursor: "pointer", color: "#616161" }}>×</button>
        </div>
        <div style={{ overflowY: "auto", padding: "12px 18px" }}>
          {loading ? (
            <s-stack direction="inline" gap="small-200" alignItems="center">
              <s-spinner size="base" accessibilityLabel="Loading the tabs" />
              <s-text color="subdued">Loading the tabs…</s-text>
            </s-stack>
          ) : tabsFetcher.data?.error ? (
            <s-banner tone="critical">{tabsFetcher.data.error}</s-banner>
          ) : (
            <div role="radiogroup" aria-label="Tabs" style={{ display: "grid", gap: 6 }}>
              {tabs.map((t) => (
                <label
                  key={t.sheetId}
                  style={{
                    display: "flex",
                    gap: 10,
                    alignItems: "flex-start",
                    padding: "9px 12px",
                    borderRadius: 8,
                    cursor: "pointer",
                    border: `1px solid ${choice === t.sheetId ? "#303030" : "#e3e3e3"}`,
                    background: choice === t.sheetId ? "#f6f6f7" : "#fff",
                  }}
                >
                  <input type="radio" name="sheet-tab" checked={choice === t.sheetId} onChange={() => setChoice(t.sheetId)} style={{ marginTop: 3 }} />
                  <span style={{ fontWeight: 600 }}>
                    {t.title}
                    <span style={{ display: "block", fontSize: 12, fontWeight: 400, color: "#8a8a8a" }}>
                      {t.app
                        ? t.sheetId < 0
                          ? "CODTrack's own tab (added to the spreadsheet)"
                          : "CODTrack's own tab"
                        : "Your tab: its row 1 is read to match the columns"}
                      {t.sheetId === sheet.sheetId ? " · now" : ""}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          )}
          {picked && !picked.app && (
            <s-box paddingBlockStart="base">
              <s-banner tone="info">
                New orders are added at the top of &quot;{picked.title}&quot;, under
                row 1. Its column names stay as they are; check the columns
                CODTrack matched below, then save them. The rows already in the
                tab are not changed. If another app also writes to this tab, its
                rows and CODTrack&apos;s will be mixed.
              </s-banner>
            </s-box>
          )}
        </div>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", padding: "12px 18px", borderTop: "1px solid #e3e3e3" }}>
          <s-button variant="secondary" onClick={onClose}>
            Cancel
          </s-button>
          <s-button
            variant="primary"
            disabled={!picked || (choice === sheet.sheetId && picked.sheetId >= 0) || busy || undefined}
            loading={busy || undefined}
            onClick={() => {
              fetcher.submit({ intent: "use_tab", kind, sheetId: String(choice) }, { method: "POST" });
              onClose();
            }}
          >
            Use this tab
          </s-button>
        </div>
      </div>
    </div>
  );
}

/* ----------------------------------------------------------- sheet choice */
function ChooseSheet({ kind, pickerUrl, pickerReady, fetcher }) {
  const [mode, setMode] = useState("new");
  const [title, setTitle] = useState("");
  const busy = fetcher.state !== "idle";
  const placeholder = kind === "abandoned" ? "Ex: Abandoned orders 2026" : "Ex: COD orders 2026";

  return (
    <s-stack direction="block" gap="base">
      <div role="radiogroup" aria-label="Spreadsheet" style={{ display: "flex", gap: 20 }}>
        {[
          { id: "new", label: "Create new" },
          { id: "existing", label: "Use existing" },
        ].map((o) => (
          <label key={o.id} style={{ display: "flex", gap: 6, alignItems: "center", cursor: "pointer" }}>
            <input type="radio" name={`mode-${kind}`} checked={mode === o.id} onChange={() => setMode(o.id)} />
            {o.label}
          </label>
        ))}
      </div>
      {mode === "new" ? (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            fetcher.submit({ intent: "create_sheet", kind, title }, { method: "POST" });
          }}
          style={{ display: "flex", gap: 8, alignItems: "flex-end" }}
        >
          <div style={{ flex: 1 }}>
            <PTextField
              label="Spreadsheet name"
              labelAccessibilityVisibility="exclusive"
              placeholder={placeholder}
              value={title}
              onChange={setTitle}
            />
          </div>
          <s-button type="submit" variant="primary" disabled={busy || undefined} loading={busy || undefined}>
            Create
          </s-button>
        </form>
      ) : pickerReady ? (
        <s-stack direction="block" gap="small-200">
          <s-text color="subdued">
            Pick a spreadsheet from your Google Drive. The orders go to a new tab
            in it, so nothing already there is changed.
          </s-text>
          <div>
            <s-button variant="primary" onClick={() => openPopup(pickerUrl)}>
              Choose from Google Drive
            </s-button>
          </div>
        </s-stack>
      ) : (
        <s-banner tone="warning">
          Choosing an existing sheet needs GOOGLE_API_KEY on the server. You
          can create a new spreadsheet meanwhile.
        </s-banner>
      )}
    </s-stack>
  );
}

/* -------------------------------------------------------------------- page */
export default function GoogleSheetsPage() {
  const data = useLoaderData();
  const fetcher = useFetcher();
  const shopify = useAppBridge();
  const revalidator = useRevalidator();
  const [kind, setKind] = useState("placed");
  const [confirm, setConfirm] = useState(null); // "disconnect" | "unlink"
  const [choosingTab, setChoosingTab] = useState(false);

  useEffect(() => {
    const res = fetcher.data;
    if (!res) return;
    if (res.ok && res.message) shopify.toast.show(res.message);
    else if (res.error) shopify.toast.show(res.error, { isError: true });
  }, [fetcher.data, shopify]);

  // the popups (Google sign-in, file picker) say when they are done
  useEffect(() => {
    const onMessage = (event) => {
      if (event.origin !== window.location.origin || event.data?.type !== "cod-google") return;
      revalidator.revalidate();
      if (event.data.ok) shopify.toast.show(event.data.message?.replace(/ You can close this window\.$/, "") || "Done");
    };
    const onFocus = () => revalidator.revalidate();
    window.addEventListener("message", onMessage);
    window.addEventListener("focus", onFocus);
    return () => {
      window.removeEventListener("message", onMessage);
      window.removeEventListener("focus", onFocus);
    };
  }, [revalidator, shopify]);

  const sheet = data.sheets?.[kind] || null;
  const busy = fetcher.state !== "idle";

  return (
    <s-page heading="Google Sheets">
      <s-section>
        <s-paragraph>
          Every new order is added to your Google Sheet as it arrives, with the
          columns you choose. Abandoned orders can go to a sheet of their own.
        </s-paragraph>
      </s-section>

      {!data.ready && (
        <s-section>
          <s-banner tone="warning" heading="Google Sheets is not set up on the server">
            Add GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET to the app&apos;s
            environment variables (a Google Cloud OAuth client), then reload
            this page.
          </s-banner>
        </s-section>
      )}

      <s-section>
        <div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
          <GoogleIcon />
          <div style={{ flex: 1, minWidth: 220 }}>
            <s-stack direction="inline" gap="small-200" alignItems="center">
              <s-text fontWeight="semibold">Google account</s-text>
              {data.connected ? <s-badge tone="success">Connected</s-badge> : <s-badge>Not connected</s-badge>}
            </s-stack>
            <s-text color="subdued">
              {data.connected
                ? `Signed in as ${data.email || "your Google account"}. CODTrack only sees the spreadsheets it creates or you pick.`
                : "Sign in with Google to send your orders to Google Sheets."}
            </s-text>
          </div>
          {data.connected ? (
            <s-button tone="critical" variant="secondary" disabled={busy || undefined} onClick={() => setConfirm("disconnect")}>
              Disconnect
            </s-button>
          ) : (
            <s-button variant="primary" disabled={!data.ready || undefined} onClick={() => openPopup(data.connectUrl)}>
              Sign in with Google
            </s-button>
          )}
        </div>
        {data.lastError && (
          <s-box paddingBlockStart="base">
            <s-banner tone="critical" heading="The last export to Google Sheets failed">
              {data.lastError}
            </s-banner>
          </s-box>
        )}
      </s-section>

      {data.connected && (
        <s-section>
          <div style={{ display: "flex", gap: 14, alignItems: "center", marginBottom: 14 }}>
            <SheetIcon />
            <div>
              <s-text fontWeight="semibold">Your spreadsheets</s-text>
              <div>
                <s-text color="subdued">One for placed orders, one for abandoned orders.</s-text>
              </div>
            </div>
          </div>
          <div role="tablist" aria-label="Orders" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginBottom: 16 }}>
            {SHEET_KINDS.map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={kind === k}
                onClick={() => setKind(k)}
                style={{
                  padding: "9px 12px",
                  borderRadius: 10,
                  border: `1px solid ${kind === k ? "#303030" : "#d4d4d4"}`,
                  background: kind === k ? "#303030" : "#fff",
                  color: kind === k ? "#fff" : "#303030",
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {SHEET_KIND_LABELS[k]}
                {data.sheets?.[k] ? " ✓" : ""}
              </button>
            ))}
          </div>

          {sheet ? (
            <s-stack direction="block" gap="large">
              <div style={{ display: "flex", gap: 12, alignItems: "center", padding: 14, border: "1px solid #e3e3e3", borderRadius: 12 }}>
                <SheetIcon size={34} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <s-text fontWeight="semibold">{sheet.title || "Spreadsheet"}</s-text>
                  <div>
                    <s-text color="subdued">
                      Tab: {sheet.tab}
                      {sheet.adopted ? " (your tab)" : ""}
                    </s-text>
                  </div>
                </div>
                <s-button variant="tertiary" disabled={busy || undefined} onClick={() => setChoosingTab(true)}>
                  Change tab
                </s-button>
                <s-button
                  variant="secondary"
                  href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheet.spreadsheetId)}/edit#gid=${sheet.sheetId}`}
                  target="_blank"
                >
                  Open
                </s-button>
                <s-button tone="critical" variant="tertiary" disabled={busy || undefined} onClick={() => setConfirm("unlink")}>
                  Unlink
                </s-button>
              </div>
              <ColumnsEditor key={`${kind}:${sheet.spreadsheetId}:${sheet.sheetId}`} kind={kind} sheet={sheet} formFields={data.formFields} fetcher={fetcher} />
              {choosingTab && (
                <TabChooser key={kind} kind={kind} sheet={sheet} fetcher={fetcher} onClose={() => setChoosingTab(false)} />
              )}
            </s-stack>
          ) : (
            <ChooseSheet key={kind} kind={kind} pickerUrl={data.pickerUrls?.[kind]} pickerReady={data.pickerReady} fetcher={fetcher} />
          )}
        </s-section>
      )}

      {data.connected && (
        <s-section heading="How it works">
          <s-unordered-list>
            <s-list-item>A new order is added at the top of the Placed orders sheet (under row 1) as soon as it is placed, and its row is updated when its status changes.</s-list-item>
            <s-list-item>
              An abandoned order gets one row, updated while the customer keeps
              filling the form. When they order, it also appears in the Placed
              orders sheet.
            </s-list-item>
            <s-list-item>Saving the columns also rewrites the orders already in the sheet. Empty columns are yours: CODTrack never writes in them.</s-list-item>
            <s-list-item>With &quot;Change tab&quot; the orders can go to one of your own tabs: CODTrack reads its row 1 and keeps your column names.</s-list-item>
          </s-unordered-list>
        </s-section>
      )}

      <ConfirmModal
        open={Boolean(confirm)}
        title={confirm === "disconnect" ? "Disconnect Google?" : "Unlink this spreadsheet?"}
        message={
          confirm === "disconnect"
            ? "New orders will no longer be sent to Google Sheets. Your spreadsheets stay in your Google Drive."
            : `New ${kind === "abandoned" ? "abandoned orders" : "orders"} will no longer be added to "${sheet?.title || "this spreadsheet"}". It stays in your Google Drive.`
        }
        confirmLabel={confirm === "disconnect" ? "Disconnect" : "Unlink"}
        destructive
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          fetcher.submit(
            confirm === "disconnect" ? { intent: "disconnect" } : { intent: "unlink", kind },
            { method: "POST" },
          );
          setConfirm(null);
        }}
      />
    </s-page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => boundary.headers(headersArgs);

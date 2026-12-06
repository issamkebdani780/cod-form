/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
import { useFetcher, useLoaderData, useRouteError } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { CarrierError, KNOWN_CARRIERS } from "../carriers/ecotrack.server";
import {
  connectCarrier,
  disconnectCarrier,
  getCarrierSummary,
  syncCarrier,
} from "../models/carrier.server";
import {
  getDefaultShippingSource,
  getRates,
  getSettings,
  publishShippingData,
  saveRates,
  saveSettings,
} from "../models/shipping.server";
import { DEFAULT_SETTINGS, parsePrice } from "../lib/shippingRules";

/* ------------------------------------------------------------------ server */

const CARRIER_ERRORS = {
  token: "Paste your API token.",
  invalid:
    "This token is not valid. Copy it again from your delivery company account.",
  not_allowed:
    "API access is not enabled for this account. Ask your delivery company to enable it.",
  not_ecotrack:
    "This address does not answer like an Ecotrack API. Check the address of your delivery company.",
  unreachable:
    "Could not reach the delivery company's server. Try again in a minute.",
  redirect:
    "This address redirects somewhere else. Use the exact address of the company's API.",
  rate_limited:
    "The delivery company received too many requests. Wait a minute and try again.",
  empty: "The company did not return any deliverable commune.",
  bad_response: "The company answered with data we could not read.",
  not_connected: "No delivery company is connected.",
};

function carrierMessage(error) {
  if (!(error instanceof CarrierError)) return null;
  if (error.code === "url") {
    return error.message !== "url" ? error.message : "Check the web address.";
  }
  return CARRIER_ERRORS[error.code] || `The connection failed (${error.code}).`;
}

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const shop = session.shop;
  const [carrier, settings, rates] = await Promise.all([
    getCarrierSummary(shop),
    getSettings(shop),
    getRates(shop),
  ]);
  return {
    carrier,
    defaultSource: carrier ? null : getDefaultShippingSource(),
    settings,
    rates,
    knownCarriers: KNOWN_CARRIERS.map(({ id, name }) => ({ id, name })),
    // nothing connected and nothing saved: this is the merchant's first visit
    firstTime: !carrier && !settings.exists,
  };
};

export const action = async ({ request }) => {
  const { session, admin, redirect } = await authenticate.admin(request);
  const shop = session.shop;
  const form = await request.formData();
  const intent = String(form.get("intent") || "");

  // publishing to the storefront must not undo what was saved
  async function publish() {
    try {
      await publishShippingData(admin, shop);
      return null;
    } catch (error) {
      console.error("Publishing the delivery settings failed:", error);
      return `Saved, but publishing to the storefront failed: ${error.message}`;
    }
  }

  try {
    if (intent === "connect") {
      const known = KNOWN_CARRIERS.find((c) => c.id === form.get("carrier"));
      const summary = await connectCarrier({
        shop,
        name: known ? known.name : String(form.get("companyName") || ""),
        baseUrl: known ? known.baseUrl : String(form.get("baseUrl") || ""),
        token: String(form.get("token") || ""),
      });
      const settings = await getSettings(shop);
      if (!settings.exists) await saveSettings(shop, DEFAULT_SETTINGS);
      return {
        ok: true,
        intent,
        message: `Connected: ${summary.wilayas} wilayas, ${summary.communes} communes, ${summary.deskCommunes} with a stop desk.`,
        warning: await publish(),
      };
    }

    if (intent === "sync") {
      const summary = await syncCarrier(shop);
      return {
        ok: true,
        intent,
        message: `Updated: ${summary.wilayas} wilayas, ${summary.communes} communes, ${summary.deskCommunes} with a stop desk.`,
        warning: await publish(),
      };
    }

    if (intent === "disconnect") {
      await disconnectCarrier(shop);
      return {
        ok: true,
        intent,
        message: "Delivery company disconnected.",
        warning: await publish(),
      };
    }

    if (intent === "skip") {
      await saveSettings(shop, { ...DEFAULT_SETTINGS, mode: "free" });
      await publish();
      return redirect("/app");
    }

    if (intent === "save") {
      let payload;
      try {
        payload = JSON.parse(String(form.get("payload")));
      } catch {
        return { ok: false, intent, error: "The data could not be read." };
      }
      const settings = {
        mode: payload.mode === "free" ? "free" : "province",
        homeEnabled: Boolean(payload.homeEnabled),
        deskEnabled: Boolean(payload.deskEnabled),
        homeLabel: String(payload.homeLabel || ""),
        deskLabel: String(payload.deskLabel || ""),
      };
      if (!settings.homeEnabled && !settings.deskEnabled) {
        return {
          ok: false,
          intent,
          error: "Offer at least one delivery method.",
        };
      }
      const rows =
        payload.rows && typeof payload.rows === "object" ? payload.rows : {};
      if (Object.keys(rows).length > 120) {
        return { ok: false, intent, error: "Too many wilayas." };
      }
      if (settings.mode === "province") {
        const anyPrice = Object.values(rows).some(
          (r) =>
            (settings.homeEnabled && parsePrice(r?.home) !== null) ||
            (settings.deskEnabled && parsePrice(r?.desk) !== null),
        );
        if (!anyPrice) {
          return {
            ok: false,
            intent,
            error: "Set at least one price, or choose free delivery.",
          };
        }
      }
      await saveSettings(shop, settings);
      await saveRates(shop, rows);
      return { ok: true, intent, message: "Saved", warning: await publish() };
    }
  } catch (error) {
    const text = carrierMessage(error);
    if (text) return { ok: false, intent, error: text };
    console.error(error);
    return {
      ok: false,
      intent,
      error: "Something went wrong. Check the terminal for details.",
    };
  }

  return { ok: false, intent, error: "Unknown action." };
};

/* ------------------------------------------------------------------ styles */

const inputStyle = {
  width: "100%",
  padding: "8px 10px",
  border: "1px solid #c9cccf",
  borderRadius: 8,
  fontSize: 14,
  boxSizing: "border-box",
};
const buttonStyle = {
  padding: "8px 14px",
  border: "1px solid #8a8a8a",
  borderRadius: 8,
  background: "#f6f6f7",
  fontSize: 14,
  cursor: "pointer",
};
const primaryStyle = {
  ...buttonStyle,
  background: "#111",
  borderColor: "#111",
  color: "#fff",
};
const hintStyle = { fontSize: 12, color: "#6d7175", margin: "4px 0 12px" };

function Field({ label, children, hint }) {
  return (
    <label style={{ display: "block", marginBottom: 12, fontSize: 13 }}>
      <div style={{ marginBottom: 4 }}>{label}</div>
      {children}
      {hint && <div style={hintStyle}>{hint}</div>}
    </label>
  );
}

/* --------------------------------------------------------- delivery company */

function CarrierSection({ carrier, knownCarriers, firstTime }) {
  const fetcher = useFetcher();
  const shopify = useAppBridge();
  const busy = fetcher.state !== "idle";
  const result = fetcher.data;
  const [choice, setChoice] = useState(knownCarriers[0]?.id || "other");
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (result?.ok && result.message) shopify.toast.show(result.message);
  }, [result, shopify]);

  const run = (intent) => fetcher.submit({ intent }, { method: "POST" });

  return (
    <s-section heading="Delivery company">
      {firstTime && (
        <div style={{ marginBottom: 16 }}>
          <s-banner tone="info">
            Welcome! Step 1: connect your delivery company. The app checks your
            token, then loads the wilayas, communes, stop desks and prices
            automatically.
          </s-banner>
        </div>
      )}

      {result && !result.ok && (
        <div style={{ marginBottom: 16 }}>
          <s-banner tone="critical">{result.error}</s-banner>
        </div>
      )}
      {result?.warning && (
        <div style={{ marginBottom: 16 }}>
          <s-banner tone="warning">{result.warning}</s-banner>
        </div>
      )}

      {!carrier ? (
        <>
          <fetcher.Form method="post">
            <input type="hidden" name="intent" value="connect" />
            <Field label="Delivery company">
              <select
                style={inputStyle}
                name="carrier"
                value={choice}
                onChange={(e) => setChoice(e.target.value)}
              >
                {knownCarriers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
                <option value="other">Another Ecotrack company</option>
              </select>
            </Field>
            {choice === "other" && (
              <>
                <Field label="Company name">
                  <input style={inputStyle} name="companyName" />
                </Field>
                <Field
                  label="API address"
                  hint="The web address of the company's Ecotrack API, for example https://your-company.example.com"
                >
                  <input
                    style={inputStyle}
                    name="baseUrl"
                    placeholder="https://"
                  />
                </Field>
              </>
            )}
            <Field
              label="API token"
              hint="Copy it from your delivery company account (API / integration). It is stored encrypted."
            >
              <input
                style={inputStyle}
                type="password"
                name="token"
                autoComplete="off"
              />
            </Field>
            <button type="submit" style={primaryStyle} disabled={busy}>
              {busy ? "Checking the token..." : "Connect"}
            </button>
          </fetcher.Form>

          {firstTime && (
            <div style={{ marginTop: 16 }}>
              <fetcher.Form method="post">
                <input type="hidden" name="intent" value="skip" />
                <button type="submit" style={buttonStyle} disabled={busy}>
                  Skip for now (free delivery)
                </button>
              </fetcher.Form>
            </div>
          )}
        </>
      ) : (
        <>
          <div style={{ fontSize: 15, marginBottom: 4 }}>
            <strong>{carrier.name}</strong>{" "}
            <span style={{ color: "#6d7175" }}>{carrier.host}</span>{" "}
            {carrier.status === "connected" ? (
              <s-badge tone="success">Connected</s-badge>
            ) : (
              <s-badge tone="critical">Token refused</s-badge>
            )}
          </div>
          <div style={hintStyle}>
            Token ending in {carrier.tokenHint}. Last update:{" "}
            {carrier.lastSyncAt
              ? carrier.lastSyncAt.replace("T", " ").slice(0, 16) + " UTC"
              : "never"}
            .
          </div>
          <div style={{ fontSize: 14, marginBottom: 12 }}>
            {carrier.summary.wilayas} wilayas · {carrier.summary.communes}{" "}
            communes · {carrier.summary.deskCommunes} communes with a stop desk
            · {carrier.summary.desks} desks
          </div>
          {carrier.status !== "connected" && (
            <div style={{ marginBottom: 12 }}>
              <s-banner tone="critical">
                The company no longer accepts this token. Disconnect, then
                connect again with a new token.
              </s-banner>
            </div>
          )}
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <button
              type="button"
              style={buttonStyle}
              disabled={busy}
              onClick={() => run("sync")}
            >
              {busy ? "Working..." : "Update from company"}
            </button>
            {!confirming ? (
              <button
                type="button"
                style={buttonStyle}
                disabled={busy}
                onClick={() => setConfirming(true)}
              >
                Disconnect
              </button>
            ) : (
              <>
                <button
                  type="button"
                  style={{
                    ...buttonStyle,
                    borderColor: "#d82c0d",
                    color: "#d82c0d",
                  }}
                  disabled={busy}
                  onClick={() => run("disconnect")}
                >
                  Yes, disconnect
                </button>
                <button
                  type="button"
                  style={buttonStyle}
                  onClick={() => setConfirming(false)}
                >
                  Cancel
                </button>
              </>
            )}
          </div>
          <div style={hintStyle}>
            Updating reloads the wilayas, communes, stop desks and the
            company&apos;s prices. The prices you changed below are kept.
          </div>
        </>
      )}
    </s-section>
  );
}

/* --------------------------------------------------------- delivery options */

function startingRows(wilayas, rates, defaultFees) {
  const hasSavedRates = Object.keys(rates).length > 0;
  const rows = {};
  for (const w of wilayas) {
    const rate = rates[w.code];
    const fee = defaultFees?.[w.code];
    if (hasSavedRates) {
      rows[w.code] = {
        home: rate && rate.home !== null ? String(rate.home) : "",
        desk: rate && rate.desk !== null ? String(rate.desk) : "",
      };
    } else {
      rows[w.code] = {
        home: fee && fee.home > 0 ? String(fee.home) : "",
        desk: fee && fee.desk > 0 && w.desks > 0 ? String(fee.desk) : "",
      };
    }
  }
  return rows;
}

function DeliveryOptions({ source, settings, rates }) {
  const fetcher = useFetcher();
  const shopify = useAppBridge();
  const saveBarId = "shipping-save-bar";

  const initial = {
    mode: settings.mode,
    homeEnabled: settings.homeEnabled,
    deskEnabled: settings.deskEnabled,
    homeLabel: settings.homeLabel,
    deskLabel: settings.deskLabel,
    rows: startingRows(source.wilayas, rates, source.fees),
  };
  const [form, setForm] = useState(initial);
  const [saved, setSaved] = useState(JSON.stringify(initial));
  const pending = useRef(saved);
  const [bulk, setBulk] = useState({ home: "", desk: "" });

  const current = JSON.stringify(form);
  const dirty = current !== saved;
  const saving = fetcher.state !== "idle";
  const result = fetcher.data;

  useEffect(() => {
    if (result?.ok) {
      setSaved(pending.current);
      shopify.toast.show("Saved");
    }
  }, [result, shopify]);

  useEffect(() => {
    const run = dirty
      ? shopify.saveBar.show(saveBarId)
      : shopify.saveBar.hide(saveBarId);
    Promise.resolve(run).catch(() => {});
  }, [dirty, shopify]);

  useEffect(() => {
    if (!dirty) return undefined;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const save = () => {
    pending.current = current;
    fetcher.submit({ intent: "save", payload: current }, { method: "POST" });
  };
  const discard = () => setForm(JSON.parse(saved));

  const set = (patch) => setForm((f) => ({ ...f, ...patch }));
  const setRow = (code, patch) =>
    setForm((f) => ({
      ...f,
      rows: { ...f.rows, [code]: { ...f.rows[code], ...patch } },
    }));

  const useCompanyPrices = () =>
    setForm((f) => {
      const rows = {};
      for (const w of source.wilayas) {
        const fee = source.fees[w.code];
        rows[w.code] = {
          home: fee && fee.home > 0 ? String(fee.home) : "",
          desk: fee && fee.desk > 0 && w.desks > 0 ? String(fee.desk) : "",
        };
      }
      return { ...f, rows };
    });

  const applyToAll = () =>
    setForm((f) => {
      const rows = {};
      for (const w of source.wilayas) {
        const row = { ...f.rows[w.code] };
        if (bulk.home !== "") row.home = bulk.home;
        if (bulk.desk !== "" && w.desks > 0) row.desk = bulk.desk;
        rows[w.code] = row;
      }
      return { ...f, rows };
    });

  return (
    <>
      <ui-save-bar id={saveBarId}>
        <button variant="primary" onClick={save}>
          Save
        </button>
        <button onClick={discard}>Discard</button>
      </ui-save-bar>

      {result && !result.ok && result.intent === "save" && (
        <s-section>
          <s-banner tone="critical">{result.error}</s-banner>
        </s-section>
      )}
      {result?.warning && result.intent === "save" && (
        <s-section>
          <s-banner tone="warning">{result.warning}</s-banner>
        </s-section>
      )}

      <s-section heading="Delivery options">
        <div style={{ fontSize: 13, marginBottom: 6 }}>Delivery price</div>
        {[
          ["province", "Price by wilaya", "Each wilaya has its own price (below)."],
          ["free", "Free delivery", "Customers pay nothing for delivery."],
        ].map(([value, title, text]) => (
          <label
            key={value}
            style={{
              display: "flex",
              gap: 10,
              alignItems: "flex-start",
              border: "1px solid #e1e3e5",
              borderRadius: 8,
              padding: "10px 12px",
              marginBottom: 8,
            }}
          >
            <input
              type="radio"
              name="mode"
              aria-label={title}
              checked={form.mode === value}
              onChange={() => set({ mode: value })}
            />
            <span>
              <strong style={{ fontSize: 14 }}>{title}</strong>
              <div style={hintStyle}>{text}</div>
            </span>
          </label>
        ))}

        <div style={{ fontSize: 13, margin: "16px 0 6px" }}>
          Delivery methods
        </div>
        {[
          ["homeEnabled", "homeLabel", "Home delivery", "Door delivery label"],
          ["deskEnabled", "deskLabel", "Stop desk", "Stop desk label"],
        ].map(([enabledKey, labelKey, title, labelTitle]) => (
          <div
            key={enabledKey}
            style={{
              border: "1px solid #e1e3e5",
              borderRadius: 8,
              padding: "10px 12px",
              marginBottom: 8,
            }}
          >
            <label style={{ display: "flex", gap: 10, alignItems: "center" }}>
              <input
                type="checkbox"
                checked={form[enabledKey]}
                onChange={(e) => set({ [enabledKey]: e.target.checked })}
              />
              <strong style={{ fontSize: 14 }}>{title}</strong>
            </label>
            {form[enabledKey] && (
              <div style={{ marginTop: 8 }}>
                <Field
                  label={`${labelTitle} (optional)`}
                  hint="Shown to customers instead of the default text."
                >
                  <input
                    style={inputStyle}
                    maxLength={40}
                    value={form[labelKey]}
                    onChange={(e) => set({ [labelKey]: e.target.value })}
                  />
                </Field>
              </div>
            )}
          </div>
        ))}
        <div style={hintStyle}>
          Offer one method and customers are not asked to choose. With stop desk
          only, only the communes that have a desk can be picked.
        </div>
      </s-section>

      {form.mode === "province" && (
        <s-section heading="Prices by wilaya">
          <div style={hintStyle}>
            Start from your delivery company&apos;s prices and add your own margin.
            Leave a price empty to not offer that method in the wilaya. A price
            of 0 means free.
          </div>

          <div
            style={{
              display: "flex",
              gap: 8,
              flexWrap: "wrap",
              alignItems: "flex-end",
              marginBottom: 12,
            }}
          >
            <button type="button" style={buttonStyle} onClick={useCompanyPrices}>
              {source.isDefault
                ? "Use default DHD prices"
                : "Use the company's prices"}
            </button>
            <label style={{ fontSize: 13 }}>
              <div>Home price for all</div>
              <input
                style={{ ...inputStyle, width: 120 }}
                type="number"
                min="0"
                value={bulk.home}
                onChange={(e) => setBulk({ ...bulk, home: e.target.value })}
              />
            </label>
            <label style={{ fontSize: 13 }}>
              <div>Stop desk price for all</div>
              <input
                style={{ ...inputStyle, width: 120 }}
                type="number"
                min="0"
                value={bulk.desk}
                onChange={(e) => setBulk({ ...bulk, desk: e.target.value })}
              />
            </label>
            <button type="button" style={buttonStyle} onClick={applyToAll}>
              Apply to all
            </button>
          </div>

          <div style={{ maxHeight: 520, overflow: "auto" }}>
            <table style={{ width: "100%", fontSize: 13, textAlign: "left" }}>
              <thead>
                <tr>
                  <th>Wilaya</th>
                  <th>Home price</th>
                  <th>Stop desk price</th>
                  <th>Company price</th>
                </tr>
              </thead>
              <tbody>
                {source.wilayas.map((w) => {
                  const row = form.rows[w.code] || { home: "", desk: "" };
                  const fee = source.fees[w.code];
                  return (
                    <tr key={w.code}>
                      <td>
                        {String(w.code).padStart(2, "0")} {w.name}
                      </td>
                      <td>
                        <input
                          style={{ ...inputStyle, width: 110 }}
                          type="number"
                          min="0"
                          disabled={!form.homeEnabled}
                          value={row.home}
                          onChange={(e) =>
                            setRow(w.code, { home: e.target.value })
                          }
                        />
                      </td>
                      <td>
                        {w.desks > 0 ? (
                          <input
                            style={{ ...inputStyle, width: 110 }}
                            type="number"
                            min="0"
                            disabled={!form.deskEnabled}
                            value={row.desk}
                            onChange={(e) =>
                              setRow(w.code, { desk: e.target.value })
                            }
                          />
                        ) : (
                          <span style={{ color: "#6d7175" }}>No stop desk</span>
                        )}
                      </td>
                      <td style={{ color: "#6d7175" }}>
                        {fee
                          ? `${fee.home > 0 ? fee.home : "—"} / ${fee.desk > 0 ? fee.desk : "—"}`
                          : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div style={hintStyle}>
            Company price: home / stop desk, as returned by {source.name}.
          </div>
        </s-section>
      )}

      <s-section>
        <button
          type="button"
          style={primaryStyle}
          disabled={saving || !dirty}
          onClick={save}
        >
          {saving ? "Saving..." : "Save"}
        </button>
      </s-section>
    </>
  );
}

/* -------------------------------------------------------------------- page */

export default function ShippingPage() {
  const { carrier, defaultSource, settings, rates, knownCarriers, firstTime } =
    useLoaderData();
  const source = carrier || defaultSource;

  return (
    <s-page heading="Shipping & delivery">
      <CarrierSection
        carrier={carrier}
        knownCarriers={knownCarriers}
        firstTime={firstTime}
      />
      <DeliveryOptions
        key={carrier?.lastSyncAt || "default"}
        source={source}
        settings={settings}
        rates={rates}
      />
    </s-page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};

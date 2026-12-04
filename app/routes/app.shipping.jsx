/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
import { useFetcher, useLoaderData, useRouteError } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import {
  getDhdFees,
  getRates,
  getWilayas,
  saveRates,
} from "../models/shipping.server";
import { publishRates } from "../models/publish.server";

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  return {
    wilayas: getWilayas(),
    dhdFees: getDhdFees(),
    rates: await getRates(session.shop),
  };
};

export const action = async ({ request }) => {
  const { session, admin } = await authenticate.admin(request);
  const form = await request.formData();

  let rows;
  try {
    rows = JSON.parse(String(form.get("rows")));
  } catch {
    return { ok: false, error: "Invalid data" };
  }

  const published = await saveRates(session.shop, rows);

  try {
    await publishRates(admin, published);
  } catch (error) {
    return {
      ok: false,
      error: `Saved, but publishing to the storefront failed: ${error.message}`,
    };
  }
  return { ok: true };
};

const priceInput = {
  width: 140,
  padding: "6px 8px",
  border: "1px solid #c9cccf",
  borderRadius: 6,
  fontSize: 14,
};

export default function Shipping() {
  const { wilayas, dhdFees, rates } = useLoaderData();
  const fetcher = useFetcher();
  const shopify = useAppBridge();
  const saveBarId = "shipping-save-bar";

  const [rows, setRows] = useState(() => {
    const initial = {};
    wilayas.forEach((w) => {
      const rate = rates[w.code];
      initial[w.code] = {
        home: rate ? String(rate.home) : "",
        desk: rate && rate.desk !== null ? String(rate.desk) : "",
      };
    });
    return initial;
  });

  const [savedSnapshot, setSavedSnapshot] = useState(JSON.stringify(rows));
  const pendingSnapshot = useRef(savedSnapshot);
  const currentSnapshot = JSON.stringify(rows);
  const dirty = currentSnapshot !== savedSnapshot;
  const saving = fetcher.state !== "idle";

  useEffect(() => {
    if (fetcher.data?.ok) {
      setSavedSnapshot(pendingSnapshot.current);
      shopify.toast.show("Saved");
    } else if (fetcher.data?.ok === false) {
      shopify.toast.show(fetcher.data.error || "Could not save", {
        isError: true,
      });
    }
  }, [fetcher.data, shopify]);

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
    pendingSnapshot.current = currentSnapshot;
    fetcher.submit({ rows: JSON.stringify(rows) }, { method: "POST" });
  };

  const discard = () => setRows(JSON.parse(savedSnapshot));

  const setCell = (code, field, value) =>
    setRows((r) => ({ ...r, [code]: { ...r[code], [field]: value } }));

  // fill the table with the DHD prices (nothing is saved until you press Save)
  const loadDhd = () => {
    const next = {};
    wilayas.forEach((w) => {
      const fee = dhdFees?.[w.code];
      next[w.code] = fee
        ? {
            home: String(fee.home),
            desk: fee.desk > 0 ? String(fee.desk) : "",
          }
        : { home: "", desk: "" };
    });
    setRows(next);
  };

  const servedCount = Object.values(rows).filter((r) => r.home !== "").length;

  return (
    <s-page heading="Shipping fees">
      <ui-save-bar id={saveBarId}>
        <button variant="primary" onClick={save}>
          Save
        </button>
        <button onClick={discard}>Discard</button>
      </ui-save-bar>

      <s-button
        slot="primary-action"
        onClick={save}
        {...(saving ? { loading: true } : {})}
      >
        Save
      </s-button>

      {wilayas.length === 0 ? (
        <s-section heading="Wilaya list not found">
          <s-banner tone="warning">
            Run <code>node scripts/fetch-dhd-data.mjs</code> in the project
            folder, then restart the app. It creates the wilaya list this page
            needs.
          </s-banner>
        </s-section>
      ) : (
        <s-section heading="Prices the customer pays">
          <s-paragraph>
            Prices are in your store currency. Leave <b>Home delivery</b> empty
            to stop delivering to a wilaya. Leave <b>Stop desk</b> empty when
            there is no stop desk. If you save no prices at all, shipping is
            free.
          </s-paragraph>
          <div style={{ height: 8 }} />
          <s-stack direction="inline" gap="base" alignItems="center">
            <s-button onClick={loadDhd} {...(dhdFees ? {} : { disabled: true })}>
              Load DHD prices
            </s-button>
            <s-text>
              {servedCount} of {wilayas.length} wilayas are delivered
            </s-text>
          </s-stack>
          {!dhdFees && (
            <s-paragraph>
              DHD prices are not available yet. Run{" "}
              <code>node scripts/fetch-dhd-data.mjs</code> and restart the app.
            </s-paragraph>
          )}
          <div style={{ height: 12 }} />
          <div style={{ overflowX: "auto" }}>
            <table
              style={{
                width: "100%",
                fontSize: 14,
                textAlign: "left",
                borderCollapse: "collapse",
              }}
            >
              <thead>
                <tr>
                  <th style={{ padding: "6px 8px" }}>Wilaya</th>
                  <th style={{ padding: "6px 8px" }}>Home delivery</th>
                  <th style={{ padding: "6px 8px" }}>Stop desk</th>
                </tr>
              </thead>
              <tbody>
                {wilayas.map((w) => (
                  <tr key={w.code} style={{ borderTop: "1px solid #e1e3e5" }}>
                    <td style={{ padding: "6px 8px" }}>
                      {String(w.code).padStart(2, "0")} - {w.name}
                    </td>
                    <td style={{ padding: "6px 8px" }}>
                      <input
                        type="number"
                        min="0"
                        style={priceInput}
                        placeholder="Not delivered"
                        value={rows[w.code].home}
                        onChange={(e) => setCell(w.code, "home", e.target.value)}
                      />
                    </td>
                    <td style={{ padding: "6px 8px" }}>
                      <input
                        type="number"
                        min="0"
                        style={priceInput}
                        placeholder="Not available"
                        value={rows[w.code].desk}
                        onChange={(e) => setCell(w.code, "desk", e.target.value)}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </s-section>
      )}
    </s-page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
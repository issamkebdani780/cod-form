/* eslint-disable react/prop-types */
import { useEffect, useMemo, useRef, useState } from "react";
import { useFetcher, useLoaderData, useRouteError } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import {
  CarrierError,
  findCarrierPreset,
  listCarrierPresets,
} from "../carriers/index.server";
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
  getShippingPublishStatus,
  publishShippingData,
  saveRates,
  saveSettings,
  wilayaNames,
} from "../models/shipping.server";
import {
  DEFAULT_SETTINGS,
  chosenDesks,
  deskChoiceProblem,
  parsePrice,
  ratesProblem,
} from "../lib/shippingRules";
import { getOfferSettings } from "../models/offers.server";
import { CarrierCard } from "../components/shipping/CarrierCard";
import { WilayaRatesTable } from "../components/shipping/WilayaRatesTable";
import { PSelect, PSwitch, PTextField } from "../components/PolarisControls";
import { PageIntro, SectionHeader } from "../components/ui";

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
  const { session, admin } = await authenticate.admin(request);
  const shop = session.shop;
  const [carrier, settings, rates, offers, publishStatus] = await Promise.all([
    getCarrierSummary(shop),
    getSettings(shop),
    getRates(shop),
    getOfferSettings(shop),
    getShippingPublishStatus(admin, shop),
  ]);
  const freeShippingTiers = offers.quantityOffers.enabled
    ? offers.quantityOffers.tiers
        .filter((t) => t.freeShipping)
        .map((t) => `${t.quantity}x`)
    : [];
  return {
    carrier,
    defaultSource: carrier ? null : getDefaultShippingSource(),
    settings,
    rates,
    freeShippingTiers,
    knownCarriers: listCarrierPresets().map(({ id, name }) => ({ id, name })),
    firstTime: !carrier && !settings.exists,
    // "stale": the storefront doesn't have the saved settings (a publish failed)
    publishStatus,
  };
};

export const action = async ({ request }) => {
  const { session, admin, redirect } = await authenticate.admin(request);
  const shop = session.shop;
  const form = await request.formData();
  const intent = String(form.get("intent") || "");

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
      const known = findCarrierPreset(String(form.get("carrier") || ""));
      const summary = await connectCarrier({
        shop,
        provider: known ? known.provider : "ecotrack",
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

    // no token: the built-in DHD prices and stop desks, priced by wilaya
    if (intent === "use_default") {
      const source = getDefaultShippingSource();
      await saveSettings(shop, DEFAULT_SETTINGS);
      if (Object.keys(await getRates(shop)).length === 0) {
        await saveRates(shop, startingRows(source.wilayas, {}, source.fees));
      }
      const failed = await publish();
      if (failed) return { ok: false, saved: true, intent, error: failed };
      return {
        ok: true,
        intent,
        message: "Default delivery prices and stop desks are now used.",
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
      const badPrice = ratesProblem(settings, rows, await wilayaNames(shop));
      if (badPrice) return { ok: false, intent, error: badPrice };
      const carrierNow = await getCarrierSummary(shop);
      const allDesks = (carrierNow || getDefaultShippingSource()).wilayas;
      const badDesks = deskChoiceProblem(settings, rows, allDesks);
      if (badDesks) return { ok: false, intent, error: badDesks };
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
      const failed = await publish();
      // saved in the app but not on the storefront: an error, not a success
      // (the page then shows "older settings" and lets the merchant retry)
      if (failed) return { ok: false, saved: true, intent, error: failed };
      return { ok: true, intent, message: "Saved" };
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
        // null: the company's (or built-in) stop desks as they are
        deskCommunes: startingDeskChoice(w, rate),
      };
    } else {
      rows[w.code] = {
        home: fee && fee.home > 0 ? String(fee.home) : "",
        desk: fee && fee.desk > 0 && w.desks > 0 ? String(fee.desk) : "",
        deskCommunes: null,
      };
    }
  }
  return rows;
}

// the merchant's choice of stop desks (an older "switched off" list becomes
// the list of the desks kept)
function startingDeskChoice(w, rate) {
  if (Array.isArray(rate?.deskCommunes)) return rate.deskCommunes;
  if (rate?.deskOff?.length) {
    return chosenDesks(
      rate,
      w.deskPool || w.deskNames || [],
      w.deskNames || [],
    );
  }
  return null;
}

function DeliveryOptions({
  source,
  settings,
  rates,
  publishStatus,
  onDirtyChange,
}) {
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

  const current = JSON.stringify(form);
  const dirty = current !== saved;
  const saving = fetcher.state !== "idle";
  const result = fetcher.data;
  // the storefront doesn't have the saved settings (e.g. a publish failed):
  // allow Save even without edits
  const needsPublish = publishStatus === "stale";
  // never saved: the prices shown are only a proposal (the form delivers for
  // free until they are saved), so Save is available without edits
  const canSave = dirty || needsPublish || !settings.exists;
  // set on the click itself: a second click before the page re-renders
  // must not send a second save
  const inFlight = useRef(false);
  const [checkError, setCheckError] = useState("");

  const wilayaName = useMemo(() => {
    const names = new Map(source.wilayas.map((w) => [String(w.code), w.name]));
    return (code) => names.get(String(code)) || "";
  }, [source.wilayas]);

  useEffect(() => {
    if (fetcher.state === "idle") inFlight.current = false;
  }, [fetcher.state]);

  useEffect(() => {
    if (!result) return;
    // saved: the database has it, even when publishing failed
    if (result.ok || result.saved) setSaved(pending.current);
    if (result.ok) shopify.toast.show("Shipping settings saved & published");
    else if (result.error) shopify.toast.show(result.error, { isError: true });
  }, [result, shopify]);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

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
    if (saving || inFlight.current) return;
    const problem =
      ratesProblem(form, form.rows, wilayaName) ||
      deskChoiceProblem(form, form.rows, source.wilayas);
    setCheckError(problem);
    if (problem) {
      shopify.toast.show(problem, { isError: true });
      return;
    }
    inFlight.current = true;
    pending.current = current;
    fetcher.submit({ intent: "save", payload: current }, { method: "POST" });
  };
  const discard = () => {
    setCheckError("");
    setForm(JSON.parse(saved));
  };
  const shownError = checkError || (result && !result.ok ? result.error : "");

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
          ...f.rows[w.code],
          home: fee && fee.home > 0 ? String(fee.home) : "",
          desk: fee && fee.desk > 0 && w.desks > 0 ? String(fee.desk) : "",
        };
      }
      return { ...f, rows };
    });

  const applyMargin = (delta) =>
    setForm((f) => {
      const rows = {};
      for (const w of source.wilayas) {
        const fee = source.fees[w.code];
        rows[w.code] = {
          ...f.rows[w.code],
          home:
            fee && fee.home > 0 ? String(Math.max(0, fee.home + delta)) : "",
          desk:
            fee && fee.desk > 0 && w.desks > 0
              ? String(Math.max(0, fee.desk + delta))
              : "",
        };
      }
      return { ...f, rows };
    });

  // the communes chosen as stop desks in one wilaya (deskCommunes; null =
  // the company's or the built-in desks as they are)
  const setDeskOn = (code, commune, on) =>
    setForm((f) => {
      const w = source.wilayas.find((x) => x.code === code);
      const pool = w?.deskPool || w?.deskNames || [];
      const row = f.rows[code] || { home: "", desk: "", deskCommunes: null };
      const current = Array.isArray(row.deskCommunes)
        ? row.deskCommunes
        : w?.deskNames || [];
      const next = current.filter((c) => c !== commune);
      if (on) next.push(commune);
      // in the list's order, so the same choice always gives the same data
      const ordered = pool.filter((c) => next.includes(c));
      return {
        ...f,
        rows: { ...f.rows, [code]: { ...row, deskCommunes: ordered } },
      };
    });
  // reset: the company's (or built-in) desks; none: no stop desk there
  const setAllDesks = (code, reset) =>
    setForm((f) => {
      const row = f.rows[code] || { home: "", desk: "", deskCommunes: null };
      return {
        ...f,
        rows: {
          ...f.rows,
          [code]: { ...row, deskCommunes: reset ? null : [] },
        },
      };
    });

  const applyBulk = ({ home, desk }) =>
    setForm((f) => {
      const rows = {};
      for (const w of source.wilayas) {
        const row = { ...f.rows[w.code] };
        if (home !== undefined && home !== "") row.home = home;
        // stop desk: wherever the wilaya has a stop desk (the merchant's
        // choice, or the company's / built-in desks)
        const desks = Array.isArray(row.deskCommunes)
          ? row.deskCommunes
          : w.deskNames || [];
        if (desk !== undefined && desk !== "" && desks.length > 0) {
          row.desk = desk;
        }
        rows[w.code] = row;
      }
      return { ...f, rows };
    });

  return (
    <>
      <ui-save-bar id={saveBarId}>
        <button
          variant="primary"
          loading={saving ? "" : undefined}
          disabled={saving || undefined}
          onClick={save}
        >
          Save
        </button>
        <button disabled={saving || undefined} onClick={discard}>
          Discard
        </button>
      </ui-save-bar>

      {needsPublish && (
        <s-section>
          <s-banner
            tone="warning"
            heading="Your storefront shows older shipping settings"
          >
            The last publish didn&apos;t reach your storefront, so customers may
            see other delivery prices. Save again to update it.
            {/* with no edit, Shopify's save bar is not shown: this button
                is the way to publish */}
            <s-button
              slot="secondary-actions"
              loading={saving || undefined}
              disabled={saving || !canSave || undefined}
              onClick={save}
            >
              Save shipping
            </s-button>
          </s-banner>
        </s-section>
      )}
      {!settings.exists && !needsPublish && !dirty && (
        <s-section>
          <s-banner tone="info" heading="These delivery prices are not saved yet">
            Until you save them, your COD form delivers for free. Check them
            below, then save.
            <s-button
              slot="secondary-actions"
              loading={saving || undefined}
              disabled={saving || !canSave || undefined}
              onClick={save}
            >
              Save shipping
            </s-button>
          </s-banner>
        </s-section>
      )}
      {shownError && (
        <s-section>
          <s-banner tone="critical">{shownError}</s-banner>
        </s-section>
      )}

      <s-section>
        <SectionHeader
          title="Delivery pricing &amp; methods"
          subtitle="How the delivery price is calculated, and the methods offered."
        />
        <s-grid
          gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 280px), 1fr))"
          gap="base"
        >
          <s-box padding="base" border="base" borderRadius="base">
            <s-stack direction="block" gap="small">
              <s-text fontWeight="semibold">Pricing mode</s-text>
              <PSelect
                label="How shipping is calculated"
                value={form.mode}
                onChange={(val) => set({ mode: val })}
              >
                <s-option value="province">
                  Price by wilaya ({source.wilayas.length} wilayas)
                </s-option>
                <s-option value="free">Free delivery nationwide</s-option>
              </PSelect>
              <s-text color="subdued" fontSize="small">
                {form.mode === "free"
                  ? "Customers pay 0 DZD shipping across all active wilayas."
                  : "Shipping fees update dynamically on the storefront as soon as the customer selects their wilaya & delivery method."}
              </s-text>
            </s-stack>
          </s-box>

          <s-box padding="base" border="base" borderRadius="base">
            <s-stack direction="block" gap="small">
              <s-text fontWeight="semibold">Available methods</s-text>
              <PSwitch
                label="Home delivery (À domicile)"
                checked={form.homeEnabled}
                onChange={(checked) => set({ homeEnabled: checked })}
              />
              {form.homeEnabled && (
                <PTextField
                  label="Custom home delivery label (optional)"
                  value={form.homeLabel}
                  maxlength={40}
                  placeholder="Leave blank to use form language default"
                  onChange={(val) => set({ homeLabel: val })}
                />
              )}

              <s-divider />

              <PSwitch
                label="Stop desk pickup (Point relais)"
                checked={form.deskEnabled}
                onChange={(checked) => set({ deskEnabled: checked })}
              />
              {form.deskEnabled && (
                <PTextField
                  label="Custom stop desk label (optional)"
                  value={form.deskLabel}
                  maxlength={40}
                  placeholder="Leave blank to use form language default"
                  onChange={(val) => set({ deskLabel: val })}
                />
              )}
            </s-stack>
          </s-box>
        </s-grid>
      </s-section>

      {form.mode === "province" && (
        <WilayaRatesTable
          source={source}
          form={form}
          onSetRow={setRow}
          onUseCompanyPrices={useCompanyPrices}
          onApplyBulk={applyBulk}
          onAddMargin={applyMargin}
          onSetDeskOn={setDeskOn}
          onSetAllDesks={setAllDesks}
        />
      )}
    </>
  );
}

/* -------------------------------------------------------------------- page */

export default function ShippingPage() {
  const {
    carrier,
    defaultSource,
    settings,
    rates,
    freeShippingTiers,
    knownCarriers,
    firstTime,
    publishStatus,
  } = useLoaderData();
  const source = carrier || defaultSource;
  // unsaved price edits: the company actions would reload the prices and
  // lose them, so they wait until the merchant saves or discards
  const [pricesDirty, setPricesDirty] = useState(false);

  return (
    <s-page heading="Shipping & delivery">
      <s-section>
        <PageIntro title="Delivery across Algeria">
          Connect your delivery company, then choose the delivery methods and
          the price of each wilaya. Your COD form shows the right price as soon
          as the customer picks their wilaya.
        </PageIntro>
      </s-section>
      {freeShippingTiers.length > 0 && (
        <s-section>
          <s-banner
            tone="info"
            heading="Free shipping override active in Smart Offers"
          >
            Your Quantity Breaks currently unlock <strong>Free Shipping</strong>{" "}
            for tier(s): <strong>{freeShippingTiers.join(", ")}</strong>.
            Customers picking those tiers will see Free Shipping instead of the
            wilaya rate below.
            <s-button slot="secondary-actions" href="/app/offers">
              Edit Smart Offers
            </s-button>
          </s-banner>
        </s-section>
      )}
      <CarrierCard
        carrier={carrier}
        knownCarriers={knownCarriers}
        firstTime={firstTime}
        locked={pricesDirty}
      />
      <DeliveryOptions
        key={carrier?.lastSyncAt || "default"}
        source={source}
        settings={settings}
        rates={rates}
        publishStatus={publishStatus}
        onDirtyChange={setPricesDirty}
      />
    </s-page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => boundary.headers(headersArgs);

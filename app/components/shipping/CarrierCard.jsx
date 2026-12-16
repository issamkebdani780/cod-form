/* eslint-disable react/prop-types */
import { useEffect, useState } from "react";
import { useFetcher } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import {
  PPasswordField,
  PSelect,
  PTextField,
  PUrlField,
} from "../PolarisControls";
import { SectionHeader } from "../ui";

export function CarrierCard({ carrier, knownCarriers, firstTime, locked }) {
  const fetcher = useFetcher();
  const shopify = useAppBridge();
  const busy = fetcher.state !== "idle";
  // locked: unsaved price edits below, which these actions would overwrite
  const off = busy || locked || undefined;
  const result = fetcher.data;

  const [choice, setChoice] = useState(knownCarriers[0]?.id || "other");
  const [companyName, setCompanyName] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [token, setToken] = useState("");
  const [confirming, setConfirming] = useState(false);

  useEffect(() => {
    if (result?.ok && result.message) {
      shopify.toast.show(result.message);
      if (result.intent === "connect") setToken("");
      if (result.intent === "disconnect") setConfirming(false);
    }
  }, [result, shopify]);

  const run = (intent) => {
    if (busy || locked) return;
    fetcher.submit({ intent }, { method: "POST" });
  };

  const handleConnect = (e) => {
    e.preventDefault();
    if (busy || locked) return;
    fetcher.submit(
      {
        intent: "connect",
        carrier: choice,
        companyName,
        baseUrl,
        token,
      },
      { method: "POST" },
    );
  };

  return (
    <s-section>
      <SectionHeader icon="truck" tone="orange" title="Delivery company (Ecotrack)" subtitle="Connect your account: real prices, stop desks and parcel tracking." />
      {firstTime && (
        <s-box paddingBlockEnd="base">
          <s-banner tone="info" heading="Step 1: Connect your delivery company">
            Paste your Ecotrack API token to automatically load all active
            wilayas, communes, stop desks, and official delivery fees. No
            token? Use the default DHD prices and stop desks: you can change
            the prices and choose the stop desks of each wilaya below.
          </s-banner>
        </s-box>
      )}

      {result && !result.ok && (
        <s-box paddingBlockEnd="base">
          <s-banner tone="critical">{result.error}</s-banner>
        </s-box>
      )}
      {result?.warning && (
        <s-box paddingBlockEnd="base">
          <s-banner tone="warning">{result.warning}</s-banner>
        </s-box>
      )}
      {locked && (
        <s-box paddingBlockEnd="base">
          <s-banner tone="info">
            You have unsaved price changes below. Save or discard them before
            you connect, sync or disconnect the delivery company: those actions
            reload the prices.
          </s-banner>
        </s-box>
      )}

      {!carrier ? (
        <form onSubmit={handleConnect}>
          <s-stack direction="block" gap="base">
            <s-grid
              gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 240px), 1fr))"
              gap="base"
            >
              <PSelect
                label="Delivery company"
                value={choice}
                onChange={(val) => setChoice(val)}
              >
                {knownCarriers.map((c) => (
                  <s-option key={c.id} value={c.id}>
                    {c.name}
                  </s-option>
                ))}
                <s-option value="other">Another Ecotrack company</s-option>
              </PSelect>

              <PPasswordField
                label="API token"
                value={token}
                placeholder="Paste your Ecotrack Bearer token"
                details="Copied from your carrier dashboard (Settings → API). Stored encrypted."
                onChange={(val) => setToken(val)}
              />
            </s-grid>

            {choice === "other" && (
              <s-grid
                gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 240px), 1fr))"
                gap="base"
              >
                <PTextField
                  label="Company name"
                  value={companyName}
                  placeholder="e.g. My Express DZ"
                  onChange={(val) => setCompanyName(val)}
                />
                <PUrlField
                  label="Ecotrack API address"
                  value={baseUrl}
                  placeholder="https://company.ecotrack.dz"
                  details="Use the exact HTTPS domain of your Ecotrack platform."
                  onChange={(val) => setBaseUrl(val)}
                />
              </s-grid>
            )}

            <s-stack direction="inline" gap="small" alignItems="center">
              <s-button
                type="submit"
                variant="primary"
                loading={busy || undefined}
                disabled={off}
              >
                {busy ? "Verifying token & syncing..." : "Connect carrier"}
              </s-button>
              {firstTime && (
                <s-button
                  variant="secondary"
                  disabled={off}
                  onClick={() => run("use_default")}
                >
                  Use default rates (no token)
                </s-button>
              )}
              {firstTime && (
                <s-button
                  variant="tertiary"
                  disabled={off}
                  onClick={() => run("skip")}
                >
                  Skip for now (free delivery)
                </s-button>
              )}
            </s-stack>
            {!firstTime && (
              <s-text color="subdued" fontSize="small">
                No token connected: your form uses the default DHD wilayas,
                communes and stop desks, with the prices below.
              </s-text>
            )}
          </s-stack>
        </form>
      ) : (
        <s-stack direction="block" gap="base">
          <s-box
            padding="base"
            border="base"
            borderRadius="base"
            background="subdued"
          >
            <s-stack
              direction="inline"
              justifyContent="space-between"
              alignItems="center"
              gap="base"
            >
              <s-stack direction="block" gap="small-200">
                <s-stack direction="inline" gap="small" alignItems="center">
                  <s-heading fontSize="base">{carrier.name}</s-heading>
                  <s-badge
                    tone={carrier.status === "connected" ? "success" : "critical"}
                  >
                    {carrier.status === "connected"
                      ? "Connected"
                      : "Token refused"}
                  </s-badge>
                  <s-badge tone="neutral">
                    {carrier.provider || "ecotrack"}
                  </s-badge>
                </s-stack>
                <s-text color="subdued" fontSize="small">
                  {carrier.host} · Token ending in ••••{carrier.tokenHint} · Last
                  sync:{" "}
                  {carrier.lastSyncAt
                    ? carrier.lastSyncAt.replace("T", " ").slice(0, 16) + " UTC"
                    : "never"}
                </s-text>
              </s-stack>

              <s-stack direction="inline" gap="small">
                <s-button
                  variant="secondary"
                  loading={busy || undefined}
                  disabled={off}
                  onClick={() => run("sync")}
                >
                  Sync data
                </s-button>
                {!confirming ? (
                  <s-button
                    variant="tertiary"
                    tone="critical"
                    disabled={off}
                    onClick={() => setConfirming(true)}
                  >
                    Disconnect
                  </s-button>
                ) : (
                  <>
                    <s-button
                      variant="primary"
                      tone="critical"
                      disabled={off}
                      onClick={() => run("disconnect")}
                    >
                      Confirm disconnect
                    </s-button>
                    <s-button
                      variant="secondary"
                      onClick={() => setConfirming(false)}
                    >
                      Cancel
                    </s-button>
                  </>
                )}
              </s-stack>
            </s-stack>
          </s-box>

          <s-grid
            gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 150px), 1fr))"
            gap="small"
          >
            {[
              { label: "Active Wilayas", value: carrier.summary.wilayas },
              { label: "Active Communes", value: carrier.summary.communes },
              {
                label: "Stop-desk Communes",
                value: carrier.summary.deskCommunes,
              },
              { label: "Registered Desks", value: carrier.summary.desks },
            ].map((stat) => (
              <s-box
                key={stat.label}
                padding="small-100"
                border="base"
                borderRadius="base"
              >
                <s-text color="subdued" fontSize="small">
                  {stat.label}
                </s-text>
                <div>
                  <s-text fontWeight="semibold">{stat.value}</s-text>
                </div>
              </s-box>
            ))}
          </s-grid>

          {carrier.status !== "connected" && (
            <s-banner tone="critical">
              The delivery company no longer accepts this token. Disconnect and
              reconnect with a fresh API token.
            </s-banner>
          )}
        </s-stack>
      )}
    </s-section>
  );
}

/* eslint-disable react/prop-types */
import { useEffect, useState } from "react";
import { useFetcher, useLoaderData, useRouteError } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import {
  PixelError,
  deletePixel,
  fillMissingCatalogCountry,
  getPublicPixels,
  listPixels,
  removePixelToken,
  savePixel,
  togglePixel,
} from "../models/pixels.server";
import { sendTestPixelEvent } from "../models/capi.server";
import { publishPixels } from "../models/publish.server";
import { ConfirmModal } from "../components/ConfirmModal";
import {
  PCheckbox,
  PPasswordField,
  PSelect,
  PSwitch,
  PTextField,
} from "../components/PolarisControls";
import { SectionHeader } from "../components/ui";

const PLATFORMS = {
  meta: {
    name: "Meta (Facebook & Instagram)",
    short: "Meta",
    placeholder: "123456789012345",
    pixelHelp: "Events Manager → Data sources → your pixel. The ID is under its name.",
    tokenHelp:
      "Events Manager → your pixel → Settings → Conversions API → Generate access token.",
    testHelp: "Events Manager → your pixel → Test events → Website → copy the code (e.g. TEST12345).",
  },
  tiktok: {
    name: "TikTok",
    short: "TikTok",
    placeholder: "CXXXXXXXXXXXXXXXXXXX",
    pixelHelp: "TikTok Ads Manager → Tools → Events → Web events → your pixel ID.",
    tokenHelp: "TikTok Events Manager → your pixel → Settings → Events API → Generate access token.",
    testHelp: "TikTok Events Manager → your pixel → Test events → copy the test code.",
  },
  snapchat: {
    name: "Snapchat",
    short: "Snapchat",
    placeholder: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
    pixelHelp: "Snap Ads Manager → Events Manager → your pixel ID.",
    tokenHelp: "Snap Business Manager → Business details → Conversions API tokens → Generate token.",
    testHelp: "",
  },
};

function formatTime(iso) {
  if (!iso) return "";
  return iso.replace("T", " ").slice(0, 16) + " UTC";
}

// the country a Shopify catalogue feed is built for (shopify_<COUNTRY>_…)
async function getShopCountry(admin) {
  try {
    const res = await admin.graphql(
      `#graphql
      query CodShopCountry {
        shop {
          billingAddress {
            countryCodeV2
          }
        }
      }`,
    );
    const json = await res.json();
    return json.data?.shop?.billingAddress?.countryCodeV2 || "";
  } catch {
    return "";
  }
}

async function syncStorefront(admin, shop) {
  try {
    await publishPixels(admin, await getPublicPixels(shop));
    return null;
  } catch (error) {
    console.error("Publishing pixels failed:", error);
    return `Saved, but the store could not be updated: ${error.message}`;
  }
}

export const loader = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  // Meta pixels saved before the shop's country was known get the Shopify
  // catalogue ids now, and the store is updated once
  const shopCountry = await getShopCountry(admin);
  if (shopCountry) {
    const changed = await fillMissingCatalogCountry(shop, shopCountry).catch(() => 0);
    if (changed > 0) await syncStorefront(admin, shop);
  }
  return { pixels: await listPixels(shop) };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const form = await request.formData();
  const intent = String(form.get("intent") || "");
  const id = String(form.get("id") || "");

  try {
    if (intent === "save") {
      await savePixel({
        shop,
        id,
        shopCountry: await getShopCountry(admin),
        input: {
          platform: String(form.get("platform") || "meta"),
          pixelId: String(form.get("pixelId") || ""),
          accessToken: String(form.get("accessToken") || ""),
          testEventCode: String(form.get("testEventCode") || ""),
          purchaseTrigger:
            form.get("confirmedOnly") === "true" ? "on_confirm" : "on_submit",
        },
      });
      return {
        ok: true,
        intent,
        message: id ? "Pixel updated" : "Pixel added",
        warning: await syncStorefront(admin, shop),
      };
    }

    if (intent === "toggle") {
      await togglePixel({ shop, id, enabled: form.get("enabled") === "true" });
      return {
        ok: true,
        intent,
        message: form.get("enabled") === "true" ? "Pixel turned on" : "Pixel turned off",
        warning: await syncStorefront(admin, shop),
      };
    }

    if (intent === "removeToken") {
      await removePixelToken({ shop, id });
      return {
        ok: true,
        intent,
        message: "Token removed",
        warning: await syncStorefront(admin, shop),
      };
    }

    if (intent === "delete") {
      const deleted = await deletePixel({ shop, id });
      if (!deleted) return { ok: false, intent, error: "Pixel not found." };
      return {
        ok: true,
        intent,
        message: "Pixel deleted",
        warning: await syncStorefront(admin, shop),
      };
    }

    if (intent === "test") {
      const res = await sendTestPixelEvent({ shop, pixelId: id });
      if (!res.ok) return { ok: false, intent, error: res.error };
      return {
        ok: true,
        intent,
        message: "Test event sent",
        detail: res.warning
          ? `The platform received the test event and says: ${res.warning}`
          : "Received. Open Test events in your ad platform's Events Manager to see it (it is not counted as a sale).",
        warning: res.warning || null,
      };
    }
  } catch (error) {
    if (error instanceof PixelError) {
      return { ok: false, intent, error: error.message };
    }
    throw error;
  }

  return { ok: false, error: "Unsupported action" };
};

const EMPTY_FORM = {
  id: "",
  platform: "meta",
  pixelId: "",
  accessToken: "",
  testEventCode: "",
  confirmedOnly: false,
  hadToken: false,
};

export default function PixelsPage() {
  const { pixels } = useLoaderData();
  const saveFetcher = useFetcher();
  const rowFetcher = useFetcher();
  const shopify = useAppBridge();

  const [form, setForm] = useState(EMPTY_FORM);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const editing = Boolean(form.id);
  const set = (patch) => setForm((prev) => ({ ...prev, ...patch }));

  useEffect(() => {
    const res = saveFetcher.data;
    if (!res) return;
    if (res.ok) {
      shopify.toast.show(res.message);
      setForm(EMPTY_FORM);
    } else if (res.error) {
      shopify.toast.show(res.error, { isError: true });
    }
  }, [saveFetcher.data, shopify]);

  useEffect(() => {
    const res = rowFetcher.data;
    if (!res) return;
    if (res.ok && res.message) shopify.toast.show(res.message);
    else if (res.ok === false && res.error) {
      shopify.toast.show(res.error, { isError: true });
    }
    if (res.ok && res.intent === "removeToken") {
      setForm((prev) => ({ ...prev, hadToken: false, confirmedOnly: false }));
    }
  }, [rowFetcher.data, shopify]);

  const platform = PLATFORMS[form.platform] || PLATFORMS.meta;
  const saving = saveFetcher.state !== "idle";
  const rowBusy = rowFetcher.state !== "idle";
  const hasToken = form.hadToken || Boolean(form.accessToken.trim());

  const startEdit = (pixel) => {
    setForm({
      id: pixel.id,
      platform: pixel.platform,
      pixelId: pixel.pixelId,
      accessToken: "",
      testEventCode: pixel.testEventCode || "",
      confirmedOnly: pixel.purchaseTrigger === "on_confirm",
      hadToken: pixel.hasCapi,
    });
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    saveFetcher.submit(
      {
        intent: "save",
        id: form.id,
        platform: form.platform,
        pixelId: form.pixelId.trim(),
        accessToken: form.accessToken.trim(),
        testEventCode: hasToken ? form.testEventCode.trim() : "",
        confirmedOnly: String(hasToken && form.confirmedOnly),
      },
      { method: "POST" },
    );
  };

  const rowResult = rowFetcher.data;

  return (
    <s-page heading="Pixels" inlineSize="base">
      <s-section>
        <SectionHeader
          icon="target"
          tone="pink"
          title={editing ? "Edit pixel" : "Add a pixel"}
          subtitle="Meta, TikTok or Snapchat: the events of your COD form, sent from the browser and the server."
        />
        <s-box paddingBlockEnd="base">
          <s-paragraph color="subdued">
            Paste your Pixel ID and save. Page views, form views, checkouts and
            purchases are tracked automatically.
          </s-paragraph>
        </s-box>

        {saveFetcher.data?.warning && (
          <s-box paddingBlockEnd="base">
            <s-banner tone="warning">{saveFetcher.data.warning}</s-banner>
          </s-box>
        )}

        <form onSubmit={handleSubmit}>
          <s-stack direction="block" gap="base">
            <PSelect
              label="Platform"
              value={form.platform}
              onChange={(val) => set({ platform: val })}
            >
              {Object.entries(PLATFORMS).map(([key, p]) => (
                <s-option key={key} value={key}>
                  {p.name}
                </s-option>
              ))}
            </PSelect>

            <PTextField
              label="Pixel ID"
              value={form.pixelId}
              placeholder={platform.placeholder}
              details={platform.pixelHelp}
              required
              onChange={(val) => set({ pixelId: val })}
            />

            <PPasswordField
              label="Conversions API access token (recommended)"
              value={form.accessToken}
              placeholder={
                form.hadToken
                  ? "Saved. Leave empty to keep it"
                  : "Paste the access token"
              }
              details={`Sends purchases from the server too, so orders are counted even with ad blockers or iOS. ${platform.tokenHelp}`}
              onChange={(val) => set({ accessToken: val })}
            />

            {editing && form.hadToken && (
              <s-stack direction="inline">
                <s-button
                  variant="tertiary"
                  tone="critical"
                  disabled={rowBusy || undefined}
                  onClick={() =>
                    rowFetcher.submit(
                      { intent: "removeToken", id: form.id },
                      { method: "POST" },
                    )
                  }
                >
                  Remove saved token
                </s-button>
              </s-stack>
            )}

            {hasToken && (
              <s-box padding="base" border="base" borderRadius="base">
                <s-stack direction="block" gap="base">
                  <PCheckbox
                    label="Count a purchase only after I confirm the order"
                    details="Fake or cancelled orders are not reported as sales. The purchase is sent when you set the order to Confirmed."
                    checked={form.confirmedOnly}
                    onChange={(checked) => set({ confirmedOnly: checked })}
                  />
                  {platform.testHelp && (
                    <PTextField
                      label="Test event code (optional)"
                      value={form.testEventCode}
                      placeholder="TEST12345"
                      details={`Only used by the "Send test" button, never for real orders. ${platform.testHelp}`}
                      onChange={(val) => set({ testEventCode: val })}
                    />
                  )}
                </s-stack>
              </s-box>
            )}

            <s-stack direction="inline" gap="small">
              <s-button
                type="submit"
                variant="primary"
                loading={saving || undefined}
                disabled={saving || !form.pixelId.trim() || undefined}
              >
                {editing ? "Save changes" : "Add pixel"}
              </s-button>
              {editing && (
                <s-button variant="secondary" onClick={() => setForm(EMPTY_FORM)}>
                  Cancel
                </s-button>
              )}
            </s-stack>
          </s-stack>
        </form>
      </s-section>

      <s-section>
        <SectionHeader icon="list" tone="blue" title="Your pixels" subtitle="Every pixel receives the form events, without duplicates." />
        {rowResult?.intent === "test" && (
          <s-box paddingBlockEnd="base">
            {rowResult.ok ? (
              <s-banner tone={rowResult.warning ? "warning" : "success"}>
                {rowResult.detail}
              </s-banner>
            ) : (
              <s-banner tone="critical">{rowResult.error}</s-banner>
            )}
          </s-box>
        )}
        {rowResult?.warning && rowResult.intent !== "test" && (
          <s-box paddingBlockEnd="base">
            <s-banner tone="warning">{rowResult.warning}</s-banner>
          </s-box>
        )}

        {pixels.length === 0 ? (
          <s-paragraph color="subdued">No pixel yet. Add one above.</s-paragraph>
        ) : (
          <s-table>
            <s-table-header-row slot="header">
              <s-table-header>Pixel</s-table-header>
              <s-table-header>Tracking</s-table-header>
              <s-table-header>On</s-table-header>
              <s-table-header>Actions</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {pixels.map((p) => (
                <s-table-row key={p.id}>
                  <s-table-cell>
                    <s-stack direction="inline" gap="small-200" alignItems="center">
                      <s-badge tone="info">
                        {PLATFORMS[p.platform]?.short || p.platform}
                      </s-badge>
                      <s-text fontWeight="semibold">{p.pixelId}</s-text>
                    </s-stack>
                  </s-table-cell>

                  <s-table-cell>
                    <s-stack direction="block" gap="small-200">
                      <s-stack direction="inline" gap="small-200">
                        <s-badge tone={p.hasCapi ? "success" : "neutral"}>
                          {p.hasCapi ? "Browser + server" : "Browser only"}
                        </s-badge>
                        {p.purchaseTrigger === "on_confirm" && (
                          <s-badge>Purchase on confirm</s-badge>
                        )}
                      </s-stack>
                      {p.hasCapi && p.lastError ? (
                        <s-text tone="critical" fontSize="small">
                          {p.lastError.slice(0, 120)}
                        </s-text>
                      ) : p.hasCapi && p.lastEventAt ? (
                        <s-text color="subdued" fontSize="small">
                          Last server event {formatTime(p.lastEventAt)}
                        </s-text>
                      ) : null}
                    </s-stack>
                  </s-table-cell>

                  <s-table-cell>
                    <PSwitch
                      label="Pixel on"
                      labelAccessibilityVisibility="exclusive"
                      checked={p.enabled}
                      disabled={rowBusy}
                      onChange={(checked) =>
                        rowFetcher.submit(
                          { intent: "toggle", id: p.id, enabled: String(checked) },
                          { method: "POST" },
                        )
                      }
                    />
                  </s-table-cell>

                  <s-table-cell>
                    <s-stack direction="inline" gap="small-200">
                      {p.hasCapi && (
                        <s-button
                          variant="secondary"
                          disabled={rowBusy || undefined}
                          onClick={() =>
                            rowFetcher.submit(
                              { intent: "test", id: p.id },
                              { method: "POST" },
                            )
                          }
                        >
                          Send test
                        </s-button>
                      )}
                      <s-button variant="secondary" onClick={() => startEdit(p)}>
                        Edit
                      </s-button>
                      <s-button
                        variant="tertiary"
                        tone="critical"
                        disabled={rowBusy || undefined}
                        onClick={() => setDeleteTarget(p)}
                      >
                        Delete
                      </s-button>
                    </s-stack>
                  </s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        )}
      </s-section>

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Delete pixel?"
        message={`Pixel ${deleteTarget?.pixelId || ""} will stop tracking your store.`}
        confirmLabel="Delete pixel"
        destructive
        onCancel={() => setDeleteTarget(null)}
        onConfirm={() => {
          if (deleteTarget) {
            rowFetcher.submit(
              { intent: "delete", id: deleteTarget.id },
              { method: "POST" },
            );
            if (deleteTarget.id === form.id) setForm(EMPTY_FORM);
          }
          setDeleteTarget(null);
        }}
      />
    </s-page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => boundary.headers(headersArgs);

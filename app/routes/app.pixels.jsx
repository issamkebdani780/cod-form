/* eslint-disable react/prop-types */
import { useEffect, useState } from "react";
import { useFetcher, useLoaderData, useRouteError } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import {
  PixelError,
  deletePixel,
  getPublicPixels,
  listPixels,
  savePixel,
  togglePixel,
} from "../models/pixels.server";
import { sendTestPixelEvent } from "../models/capi.server";
import { publishPixels } from "../models/publish.server";

const PLATFORM_META = {
  meta: {
    name: "Meta (Facebook & Instagram)",
    short: "Meta",
    placeholder: "123456789012345",
    capiHelp: "Events Manager → Settings → Conversions API → Generate access token",
    testPlaceholder: "TEST12345",
  },
  tiktok: {
    name: "TikTok Ads",
    short: "TikTok",
    placeholder: "CXXXXXXXXXXXXXXX",
    capiHelp: "TikTok Events Manager → Settings → Events API Access Token",
    testPlaceholder: "TEST12345",
  },
  snapchat: {
    name: "Snapchat Ads",
    short: "Snapchat",
    placeholder: "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
    capiHelp: "Snap Business Manager → Business Details → Conversions API Token",
    testPlaceholder: "",
  },
};

function formatTime(iso) {
  if (!iso) return "No events yet";
  return iso.replace("T", " ").slice(0, 16) + " UTC";
}

export const loader = async ({ request }) => {
  const { session } = await authenticate.admin(request);
  const pixels = await listPixels(session.shop);
  return { pixels };
};

export const action = async ({ request }) => {
  const { admin, session } = await authenticate.admin(request);
  const shop = session.shop;
  const form = await request.formData();
  const intent = String(form.get("intent") || "");

  async function syncStorefront() {
    try {
      const publicList = await getPublicPixels(shop);
      await publishPixels(admin, publicList);
      return null;
    } catch (error) {
      console.error("Publishing pixels failed:", error);
      return `Saved, but publishing to storefront failed: ${error.message}`;
    }
  }

  try {
    if (intent === "save") {
      await savePixel({
        shop,
        id: String(form.get("id") || ""),
        input: {
          platform: String(form.get("platform") || "meta"),
          label: String(form.get("label") || ""),
          pixelId: String(form.get("pixelId") || ""),
          accessToken: String(form.get("accessToken") || ""),
          clearToken: form.get("clearToken") === "true",
          testEventCode: String(form.get("testEventCode") || ""),
          enabled: form.get("enabled") !== "false",
          trackPurchase: form.get("trackPurchase") === "true",
          trackInitiateCheckout: form.get("trackInitiateCheckout") === "true",
          trackAddToCart: form.get("trackAddToCart") === "true",
          trackViewContent: form.get("trackViewContent") === "true",
          purchaseTrigger: String(form.get("purchaseTrigger") || "on_submit"),
        },
      });
      return {
        ok: true,
        intent,
        message: form.get("id")
          ? "Pixel updated & published"
          : "Pixel added & published",
        warning: await syncStorefront(),
      };
    }

    if (intent === "toggle") {
      await togglePixel({
        shop,
        id: String(form.get("id") || ""),
        enabled: form.get("enabled") === "true",
      });
      return {
        ok: true,
        intent,
        message: "Pixel status updated",
        warning: await syncStorefront(),
      };
    }

    if (intent === "delete") {
      const deleted = await deletePixel({
        shop,
        id: String(form.get("id") || ""),
      });
      if (!deleted) return { ok: false, intent, error: "Pixel not found." };
      return {
        ok: true,
        intent,
        message: "Pixel removed",
        warning: await syncStorefront(),
      };
    }

    if (intent === "test") {
      const res = await sendTestPixelEvent({
        shop,
        pixelId: String(form.get("id") || ""),
      });
      if (!res.ok) return { ok: false, intent, error: res.error };
      return {
        ok: true,
        intent,
        message:
          "Test Purchase event accepted! Check your ad platform's Events Manager.",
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
  label: "",
  pixelId: "",
  accessToken: "",
  clearToken: false,
  testEventCode: "",
  enabled: true,
  trackPurchase: true,
  trackInitiateCheckout: true,
  trackAddToCart: false,
  trackViewContent: false,
  purchaseTrigger: "on_submit",
};

export default function PixelsPage() {
  const { pixels } = useLoaderData();
  const saveFetcher = useFetcher();
  const rowFetcher = useFetcher();
  const shopify = useAppBridge();

  const [form, setForm] = useState(EMPTY_FORM);
  const editing = Boolean(form.id);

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
  }, [rowFetcher.data, shopify]);

  const meta = PLATFORM_META[form.platform] || PLATFORM_META.meta;
  const saving = saveFetcher.state !== "idle";
  const rowBusy = rowFetcher.state !== "idle";

  const startEdit = (pixel) => {
    setForm({
      id: pixel.id,
      platform: pixel.platform,
      label: pixel.label,
      pixelId: pixel.pixelId,
      accessToken: "",
      clearToken: false,
      testEventCode: pixel.testEventCode,
      enabled: pixel.enabled,
      trackPurchase: pixel.trackPurchase,
      trackInitiateCheckout: pixel.trackInitiateCheckout,
      trackAddToCart: pixel.trackAddToCart,
      trackViewContent: pixel.trackViewContent,
      purchaseTrigger: pixel.purchaseTrigger,
    });
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    saveFetcher.submit(
      {
        intent: "save",
        id: form.id,
        platform: form.platform,
        label: form.label,
        pixelId: form.pixelId,
        accessToken: form.accessToken,
        clearToken: String(form.clearToken),
        testEventCode: form.testEventCode,
        enabled: String(form.enabled),
        trackPurchase: String(form.trackPurchase),
        trackInitiateCheckout: String(form.trackInitiateCheckout),
        trackAddToCart: String(form.trackAddToCart),
        trackViewContent: String(form.trackViewContent),
        purchaseTrigger: form.purchaseTrigger,
      },
      { method: "POST" },
    );
  };

  const countBy = (platform) =>
    pixels.filter((p) => p.platform === platform && p.enabled);

  return (
    <s-page heading="Marketing Pixels & CAPI" inlineSize="large">
      <s-section>
        <s-banner
          heading="Browser Pixel + Server CAPI with automatic deduplication"
          tone="info"
        >
          Every COD order generates a shared <strong>event_id</strong> and
          captures attribution cookies (<code>_fbp</code>, <code>_fbc</code>,{" "}
          <code>_ttp</code>, <code>_scid</code>) plus SHA-256 hashed phone &amp;
          location so Meta, TikTok, and Snapchat match conversions accurately
          even on iOS Safari and ad blockers.
        </s-banner>
      </s-section>

      <s-section heading="Connected platforms">
        <s-grid
          gridTemplateColumns="repeat(auto-fit, minmax(220px, 1fr))"
          gap="base"
        >
          {["meta", "tiktok", "snapchat"].map((key) => {
            const active = countBy(key);
            const capiCount = active.filter((p) => p.hasCapi).length;
            return (
              <s-box
                key={key}
                padding="base"
                border="base"
                borderRadius="base"
                background="subdued"
              >
                <s-stack direction="block" gap="small-200">
                  <s-stack
                    direction="inline"
                    justifyContent="space-between"
                    alignItems="center"
                  >
                    <s-text fontweight="semibold">
                      {PLATFORM_META[key].short}
                    </s-text>
                    <s-badge tone={active.length > 0 ? "success" : "neutral"}>
                      {active.length} active
                    </s-badge>
                  </s-stack>
                  <s-text tone="subdued" fontSize="small">
                    {capiCount > 0
                      ? `${capiCount} with Server CAPI enabled`
                      : active.length > 0
                        ? "Browser pixel only (add CAPI token for higher match)"
                        : "Not configured yet"}
                  </s-text>
                </s-stack>
              </s-box>
            );
          })}
        </s-grid>
      </s-section>

      <s-section
        heading={editing ? "Edit pixel configuration" : "Add a pixel"}
      >
        {saveFetcher.data && !saveFetcher.data.ok && (
          <s-box paddingBlockEnd="base">
            <s-banner tone="critical">{saveFetcher.data.error}</s-banner>
          </s-box>
        )}
        {saveFetcher.data?.warning && (
          <s-box paddingBlockEnd="base">
            <s-banner tone="warning">{saveFetcher.data.warning}</s-banner>
          </s-box>
        )}

        <form onSubmit={handleSubmit}>
          <s-stack direction="block" gap="base">
            <s-grid
              gridTemplateColumns="repeat(auto-fit, minmax(220px, 1fr))"
              gap="base"
            >
              <s-select
                label="Ad platform"
                value={form.platform}
                onChange={(e) =>
                  setForm({ ...form, platform: e.currentTarget.value })
                }
              >
                <s-option value="meta">Meta (Facebook &amp; Instagram)</s-option>
                <s-option value="tiktok">TikTok Ads</s-option>
                <s-option value="snapchat">Snapchat Ads</s-option>
              </s-select>

              <s-text-field
                label="Pixel ID"
                value={form.pixelId}
                placeholder={meta.placeholder}
                onInput={(e) =>
                  setForm({ ...form, pixelId: e.currentTarget.value })
                }
              />

              <s-text-field
                label="Label (optional)"
                value={form.label}
                placeholder="e.g. Main Ad Account"
                onInput={(e) =>
                  setForm({ ...form, label: e.currentTarget.value })
                }
              />
            </s-grid>

            <s-grid
              gridTemplateColumns="repeat(auto-fit, minmax(240px, 1fr))"
              gap="base"
            >
              <s-password-field
                label="Server CAPI Access Token (recommended)"
                value={form.accessToken}
                placeholder={
                  editing
                    ? "Leave empty to keep existing token"
                    : "Paste Conversions / Events API token"
                }
                details={`${meta.capiHelp}. Stored encrypted — never exposed to the browser.`}
                onInput={(e) =>
                  setForm({
                    ...form,
                    accessToken: e.currentTarget.value,
                    clearToken: false,
                  })
                }
              />

              <s-text-field
                label="Test Event Code (optional)"
                value={form.testEventCode}
                placeholder={meta.testPlaceholder || "Optional test code"}
                details="Remove once live so events count as real conversions."
                onInput={(e) =>
                  setForm({ ...form, testEventCode: e.currentTarget.value })
                }
              />

              <s-select
                label="When to fire Purchase event"
                value={form.purchaseTrigger}
                onChange={(e) =>
                  setForm({ ...form, purchaseTrigger: e.currentTarget.value })
                }
              >
                <s-option value="on_submit">
                  Immediately on COD form submit (Browser + CAPI)
                </s-option>
                <s-option value="on_confirm">
                  Only when order is marked Confirmed (Server CAPI — beats fake
                  orders!)
                </s-option>
              </s-select>
            </s-grid>

            <s-box
              padding="small-100"
              border="base"
              borderRadius="base"
              background="subdued"
            >
              <s-stack direction="block" gap="small-200">
                <s-text fontweight="semibold" fontSize="small">
                  Events to track
                </s-text>
                <s-stack direction="inline" gap="base">
                  <s-checkbox
                    label="Purchase / CompletePayment"
                    checked={form.trackPurchase || undefined}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        trackPurchase: e.currentTarget.checked,
                      })
                    }
                  />
                  <s-checkbox
                    label="InitiateCheckout (when customer starts filling form)"
                    checked={form.trackInitiateCheckout || undefined}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        trackInitiateCheckout: e.currentTarget.checked,
                      })
                    }
                  />
                  <s-checkbox
                    label="AddToCart"
                    checked={form.trackAddToCart || undefined}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        trackAddToCart: e.currentTarget.checked,
                      })
                    }
                  />
                  <s-checkbox
                    label="ViewContent (when COD form loads)"
                    checked={form.trackViewContent || undefined}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        trackViewContent: e.currentTarget.checked,
                      })
                    }
                  />
                </s-stack>
              </s-stack>
            </s-box>

            {editing && (
              <s-checkbox
                label="Remove stored CAPI access token (switch to browser pixel only)"
                checked={form.clearToken || undefined}
                onChange={(e) =>
                  setForm({ ...form, clearToken: e.currentTarget.checked })
                }
              />
            )}

            <s-stack direction="inline" gap="small">
              <s-button
                type="submit"
                variant="primary"
                loading={saving || undefined}
                disabled={saving || undefined}
              >
                {editing ? "Update pixel" : "Save & publish pixel"}
              </s-button>
              {editing && (
                <s-button
                  variant="secondary"
                  onClick={() => setForm(EMPTY_FORM)}
                >
                  Cancel edit
                </s-button>
              )}
            </s-stack>
          </s-stack>
        </form>
      </s-section>

      <s-section heading="Configured pixels">
        {pixels.length === 0 ? (
          <s-empty-state heading="No pixels configured yet">
            <s-paragraph>
              Add your Meta, TikTok, or Snapchat Pixel ID above to start
              tracking COD conversions automatically with server-side CAPI
              deduplication.
            </s-paragraph>
          </s-empty-state>
        ) : (
          <s-table>
            <s-table-header-row slot="header">
              <s-table-header>Platform &amp; Pixel ID</s-table-header>
              <s-table-header>Mode</s-table-header>
              <s-table-header>Purchase Trigger</s-table-header>
              <s-table-header>Last Server Event</s-table-header>
              <s-table-header>Active</s-table-header>
              <s-table-header>Actions</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {pixels.map((p) => (
                <s-table-row key={p.id}>
                  <s-table-cell>
                    <s-stack direction="block" gap="none">
                      <s-stack
                        direction="inline"
                        gap="small-200"
                        alignItems="center"
                      >
                        <s-badge tone="info">
                          {PLATFORM_META[p.platform]?.short || p.platform}
                        </s-badge>
                        <s-text fontweight="semibold">{p.pixelId}</s-text>
                      </s-stack>
                      {p.label && (
                        <s-text tone="subdued" fontSize="small">
                          {p.label}
                        </s-text>
                      )}
                    </s-stack>
                  </s-table-cell>

                  <s-table-cell>
                    <s-stack direction="block" gap="small-200">
                      <s-badge tone={p.hasCapi ? "success" : "neutral"}>
                        {p.hasCapi ? "Browser + Server CAPI" : "Browser only"}
                      </s-badge>
                      {p.hasCapi && p.tokenHint && (
                        <s-text tone="subdued" fontSize="small">
                          Token ••••{p.tokenHint}
                          {p.testEventCode ? ` · Test: ${p.testEventCode}` : ""}
                        </s-text>
                      )}
                    </s-stack>
                  </s-table-cell>

                  <s-table-cell>
                    <s-badge
                      tone={
                        p.purchaseTrigger === "on_confirm"
                          ? "warning"
                          : "success"
                      }
                    >
                      {p.purchaseTrigger === "on_confirm"
                        ? "On Confirmed"
                        : "On Submit"}
                    </s-badge>
                  </s-table-cell>

                  <s-table-cell>
                    <s-stack direction="block" gap="none">
                      <s-text fontSize="small">
                        {formatTime(p.lastEventAt)}
                      </s-text>
                      {p.lastError && (
                        <s-text tone="critical" fontSize="small">
                          {p.lastError.slice(0, 72)}
                        </s-text>
                      )}
                    </s-stack>
                  </s-table-cell>

                  <s-table-cell>
                    <s-switch
                      label="Enable pixel"
                      labelAccessibilityVisibility="exclusive"
                      checked={p.enabled || undefined}
                      onChange={(e) =>
                        rowFetcher.submit(
                          {
                            intent: "toggle",
                            id: p.id,
                            enabled: String(e.currentTarget.checked),
                          },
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
                          Test CAPI
                        </s-button>
                      )}
                      <s-button
                        variant="secondary"
                        onClick={() => startEdit(p)}
                      >
                        Edit
                      </s-button>
                      <s-button
                        variant="tertiary"
                        tone="critical"
                        disabled={rowBusy || undefined}
                        onClick={() => {
                          if (window.confirm(`Delete pixel ${p.pixelId}?`)) {
                            rowFetcher.submit(
                              { intent: "delete", id: p.id },
                              { method: "POST" },
                            );
                          }
                        }}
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
    </s-page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => boundary.headers(headersArgs);

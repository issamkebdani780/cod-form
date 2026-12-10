/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
import { useFetcher, useLoaderData, useRouteError } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { getTemplate, saveTemplate } from "../models/template.server";
import { LANGUAGE_DEFAULTS } from "../lib/defaultConfig";
import { publishConfig } from "../models/publish.server";
import { PresetsPicker } from "../components/builder/PresetsPicker";
import { FieldEditorCard } from "../components/builder/FieldEditorCard";
import { LiveFormPreview } from "../components/builder/LiveFormPreview";

/* ---------- server: load and save ---------- */

export const loader = async ({ request, params }) => {
  const { session } = await authenticate.admin(request);
  const template = await getTemplate(session.shop, params.id);
  if (!template) throw new Response("Template not found", { status: 404 });
  return {
    template: {
      id: template.id,
      name: template.name,
      config: template.config,
    },
  };
};

export const action = async ({ request, params }) => {
  const { session, admin } = await authenticate.admin(request);
  const form = await request.formData();
  const name = String(form.get("name") || "Template").slice(0, 80);

  let config;
  try {
    config = JSON.parse(String(form.get("config")));
  } catch {
    return { ok: false, error: "Invalid config" };
  }
  if (!config || typeof config !== "object") {
    return { ok: false, error: "Invalid config" };
  }

  await saveTemplate(session.shop, params.id, name, config);

  const saved = await getTemplate(session.shop, params.id);
  if (saved?.isDefault) {
    try {
      await publishConfig(admin, config);
    } catch (error) {
      return {
        ok: false,
        error: `Saved, but publishing to the storefront failed: ${error.message}`,
      };
    }
  }
  return { ok: true };
};

/* ---------- helper control for numeric range ---------- */

function RangeControl({ label, value, min, max, unit = "", onChange }) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          fontSize: 13,
          color: "#303030",
        }}
      >
        <span>{label}</span>
        <strong>
          {value}
          {unit}
        </strong>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ width: "100%", accentColor: "#059669" }}
      />
    </div>
  );
}

/* ---------- main visual builder page ---------- */

export default function TemplateBuilder() {
  const { template } = useLoaderData();
  const fetcher = useFetcher();
  const shopify = useAppBridge();

  const [tab, setTab] = useState("presets");
  const [name, setName] = useState(template.name);
  const [config, setConfig] = useState(template.config);
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    JSON.stringify({ name: template.name, config: template.config }),
  );
  const pendingSnapshot = useRef(savedSnapshot);

  const currentSnapshot = JSON.stringify({ name, config });
  const dirty = currentSnapshot !== savedSnapshot;
  const saving = fetcher.state !== "idle";
  const saveBarId = "template-save-bar";

  useEffect(() => {
    if (fetcher.data?.ok) {
      setSavedSnapshot(pendingSnapshot.current);
      shopify.toast.show("Form saved & published to storefront");
    } else if (fetcher.data?.error) {
      shopify.toast.show(fetcher.data.error, { isError: true });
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
    fetcher.submit(
      { name, config: JSON.stringify(config) },
      { method: "POST" },
    );
  };

  const discard = () => {
    const s = JSON.parse(savedSnapshot);
    setName(s.name);
    setConfig(s.config);
  };

  const setTop = (key, value) => setConfig((c) => ({ ...c, [key]: value }));
  const setGroup = (group, key, value) =>
    setConfig((c) => ({ ...c, [group]: { ...c[group], [key]: value } }));
  const updateEl = (id, patch) =>
    setConfig((c) => ({
      ...c,
      elements: c.elements.map((e) => (e.id === id ? { ...e, ...patch } : e)),
    }));
  const move = (index, dir) =>
    setConfig((c) => {
      const els = [...c.elements];
      const j = index + dir;
      if (j < 0 || j >= els.length) return c;
      [els[index], els[j]] = [els[j], els[index]];
      return { ...c, elements: els };
    });

  const applyPreset = (preset) => {
    setConfig((c) => ({
      ...c,
      design: { ...c.design, ...preset.design },
    }));
  };

  const applyLanguageDefaults = (lang) => {
    const defaults = LANGUAGE_DEFAULTS[lang];
    if (!defaults) return;
    setConfig((c) => ({
      ...c,
      language: lang,
      title: defaults.title,
      subtitle: defaults.subtitle,
      button: { ...c.button, text: defaults.buttonText },
      trustBadges: { ...c.trustBadges, items: [...defaults.trustBadges] },
      thankYou: { ...c.thankYou, text: defaults.thankYouText },
    }));
  };

  const d = config.design;
  const tabs = [
    ["presets", "Presets & Layout"],
    ["fields", "Fields"],
    ["design", "Styling"],
    ["conversion", "Conversion"],
    ["thanks", "Thank You"],
  ];

  return (
    <s-page heading="COD Form Builder" inlineSize="large">
      <ui-save-bar id={saveBarId}>
        <button variant="primary" onClick={save}>
          Save &amp; Publish
        </button>
        <button onClick={discard}>Discard</button>
      </ui-save-bar>

      <s-button
        slot="primary-action"
        variant="primary"
        loading={saving || undefined}
        disabled={saving || !dirty || undefined}
        onClick={save}
      >
        Save &amp; Publish
      </s-button>

      <s-grid
        gridTemplateColumns="minmax(340px, 1.15fr) minmax(340px, 0.95fr)"
        gap="base"
        alignItems="start"
      >
        {/* Left column: Visual builder controls */}
        <s-stack direction="block" gap="base">
          <s-section>
            <s-stack direction="inline" gap="small-200">
              {tabs.map(([key, label]) => (
                <s-button
                  key={key}
                  variant={tab === key ? "primary" : "secondary"}
                  onClick={() => setTab(key)}
                >
                  {label}
                </s-button>
              ))}
            </s-stack>
          </s-section>

          {tab === "presets" && (
            <>
              <s-section heading="1-click design presets">
                <s-box paddingBlockEnd="small">
                  <s-text tone="subdued" fontSize="small">
                    Start from a proven high-converting style, then fine-tune
                    colors or borders in the Styling tab.
                  </s-text>
                </s-box>
                <PresetsPicker
                  activePreset={d.preset}
                  onSelect={applyPreset}
                />
              </s-section>

              <s-section heading="Layout & language">
                <s-stack direction="block" gap="base">
                  <s-grid
                    gridTemplateColumns="repeat(auto-fit, minmax(200px, 1fr))"
                    gap="base"
                  >
                    <s-select
                      label="Display mode"
                      value={config.appearance}
                      onChange={(e) =>
                        setTop("appearance", e.currentTarget.value)
                      }
                    >
                      <s-option value="direct">
                        Direct inline form (on product page)
                      </s-option>
                      <s-option value="popup">
                        Popup modal (opens on Buy button click)
                      </s-option>
                    </s-select>

                    <s-select
                      label="Form language"
                      value={config.language}
                      onChange={(e) =>
                        setTop("language", e.currentTarget.value)
                      }
                    >
                      <s-option value="ar">Arabic (RTL — Algeria/MENA)</s-option>
                      <s-option value="fr">French</s-option>
                      <s-option value="en">English</s-option>
                    </s-select>
                  </s-grid>

                  <s-button
                    variant="secondary"
                    onClick={() => applyLanguageDefaults(config.language)}
                  >
                    Apply default copy for{" "}
                    {config.language === "ar"
                      ? "Arabic"
                      : config.language === "fr"
                        ? "French"
                        : "English"}
                  </s-button>

                  <s-text-field
                    label="Form heading"
                    value={config.title}
                    onInput={(e) => setTop("title", e.currentTarget.value)}
                  />
                  <s-text-field
                    label="Form subtitle"
                    value={config.subtitle}
                    onInput={(e) => setTop("subtitle", e.currentTarget.value)}
                  />
                  <s-text-field
                    label="Submit button label"
                    value={config.button?.text || ""}
                    onInput={(e) =>
                      setGroup("button", "text", e.currentTarget.value)
                    }
                  />
                </s-stack>
              </s-section>
            </>
          )}

          {tab === "fields" && (
            <s-section heading="Form fields & order">
              <s-box paddingBlockEnd="small">
                <s-text tone="subdued" fontSize="small">
                  Reorder fields or click any row to customize its label,
                  placeholder, or extra custom input (including customer photo
                  uploads).
                </s-text>
              </s-box>
              <s-stack direction="block" gap="small">
                {config.elements.map((el, index) => (
                  <FieldEditorCard
                    key={el.id}
                    el={el}
                    index={index}
                    total={config.elements.length}
                    onMove={move}
                    onUpdate={updateEl}
                  />
                ))}
              </s-stack>
            </s-section>
          )}

          {tab === "design" && (
            <>
              <s-section heading="Colors & surface">
                <s-grid
                  gridTemplateColumns="repeat(auto-fit, minmax(180px, 1fr))"
                  gap="base"
                >
                  <s-color-field
                    label="Card background"
                    value={d.bg}
                    onInput={(e) =>
                      setGroup("design", "bg", e.currentTarget.value)
                    }
                  />
                  <s-color-field
                    label="Field background"
                    value={d.fieldBg || "#ffffff"}
                    onInput={(e) =>
                      setGroup("design", "fieldBg", e.currentTarget.value)
                    }
                  />
                  <s-color-field
                    label="Text color"
                    value={d.textColor || "#111827"}
                    onInput={(e) =>
                      setGroup("design", "textColor", e.currentTarget.value)
                    }
                  />
                  <s-color-field
                    label="Accent color"
                    value={d.accentColor || d.buttonColor}
                    onInput={(e) =>
                      setGroup("design", "accentColor", e.currentTarget.value)
                    }
                  />
                  <s-color-field
                    label="Border color"
                    value={d.borderColor}
                    onInput={(e) =>
                      setGroup("design", "borderColor", e.currentTarget.value)
                    }
                  />
                  <s-color-field
                    label="CTA button color"
                    value={d.buttonColor}
                    onInput={(e) =>
                      setGroup("design", "buttonColor", e.currentTarget.value)
                    }
                  />
                  <s-color-field
                    label="CTA text color"
                    value={d.buttonTextColor}
                    onInput={(e) =>
                      setGroup(
                        "design",
                        "buttonTextColor",
                        e.currentTarget.value,
                      )
                    }
                  />
                </s-grid>
              </s-section>

              <s-section heading="Shape & visual polish">
                <s-stack direction="block" gap="base">
                  <RangeControl
                    label="Card corner radius"
                    value={d.radius}
                    min={0}
                    max={24}
                    unit="px"
                    onChange={(v) => setGroup("design", "radius", v)}
                  />
                  <RangeControl
                    label="Field corner radius"
                    value={d.fieldRadius}
                    min={0}
                    max={20}
                    unit="px"
                    onChange={(v) => setGroup("design", "fieldRadius", v)}
                  />
                  <RangeControl
                    label="Field height"
                    value={d.fieldHeight}
                    min={40}
                    max={60}
                    unit="px"
                    onChange={(v) => setGroup("design", "fieldHeight", v)}
                  />
                  <RangeControl
                    label="Card shadow depth"
                    value={d.shadow}
                    min={0}
                    max={6}
                    onChange={(v) => setGroup("design", "shadow", v)}
                  />
                  <s-switch
                    label="Show input icons (user, phone, location)"
                    checked={d.showIcons !== false || undefined}
                    onChange={(e) =>
                      setGroup("design", "showIcons", e.currentTarget.checked)
                    }
                  />
                  <s-select
                    label="Submit button animation"
                    value={d.buttonAnimation || "none"}
                    onChange={(e) =>
                      setGroup(
                        "design",
                        "buttonAnimation",
                        e.currentTarget.value,
                      )
                    }
                  >
                    <s-option value="none">None (static)</s-option>
                    <s-option value="pulse">Subtle pulse (recommended)</s-option>
                    <s-option value="shake">Attention wiggle</s-option>
                  </s-select>
                </s-stack>
              </s-section>
            </>
          )}

          {tab === "conversion" && (
            <>
              <s-section heading="Order summary card">
                <s-stack direction="block" gap="small">
                  <s-switch
                    label="Show itemized order summary inside form"
                    checked={config.summary?.enabled !== false || undefined}
                    onChange={(e) =>
                      setGroup("summary", "enabled", e.currentTarget.checked)
                    }
                  />
                  {config.summary?.enabled !== false && (
                    <>
                      <s-checkbox
                        label="Show product thumbnail, title & variant badge"
                        checked={
                          config.summary?.showProduct !== false || undefined
                        }
                        onChange={(e) =>
                          setGroup(
                            "summary",
                            "showProduct",
                            e.currentTarget.checked,
                          )
                        }
                      />
                      <s-checkbox
                        label="Show live shipping cost line"
                        checked={
                          config.summary?.showShipping !== false || undefined
                        }
                        onChange={(e) =>
                          setGroup(
                            "summary",
                            "showShipping",
                            e.currentTarget.checked,
                          )
                        }
                      />
                    </>
                  )}
                </s-stack>
              </s-section>

              <s-section heading="Sticky mobile buy bar">
                <s-stack direction="block" gap="small">
                  <s-switch
                    label="Enable floating bottom CTA bar on mobile"
                    checked={config.stickyBar?.enabled || undefined}
                    onChange={(e) =>
                      setGroup("stickyBar", "enabled", e.currentTarget.checked)
                    }
                  />
                  <s-text tone="subdued" fontSize="small">
                    Stays pinned at the bottom of mobile screens and scrolls
                    smoothly to the form (or opens the popup). Proven to lift
                    mobile COD conversions.
                  </s-text>
                  {config.stickyBar?.enabled && (
                    <s-text-field
                      label="Sticky bar button text (optional)"
                      value={config.stickyBar.text || ""}
                      placeholder="Leave empty to use main submit button text"
                      onInput={(e) =>
                        setGroup("stickyBar", "text", e.currentTarget.value)
                      }
                    />
                  )}
                </s-stack>
              </s-section>

              <s-section heading="Trust badges">
                <s-stack direction="block" gap="small">
                  <s-switch
                    label="Show trust badges under CTA button"
                    checked={config.trustBadges?.enabled || undefined}
                    onChange={(e) =>
                      setGroup(
                        "trustBadges",
                        "enabled",
                        e.currentTarget.checked,
                      )
                    }
                  />
                  {config.trustBadges?.enabled && (
                    <s-text-area
                      label="Badges (one per line, up to 3)"
                      rows={3}
                      value={(config.trustBadges.items || []).join("\n")}
                      onInput={(e) =>
                        setGroup(
                          "trustBadges",
                          "items",
                          e.currentTarget.value
                            .split("\n")
                            .map((s) => s.trim().slice(0, 48))
                            .slice(0, 3),
                        )
                      }
                    />
                  )}
                </s-stack>
              </s-section>
            </>
          )}

          {tab === "thanks" && (
            <s-section heading="After order submission">
              <s-stack direction="block" gap="base">
                <s-select
                  label="Post-purchase behavior"
                  value={config.thankYou.mode}
                  onChange={(e) =>
                    setGroup("thankYou", "mode", e.currentTarget.value)
                  }
                >
                  <s-option value="message">
                    Show rich confirmation card (with order number)
                  </s-option>
                  <s-option value="page">Redirect to custom Thank You page</s-option>
                  <s-option value="whatsapp">
                    Open WhatsApp confirmation chat
                  </s-option>
                </s-select>

                {config.thankYou.mode === "message" && (
                  <s-text-area
                    label="Confirmation message"
                    rows={3}
                    value={config.thankYou.text}
                    onInput={(e) =>
                      setGroup("thankYou", "text", e.currentTarget.value)
                    }
                  />
                )}

                {config.thankYou.mode === "page" && (
                  <s-url-field
                    label="Thank You page URL"
                    value={config.thankYou.pageUrl}
                    placeholder="https://yourstore.com/pages/thank-you"
                    onInput={(e) =>
                      setGroup("thankYou", "pageUrl", e.currentTarget.value)
                    }
                  />
                )}

                {config.thankYou.mode === "whatsapp" && (
                  <s-text-field
                    label="WhatsApp phone number (with country code)"
                    value={config.thankYou.whatsappNumber}
                    placeholder="213555123456"
                    details="Digits only, starting with country code (213 for Algeria)."
                    onInput={(e) =>
                      setGroup(
                        "thankYou",
                        "whatsappNumber",
                        e.currentTarget.value,
                      )
                    }
                  />
                )}

                <s-text-field
                  label="Internal template name"
                  value={name}
                  onInput={(e) => setName(e.currentTarget.value)}
                />
              </s-stack>
            </s-section>
          )}
        </s-stack>

        {/* Right column: Sticky live preview */}
        <div style={{ position: "sticky", top: 16 }}>
          <LiveFormPreview config={config} />
        </div>
      </s-grid>
    </s-page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => boundary.headers(headersArgs);

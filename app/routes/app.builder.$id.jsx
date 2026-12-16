/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
import { useFetcher, useLoaderData, useRouteError } from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { getSettings as getShippingSettings } from "../models/shipping.server";
import {
  getTemplate,
  normalizeConfig,
  publishStatus,
  saveTemplate,
  toPublishedConfig,
} from "../models/template.server";
import {
  LANGUAGE_DEFAULTS,
  MAX_CUSTOM_FIELDS,
  buildDefaultConfig,
  buildDefaultElements,
  builderConfigProblem,
  createCustomField,
  defaultConfig,
  isCustomElement,
  thankYouPageUrlProblem,
  whatsappNumberProblem,
} from "../lib/defaultConfig";
import {
  configTooLarge,
  publishConfig,
  readPublishedConfig,
} from "../models/publish.server";
import { PresetsPicker } from "../components/builder/PresetsPicker";
import { FieldEditorCard } from "../components/builder/FieldEditorCard";
import { LiveFormPreview } from "../components/builder/LiveFormPreview";
import { ConfirmModal } from "../components/ConfirmModal";
import {
  PCheckbox,
  PColorField,
  PSelect,
  PSwitch,
  PTextArea,
  PTextField,
  PUrlField,
} from "../components/PolarisControls";
import { SectionHeader, Segmented } from "../components/ui";

/* ---------- server: load and save ---------- */

export const loader = async ({ request, params }) => {
  const { session, admin } = await authenticate.admin(request);
  const template = await getTemplate(session.shop, params.id);
  if (!template) throw new Response("Template not found", { status: 404 });

  // only the default template is published; "unknown" when Shopify can't be read
  let status = "live";
  if (template.isDefault) {
    try {
      status = publishStatus(template.config, await readPublishedConfig(admin));
    } catch {
      status = "unknown";
    }
  }

  const delivery = await getShippingSettings(session.shop);

  return {
    template: {
      id: template.id,
      name: template.name,
      config: template.config,
    },
    publishStatus: status,
    // the delivery methods offered, for the preview (null: not set up yet)
    deliveryMethods: delivery.exists ? delivery : null,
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
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    return { ok: false, error: "Invalid config" };
  }

  const problem = builderConfigProblem(config);
  if (problem) return { ok: false, error: problem };

  const existing = await getTemplate(session.shop, params.id);
  if (!existing) return { ok: false, error: "Template not found" };

  const normalized = normalizeConfig(config);
  const published = existing.isDefault ? toPublishedConfig(normalized) : null;
  // refuse before saving, so the database never holds a form the storefront can't get
  if (published && configTooLarge(published)) {
    return {
      ok: false,
      error:
        "The form is too large to publish. Shorten the longest texts (labels, choices, messages) and try again.",
    };
  }

  const updated = await saveTemplate(session.shop, params.id, name, normalized);
  if (!updated || updated.count === 0) {
    return { ok: false, error: "Template not found" };
  }

  // if this fails the page reloads as "stale" and offers Save & Publish again
  if (published) {
    try {
      await publishConfig(admin, published);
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
  const {
    template,
    publishStatus: liveStatus,
    deliveryMethods,
  } = useLoaderData();
  const fetcher = useFetcher();
  const shopify = useAppBridge();

  const [tab, setTab] = useState("presets");
  const [confirmAction, setConfirmAction] = useState(null); // null | "fields" | "styling" | "conversion" | "thanks" | "all"
  const [lastAddedId, setLastAddedId] = useState(null);
  const [config, setConfig] = useState(template.config);
  // prices by wilaya, but no wilaya field: every order would ship for free
  const wilayaHiddenWithPrices =
    deliveryMethods?.mode === "province" &&
    (config.elements || []).some((el) => el.id === "wilaya" && !el.visible);
  const [trustBadgesText, setTrustBadgesText] = useState(() =>
    (template.config.trustBadges?.items || []).join("\n"),
  );
  const [savedSnapshot, setSavedSnapshot] = useState(() =>
    JSON.stringify(template.config),
  );
  const pendingSnapshot = useRef(savedSnapshot);

  useEffect(() => {
    const snap = JSON.stringify(template.config);
    setConfig(template.config);
    setTrustBadgesText((template.config.trustBadges?.items || []).join("\n"));
    setSavedSnapshot(snap);
    pendingSnapshot.current = snap;
  }, [template.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const currentSnapshot = JSON.stringify(config);
  const dirty = currentSnapshot !== savedSnapshot;
  const saving = fetcher.state !== "idle";
  // the storefront lacks the saved form (never published, or a publish failed):
  // allow Save & Publish even without edits
  const needsPublish = liveStatus === "never" || liveStatus === "stale";
  const canSave = dirty || needsPublish;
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
    return () => {
      Promise.resolve(shopify.saveBar.hide(saveBarId)).catch(() => {});
    };
  }, [shopify]);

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
    if (saving) return;
    const problem = builderConfigProblem(config);
    if (problem) {
      shopify.toast.show(problem, { isError: true });
      return;
    }
    pendingSnapshot.current = currentSnapshot;
    fetcher.submit(
      { name: template.name, config: JSON.stringify(config) },
      { method: "POST" },
    );
  };

  const discard = () => {
    const restored = JSON.parse(savedSnapshot);
    setConfig(restored);
    setTrustBadgesText((restored.trustBadges?.items || []).join("\n"));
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

  const customFieldCount = config.elements.filter(isCustomElement).length;

  const addCustomField = () => {
    if (customFieldCount >= MAX_CUSTOM_FIELDS) {
      shopify.toast.show(
        `Maximum of ${MAX_CUSTOM_FIELDS} custom fields reached`,
        { isError: true },
      );
      return;
    }
    const created = createCustomField(config.language, customFieldCount);
    setConfig((c) => ({ ...c, elements: [...c.elements, created] }));
    setLastAddedId(created.id);
  };

  const deleteEl = (id) =>
    setConfig((c) => ({
      ...c,
      elements: c.elements.filter((e) => e.id !== id),
    }));

  const applyPreset = (preset) => {
    setConfig((c) => ({
      ...c,
      design: { ...c.design, ...preset.design },
    }));
  };

  const applyLanguageDefaults = (lang) => {
    const defaults = LANGUAGE_DEFAULTS[lang];
    if (!defaults) return;
    setTrustBadgesText(defaults.trustBadges.join("\n"));
    setConfig((c) => ({
      ...c,
      language: lang,
      title: defaults.title,
      subtitle: defaults.subtitle,
      elements: c.elements.map((el) => {
        const copy = defaults.fields?.[el.id];
        return copy
          ? { ...el, label: copy.label, placeholder: copy.placeholder }
          : el;
      }),
      button: { ...c.button, text: defaults.buttonText },
      trustBadges: { ...c.trustBadges, items: [...defaults.trustBadges] },
      thankYou: { ...c.thankYou, text: defaults.thankYouText },
    }));
  };

  const runReset = () => {
    if (confirmAction === "fields") {
      setConfig((c) => ({
        ...c,
        elements: buildDefaultElements(c.language),
      }));
      shopify.toast.show(
        "Fields reset to default — click Save & Publish to apply",
      );
    } else if (confirmAction === "styling") {
      setConfig((c) => ({
        ...c,
        design: { ...defaultConfig.design },
      }));
      shopify.toast.show(
        "Styling reset to default — click Save & Publish to apply",
      );
    } else if (confirmAction === "conversion") {
      const langDefaults =
        LANGUAGE_DEFAULTS[config.language] || LANGUAGE_DEFAULTS.ar;
      setTrustBadgesText(langDefaults.trustBadges.join("\n"));
      setConfig((c) => {
        const ld = LANGUAGE_DEFAULTS[c.language] || LANGUAGE_DEFAULTS.ar;
        return {
          ...c,
          summary: { ...defaultConfig.summary },
          stickyBar: { ...defaultConfig.stickyBar },
          trustBadges: {
            enabled: true,
            items: [...ld.trustBadges],
          },
        };
      });
      shopify.toast.show(
        "Conversion settings reset to default — click Save & Publish to apply",
      );
    } else if (confirmAction === "thanks") {
      setConfig((c) => {
        const langDefaults =
          LANGUAGE_DEFAULTS[c.language] || LANGUAGE_DEFAULTS.ar;
        return {
          ...c,
          thankYou: {
            ...defaultConfig.thankYou,
            text: langDefaults.thankYouText,
          },
        };
      });
      shopify.toast.show(
        "Thank You settings reset to default — click Save & Publish to apply",
      );
    } else if (confirmAction === "all") {
      const next = buildDefaultConfig(config.language);
      setTrustBadgesText((next.trustBadges?.items || []).join("\n"));
      setConfig(next);
      shopify.toast.show(
        "Form reset to default — click Save & Publish to apply",
      );
    }
    setConfirmAction(null);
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
        <button
          variant="primary"
          loading={saving ? "" : undefined}
          disabled={saving || undefined}
          onClick={save}
        >
          Save &amp; Publish
        </button>
        <button disabled={saving || undefined} onClick={discard}>
          Discard
        </button>
      </ui-save-bar>

      {needsPublish && (
        <s-box paddingBlockEnd="base">
          <s-banner
            tone="warning"
            heading={
              liveStatus === "never"
                ? "Your COD form is not live yet"
                : "Your storefront shows an older version of this form"
            }
          >
            {liveStatus === "never"
              ? "Customers can't see the form until it is published. Press Save & Publish (you can publish the default form as it is)."
              : "The last publish didn't reach your storefront. Press Save & Publish to update it."}
            {/* with no edit, Shopify's save bar is not shown: this button
                is the way to publish */}
            <s-button
              slot="secondary-actions"
              loading={saving || undefined}
              disabled={saving || !canSave || undefined}
              onClick={save}
            >
              Save &amp; Publish
            </s-button>
          </s-banner>
        </s-box>
      )}

      {wilayaHiddenWithPrices && (
        <s-box paddingBlockEnd="base">
          <s-banner tone="warning" heading="The Wilaya field is hidden">
            Your delivery prices are set by wilaya (Shipping &amp; delivery),
            but customers can&apos;t choose their wilaya in this form, so their
            orders are delivered for free. Show the Wilaya field, or choose
            free delivery on the Shipping page.
          </s-banner>
        </s-box>
      )}

      <s-grid
        gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 340px), 1fr))"
        gap="base"
        alignItems="start"
      >
        {/* Left column: Visual builder controls */}
        <s-stack direction="block" gap="base">
          <s-section>
            <div className="ct-cluster" style={{ marginBottom: 16 }}>
              <s-button
                disabled={saving || undefined}
                onClick={() => setConfirmAction("all")}
              >
                Reset to default
              </s-button>
            </div>
            <Segmented
              fill
              label="Builder"
              value={tab}
              onChange={setTab}
              options={tabs.map(([key, label]) => ({ value: key, label }))}
            />
          </s-section>

          {tab === "presets" && (
            <>
              <s-section>
                <SectionHeader title="1-click design presets" subtitle="Start from a ready-made look." />
                <s-box paddingBlockEnd="small">
                  <s-text color="subdued" fontSize="small">
                    Start from a proven high-converting style, then fine-tune
                    colors or borders in the Styling tab.
                  </s-text>
                </s-box>
                <PresetsPicker
                  activePreset={d.preset}
                  onSelect={applyPreset}
                />
              </s-section>

              <s-section>
                <SectionHeader title="Layout &amp; language" subtitle="How the form is laid out and the language it speaks." />
                <s-stack direction="block" gap="base">
                  <s-grid
                    gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 200px), 1fr))"
                    gap="base"
                  >
                    <PSelect
                      label="Display mode"
                      value={config.appearance}
                      onChange={(val) => setTop("appearance", val)}
                    >
                      <s-option value="direct">
                        Direct inline form (on product page)
                      </s-option>
                      <s-option value="popup">
                        Popup modal (opens on Buy button click)
                      </s-option>
                    </PSelect>

                    <PSelect
                      label="Form language"
                      value={config.language}
                      onChange={(val) => setTop("language", val)}
                    >
                      <s-option value="ar">Arabic (RTL — Algeria/MENA)</s-option>
                      <s-option value="fr">French</s-option>
                      <s-option value="en">English</s-option>
                    </PSelect>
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

                  <PTextField
                    label="Form heading"
                    value={config.title}
                    onChange={(val) => setTop("title", val)}
                  />
                  <PTextField
                    label="Form subtitle"
                    value={config.subtitle}
                    onChange={(val) => setTop("subtitle", val)}
                  />
                  <PTextField
                    label="Submit button label"
                    value={config.button?.text || ""}
                    onChange={(val) => setGroup("button", "text", val)}
                  />
                </s-stack>
              </s-section>
            </>
          )}

          {tab === "fields" && (
            <s-section>
              <SectionHeader title="Form fields &amp; order" subtitle="The fields the customer fills, in order." />
              <s-stack
                direction="inline"
                justifyContent="space-between"
                alignItems="center"
                gap="small"
                paddingBlockEnd="small"
              >
                <s-text color="subdued" fontSize="small">
                  Reorder fields or add up to {MAX_CUSTOM_FIELDS} custom fields
                  (text, dropdown, choices, checkbox, or photo upload).
                </s-text>
                <s-stack direction="inline" gap="small-200">
                  <s-button
                    variant="primary"
                    disabled={customFieldCount >= MAX_CUSTOM_FIELDS || undefined}
                    onClick={addCustomField}
                  >
                    + Add custom field ({customFieldCount}/{MAX_CUSTOM_FIELDS})
                  </s-button>
                  <s-button
                    variant="secondary"
                    onClick={() => setConfirmAction("fields")}
                  >
                    Reset fields
                  </s-button>
                </s-stack>
              </s-stack>
              <s-stack direction="block" gap="small">
                {config.elements.map((el, index) => (
                  <FieldEditorCard
                    key={el.id}
                    el={el}
                    index={index}
                    total={config.elements.length}
                    defaultOpen={el.id === lastAddedId}
                    onMove={move}
                    onUpdate={updateEl}
                    onDelete={isCustomElement(el) ? deleteEl : undefined}
                  />
                ))}
              </s-stack>
            </s-section>
          )}

          {tab === "design" && (
            <>
              <s-section>
                <SectionHeader title="Colors &amp; surface" subtitle="Your brand colours." />
                <s-stack
                  direction="inline"
                  justifyContent="space-between"
                  alignItems="center"
                  gap="small"
                  paddingBlockEnd="small"
                >
                  <s-text color="subdued" fontSize="small">
                    Customize card colors, borders, and CTA button appearance.
                  </s-text>
                  <s-button
                    variant="secondary"
                    onClick={() => setConfirmAction("styling")}
                  >
                    Reset styling
                  </s-button>
                </s-stack>
                <s-grid
                  gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 180px), 1fr))"
                  gap="base"
                >
                  <PColorField
                    label="Card background"
                    value={d.bg}
                    onChange={(val) => setGroup("design", "bg", val)}
                  />
                  <PColorField
                    label="Field background"
                    value={d.fieldBg || "#ffffff"}
                    onChange={(val) => setGroup("design", "fieldBg", val)}
                  />
                  <PColorField
                    label="Text color"
                    value={d.textColor || "#111827"}
                    onChange={(val) => setGroup("design", "textColor", val)}
                  />
                  <PColorField
                    label="Accent color"
                    value={d.accentColor || d.buttonColor}
                    onChange={(val) => setGroup("design", "accentColor", val)}
                  />
                  <PColorField
                    label="Border color"
                    value={d.borderColor}
                    onChange={(val) => setGroup("design", "borderColor", val)}
                  />
                  <PColorField
                    label="CTA button color"
                    value={d.buttonColor}
                    onChange={(val) => setGroup("design", "buttonColor", val)}
                  />
                  <PColorField
                    label="CTA text color"
                    value={d.buttonTextColor}
                    onChange={(val) =>
                      setGroup("design", "buttonTextColor", val)
                    }
                  />
                </s-grid>
              </s-section>

              <s-section>
                <SectionHeader title="Shape &amp; visual polish" subtitle="Corners, shadows and spacing." />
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
                  <PSelect
                    label="Submit button animation"
                    value={d.buttonAnimation || "none"}
                    onChange={(val) =>
                      setGroup("design", "buttonAnimation", val)
                    }
                  >
                    <s-option value="none">None (static)</s-option>
                    <s-option value="pulse">Subtle pulse (recommended)</s-option>
                    <s-option value="shake">Attention wiggle</s-option>
                  </PSelect>
                </s-stack>
              </s-section>
            </>
          )}

          {tab === "conversion" && (
            <>
              <s-section>
                <SectionHeader title="Order summary card" subtitle="The price summary above the button." />
                <s-stack
                  direction="inline"
                  justifyContent="space-between"
                  alignItems="center"
                  gap="small"
                  paddingBlockEnd="small"
                >
                  <s-text color="subdued" fontSize="small">
                    Control summary display, mobile sticky buy bar, and trust
                    badges.
                  </s-text>
                  <s-button
                    variant="secondary"
                    onClick={() => setConfirmAction("conversion")}
                  >
                    Reset conversion
                  </s-button>
                </s-stack>
                <s-stack direction="block" gap="small">
                  <PSwitch
                    label="Show itemized order summary inside form"
                    checked={config.summary?.enabled !== false}
                    onChange={(checked) =>
                      setGroup("summary", "enabled", checked)
                    }
                  />
                  {config.summary?.enabled !== false && (
                    <>
                      <PCheckbox
                        label="Show product thumbnail, title & variant badge"
                        checked={config.summary?.showProduct !== false}
                        onChange={(checked) =>
                          setGroup("summary", "showProduct", checked)
                        }
                      />
                      <PCheckbox
                        label="Show live shipping cost line"
                        checked={config.summary?.showShipping !== false}
                        onChange={(checked) =>
                          setGroup("summary", "showShipping", checked)
                        }
                      />
                    </>
                  )}
                </s-stack>
              </s-section>

              <s-section>
                <SectionHeader title="Sticky mobile buy bar" subtitle="A buy button that stays visible on phones." />
                <s-stack direction="block" gap="small">
                  <PSwitch
                    label="Enable floating bottom CTA bar on mobile"
                    checked={Boolean(config.stickyBar?.enabled)}
                    onChange={(checked) =>
                      setGroup("stickyBar", "enabled", checked)
                    }
                  />
                  <s-text color="subdued" fontSize="small">
                    Stays pinned at the bottom of mobile screens and scrolls
                    smoothly to the form (or opens the popup). Proven to lift
                    mobile COD conversions.
                  </s-text>
                  {config.stickyBar?.enabled && (
                    <PTextField
                      label="Sticky bar button text (optional)"
                      value={config.stickyBar.text || ""}
                      placeholder="Leave empty to use main submit button text"
                      onChange={(val) => setGroup("stickyBar", "text", val)}
                    />
                  )}
                </s-stack>
              </s-section>

              <s-section>
                <SectionHeader title="Trust badges" subtitle="Reassurance under the button." />
                <s-stack direction="block" gap="small">
                  <PSwitch
                    label="Show trust badges under CTA button"
                    checked={Boolean(config.trustBadges?.enabled)}
                    onChange={(checked) =>
                      setGroup("trustBadges", "enabled", checked)
                    }
                  />
                  {config.trustBadges?.enabled && (
                    <PTextArea
                      label="Badges (one per line, up to 3)"
                      rows={3}
                      value={trustBadgesText}
                      onChange={(val) => {
                        setTrustBadgesText(val);
                        setGroup(
                          "trustBadges",
                          "items",
                          val
                            .split("\n")
                            .map((s) => s.trim().slice(0, 48))
                            .filter(Boolean)
                            .slice(0, 3),
                        );
                      }}
                    />
                  )}
                </s-stack>
              </s-section>
            </>
          )}

          {tab === "thanks" && (
            <s-section>
              <SectionHeader title="After order submission" subtitle="What the customer sees once they ordered." />
              <s-stack
                direction="inline"
                justifyContent="space-between"
                alignItems="center"
                gap="small"
                paddingBlockEnd="small"
              >
                <s-text color="subdued" fontSize="small">
                  Choose what customers see right after placing a COD order.
                </s-text>
                <s-button
                  variant="secondary"
                  onClick={() => setConfirmAction("thanks")}
                >
                  Reset Thank You
                </s-button>
              </s-stack>
              <s-stack direction="block" gap="base">
                <PSelect
                  label="Post-purchase behavior"
                  value={config.thankYou.mode}
                  onChange={(val) => setGroup("thankYou", "mode", val)}
                >
                  <s-option value="message">
                    Show rich confirmation card (with order number)
                  </s-option>
                  <s-option value="page">Redirect to custom Thank You page</s-option>
                  <s-option value="whatsapp">
                    Open WhatsApp confirmation chat
                  </s-option>
                </PSelect>

                {config.thankYou.mode === "message" && (
                  <PTextArea
                    label="Confirmation message"
                    rows={3}
                    value={config.thankYou.text}
                    onChange={(val) => setGroup("thankYou", "text", val)}
                  />
                )}

                {config.thankYou.mode === "page" && (
                  <PUrlField
                    label="Thank You page URL"
                    value={config.thankYou.pageUrl}
                    placeholder="https://yourstore.com/pages/thank-you"
                    error={thankYouPageUrlProblem(config.thankYou) || undefined}
                    onChange={(val) => setGroup("thankYou", "pageUrl", val)}
                  />
                )}

                {config.thankYou.mode === "whatsapp" && (
                  <PTextField
                    label="WhatsApp phone number (with country code)"
                    value={config.thankYou.whatsappNumber}
                    placeholder="+213780392055"
                    details="International format with country code, e.g. +213780392055 (not 0780…)."
                    error={whatsappNumberProblem(config.thankYou) || undefined}
                    onChange={(val) =>
                      setGroup("thankYou", "whatsappNumber", val)
                    }
                  />
                )}
              </s-stack>
            </s-section>
          )}
        </s-stack>

        {/* Right column: Sticky live preview */}
        <div style={{ position: "sticky", top: 16 }}>
          <LiveFormPreview config={config} deliveryMethods={deliveryMethods} />
        </div>
      </s-grid>

      <ConfirmModal
        open={Boolean(confirmAction)}
        title={
          confirmAction === "fields"
            ? "Reset form fields?"
            : confirmAction === "styling"
              ? "Reset styling to defaults?"
              : confirmAction === "conversion"
                ? "Reset conversion settings?"
                : confirmAction === "thanks"
                  ? "Reset Thank You settings?"
                  : "Reset COD form to defaults?"
        }
        message={
          confirmAction === "fields"
            ? "This restores all field labels, placeholders, order, and visibility back to defaults for the current language. You can still Discard before saving."
            : confirmAction === "styling"
              ? "This restores all colors, border radii, field height, shadow, and button animation back to default styling. Your fields and copy stay untouched."
              : confirmAction === "conversion"
                ? "This restores the Order Summary card, Sticky Mobile CTA bar, and Trust Badges back to defaults for the current language."
                : confirmAction === "thanks"
                  ? "This restores the post-purchase behavior back to the default confirmation card message for the current language."
                  : "This restores layout, fields, styling, conversion settings, and Thank You copy back to factory defaults. You can still Discard before saving."
        }
        confirmLabel={
          confirmAction === "fields"
            ? "Reset fields"
            : confirmAction === "styling"
              ? "Reset styling"
              : confirmAction === "conversion"
                ? "Reset conversion"
                : confirmAction === "thanks"
                  ? "Reset Thank You"
                  : "Reset form"
        }
        destructive
        onConfirm={runReset}
        onCancel={() => setConfirmAction(null)}
      />
    </s-page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => boundary.headers(headersArgs);

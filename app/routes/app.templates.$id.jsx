/* eslint-disable react/prop-types */
import { useEffect, useRef, useState } from "react";
import {
  useFetcher,
  useLoaderData,
  useRouteError,
} from "react-router";
import { useAppBridge } from "@shopify/app-bridge-react";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate } from "../shopify.server";
import { getTemplate, saveTemplate } from "../models/template.server";
import { CUSTOM_FIELD_TYPES, defaultConfig } from "../lib/defaultConfig";
import { publishConfig } from "../models/publish.server";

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

  // the default template is published to the storefront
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

/* ---------- small helpers ---------- */

const LOCKED = ["name", "phone", "wilaya", "commune"];
const TYPE_NAMES = {
  name: "First name",
  phone: "Phone",
  wilaya: "Wilaya",
  commune: "Commune",
  delivery: "Shipping method",
  variant: "Variant",
  quantity: "Quantity",
  custom: "Custom field",
};

const CUSTOM_TYPE_LABELS = {
  text: "Text (one line)",
  textarea: "Long text",
  number: "Number",
  select: "Dropdown list",
  radio: "Choose one (radio buttons)",
  checkboxes: "Choose several (checkboxes)",
  checkbox: "Single checkbox (yes / no)",
  image: "Image upload",
};
const CHOICE_TYPES = ["select", "radio", "checkboxes"];
const PLACEHOLDER_TYPES = ["text", "textarea", "number", "select"];

// "Small\nMedium\nLarge" -> ["Small", "Medium", "Large"] (max 20 choices)
function parseOptions(raw) {
  const list = [];
  String(raw)
    .split("\n")
    .forEach((line) => {
      const value = line.trim().slice(0, 80);
      if (value && !list.includes(value)) list.push(value);
    });
  return list.slice(0, 20);
}

const HINTS = {
  variant:
    "Used only when a product has a single option. With several options (for example Color and Size) each option is shown on its own line with its own name.",
  delivery:
    "Home delivery or stop desk, with the prices from Shipping fees. Hide it to offer home delivery only.",
  custom:
    "One extra field. Choose what it collects (text, number, choices, a checkbox or a photo) and rename it as you like. The answer is saved in the order note. Hidden until you tick Show.",
};

const inputStyle = {
  width: "100%",
  padding: "8px 10px",
  border: "1px solid #c9cccf",
  borderRadius: 8,
  fontSize: 14,
  boxSizing: "border-box",
};
const rowStyle = {
  border: "1px solid #e1e3e5",
  borderRadius: 8,
  padding: 12,
  marginBottom: 12,
};

function TextInput({ label, value, onChange, placeholder }) {
  return (
    <label style={{ display: "block", marginBottom: 12, fontSize: 13 }}>
      <div style={{ marginBottom: 4 }}>{label}</div>
      <input
        style={inputStyle}
        value={value ?? ""}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

function SelectInput({ label, value, onChange, options }) {
  return (
    <label style={{ display: "block", marginBottom: 12, fontSize: 13 }}>
      <div style={{ marginBottom: 4 }}>{label}</div>
      <select
        style={inputStyle}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

function Check({ label, checked, onChange, disabled }) {
  return (
    <label
      style={{
        display: "flex",
        alignItems: "center",
        gap: 6,
        fontSize: 14,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <input
        type="checkbox"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      {label}
    </label>
  );
}

function Slider({ label, value, min, max, onChange, unit = "" }) {
  return (
    <div style={{ marginBottom: 12 }}>
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          fontSize: 13,
        }}
      >
        <span>{label}</span>
        <span>
          {value}
          {unit}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        style={{ width: "100%" }}
      />
    </div>
  );
}

function ColorInput({ label, value, onChange }) {
  return (
    <label
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        marginBottom: 12,
        fontSize: 13,
      }}
    >
      <span>{label}</span>
      <input
        type="color"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}

function hexToRgba(hex, opacity) {
  const h = hex.replace("#", "");
  const full =
    h.length === 3
      ? h
          .split("")
          .map((c) => c + c)
          .join("")
      : h;
  const n = parseInt(full, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${
    opacity / 100
  })`;
}

/* ---------- live preview ---------- */

function PreviewField({ el, fieldStyle }) {
  let control;
  if (el.type === "textarea") {
    control = (
      <textarea
        readOnly
        placeholder={el.placeholder}
        style={{ ...fieldStyle, height: 80, padding: 10 }}
      />
    );
  } else if (
    el.type === "wilaya" ||
    el.type === "commune" ||
    el.type === "select"
  ) {
    control = (
      <select disabled style={fieldStyle}>
        <option>{el.placeholder}</option>
      </select>
    );
  } else if (el.type === "radio" || el.type === "checkboxes") {
    const sample =
      el.options && el.options.length ? el.options : ["Option 1", "Option 2"];
    control = (
      <div>
        {sample.map((option) => (
          <label
            key={option}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              border: "1px solid #ddd",
              borderRadius: 8,
              padding: "8px 12px",
              marginBottom: 6,
              fontSize: 14,
            }}
          >
            <input
              type={el.type === "radio" ? "radio" : "checkbox"}
              disabled
            />
            {option}
          </label>
        ))}
      </div>
    );
  } else if (el.type === "checkbox") {
    control = (
      <label
        style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14 }}
      >
        <input type="checkbox" disabled />
        {el.label}
      </label>
    );
  } else if (el.type === "image") {
    control = (
      <div
        style={{
          border: "1px dashed #999",
          borderRadius: 8,
          padding: 12,
          fontSize: 13,
          color: "#6d7175",
          textAlign: "center",
        }}
      >
        Upload image
      </div>
    );
  } else if (el.type === "variant") {
    control = (
      <div>
        {[
          ["Color", ["Brown", "Black"]],
          ["Size", ["43", "42", "41"]],
        ].map(([optionName, values]) => (
          <div key={optionName} style={{ marginBottom: 8 }}>
            <div style={{ fontSize: 13, marginBottom: 4 }}>{optionName}</div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {values.map((v, i) => (
                <span
                  key={v}
                  style={{
                    padding: "8px 16px",
                    borderRadius: 999,
                    border: "1px solid #999",
                    background: i === 0 ? "#111" : "#fff",
                    color: i === 0 ? "#fff" : "#111",
                    fontSize: 14,
                  }}
                >
                  {v}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    );
  } else if (el.type === "quantity") {
    control = (
      <div
        style={{
          display: "inline-flex",
          alignItems: "center",
          gap: 16,
          border: "1px solid #ccc",
          borderRadius: 8,
          padding: "6px 14px",
          fontSize: 16,
        }}
      >
        <span>−</span>
        <span>1</span>
        <span>+</span>
      </div>
    );
  } else if (el.type === "delivery") {
    control = (
      <div style={{ display: "grid", gap: 8 }}>
        {["Home delivery", "Stop desk"].map((label, i) => (
          <div
            key={label}
            style={{
              display: "flex",
              alignItems: "center",
              gap: 8,
              border: "1px solid #ccc",
              borderRadius: 8,
              padding: "10px 12px",
              fontSize: 14,
            }}
          >
            <input type="radio" readOnly checked={i === 0} />
            <span>{label}</span>
          </div>
        ))}
      </div>
    );
  } else {
    control = (
      <input readOnly placeholder={el.placeholder} style={fieldStyle} />
    );
  }

  return (
    <div style={{ marginBottom: 10 }}>
      <div
        style={{
          fontSize: 14,
          marginBottom: 4,
          display:
            el.type === "variant" || el.type === "checkbox" ? "none" : "block",
        }}
      >
        {el.label}
        {el.required && <span style={{ color: "#d82c0d" }}> *</span>}
      </div>
      {control}
    </div>
  );
}

function FormPreview({ config }) {
  const d = config.design;
  const fieldStyle = {
    width: "100%",
    height: d.fieldHeight,
    border: `${d.fieldBorder}px solid ${d.borderColor}`,
    borderRadius: d.fieldRadius,
    padding: "0 12px",
    boxSizing: "border-box",
    background: "#fff",
    fontSize: 14,
  };
  return (
    <div
      dir={config.language === "ar" ? "rtl" : "ltr"}
      style={{
        background: hexToRgba(d.bg, d.bgOpacity),
        border: `${d.borderWidth}px solid ${d.borderColor}`,
        borderRadius: d.radius,
        boxShadow: `0 ${d.shadow}px ${d.shadow * 4}px rgba(0,0,0,0.15)`,
        padding: 16,
      }}
    >
      <h3 style={{ margin: 0, textAlign: "center" }}>{config.title}</h3>
      <p style={{ margin: "4px 0 12px", textAlign: "center", fontSize: 13 }}>
        {config.subtitle}
      </p>
      {config.elements
        .filter((e) => e.visible)
        .map((el) => (
          <PreviewField key={el.id} el={el} fieldStyle={fieldStyle} />
        ))}
      <button
        type="button"
        style={{
          width: "100%",
          height: d.fieldHeight,
          border: 0,
          borderRadius: d.fieldRadius,
          background: d.buttonColor,
          color: d.buttonTextColor,
          fontSize: 16,
          fontWeight: 600,
          marginTop: 8,
        }}
      >
        {config.button.text}
      </button>
    </div>
  );
}

/* ---------- the builder page ---------- */

export default function TemplateBuilder() {
  const { template } = useLoaderData();
  const fetcher = useFetcher();
  const shopify = useAppBridge();
  const saveBarId = "template-save-bar";

  const [name, setName] = useState(template.name);
  const [config, setConfig] = useState(template.config);
  const [tab, setTab] = useState("elements");

  // snapshot of what is currently saved in the database
  const [savedSnapshot, setSavedSnapshot] = useState(
    JSON.stringify({ name: template.name, config: template.config }),
  );
  const pendingSnapshot = useRef(savedSnapshot);
  const currentSnapshot = JSON.stringify({ name, config });
  const dirty = currentSnapshot !== savedSnapshot;

  const saving = fetcher.state !== "idle";

  // after a successful save, remember what was saved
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

  // show or hide Shopify's save bar
  useEffect(() => {
    const run = dirty
      ? shopify.saveBar.show(saveBarId)
      : shopify.saveBar.hide(saveBarId);
    Promise.resolve(run).catch(() => {});
  }, [dirty, shopify]);

  // warn when closing or reloading the browser tab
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

  const d = config.design;
  const tabs = [
    ["elements", "Form Elements"],
    ["design", "General Settings"],
    ["thanks", "Thank You Page"],
  ];

  return (
    <s-page heading="Form builder">
      <ui-save-bar id={saveBarId}>
        <button variant="primary" onClick={save}>
          Save
        </button>
        <button onClick={discard}>Discard</button>
      </ui-save-bar>

      <s-button
        slot="primary-action"
        variant="primary"
        onClick={save}
        {...(saving ? { loading: true } : {})}
      >
        Save
      </s-button>

      <s-section>
        <s-stack direction="inline" gap="small">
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

      {tab === "elements" && (
        <>
          <s-section heading="Appearance">
            <SelectInput
              label="Display mode"
              value={config.appearance}
              onChange={(v) => setTop("appearance", v)}
              options={[
                { value: "direct", label: "Direct form (on the page)" },
                { value: "popup", label: "Popup form" },
              ]}
            />
            <SelectInput
              label="Form language"
              value={config.language}
              onChange={(v) => setTop("language", v)}
              options={[
                { value: "ar", label: "Arabic (right to left)" },
                { value: "fr", label: "French" },
                { value: "en", label: "English" },
              ]}
            />
            <TextInput
              label="Form title"
              value={config.title}
              onChange={(v) => setTop("title", v)}
            />
            <TextInput
              label="Form subtitle"
              value={config.subtitle}
              onChange={(v) => setTop("subtitle", v)}
            />
          </s-section>

          <s-section heading="Form fields">
            {config.elements.map((el, i) => {
              const locked = LOCKED.includes(el.id);
              return (
                <div key={el.id} style={rowStyle}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      gap: 8,
                      marginBottom: 8,
                    }}
                  >
                    <strong style={{ flex: 1 }}>
                      {TYPE_NAMES[el.id] ?? el.id}
                    </strong>
                    <button type="button" onClick={() => move(i, -1)}>
                      ↑
                    </button>
                    <button type="button" onClick={() => move(i, 1)}>
                      ↓
                    </button>
                  </div>
                  <TextInput
                    label="Label"
                    value={el.label}
                    onChange={(v) => updateEl(el.id, { label: v })}
                  />
                  {HINTS[el.id] && (
                    <div
                      style={{
                        fontSize: 12,
                        color: "#6d7175",
                        margin: "-6px 0 10px",
                      }}
                    >
                      {HINTS[el.id]}
                    </div>
                  )}
                  {el.id === "custom" && (
                    <>
                      <SelectInput
                        label="Field type"
                        value={el.type}
                        onChange={(v) => updateEl("custom", { type: v })}
                        options={CUSTOM_FIELD_TYPES.map((value) => ({
                          value,
                          label: CUSTOM_TYPE_LABELS[value],
                        }))}
                      />
                      {CHOICE_TYPES.includes(el.type) && (
                        <label
                          style={{
                            display: "block",
                            marginBottom: 12,
                            fontSize: 13,
                          }}
                        >
                          <div style={{ marginBottom: 4 }}>
                            Choices (one per line, up to 20)
                          </div>
                          <textarea
                            style={{ ...inputStyle, minHeight: 90 }}
                            value={el.optionsText ?? ""}
                            onChange={(e) =>
                              updateEl("custom", {
                                optionsText: e.target.value,
                                options: parseOptions(e.target.value),
                              })
                            }
                          />
                        </label>
                      )}
                      {el.type === "image" && (
                        <div
                          style={{
                            fontSize: 12,
                            color: "#6d7175",
                            margin: "-6px 0 10px",
                          }}
                        >
                          The customer picks a photo. It is shrunk in the
                          browser, stored by the app, and its link is added to
                          the order note.
                        </div>
                      )}
                    </>
                  )}
                  {el.placeholder !== undefined &&
                    (el.id !== "custom" ||
                      PLACEHOLDER_TYPES.includes(el.type)) && (
                    <TextInput
                      label="Placeholder"
                      value={el.placeholder}
                      onChange={(v) => updateEl(el.id, { placeholder: v })}
                    />
                  )}
                  <div style={{ display: "flex", gap: 24 }}>
                    <Check
                      label="Show"
                      checked={el.visible}
                      disabled={locked}
                      onChange={(v) => updateEl(el.id, { visible: v })}
                    />
                    <Check
                      label="Required"
                      checked={el.required}
                      disabled={locked}
                      onChange={(v) => updateEl(el.id, { required: v })}
                    />
                  </div>
                </div>
              );
            })}
          </s-section>
        </>
      )}

      {tab === "design" && (
        <>
          <s-section heading="Form design">
            <s-button
              onClick={() =>
                setConfig((c) => ({ ...c, design: defaultConfig.design }))
              }
            >
              Restore defaults
            </s-button>
            <div style={{ height: 12 }} />
            <ColorInput
              label="Background color"
              value={d.bg}
              onChange={(v) => setGroup("design", "bg", v)}
            />
            <Slider
              label="Background opacity"
              value={d.bgOpacity}
              min={0}
              max={100}
              unit="%"
              onChange={(v) => setGroup("design", "bgOpacity", v)}
            />
            <ColorInput
              label="Border color"
              value={d.borderColor}
              onChange={(v) => setGroup("design", "borderColor", v)}
            />
            <Slider
              label="Border width"
              value={d.borderWidth}
              min={0}
              max={6}
              unit="px"
              onChange={(v) => setGroup("design", "borderWidth", v)}
            />
            <Slider
              label="Rounded corners"
              value={d.radius}
              min={0}
              max={30}
              unit="px"
              onChange={(v) => setGroup("design", "radius", v)}
            />
            <Slider
              label="Shadow"
              value={d.shadow}
              min={0}
              max={12}
              unit="px"
              onChange={(v) => setGroup("design", "shadow", v)}
            />
          </s-section>

          <s-section heading="Fields and button">
            <Slider
              label="Field corners"
              value={d.fieldRadius}
              min={0}
              max={30}
              unit="px"
              onChange={(v) => setGroup("design", "fieldRadius", v)}
            />
            <Slider
              label="Field border"
              value={d.fieldBorder}
              min={0}
              max={4}
              unit="px"
              onChange={(v) => setGroup("design", "fieldBorder", v)}
            />
            <Slider
              label="Field height"
              value={d.fieldHeight}
              min={36}
              max={64}
              unit="px"
              onChange={(v) => setGroup("design", "fieldHeight", v)}
            />
            <TextInput
              label="Button text"
              value={config.button.text}
              onChange={(v) => setGroup("button", "text", v)}
            />
            <ColorInput
              label="Button color"
              value={d.buttonColor}
              onChange={(v) => setGroup("design", "buttonColor", v)}
            />
            <ColorInput
              label="Button text color"
              value={d.buttonTextColor}
              onChange={(v) => setGroup("design", "buttonTextColor", v)}
            />
          </s-section>
        </>
      )}

      {tab === "thanks" && (
        <s-section heading="After the customer submits an order">
          <SelectInput
            label="What happens next"
            value={config.thankYou.mode}
            onChange={(v) => setGroup("thankYou", "mode", v)}
            options={[
              { value: "message", label: "Show a thank-you message only" },
              { value: "page", label: "Redirect to a specific page" },
              { value: "whatsapp", label: "Redirect to WhatsApp" },
            ]}
          />
          {config.thankYou.mode === "message" && (
            <TextInput
              label="Message"
              value={config.thankYou.text}
              onChange={(v) => setGroup("thankYou", "text", v)}
            />
          )}
          {config.thankYou.mode === "page" && (
            <TextInput
              label="Page URL"
              value={config.thankYou.pageUrl}
              placeholder="https://..."
              onChange={(v) => setGroup("thankYou", "pageUrl", v)}
            />
          )}
          {config.thankYou.mode === "whatsapp" && (
            <TextInput
              label="WhatsApp number (with country code)"
              value={config.thankYou.whatsappNumber}
              placeholder="213xxxxxxxxx"
              onChange={(v) => setGroup("thankYou", "whatsappNumber", v)}
            />
          )}
        </s-section>
      )}

      <s-section slot="aside" heading="Live preview">
        <FormPreview config={config} />
      </s-section>
    </s-page>
  );
}

export function ErrorBoundary() {
  return boundary.error(useRouteError());
}

export const headers = (headersArgs) => {
  return boundary.headers(headersArgs);
};
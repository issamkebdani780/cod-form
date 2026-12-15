/* eslint-disable react/prop-types */
import { useState } from "react";
import {
  CHOICE_FIELD_TYPES,
  CUSTOM_FIELD_TYPES,
  hasChoices,
  isCustomElement,
} from "../../lib/defaultConfig";
import {
  PCheckbox,
  PSelect,
  PSwitch,
  PTextArea,
  PTextField,
} from "../PolarisControls";

const CARRIER_CORE_IDS = ["name", "phone", "wilaya", "commune"];

const TYPE_NAMES = {
  name: "Full name",
  phone: "Phone number",
  wilaya: "Wilaya (Province)",
  commune: "Commune (Municipality)",
  delivery: "Shipping method",
  variant: "Product variant",
  quantity: "Quantity",
  custom: "Custom extra field",
};

const CUSTOM_TYPE_LABELS = {
  text: "Short text",
  textarea: "Long text",
  number: "Number",
  select: "Dropdown list",
  radio: "Radio choices",
  checkboxes: "Multiple checkboxes",
  checkbox: "Single checkbox (Yes/No)",
  image: "Photo upload",
};

const PLACEHOLDER_TYPES = ["text", "textarea", "number", "select"];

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

export function FieldEditorCard({
  el,
  index,
  total,
  defaultOpen = false,
  onMove,
  onUpdate,
  onDelete,
}) {
  const [open, setOpen] = useState(defaultOpen || el.id === "name");
  const custom = isCustomElement(el);
  const isCarrierCore = CARRIER_CORE_IDS.includes(el.id);
  const canRequire = custom || isCarrierCore;
  const displayTitle = custom
    ? el.label?.trim() || "Custom field"
    : TYPE_NAMES[el.id] || el.id;

  return (
    <s-box
      padding="small-100"
      border="base"
      borderRadius="base"
      background={el.visible ? "base" : "subdued"}
    >
      <s-stack
        direction="inline"
        alignItems="center"
        justifyContent="space-between"
        gap="small"
      >
        <s-stack direction="inline" alignItems="center" gap="small">
          <s-button variant="tertiary" onClick={() => setOpen((o) => !o)}>
            {open ? "▾" : "▸"} {displayTitle}
          </s-button>
          <s-badge tone={el.visible ? "success" : "neutral"}>
            {el.visible ? "Visible" : "Hidden"}
          </s-badge>
          {el.visible && canRequire && el.required && (
            <s-badge tone="info">Required</s-badge>
          )}
          {custom && (
            <s-badge tone="neutral">
              {CUSTOM_TYPE_LABELS[el.type] || "Custom"}
            </s-badge>
          )}
        </s-stack>

        <s-stack direction="inline" alignItems="center" gap="small-200">
          <PSwitch
            label="Show"
            labelAccessibilityVisibility="exclusive"
            checked={el.visible}
            onChange={(checked) => onUpdate(el.id, { visible: checked })}
          />
          <s-button
            variant="tertiary"
            disabled={index === 0 || undefined}
            onClick={() => onMove(index, -1)}
          >
            ↑
          </s-button>
          <s-button
            variant="tertiary"
            disabled={index === total - 1 || undefined}
            onClick={() => onMove(index, 1)}
          >
            ↓
          </s-button>
          {custom && onDelete && (
            <s-button
              variant="tertiary"
              tone="critical"
              onClick={() => onDelete(el.id)}
            >
              Delete
            </s-button>
          )}
        </s-stack>
      </s-stack>

      {!el.visible && isCarrierCore && (
        <s-box paddingBlockStart="small-200">
          <s-text color="subdued" fontSize="small">
            Hidden on storefront — delivery companies (Ecotrack) need name,
            phone, wilaya, and commune when uploading a parcel, so you can fill
            missing details on the Orders page later.
          </s-text>
        </s-box>
      )}

      {open && (
        <s-box paddingBlockStart="small">
          <s-stack direction="block" gap="small">
            <PTextField
              label="Field label"
              value={el.label || ""}
              onChange={(val) => onUpdate(el.id, { label: val })}
            />

            {custom && (
              <PSelect
                label="Input type"
                value={el.type}
                onChange={(val) => onUpdate(el.id, { type: val })}
              >
                {CUSTOM_FIELD_TYPES.map((t) => (
                  <s-option key={t} value={t}>
                    {CUSTOM_TYPE_LABELS[t]}
                  </s-option>
                ))}
              </PSelect>
            )}

            {(!custom
              ? CARRIER_CORE_IDS.includes(el.id)
              : PLACEHOLDER_TYPES.includes(el.type)) && (
              <PTextField
                label="Placeholder text"
                value={el.placeholder || ""}
                onChange={(val) => onUpdate(el.id, { placeholder: val })}
              />
            )}

            {custom && CHOICE_FIELD_TYPES.includes(el.type) && (
              <>
                <PTextArea
                  label="Choices (one per line)"
                  rows={4}
                  value={el.optionsText ?? (el.options || []).join("\n")}
                  onChange={(raw) => {
                    onUpdate(el.id, {
                      optionsText: raw,
                      options: parseOptions(raw),
                    });
                  }}
                />
                {!hasChoices(el) && (
                  <s-text
                    tone={el.required ? "critical" : "caution"}
                    fontSize="small"
                  >
                    {el.required
                      ? "Add at least one choice above. A required field with no choices can't be saved: customers could never complete the form."
                      : "Add at least one choice above. Until then this field is not shown on the storefront."}
                  </s-text>
                )}
              </>
            )}

            {canRequire && (
              <PCheckbox
                label="Require customer answer"
                checked={el.required}
                onChange={(checked) => onUpdate(el.id, { required: checked })}
              />
            )}
          </s-stack>
        </s-box>
      )}
    </s-box>
  );
}

/* eslint-disable react/prop-types */
import { useState } from "react";
import { CUSTOM_FIELD_TYPES } from "../../lib/defaultConfig";
import {
  PCheckbox,
  PSelect,
  PSwitch,
  PTextArea,
  PTextField,
} from "../PolarisControls";

const LOCKED = ["name", "phone", "wilaya", "commune"];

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

const CHOICE_TYPES = ["select", "radio", "checkboxes"];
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

export function FieldEditorCard({ el, index, total, onMove, onUpdate }) {
  const [open, setOpen] = useState(el.id === "name");
  const locked = LOCKED.includes(el.id);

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
          <s-button
            variant="tertiary"
            onClick={() => setOpen((o) => !o)}
          >
            {open ? "▾" : "▸"} {TYPE_NAMES[el.id] || el.id}
          </s-button>
          {locked ? (
            <s-badge tone="info">Required</s-badge>
          ) : (
            <s-badge tone={el.visible ? "success" : "neutral"}>
              {el.visible ? "Visible" : "Hidden"}
            </s-badge>
          )}
        </s-stack>

        <s-stack direction="inline" alignItems="center" gap="small-200">
          {!locked && (
            <PSwitch
              label="Show"
              labelAccessibilityVisibility="exclusive"
              checked={el.visible}
              onChange={(checked) => onUpdate(el.id, { visible: checked })}
            />
          )}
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
        </s-stack>
      </s-stack>

      {open && (
        <s-box paddingBlockStart="small">
          <s-stack direction="block" gap="small">
            <PTextField
              label="Field label"
              value={el.label || ""}
              onChange={(val) => onUpdate(el.id, { label: val })}
            />

            {el.id === "custom" && (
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

            {(el.id !== "custom"
              ? ["name", "phone", "wilaya", "commune"].includes(el.id)
              : PLACEHOLDER_TYPES.includes(el.type)) && (
              <PTextField
                label="Placeholder text"
                value={el.placeholder || ""}
                onChange={(val) => onUpdate(el.id, { placeholder: val })}
              />
            )}

            {el.id === "custom" && CHOICE_TYPES.includes(el.type) && (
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
            )}

            {!locked && el.id === "custom" && (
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

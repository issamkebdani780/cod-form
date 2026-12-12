/* eslint-disable react/prop-types */
import { DESIGN_PRESETS } from "../../lib/defaultConfig";

export function PresetsPicker({ activePreset, onSelect }) {
  return (
    <s-grid
      gridTemplateColumns="repeat(auto-fit, minmax(min(100%, 180px), 1fr))"
      gap="small"
    >
      {DESIGN_PRESETS.map((preset) => {
        const selected = activePreset === preset.id;
        return (
          <button
            key={preset.id}
            type="button"
            onClick={() => onSelect(preset)}
            style={{
              textAlign: "left",
              padding: 12,
              borderRadius: 10,
              border: selected ? "2px solid #059669" : "1px solid #d1d5db",
              background: selected ? "#ecfdf5" : "#ffffff",
              cursor: "pointer",
              transition: "border-color 0.15s ease, box-shadow 0.15s ease",
              display: "flex",
              flexDirection: "column",
              gap: 6,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 6,
              }}
            >
              <strong style={{ fontSize: 13, color: "#111827" }}>
                {preset.name}
              </strong>
              <span style={{ display: "inline-flex", gap: 4 }}>
                {preset.swatch.map((color, idx) => (
                  <span
                    key={idx}
                    style={{
                      width: 12,
                      height: 12,
                      borderRadius: "50%",
                      background: color,
                      border: "1px solid rgba(0,0,0,0.18)",
                      display: "inline-block",
                    }}
                  />
                ))}
              </span>
            </div>
            <span style={{ fontSize: 12, color: "#4b5563", lineHeight: 1.35 }}>
              {preset.description}
            </span>
          </button>
        );
      })}
    </s-grid>
  );
}

import React, { useState } from "react";
import { Pipette } from "lucide-react";
import { IconPreview } from "./Icon.jsx";

export function IconColors({ field, maxLength, onChange, onClose }) {
  const emoji = /^\p{RGI_Emoji}$/v.test(field.selected);
  const [property, setProperty] = useState(emoji ? "backgroundColor" : "color");
  const [entry, setEntry] = useState(null);
  const hex = colorHex(field[property]);

  function chooseProperty(key) {
    setProperty(key);
    setEntry(null);
  }

  function changeColor(input) {
    const value = input.trim();
    if (value && (/[;{}\r\n]/.test(value) || !CSS.supports("color", value))) {
      setEntry({ input, error: "Enter a color such as #2563eb or blue." });
      return;
    }
    const next = field.withColor(property, value);
    if (maxLength > 0 && Array.from(next).length > maxLength) {
      setEntry({ input, error: "The icon value exceeds " + maxLength + " characters." });
      return;
    }
    setEntry({ input });
    onChange(next);
  }

  return (
    <>
      <div className="lookup-body color-editor">
        <div className="color-target">
          <IconPreview field={field} large />
          <div className="color-options" role="group" aria-label="Color target">
            {Object.entries({ color: "Icon", backgroundColor: "Background" }).map(([key, label]) => (
              <button key={key} className="panel-action" type="button" aria-pressed={key === property}
                onClick={() => chooseProperty(key)}>
                <span className="color-dot" data-default={!field[key]} style={{ backgroundColor: field[key] }} />
                {label}
              </button>
            ))}
          </div>
        </div>
        {emoji && <div className="field-help">Emoji use their own colors. You can change the background.</div>}
        <div className="color-swatches" role="group" aria-label="Preset colors">
          {swatches.map((color) => (
            <button key={color} type="button" aria-label={color} title={color} aria-pressed={color === hex}
              style={{ backgroundColor: color }} onClick={() => changeColor(color)} />
          ))}
        </div>
        <div className="color-custom">
          <label className="panel-action primary-action" title="Custom color">
            <Pipette size={16} aria-hidden="true" />
            <input type="color" aria-label="Custom color" value={hex || "#5f636b"}
              onChange={(event) => changeColor(event.target.value)} />
          </label>
          <input className="field-control" type="text" aria-label="Color value" placeholder="Default"
            spellCheck={false} value={entry?.input ?? field[property]} aria-invalid={!!entry?.error}
            onChange={(event) => changeColor(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !entry?.error) onClose();
            }} />
          <button className="panel-action" type="button" onClick={() => changeColor("")}>Reset</button>
        </div>
        {entry?.error && <div className="field-help field-error" role="alert">{entry.error}</div>}
      </div>
      <footer className="lookup-footer">
        <button className="panel-action primary-action" type="button" disabled={!!entry?.error} onClick={onClose}>OK</button>
      </footer>
    </>
  );
}

const swatches = [
  "#000000", "#1e293b", "#334155", "#64748b", "#94a3b8", "#cbd5e1", "#f1f5f9", "#ffffff",
  "#b91c1c", "#c2410c", "#a16207", "#15803d", "#0f766e", "#1d4ed8", "#6d28d9", "#be185d",
  "#ef4444", "#f97316", "#eab308", "#22c55e", "#14b8a6", "#2563eb", "#8b5cf6", "#ec4899",
  "#fecaca", "#fed7aa", "#fef08a", "#bbf7d0", "#99f6e4", "#bfdbfe", "#ddd6fe", "#fbcfe8",
];

// Normalize CSS names and short hex values for the native color control.
function colorHex(value) {
  if (!value) return "";
  if (/^#[\da-f]{6}$/i.test(value)) return value.toLowerCase();
  const context = document.createElement("canvas").getContext("2d");
  if (!context) return "";
  context.fillStyle = "transparent";
  context.fillStyle = value;
  return context.fillStyle.startsWith("#") ? context.fillStyle : "";
}

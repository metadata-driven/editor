import React, { useEffect, useState } from "react";
import { Glyph, iconName } from "./Glyph.jsx";

// Keep the order stable so -rand-icon() keeps its assignments.
const seededIconNames = [
  "align-left", "arrow-left", "arrow-up-right", "at-sign", "bell", "calendar", "check", "chevron-down",
  "circle-check", "clock", "earth", "hash", "layers", "link-2", "play", "plus", "receipt", "refresh-cw",
  "shield", "users-round", "shopping-bag", "sliders-horizontal", "tag", "trash-2", "user-round", "wallet", "x",
];

const colors = [
  "#ee0700", "#fa0003", "#ee0065", "#e100ec", "#6c00eb", "#2402eb", "#005aee",
  "#729de5", "#00b1ec", "#86ece0", "#00f48c", "#00d12d", "#f1f000", "#ffd752",
  "#ffc90b", "#f58444", "#666666", "#a7a7a7", "#d0d0d0",
];
const graphemes = new Intl.Segmenter();
const styleFamily = /^(?:background|border|font|outline|padding|inset)(?:[A-Z][A-Za-z]*)?$/;
const styleProperties = new Set([
  "color", "opacity", "filter", "transform", "transformOrigin", "rotate", "scale", "translate",
  "textShadow", "boxShadow", "lineHeight", "letterSpacing",
  "width", "height", "minWidth", "minHeight", "maxWidth", "maxHeight", "top", "right", "bottom", "left",
]);

export function Icon({ src, className = "row-icon" }) {
  if (typeof src !== "string" || !src.trim()) return null;
  return <IconLayer layer={parseIcon(src)} className={className} />;
}

export function iconField(source) {
  // Replace only the main glyph, leaving style declarations and nested badges intact.
  let prefix = "";
  let suffix = source.trim() ? "; " + source : "";
  const { text } = parseIcon(source, (start, end) => {
    prefix = source.slice(0, start);
    suffix = source.slice(end);
  });
  const name = iconName(text);
  return {
    selected: name || text,
    preview: name,
    replace: (value) => prefix + value + suffix,
  };
}

export function Favicon({ src }) {
  const { text, style } = parseIcon(typeof src === "string" ? src : "");
  const name = iconName(text);
  const [glyph, setGlyph] = useState(null);

  useEffect(() => {
    if (!text || (name && !glyph)) return;
    const colors = document.createElement("span").style;
    for (const property of ["color", "background", "backgroundColor"]) {
      if (style[property]) colors[property] = style[property];
    }
    const theme = getComputedStyle(document.documentElement);
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.setAttribute("viewBox", "0 0 64 64");
    svg.setAttribute("width", "64");
    svg.setAttribute("height", "64");
    svg.setAttribute("color", colors.color || theme.getPropertyValue("--muted").trim());
    const circle = document.createElementNS(svg.namespaceURI, "circle");
    circle.setAttribute("cx", "32");
    circle.setAttribute("cy", "32");
    circle.setAttribute("r", "32");
    circle.setAttribute("fill", colors.backgroundColor || theme.getPropertyValue("--icon-background").trim());
    svg.append(circle);
    svg.append(name ? glyph.cloneNode(true) : faviconText(text));

    const link = document.createElement("link");
    link.rel = "icon";
    link.type = "image/svg+xml";
    link.sizes.add("any");
    link.href = "data:image/svg+xml," + encodeURIComponent(new XMLSerializer().serializeToString(svg));
    document.head.append(link);
    return () => link.remove();
  }, [src, glyph]);

  return name ? (
    <span hidden><Glyph key={name} name={name} ref={setGlyph} x="12" y="12" width="40" height="40" /></span>
  ) : null;
}

function seededChoice(items, expression) {
  // Use the same hash as godb so an existing color expression keeps its color.
  let hash = 16769023;
  for (let index = expression.length; index >= 0; index--) {
    hash = (hash * 16777619) ^ (expression.charCodeAt(index) * 481899);
  }
  return items[Math.abs(hash) % items.length];
}

function iconValue(value) {
  const expression = /^-(rand-color|rand-icon|char|char-up)\(([\s\S]*)\)$/.exec(value);
  if (!expression) return value;
  const [, operation, argument] = expression;
  if (operation === "rand-color") return seededChoice(colors, value);
  if (operation === "rand-icon") return seededChoice(seededIconNames, value);

  const first = graphemes.segment(argument)[Symbol.iterator]().next().value?.segment ?? "";
  return operation === "char-up" ? first.toUpperCase() : first;
}

function iconLayer() {
  return { text: "", style: {}, badges: new Map() };
}

function applyPart(layer, part) {
  const value = part.trim();
  if (!value) return;
  if (/^(?:https?:|\/)/i.test(value)) {
    layer.style.backgroundImage = `url(${JSON.stringify(value)})`;
    return true;
  }

  if (iconName(value)) {
    layer.text = value;
    return true;
  }

  const declaration = /^([a-z][\w-]*)\s*:\s*([\s\S]*)$/i.exec(value);
  const property = declaration?.[1].replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()) ?? "text";
  const resolved = iconValue(declaration?.[2] ?? value);
  if (property === "text") {
    layer.text = resolved.replace(/^(["'])([\s\S]*)\1$/, "$2");
    return true;
  } else if (styleFamily.test(property) || styleProperties.has(property)) {
    layer.style[property] = resolved;
  }
}

function parseIcon(source, onMainValue) {
  const root = iconLayer();
  const layers = [root];
  let start = 0;
  let parentheses = 0;

  function readPart(end) {
    const layer = layers.at(-1);
    const part = source.slice(start, end);
    if (applyPart(layer, part) && layer === root && onMainValue) {
      onMainValue(end - part.trimStart().length, start + part.trimEnd().length);
    }
  }

  // Keep quoted text and CSS functions together when reading delimiters.
  const tokens = /\\[^\r\n]|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|@(icon[1-4])\s*\{|[();}\r\n]/g;

  for (const { 0: token, 1: badge, index } of source.matchAll(tokens)) {
    if (token === "(") {
      parentheses++;
      continue;
    }
    if (token === ")") {
      parentheses = Math.max(0, parentheses - 1);
      continue;
    }
    const closingBadge = token === "}" && layers.length > 1;
    if (parentheses || (!badge && !closingBadge && !/^[;\r\n]$/.test(token))) continue;

    const layer = layers.at(-1);
    readPart(index);
    start = index + token.length;
    if (badge) {
      const child = iconLayer();
      layer.badges.set(badge, child);
      layers.push(child);
    } else if (closingBadge) {
      layers.pop();
    }
  }
  readPart(source.length);
  return root;
}

function IconContent({ text }) {
  const name = iconName(text);
  if (name) return <Glyph name={name} className="icon-glyph" />;
  const decoded = text.replace(/\\u(f[0-4][\da-f]{2})/gi, (_, code) => String.fromCodePoint(parseInt(code, 16)));
  return decoded.split(/([\uF000-\uF4FF]+)/).map((part, index) => (
    index % 2 === 0 ? part : <span key={index} className="icon-legacy">{part}</span>
  ));
}

function IconLayer({ layer, className }) {
  return (
    <span className={`editor-icon ${className}`} style={layer.style} aria-hidden="true">
      <span className="icon-content"><IconContent text={layer.text} /></span>
      {[...layer.badges].map(([name, child]) => (
        <IconLayer key={name} layer={child} className={`icon-badge icon-badge--${name}`} />
      ))}
    </span>
  );
}

function faviconText(text) {
  const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
  label.setAttribute("x", "32");
  label.setAttribute("y", "32");
  label.setAttribute("fill", "currentColor");
  label.setAttribute("text-anchor", "middle");
  label.setAttribute("dominant-baseline", "central");
  label.setAttribute("font-family", "system-ui, sans-serif");
  label.setAttribute("font-weight", "600");
  label.textContent = text;
  const context = document.createElement("canvas").getContext("2d");
  if (context) context.font = "600 42px system-ui, sans-serif";
  const width = context?.measureText(text).width ?? 0;
  label.setAttribute("font-size", String(width > 52 ? 42 * 52 / width : 42));
  return label;
}

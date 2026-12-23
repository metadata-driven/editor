import React, { useEffect } from "react";
import {
  AlignLeft, ArrowLeft, ArrowUpRight, AtSign, Bell, Calendar, Check, ChevronDown, CircleCheck, Clock, Globe2,
  Hash, Layers, Link2, List, Play, Plus, Receipt, RefreshCw, Shield, ShoppingBag, SlidersHorizontal,
  Tag, Trash2, UserRound, UsersRound, Wallet, X,
} from "lucide-react";

const icons = {
  "align-left": AlignLeft, "arrow-left": ArrowLeft, "arrow-up-right": ArrowUpRight, "at-sign": AtSign, bell: Bell,
  calendar: Calendar, check: Check, "chevron-down": ChevronDown, "circle-check": CircleCheck, clock: Clock,
  globe: Globe2, hash: Hash, layers: Layers, link: Link2, list: List, play: Play, plus: Plus,
  receipt: Receipt, refresh: RefreshCw, shield: Shield, users: UsersRound,
  "shopping-bag": ShoppingBag, sliders: SlidersHorizontal, tag: Tag, trash: Trash2,
  user: UserRound, wallet: Wallet, x: X,
};

// Keep seeded icon assignments stable when adding group icons.
const iconNames = Object.keys(icons).filter((name) => name !== "list");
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
  if (operation === "rand-icon") return seededChoice(iconNames, value);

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
    return;
  }

  const declaration = /^([a-z][\w-]*)\s*:\s*([\s\S]*)$/i.exec(value);
  const property = declaration?.[1].replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()) ?? "text";
  const resolved = iconValue(declaration?.[2] ?? value);
  if (property === "text") {
    layer.text = resolved.replace(/^(["'])([\s\S]*)\1$/, "$2");
  } else if (styleFamily.test(property) || styleProperties.has(property)) {
    layer.style[property] = resolved;
  }
}

function parseIcon(source) {
  const root = iconLayer();
  const layers = [root];
  let start = 0;
  let parentheses = 0;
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
    applyPart(layer, source.slice(start, index));
    start = index + token.length;
    if (badge) {
      const child = iconLayer();
      layer.badges.set(badge, child);
      layers.push(child);
    } else if (closingBadge) {
      layers.pop();
    }
  }
  applyPart(layers.at(-1), source.slice(start));
  return root;
}

function IconContent({ text }) {
  if (Object.hasOwn(icons, text)) {
    const Glyph = icons[text];
    return <Glyph className="icon-glyph" size="1em" strokeWidth={1.75} />;
  }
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

export function Icon({ src, className = "row-icon" }) {
  if (typeof src !== "string" || !src.trim()) return null;
  return <IconLayer layer={parseIcon(src)} className={className} />;
}

export function Favicon({ src }) {
  useEffect(() => {
    if (typeof src !== "string" || !src.trim()) return;

    const { text, style } = parseIcon(src);
    const colors = document.createElement("span").style;
    for (const [property, value] of Object.entries(style)) {
      if (property === "color" || property === "background" || property === "backgroundColor") {
        colors[property] = value;
      }
    }

    const theme = getComputedStyle(document.documentElement);
    const fontFamily = "system-ui, sans-serif";
    const fontWeight = 600;
    const fontSize = 42;
    const svg = new DOMParser().parseFromString(`
      <svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
        <circle cx="32" cy="32" r="32"/>
        <text x="32" y="32" text-anchor="middle" dominant-baseline="central" xml:space="preserve"
          font-family="${fontFamily}" font-size="${fontSize}" font-weight="${fontWeight}"/>
      </svg>`, "image/svg+xml").documentElement;
    const [circle, label] = svg.children;
    circle.setAttribute("fill", colors.backgroundColor || theme.getPropertyValue("--icon-background").trim());
    label.setAttribute("fill", colors.color || theme.getPropertyValue("--muted").trim());
    label.textContent = text;
    const context = document.createElement("canvas").getContext("2d");
    if (context) {
      context.font = `${fontWeight} ${fontSize}px ${fontFamily}`;
      const width = context.measureText(text).width;
      if (width > 52) label.setAttribute("font-size", String(fontSize * 52 / width));
    }

    const link = document.createElement("link");
    link.rel = "icon";
    link.type = "image/svg+xml";
    link.sizes.add("any");
    link.href = "data:image/svg+xml," + encodeURIComponent(new XMLSerializer().serializeToString(svg));
    document.head.append(link);
    return () => link.remove();
  }, [src]);

  return null;
}

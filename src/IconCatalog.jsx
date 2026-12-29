import React, { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, Check, Search } from "lucide-react";
import { Glyph, iconNames } from "./Glyph.jsx";
import { aliases, common } from "./generated/catalog.json";
import { groups as categories, items as emoji } from "./generated/emoji.json";
import "./catalog.css";

const groups = [
  ["all", "All"],
  ["emoji", "Emoji"],
  ["lucide", "Lucide"],
  ["fa-solid", "FA Solid"],
  ["fa-regular", "FA Regular"],
  ["fa-brands", "FA Brands"],
];
const icons = iconNames.map((value) => {
  const [prefix, name] = value.split(":");
  return { value, name: name || value, group: name ? prefix : "lucide" };
});
const byName = icons.slice().sort((a, b) => a.name.localeCompare(b.name));
const featured = icons.filter(({ value }) => Object.hasOwn(common, value));
const symbols = emoji.filter(({ value }) => /^\p{RGI_Emoji}$/v.test(value))
  .map((item) => ({ ...item, group: "emoji" }));
const browse = [
  ...featured, ...symbols.slice(0, 10),
  ...byName.filter(({ value }) => !Object.hasOwn(common, value)), ...symbols.slice(10),
];

export function IconCatalog() {
  const [copied, setCopied] = useState("");
  const [manual, setManual] = useState("");

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(""), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy(value) {
    setManual("");
    try {
      await navigator.clipboard.writeText(value);
      setCopied(value);
    } catch {
      setCopied("");
      setManual(value);
    }
  }

  return (
    <main className="icon-catalog">
      <title>Icon library · MDD Editor</title>
      <a className="catalog-back" href="/"><ArrowLeft size={15} /> MDD Editor</a>
      <h1>Icon library</h1>
      <p>Select an icon or emoji to copy its value for <code>icon</code> or <code>set_icon</code>.</p>
      {manual && (
        <label className="catalog-manual">Copy this value
          <input key={manual} readOnly value={manual} onFocus={(event) => event.target.select()} autoFocus />
        </label>
      )}
      <span role="status" className="catalog-status">{copied && "Copied " + copied}</span>
      <IconBrowser onSelect={copy} copied={copied} />
    </main>
  );
}

export function IconBrowser({ field, maxLength, onSelect, copied }) {
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("all");
  const [category, setCategory] = useState("");
  const hint = useRef(null);
  const list = useRef(null);
  const search = query.trim().toLowerCase();
  const selected = field?.selected;
  const available = maxLength && maxLength - Array.from(field.replace("")).length;
  const items = useMemo(() => search ? searchIcons(search) : browse, [search]);
  const results = useMemo(() => maxLength
    ? items.filter(({ value }) => Array.from(value).length <= available)
    : items, [items, maxLength, available]);
  const matches = results.filter((item) => (group === "all" || item.group === group)
    && (!category || String(item.category) === category));
  if (selected && !search) {
    const index = matches.findIndex(({ value }) => value === selected);
    if (index > 0) matches.unshift(...matches.splice(index, 1));
  }

  function showHint(label) {
    if (hint.current) hint.current.textContent = label;
  }

  function resetList() {
    showHint(selected);
    list.current.scrollTop = 0;
  }

  return (
    <>
      <div className="catalog-filters">
        <label className="catalog-search">
          <Search size={18} />
          <input type="search" aria-label="Search icons and emoji" placeholder="Search icons and emoji" autoFocus
            value={query} onChange={(event) => { setQuery(event.target.value); resetList(); }} />
        </label>
        <div className="catalog-groups" role="group" aria-label="Icon set">
          {groups.map(([key, label]) => (
            <button type="button" key={key} aria-pressed={key === group}
              onClick={() => { setGroup(key); setCategory(""); resetList(); }}>
              {label}
              {!field && <span>{key === "all" ? results.length : results.filter((icon) => icon.group === key).length}</span>}
            </button>
          ))}
        </div>
        {group === "emoji" && (
          <select className="catalog-category" aria-label="Emoji category" value={category}
            onChange={(event) => { setCategory(event.target.value); resetList(); }}>
            <option value="">All emoji</option>
            {categories.map(({ key, message, order }) => (
              <option key={key} value={order}>{message[0].toUpperCase() + message.slice(1)}</option>
            ))}
          </select>
        )}
      </div>
      <div className="catalog-results" ref={list}>
        <ul className="catalog-grid" onMouseLeave={() => showHint(selected)}>
          {matches.map(({ value, group, name }) => {
            const isEmoji = group === "emoji";
            const label = isEmoji ? name : value;
            return (
              <li key={value}>
                <button type="button" title={label} aria-label={(field ? "Choose " : "Copy ") + label}
                  aria-pressed={field ? value === selected : undefined} onClick={() => onSelect(value)}
                  onFocus={() => showHint(label)} onMouseEnter={() => showHint(label)}>
                  {isEmoji ? <span className="catalog-emoji" aria-hidden="true">{value}</span> : <Glyph name={value} />}
                  {!field && <>
                    <span>{name}</span>
                    <small>{copied === value ? <><Check size={13} /> Copied</> : group}</small>
                  </>}
                </button>
              </li>
            );
          })}
        </ul>
        {!matches.length && <p className="load-next">No matches. Try another name or collection.</p>}
      </div>
      {field && (
        <footer className="lookup-footer catalog-info">
          <span ref={hint}>{selected}</span>
          <small role="status">
            {results.length < items.length && `Limit ${maxLength} characters · `}
            {matches.length} {matches.length === 1 ? "result" : "results"}
          </small>
        </footer>
      )}
    </>
  );
}

function searchIcons(search) {
  const term = search.replace(/\s+/g, "-");
  const matches = new Set();
  for (const [alias, name] of Object.entries(aliases)) {
    if (alias.includes(term)) matches.add(name);
  }
  const vectors = byName.filter(({ value }) => value.includes(term) || matches.has(value));
  const emojis = symbols.filter(({ name, value, keywords }) =>
    value.includes(search) || name.toLowerCase().includes(search) || keywords.includes(search));
  return [...vectors, ...emojis];
}

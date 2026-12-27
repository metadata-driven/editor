import React, { useEffect, useState } from "react";
import { ArrowLeft, Check, Search } from "lucide-react";
import { Glyph, iconNames } from "./Glyph.jsx";
import { aliases, common } from "./generated/catalog.json";
import "./catalog.css";

const pageSize = 72;
const groups = [
  ["all", "All"],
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
const browse = [...featured, ...byName.filter(({ value }) => !Object.hasOwn(common, value))];

export function IconCatalog() {
  const [query, setQuery] = useState("");
  const [group, setGroup] = useState("all");
  const [limit, setLimit] = useState(pageSize);
  const [copied, setCopied] = useState("");
  const [manual, setManual] = useState("");
  const search = query.trim().toLowerCase().replace(/\s+/g, "-");
  const results = search ? searchIcons(search) : browse;
  const matches = group === "all" ? results : results.filter((icon) => icon.group === group);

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
      <p>Select an icon to copy its name for <code>icon</code> or <code>set_icon</code>.</p>
      <label className="catalog-search">
        <Search size={19} />
        <input type="search" aria-label="Search icons" placeholder="Search icons" autoFocus value={query}
          onChange={(event) => { setQuery(event.target.value); setLimit(pageSize); }} />
      </label>
      <div className="catalog-groups" role="group" aria-label="Icon set">
        {groups.map(([key, label]) => (
          <button key={key} aria-pressed={key === group} onClick={() => { setGroup(key); setLimit(pageSize); }}>
            {label} <span>{key === "all" ? results.length : results.filter((icon) => icon.group === key).length}</span>
          </button>
        ))}
      </div>
      {manual && (
        <label className="catalog-manual">Copy this name
          <input key={manual} readOnly value={manual} onFocus={(event) => event.target.select()} autoFocus />
        </label>
      )}
      <span role="status" className="catalog-status">{copied && "Copied " + copied}</span>
      <ul className="catalog-grid">
        {matches.slice(0, limit).map(({ value, group, name }) => (
          <li key={value}>
            <button title={value} aria-label={"Copy " + value} onClick={() => copy(value)}>
              <Glyph name={value} />
              <span>{name}</span>
              <small>{copied === value ? <><Check size={13} /> Copied</> : group}</small>
            </button>
          </li>
        ))}
      </ul>
      {!matches.length && <p>No matching icons. Try another name or icon set.</p>}
      {matches.length > limit && (
        <button className="catalog-more" onClick={() => setLimit(limit + pageSize)}>Show more icons</button>
      )}
    </main>
  );
}

function searchIcons(search) {
  const matches = new Set();
  for (const [alias, name] of Object.entries(aliases)) {
    if (alias.includes(search)) matches.add(name);
  }
  return byName.filter(({ value }) => value.includes(search) || matches.has(value));
}

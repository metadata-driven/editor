import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { Check, X } from "lucide-react";
import { binaryHex } from "./binary.js";
import { Icon } from "./Icon.jsx";

export function LookupDialog({ panel, attribute, drafts, title, multiple, required, selected, onSelect, onClose }) {
  const dialog = useRef(null);
  const list = useRef(null);
  const sentinel = useRef(null);
  const request = useRef(null);
  const heading = useId();
  const [selection, setSelection] = useState(selected);
  const [page, setPage] = useState({ items: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useLayoutEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  async function loadPage(cursor = "") {
    if (request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError("");
    try {
      const values = Object.create(null);
      for (const { attributes: { key, input } } of panel.fields) {
        if (!input || input.readonly || input.kind === "file") continue;
        const uid = input.attrUID ?? key;
        const value = drafts.get(uid);
        if (value === undefined || value.file) continue;
        values[key] = input.kind === "binary" ? binaryHex(value, input.multiple) : value;
      }
      const response = await fetch("/api/lookup?" + new URLSearchParams({ cursor }), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: panel.path, attribute, values }),
        signal: controller.signal,
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.message || "Could not load choices.");
      if (controller.signal.aborted) return;
      setPage((previous) => ({ items: [...previous.items, ...data.items], nextCursor: data.nextCursor }));
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure.message || "Could not load choices.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        setLoading(false);
      }
    }
  }

  useEffect(() => {
    loadPage();
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [panel.path, attribute]);

  useEffect(() => {
    if (!sentinel.current || !page.nextCursor || loading || error) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) loadPage(page.nextCursor);
    }, { root: list.current, rootMargin: "0px 0px 56px" });
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [page.nextCursor, loading, error]);

  const choices = new Map(selection.map((item) => [item.id, item]));
  const loaded = new Set(page.items.map((item) => item.id));
  // Keep selected collection members removable even when a filter excludes them.
  const options = multiple ? [...selection.filter((item) => !loaded.has(item.id)), ...page.items] : page.items;

  function toggle(item) {
    setSelection((current) => current.some(({ id }) => id === item.id)
      ? current.filter(({ id }) => id !== item.id)
      : [...current, item]);
  }

  return (
    <dialog ref={dialog} className="lookup-dialog" aria-labelledby={heading}
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header className="lookup-header">
        <h2 id={heading}>{title}</h2>
        <button className="panel-action" type="button" onClick={onClose} aria-label="Close">
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      <div className="lookup-body" ref={list} aria-busy={loading}>
        <ul className="panel-list">
          {options.map((item) => {
            const checked = choices.has(item.id);
            const content = <>
              {item.icon ? <Icon src={item.icon} className="row-icon" /> : <span className="row-icon" aria-hidden="true" />}
              <span className="row-copy">
                <span className="row-title">{item.title}</span>
                {item.description && <span className="row-description">{item.description}</span>}
              </span>
            </>;
            return (
              <li key={item.id}>
                {multiple ? (
                  <label className="data-row lookup-option">
                    {content}
                    <input className="field-toggle" type="checkbox" checked={checked} onChange={() => toggle(item)} />
                  </label>
                ) : (
                  <button className={"data-row lookup-option" + (checked ? " is-selected" : "")} type="button"
                    aria-pressed={checked} onClick={() => onSelect([item])}>
                    {content}
                    {checked && <Check size={14} className="row-chevron" aria-hidden="true" />}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {loading && <div className="load-next" role="status">Loading choices…</div>}
        {!loading && !error && !page.items.length && <div className="load-next">No available choices</div>}
        {(error || page.nextCursor) && (
          <div className="load-next" ref={sentinel}>
            {error && <span role="alert">{error}</span>}
            <button className="panel-action" type="button" disabled={loading} onClick={() => loadPage(page.nextCursor)}>
              {error ? "Try again" : "Load more"}
            </button>
          </div>
        )}
      </div>
      {multiple && (
        <footer className="lookup-footer">
          <button className="panel-action confirm-action" type="button" disabled={required && !selection.length}
            onClick={() => onSelect(selection)}>Apply</button>
        </footer>
      )}
    </dialog>
  );
}

import React, { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ArrowUpRight, Calendar, Check, ChevronDown, ChevronRight, Layers, LoaderCircle, Palette, Plus, SearchX, Shapes, Trash2, X } from "lucide-react";
import { BinaryControl, Textarea } from "./controls.jsx";
import { Favicon, Icon, IconPreview, iconField } from "./Icon.jsx";
import { IconColors } from "./IconColors.jsx";
import { ResizablePanel } from "./ResizablePanel.jsx";
import { LookupDialog } from "./lookup.jsx";

const listLabels = { models: "Models", model: "Attributes", collection: "Records", record: "Fields and related data" };

export function PathLink({ location, navigate, close = false, children, ...props }) {
  function follow(event) {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    navigate(location, close);
  }

  return <a href={location} onClick={follow} {...props}>{children}</a>;
}

async function fetchPanel(location, cursor, signal) {
  const params = new URLSearchParams({ path: location, cursor });
  const response = await fetch("/api/panel?" + params, { signal });
  if (!response.ok) {
    const { message } = await response.json().catch(() => ({}));
    throw new Error(message || "The panel could not be loaded.");
  }
  const panel = await response.json();
  if (panel.kind === "record") {
    panel.fields = panel.items.flatMap((item) => item.type === "group" ? item.attributes.items : [item]);
  }
  return panel;
}

function Row({ attributes, selectedLocation, navigate }) {
  const { title, description, icon, location } = attributes;
  const selected = location === selectedLocation;
  return (
    <PathLink
      className={"data-row" + (selected ? " is-selected" : "")}
      location={location}
      navigate={navigate}
      aria-current={selected ? "true" : undefined}
    >
      <Icon src={icon || "layers"} className="row-icon" />
      <span className="row-copy">
        <span className="row-title">{title}</span>
        {description && <span className="row-description">{description}</span>}
      </span>
      <ChevronRight size={14} className="row-chevron" aria-hidden="true" />
    </PathLink>
  );
}

function Field({ attributes, navigate }) {
  const { title, description, value, location, tone } = attributes;
  const content = value || "—";
  return (
    <div className="field-row">
      <span className="field-name" title={description}>{title}</span>
      {location ? (
        <PathLink className="field-link" location={location} navigate={navigate}>
          {content}<ArrowUpRight size={14} aria-hidden="true" />
        </PathLink>
      ) : (
        <span className={tone ? "field-value value-" + tone : "field-value"}>{content}</span>
      )}
    </div>
  );
}

function Input({ attributes, navigate, panel, drafts, fieldErrors, saving, onChange }) {
  const { title, description, input, value } = attributes;
  const { attrUID: uid = attributes.key, kind, actions = [], unit, selected = [], multiple, readonly, required } = input;
  const original = kind === "file" ? undefined : kind === "bool" ? input.value || "false" : input.value || "";
  const changed = drafts.has(uid);
  const current = changed ? drafts.get(uid) : original;
  const [encodingError, setEncodingError] = useState("");
  useEffect(() => setEncodingError(""), [current]);
  const error = encodingError || (Object.hasOwn(fieldErrors, uid) ? fieldErrors[uid] : "");
  const id = useId();
  const inputRef = useRef(null);
  const [lookupOpen, setLookupOpen] = useState(false);
  const [pickerMode, setPickerMode] = useState("");
  const [draftSelection, setDraftSelection] = useState([]);
  const selection = changed ? draftSelection : selected;
  const multiline = input.multiline && (kind === "string" || kind === "json");
  const buttons = readonly ? [] : actions.flatMap(actionButtons);
  const picker = buttons.some(({ action }) => action === "pick-icon");
  const iconValue = picker && iconField(current);
  // Keep the input mounted when typing makes the clear button appear or disappear.
  const wrapped = kind === "binary" || kind === "reference" || unit || buttons.length > 0 || actions.includes("clear");
  const describedBy = [(error || description) && id + "-help", unit && id + "-unit"].filter(Boolean).join(" ");
  const control = { id, ref: inputRef, name: uid, disabled: saving, "aria-invalid": !!error, "aria-describedby": describedBy || undefined };
  const update = (value) => onChange(uid, value, original);

  function actionButtons(action) {
    if (action === "clear" && hasValue()) {
      return [{ action, icon: X, title: "Clear value", onClick: clearValue }];
    }
    if (action === "pick" && kind === "reference") {
      return [{ action, icon: ChevronDown, title: "Choose a value", onClick: openLookup, expanded: lookupOpen }];
    }
    if (action === "pick" && kind === "datetime") {
      return [{ action, icon: Calendar, title: "Choose date and time", onClick: openDatePicker }];
    }
    if (action === "pick-icon" && kind === "string") {
      return [
        { action: "pick-color", icon: Palette, title: "Choose icon colors", onClick: () => setPickerMode("colors"), expanded: pickerMode === "colors" },
        { action, icon: Shapes, title: "Choose an icon", onClick: () => setPickerMode("icon"), expanded: pickerMode === "icon" },
      ];
    }
    return [];
  }

  function hasValue() {
    switch (kind) {
      case "reference": return selection.length > 0;
      case "file": return !!(changed ? current : value);
      case "bool": return current === "true";
      case "binary": return !!(changed ? current.text : current);
      default: return current !== "";
    }
  }

  function clearValue() {
    switch (kind) {
      case "reference": return chooseReference([]);
      case "file": return update(value ? "" : original);
      case "bool": return update("false");
      case "binary": return update(original ? { text: "", encoding: current.encoding } : original);
      default: return update("");
    }
  }

  function chooseReference(items) {
    setDraftSelection(items);
    update(multiple ? JSON.stringify(items.map(({ id }) => id)) : items[0]?.id || "");
    setLookupOpen(false);
  }

  function openLookup() {
    setLookupOpen(true);
  }

  function openDatePicker() {
    const field = inputRef.current;
    field.focus();
    try {
      field.showPicker?.();
    } catch {
      // Browsers that cannot open the picker programmatically can still edit the focused field.
    }
  }

  function chooseFile(event) {
    const file = event.target.files[0];
    if (file) update(file);
    event.target.value = "";
  }

  let editor;

  switch (kind) {
    case "binary":
      editor = <BinaryControl input={input} title={title} control={control} current={current} original={original}
        update={update} onError={setEncodingError} />;
      break;
    case "bool":
      editor = <input {...control} className="field-toggle" type="checkbox" role="switch" disabled={saving || readonly}
        checked={current === "true"} onChange={(event) => update(String(event.target.checked))} />;
      break;
    case "reference": {
      const item = selection[0];
      const referenceTitle = selection.map(({ title }) => title).join(", ");
      const icon = item?.icon ? <Icon src={item.icon} className="field-reference-icon" />
        : <span className="field-reference-icon" aria-hidden="true" />;
      editor = (
        <div className="field-reference">
          {item && (item.location ? (
            <PathLink className="field-reference-link" location={item.location} navigate={navigate}
              aria-label={"Open " + item.title} title={"Open " + item.title}>{icon}</PathLink>
          ) : icon)}
          {readonly ? (
            <input {...control} className="field-control" type="text" value={referenceTitle} title={referenceTitle || undefined} readOnly />
          ) : (
            <button {...control} className="field-control" type="button" onClick={openLookup}
              aria-label={[title, required && "required", referenceTitle].filter(Boolean).join(", ")} title={referenceTitle || undefined}
              aria-haspopup="dialog" aria-expanded={lookupOpen}>{referenceTitle}</button>
          )}
        </div>
      );
      break;
    }
    case "file":
      editor = readonly ? <input {...control} className="field-control" type="text" value={value || ""} readOnly /> : (
        <div className="file-control">
          <label className="file-picker">
            <input {...control} type="file" aria-required={required || undefined} onChange={chooseFile} />
            <span>Choose file</span>
          </label>
          {changed && <button type="button" className="field-tool" disabled={saving} onClick={() => update(original)}>Undo</button>}
          <span className="file-caption">{changed ? current === "" ? "Will remove file" : current.name : value || "No file"}</span>
        </div>
      );
      break;
    default:
      editor = multiline ? (
        <Textarea {...control} className={"field-control field-multiline" + (kind === "json" ? " field-code" : "")}
          value={current} readOnly={readonly} required={required && !readonly}
          onChange={(event) => update(event.target.value)} spellCheck={kind === "json" ? false : undefined} />
      ) : (
        <input {...control} className="field-control" type={kind === "datetime" ? "datetime-local" : "text"}
          step={kind === "datetime" ? 1 : undefined} inputMode={kind === "number" ? "decimal" : ["int", "id"].includes(kind) ? "numeric" : undefined}
          value={current} readOnly={readonly} required={required && !readonly} onChange={(event) => update(event.target.value)} />
      );
  }

  return (
    <div className={"field-row edit-row" + (changed ? " field-changed" : "") + (readonly ? " field-readonly" : "")}>
      <label className="field-name" htmlFor={id}>{title}{kind === "datetime" && <small> UTC</small>}
        {kind === "binary" && multiple && <small> JSON array</small>}
        {required && !readonly && <span aria-hidden="true"> *</span>}
      </label>
      {wrapped ? (
        <div className="field-with-actions">
          {iconValue && <IconPreview field={iconValue} />}
          {editor}
          {(unit || buttons.length > 0) && <div className="field-actions">
            {unit && <span className="field-unit" id={id + "-unit"} title={unit}><span>{unit}</span></span>}
            {buttons.map(({ action, icon: ButtonIcon, title, onClick, expanded }) => (
              <button key={action} className="field-action" type="button" data-action={action}
                title={title} aria-label={title} aria-controls={id} disabled={saving} onClick={onClick}
                aria-haspopup={expanded === undefined ? undefined : "dialog"} aria-expanded={expanded}>
                <ButtonIcon size="1em" className="field-action-icon" aria-hidden="true" />
              </button>
            ))}
          </div>}
        </div>
      ) : editor}
      {(error || description) && <div className={"field-help" + (error ? " field-error" : "")} id={id + "-help"}>{error || description}</div>}
      {lookupOpen && !readonly && <LookupDialog panel={panel} attribute={attributes.key} drafts={drafts} title={title} multiple={multiple} required={required} selected={selection}
        onSelect={chooseReference} onClose={() => setLookupOpen(false)} />}
      {pickerMode && picker && !saving && <IconPicker colors={pickerMode === "colors"} field={iconValue} maxLength={input.maxLength}
        onChange={update} onClose={() => setPickerMode("")} />}
    </div>
  );
}

function IconPicker({ colors, field, maxLength, onChange, onClose }) {
  const dialog = useRef(null);
  const heading = useId();
  const [browser, setBrowser] = useState(null);

  useLayoutEffect(() => {
    const element = dialog.current;
    element.showModal();
    return () => element.close();
  }, []);

  useEffect(() => {
    if (colors) return;
    import("./IconCatalog.jsx").then(setBrowser).catch(() => setBrowser({ error: true }));
  }, [colors]);

  return createPortal(
    <dialog ref={dialog} className={"lookup-dialog " + (colors ? "icon-colors" : "icon-picker")} aria-labelledby={heading}
      onCancel={(event) => { event.preventDefault(); onClose(); }}>
      <header className="lookup-header">
        <h2 id={heading}>{colors ? "Icon colors" : "Choose an icon"}</h2>
        <button className="panel-action" type="button" onClick={onClose} aria-label="Close">
          <X size={18} aria-hidden="true" />
        </button>
      </header>
      {colors && <IconColors field={field} maxLength={maxLength} onChange={onChange} onClose={onClose} />}
      {!colors && !browser && <div className="load-next" role="status">Loading icons…</div>}
      {browser?.error && <div className="load-next" role="alert">Could not load icons. Close and try again.</div>}
      {browser?.IconBrowser && <browser.IconBrowser field={field} maxLength={maxLength}
        onSelect={(value) => { onChange(field.replace(value)); onClose(); }} />}
    </dialog>,
    document.body,
  );
}

function ActionButton({ attributes, navigate, runAction }) {
  const { title, icon, location, action } = attributes;
  const content = <><Icon src={icon} className="action-icon" /><span>{title}</span></>;
  return location ? (
    <PathLink className="panel-action primary-action" location={location} navigate={navigate} title={title}>{content}</PathLink>
  ) : (
    <button type="button" className="panel-action" aria-label={title} title={title}
      disabled={action !== "refresh" && action !== "copy-link"} onClick={() => runAction(action)}>{content}</button>
  );
}

function AttributeGroup({ attributes, ...props }) {
  const { key, title, description, icon, items } = attributes;
  const storageKey = "mdd.editor.group:" + key;
  const id = useId();
  const selected = !!props.selectedLocation && items.some(({ attributes }) => attributes.location === props.selectedLocation);
  const invalid = items.some(({ attributes: { input, key } }) =>
    input && Object.hasOwn(props.fieldErrors, input.attrUID ?? key));
  const [expanded, setExpanded] = useState(() => {
    try {
      return localStorage.getItem(storageKey) === "open";
    } catch {
      return false;
    }
  });

  useLayoutEffect(() => {
    if (invalid) setExpanded(true);
  }, [invalid, props.fieldErrors]);

  useLayoutEffect(() => {
    if (selected) setExpanded(true);
  }, [selected]);

  function toggle() {
    setExpanded(!expanded);
    try {
      localStorage.setItem(storageKey, expanded ? "closed" : "open");
    } catch {
      // The group remains usable when browser storage is unavailable.
    }
  }

  return (
    <div className="attribute-group">
      <button type="button" className="data-row group-toggle" aria-expanded={expanded} aria-controls={id} onClick={toggle}>
        <Icon src={icon} className="row-icon" />
        <span className="row-copy">
          <span className="row-title">{title}</span>
          {description && <span className="row-description">{description}</span>}
        </span>
        <ChevronRight size={14} className="row-chevron" aria-hidden="true" />
      </button>
      <ul id={id} className="panel-list" aria-label={title} hidden={!expanded}>
        <Elements items={items} {...props} />
      </ul>
    </div>
  );
}

const components = { group: AttributeGroup, row: Row, field: Field, input: Input, button: ActionButton };

function Elements({ items, ...props }) {
  return items.map(({ type, attributes }) => {
    const Component = components[type];
    return Component ? <li key={attributes.key}><Component attributes={attributes} {...props} /></li> : null;
  });
}

export function Panel({ location, parentLocation, selectedLocation, active, navigate, revision, edit, onLoad, onChange, onSave, onDiscard, onDelete }) {
  const [panel, setPanel] = useState(null);
  const [error, setError] = useState("");
  const [pageError, setPageError] = useState("");
  const [loading, setLoading] = useState(true);
  const [loadingPage, setLoadingPage] = useState(false);
  const [message, setMessage] = useState("");
  const [version, setVersion] = useState(0);
  const [loadedRevision, setLoadedRevision] = useState(0);
  const title = panel?.title;
  const heading = useId();
  const formID = useId();
  const { drafts, fieldErrors, saving, savedRevision } = edit;
  const updating = saving || savedRevision > loadedRevision;
  const ListContainer = panel?.kind === "record" ? "form" : "div";
  const editing = ListContainer === "form" && (!!panel.createModel || drafts.size > 0);
  const showDelete = panel?.canDelete && !editing;
  const hasSelection = selectedLocation && (panel?.fields ?? panel?.items)?.some(({ attributes }) => attributes.location === selectedLocation);
  const scroll = useRef(null);
  const header = useRef(null);
  const footer = useRef(null);
  const sentinel = useRef(null);
  const pageController = useRef(null);
  const feedbackTimer = useRef(null);

  useEffect(() => {
    if (active) document.title = title || "MDD Editor";
  }, [active, title]);

  useEffect(() => {
    const controller = new AbortController();
    fetchPanel(location, "", controller.signal).then((next) => {
      if (controller.signal.aborted) return;
      setPanel(next);
      onLoad?.(next);
      setLoadedRevision(revision);
      setError("");
      setLoading(false);
    }).catch((failure) => {
      if (controller.signal.aborted) return;
      setError(failure.message);
      setLoading(false);
    });
    return () => {
      controller.abort();
      pageController.current?.abort();
    };
  }, [location, version, revision, onLoad]);

  useEffect(() => () => clearTimeout(feedbackTimer.current), []);

  function loadNext() {
    if (!panel?.nextCursor || pageController.current || loading) return;
    const controller = new AbortController();
    pageController.current = controller;
    setLoadingPage(true);
    setPageError("");
    fetchPanel(location, panel.nextCursor, controller.signal).then((next) => {
      if (controller.signal.aborted) return;
      setPanel((previous) => ({
        ...previous,
        items: [...previous.items, ...next.items],
        nextCursor: next.nextCursor,
      }));
    }).catch((failure) => {
      if (!controller.signal.aborted) setPageError(failure.message);
    }).finally(() => {
      if (pageController.current !== controller) return;
      pageController.current = null;
      setLoadingPage(false);
    });
  }

  useEffect(() => {
    if (!sentinel.current || !panel?.nextCursor || pageError || loading || loadingPage) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) loadNext();
    }, { root: scroll.current, rootMargin: "0px 0px 64px" });
    observer.observe(sentinel.current);
    return () => observer.disconnect();
  }, [panel, pageError, loading, loadingPage, active]);

  useLayoutEffect(() => {
    if (!hasSelection || !scroll.current?.clientHeight) return;
    const selected = scroll.current.querySelector(".is-selected");
    if (!selected) return;
    const top = header.current.getBoundingClientRect().bottom;
    const toolbar = footer.current.getBoundingClientRect();
    const bottom = toolbar.height ? toolbar.top : scroll.current.getBoundingClientRect().bottom;
    const row = selected.getBoundingClientRect();
    if (row.bottom > bottom) {
      scroll.current.scrollTop += row.bottom - bottom + 10;
    } else if (row.top < top) {
      scroll.current.scrollTop -= top - row.top + 10;
    }
  }, [hasSelection, selectedLocation, active]);

  function refresh() {
    pageController.current?.abort();
    pageController.current = null;
    setLoadingPage(false);
    setLoading(true);
    setError("");
    setPageError("");
    setPanel(null);
    setVersion((previous) => previous + 1);
  }

  async function runAction(action) {
    if (action === "refresh") {
      refresh();
    } else if (action === "copy-link") {
      clearTimeout(feedbackTimer.current);
      try {
        await navigator.clipboard.writeText(new URL(location, window.location.origin).href);
        setMessage("Link copied");
      } catch {
        setMessage("Could not copy link");
      }
      feedbackTimer.current = setTimeout(() => setMessage(""), 2600);
    }
  }

  function submit(event) {
    event.preventDefault();
    if (!updating && editing) onSave(panel);
  }

  return (
    <ResizablePanel ref={scroll} location={location} active={active} heading={heading}>
      {location === "/" && <Favicon src={panel?.icon} />}
      <header ref={header} className="panel-header">
        {parentLocation && (
          <PathLink location={parentLocation} navigate={navigate} close className="panel-back" aria-label="Back">
            <ArrowLeft size="1em" aria-hidden="true" />
          </PathLink>
        )}
        <div className="panel-identity">
          <Icon src={panel?.icon || "layers"} className="panel-icon" />
          <div className="panel-copy">
            <h2 id={heading} title={title}>{title || (error ? "Panel unavailable" : "Loading…")}</h2>
            {(panel?.description || error) && <p title={panel?.description}>{panel?.description || location}</p>}
          </div>
        </div>
      </header>

      <div className="panel-body" aria-busy={loading || loadingPage}>
        {(panel?.items.length > 0 || panel?.createModel) && (
          <ListContainer {...(ListContainer === "form" && { id: formID, onSubmit: submit, method: "post", encType: "multipart/form-data", noValidate: true })}>
            <ul className="panel-list" aria-label={listLabels[panel.kind]}>
              <Elements panel={panel} items={panel.items} selectedLocation={selectedLocation} navigate={navigate}
                drafts={drafts} fieldErrors={fieldErrors} saving={updating} onChange={onChange} />
            </ul>
          </ListContainer>
        )}
        {loading && <div className="panel-state" role="status"><LoaderCircle className="spinner" size={20} />Loading panel…</div>}
        {error && (
          <div className="panel-state" role="alert">
            <SearchX size={22} aria-hidden="true" /><span>{error}</span>
            <button className="panel-action" type="button" onClick={refresh}>Try again</button>
          </div>
        )}
        {panel && !panel.createModel && panel.items.length === 0 && (
          <div className="panel-state"><Layers size={22} aria-hidden="true" />This panel has no items</div>
        )}
        {panel?.nextCursor && (
          <div className="load-next" ref={sentinel}>
            {pageError && <span role="alert">{pageError}</span>}
            <button className="panel-action" type="button" onClick={loadNext} disabled={loadingPage}>
              {loadingPage ? "Loading more…" : pageError ? "Try again" : "Load more"}
            </button>
          </div>
        )}
      </div>

      <footer ref={footer} className="panel-footer">
        {(showDelete || panel?.actions.length > 0) && (
          <ul className="panel-actions" aria-label="Panel actions">
            {showDelete && (
              <li>
                <button className="panel-action panel-shortcut panel-delete" type="button" disabled={updating}
                  onClick={() => onDelete(panel)} aria-label="Delete record" title="Delete record" aria-haspopup="dialog">
                  <Trash2 size="1em" aria-hidden="true" />
                </button>
              </li>
            )}
            <Elements items={panel.actions} navigate={navigate} runAction={runAction} />
          </ul>
        )}
        {panel?.createPath && (
          <PathLink className="panel-action panel-shortcut panel-add" location={panel.createPath} navigate={navigate}
            aria-label="Add" title="Add" aria-current={panel.createPath === selectedLocation ? "page" : undefined}>
            <Plus size="1em" aria-hidden="true" />
          </PathLink>
        )}
        {editing && (
          <div className="panel-edit-actions">
            <button className="panel-action panel-shortcut" type="button" disabled={updating}
              onClick={() => onDiscard(panel)} aria-label={panel.createModel ? "Cancel" : "Discard changes"} title={panel.createModel ? "Cancel" : "Discard changes"}>
              <X size="1em" aria-hidden="true" />
            </button>
            <button className="panel-action panel-shortcut panel-save" type="submit" form={formID} disabled={updating}
              aria-label={saving ? "Saving changes" : "Save changes"} title={saving ? "Saving changes" : "Save changes"}>
              {saving ? <LoaderCircle className="spinner" size="1em" aria-hidden="true" /> : <Check size="1em" aria-hidden="true" />}
            </button>
          </div>
        )}
        {edit.error && <p className="panel-save-error" role="alert">{edit.error}</p>}
        <div className="panel-message" role="status">
          {message && <><Check size={14} aria-hidden="true" />{message}</>}
        </div>
      </footer>
    </ResizablePanel>
  );
}

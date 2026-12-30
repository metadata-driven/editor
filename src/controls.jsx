import React, { useId, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import { binaryView, convertBinary, decodeBytes, encodings, preferredEncoding } from "./binary.js";

function fitTextarea(field) {
  const { style, scrollTop } = field;
  style.height = "0px";
  style.overflowY = "hidden";
  const height = field.scrollHeight + field.offsetHeight - field.clientHeight;
  style.height = height + "px";
  style.overflowY = "";
  field.scrollTop = scrollTop;
}

export function Textarea({ ref, value, ...props }) {
  useLayoutEffect(() => fitTextarea(ref.current), [ref, value]);

  useLayoutEffect(() => {
    const field = ref.current;
    let width = field.offsetWidth;
    const observer = new ResizeObserver(() => {
      if (field.offsetWidth === width) return;
      width = field.offsetWidth;
      fitTextarea(field);
    });
    observer.observe(field);
    return () => observer.disconnect();
  }, [ref]);

  return <textarea {...props} ref={ref} rows={1} value={value} />;
}

export function BinaryControl({ input, title, control, current, original, update, onError }) {
  const { multiple, readonly, attributePath } = input;
  const key = "mdd.editor.encoding:" + attributePath;
  const [preferred, setPreferred] = useState(() => preferredEncoding(key));
  const menuID = useId();
  const fileInput = useRef(null);
  const [reading, setReading] = useState(false);
  const initial = useMemo(() => binaryView(original, preferred, multiple), [original, preferred, multiple]);
  const { text, encoding = initial.encoding } = current === original ? initial : current;

  function edit(value) {
    onError("");
    const base = value.encoding === initial.encoding ? initial : binaryView(original, value.encoding, multiple);
    update(base.encoding === value.encoding && base.text === value.text ? original : value);
  }

  async function upload(event) {
    const file = event.target.files[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > 32 * 1024 * 1024) return onError("Choose a file under 32 MiB.");
    setReading(true);
    try {
      const hex = new Uint8Array(await file.arrayBuffer()).toHex();
      if (fileInput.current) edit({ ...binaryView(hex, encoding, false), file });
    } catch {
      onError("The file could not be read.");
    } finally {
      setReading(false);
    }
  }

  function select(next) {
    onError("");
    if (next === "upload") return fileInput.current.click();
    try {
      if (next === "download") {
        const bytes = decodeBytes(text, encoding);
        const link = document.createElement("a");
        link.href = URL.createObjectURL(new Blob([bytes], { type: "application/octet-stream" }));
        link.download = attributePath + ".bin";
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
        return;
      }
      const converted = convertBinary(text, encoding, next, multiple);
      if (current !== original) edit({ ...current, text: converted, encoding: next });
      setPreferred(next);
    } catch (error) {
      onError(error.message);
      return;
    }
    try {
      localStorage.setItem(key, next);
    } catch {
      // The selected encoding still applies to this field.
    }
  }

  return (
    <>
      <Textarea {...control} className="field-control field-multiline field-code"
        value={text} readOnly={readonly || reading} required={input.required && !readonly}
        placeholder={multiple && !readonly ? '["…", "…"]' : undefined}
        autoCapitalize="none" autoCorrect="off" spellCheck={false}
        onChange={(event) => edit({ encoding, text: event.target.value })} />
      <div className="field-actions">
        <button type="button" className="field-action encoding-picker" popoverTarget={menuID}
          aria-label={title + " encoding: " + encoding} disabled={control.disabled || reading}>
          {encoding}<ChevronDown size={12} aria-hidden="true" />
        </button>
        <div id={menuID} popover="auto" className="encoding-menu">
          {encodings.map((name) => (
            <button key={name} type="button" popoverTarget={menuID} popoverTargetAction="hide"
              aria-pressed={name === encoding} onClick={() => select(name)}>{name}</button>
          ))}
          {!multiple && !readonly && <button type="button" popoverTarget={menuID} popoverTargetAction="hide"
            onClick={() => select("upload")}>Upload file…</button>}
          {!multiple && <button type="button" popoverTarget={menuID} popoverTargetAction="hide"
            disabled={!text} onClick={() => select("download")}>Download file…</button>}
        </div>
        {!multiple && !readonly && <input ref={fileInput} hidden type="file" onChange={upload} />}
      </div>
    </>
  );
}

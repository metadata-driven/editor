import { binaryHex } from "./binary.js";
import { useRef, useState } from "react";

export const emptyEdit = { drafts: new Map(), fieldErrors: {}, error: "", saving: false, savedRevision: 0 };

export function usePanelEdits() {
  const [edits, setEdits] = useState({});
  const [revision, setRevision] = useState(0);
  const [deleting, setDeleting] = useState(false);
  const nextRevision = useRef(0);
  const inFlight = useRef(new Set());

  function update(path, change) {
    setEdits((previous) => ({ ...previous, [path]: change(previous[path] || emptyEdit) }));
  }

  function changeField(path, uid, value, original) {
    if (inFlight.current.has(path)) return;
    update(path, (edit) => {
      const drafts = new Map(edit.drafts);
      if (value === original) drafts.delete(uid);
      else drafts.set(uid, value);
      const fieldErrors = { ...edit.fieldErrors };
      delete fieldErrors[uid];
      return { ...edit, drafts, fieldErrors, error: "" };
    });
  }

  function discard(paths) {
    const removable = paths.filter((path) => !inFlight.current.has(path));
    if (!removable.length) return;
    setEdits((previous) => {
      const next = { ...previous };
      for (const path of removable) delete next[path];
      return next;
    });
  }

  function save(panel) {
    const { path, createModel } = panel;
    if (inFlight.current.has(path)) return;
    const changes = edits[path]?.drafts;
    const drafts = new Map();
    const fieldErrors = {};
    for (const { attributes: { key, input } } of panel.fields) {
      if (!input || input.readonly) continue;
      const uid = input.attrUID ?? key;
      if (changes?.has(uid)) {
        const value = changes.get(uid);
        try {
          drafts.set(uid, input.kind === "binary" ? value.file ?? binaryHex(value, input.multiple) : value);
        } catch (error) {
          fieldErrors[uid] = error.message;
        }
      } else if (createModel && input.kind === "bool" && !input.value) drafts.set(uid, "false");
    }
    if (Object.keys(fieldErrors).length) {
      update(path, (edit) => ({ ...edit, fieldErrors, error: "Correct the highlighted fields and try again." }));
      return;
    }
    if (!createModel && !drafts.size) return;
    inFlight.current.add(path);
    return saveDrafts(path, drafts, createModel);
  }

  async function saveDrafts(path, drafts, createModel) {
    update(path, (edit) => ({ ...edit, saving: true, fieldErrors: {}, error: "" }));
    try {
      const form = new FormData();
      for (const [uid, value] of drafts) form.append(uid, value);
      const url = createModel
        ? "/api/records?" + new URLSearchParams({ model: createModel })
        : "/api/attributes?" + new URLSearchParams({ path });
      const response = await fetch(url, { method: "POST", body: form });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        update(path, (edit) => ({ ...edit, fieldErrors: result.fields || {} }));
        throw new Error(result.message || "The changes could not be saved.");
      }
      const savedRevision = ++nextRevision.current;
      update(path, () => ({ ...emptyEdit, savedRevision }));
      setRevision(savedRevision);
      return result.location;
    } catch (failure) {
      update(path, (edit) => ({ ...edit, error: failure.message, saving: false }));
      return false;
    } finally {
      inFlight.current.delete(path);
    }
  }

  async function deleteRecord(path) {
    if (deleting || inFlight.current.has(path)) return false;
    inFlight.current.add(path);
    setDeleting(true);
    try {
      const response = await fetch("/api/records?" + new URLSearchParams({ path }), { method: "DELETE" });
      if (!response.ok) {
        const { message } = await response.json().catch(() => ({}));
        throw new Error(message || "The record could not be deleted.");
      }
      setRevision(++nextRevision.current);
      return true;
    } catch (failure) {
      update(path, (edit) => ({ ...edit, error: failure.message }));
      return false;
    } finally {
      inFlight.current.delete(path);
      setDeleting(false);
    }
  }

  return { edits, revision, changeField, discard, save, deleting, deleteRecord };
}

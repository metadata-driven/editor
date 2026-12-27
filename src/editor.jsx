import React, { useEffect, useEffectEvent, useId, useLayoutEffect, useRef, useState } from "react";
import { Panel } from "./components.jsx";
import { emptyEdit, usePanelEdits } from "./edits.js";

function currentPath() {
  const pathname = window.location.pathname;
  return pathname.endsWith("/") ? pathname : pathname + "/";
}

function panelPaths(pathname) {
  const paths = ["/"];
  for (const segment of pathname.split("/").filter(Boolean)) {
    paths.push(paths.at(-1) + segment + "/");
  }
  return paths;
}

function ConfirmDialog({ record, hasDrafts, saving, deleting, onStay, onConfirm }) {
  const dialog = useRef(null);
  const keepEditing = useRef(null);
  const title = useId();
  const description = useId();

  useLayoutEffect(() => {
    const element = dialog.current;
    element.showModal();
    keepEditing.current.focus();
    return () => element.close();
  }, []);

  return (
    <dialog ref={dialog} className="confirm-dialog" aria-labelledby={title} aria-describedby={description}
      onCancel={(event) => { event.preventDefault(); if (!deleting) onStay(); }}>
      <h2 id={title}>{record ? "Delete record?" : "Unsaved changes"}</h2>
      <p id={description}>
        {record ? <>“{record.title}” will be permanently deleted.
          {hasDrafts && " Unsaved changes in the panels that close will also be lost."}</>
          : "If you leave now, your changes will be lost."}
      </p>
      <div className="dialog-actions">
        <button className={record ? "panel-action delete-action" : "panel-action primary-action discard-action"}
          type="button" disabled={saving || deleting} onClick={onConfirm}>
          {record ? deleting ? "Deleting…" : "Delete" : "Discard changes"}
        </button>
        <button ref={keepEditing} className="panel-action confirm-action" type="button" disabled={deleting} onClick={onStay}>
          {record ? "Cancel" : "Keep editing"}
        </button>
      </div>
    </dialog>
  );
}

export function Editor() {
  const [entry, setEntry] = useState(() => ({ path: currentPath(), index: history.state?.editorIndex ?? 0 }));
  const [pending, setPending] = useState(null);
  const [rootPanel, setRootPanel] = useState(null);
  const workspace = useRef(null);
  const { edits, revision, changeField, discard, save, deleting, deleteRecord } = usePanelEdits();
  const paths = panelPaths(entry.path);
  const hasDrafts = deleting || paths.some((path) => edits[path]?.drafts.size || edits[path]?.saving);

  const syncHistory = useEffectEvent((event) => {
    const index = event.state?.editorIndex ?? entry.index;
    if (deleting) {
      if (index !== entry.index) history.go(entry.index - index);
      return;
    }
    requestNavigation({ path: currentPath(), index });
  });

  useEffect(() => {
    history.replaceState({ ...history.state, editorIndex: history.state?.editorIndex ?? 0 }, "",
      currentPath() + location.search + location.hash);
    const onPopState = (event) => syncHistory(event);
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, []);

  useEffect(() => {
    if (!hasDrafts) return;
    function warnBeforeUnload(event) {
      event.preventDefault();
      event.returnValue = true;
    }
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [hasDrafts]);

  useLayoutEffect(() => {
    const scroll = workspace.current;
    scroll.style.removeProperty("--resize-scroll");
    scroll.scrollLeft = scroll.scrollWidth;
  }, [entry.path]);

  function completeNavigation(target, closingPaths) {
    setPending(null);
    discard(closingPaths);
    if (target.index !== undefined) {
      setEntry({ path: target.path, index: target.index });
      return;
    }

    const index = target.replace ? entry.index : entry.index + 1;
    const state = { editorIndex: index, fromPath: target.replace ? target.fromPath : entry.path };
    if (target.replace) history.replaceState(state, "", target.path);
    else history.pushState(state, "", target.path);
    setEntry({ path: target.path, index });
  }

  function requestNavigation(target, recordToDelete) {
    const remaining = new Set(panelPaths(target.path));
    const closingPaths = paths.filter((path) => !remaining.has(path));
    if (recordToDelete || closingPaths.some((path) => edits[path]?.drafts.size || edits[path]?.saving)) {
      setPending({ target, closingPaths, recordToDelete });
    } else {
      completeNavigation(target, closingPaths);
    }
  }

  async function confirmNavigation() {
    const { target, closingPaths, recordToDelete } = pending;
    if (recordToDelete && !await deleteRecord(recordToDelete.path)) {
      setPending(null);
      return;
    }
    completeNavigation(target, closingPaths);
  }

  function navigate(path, close = false) {
    if (path === entry.path) return;
    if (close && entry.index > 0 && history.state?.fromPath === path) {
      history.back();
      return;
    }
    requestNavigation({ path, replace: close });
  }

  async function savePanel(panel) {
    const location = await save(panel);
    if (location) {
      completeNavigation({ path: location, replace: true, fromPath: history.state?.fromPath }, [panel.path]);
    }
  }

  function discardPanel(panel, parentPath) {
    discard([panel.path]);
    if (panel.createModel) {
      if (entry.index > 0 && history.state?.fromPath === parentPath) history.back();
      else completeNavigation({ path: parentPath, replace: true }, []);
    }
  }

  function stay(navigation) {
    setPending(null);
    const index = navigation.target.index;
    if (index !== undefined && index !== entry.index) history.go(entry.index - index);
  }

  return (
    <div className="editor-shell">
      <main className="workspace" ref={workspace} aria-label="Data panels">
        {paths.map((path, index) => (
          <Panel
            key={path}
            location={path}
            parentLocation={paths[index - 1]}
            selectedLocation={paths[index + 1]}
            active={path === entry.path}
            navigate={navigate}
            revision={revision}
            onLoad={index === 0 ? setRootPanel : undefined}
            edit={edits[path] || emptyEdit}
            onChange={(uid, value, original) => changeField(path, uid, value, original)}
            onSave={savePanel}
            onDiscard={(panel) => discardPanel(panel, paths[index - 1])}
            onDelete={(panel) => requestNavigation({ path: paths[index - 1], replace: true }, panel)}
          />
        ))}
        {paths.length === 1 && rootPanel && (
          <div className="workspace-empty">
            <h2>{rootPanel.title}</h2>
            {rootPanel.intro && <p>{rootPanel.intro}</p>}
          </div>
        )}
      </main>

      {pending && (
        <ConfirmDialog record={pending.recordToDelete} deleting={deleting}
          hasDrafts={pending.closingPaths.some((path) => edits[path]?.drafts.size)}
          saving={pending.closingPaths.some((path) => edits[path]?.saving)}
          onStay={() => stay(pending)}
          onConfirm={confirmNavigation} />
      )}
    </div>
  );
}

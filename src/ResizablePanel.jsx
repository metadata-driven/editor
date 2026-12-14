import React, { useId, useRef, useState } from "react";

const minWidth = 12;
const maxWidth = 60;

function widthKey(location) {
  // Record IDs and "new" occupy every other segment after the model name.
  const parts = location.split("/").filter(Boolean);
  return "mdd.editor.width:/" + parts.map((part, index) => index % 2 ? ":id" : part).join("/");
}

function readWidth(key, fallback) {
  try {
    const width = Number(localStorage.getItem(key));
    return width >= minWidth && width <= maxWidth ? width : fallback;
  } catch {
    return fallback;
  }
}

export function ResizablePanel({ location, active, heading, ref, children }) {
  const id = useId();
  const key = widthKey(location);
  const defaultWidth = location === "/" ? 13 : 17;
  const [width, setWidth] = useState(() => readWidth(key, defaultWidth));
  const drag = useRef(null);
  const didDrag = useRef(false);

  function saveWidth(value) {
    setWidth(value);
    try {
      if (value === defaultWidth) localStorage.removeItem(key);
      else localStorage.setItem(key, String(value));
    } catch {
      // Resizing still works when the browser blocks storage.
    }
  }

  function startResize(event) {
    if (!event.isPrimary || event.button !== 0 || drag.current) return;
    const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
    const panel = ref.current;
    const inset = parseFloat(getComputedStyle(panel).paddingInlineStart);
    const start = (panel.getBoundingClientRect().width - inset) / rem;
    const workspace = panel.parentElement;
    workspace.style.setProperty("--resize-scroll", workspace.scrollLeft + "px");
    drag.current = { pointer: event.pointerId, x: event.clientX, rem, start, width };
    didDrag.current = false;
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function resize(event) {
    const current = drag.current;
    if (current?.pointer !== event.pointerId) return;
    const delta = (event.clientX - current.x) / current.rem;
    if (!didDrag.current && delta === 0) return;
    didDrag.current = true;
    current.width = Math.min(maxWidth, Math.max(minWidth, current.start + delta));
    setWidth(current.width);
  }

  function finishResize(event) {
    const current = drag.current;
    if (current?.pointer !== event.pointerId) return;
    drag.current = null;
    // Keep the last displayed width even if capture ends before pointerup.
    if (didDrag.current) saveWidth(current.width);
  }

  function resetWidth() {
    if (!didDrag.current) saveWidth(defaultWidth);
  }

  function resizeByKey(event) {
    if (event.key === "ArrowLeft") saveWidth(Math.max(minWidth, width - 1));
    else if (event.key === "ArrowRight") saveWidth(Math.min(maxWidth, width + 1));
    else if (event.key === "Home") saveWidth(minWidth);
    else if (event.key === "End") saveWidth(maxWidth);
    else if (event.key === "Enter") saveWidth(defaultWidth);
    else return;
    event.preventDefault();
  }

  return (
    <>
      <section ref={ref} id={id} className={"panel" + (active ? " panel-active" : "")}
        aria-labelledby={heading} style={{ "--panel-width": width + "rem" }}>
        {children}
      </section>
      <div className="panel-divider" role="separator" tabIndex={0} aria-orientation="vertical"
        aria-controls={id} aria-labelledby={heading} aria-valuemin={minWidth} aria-valuemax={maxWidth}
        aria-valuenow={width} aria-valuetext={Math.round(width * 100) / 100 + " rem"}
        title="Drag to resize. Double-click to reset."
        onPointerDown={startResize} onPointerMove={resize} onPointerUp={finishResize}
        onPointerCancel={finishResize} onLostPointerCapture={finishResize}
        onDoubleClick={resetWidth} onKeyDown={resizeByKey} />
    </>
  );
}

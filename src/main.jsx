import React from "react";
import { createRoot } from "react-dom/client";
import { Editor } from "./editor.jsx";
import "./style.css";

const root = createRoot(document.getElementById("root"));
if (location.pathname === "/" && new URLSearchParams(location.search).has("icons")) {
  const { IconCatalog } = await import("./IconCatalog.jsx");
  root.render(<IconCatalog />);
} else {
  root.render(<Editor />);
}

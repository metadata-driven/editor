import React, { lazy, Suspense } from "react";
import { Icon as LucideIcon } from "lucide-react";
import { aliases, packs, common } from "./generated/catalog.json";

const loaders = import.meta.glob("./generated/icons-*.json", { import: "default" });
const glyphs = new Map();
for (const [file, names] of Object.entries(packs)) {
  const Pack = lazy(async () => {
    try {
      const data = await loaders[`./generated/${file}`]();
      return { default: ({ name, ...props }) => <Vector name={name} data={data[name]} {...props} /> };
    } catch (error) {
      // A missing asset must not unmount the editor and discard unsaved changes.
      console.error("Could not load icon pack", file, error);
      return { default: () => null };
    }
  });
  for (const name of names) glyphs.set(name, Pack);
}

export const iconNames = [...Object.keys(common), ...glyphs.keys()];

export function iconName(text) {
  if (Object.hasOwn(common, text) || glyphs.has(text)) return text;
  if (Object.hasOwn(aliases, text)) return aliases[text];
  return "";
}

export function Glyph({ name, ...props }) {
  if (Object.hasOwn(common, name)) return <Vector name={name} data={common[name]} {...props} />;
  const Pack = glyphs.get(name);
  return (
    <Suspense fallback={null}>
      <Pack name={name} {...props} />
    </Suspense>
  );
}

function Vector({ name, data, ...props }) {
  if (name.startsWith("fa-")) {
    const [viewBox, path] = data;
    return (
      <svg viewBox={viewBox} width="1em" height="1em" fill="currentColor" {...props}>
        <path d={path} />
      </svg>
    );
  }
  return <LucideIcon icon={{ name, node: data }} size="1em" strokeWidth={1.75} {...props} />;
}

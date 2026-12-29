import { mkdirSync, readdirSync, unlinkSync, writeFileSync } from "node:fs";
import { dynamicIconImports } from "lucide-react/dynamic";
import fontAwesome from "@fortawesome/fontawesome-free/metadata/icon-families.json" with { type: "json" };
import emoji from "emojibase-data/en/compact.json" with { type: "json" };
import russian from "emojibase-data/ru/compact.json" with { type: "json" };
import messages from "emojibase-data/en/messages.json" with { type: "json" };

// Keep the index and common icons in the main bundle. Load the other SVGs in packs.
const directory = "src/generated";
const packs = {};
const aliases = { refresh: "refresh-cw" };
mkdirSync(directory, { recursive: true });
for (const file of readdirSync(directory)) {
  if (/^icons-[a-z]+-\d+\.json$/.test(file)) unlinkSync(`${directory}/${file}`);
}

const lucide = {};
for (const [name, load] of Object.entries(dynamicIconImports)) {
  const { __iconData: icon } = await load();
  if (name !== icon.name) aliases[name] = icon.name;
  else lucide[name] = icon.node;
}

// These icons appear in the editor's own controls and common model lists.
const common = {};
for (const name of [
  "database", "table", "list", "layers", "user", "users", "globe", "calendar", "clock",
  "arrow-left", "arrow-up-right", "check", "chevron-down", "plus", "refresh-cw", "shapes", "x",
]) {
  common[name] = lucide[name];
  delete lucide[name];
}
writePacks("lucide", lucide);

for (const style of ["solid", "regular", "brands"]) {
  const icons = {};
  for (const [name, family] of Object.entries(fontAwesome)) {
    const svg = family.svgs.classic[style];
    if (svg) icons[`fa-${style}:${name}`] = [svg.viewBox.join(" "), svg.path];
  }
  writePacks(style, icons);
}

writeFileSync(`${directory}/catalog.json`, JSON.stringify({ packs, aliases, common }));
writeEmoji();

function writeEmoji() {
  const groups = messages.groups.filter(({ key }) => key !== "component");
  const translations = new Map(russian.map((item) => [item.hexcode, item]));
  const items = emoji.filter((item) => groups.some(({ order }) => order === item.group))
    .sort((a, b) => a.order - b.order)
    .map(({ unicode, label, tags, group, hexcode }) => {
      const ru = translations.get(hexcode);
      const keywords = [tags?.join(" "), ru?.label, ru?.tags?.join(" ")].join(" ").toLowerCase();
      return { value: unicode, name: label, category: group, keywords };
    });
  writeFileSync(`${directory}/emoji.json`, JSON.stringify({ groups, items }));
}

function writePacks(family, icons) {
  let pack = {};
  let size = 0;
  let index = 0;
  for (const [name, icon] of Object.entries(icons)) {
    pack[name] = icon;
    size += JSON.stringify(icon).length;
    if (size >= 100000) {
      save();
      pack = {};
      size = 0;
    }
  }
  if (size) save();

  function save() {
    const file = `icons-${family}-${index++}.json`;
    packs[file] = Object.keys(pack);
    writeFileSync(`${directory}/${file}`, JSON.stringify(pack));
  }
}

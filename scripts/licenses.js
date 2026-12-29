import { readFileSync, writeFileSync } from "node:fs";

const licenses = [
  "react/LICENSE",
  "react-dom/LICENSE",
  "scheduler/LICENSE",
  "lucide-react/LICENSE",
  "emojibase-data/LICENSE",
  "@fortawesome/fontawesome-free/LICENSE.txt",
];

const notices = licenses.map((path) => {
  const name = path.slice(0, path.lastIndexOf("/"));
  return name + "\n\n" + readFileSync("node_modules/" + path, "utf8").trim();
});

writeFileSync("dist/assets/licenses.txt", notices.join("\n\n") + "\n");

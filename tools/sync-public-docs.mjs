/* Sync the public learner site into docs/ for GitHub Pages.
 * The case builder is intentionally excluded from the published folder. */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const outDir = path.join(root, "docs");

const baseFiles = [
  ".nojekyll",
  "404.html",
  "index.html",
  "simulation.html",
  "library.html",
  "styles.css",
  "case-schema.js",
  "case-store.js",
  "progress-store.js",
  "scoring.js",
  "app.js",
  "library.js",
  "cases/case-bundle.js",
  "cases/manifest.json"
];

const manifest = JSON.parse(fs.readFileSync(path.join(root, "cases", "manifest.json"), "utf8"));
const caseFiles = (manifest.cases || []).map(function (entry) {
  if (!entry || typeof entry.file !== "string" || !entry.file) {
    throw new Error("Manifest entry is missing a case file.");
  }
  return path.join("cases", entry.file).split(path.sep).join("/");
});
const files = baseFiles.concat(caseFiles);

// Rebuild docs/cases from scratch so removed cases do not linger on the site.
fs.rmSync(path.join(outDir, "cases"), { recursive: true, force: true });
for (const relative of files) {
  if (relative === "builder.html" || relative === "builder.js") {
    throw new Error("The builder must not be copied to docs/: " + relative);
  }
  const source = path.join(root, relative);
  const destination = path.join(outDir, relative);
  if (!fs.existsSync(source)) {
    throw new Error("Missing public file: " + relative);
  }
  fs.mkdirSync(path.dirname(destination), { recursive: true });
  fs.copyFileSync(source, destination);
}

console.log("Synced " + files.length + " public files to docs/ (builder excluded).");

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.dirname(fileURLToPath(import.meta.url));
const srcDir = path.join(root, "src");
const distDir = path.join(root, "dist");
fs.mkdirSync(distDir, { recursive: true });

let html = fs.readFileSync(path.join(srcDir, "index.html"), "utf8");
const css = fs.readFileSync(path.join(srcDir, "styles.css"), "utf8");
const jsFiles = ["cmk-engine.js", "presets.js", "canvas-renderer.js", "studio3d.js", "drawing2d.js", "app.js"];
const bundledJs = jsFiles
  .map(f => `// === ${f} ===\n` + fs.readFileSync(path.join(srcDir, f), "utf8"))
  .join("\n\n");

// Inline CSS and JS into a single portable zero-dependency HTML file
html = html.replace(
  /<link\s+rel="stylesheet"\s+href="styles\.css"\s*\/?>/,
  () => `<style>\n${css}\n  </style>`
);

html = html.replace(
  /<script\s+src="cmk-engine\.js"><\/script>\s*<script\s+src="presets\.js"><\/script>\s*<script\s+src="canvas-renderer\.js"><\/script>\s*<script\s+src="studio3d\.js"><\/script>\s*<script\s+src="drawing2d\.js"><\/script>\s*<script\s+src="app\.js"><\/script>/,
  () => `<script>\n${bundledJs}\n  </script>`
);

const outPath = path.join(distDir, "CorpusStudio.html");
const rootIndexPath = path.join(root, "index.html");
fs.writeFileSync(outPath, html, "utf8");
fs.writeFileSync(rootIndexPath, html, "utf8");
console.log(`Built standalone app: ${outPath} & ${rootIndexPath} (${(html.length / 1024).toFixed(1)} KB)`);

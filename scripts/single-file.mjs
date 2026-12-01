// Inlines the built JS and CSS into one self-contained HTML file for offline play:
// dist/chaos-pendulum.html. Run with `npm run build:single`.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const dist = "dist";
let html = readFileSync(join(dist, "index.html"), "utf8");
html = html.replace(/<script type="module" crossorigin src="\/?([^"]+)"><\/script>/, (_, src) => {
  const js = readFileSync(join(dist, src), "utf8").replace(/<\/script/gi, "<\/script");
  return `<script type="module">${js}</script>`;
});
html = html.replace(/<link rel="stylesheet" crossorigin href="\/?([^"]+)">/, (_, href) => {
  return `<style>${readFileSync(join(dist, href), "utf8")}</style>`;
});
if (/src="\/assets|href="\/assets/.test(html)) throw new Error("An asset was not inlined");
writeFileSync(join(dist, "chaos-pendulum.html"), html);
console.log(`dist/chaos-pendulum.html  ${(html.length / 1024).toFixed(1)} kB`);

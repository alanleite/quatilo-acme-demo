// Builds the production page and the demo into dist/ for inspection, and
// refuses a production page that carries demo data (test/build.test.ts
// checks the same in the suite).
import { mkdirSync } from "node:fs";
import { type Bundle, buildPage, linkedPage } from "../src/adapters/bundle.ts";
import { demoStandalone } from "../src/demo/main.ts";

const out = new URL("../dist/", import.meta.url).pathname;
mkdirSync(out, { recursive: true });

const page = await buildPage();
const demo = await buildPage(
  new URL("../src/demo/page.tsx", import.meta.url).pathname,
);
for (const [name, built] of [
  ["page", page],
  ["demo", demo],
] as const)
  if (Array.isArray(built)) {
    console.error(`${name} did not build:\n${built.join("\n")}`);
    process.exit(1);
  }
const prod = page as Bundle;
if (
  [
    "Live delivery tracking page",
    "Reorder reminders for everyday items",
    "Delivery date on product pages",
  ].some((m) => prod.js.includes(m))
) {
  console.error("the production page carries demo data");
  process.exit(1);
}
await Bun.write(`${out}index.html`, linkedPage(prod));
await Bun.write(`${out}app.js`, prod.js);
await Bun.write(`${out}app.css`, prod.css);
await Bun.write(`${out}demo.html`, demoStandalone(demo as Bundle));
const kb = (s: string) => `${Math.round(Buffer.byteLength(s) / 1024)} KB`;
console.log(
  `page: app.js ${kb(prod.js)}, app.css ${kb(prod.css)}; demo.html ${kb(demoStandalone(demo as Bundle))}`,
);

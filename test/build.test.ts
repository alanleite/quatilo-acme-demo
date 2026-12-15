// The demo never reaches the production page: the page's bundle holds none of
// the demo's fictional data, while the demo's own bundle does.
import { expect, test } from "bun:test";
import { type Bundle, buildPage } from "../src/adapters/bundle.ts";

const demoEntry = new URL("../src/demo/page.tsx", import.meta.url).pathname;
const markers = [
  "Live delivery tracking page",
  "Reorder reminders for everyday items",
  "Typo-tolerant search",
  "Fictitious card review proof",
];

test("the production page holds no demo data; the demo page does", async () => {
  const page = (await buildPage()) as Bundle;
  const demo = (await buildPage(demoEntry)) as Bundle;
  expect(Array.isArray(page)).toBe(false);
  expect(Array.isArray(demo)).toBe(false);
  for (const marker of markers) {
    expect(page.js.includes(marker)).toBe(false);
    expect(demo.js.includes(marker)).toBe(true);
  }
  expect(page.js.includes("Delivery date on product pages")).toBe(false);
  expect(page.css).not.toContain("woff2");
  expect(page.html).toContain('rel="icon" type="image/svg+xml" href="data:');
}, 30_000);

// Builds the live demo's static site (src/demo/site.ts), for GitHub Pages or
// any static host.
//
//   bun run build:demo [--out <folder>] [--base <path>] [--cname <domain>]
//
// The folder defaults to dist/site/ and is replaced; another folder must be
// empty or absent. DEMO_BASE and DEMO_CNAME stand in for the options.
import { mkdirSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildSite } from "../src/demo/site.ts";

const args = process.argv.slice(2);
const option = (name: string) => {
  const index = args.indexOf(name);
  return index < 0 ? undefined : args[index + 1];
};
const fallback = (value: string | undefined) =>
  value === undefined || value === "" ? undefined : value;

const dist = resolve(import.meta.dir, "..", "dist");
const out = resolve(option("--out") ?? join(dist, "site"));
const base = option("--base") ?? fallback(process.env.DEMO_BASE);
const cname = option("--cname") ?? fallback(process.env.DEMO_CNAME);

const files = await buildSite({
  ...(base === undefined ? {} : { base }),
  ...(cname === undefined ? {} : { cname }),
});
if (Array.isArray(files)) {
  for (const line of files) console.error(line);
  console.error("build:demo: the live demo did not build");
  process.exit(1);
}
if (out.startsWith(`${dist}/`)) rmSync(out, { recursive: true, force: true });
else {
  let entries: string[] = [];
  try {
    entries = readdirSync(out);
  } catch {}
  if (entries.length > 0) {
    console.error(`build:demo: ${out} is not empty`);
    process.exit(1);
  }
}
mkdirSync(out, { recursive: true });
const site = files as Readonly<Record<string, string>>;
for (const [name, body] of Object.entries(site))
  await Bun.write(join(out, name), body);
const kb = (s: string) => `${Math.round(Buffer.byteLength(s) / 1024)} KB`;
console.log(
  `build:demo: ${out} (app.js ${kb(site["app.js"] ?? "")}, app.css ${kb(site["app.css"] ?? "")}, base ${base ?? "./"}${cname ? `, CNAME ${cname}` : ""})`,
);

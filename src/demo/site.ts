// The live demo as a static site: one page, its script and styles, and what
// GitHub Pages needs. The base path is where the site is served from, such as
// `/quatilo-product-app/` on <user>.github.io or `/` on its own domain; the
// default `./` works from any path. Routes are hashes, so no server routing.
import { createHash } from "node:crypto";
import { type Bundle, buildPage } from "../adapters/bundle.ts";

export const liveEntry = new URL("./live-page.tsx", import.meta.url).pathname;

export type SiteOptions = Readonly<{ base?: string; cname?: string }>;

export function siteProblems({ base = "./", cname }: SiteOptions): string[] {
  return [
    ...(base === "./" || /^\/([A-Za-z0-9._~-]+\/)*$/.test(base)
      ? []
      : ["--base must be ./ or an absolute path that ends with /"]),
    ...(cname === undefined ||
    /^(?=.{1,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i.test(
      cname,
    )
      ? []
      : ["--cname must be a domain name such as demo.example.com"]),
  ];
}

/** The site's files by path, for a bundle of the live page. */
export function siteFiles(
  bundle: Bundle,
  { base = "./", cname }: SiteOptions = {},
): Readonly<Record<string, string>> {
  const scripts = Array.from(
    bundle.html.matchAll(/<script>([\s\S]*?)<\/script>/g),
    ([, script = ""]) =>
      `'sha256-${createHash("sha256").update(script).digest("base64")}'`,
  );
  const policy = [
    "default-src 'none'",
    ["script-src 'self'", ...scripts].join(" "),
    "style-src 'self' 'unsafe-inline'",
    "img-src data:",
    "frame-src 'self'",
    "connect-src 'none'",
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; ");
  const page = bundle.html
    .replace(
      '<meta charset="utf-8" />',
      `<meta charset="utf-8" />\n    <meta http-equiv="Content-Security-Policy" content="${policy}" />`,
    )
    .replace("<title>Acme Studio</title>", "<title>Acme Studio · demo</title>")
    .replace("<!--style-->", `<link rel="stylesheet" href="${base}app.css">`)
    .replace(
      "<!--script-->",
      `<script type="module" src="${base}app.js"></script>`,
    );
  return {
    "index.html": page,
    "404.html": page,
    "app.js": bundle.js,
    "app.css": bundle.css,
    ".nojekyll": "",
    ...(cname === undefined ? {} : { CNAME: `${cname}\n` }),
  };
}

export async function buildSite(
  options: SiteOptions = {},
): Promise<Readonly<Record<string, string>> | readonly string[]> {
  const problems = siteProblems(options);
  if (problems.length > 0) return problems;
  const bundle = await buildPage(liveEntry);
  if (Array.isArray(bundle)) return bundle;
  const license = (path: string) =>
    Bun.file(new URL(`../../${path}`, import.meta.url)).text();
  const dependencies = [
    "react",
    "react-dom",
    "scheduler",
    "parse5",
    "entities",
  ];
  const notices = await Promise.all(
    dependencies.map(
      async (name) =>
        `${name}\n${await license(`node_modules/${name}/LICENSE`)}`,
    ),
  );
  return {
    ...siteFiles(bundle as Bundle, options),
    "LICENSE.txt": await license("LICENSE"),
    "THIRD_PARTY_NOTICES.txt": notices.join("\n"),
  };
}

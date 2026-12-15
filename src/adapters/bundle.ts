// Builds the page (src/adapters/page/main.tsx) with its CSS when the server
// starts, as the dashboard does: no build output in the repository.

export type Bundle = Readonly<{ js: string; css: string; html: string }>;

const page = new URL("./page/", import.meta.url);
const favicon = new URL("../../public/favicon.svg", import.meta.url);

/** The favicon (public/favicon.svg) as a data URL: the page loads nothing from outside. */
async function inlineFavicon(html: string): Promise<string> {
  const svg = (await Bun.file(favicon).text()).trim();
  const data = `data:image/svg+xml,${encodeURIComponent(svg)}`;
  return html.replace('href="/favicon.svg"', () => `href="${data}"`);
}

/** The production page's entry; the demo passes its own (src/demo/page.tsx). */
export const pageEntry = new URL("main.tsx", page).pathname;

export async function buildPage(
  entry: string = pageEntry,
): Promise<Bundle | readonly string[]> {
  const built = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    minify: true,
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
  });
  if (!built.success)
    return built.logs.map((log) => String(log.message ?? log));
  const js = await built.outputs.find((o) => o.kind === "entry-point")?.text();
  const css =
    (await built.outputs.find((o) => o.path.endsWith(".css"))?.text()) ?? "";
  if (js === undefined) return ["the page built no script"];
  const html = await inlineFavicon(
    await Bun.file(new URL("page.html", page)).text(),
  );
  return { js, css, html };
}

const inline = (text: string, tag: "script" | "style") =>
  text.replaceAll(`</${tag}`, `<\\/${tag}`);

/** The page linked to /app.js and /app.css. */
export const linkedPage = (bundle: Bundle): string =>
  bundle.html
    .replace("<!--style-->", '<link rel="stylesheet" href="/app.css">')
    .replace("<!--script-->", '<script type="module" src="/app.js"></script>');

/** One file with the script and styles inline and the relay switched on, for a browser with no network. */
export const standalonePage = (bundle: Bundle): string =>
  bundle.html
    .replace(
      "<!--style-->",
      () => `<style>${inline(bundle.css, "style")}</style>`,
    )
    .replace(
      "<!--script-->",
      () =>
        `<script>window.__QUATILO_RELAY__=true</script><script type="module">${inline(bundle.js, "script")}</script>`,
    );

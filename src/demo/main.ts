// The demo's servers, for development and for the LAN preview, with no Studio
// behind them. With no command, the live demo: the static site of site.ts,
// where the production App runs on the in-memory Studio adapter and the
// hero's timeline plays in each tab. `serve` is the design preview with the
// fictitious extras; `/standalone` is one file with everything inline, for
// the disposable browsers.
//
//   bun src/demo/main.ts [live] [--host <address>] [--port <n>]
//   bun src/demo/main.ts serve [--host <address>] [--port <n>]
//   bun src/demo/main.ts standalone <file.html>
import { type Bundle, buildPage } from "../adapters/bundle.ts";
import { buildSite } from "./site.ts";

const entry = new URL("./page.tsx", import.meta.url).pathname;

const inline = (text: string, tag: "script" | "style") =>
  text.replaceAll(`</${tag}`, `<\\/${tag}`);

export const demoLinked = (bundle: Bundle): string =>
  bundle.html
    .replace("<!--style-->", '<link rel="stylesheet" href="/app.css">')
    .replace("<!--script-->", '<script type="module" src="/app.js"></script>');

export const demoStandalone = (bundle: Bundle): string =>
  bundle.html
    .replace(
      "<!--style-->",
      () => `<style>${inline(bundle.css, "style")}</style>`,
    )
    .replace(
      "<!--script-->",
      () => `<script type="module">${inline(bundle.js, "script")}</script>`,
    );

async function build(): Promise<Bundle | null> {
  const bundle = await buildPage(entry);
  if (Array.isArray(bundle)) {
    for (const line of bundle) console.error(line);
    console.error("The demo did not build");
    return null;
  }
  return bundle as Bundle;
}

function option(args: readonly string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index < 0 ? undefined : args[index + 1];
}

const types: Readonly<Record<string, string>> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  txt: "text/plain; charset=utf-8",
};

/** Serves the live demo's static site, as GitHub Pages would. */
async function live(args: readonly string[]): Promise<number> {
  const files = await buildSite();
  if (Array.isArray(files)) {
    for (const line of files) console.error(line);
    console.error("The live demo did not build");
    return 1;
  }
  const site = files as Readonly<Record<string, string>>;
  const host = option(args, "--host") ?? "127.0.0.1";
  const port = Number(option(args, "--port") ?? "4401");
  const server = Bun.serve({
    hostname: host,
    port,
    fetch(request) {
      const path = new URL(request.url).pathname.replace(/^\/+/, "");
      const name = path === "" ? "index.html" : path;
      const body =
        request.method === "GET" && Object.hasOwn(site, name)
          ? site[name]
          : undefined;
      return body === undefined || name.startsWith(".")
        ? new Response(site["404.html"], {
            status: 404,
            headers: { "content-type": types.html ?? "" },
          })
        : new Response(body, {
            headers: {
              "content-type":
                types[name.split(".").pop() ?? ""] ??
                "application/octet-stream",
              "cache-control": "no-store",
            },
          });
    },
  });
  console.error(`Acme Studio live demo: http://${host}:${server.port}`);
  await new Promise<void>((done) => {
    for (const signal of ["SIGINT", "SIGTERM"] as const)
      process.on(signal, () => done());
  });
  server.stop(true);
  return 0;
}

async function main(argv: readonly string[]): Promise<number> {
  const [command, ...rest] = argv;
  if (command === undefined || command.startsWith("--")) return live(argv);
  if (command === "live") return live(rest);
  if (command === "standalone") {
    const out = rest[0];
    if (out === undefined) {
      console.error("Usage: bun src/demo/main.ts standalone <file.html>");
      return 2;
    }
    const bundle = await build();
    if (bundle === null) return 1;
    await Bun.write(out, demoStandalone(bundle));
    console.error(`demo: ${out}`);
    return 0;
  }
  if (command !== "serve") {
    console.error(
      "Usage: bun src/demo/main.ts [live|serve] [--host <address>] [--port <n>]",
    );
    return 2;
  }
  const bundle = await build();
  if (bundle === null) return 1;
  const host = option(rest, "--host") ?? "127.0.0.1";
  const port = Number(option(rest, "--port") ?? "4401");
  const pages = {
    linked: demoLinked(bundle),
    standalone: demoStandalone(bundle),
  };
  const send = (body: string, type: string) =>
    new Response(body, {
      headers: { "content-type": type, "cache-control": "no-store" },
    });
  const server = Bun.serve({
    hostname: host,
    port,
    fetch(request) {
      const { pathname } = new URL(request.url);
      if (request.method !== "GET")
        return new Response("not found", { status: 404 });
      if (pathname === "/")
        return send(pages.linked, "text/html; charset=utf-8");
      if (pathname === "/standalone")
        return send(pages.standalone, "text/html; charset=utf-8");
      if (pathname === "/app.js")
        return send(bundle.js, "text/javascript; charset=utf-8");
      if (pathname === "/app.css")
        return send(bundle.css, "text/css; charset=utf-8");
      return new Response("not found", { status: 404 });
    },
  });
  console.error(`Acme Studio demo: http://${host}:${server.port}`);
  await new Promise<void>((done) => {
    for (const signal of ["SIGINT", "SIGTERM"] as const)
      process.on(signal, () => done());
  });
  server.stop(true);
  return 0;
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));

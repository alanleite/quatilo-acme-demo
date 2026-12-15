import { buildPage, linkedPage, standalonePage } from "./adapters/bundle.ts";
import { createProxy } from "./adapters/proxy.ts";
import { isArgumentsRefused, parseCommand } from "./domain/command.ts";

async function main(argv: readonly string[]): Promise<number> {
  const command = parseCommand(argv);
  if (isArgumentsRefused(command)) {
    for (const p of command.problems) console.error(p);
    return 2;
  }
  const bundle = await buildPage();
  if (Array.isArray(bundle)) {
    for (const line of bundle) console.error(line);
    console.error("the page did not build");
    return 1;
  }
  const built = bundle as Exclude<typeof bundle, readonly string[]>;
  const pages = {
    linked: linkedPage(built),
    standalone: standalonePage(built),
  };
  const proxy = createProxy(command.studio);
  const send = (body: string, type: string) =>
    new Response(body, {
      headers: { "content-type": type, "cache-control": "no-store" },
    });
  const server = Bun.serve({
    hostname: command.host,
    port: command.port,
    async fetch(request, server) {
      const { pathname } = new URL(request.url);
      if (pathname === "/api" || pathname.startsWith("/api/")) {
        server.timeout(request, 0);
        return proxy(request);
      }
      if (request.method !== "GET")
        return new Response("not found", { status: 404 });
      if (pathname === "/")
        return send(pages.linked, "text/html; charset=utf-8");
      if (pathname === "/standalone")
        return send(pages.standalone, "text/html; charset=utf-8");
      if (pathname === "/app.js")
        return send(built.js, "text/javascript; charset=utf-8");
      if (pathname === "/app.css")
        return send(built.css, "text/css; charset=utf-8");
      return new Response("not found", { status: 404 });
    },
  });
  const host = command.host.includes(":") ? `[${command.host}]` : command.host;
  console.error(`Studio web app: http://${host}:${server.port}`);
  await new Promise<void>((done) => {
    for (const signal of ["SIGINT", "SIGTERM"] as const)
      process.on(signal, () => done());
  });
  server.stop(true);
  return 0;
}

if (import.meta.main) {
  try {
    process.exit(await main(process.argv.slice(2)));
  } catch (error) {
    console.error(
      `the Studio web app stopped on a defect: ${(error as { message?: string }).message ?? String(error)}`,
    );
    process.exit(1);
  }
}

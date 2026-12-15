import { afterAll, beforeAll, expect, test } from "bun:test";
import { resolve } from "node:path";
import { createHttpStudioApi } from "../../src/adapters/http-studio-api.ts";

const main = resolve(import.meta.dir, "../../src/main.ts");
const seen: {
  method: string;
  path: string;
  auth: string | null;
  body: string;
}[] = [];
let streamClosed = false;
let signedOut = false;

const studio = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  idleTimeout: 0,
  async fetch(request) {
    const url = new URL(request.url);
    seen.push({
      method: request.method,
      path: `${url.pathname}${url.search}`,
      auth: request.headers.get("authorization"),
      body: await request.text(),
    });
    if (url.pathname.endsWith("/updates")) {
      const encoder = new TextEncoder();
      request.signal.addEventListener("abort", () => {
        streamClosed = true;
      });
      return new Response(
        new ReadableStream({
          async start(controller) {
            controller.enqueue(encoder.encode(": connected\n\n"));
            await Bun.sleep(url.searchParams.has("quiet") ? 12_000 : 100);
            try {
              controller.enqueue(encoder.encode("event: changed\ndata: \n\n"));
            } catch {}
          },
        }),
        { headers: { "content-type": "text/event-stream" } },
      );
    }
    if (
      url.pathname === "/sessions" &&
      request.method === "DELETE" &&
      request.headers.get("authorization") === "Bearer logout-token"
    ) {
      signedOut = true;
      return new Response(null, { status: 204 });
    }
    if (
      url.pathname === "/artifacts" &&
      request.headers.get("authorization") === "Bearer logout-token"
    ) {
      return signedOut
        ? Response.json(
            { error: { code: "unauthenticated", message: "session ended" } },
            { status: 401 },
          )
        : Response.json({ artifacts: [] });
    }
    if (url.pathname === "/sessions")
      return Response.json(
        { token: "t", username: "maya", expiresAt: "x" },
        { status: 201 },
      );
    return Response.json(
      { error: { code: "not-found", message: "nothing here" } },
      { status: 404 },
    );
  },
});

async function serve(studioUrl: string) {
  const port = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => new Response(),
  });
  const free = port.port as number;
  port.stop(true);
  const child = Bun.spawn(
    ["bun", main, "serve", "--studio", studioUrl, "--port", String(free)],
    { stdout: "ignore", stderr: "pipe" },
  );
  const reader = child.stderr.getReader();
  let text = "";
  while (!text.includes("Studio web app:")) {
    const { done, value } = await reader.read();
    if (done) throw new Error(`the server did not start: ${text}`);
    text += new TextDecoder().decode(value);
  }
  return { base: `http://127.0.0.1:${free}`, child, text };
}

let web: Awaited<ReturnType<typeof serve>>;
let away: Awaited<ReturnType<typeof serve>>;

beforeAll(async () => {
  web = await serve(`http://127.0.0.1:${studio.port}`);
  away = await serve("http://127.0.0.1:9");
}, 60_000);

afterAll(async () => {
  for (const s of [web, away]) {
    s?.child.kill("SIGTERM");
    await s?.child.exited;
  }
  studio.stop(true);
});

test("the HTTP adapter revokes the bearer session through the app server", async () => {
  const api = createHttpStudioApi(`${web.base}/api`);
  expect(await api.artifacts("logout-token")).toEqual([]);
  expect(await api.signOut("logout-token")).toBeNull();
  expect(await api.artifacts("logout-token")).toMatchObject({
    code: "unauthenticated",
  });
});

test("it prints its address and serves the page, its script and its styles", async () => {
  expect(web.text).toContain(`Studio web app: ${web.base}`);
  const page = await (await fetch(`${web.base}/`)).text();
  expect(page).toContain('<script type="module" src="/app.js">');
  expect(page).toContain('<link rel="stylesheet" href="/app.css">');
  const js = await fetch(`${web.base}/app.js`);
  expect(js.headers.get("content-type")).toContain("javascript");
  expect((await js.text()).length).toBeGreaterThan(10_000);
  expect(await (await fetch(`${web.base}/app.css`)).text()).toContain(".cz-ui");
  const standalone = await (await fetch(`${web.base}/standalone`)).text();
  expect(standalone).toContain("window.__QUATILO_RELAY__=true");
  expect(standalone).not.toContain('src="/app.js"');
  expect((await fetch(`${web.base}/nothing`)).status).toBe(404);
});

test("a call under /api/ reaches Studio with its path, query, method, token and body, and Studio's answer comes back", async () => {
  const answer = await fetch(`${web.base}/api/sessions?x=1`, {
    method: "POST",
    headers: { "content-type": "application/json", cookie: "not-passed" },
    body: JSON.stringify({ username: "maya" }),
  });
  expect(answer.status).toBe(201);
  expect(await answer.json()).toEqual({
    token: "t",
    username: "maya",
    expiresAt: "x",
  });
  expect(seen.at(-1)).toEqual({
    method: "POST",
    path: "/sessions?x=1",
    auth: null,
    body: '{"username":"maya"}',
  });
  const missing = await fetch(`${web.base}/api/catalog`, {
    headers: { authorization: "Bearer abc" },
  });
  expect(missing.status).toBe(404);
  expect((await missing.json()).error.code).toBe("not-found");
  expect(seen.at(-1)).toMatchObject({
    method: "GET",
    path: "/catalog",
    auth: "Bearer abc",
  });
});

test("a quiet stream stays open past 10 seconds; closing it closes the call to Studio", async () => {
  const abort = new AbortController();
  const answer = await fetch(`${web.base}/api/artifacts/a1/updates?quiet`, {
    headers: { authorization: "Bearer abc" },
    signal: abort.signal,
  });
  expect(answer.headers.get("content-type")).toContain("text/event-stream");
  const reader = (answer.body as ReadableStream<Uint8Array>).getReader();
  let text = "";
  while (!text.includes("changed")) {
    const { done, value } = await reader.read();
    if (done) break;
    text += new TextDecoder().decode(value);
  }
  expect(text).toBe(": connected\n\nevent: changed\ndata: \n\n");
  abort.abort();
  for (let i = 0; i < 50 && !streamClosed; i += 1) await Bun.sleep(100);
  expect(streamClosed).toBe(true);
}, 30_000);

test("when Studio does not answer, a call is answered 502 unreachable", async () => {
  const answer = await fetch(`${away.base}/api/catalog`);
  expect(answer.status).toBe(502);
  expect(await answer.json()).toEqual({
    error: { code: "unreachable", message: "Studio does not answer" },
  });
});

test("bad arguments exit 2 before serving", async () => {
  const child = Bun.spawn(["bun", main, "serve", "--studio", "nope"], {
    stdout: "ignore",
    stderr: "pipe",
  });
  expect(await child.exited).toBe(2);
  expect(await new Response(child.stderr).text()).toContain("--studio must be");
});

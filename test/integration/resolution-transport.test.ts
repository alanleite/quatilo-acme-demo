import { expect, test } from "bun:test";
import { createHttpStudioApi } from "../../src/adapters/http-studio-api.ts";
import { createProxy } from "../../src/adapters/proxy.ts";
import { validResolutionNote } from "../../src/domain/api.ts";

test("the app proxy sends an explicit resolution note to the selected artifact and run", async () => {
  const artifact = "artifact / QA";
  const executionRun = "run / 42";
  const note = ` ${"•".repeat(9998)}\n`;
  let received: unknown;
  const studio = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      received = {
        method: request.method,
        path: new URL(request.url).pathname,
        auth: request.headers.get("authorization"),
        contentType: request.headers.get("content-type"),
        body: await request.json(),
      };
      return Response.json({ executionRun }, { status: 202 });
    },
  });
  try {
    const proxy = createProxy(studio.url.href);
    const api = createHttpStudioApi("http://acme.test/api", (url, init) =>
      proxy(new Request(url, init)),
    );
    expect(validResolutionNote(note)).toBe(true);
    expect(
      await api.resolveExecutionRun("test-token", artifact, executionRun, note),
    ).toEqual({ executionRun });
    expect(received).toEqual({
      method: "POST",
      path: "/artifacts/artifact%20%2F%20QA/execution-runs/run%20%2F%2042/resolve",
      auth: "Bearer test-token",
      contentType: "application/json",
      body: { note },
    });
  } finally {
    studio.stop(true);
  }
});

test("the form requires text within the resolution note limit", () => {
  const atLimit = "🌱".repeat(5_000);
  expect(validResolutionNote(` ${atLimit} `)).toBe(true);
  for (const note of ["", " \t\n", "x".repeat(10_001), `${atLimit}🌱`])
    expect(validResolutionNote(note)).toBe(false);
});

test("resolution forwards refusals and only accepts a matching 202 receipt", async () => {
  for (const [status, code] of [
    [403, "role-required"],
    [409, "execution-run-going"],
    [409, "artifact-archived"],
    [400, "invalid-request"],
  ] as const) {
    const api = createHttpStudioApi("http://studio.test", async () =>
      Response.json({ error: { code, message: "refused" } }, { status }),
    );
    expect(
      await api.resolveExecutionRun("t", "a", "run", "note"),
    ).toMatchObject({ status, code, message: "refused" });
  }
  for (const [status, executionRun] of [
    [200, "run"],
    [202, "different-run"],
  ] as const) {
    const api = createHttpStudioApi("http://studio.test", async () =>
      Response.json({ executionRun }, { status }),
    );
    expect(
      await api.resolveExecutionRun("t", "a", "run", "note"),
    ).toMatchObject({ status: 0, code: "unreachable" });
  }
});

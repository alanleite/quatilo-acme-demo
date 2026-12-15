import { expect, test } from "bun:test";
import { createHttpStudioApi } from "../../src/adapters/http-studio-api.ts";
import { createProxy } from "../../src/adapters/proxy.ts";

test("the app adapter posts the exact artifact and run with a private, optional note", async () => {
  const artifact = "artifact / QA";
  const run = "run / 42";
  const receipt = { executionRun: run, mode: "from-scratch" } as const;
  const bodies: unknown[] = [];
  const studio = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      expect(request.method).toBe("POST");
      expect(new URL(request.url).pathname).toBe(
        "/artifacts/artifact%20%2F%20QA/execution-runs/run%20%2F%2042/restart",
      );
      expect(request.headers.get("authorization")).toBe("Bearer fake-token");
      expect(request.headers.get("content-type")).toBe("application/json");
      bodies.push(await request.json());
      return Response.json(receipt, { status: 202 });
    },
  });
  try {
    const proxy = createProxy(studio.url.href);
    const api = createHttpStudioApi("http://acme.test/api", (url, init) =>
      proxy(new Request(url, init)),
    );
    const note = ` ${"•".repeat(9998)}\n`;
    for (const text of [note, "", " \t\n", null])
      expect(
        await api.restartExecutionRun(
          "fake-token",
          artifact,
          run,
          "from-scratch",
          text,
        ),
      ).toEqual(receipt);
    expect(bodies).toEqual([
      { mode: "from-scratch", note },
      { mode: "from-scratch" },
      { mode: "from-scratch" },
      { mode: "from-scratch" },
    ]);
  } finally {
    studio.stop(true);
  }
});

test("the app adapter preserves Studio refusals and requires a matching 202 receipt", async () => {
  const cases = [
    [403, "role-required"],
    [409, "execution-run-going"],
    [409, "artifact-archived"],
    [409, "restart-mode-unavailable"],
    [400, "invalid-request"],
  ] as const;
  for (const [status, code] of cases) {
    const api = createHttpStudioApi("http://studio.test", async () =>
      Response.json({ error: { code, message: "refused" } }, { status }),
    );
    expect(
      await api.restartExecutionRun(
        "token",
        "a",
        "run",
        "from-scratch",
        "note",
      ),
    ).toMatchObject({ status, code, message: "refused" });
  }
  for (const input of [
    { status: 200, executionRun: "run" },
    { status: 202, executionRun: "different-run" },
  ]) {
    const api = createHttpStudioApi("http://studio.test", async () =>
      Response.json(
        { executionRun: input.executionRun, mode: "from-scratch" },
        { status: input.status },
      ),
    );
    expect(
      await api.restartExecutionRun("token", "a", "run", "from-scratch", null),
    ).toMatchObject({ status: 0, code: "unreachable" });
  }
});

import { expect, test } from "bun:test";
import { createHttpStudioApi } from "../../src/adapters/http-studio-api.ts";
import { createProxy } from "../../src/adapters/proxy.ts";
import { demoLaunches } from "../../src/demo/launches.ts";
import type { Artifact, ArtifactSummary } from "../../src/domain/api.ts";

test("the app proxy reads launch projections and sends exactly the confirmed decision", async () => {
  const id = "artifact / QA";
  const launch = "launch / 42";
  const createdAt = "2026-12-15T12:00:00Z";
  const [, legacy, view] = demoLaunches(Date.parse(createdAt));
  if (!legacy || view?.comparison?.status !== "ready")
    throw new Error("Missing launch");
  const projection: Artifact = {
    id,
    createdAt,
    createdBy: "demo",
    flows: [],
    flowRuns: [],
    launches: [{ ...view, launch }, legacy],
  };
  const summary: ArtifactSummary = {
    id,
    title: null,
    createdAt,
    updatedAt: createdAt,
    createdBy: "demo",
    archived: false,
    archivedBy: null,
    archivedAt: null,
    flowRun: null,
    pendingLaunches: [{ launch, execution: "build", reason: "missing sample" }],
  };
  const calls: unknown[] = [];
  const studio = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      calls.push({
        method: request.method,
        path: url.pathname + url.search,
        auth: request.headers.get("authorization"),
        body: request.method === "POST" ? await request.json() : null,
      });
      if (request.method === "POST")
        return Response.json({ launch }, { status: 202 });
      if (url.pathname === "/v1/artifacts")
        return Response.json({ artifacts: [summary], nextCursor: null });
      return Response.json(projection);
    },
  });
  try {
    const proxy = createProxy(studio.url.href);
    const api = createHttpStudioApi("http://acme.test/api", (url, init) =>
      proxy(new Request(url, init)),
    );
    expect(await api.artifact("token", id)).toEqual(projection);
    expect(await api.artifactList("token", { needsMe: true })).toEqual({
      artifacts: [summary],
      nextCursor: null,
    });
    const note = ` ${"•".repeat(9998)}\n`;
    expect(
      await api.decideLaunch("token", id, launch, "current", "promote", note),
    ).toEqual({ launch });
    expect(
      await api.decideLaunch("token", id, launch, "next", "recheck"),
    ).toEqual({ launch });
    expect(calls).toEqual([
      {
        method: "GET",
        path: "/artifacts/artifact%20%2F%20QA",
        auth: "Bearer token",
        body: null,
      },
      {
        method: "GET",
        path: "/v1/artifacts?needsMe=true",
        auth: "Bearer token",
        body: null,
      },
      {
        method: "POST",
        path: "/artifacts/artifact%20%2F%20QA/launches/launch%20%2F%2042/decisions",
        auth: "Bearer token",
        body: { request: "current", action: "promote", note },
      },
      {
        method: "POST",
        path: "/artifacts/artifact%20%2F%20QA/launches/launch%20%2F%2042/decisions",
        auth: "Bearer token",
        body: { request: "next", action: "recheck" },
      },
    ]);
  } finally {
    studio.stop(true);
  }
});

test("launch decision transport never retries and requires a matching 202 receipt", async () => {
  const cases = [
    [
      () =>
        Response.json({ error: { code: "invalid-request" } }, { status: 400 }),
      400,
      "invalid-request",
    ],
    [
      () =>
        Response.json({ error: { code: "role-required" } }, { status: 403 }),
      403,
      "role-required",
    ],
    [
      () =>
        Response.json(
          { error: { code: "execution-run-going" } },
          { status: 409 },
        ),
      409,
      "execution-run-going",
    ],
    [
      () =>
        Response.json(
          { error: { code: "artifact-archived" } },
          { status: 409 },
        ),
      409,
      "artifact-archived",
    ],
    [
      () => Response.json({ error: { code: "unreachable" } }, { status: 502 }),
      502,
      "unreachable",
    ],
    [
      () => Response.json({ launch: "other" }, { status: 202 }),
      0,
      "unreachable",
    ],
    [() => new Response("unknown receipt", { status: 202 }), 0, "unreachable"],
    [
      () => Response.json({ launch: "launch" }, { status: 200 }),
      0,
      "unreachable",
    ],
    [
      () => {
        throw new Error("lost answer");
      },
      0,
      "unreachable",
    ],
  ] as const;
  for (const [answer, status, code] of cases) {
    let calls = 0;
    const api = createHttpStudioApi("http://studio.test", async () => {
      calls++;
      return answer();
    });
    expect(
      await api.decideLaunch(
        "token",
        "a",
        "launch",
        "request",
        "promote",
        "Note",
      ),
    ).toMatchObject({ status, code });
    expect(calls).toBe(1);
  }
});

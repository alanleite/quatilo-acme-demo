import { expect, test } from "bun:test";
import { createHttpStudioApi } from "../../src/adapters/http-studio-api.ts";
import { createProxy } from "../../src/adapters/proxy.ts";
import { type Artifact, isApiRefusal } from "../../src/domain/api.ts";
import { refusalText } from "../../src/domain/refusal.ts";

test("the proxy preserves archived listing, authorization, empty writes and Studio's busy refusal", async () => {
  const id = "artifact / QA";
  const path = `/artifacts/${encodeURIComponent(id)}`;
  const active: Artifact = {
    id,
    createdBy: "maya",
    createdAt: "2026-12-14T11:00:00Z",
    flowRuns: [],
    flows: [],
    archived: false,
    archivedAt: null,
    archivedBy: null,
  };
  const archived: Artifact = {
    ...active,
    archived: true,
    archivedAt: "2026-12-14T12:00:00Z",
    archivedBy: "maya",
  };
  let current = active;
  let busy = true;
  const calls: string[] = [];
  const studio = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      calls.push(`${request.method} ${url.pathname}${url.search}`);
      expect(request.headers.get("authorization")).toBe("Bearer token");
      expect(request.headers.get("content-type")).toBeNull();
      if (request.method === "GET") {
        const includeArchived = url.search === "?archived=true";
        return Response.json({
          artifacts: current.archived === includeArchived ? [current] : [],
        });
      }
      expect(request.method).toBe("POST");
      expect(await request.text()).toBe("");
      if (url.pathname === `${path}/archive`) {
        if (busy)
          return Response.json(
            { error: { code: "artifact-busy", message: "work remains" } },
            { status: 409 },
          );
        current = archived;
      } else {
        expect(url.pathname).toBe(`${path}/unarchive`);
        current = active;
      }
      return new Response(null, { status: 204 });
    },
  });
  try {
    const proxy = createProxy(studio.url.href);
    const api = createHttpStudioApi("http://acme.test/api", (url, init) =>
      proxy(new Request(url, init)),
    );
    const refused = await api.archiveArtifact("token", id);
    expect(refused).toMatchObject({ status: 409, code: "artifact-busy" });
    if (!isApiRefusal(refused)) throw new Error("expected a busy refusal");
    expect(refusalText(refused)).toContain("work in progress");
    expect(await api.artifacts("token")).toEqual([active]);

    busy = false;
    expect(await api.archiveArtifact("token", id)).toBeNull();
    expect(await api.artifacts("token")).toEqual([]);
    expect(await api.artifacts("token", true)).toEqual([archived]);
    expect(await api.unarchiveArtifact("token", id)).toBeNull();
    expect(await api.artifacts("token")).toEqual([active]);
    expect(calls).toEqual([
      `POST ${path}/archive`,
      "GET /artifacts",
      `POST ${path}/archive`,
      "GET /artifacts",
      "GET /artifacts?archived=true",
      `POST ${path}/unarchive`,
      "GET /artifacts",
    ]);
  } finally {
    studio.stop(true);
  }
});

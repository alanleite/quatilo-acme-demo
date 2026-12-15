import { expect, test } from "bun:test";
import { createHttpStudioApi } from "../../src/adapters/http-studio-api.ts";
import { followUpdates } from "../../src/adapters/page/follow.ts";
import { type ListState, paginatedList } from "../../src/adapters/page/list.ts";
import playbookFile from "../../src/adapters/page/playbook.json";
import {
  type ApiRefusal,
  type Artifact,
  type ArtifactPage,
  type ArtifactSummary,
  apiRefusal,
  type ListQuery,
} from "../../src/domain/api.ts";
import { activeFilters } from "../../src/domain/artifact-list.ts";
import type { LivePhase } from "../../src/domain/live.ts";
import {
  type PlaybookConfig,
  readPlaybook,
} from "../../src/domain/playbook.ts";
import type { StudioApi } from "../../src/ports.ts";
import { createFakeStudioApi } from "../../src/testing/studio-api.fake.ts";

const playbook = readPlaybook(playbookFile) as PlaybookConfig;
const today = Date.parse("2026-12-15T12:00:00Z");
const time = new Date(today).toISOString();

const summary = (id: string, flow = playbook.roles.idea): ArtifactSummary => ({
  id,
  title: id,
  createdBy: "maya",
  createdAt: time,
  updatedAt: time,
  archived: false,
  archivedAt: null,
  archivedBy: null,
  flowRun: {
    id: `${id}-run`,
    flow: { id: flow, name: flow, version: 1 },
    state: "finished",
    step: null,
  },
});

type Answer = ArtifactPage | ApiRefusal;

function listFixture(overrides: Partial<StudioApi> = {}) {
  let now = today;
  const reads: {
    query: ListQuery;
    result: PromiseWithResolvers<Answer>;
  }[] = [];
  const snapshots: ListState[] = [];
  const api: StudioApi = {
    ...createFakeStudioApi(),
    artifactList: (_, query) => {
      const result = Promise.withResolvers<Answer>();
      reads.push({ query, result });
      return result.promise;
    },
    ...overrides,
  };
  const list = paginatedList({
    api,
    token: "demo",
    playbook,
    now: () => now,
    publish: (state) => snapshots.push(state),
  });
  return {
    list,
    reads,
    snapshots,
    state: () => {
      const state = snapshots.at(-1);
      if (!state) throw new Error("No list selection");
      return state;
    },
    advance: () => {
      now += 86_400_000;
    },
  };
}

test("the versioned transport preserves filters, order, a nullable cursor and bearer auth", async () => {
  const api = createHttpStudioApi("/api/", async (url, init) => {
    const [path, search] = url.split("?");
    expect(path).toBe("/api/v1/artifacts");
    expect(init?.headers).toEqual({ authorization: "Bearer key" });
    expect(Object.fromEntries(new URLSearchParams(search))).toEqual({
      archive: "all",
      flow: "custom & flow",
      step: "step/1",
      needsMe: "true",
      executionStopped: "true",
      updatedSince: time,
      limit: "20",
      cursor: "+/?",
    });
    return Response.json({
      artifacts: [summary("b"), summary("a")],
      nextCursor: null,
    });
  });
  expect(
    await api.artifactList("key", {
      archive: "all",
      flow: "custom & flow",
      step: "step/1",
      needsMe: true,
      executionStopped: true,
      updatedSince: time,
      limit: 20,
      cursor: "+/?",
    }),
  ).toMatchObject({ artifacts: [{ id: "b" }, { id: "a" }], nextCursor: null });
  const badPage = createHttpStudioApi("/api", async () =>
    Response.json({ artifacts: [] }),
  );
  expect(await badPage.artifactList("key", {})).toMatchObject({
    code: "unreachable",
  });
});

test("empty pages keep their cursor, later pages keep the cutoff and only append unseen rows in server order", async () => {
  const fixture = listFixture();
  fixture.list.select({ ...activeFilters, changed: "7d", stopped: true });
  expect(fixture.reads).toHaveLength(0);
  fixture.list.connected(true);
  fixture.list.invalidate();
  fixture.reads[0].result.resolve({ artifacts: [], nextCursor: "one" });
  await Bun.sleep(0);
  expect(fixture.state()).toMatchObject({ rows: [], cursor: "one", pages: 1 });
  expect(fixture.reads[0].query).toMatchObject({
    executionStopped: true,
    updatedSince: "2026-12-08T12:00:00.000Z",
  });
  fixture.advance();
  fixture.list.more();
  fixture.list.more();
  expect(fixture.reads).toHaveLength(2);
  expect(fixture.reads[1].query).toEqual({
    ...fixture.reads[0].query,
    cursor: "one",
  });
  fixture.reads[1].result.resolve({
    artifacts: [summary("b"), summary("b"), summary("a")],
    nextCursor: "two",
  });
  await Bun.sleep(0);
  fixture.list.more();
  fixture.list.invalidate();
  fixture.reads[2].result.resolve({
    artifacts: [summary("b"), summary("d"), summary("a"), summary("c")],
    nextCursor: null,
  });
  await Bun.sleep(0);
  expect(fixture.state().rows.map((row) => row.summary.id)).toEqual([
    "b",
    "a",
    "d",
    "c",
  ]);
  expect(fixture.state()).toMatchObject({
    pages: 3,
    cursor: null,
    changed: true,
  });
  fixture.list.more();
  fixture.list.connected(false);
  fixture.list.connected(true);
  fixture.list.invalidate();
  expect(fixture.reads).toHaveLength(3);
  fixture.list.refresh();
  expect(fixture.reads[3].query).not.toHaveProperty("cursor");
  expect(fixture.reads[3].query.updatedSince).toBe("2026-12-09T12:00:00.000Z");
});

test("a new selection starts clean and an old response cannot replace it", async () => {
  const fixture = listFixture();
  fixture.list.select(activeFilters);
  fixture.list.connected(true);
  fixture.list.invalidate();
  fixture.list.select({
    ...activeFilters,
    archive: "archived",
    flow: "product",
    step: "spec",
    needsMe: true,
  });
  expect(fixture.state()).toMatchObject({ rows: [], pages: 0, cursor: null });
  expect(fixture.reads[1].query).toEqual({
    archive: "archived",
    flow: "product",
    step: "spec",
    needsMe: true,
    limit: 20,
  });
  fixture.reads[1].result.resolve({
    artifacts: [summary("archived")],
    nextCursor: null,
  });
  fixture.reads[0].result.resolve({
    artifacts: [summary("old")],
    nextCursor: "old",
  });
  await Bun.sleep(0);
  expect(fixture.state().rows.map((row) => row.title)).toEqual(["archived"]);
  fixture.list.refresh();
  fixture.list.stop();
  const before = fixture.snapshots.length;
  fixture.reads[2].result.resolve({
    artifacts: [summary("another-account")],
    nextCursor: null,
  });
  await Bun.sleep(0);
  expect(fixture.snapshots).toHaveLength(before);
});

test("an invalid continuation retries from the first page once and a refusal keeps prior rows", async () => {
  const fixture = listFixture();
  fixture.list.connected(true);
  fixture.list.select(activeFilters);
  fixture.reads[0].result.resolve({
    artifacts: [summary("keep")],
    nextCursor: "one",
  });
  await Bun.sleep(0);
  const invalid = apiRefusal(400, "invalid-request", "");
  fixture.list.more();
  fixture.reads[1].result.resolve(invalid);
  await Bun.sleep(0);
  expect(fixture.reads[2].query).toEqual(fixture.reads[0].query);
  fixture.reads[2].result.resolve(invalid);
  await Bun.sleep(0);
  expect(fixture.reads).toHaveLength(3);
  expect(fixture.state().rows.map((row) => row.title)).toEqual(["keep"]);
  expect(fixture.state().refusal).toEqual(invalid);
  fixture.list.more();
  fixture.list.connected(false);
  fixture.reads[3].result.resolve(invalid);
  await Bun.sleep(0);
  expect(fixture.reads).toHaveLength(4);
  fixture.list.connected(true);
  fixture.list.invalidate();
  expect(fixture.reads[4].query).toEqual(fixture.reads[0].query);
  fixture.reads[4].result.resolve({
    artifacts: [summary("restart")],
    nextCursor: null,
  });
  await Bun.sleep(0);
  expect(fixture.state().rows.map((row) => row.title)).toEqual(["restart"]);
  expect(fixture.state()).toMatchObject({
    cursor: null,
    pages: 1,
    refusal: null,
  });
});

test("only the idea-flow summary avoids a detail read; later flows use the same classification as the board", async () => {
  const requested: {
    id: string;
    result: PromiseWithResolvers<Artifact | ApiRefusal>;
  }[] = [];
  const fixture = listFixture({
    artifact: (_, id) => {
      const result = Promise.withResolvers<Artifact | ApiRefusal>();
      requested.push({ id, result });
      return result.promise;
    },
  });
  fixture.list.connected(true);
  fixture.list.select(activeFilters);
  fixture.reads[0].result.resolve({
    artifacts: [
      ...["later", "fix", "missing", "fourth", "last"].map((id) =>
        summary(id, playbook.roles.build),
      ),
      summary("idea"),
    ],
    nextCursor: null,
  });
  await Bun.sleep(0);
  expect(requested.map(({ id }) => id)).toEqual([
    "later",
    "fix",
    "missing",
    "fourth",
  ]);
  const idea = summary("later").flowRun;
  if (idea === null) throw new Error("Expected an idea flow");
  const detail: Artifact = {
    id: "later",
    createdAt: time,
    createdBy: "maya",
    flows: [],
    flowRuns: [
      {
        ...idea,
        ordinal: 1,
        startedAt: time,
        startedBy: "maya",
        finishedAt: time,
        steps: [],
      },
    ],
  };
  requested[2].result.resolve(apiRefusal(404, "not-found", ""));
  await Bun.sleep(0);
  expect(requested.map(({ id }) => id)).toEqual([
    "later",
    "fix",
    "missing",
    "fourth",
    "last",
  ]);
  requested[4].result.resolve({ ...detail, id: "last" });
  requested[3].result.resolve({ ...detail, id: "fourth", flowRuns: [] });
  requested[1].result.resolve({ ...detail, id: "fix", flowRuns: [] });
  requested[0].result.resolve(detail);
  await Bun.sleep(0);
  expect(fixture.state().rows.map((row) => row.title)).toEqual([
    "later",
    "last",
    "idea",
  ]);
  expect(fixture.state()).toMatchObject({ unread: 1, pages: 1, refusal: null });
});

test("the shared stream waits for ready, rereads after a change during a read and reconnects once the stream closes", async () => {
  const fixture = listFixture();
  const abort = new AbortController();
  const streams: ReadableStreamDefaultController<Uint8Array>[] = [];
  const closed: number[] = [];
  const phases: LivePhase[] = [];
  const encoder = new TextEncoder();
  const api = createHttpStudioApi("/api", async (url, init) => {
    expect(url).toBe("/api/v1/artifacts/updates");
    expect(init?.headers).toEqual({ authorization: "Bearer demo" });
    const index = streams.length;
    return new Response(
      new ReadableStream({
        start: (stream) => streams.push(stream),
        cancel: () => {
          closed.push(index);
        },
      }),
      { headers: { "content-type": "text/event-stream" } },
    );
  });
  const send = (index: number, text: string) =>
    streams[index].enqueue(encoder.encode(text));
  const until = async (ready: () => boolean) => {
    for (let tries = 0; !ready() && tries < 100; tries += 1) await Bun.sleep(1);
    expect(ready()).toBe(true);
  };
  let clock = 0;
  fixture.list.select(activeFilters);
  const running = followUpdates(
    {
      stream: (signal) => api.listUpdates("demo", signal),
      now: () => clock,
      sleep: async (ms) => {
        await Bun.sleep(1);
        if (phases.at(-1) === "lost") clock += ms;
      },
      read: fixture.list.invalidate,
      live: (live) => {
        fixture.list.connected(live.phase === "live");
        phases.push(live.phase);
      },
    },
    abort.signal,
  );
  try {
    await until(() => streams.length === 1);
    send(0, ": heartbeat\r\n\r\nevent: changed\r\ndata:\r\n\r\nevent: rea");
    await Bun.sleep(0);
    expect(fixture.reads).toHaveLength(0);
    expect(phases).toEqual(["connecting"]);
    send(0, "dy\r\ndata:\r\n\r\n");
    await until(() => fixture.reads.length === 1);
    send(0, "event: changed\ndata:\n\n");
    await until(() => phases.length === 3);
    expect(fixture.reads).toHaveLength(1);
    fixture.reads[0].result.resolve({
      artifacts: [summary("first")],
      nextCursor: null,
    });
    await until(() => fixture.reads.length === 2);
    fixture.reads[1].result.resolve({
      artifacts: [summary("updated")],
      nextCursor: null,
    });
    await until(() => fixture.state().rows[0]?.title === "updated");
    fixture.list.select({ ...activeFilters, needsMe: true });
    expect(fixture.reads).toHaveLength(3);
    expect(streams).toHaveLength(1);
    fixture.reads[2].result.resolve({
      artifacts: [summary("filtered")],
      nextCursor: null,
    });
    await until(() => fixture.state().rows[0]?.title === "filtered");
    streams[0].close();
    await until(() => streams.length === 2);
    expect(phases).toContain("lost");
    expect(fixture.reads).toHaveLength(3);
    send(1, "event: ready\ndata:\n\n");
    await until(() => fixture.reads.length === 4);
    expect(fixture.reads[3].query.needsMe).toBe(true);
    fixture.reads[3].result.resolve({
      artifacts: [summary("after reconnect")],
      nextCursor: null,
    });
    await until(() => fixture.state().rows[0]?.title === "after reconnect");
  } finally {
    fixture.list.stop();
    abort.abort();
    await running;
  }
  expect(closed).toEqual([1]);
});

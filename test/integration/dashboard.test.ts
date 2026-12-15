import { expect, test } from "bun:test";
import { createHttpStudioApi } from "../../src/adapters/http-studio-api.ts";
import {
  listRefreshMs,
  pollActivities,
} from "../../src/adapters/page/activity-hook.ts";
import {
  type DashboardState,
  dashboardCollection,
  emptyDashboard,
  panelStepKey,
} from "../../src/adapters/page/dashboard.ts";
import { followUpdates } from "../../src/adapters/page/follow.ts";
import playbookFile from "../../src/adapters/page/playbook.json";
import { artifactIds as ids } from "../../src/demo/data.ts";
import { createDemo } from "../../src/demo/demo.ts";
import {
  type ApiRefusal,
  type ArtifactEvent,
  type ArtifactPage,
  type ArtifactSummary,
  apiRefusal,
  isApiRefusal,
  type ListQuery,
  type Step,
} from "../../src/domain/api.ts";
import {
  emptyEvents,
  mergeArtifactEvents,
} from "../../src/domain/artifact-events.ts";
import {
  pendingItem,
  pendingItems,
  runningAlone,
  waitingOthers,
} from "../../src/domain/hypotheses.ts";
import type { LivePhase } from "../../src/domain/live.ts";
import {
  type PlaybookConfig,
  readPlaybook,
} from "../../src/domain/playbook.ts";
import { executionRuns } from "../../src/executions/model.ts";
import type { StudioApi } from "../../src/ports.ts";
import { createFakeStudioApi } from "../../src/testing/studio-api.fake.ts";

const playbook = readPlaybook(playbookFile) as PlaybookConfig;
const now = () => Date.parse("2026-12-09T12:00:00Z");
const time = "2026-12-09T10:00:00Z";
const later = "2026-12-09T11:00:00Z";
const refusal = apiRefusal(403, "role-required", "");

const ok = <T>(answer: T | ApiRefusal): T => {
  if (isApiRefusal(answer)) throw new Error(answer.code);
  return answer;
};

const row = (id: string, state?: "open" | "failed"): ArtifactSummary => ({
  id,
  title: id,
  createdAt: time,
  updatedAt: later,
  archived: false,
  archivedAt: null,
  archivedBy: null,
  createdBy: "demo",
  flowRun: {
    id: `${id}-run`,
    state: state ? "running" : "finished",
    flow: { id: playbook.roles.idea, name: "Idea", version: 1 },
    step: state ? { id: "step", state, name: "Step", version: 1 } : null,
  },
});

async function until(ready: () => boolean) {
  for (let tries = 0; !ready() && tries < 100; tries += 1) await Bun.sleep(1);
  expect(ready()).toBe(true);
}

function fixture(api: StudioApi, token = "demo", home = false) {
  let state = emptyDashboard;
  const snapshots: DashboardState[] = [];
  let historicalReads = 0;
  const collection = dashboardCollection({
    api,
    token,
    home,
    publish: (next) => {
      snapshots.push(next);
      state = next;
    },
    refreshHistory: () => historicalReads++,
  });
  return {
    collection,
    snapshots,
    state: () => state,
    historicalReads: () => historicalReads,
  };
}

test("the inbox takes Studio membership for each person's roles and reactions", async () => {
  const { api } = createDemo({ now, volume: null }).world;
  const people = ["maya", "sam", "leo"];
  const queues = new Map<string, readonly string[]>();
  for (const person of people) {
    const { token } = ok(await api.signIn(person, "demo"));
    const { collection, state } = fixture(api, token);
    collection.connected(true);
    collection.refresh();
    await until(() => !state().busy);
    const summaries = state().inbox.page?.rows ?? [];
    queues.set(
      person,
      summaries.map((a) => a.id),
    );
    expect(state().active.page).toBeNull();
    expect(summaries.some((a) => a.id === ids.doubledCart)).toBe(true);
  }
  expect(queues.get("leo")).toContain(ids.deliveryTracking);
  expect(queues.get("maya")).not.toContain(ids.deliveryTracking);
  expect(queues.get("sam")).not.toContain(ids.sizeGuide);
  expect(queues.get("sam")).toContain(ids.orderExport);
  expect(queues.get("leo")).toContain(ids.orderExport);
  expect(queues.get("maya")).not.toContain(ids.orderExport);
});

test("the inbox enriches launch IDs in one artifact read and keeps the hypothesis if detail is refused", async () => {
  const { api } = createDemo({ now }).world;
  const { token } = ok(await api.signIn("leo", "demo"));
  const id = ids.onePageCheckout;
  let reads = 0;
  const panel = fixture(
    {
      ...api,
      artifact: async (token, artifact) => {
        if (artifact !== id) return api.artifact(token, artifact);
        reads++;
        return refusal;
      },
    },
    token,
  );
  panel.collection.connected(true);
  panel.collection.refresh();
  await until(() => !panel.state().busy);
  const summary = panel.state().inbox.page?.rows.find((item) => item.id === id);
  if (!summary?.pendingLaunches) throw new Error("Expected launch summary");
  expect(summary.pendingLaunches).toHaveLength(2);
  expect(reads).toBe(1);
  expect(panel.state().artifacts.get(id)).toBeNull();
  expect(
    pendingItems(playbook, "leo", {
      row: summary,
      detail: null,
      step: null,
      runs: [],
      startedAt: null,
      title: id,
    }),
  ).toMatchObject(
    summary.pendingLaunches.map(({ launch }) => ({
      artifact: id,
      route: {
        screen: "launch",
        id,
        launch,
      },
      unread: true,
    })),
  );
});

test("launch rows deduplicate by ID and preserve proven step and execution reasons on the same summary", async () => {
  const { api } = createDemo({ now }).world;
  const { token } = ok(await api.signIn("leo", "demo"));
  const rows = ok(await api.artifactList(token, { needsMe: true })).artifacts;
  const launchSummary = rows.find((item) => item.id === ids.onePageCheckout);
  const stepSummary = rows.find((item) => item.id === ids.deliveryTracking);
  const executionSummary = rows.find((item) => item.id === ids.orderExport);
  if (
    !launchSummary ||
    !stepSummary?.flowRun?.step ||
    !executionSummary?.stoppedExecutions
  )
    throw new Error("Expected all three reasons in the fixture");
  const [first, second] =
    ok(await api.artifact(token, ids.onePageCheckout)).launches ?? [];
  if (!first || !second) throw new Error("Expected two launches");
  const firstRow = {
    launch: first.launch,
    reason: "first",
    execution: first.execution,
  };
  const secondRow = {
    launch: second.launch,
    reason: "second",
    execution: second.execution,
  };
  const refusedLaunch = { ...first, canDecide: false };
  if (!first.pending) throw new Error("Expected an offer to decide");
  const permittedLaunch = {
    ...first,
    launch: second.launch,
    pending: { ...first.pending, id: "another-request" },
  };
  const detail = ok(await api.artifact(token, ids.orderExport));
  const step = ok(
    await api.step(token, stepSummary.flowRun.id, stepSummary.flowRun.step.id),
  );
  const entries = pendingItems(playbook, "leo", {
    row: {
      ...stepSummary,
      stoppedExecutions: executionSummary.stoppedExecutions,
      pendingLaunches: [firstRow, firstRow, secondRow],
    },
    detail: {
      ...detail,
      id: stepSummary.id,
      launches: [refusedLaunch, permittedLaunch],
    },
    step,
    runs: [],
    startedAt: null,
    title: "Hypothesis",
  });
  expect(entries).toHaveLength(3);
  expect(entries[0]).toMatchObject({
    route: { screen: "launch", id: stepSummary.id, launch: second.launch },
  });
  expect(entries[0]?.status).toContain("Decision available");
  expect(entries[1]?.route.screen).toBe("step");
  expect(entries[2]?.kind).toBe("Execution stopped");
});

test("a refused detail retains failed and stopped rows with safe routes; an answered detail preserves the existing actions and version age", async () => {
  const { api } = createDemo({ now, volume: null }).world;
  const { token } = ok(await api.signIn("leo", "demo"));
  const broken = fixture(
    { ...api, artifact: async () => refusal, step: async () => refusal },
    token,
  );
  const answered = fixture(api, token);
  for (const panel of [broken, answered]) {
    panel.collection.connected(true);
    panel.collection.refresh();
    await until(() => !panel.state().busy);
  }
  async function item(panel: typeof answered, id: string) {
    const state = panel.state();
    const summary = state.inbox.page?.rows.find((a) => a.id === id);
    if (!summary) throw new Error(`Expected ${id} in needsMe`);
    const run = summary.flowRun;
    const step = run?.step
      ? (state.steps.get(panelStepKey(run.id, run.step.id)) ?? null)
      : null;
    const { events } = ok(await api.artifactEvents(token, id));
    return pendingItem(playbook, "leo", {
      row: summary,
      step,
      detail: state.artifacts.get(id) ?? null,
      events,
      runs: executionRuns(events),
      startedAt: null,
      title: summary.title ?? id,
    });
  }
  expect(await item(broken, ids.doubledCart)).toMatchObject({
    kind: "Failed round",
    route: { screen: "step", step: "plan" },
    unread: true,
    waiting: null,
  });
  expect(await item(answered, ids.doubledCart)).toMatchObject({
    status: "Ask AI again",
    unread: false,
  });
  expect(await item(broken, ids.orderExport)).toMatchObject({
    kind: "Execution stopped",
    route: { screen: "question", id: ids.orderExport, tab: "engineering" },
    unread: true,
    waiting: null,
  });
  expect(await item(answered, ids.orderExport)).toMatchObject({
    unread: false,
  });
  expect(await item(broken, ids.deliveryTracking)).toMatchObject({
    kind: "Pending item",
    route: { screen: "step" },
    unread: true,
  });
  const open = await item(answered, ids.deliveryTracking);
  const history = ok(await api.artifactEvents(token, ids.deliveryTracking));
  expect(open.waiting).not.toBeNull();
  expect(open.since).toBe(
    history.events.findLast(
      (e) => e.type === "version.recorded" && e.step === "evidence",
    )?.time ?? null,
  );
  expect(
    pendingItem(playbook, "leo", {
      row: row("unknown", "open"),
      step: null,
      detail: null,
      runs: [],
      startedAt: null,
      title: "unknown",
    }).since,
  ).toBeNull();
});

test("Home reads both lists, reuses the same step details, and caps scans at five pages even with empty pages and duplicates", async () => {
  const calls: ListQuery[] = [];
  const details: PromiseWithResolvers<Step | ApiRefusal>[] = [];
  const panel = fixture(
    {
      ...createFakeStudioApi(),
      artifactList: async (_, query) => {
        calls.push(query);
        if (!query.needsMe)
          return { artifacts: [row("one", "open")], nextCursor: null };
        return {
          artifacts:
            query.cursor === "1"
              ? []
              : ["one", "two", "three", "four", "five"].map((id) =>
                  row(id, "open"),
                ),
          nextCursor: String(Number(query.cursor ?? "0") + 1),
        };
      },
      step: () => {
        const deferred = Promise.withResolvers<Step | ApiRefusal>();
        details.push(deferred);
        return deferred.promise;
      },
    },
    "demo",
    true,
  );
  panel.collection.connected(true);
  panel.collection.refresh();
  await until(() => details.length === 4);
  expect(
    calls.filter((query) => query.needsMe).map((query) => query.cursor),
  ).toEqual([undefined, "1", "2", "3", "4"]);
  expect(calls.filter((query) => !query.needsMe)).toEqual([{ limit: 100 }]);
  expect(
    calls.every((query) => query.limit === 100 && !query.updatedSince),
  ).toBe(true);
  details[0].resolve(refusal);
  await until(() => details.length === 5);
  for (const read of details) read.resolve(refusal);
  await until(() => !panel.state().busy);
  expect(panel.state().inbox.page).toMatchObject({ more: true });
  expect(panel.state().inbox.page?.rows.map((a) => a.id)).toEqual([
    "one",
    "two",
    "three",
    "four",
    "five",
  ]);
  expect(panel.state().active.page).toMatchObject({ more: false });
  expect(panel.state().steps.size).toBe(5);
  expect(panel.historicalReads()).toBe(0);
  panel.collection.refresh();
  expect(panel.historicalReads()).toBe(1);
  panel.collection.stop();
});

test("the collection waits for ready and discards in-flight answers on change or reconnect; list errors retain the last accepted rows", async () => {
  const requests: PromiseWithResolvers<ArtifactPage | ApiRefusal>[] = [];
  const panel = fixture({
    ...createFakeStudioApi(),
    artifactList: () => {
      const read = Promise.withResolvers<ArtifactPage | ApiRefusal>();
      requests.push(read);
      return read.promise;
    },
  });
  const streams: ReadableStreamDefaultController<Uint8Array>[] = [];
  const phases: LivePhase[] = [];
  let clock = 0;
  const abort = new AbortController();
  const api = createHttpStudioApi(
    "/api",
    async () =>
      new Response(
        new ReadableStream({ start: (stream) => streams.push(stream) }),
      ),
  );
  const send = (index: number, event: string) =>
    streams[index].enqueue(
      new TextEncoder().encode(`event: ${event}\ndata:\n\n`),
    );
  const following = followUpdates(
    {
      stream: (signal) => api.listUpdates("demo", signal),
      now: () => clock,
      sleep: async (ms) => {
        await Bun.sleep(1);
        if (phases.at(-1) === "lost") clock += ms;
      },
      read: panel.collection.refresh,
      live: ({ phase }) => {
        panel.collection.connected(phase === "live");
        phases.push(phase);
      },
    },
    abort.signal,
  );
  try {
    await until(() => streams.length === 1);
    send(0, "changed");
    expect(requests).toHaveLength(0);
    send(0, "ready");
    await until(() => requests.length === 1);
    send(0, "changed");
    await until(() => phases.length === 3);
    requests[0].resolve({
      artifacts: [row("obsolete-change")],
      nextCursor: null,
    });
    await until(() => requests.length === 2);
    requests[1].resolve({ artifacts: [row("current")], nextCursor: null });
    await until(() => panel.state().inbox.page?.rows[0]?.id === "current");
    panel.collection.refresh();
    expect(requests).toHaveLength(3);
    streams[0].close();
    await until(() => streams.length === 2);
    expect(panel.state().stale).toBe(true);
    expect(requests).toHaveLength(3);
    send(1, "ready");
    await until(() => phases.at(-1) === "live");
    requests[2].resolve({
      artifacts: [row("obsolete-reconnect")],
      nextCursor: null,
    });
    await until(() => requests.length === 4);
    requests[3].resolve(refusal);
    await until(() => panel.state().inbox.refusal !== null);
    expect(panel.state().inbox.page?.rows[0]?.id).toBe("current");
    panel.collection.refresh();
    requests[4].resolve({ artifacts: [], nextCursor: null });
    await until(() => !panel.state().busy);
    expect(panel.state().inbox).toEqual({
      page: { rows: [], more: false },
      refusal: null,
    });
    expect(
      panel.snapshots.flatMap((s) => s.inbox.page?.rows ?? []).map((a) => a.id),
    ).not.toContain("obsolete-change");
    expect(
      panel.snapshots.flatMap((s) => s.inbox.page?.rows ?? []).map((a) => a.id),
    ).not.toContain("obsolete-reconnect");
  } finally {
    panel.collection.stop();
    abort.abort();
    await following;
  }
});

test("polling revalidates review and merge without a collection signal or artifact stream", async () => {
  const abort = new AbortController();
  const event = (
    position: number,
    type: string,
    fields = {},
  ): ArtifactEvent => ({
    type,
    position: String(position),
    time,
    artifact: "a",
    executionRun: "run",
    ...fields,
  });
  const events = [
    event(1, "execution-run.started"),
    event(2, "execution-review.wait-changed", { waiting: true }),
    event(3, "execution-run.finished"),
  ];
  let state = emptyEvents;
  let reads = 0;
  const samples: string[][] = [];
  const waits: number[] = [];
  await pollActivities(
    {
      ...createFakeStudioApi(),
      artifactEvents: async () => {
        reads += 1;
        return reads === 3
          ? refusal
          : { events: events.slice(0, reads), position: String(reads) };
      },
      artifactEventStream: () => {
        throw new Error("unexpected artifact stream");
      },
    },
    "demo",
    ["a"],
    abort.signal,
    (_, answer) => {
      state = mergeArtifactEvents(state, answer);
    },
    (failed) => {
      const runs = executionRuns(state.events);
      const others = waitingOthers(playbook, "leo", [], runs, () => "");
      samples.push([
        String(runningAlone(0, runs)),
        ...others.map((b) => b.text),
        ...failed,
      ]);
      if (reads === 4) abort.abort();
    },
    async (ms) => {
      waits.push(ms);
    },
  );
  expect(waits).toEqual([listRefreshMs, listRefreshMs, listRefreshMs]);
  expect(samples).toEqual([
    ["1"],
    ["0", "Waiting for approval on GitHub"],
    ["0", "Waiting for approval on GitHub", "a"],
    ["0"],
  ]);
  expect(state.events).toEqual(events);
});

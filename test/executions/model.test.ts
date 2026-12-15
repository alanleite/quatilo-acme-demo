import { describe, expect, test } from "bun:test";
import type {
  ArtifactEvent,
  ExecutionRunView,
  Json,
} from "../../src/domain/api.ts";
import {
  describeArtifactEvent,
  type EventState,
  emptyEvents,
  mergeArtifactEvents,
  reduceArtifactEvent,
} from "../../src/domain/artifact-events.ts";
import {
  activityLine,
  currentStep,
  elapsed,
  endingText,
  executionRuns,
  groups,
  returnsText,
  rolloutWaitOf,
  runLine,
  runTag,
  timeline,
} from "../../src/executions/model.ts";

let position = 0;
const ev = (
  type: string,
  minute: number,
  fields: Record<string, Json> = {},
  run = "r1",
  artifact = "a1",
): ArtifactEvent => {
  position += 1;
  return {
    position: String(position),
    type,
    time: new Date(Date.UTC(2026, 11, 8, 13, minute)).toISOString(),
    artifact,
    executionRun: run,
    ...fields,
  };
};

const execution = { id: "implement", name: "Implement", version: 1 };

test("rollout waits expose the reason, and a release overrides an older Studio projection without ending the run", () => {
  const wait = {
    kind: "resource-check",
    reason: "Approved flag was not found.",
  } as const;
  const started = ev("execution-run.started", 0, { execution });
  const held = ev("execution-rollout.wait-changed", 1, { pending: wait });
  const release = ev("execution-rollout.wait-changed", 2, { pending: null });
  const view: ExecutionRunView = {
    id: "r1",
    execution,
    state: "stopped",
    kind: wait.kind,
    startedAt: started.time,
    endedAt: held.time,
    rolloutWait: wait,
    restart: {
      canRestart: false,
      reason: { code: "execution-running", message: "" },
    },
  };
  const [running] = executionRuns([started]);
  expect(rolloutWaitOf(running, view)).toEqual(wait);

  const [paused] = executionRuns([started, held]);
  if (!paused) throw new Error("missing run");
  expect(paused.state).toBe("running");
  expect(rolloutWaitOf(paused)).toEqual(wait);
  expect(runTag(paused).label).toBe("Merge held by the rollout check");
  expect(describeArtifactEvent(held)).toContain(wait.reason);

  const [cleared] = executionRuns([started, held, release]);
  expect(rolloutWaitOf(cleared, view)).toBeNull();
  expect(cleared?.state).toBe("running");
  expect(
    rolloutWaitOf(cleared, {
      ...view,
      endedAt: new Date(Date.parse(release.time) + 60_000).toISOString(),
    }),
  ).toEqual(wait);
  const [finished] = executionRuns([
    started,
    held,
    ev("execution-run.finished", 3),
  ]);
  expect(rolloutWaitOf(finished, view)).toBeNull();

  const [external] = executionRuns([
    started,
    ev("execution-rollout.wait-changed", 1, {
      pending: { kind: "external-merge", reason: "No matching verification." },
    }),
  ]);
  if (!external) throw new Error("missing run");
  expect(runTag(external).label).toBe("External merge without a rollout check");
});

function running(): ArtifactEvent[] {
  position = 0;
  return [
    ev("execution-run.started", 0, { execution }),
    ev("execution-step.started", 0, { step: "implement", start: 1 }),
    ev("execution-step.ended", 10, {
      step: "implement",
      start: 1,
      outcome: "done",
      need: null,
    }),
    ev("pull-request.branch-updated", 10, {
      service: "api",
      repository: "o/api",
      number: 7,
      url: "https://x/7",
    }),
    ev("execution-step.started", 11, { step: "validate", start: 2 }),
    ev("execution-step.ended", 15, {
      step: "validate",
      start: 2,
      outcome: "failed",
      need: null,
    }),
    ev("execution-step.sent-back", 15, {
      from: "validate",
      to: "implement",
      returns: 1,
      max: 3,
    }),
    ev("execution-step.started", 16, { step: "implement", start: 3 }),
    ev("execution-step.ended", 25, {
      step: "implement",
      start: 3,
      outcome: "done",
      need: null,
    }),
    ev("execution-step.started", 30, { step: "validate", start: 4 }),
  ];
}

describe("execution runs from activity events", () => {
  test("steps, attempts, returns and pull requests come out of the events in order", () => {
    const [run] = executionRuns(running());
    expect(run?.execution?.name).toBe("Implement");
    expect(run?.state).toBe("running");
    expect(
      run?.steps.map((s) => `${s.id}:${s.state}:${s.attempts.length}`),
    ).toEqual(["implement:done:2", "validate:running:2"]);
    expect(run?.steps[0]?.attempts[1]?.after).toEqual({
      from: "validate",
      returns: 1,
      max: 3,
    });
    expect(returnsText(run?.steps[0] as never)).toBe("1 of 3 fixes");
    expect(run?.pulls).toEqual([
      {
        service: "api",
        repository: "o/api",
        number: 7,
        url: "https://x/7",
        merged: false,
        commit: null,
      },
    ]);
    expect(currentStep(run as never)?.id).toBe("validate");
    expect(runLine(run as never)).toBe("Validate · attempt 2");
    expect(runTag(run as never)).toEqual({
      label: "Running",
      tone: "blue",
    });
  });

  test("the reducer keeps each position once, so a repeated or older event changes nothing", () => {
    const events = running();
    const once = events.reduce(reduceArtifactEvent, emptyEvents);
    const again: EventState = [...events, ...events.slice(3)].reduce(
      reduceArtifactEvent,
      emptyEvents,
    );
    expect(again).toEqual(once);
    expect(executionRuns(again.events)).toEqual(executionRuns(once.events));
    expect(once.position).toBe(events.at(-1)?.position ?? "");
  });

  test("an integrated run lists what merged; a decision, a limit and a failure say only their category", () => {
    const merged = executionRuns([
      ...running(),
      ev("pull-request.merged", 40, {
        service: "api",
        repository: "o/api",
        number: 7,
        url: "https://x/7",
        commit: "abc",
      }),
      ev("execution-run.finished", 41, { merged: ["api"] }),
    ])[0];
    expect(runTag(merged as never).label).toBe("Merged");
    expect(endingText(merged as never)).toBe("PRs merged: api.");
    expect(merged?.pulls[0]?.merged).toBe(true);
    expect(runLine(merged as never)).toBe("PRs merged");

    position = 0;
    const needs = executionRuns([
      ev("execution-run.started", 0, { execution }),
      ev("execution-step.started", 0, { step: "implement", start: 1 }),
      ev("execution-step.ended", 5, {
        step: "implement",
        start: 1,
        outcome: "needs",
        need: "decision",
      }),
      ev("execution-run.cancelled", 5, { kind: "needs", need: "decision" }),
    ])[0];
    expect(runTag(needs as never)).toEqual({
      label: "Waiting for a decision",
      tone: "amber",
    });
    expect(endingText(needs as never)).toBe(
      "The session needs a decision to go on.",
    );
    expect(elapsed(needs as never, 0)).toBe("5 min");

    position = 0;
    const limit = executionRuns([
      ev("execution-run.started", 0, { execution }),
      ev("execution-run.cancelled", 9, { kind: "limit", need: null }),
    ])[0];
    expect(runTag(limit as never)).toEqual({
      label: "Stopped at the limit",
      tone: "red",
    });

    position = 0;
    const failed = executionRuns([
      ev("execution-run.started", 0, { execution }),
      ev("execution-run.cancelled", 9, { kind: "failed", need: null }),
    ])[0];
    expect(runTag(failed as never).label).toBe("Failed");
    expect(endingText(failed as never)).toBe("Failed.");

    position = 0;
    const partial = executionRuns([
      ev("execution-run.started", 0, { execution }),
      ev("execution-run.stopped", 9, {
        kind: "partial-merge",
        merged: ["api"],
      }),
    ])[0];
    expect(runTag(partial as never)).toEqual({
      label: "Partial merge",
      tone: "amber",
    });
  });

  test("the timeline lists every start newest first; a start cut by the run's end reads as interrupted", () => {
    const events = running();
    const now = Date.UTC(2026, 11, 8, 13, 35);
    const entries = timeline(executionRuns(events)[0] as never, now);
    expect(
      entries.map((e) => `${e.stepName} ${e.attemptNumber} ${e.result}`),
    ).toEqual([
      "Validate 2 Running",
      "Implement 2 Done",
      "Validate 1 Failed",
      "Implement 1 Done",
    ]);
    expect(entries[0]?.took).toBe("5 min");
    expect(entries[1]?.cause).toBe("Fix requested by Validate · 1 of 3");
    const cancelled = executionRuns([
      ...events,
      ev("execution-run.cancelled", 40, { kind: "setup", need: null }),
    ])[0];
    expect(timeline(cancelled as never, now)[0]?.result).toBe("Interrupted");
  });

  test("groups put stopped runs first unless a later run replaced them", () => {
    position = 0;
    const events = [
      ev("execution-run.started", 0, { execution }, "old"),
      ev("execution-run.cancelled", 1, { kind: "needs", need: "input" }, "old"),
      ev("execution-run.started", 2, { execution }, "other", "a2"),
    ];
    expect(groups(executionRuns(events)).attention.map((r) => r.id)).toEqual([
      "old",
    ]);
    const replaced = groups(
      executionRuns([
        ...events,
        ev("execution-run.started", 3, { execution }, "new"),
      ]),
    );
    expect(replaced.attention).toEqual([]);
    expect(replaced.others.map((r) => r.id)).toEqual(["old"]);
    expect(replaced.running.map((r) => r.id).toSorted()).toEqual([
      "new",
      "other",
    ]);
  });

  test("only the current request for this run can settle it; retry and resumed events preserve the original ending", () => {
    const stopped = [
      ...running(),
      ev("execution-run.stopped", 32, {
        kind: "merge-unknown",
        merged: ["api"],
        reason: "private stop detail",
      }),
    ];
    const first = ev("execution-run.resolution-requested", 33, {
      factId: "q1",
    });
    const rejected = ev("execution-run.resolution-rejected", 34, {
      request: "q1",
      reason: "private rejection detail",
    });
    expect(executionRuns([...stopped, first, rejected])[0]).toMatchObject({
      state: "stopped",
      resolution: { request: "q1", status: "rejected" },
    });
    const retry = ev("execution-run.resolution-requested", 35, {
      factId: "q2",
    });
    const earlierResult = ev("execution-run.resolution-rejected", 36, {
      request: "q1",
    });
    const otherRun = ev(
      "execution-run.resolved",
      37,
      { request: "q2" },
      "wrong-run",
    );
    const otherArtifact = ev(
      "execution-run.resolved",
      38,
      { request: "q2" },
      "r1",
      "wrong-artifact",
    );
    const pending = mergeArtifactEvents(emptyEvents, [
      ...stopped,
      first,
      rejected,
      retry,
      earlierResult,
      otherRun,
      otherArtifact,
    ]);
    const runs = executionRuns(pending.events);
    expect(runs).toHaveLength(1);
    expect(runs[0]).toMatchObject({
      state: "stopped",
      resolution: { request: "q2", status: "pending" },
    });
    expect(groups(runs).attention.map((run) => run.id)).toEqual(["r1"]);

    const result = ev("execution-run.resolved", 39, { request: "q2" });
    const final = reduceArtifactEvent(pending, result);
    expect(reduceArtifactEvent(final, result)).toBe(final);
    const before = executionRuns(stopped)[0];
    const [after] = executionRuns(final.events);
    if (!before || !after) throw new Error("missing test execution");
    expect(after.state).toBe("resolved");
    expect(after.ending).toEqual(before.ending);
    expect(after.steps).toEqual(before.steps);
    expect(after.pulls).toEqual(before.pulls);
    expect(runTag(after)).toEqual({ label: "Resolved", tone: "neutral" });
    expect(endingText(after)).toBe("Merge not confirmed. PRs merged: api.");
    expect(groups([after])).toEqual({
      attention: [],
      running: [],
      finished: [],
      others: [after],
    });
    expect(describeArtifactEvent(rejected)).toBe("Resolution request refused");
    expect(activityLine(rejected, (_flow, step) => step)?.text).toBe(
      "Resolution request refused",
    );
  });

  test("activity lines name people and steps, and skip unknown types", () => {
    const stepOf = (_run: string | null, step: string) =>
      step === "frame" ? "Frame the bet" : step;
    const at = {
      position: "1",
      time: "2026-12-08T13:00:00.000Z",
      artifact: "a1",
    };
    expect(
      activityLine(
        {
          ...at,
          type: "version.approved",
          person: "maya",
          step: "frame",
          number: 2,
          flowRun: "f",
        },
        stepOf,
      )?.text,
    ).toBe("maya · approved Frame the bet v2");
    expect(
      activityLine(
        {
          ...at,
          type: "execution-step.ended",
          step: "implement",
          outcome: "needs",
          need: "plan-change",
        },
        stepOf,
      )?.text,
    ).toBe("Implement needs a change to the plan");
    expect(activityLine({ ...at, type: "run.validated" }, stepOf)).toBeNull();
  });
});

test("a batch merges like the reducer, copies once and keeps the state when nothing is new", () => {
  const events = running();
  const merged = mergeArtifactEvents(emptyEvents, [
    ...events,
    events[0] as ArtifactEvent,
  ]);
  expect(merged).toEqual(events.reduce(reduceArtifactEvent, emptyEvents));
  expect(mergeArtifactEvents(merged, events.slice(2))).toBe(merged);
  expect(
    mergeArtifactEvents(merged, [
      { ...(events[0] as ArtifactEvent), position: "x" },
    ]),
  ).toBe(merged);
});

test("a run that finished with nothing merged is concluded, not integrated", () => {
  position = 0;
  const run = executionRuns([
    ev("execution-run.started", 0, { execution }),
    ev("execution-run.finished", 9, { merged: [] }),
  ])[0];
  expect(runTag(run as never)).toEqual({ label: "Finished", tone: "green" });
  expect(runLine(run as never)).toBe("Finished");
  expect(endingText(run as never)).toBe("Execution finished.");
  expect(
    activityLine(
      { ...(ev("execution-run.finished", 9, { merged: [] }) as ArtifactEvent) },
      () => "",
    )?.text,
  ).toBe("Execution finished");
});

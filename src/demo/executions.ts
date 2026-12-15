// The demo's execution runs, as the activity events Studio projects from the
// Orchestrator's facts: one running, which moves on by
// itself while the page is open; one waiting for a decision; one stopped at
// its limit; one that failed (its category only); and integrated ones.
import type { ExecutionRunView, Json } from "../domain/api.ts";
import { day, executionRunId } from "./build.ts";
import { artifactIds } from "./data.ts";
import type { LaterEvent, SeedEvent } from "./world.ts";

export const execution = {
  id: "implement",
  name: "Deliver the approved change",
  version: 1,
};

export function restartStartEvents(
  artifact: string,
  run: string,
  execution: ExecutionRunView["execution"],
  now: number,
): readonly LaterEvent[] {
  return [
    {
      artifact,
      atMs: now + 5000,
      type: "execution-run.started",
      fields: { executionRun: run, execution },
    },
    {
      artifact,
      atMs: now + 5100,
      type: "execution-step.started",
      fields: { executionRun: run, step: execution.id, start: 1 },
    },
  ];
}

export const sha = (seed: string) => {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return `${(h >>> 0).toString(16).padStart(8, "0")}c0ffee3a1b2c3d4e5f60718293a4b5c6d7e8`.slice(
    0,
    40,
  );
};

export type Pull = Readonly<{
  service: string;
  repository: string;
  number: number;
  url: string;
}>;

export const pr = (service: string, repository: string, number: number) => ({
  service,
  repository,
  number,
  url: `urn:acme:pull:${repository}:${number}`,
});

type Line = readonly [number, string, Record<string, Json>];

/** A script of execution events, each line minutes before the base time. */
export function scripts(baseMs: number) {
  const events: SeedEvent[] = [];
  const later: LaterEvent[] = [];
  const run = (artifact: string, id: string, lines: readonly Line[]) => {
    for (const [minutesAgo, type, fields] of lines)
      events.push({
        time: new Date(baseMs - minutesAgo * 60_000).toISOString(),
        artifact,
        type,
        fields: { executionRun: id, ...fields },
      });
  };
  /** Lines that happen later, each some seconds after the base time. */
  const soon = (artifact: string, id: string, lines: readonly Line[]) => {
    for (const [seconds, type, fields] of lines)
      later.push({
        atMs: baseMs + seconds * 1000,
        artifact,
        type,
        fields: { executionRun: id, ...fields },
      });
  };
  const started = (m: number): Line => [
    m,
    "execution-run.started",
    { execution },
  ];
  const step = (m: number, s: string, start: number): Line => [
    m,
    "execution-step.started",
    { step: s, start },
  ];
  const ended = (
    m: number,
    s: string,
    start: number,
    outcome: string,
    need: string | null = null,
  ): Line => [m, "execution-step.ended", { step: s, start, outcome, need }];
  const back = (
    m: number,
    from: string,
    to: string,
    returns: number,
    max: number,
  ): Line => [m, "execution-step.sent-back", { from, to, returns, max }];
  const updated = (m: number, p: Pull): Line => [
    m,
    "pull-request.branch-updated",
    { ...p },
  ];
  const mergedPr = (m: number, p: Pull, seed: string): Line => [
    m,
    "pull-request.merged",
    { ...p, commit: sha(seed) },
  ];

  /** Implement, validate and merge in one go, every pull request merged. */
  const integrated = (
    artifact: string,
    id: string,
    startedAt: number,
    pulls: readonly Pull[],
  ) => {
    const m = startedAt;
    run(artifact, id, [
      started(m),
      step(m, "implement", 1),
      ended(m - 32, "implement", 1, "done"),
      ...pulls.map((p) => updated(m - 32, p)),
      step(m - 33, "validate", 2),
      ended(m - 50, "validate", 2, "done"),
      step(m - 51, "merge", 3),
      ...pulls.map((p, i) => mergedPr(m - 70 - i, p, `${id}-${p.number}`)),
      ended(m - 72, "merge", 3, "done"),
      [
        m - 72,
        "execution-run.finished",
        { merged: pulls.map((p) => p.service) },
      ],
    ]);
  };

  /** Validate fails four times and the run stops at its limit of three returns. */
  const limited = (
    artifact: string,
    id: string,
    startedAt: number,
    pull: Pull,
  ) => {
    const lines: Line[] = [started(startedAt)];
    let m = startedAt;
    let start = 1;
    for (let attempt = 1; attempt <= 4; attempt++) {
      lines.push(step(m, "implement", start));
      m -= 18;
      lines.push(ended(m, "implement", start, "done"));
      if (attempt === 1) lines.push(updated(m, pull));
      start += 1;
      lines.push(step(m, "validate", start));
      m -= 7;
      lines.push(ended(m, "validate", start, "failed"));
      start += 1;
      if (attempt < 4) lines.push(back(m, "validate", "implement", attempt, 3));
    }
    lines.push(updated(m, pull));
    lines.push([m, "execution-run.cancelled", { kind: "limit", need: null }]);
    run(artifact, id, lines);
  };

  return {
    events,
    later,
    run,
    soon,
    started,
    step,
    ended,
    back,
    updated,
    integrated,
    limited,
  };
}

/** The pull requests the hand-written demo's executions open, by artifact. */
export const demoPulls = {
  search: pr("api", "acme-example/api", 31),
  invoices: pr("api", "acme-example/api", 34),
  checkoutApi: pr("api", "acme-example/api", 19),
  checkoutWeb: pr("web", "acme-example/web", 16),
  shippingApi: pr("api", "acme-example/api", 12),
  shippingWeb: pr("web", "acme-example/web", 10),
  reminder: pr("api", "acme-example/api", 9),
  passkey: pr("web", "acme-example/web", 23),
  exportApi: pr("api", "acme-example/api", 37),
  exportWeb: pr("web", "acme-example/web", 26),
} as const;

export function executionEvents(baseMs: number): Readonly<{
  events: readonly SeedEvent[];
  later: readonly LaterEvent[];
}> {
  const s = scripts(baseMs);
  const { run, soon, started, step, ended, back, updated } = s;
  const p = demoPulls;

  // Running: validate failed once and sent the work back; validating again.
  // Then it waits for a person to approve its pull request on GitHub for about
  // ten minutes, and merges once approved.
  const search = artifactIds.typoSearch;
  const searchRun = executionRunId(1);
  run(search, searchRun, [
    started(52),
    step(52, "implement", 1),
    ended(31, "implement", 1, "done"),
    updated(31, p.search),
    step(30, "validate", 2),
    ended(23, "validate", 2, "failed"),
    back(23, "validate", "implement", 1, 3),
    step(22, "implement", 3),
    ended(9, "implement", 3, "done"),
    updated(9, p.search),
    step(8, "validate", 4),
  ]);
  soon(search, searchRun, [
    [
      40,
      "execution-step.ended",
      { step: "validate", start: 4, outcome: "done", need: null },
    ],
    [41, "execution-step.started", { step: "merge", start: 5 }],
    [42, "execution-review.wait-changed", { waiting: true }],
    [600, "execution-review.wait-changed", { waiting: false }],
    [610, "pull-request.merged", { ...p.search, commit: sha("search") }],
    [
      611,
      "execution-step.ended",
      { step: "merge", start: 5, outcome: "done", need: null },
    ],
    [612, "execution-run.finished", { merged: [p.search.service] }],
  ]);

  // Integrated, with two pull requests; the learning read it later.
  s.integrated(artifactIds.freeShippingBar, executionRunId(2), 50 * day, [
    p.shippingApi,
    p.shippingWeb,
  ]);

  // Waiting for a decision.
  const edit = artifactIds.editOrder;
  run(edit, executionRunId(3), [
    started(2 * day),
    step(2 * day, "implement", 1),
    ended(2 * day - 24, "implement", 1, "needs", "decision"),
    [
      2 * day - 24,
      "execution-run.cancelled",
      { kind: "needs", need: "decision" },
    ],
  ]);

  // Stopped at its limit: validate failed four times, implement came back three.
  s.limited(artifactIds.invoices, executionRunId(4), 3 * day, p.invoices);

  // The merge stopped with one of the two pull requests merged.
  run(artifactIds.orderExport, executionRunId(10), [
    started(160),
    step(160, "implement", 1),
    ended(130, "implement", 1, "done"),
    updated(130, p.exportApi),
    updated(130, p.exportWeb),
    step(129, "validate", 2),
    ended(117, "validate", 2, "done"),
    step(116, "merge", 3),
    [
      111,
      "pull-request.merged",
      { ...p.exportApi, commit: sha("order-export") },
    ],
    ended(110, "merge", 3, "failed"),
    [
      110,
      "execution-run.stopped",
      { kind: "partial-merge", merged: [p.exportApi.service] },
    ],
  ]);

  // Failed (category only), then integrated on a later run.
  const checkout = artifactIds.onePageCheckout;
  run(checkout, executionRunId(5), [
    started(44 * day),
    step(44 * day, "implement", 1),
    ended(44 * day - 15, "implement", 1, "failed"),
    [44 * day - 15, "execution-run.cancelled", { kind: "failed", need: null }],
  ]);
  s.integrated(checkout, executionRunId(6), 43 * day, [
    p.checkoutApi,
    p.checkoutWeb,
  ]);

  // Integrated; the learning was inconclusive.
  s.integrated(artifactIds.reorderReminder, executionRunId(7), 59 * day, [
    p.reminder,
  ]);

  // The plan was just approved: the execution starts while the page is open.
  const points = artifactIds.pointsBalance;
  soon(points, executionRunId(9), [
    [20, "execution-run.started", { execution }],
    [21, "execution-step.started", { step: "implement", start: 1 }],
  ]);

  // A quick fix, integrated.
  s.integrated(artifactIds.passkeySignIn, executionRunId(8), 5 * day, [
    p.passkey,
  ]);

  return { events: s.events, later: s.later };
}

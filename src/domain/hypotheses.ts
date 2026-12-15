// What Home, the board and Learnings read across hypotheses: each one's
// state and next move, what waits for me grouped by kind of action, what
// waits for others, how many run on their own, the weekly in and out, the
// cycle's speed and the closed ones. Only what the artifacts, their events
// and the steps already read carry; the rest comes from the extras or is
// reported missing.

import {
  approvalWaitLabel,
  awaitingApproval,
  type RunView,
  rolloutWaitOf,
} from "../executions/model.ts";
import type { Artifact, ArtifactEvent, ArtifactSummary, Step } from "./api.ts";
import { rolloutWaitTitle } from "./artifact-events.ts";
import {
  type ArtifactExtras,
  type LearningOutcome,
  reasons,
} from "./extras.ts";
import {
  launchLabel,
  launchStageLabel,
  offeredLaunchActions,
} from "./launch.ts";
import {
  type CellState,
  glyphStates,
  type HypothesisState,
  hypothesisState,
  isExecutionSource,
  isHypothesis,
  latestExecution,
  matrix,
  type PlaybookConfig,
  questionOrder,
  runOf,
} from "./playbook.ts";
import type { Route } from "./route.ts";

export const kindOf = (
  config: PlaybookConfig,
  flow: string,
  step: string,
): string => config.actions[`${flow}/${step}`] ?? "Answer";

export const slug = (s: string): string =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");

export type Move = Readonly<{
  text: string;
  /** you: waits for a person; auto: AI or the Orchestrator; time: observing; none: closed. */
  kind: "person" | "auto" | "time" | "none";
}>;

export type Summary = Readonly<{
  artifact: Artifact;
  title: string;
  state: HypothesisState;
  glyph: readonly CellState[];
  move: Move;
}>;

/** The hypothesis's next move, from its flow runs and executions alone. */
export function moveOf(
  config: PlaybookConfig,
  artifact: Artifact,
  runs: readonly RunView[],
  state: HypothesisState,
): Move {
  const running = artifact.flowRuns.filter((r) => r.state === "running").at(-1);
  const step = running?.steps.find(
    (s) => s.state !== "finished" && s.state !== "waiting",
  );
  if (running && step) {
    if (step.state === "writing") return { text: "AI writing", kind: "auto" };
    if (step.state === "failed") return { text: "AI failed", kind: "person" };
    return { text: kindOf(config, running.flow.id, step.id), kind: "person" };
  }
  const exec = latestExecution(config, runs);
  if (state === "building" && exec !== null) {
    const hold = rolloutWaitOf(
      exec,
      artifact.executionRuns?.find(({ id }) => id === exec.id),
    );
    if (hold) return { text: rolloutWaitTitle(hold), kind: "person" };
    if (awaitingApproval(exec))
      return { text: approvalWaitLabel, kind: "person" };
    if (exec.state === "running")
      return { text: "Execution running", kind: "auto" };
    if (exec.state === "resolved")
      return { text: "Execution resolved", kind: "none" };
    if (exec.state !== "finished")
      return { text: "Execution stopped", kind: "person" };
    return { text: "Release: no data", kind: "none" };
  }
  if (state === "building" && exec === null)
    return { text: "Waiting for the execution", kind: "auto" };
  if (state === "decided") return { text: "Start building", kind: "person" };
  if (state === "defining") return { text: "Start the bet", kind: "person" };
  if (state === "live") return { text: "Observing", kind: "time" };
  return { text: "", kind: "none" };
}

export function summarize(
  config: PlaybookConfig,
  artifact: Artifact,
  runs: readonly RunView[],
  extras: ArtifactExtras,
  title: string,
): Summary {
  const state = hypothesisState(config, artifact, runs, extras);
  const m = matrix({ config, artifact, reads: new Map(), runs, extras });
  return {
    artifact,
    title,
    state,
    glyph: glyphStates(m),
    move: moveOf(config, artifact, runs, state),
  };
}

export const isClosed = (s: HypothesisState) =>
  s === "learned" || s === "stopped";

/** When a hypothesis closed: the learning read, or the decision to stop. */
export function closedAt(
  config: PlaybookConfig,
  artifact: Artifact,
  state: HypothesisState,
): string | null {
  if (state === "learned")
    return runOf(artifact, config.roles.learning)?.finishedAt ?? null;
  if (state === "stopped")
    return runOf(artifact, config.roles.decision)?.finishedAt ?? null;
  return null;
}

export type ClosedOutcome = LearningOutcome | "stopped";

export const outcomeOf = (
  s: Summary,
  extras: ArtifactExtras,
): ClosedOutcome | null =>
  s.state === "stopped"
    ? "stopped"
    : extras.outcome.kind === "known"
      ? extras.outcome.value
      : null;

/** The last time a step got a new version, from the artifact's events. */
export function lastVersionAt(
  events: readonly ArtifactEvent[] | undefined,
  flowRun: string,
  step: string,
  version?: number,
): string | null {
  const hit = events?.findLast(
    (e) =>
      e.type === "version.recorded" &&
      e.flowRun === flowRun &&
      e.step === step &&
      (version === undefined || e.number === version),
  );
  return typeof hit?.time === "string" ? hit.time : null;
}

export const daysBetween = (fromIso: string, toMs: number): number =>
  Math.max(0, Math.floor((toMs - Date.parse(fromIso)) / 86_400_000));

export type Pending = Readonly<{
  artifact: string;
  title: string;
  route: Route;
  kind: string;
  since: string | null;
  /** Other people who already approved it and wait for the rest. */
  waiting: number | null;
  /** What Studio offers now, in words: approve, send for revision, or fill the answers first. */
  status: string;
  unread: boolean;
}>;

export type PendingGroup = Readonly<{
  kind: string;
  items: readonly Pending[];
}>;

/** The words for what a person can do on an open step, by the actions Studio offers. */
/**
 * The group a pending step goes under: the playbook's words when Studio offers
 * that action, else what it does offer (no "Approve" without approve).
 */
export function pendingKind(
  config: PlaybookConfig,
  flow: string,
  step: Step,
): string {
  const label = kindOf(config, flow, step.step.id);
  const approves = /^approve\b/i.test(label);
  // A version where the AI consolidated people's answers has nothing left to
  // fill: it asks for approval, whatever the step asks of people at first.
  const consolidated = step.current?.fields.every((f) => f.readOnly);
  if (!approves && consolidated && step.actions.includes("approve"))
    return `Approve: ${step.step.name}`;
  if (!approves || step.actions.includes("approve")) return label;
  if (step.actions.includes("request-revision"))
    return `Send for review: ${step.step.name}`;
  return `Fill in: ${step.step.name}`;
}

export function pendingStatus(step: Step): string | null {
  const editable = (step.current?.fields ?? []).some(
    (f) => f.readOnly === false,
  );
  if (step.actions.includes("approve")) return "Your approval is pending";
  if (step.actions.includes("request-revision"))
    return editable ? "Send for review" : "You can request changes";
  if (step.actions.includes("save-input")) return "Fill in your answers";
  return null;
}

export const summaryTitle = (row: ArtifactSummary) =>
  row.title?.trim()
    ? row.title
    : `${row.flowRun?.flow.name ?? "Hypothesis"} · ${row.id.slice(0, 8)}`;

export const flowStartedAt = (
  events: readonly ArtifactEvent[] | undefined,
  run: string,
) =>
  events?.find((e) => e.type === "flow-run.started" && e.flowRun === run)
    ?.time ?? null;

type PendingRead = Readonly<{
  row: ArtifactSummary;
  step: Step | null;
  detail: Artifact | null;
  runs: readonly RunView[];
  events?: readonly ArtifactEvent[];
  startedAt: string | null;
  title: string;
}>;

export function pendingItem(
  config: PlaybookConfig,
  me: string,
  { row, step, detail, runs, events, startedAt, title }: PendingRead,
): Pending {
  const run = row.flowRun;
  const current = run?.step;
  const hypothesis = { screen: "hypothesis", id: row.id } as const;
  const base = { artifact: row.id, title };
  const began = run ? (flowStartedAt(events, run.id) ?? startedAt) : null;
  const stepRoute =
    run && current
      ? ({ screen: "step", flowRun: run.id, step: current.id } as const)
      : hypothesis;
  if (current?.state === "failed" && run) {
    const failedAt = events?.findLast(
      (e) =>
        e.type === "round.failed" &&
        e.flowRun === run.id &&
        e.step === current.id &&
        (step?.round == null ||
          Date.parse(e.time) >= Date.parse(step.round.startedAt)),
    )?.time;
    return {
      ...base,
      route: stepRoute,
      kind: "Failed round",
      since: failedAt ?? step?.round?.startedAt ?? began,
      waiting: null,
      status: step?.actions.includes("retry") ? "Ask AI again" : current.name,
      unread: step?.step.state !== "failed",
    };
  }
  const stops = new Set(
    row.stoppedExecutions?.map((stop) => stop.executionRun),
  );
  const allowed = detail?.executionRuns?.find(
    (r) => stops.has(r.id) && (r.restart.canRestart || r.canResolve),
  );
  if (
    current?.state === "open" &&
    run &&
    step?.step.state === "open" &&
    (current.version === null || current.version === step.current?.number) &&
    !allowed
  ) {
    const status = pendingStatus(step);
    if (
      status !== null &&
      !step.current?.reactions.some((r) => r.person === me)
    ) {
      return {
        ...base,
        route: stepRoute,
        kind: pendingKind(config, run.flow.id, step),
        since:
          lastVersionAt(events, run.id, current.id, step.current?.number) ??
          began,
        waiting: (step.current?.reactions ?? []).filter(
          (r) => r.person !== me && r.reaction === "approve",
        ).length,
        status,
        unread: false,
      };
    }
  }
  if (stops.size > 0) {
    const latest = latestExecution(config, runs);
    const target =
      allowed?.id ??
      (latest && stops.has(latest.id) ? latest.id : null) ??
      row.stoppedExecutions?.[0]?.executionRun;
    const stoppedRun = runs.find((r) => r.id === target);
    const detailRun = detail?.executionRuns?.find((r) => r.id === target);
    const hold = rolloutWaitOf(stoppedRun, detailRun);
    const question =
      latest?.id === target && latest?.execution
        ? questionOrder.find((id) => {
            const square = config.squares[id];
            return (
              square !== undefined &&
              isExecutionSource(square) &&
              square.execution === latest.execution?.id
            );
          })
        : undefined;
    return {
      ...base,
      route:
        question === undefined
          ? hypothesis
          : { screen: "question", id: row.id, question, tab: "engineering" },
      kind: "Execution stopped",
      since:
        stoppedRun?.ending?.at ??
        detailRun?.endedAt ??
        stoppedRun?.startedAt ??
        detailRun?.startedAt ??
        null,
      waiting: null,
      status: hold ? rolloutWaitTitle(hold) : "Follow the execution",
      unread: detail?.executionRuns === undefined || !detailRun,
    };
  }
  return {
    ...base,
    route: stepRoute,
    kind: "Pending item",
    since:
      run && current && current.version !== null
        ? (lastVersionAt(events, run.id, current.id, current.version) ?? began)
        : null,
    waiting: null,
    status: current?.name ?? "Open hypothesis",
    unread: true,
  };
}

export function pendingItems(
  config: PlaybookConfig,
  me: string,
  read: PendingRead,
): readonly Pending[] {
  const { row, detail, events, step, title } = read;
  if (!row.pendingLaunches?.length) return [pendingItem(config, me, read)];

  const launchIds = new Set(row.pendingLaunches.map(({ launch }) => launch));
  const launches = [...launchIds].map((id) => {
    const launch = detail?.launches?.find((view) => view.launch === id);
    const askedAt = launch?.pending
      ? (events?.find((event) => {
          const pending = event.pending;
          return (
            event.type === "launch.progress-changed" &&
            event.launch === id &&
            pending !== null &&
            typeof pending === "object" &&
            "id" in pending &&
            pending.id === launch.pending?.id
          );
        })?.time ?? null)
      : null;
    const available =
      detail !== null &&
      launch !== undefined &&
      offeredLaunchActions(detail, launch).length > 0;
    const status = launch?.decisionPending
      ? "Waiting for the Orchestrator"
      : available
        ? "Decision available"
        : "Follow the launch";
    const item: Pending = {
      artifact: row.id,
      title,
      route: { screen: "launch", id: row.id, launch: id },
      kind: "Launch",
      since: askedAt,
      waiting: null,
      status: `${launchLabel(id, launch?.area)}${launch ? ` · ${launchStageLabel(launch.stage)}` : ""} · ${status}`,
      unread: launch === undefined,
    };
    return {
      item,
      available,
      unknown: launch === undefined || launch.decisionPending,
    };
  });
  const entries = launches
    .filter(({ available }) => available)
    .map(({ item }) => item);

  const stepRow = { ...row, stoppedExecutions: [] };
  const stepItem = pendingItem(config, me, { ...read, row: stepRow });
  if (
    row.flowRun?.step?.state === "failed" ||
    (!stepItem.unread &&
      step &&
      (step.rule.roles.length === 0 ||
        step.rule.roles.some((role) => step.callerRoles?.includes(role))))
  )
    entries.push(stepItem);

  const stops = row.stoppedExecutions?.filter(({ executionRun }) =>
    detail?.executionRuns?.some(
      (run) =>
        run.id === executionRun && (run.restart.canRestart || run.canResolve),
    ),
  );
  if (stops?.length)
    entries.push(
      pendingItem(config, me, {
        ...read,
        row: { ...row, flowRun: null, stoppedExecutions: stops },
        step: null,
      }),
    );

  if (entries.length > 0) return entries;
  const uncertain = launches
    .filter(({ unknown }) => unknown)
    .map(({ item }) => item);
  return uncertain.length > 0
    ? uncertain
    : [
        {
          ...stepItem,
          route: { screen: "hypothesis", id: row.id },
          kind: "Pending item",
          status: "Open hypothesis",
          waiting: null,
        },
      ];
}

const ageOrder = (at: string | null) =>
  at === null ? Number.MAX_SAFE_INTEGER : Date.parse(at);

export function groupPending(
  items: readonly Pending[],
): readonly PendingGroup[] {
  const order = (a: Pending, b: Pending) =>
    (b.waiting ?? -1) - (a.waiting ?? -1) ||
    ageOrder(a.since) - ageOrder(b.since);
  const groups = new Map<string, Pending[]>();
  for (const item of items.toSorted(order)) {
    const group = groups.get(item.kind);
    if (group) group.push(item);
    else groups.set(item.kind, [item]);
  }
  return [...groups].map(([kind, group]) => ({ kind, items: group }));
}

export type Blocked = Readonly<{
  key: string;
  artifact: string;
  title: string;
  text: string;
  since: string | null;
}>;

/** What waits for someone else: open steps I have nothing to do on, and executions that stopped. */
export function waitingOthers(
  config: PlaybookConfig,
  me: string,
  reads: readonly Readonly<{
    step: Step | null;
    artifact: string;
    flow: string;
    title: string;
    since: string | null;
  }>[],
  runs: readonly RunView[],
  titleOf: (artifact: string) => string,
  reportedStops: readonly Blocked[] = [],
): readonly Blocked[] {
  const steps = reads.flatMap(({ step, artifact, flow, title, since }) => {
    if (step === null || step.step.state !== "open") return [];
    const mine =
      pendingStatus(step) !== null &&
      !step.current?.reactions.some((r) => r.person === me);
    if (mine) return [];
    const missingRoles =
      step.rule.missingRoles.length > 0
        ? ` · missing ${step.rule.missingRoles.join(", ")}`
        : "";
    return [
      {
        key: step.flowRun,
        artifact,
        title,
        text: `${kindOf(config, flow, step.step.id)}${missingRoles}`,
        since,
      },
    ];
  });
  const replaced = (r: RunView) =>
    runs.some(
      (later) =>
        later.artifact === r.artifact &&
        later.execution?.id === r.execution?.id &&
        later.startedAt > r.startedAt,
    );
  const stopped = runs
    .filter(
      (r) => (r.state === "cancelled" || r.state === "stopped") && !replaced(r),
    )
    .map((r) => ({
      key: r.id,
      artifact: r.artifact,
      title: titleOf(r.artifact),
      text: "Execution stopped",
      since: r.ending?.at ?? r.startedAt,
    }));
  const waiting = runs.flatMap((r) => {
    const hold = rolloutWaitOf(r);
    if (!hold && !awaitingApproval(r)) return [];
    return [
      {
        key: r.id,
        artifact: r.artifact,
        title: titleOf(r.artifact),
        text: hold ? rolloutWaitTitle(hold) : approvalWaitLabel,
        since: (hold ? r.rolloutWaitAt : r.review?.since) ?? r.startedAt,
      },
    ];
  });
  const known = new Set([...stopped, ...waiting].map((item) => item.key));
  const unrepresented = reportedStops.filter((stop) => !known.has(stop.key));
  return [...steps, ...stopped, ...waiting, ...unrepresented].toSorted(
    (a, b) => ageOrder(a.since) - ageOrder(b.since),
  );
}

/** How many move on their own: AI rounds being written and executions running. */
export const runningAlone = (
  writing: number,
  runs: readonly RunView[],
): number =>
  writing +
  runs.filter(
    (r) => r.state === "running" && !rolloutWaitOf(r) && !awaitingApproval(r),
  ).length;

export const ageBuckets = (sinces: readonly string[], nowMs: number) =>
  (
    [
      ["today", (d: number) => d === 0],
      ["1–2 days", (d: number) => d >= 1 && d <= 2],
      ["3–6 days", (d: number) => d >= 3 && d <= 6],
      ["7 days or more", (d: number) => d >= 7],
    ] as const
  ).map(([label, test]) => ({
    label,
    count: sinces.filter((s) => test(daysBetween(s, nowMs))).length,
  }));

/** Hypotheses that came in and closed per week, the last `weeks` weeks, oldest first. */
export function weeklyFlow(
  config: PlaybookConfig,
  summaries: readonly Summary[],
  nowMs: number,
  weeks = 8,
): readonly Readonly<{ weeksAgo: number; in: number; out: number }>[] {
  const week = (iso: string | null) =>
    iso === null ? -1 : Math.floor(daysBetween(iso, nowMs) / 7);
  return Array.from({ length: weeks }, (_, i) => weeks - 1 - i).map((w) => ({
    weeksAgo: w,
    in: summaries.filter((s) => week(s.artifact.createdAt) === w).length,
    out: summaries.filter(
      (s) => week(closedAt(config, s.artifact, s.state)) === w,
    ).length,
  }));
}

const median = (values: readonly number[]): number | null => {
  if (values.length === 0) return null;
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? null;
};

const days = (
  from: string | null | undefined,
  to: string | null | undefined,
): number | null =>
  from && to
    ? Math.max(0, (Date.parse(to) - Date.parse(from)) / 86_400_000)
    : null;

export type Speed = Readonly<{
  months: readonly string[];
  ideaToDecision: readonly (number | null)[];
  decisionToLearning: readonly (number | null)[];
}>;

/** Median days from the idea to the decision, and from the decision to the learning, by month of the later date. */
export function cycleSpeed(
  config: PlaybookConfig,
  artifacts: readonly Artifact[],
  nowMs: number,
  monthsBack = 6,
): Speed {
  const now = new Date(nowMs);
  const months = Array.from({ length: monthsBack }, (_, i) => {
    const d = new Date(
      Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth() - (monthsBack - 1 - i),
        1,
      ),
    );
    return d.toISOString().slice(0, 7);
  });
  const by = (
    pick: (a: Artifact) => readonly [number | null, string | null | undefined],
  ) =>
    months.map((m) =>
      median(
        artifacts.flatMap((a) => {
          const [value, at] = pick(a);
          return value !== null && at?.startsWith(m) ? [value] : [];
        }),
      ),
    );
  return {
    months,
    ideaToDecision: by((a) => {
      const end = runOf(a, config.roles.decision)?.finishedAt;
      return [days(runOf(a, config.roles.idea)?.startedAt, end), end];
    }),
    decisionToLearning: by((a) => {
      const end = runOf(a, config.roles.learning)?.finishedAt;
      return [days(runOf(a, config.roles.decision)?.finishedAt, end), end];
    }),
  };
}

/** Share of decided hypotheses that stopped, when every decision is a known choice; else why not. */
export function stoppedShare(
  config: PlaybookConfig,
  summaries: readonly Summary[],
  extrasOf: (artifact: string) => ArtifactExtras,
): Readonly<{ value: number | null; missing: string | null }> {
  const decided = summaries.filter(
    (s) => runOf(s.artifact, config.roles.decision)?.state === "finished",
  );
  if (decided.some((s) => extrasOf(s.artifact.id).decision.kind === "missing"))
    return { value: null, missing: reasons.decision };
  if (decided.length === 0) return { value: null, missing: null };
  return {
    value: Math.round(
      (decided.filter((s) => s.state === "stopped").length / decided.length) *
        100,
    ),
    missing: null,
  };
}

/** Share of hypotheses that reached production whose signal went missing or ended inconclusive. */
export function weakSignalShare(
  summaries: readonly Summary[],
  extrasOf: (artifact: string) => ArtifactExtras,
): Readonly<{ value: number | null; missing: string | null }> {
  const live = summaries.filter(
    (s) => s.state === "live" || s.state === "learned",
  );
  if (
    live.some(
      (s) =>
        extrasOf(s.artifact.id).signal.kind === "missing" &&
        extrasOf(s.artifact.id).outcome.kind === "missing",
    )
  )
    return { value: null, missing: reasons.signal };
  if (live.length === 0) return { value: null, missing: null };
  const weak = live.filter((s) => {
    const x = extrasOf(s.artifact.id);
    const outcome = x.outcome.kind === "known" ? x.outcome.value : null;
    const gaps =
      x.signal.kind === "known" &&
      x.signal.value.series.some((v) => v === null);
    return outcome === "inconclusive" || gaps;
  });
  return {
    value: Math.round((weak.length / live.length) * 100),
    missing: null,
  };
}

/** Hypotheses, not quick fixes. */
export const hypotheses = (
  config: PlaybookConfig,
  artifacts: readonly Artifact[],
): readonly Artifact[] => artifacts.filter((a) => isHypothesis(config, a));

// The execution runs of an initiative, built from its activity events
// (Quatilo's Studio API, `GET /artifacts/{id}/events` and its stream): the
// reducer of src/domain/artifact-events.ts keeps the events once each, in
// position order, and these pure functions read the runs out of them. The
// rollout wait is distinct from a terminal stop or a launch decision.
import type {
  ArtifactEvent,
  ExecutionRunView,
  Json,
  RolloutWait,
} from "../domain/api.ts";
import {
  readRolloutWait,
  rolloutWaitTitle,
} from "../domain/artifact-events.ts";
import type { Tone } from "../domain/artifacts.ts";
import { duration, names } from "../domain/words.ts";

export type Outcome = "done" | "failed" | "needs";

export type Attempt = Readonly<{
  /** The run's start number: 1, 2, 3… across all of its steps. */
  start: number;
  step: string;
  startedAt: string;
  endedAt: string | null;
  outcome: Outcome | null;
  need: string | null;
  /** The step that sent the work back here, when this start followed a return. */
  after: Readonly<{ from: string; returns: number; max: number }> | null;
}>;

export type StepState = "running" | "done" | "failed" | "needs";

export type StepView = Readonly<{
  id: string;
  state: StepState;
  attempts: readonly Attempt[];
  /** How many times the work came back to this step, and its limit, from the last return. */
  returns: Readonly<{ count: number; max: number }> | null;
}>;

export type PullView = Readonly<{
  service: string;
  repository: string;
  number: number;
  url: string;
  merged: boolean;
  commit: string | null;
}>;

export type RunState =
  | "running"
  | "finished"
  | "cancelled"
  | "stopped"
  | "resolved";

type Resolution = Readonly<{
  request: string;
  position: string;
  status: "pending" | "rejected" | "resolved";
}>;

export type Ending = Readonly<{
  /** `finished`, or the Orchestrator's category: needs, limit, failed, setup… */
  kind: string;
  need: string | null;
  merged: readonly string[];
  at: string;
}>;

export type RunView = Readonly<{
  id: string;
  artifact: string;
  execution: Readonly<{ id: string; name: string; version: number }> | null;
  state: RunState;
  startedAt: string;
  ending: Ending | null;
  /** Steps in the order they first started; a step not started yet is not known. */
  steps: readonly StepView[];
  pulls: readonly PullView[];
  /** Whether the run waits for a person to review its pull request (execution-review.wait-changed), and since when. */
  review: Readonly<{ waiting: boolean; since: string }> | null;
  rolloutWait?: RolloutWait | null;
  rolloutWaitAt?: string;
  resolution?: Resolution;
}>;

const str = (value: Json | undefined): string | null =>
  typeof value === "string" ? value : null;
const num = (value: Json | undefined): number | null =>
  typeof value === "number" && Number.isFinite(value) ? value : null;
const strings = (value: Json | undefined): readonly string[] =>
  Array.isArray(value)
    ? value.filter((v): v is string => typeof v === "string")
    : [];

type Draft = {
  id: string;
  artifact: string;
  execution: RunView["execution"];
  state: RunState;
  startedAt: string;
  ending: Ending | null;
  steps: Map<string, { attempts: Attempt[]; returns: StepView["returns"] }>;
  pending: Map<string, NonNullable<Attempt["after"]>>;
  pulls: Map<string, PullView>;
  review: RunView["review"];
  rolloutWait?: RolloutWait | null;
  rolloutWaitAt?: string;
  resolution?: Resolution;
};

const isExecutionEvent = (event: ArtifactEvent): boolean =>
  (event.type.startsWith("execution-") &&
    event.type !== "execution-run.restart-requested") ||
  event.type.startsWith("pull-request.") ||
  event.type === "run.pull-request-ready";

function applyResolution(run: Draft, event: ArtifactEvent) {
  if (run.state !== "stopped" || run.artifact !== event.artifact) return;
  if (event.type === "execution-run.resolution-requested") {
    const request = str(event.factId);
    if (request && request !== run.resolution?.request)
      run.resolution = { request, position: event.position, status: "pending" };
    return;
  }
  const resolution = run.resolution;
  if (resolution?.status !== "pending" || event.request !== resolution.request)
    return;
  if (event.type === "execution-run.resolved") {
    run.resolution = { ...resolution, status: "resolved" };
    run.state = "resolved";
  } else {
    run.resolution = { ...resolution, status: "rejected" };
  }
}

/** "owner/repo" of a repository URL such as https://github.com/owner/repo.git; other text as it is. */
export const repositoryName = (repository: string): string =>
  repository
    .replace(/^https?:\/\/[^/]+\//, "")
    .replace(/\/+$/, "")
    .replace(/\.git$/, "");

/** The repository of a pull request URL such as https://github.com/owner/repo/pull/4. */
const repositoryOf = (url: string): string =>
  url.match(/^https?:\/\/[^/]+\/([^/]+\/[^/]+)\/pull\//)?.[1] ?? "";

/** Every execution run the events tell of, in the order they started. */
export function executionRuns(events: readonly ArtifactEvent[]): RunView[] {
  const runs = new Map<string, Draft>();
  // run.pull-request-ready names the work item (runId); Studio adds the
  // execution run when it is unambiguous (Quatilo PR #59). Without it, the
  // execution step that started that work item tells which run it is.
  const byWorkItem = new Map<string, string>();
  for (const event of events)
    if (event.type === "execution-step.started") {
      const item = str(event.workItem);
      const run = str(event.executionRun);
      if (item !== null && run !== null) byWorkItem.set(item, run);
    }
  const runOf = (event: ArtifactEvent): Draft | null => {
    const id =
      event.type === "run.pull-request-ready"
        ? (str(event.executionRun) ??
          byWorkItem.get(str(event.runId) ?? "") ??
          null)
        : str(event.executionRun);
    if (id === null) return null;
    let run = runs.get(id);
    if (run === undefined) {
      run = {
        id,
        artifact: event.artifact,
        execution: null,
        state: "running",
        startedAt: event.time,
        ending: null,
        steps: new Map(),
        pending: new Map(),
        pulls: new Map(),
        review: null,
      };
      runs.set(id, run);
    }
    return run;
  };
  for (const event of events) {
    if (!isExecutionEvent(event)) continue;
    if (
      event.type === "execution-run.resolution-requested" ||
      event.type === "execution-run.resolution-rejected" ||
      event.type === "execution-run.resolved"
    ) {
      const run = runs.get(str(event.executionRun) ?? "");
      if (run) applyResolution(run, event);
      continue;
    }
    const run = runOf(event);
    if (run === null) continue;
    switch (event.type) {
      case "execution-run.started": {
        const e = event.execution;
        if (e !== null && typeof e === "object" && !Array.isArray(e)) {
          const named = e as Readonly<Record<string, Json>>;
          run.execution = {
            id: str(named.id) ?? "",
            name: str(named.name) ?? "",
            version: num(named.version) ?? 0,
          };
        }
        run.startedAt = event.time;
        break;
      }
      case "execution-step.started": {
        const step = str(event.step);
        const start = num(event.start);
        if (step === null || start === null) break;
        const entry = run.steps.get(step) ?? { attempts: [], returns: null };
        if (entry.attempts.some((a) => a.start === start)) break;
        entry.attempts.push({
          start,
          step,
          startedAt: event.time,
          endedAt: null,
          outcome: null,
          need: null,
          after: run.pending.get(step) ?? null,
        });
        run.pending.delete(step);
        run.steps.set(step, entry);
        break;
      }
      case "execution-step.ended": {
        const step = str(event.step);
        const start = num(event.start);
        const entry = step === null ? undefined : run.steps.get(step);
        const index = entry?.attempts.findIndex((a) => a.start === start) ?? -1;
        if (entry === undefined || index < 0) break;
        const outcome = str(event.outcome);
        entry.attempts[index] = {
          ...(entry.attempts[index] as Attempt),
          endedAt: event.time,
          outcome:
            outcome === "done" || outcome === "failed" || outcome === "needs"
              ? outcome
              : null,
          need: str(event.need),
        };
        break;
      }
      case "execution-step.sent-back": {
        const from = str(event.from);
        const to = str(event.to);
        const returns = num(event.returns);
        const max = num(event.max);
        if (from === null || to === null || returns === null || max === null)
          break;
        run.pending.set(to, { from, returns, max });
        const entry = run.steps.get(to) ?? { attempts: [], returns: null };
        entry.returns = { count: returns, max };
        run.steps.set(to, entry);
        break;
      }
      case "execution-review.wait-changed":
        run.review = { waiting: event.waiting === true, since: event.time };
        break;
      case "execution-rollout.wait-changed":
        run.rolloutWait = readRolloutWait(event.pending);
        run.rolloutWaitAt = event.time;
        break;
      case "run.pull-request-ready":
      case "pull-request.branch-updated":
      case "pull-request.merged": {
        const service = str(event.service);
        const number = num(event.number);
        if (service === null || number === null) break;
        const key = `${service}#${number}`;
        const before = run.pulls.get(key);
        const url = str(event.url) ?? before?.url ?? "";
        run.pulls.set(key, {
          service,
          repository: repositoryName(
            str(event.repository) ?? before?.repository ?? repositoryOf(url),
          ),
          number,
          url,
          merged:
            event.type === "pull-request.merged" || (before?.merged ?? false),
          commit: str(event.commit) ?? before?.commit ?? null,
        });
        break;
      }
      case "execution-run.finished":
        run.review = null;
        run.state = "finished";
        run.ending = {
          kind: "finished",
          need: null,
          merged: strings(event.merged),
          at: event.time,
        };
        break;
      case "execution-run.cancelled":
        run.state = "cancelled";
        run.ending = {
          kind: str(event.kind) ?? "unknown",
          need: str(event.need),
          merged: [],
          at: event.time,
        };
        break;
      case "execution-run.stopped":
        run.state = "stopped";
        run.ending = {
          kind: str(event.kind) ?? "unknown",
          need: null,
          merged: strings(event.merged),
          at: event.time,
        };
        break;
    }
  }
  return [...runs.values()].map((run) => ({
    id: run.id,
    artifact: run.artifact,
    execution: run.execution,
    state: run.state,
    startedAt: run.startedAt,
    ending: run.ending,
    steps: [...run.steps.entries()]
      .filter(([, s]) => s.attempts.length > 0)
      .map(([id, s]) => ({
        id,
        attempts: [...s.attempts],
        returns: s.returns,
        state: stepState(s.attempts),
      })),
    pulls: [...run.pulls.values()],
    review: run.state === "running" ? run.review : null,
    ...(run.rolloutWait === undefined
      ? {}
      : {
          rolloutWait: run.state === "running" ? run.rolloutWait : null,
          rolloutWaitAt: run.rolloutWaitAt,
        }),
    ...(run.resolution ? { resolution: run.resolution } : {}),
  }));
}

export function restartActivity(
  events: readonly ArtifactEvent[],
  request?: Readonly<{ run: string; since: string }>,
): "waiting" | "started" | "archived" | null {
  const asked = events.findLastIndex(
    (event) =>
      event.type === "execution-run.restart-requested" &&
      event.mode === "from-scratch" &&
      typeof event.executionRun === "string" &&
      (request === undefined ||
        (event.executionRun === request.run &&
          BigInt(event.position) > BigInt(request.since))),
  );
  const restart = events[asked];
  if (restart === undefined) {
    return request !== undefined &&
      events.some(
        (event) =>
          event.type === "artifact.archived" &&
          BigInt(event.position) > BigInt(request.since),
      )
      ? "archived"
      : null;
  }
  const execution = str(restart.execution);
  const settled = events
    .slice(asked + 1)
    .find(
      (event) =>
        event.type === "artifact.archived" ||
        (event.type === "execution-run.started" &&
          typeof event.executionRun === "string" &&
          event.executionRun !== restart.executionRun &&
          execution !== null &&
          (event.execution as Readonly<{ id?: Json }> | null)?.id ===
            execution),
    );
  if (settled === undefined) return "waiting";
  return settled.type === "artifact.archived" ? "archived" : "started";
}

function stepState(attempts: readonly Attempt[]): StepState {
  const last = attempts.at(-1);
  if (last === undefined || last.outcome === null) return "running";
  return last.outcome === "done"
    ? "done"
    : last.outcome === "needs"
      ? "needs"
      : "failed";
}

const stepNames: Readonly<Record<string, string>> = {
  implement: "Implement",
  validate: "Validate",
  merge: "Merge",
  review: "Review",
  deploy: "Deploy",
};

/** A step's name as people read it: the events give ids only. */
export const stepName = (id: string): string =>
  stepNames[id] ?? id.replaceAll("-", " ");

const needs: Readonly<Record<string, string>> = {
  decision: "a decision",
  input: "some information",
  "plan-change": "a change to the plan",
};

export const needText = (need: string | null): string =>
  need === null ? "something" : (needs[need] ?? need);

const endings: Readonly<Record<string, string>> = {
  failed: "Failed",
  needs: "Waiting for a decision",
  limit: "Stopped at the limit",
  approval: "Approval refused",
  "nothing-to-merge": "Nothing to merge",
  "merge-timeout": "Merge without an answer",
  "merge-refused": "Merge refused",
  setup: "Invalid setup",
  "partial-merge": "Partial merge",
  "merge-unknown": "Merge not confirmed",
};

/** What a run waiting for its pull request's approval says, everywhere. */
export const approvalWaitLabel = "Waiting for approval on GitHub";

export function rolloutWaitOf(
  run: RunView | undefined,
  detail?: ExecutionRunView,
): RolloutWait | null {
  if (
    (run && run.state !== "running") ||
    (detail && detail.state !== "going" && detail.state !== "stopped")
  )
    return null;
  const projected = readRolloutWait(detail?.rolloutWait);
  if (run?.rolloutWait === undefined) return projected;
  return projected &&
    detail?.endedAt &&
    run.rolloutWaitAt &&
    Date.parse(detail.endedAt) > Date.parse(run.rolloutWaitAt)
    ? projected
    : run.rolloutWait;
}

/** The run is waiting for a person to approve its pull request on GitHub. */
export const awaitingApproval = (run: RunView): boolean =>
  run.state === "running" && !run.rolloutWait && run.review?.waiting === true;

/**
 * How the run's validation step ended, from its attempts only: never a count
 * of examples, which the events do not carry.
 */
export function validationSummary(
  run: RunView,
  stepId: string,
): Readonly<{ text: string; tone: Tone }> {
  const step = run.steps.find((s) => s.id === stepId);
  const last = step?.attempts.at(-1);
  if (step === undefined || last === undefined)
    return { text: "Validation has not started", tone: "neutral" };
  const tries =
    step.attempts.length === 1
      ? "1 attempt"
      : `${step.attempts.length} attempts`;
  switch (last.outcome) {
    case "done":
      return { text: `Validation finished · ${tries}`, tone: "green" };
    case "failed":
      return {
        text: `Validation failed on attempt ${step.attempts.length}`,
        tone: "red",
      };
    case "needs":
      return {
        text: `Validation needs ${needText(last.need)}`,
        tone: "amber",
      };
    default:
      return run.state === "running"
        ? { text: `Validating · ${tries}`, tone: "blue" }
        : { text: "Validation was interrupted", tone: "neutral" };
  }
}

export const stepStateLabel: Readonly<Record<StepState, string>> = {
  running: "Running",
  done: "Done",
  failed: "Failed",
  needs: "Waiting for a decision",
};

export const stepStateTone: Readonly<Record<StepState, Tone>> = {
  running: "blue",
  done: "green",
  failed: "red",
  needs: "amber",
};

/** The run's tag: running, integrated, or why it stopped. */
export function runTag(run: RunView): Readonly<{ label: string; tone: Tone }> {
  if (run.state === "running" && run.rolloutWait)
    return { label: rolloutWaitTitle(run.rolloutWait), tone: "amber" };
  if (awaitingApproval(run)) return { label: approvalWaitLabel, tone: "amber" };
  if (run.state === "running") return { label: "Running", tone: "blue" };
  if (run.state === "resolved") return { label: "Resolved", tone: "neutral" };
  if (run.state === "finished")
    return {
      label: (run.ending?.merged.length ?? 0) > 0 ? "Merged" : "Finished",
      tone: "green",
    };
  const kind = run.ending?.kind ?? "unknown";
  const label = endings[kind] ?? "Stopped";
  return {
    label,
    tone:
      kind === "needs" ? "amber" : run.state === "stopped" ? "amber" : "red",
  };
}

/** Why the run ended, in a short sentence; null while it runs. */
export function endingText(run: RunView): string | null {
  const ending = run.ending;
  if (ending === null) return null;
  if (ending.kind === "finished")
    return ending.merged.length > 0
      ? `PRs merged: ${names([...ending.merged])}.`
      : "Execution finished.";
  if (ending.kind === "needs")
    return `The session needs ${needText(ending.need)} to go on.`;
  if (ending.kind === "limit")
    return "A step came back up to the allowed limit.";
  if (ending.kind === "partial-merge")
    return ending.merged.length > 0
      ? `Part was already merged (${names([...ending.merged])}); nothing is reverted on its own.`
      : "Partial merge.";
  if (ending.kind === "merge-unknown" && ending.merged.length > 0)
    return `Merge not confirmed. PRs merged: ${names([...ending.merged])}.`;
  return `${endings[ending.kind] ?? "Stopped"}.`;
}

/** The step the run is on: the running one, else the last one that started. */
export function currentStep(run: RunView): StepView | null {
  return (
    run.steps.find((s) => s.state === "running") ??
    run.steps
      .toSorted(
        (a, b) =>
          (b.attempts.at(-1)?.start ?? 0) - (a.attempts.at(-1)?.start ?? 0),
      )
      .at(0) ??
    null
  );
}

/** The run's line in a list: `Validate · attempt 2`, or how it ended. */
export function runLine(run: RunView): string {
  if (run.state === "resolved") return "Resolved";
  if (run.state === "finished")
    return (run.ending?.merged.length ?? 0) > 0 ? "PRs merged" : "Finished";
  const step = currentStep(run);
  if (step === null) return "Starting";
  const tries = step.attempts.length;
  const name = stepName(step.id);
  return tries > 1 ? `${name} · attempt ${tries}` : name;
}

/** How many times the work came back to a step, against its limit. */
export const returnsText = (step: StepView): string | null =>
  step.returns === null
    ? null
    : `${step.returns.count} of ${step.returns.max} ${step.returns.max === 1 ? "fix" : "fixes"}`;

/** How long the run took, or has taken so far. */
export function elapsed(run: RunView, nowMs: number): string {
  const start = Date.parse(run.startedAt);
  if (Number.isNaN(start)) return "";
  const end = run.ending === null ? nowMs : Date.parse(run.ending.at);
  return Number.isNaN(end) ? "" : duration(end - start);
}

export type TimelineEntry = Readonly<{
  key: string;
  /** The attempt's number within its step: 1, 2, 3… */
  attemptNumber: number;
  stepName: string;
  attempt: Attempt;
  cause: string;
  result: string;
  tone: Tone;
  took: string | null;
}>;

function result(
  a: Attempt,
  run: RunView,
): Readonly<{ text: string; tone: Tone }> {
  switch (a.outcome) {
    case "done":
      return { text: "Done", tone: "green" };
    case "failed":
      return { text: "Failed", tone: "red" };
    case "needs":
      return { text: `Needs ${needText(a.need)}`, tone: "amber" };
    default:
      if (awaitingApproval(run))
        return { text: approvalWaitLabel, tone: "amber" };
      return run.state === "running"
        ? { text: "Running", tone: "blue" }
        : { text: "Interrupted", tone: "neutral" };
  }
}

/** Every step start, newest first, with why it ran and how it ended. */
export function timeline(
  run: RunView,
  nowMs: number,
): readonly TimelineEntry[] {
  return run.steps
    .flatMap((s) =>
      s.attempts.map((a, index) => {
        const out = result(a, run);
        const start = Date.parse(a.startedAt);
        const end =
          a.endedAt === null
            ? run.ending === null
              ? nowMs
              : Date.parse(run.ending.at)
            : Date.parse(a.endedAt);
        return {
          key: `${s.id}/${a.start}`,
          attemptNumber: index + 1,
          stepName: stepName(s.id),
          attempt: a,
          cause:
            a.after === null
              ? ""
              : `Fix requested by ${stepName(a.after.from)} · ${a.after.returns} of ${a.after.max}`,
          result: out.text,
          tone: out.tone,
          took:
            Number.isNaN(start) || Number.isNaN(end)
              ? null
              : duration(end - start),
        };
      }),
    )
    .toSorted((a, b) => b.attempt.start - a.attempt.start);
}

export type RunGroups = Readonly<{
  attention: readonly RunView[];
  running: readonly RunView[];
  finished: readonly RunView[];
  others: readonly RunView[];
}>;

/** Stopped runs that need someone first (unless a later run replaced them), then running, integrated, the rest. */
export function groups(runs: readonly RunView[]): RunGroups {
  const newest = runs.toSorted((a, b) =>
    b.startedAt.localeCompare(a.startedAt),
  );
  const replaced = (r: RunView) =>
    newest.some(
      (later) =>
        later.artifact === r.artifact &&
        later.execution?.id === r.execution?.id &&
        later.startedAt > r.startedAt,
    );
  const stopped = (r: RunView) =>
    r.state === "cancelled" || r.state === "stopped";
  return {
    attention: newest.filter(
      (r) =>
        (stopped(r) && !replaced(r)) ||
        Boolean(rolloutWaitOf(r)) ||
        awaitingApproval(r),
    ),
    running: newest.filter(
      (r) => r.state === "running" && !rolloutWaitOf(r) && !awaitingApproval(r),
    ),
    finished: newest.filter((r) => r.state === "finished"),
    others: newest.filter(
      (r) => r.state === "resolved" || (stopped(r) && replaced(r)),
    ),
  };
}

export type ActivityLine = Readonly<{
  position: string;
  time: string;
  text: string;
  tone: Tone;
}>;

/**
 * An activity event in one line of plain English, with `stepOf` naming a flow
 * step by its flow run and id; null for an event the page does not show.
 */
export function activityLine(
  event: ArtifactEvent,
  stepOf: (flowRun: string | null, step: string) => string,
): ActivityLine | null {
  const person = str(event.person);
  const who = person === null ? "" : `${person} · `;
  const flowRun = str(event.flowRun);
  const step = str(event.step);
  const n = num(event.number);
  const named = (s: string | null) => (s === null ? "" : stepOf(flowRun, s));
  const flowName = (v: Json | undefined) =>
    v !== null && typeof v === "object" && !Array.isArray(v)
      ? (str((v as Readonly<Record<string, Json>>).name) ?? "")
      : (str(v) ?? "");
  const line = (text: string, tone: Tone = "neutral"): ActivityLine => ({
    position: event.position,
    time: event.time,
    text,
    tone,
  });
  switch (event.type) {
    case "flow-run.started":
      return line(`${who}started ${flowName(event.flow) || "a flow"}`);
    case "flow-run.finished":
      return line("Flow finished", "green");
    case "version.recorded":
      return line(`${named(step)}: v${n ?? "?"} opened`);
    case "version.approved":
      return line(`${who}approved ${named(step)} v${n ?? "?"}`, "green");
    case "version.revision-requested":
      return line(`${who}requested changes to ${named(step)}`, "amber");
    case "round.failed":
      return line(`AI failed on ${named(step)}`, "red");
    case "step.finished":
      return line(`${named(step)} finished`, "green");
    case "execution-run.started":
      return line("Execution started", "blue");
    case "execution-step.started":
      return line(`${stepName(step ?? "")} started`, "blue");
    case "execution-step.ended": {
      const outcome = str(event.outcome);
      return outcome === "done"
        ? line(`${stepName(step ?? "")} done`, "green")
        : outcome === "needs"
          ? line(
              `${stepName(step ?? "")} needs ${needText(str(event.need))}`,
              "amber",
            )
          : line(`${stepName(step ?? "")} failed`, "red");
    }
    case "execution-step.sent-back":
      return line(
        `${stepName(str(event.from) ?? "")} sent it back to ${stepName(str(event.to) ?? "")}`,
        "amber",
      );
    case "pull-request.branch-updated":
      return line(
        `PR ${str(event.service) ?? ""} #${num(event.number) ?? "?"} updated`,
      );
    case "pull-request.merged":
      return line(
        `PR ${str(event.service) ?? ""} #${num(event.number) ?? "?"} merged`,
        "green",
      );
    case "run.pull-request-ready":
      return line(
        `PR ${str(event.service) ?? ""} #${num(event.number) ?? "?"} ${event.opened === true ? "opened" : "updated"}`,
        "blue",
      );
    case "execution-review.wait-changed":
      return event.waiting === true
        ? line("Waiting for the PR review", "amber")
        : line("PR review done", "green");
    case "execution-run.finished":
      return line(
        strings(event.merged).length > 0
          ? "Execution merged"
          : "Execution finished",
        "green",
      );
    case "execution-run.cancelled":
    case "execution-run.stopped":
      return line(
        `Execution stopped: ${(endings[str(event.kind) ?? ""] ?? "unknown reason").toLowerCase()}`,
        str(event.kind) === "needs" ? "amber" : "red",
      );
    case "execution-run.resolution-requested":
      return line(`${who}asked to resolve the execution`);
    case "execution-run.resolution-rejected":
      return line("Resolution request refused", "amber");
    case "execution-run.resolved":
      return line("Execution resolved");
    default:
      return null;
  }
}

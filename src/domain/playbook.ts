// The hypothesis as a playbook: three rows that follow the process (Define,
// Build, Launch), three questions per row, and the decision between
// Define and Build. Each square is exactly one source: one step of a flow
// (never the same step in two squares), or one automatic thing of the
// Orchestrator. A flow's steps take consecutive squares in the flow's order,
// and a square opens only once its source exists. Which flows and steps they
// are comes from the workspace's playbook.json, never from this code.

import { type RunView, rolloutWaitOf } from "../executions/model.ts";
import type { Artifact, FlowRun, Json, Step } from "./api.ts";
import { rolloutWaitTitle } from "./artifact-events.ts";
import type {
  ArtifactExtras,
  DecisionChoice,
  LearningOutcome,
} from "./extras.ts";
import { emptyLaunches } from "./launch.ts";
import { count } from "./words.ts";

export type Row = "define" | "build" | "launch";

export type QuestionId =
  | "why"
  | "what-we-know"
  | "how-we-know"
  | "what"
  | "how-built"
  | "good-enough"
  | "how-it-ships"
  | "what-people-do"
  | "what-we-learned";

export type Question = Readonly<{
  id: QuestionId;
  row: Row;
  text: string;
  /** Answered by the Orchestrator, not by a person: drawn as automatic. */
  automatic: boolean;
  /** Where its answer comes from, shown on top of its screen. */
  origin: string;
  /** What has to exist before it opens. */
  unlock: string;
  decides: string;
}>;

/** A step field that answers a square. */
export type StepSource = Readonly<{
  flow: string;
  step: string;
  field: string;
  /** What the square shows, labelled, while `field` has no answer yet. */
  fallback?: Readonly<{ field: string; label: string }>;
}>;
/** A whole Orchestrator execution (all its steps), from the artifact's activity events; `validation` names its validating step. */
export type ExecutionSource = Readonly<{
  execution: string;
  validation?: string;
}>;
export type SquareSource = StepSource | ExecutionSource;

export const isExecutionSource = (s: SquareSource): s is ExecutionSource =>
  "execution" in s;

/**
 * Which workspace flows, steps and fields feed the playbook: one file per
 * workspace (`playbook.json`), so the model never names a flow. A square has
 * one source; no step is in two squares.
 */
export type PlaybookConfig = Readonly<{
  roles: Readonly<{
    idea: string;
    decision: string;
    build: string;
    learning: string;
    fix: string;
  }>;
  /** The hypothesis as one sentence, under its title. */
  statement: StepSource | null;
  /** How strong the evidence was when the idea came in. */
  evidence: StepSource | null;
  squares: Readonly<Partial<Record<QuestionId, SquareSource>>>;
  decision: StepSource & Readonly<{ rationale: string }>;
  riskFlags: StepSource | null;
  /** The action an open step asks of a person, by `flow/step`. */
  actions: Readonly<Record<string, string>>;
  /** Executions' names in the app's words, by execution id; the API's name otherwise. */
  executionNames: Readonly<Record<string, string>>;
}>;

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === "string" && v !== "";
const stepSource = (v: unknown): StepSource | null =>
  isObject(v) && isText(v.flow) && isText(v.step) && isText(v.field)
    ? {
        flow: v.flow,
        step: v.step,
        field: v.field,
        ...(isObject(v.fallback) &&
        isText(v.fallback.field) &&
        isText(v.fallback.label)
          ? { fallback: { field: v.fallback.field, label: v.fallback.label } }
          : {}),
      }
    : null;

/** Reads the playbook file; the problems when it does not fit the shape. */
export function readPlaybook(
  value: unknown,
): PlaybookConfig | readonly string[] {
  const problems: string[] = [];
  if (!isObject(value)) return ["the playbook file is not an object"];
  const roles = isObject(value.roles) ? value.roles : {};
  for (const r of ["idea", "decision", "build", "learning", "fix"])
    if (!isText(roles[r])) problems.push(`missing role ${r}`);
  const decision = stepSource(value.decision);
  const rationale = isObject(value.decision) ? value.decision.rationale : null;
  if (decision === null || !isText(rationale))
    problems.push("missing decision");
  const squares: Partial<Record<QuestionId, SquareSource>> = {};
  for (const [q, s] of Object.entries(
    isObject(value.squares) ? value.squares : {},
  )) {
    if (!isQuestion(q)) {
      problems.push(`unknown square: ${q}`);
      continue;
    }
    const step = stepSource(s);
    if (step !== null) squares[q] = step;
    else if (
      isObject(s) &&
      isText(s.execution) &&
      Object.keys(s).every((k) => k === "execution" || k === "validation") &&
      (s.validation === undefined || isText(s.validation))
    )
      squares[q] = {
        execution: s.execution,
        ...(isText(s.validation) ? { validation: s.validation } : {}),
      };
    else
      problems.push(
        `${q}: a square has one source only (a step or an execution)`,
      );
  }
  // One step, one square: the decision band counts as a square.
  const seen = new Map<string, string>();
  for (const [q, s] of [
    ...Object.entries(squares),
    ...(decision ? [["decision", decision] as const] : []),
  ] as [string, SquareSource][]) {
    if (isExecutionSource(s)) continue;
    const key = `${s.flow} · ${s.step}`;
    const other = seen.get(key);
    if (other !== undefined)
      problems.push(`step ${key} is in two squares: ${other} and ${q}`);
    else seen.set(key, q);
  }
  const actions: Record<string, string> = {};
  for (const [k, v] of Object.entries(
    isObject(value.actions) ? value.actions : {},
  ))
    if (isText(v)) actions[k] = v;
  if (problems.length > 0 || decision === null || !isText(rationale))
    return problems;
  return {
    roles: roles as PlaybookConfig["roles"],
    statement: stepSource(value.statement),
    evidence: stepSource(value.evidence),
    squares,
    decision: { ...decision, rationale },
    riskFlags: stepSource(value.riskFlags),
    actions,
    executionNames: Object.fromEntries(
      Object.entries(
        isObject(value.executionNames) ? value.executionNames : {},
      ).filter((e): e is [string, string] => isText(e[1])),
    ),
  };
}

/** Squares whose flow or step the workspace does not have: shown locked with this note. */
export function workspaceGaps(
  config: PlaybookConfig,
  flows: readonly Readonly<{
    id: string;
    steps: readonly Readonly<{ id: string }>[];
  }>[],
): ReadonlyMap<QuestionId, string> {
  const gaps = new Map<QuestionId, string>();
  for (const [q, s] of Object.entries(config.squares) as [
    QuestionId,
    SquareSource,
  ][]) {
    if (isExecutionSource(s)) continue;
    const flow = flows.find((f) => f.id === s.flow);
    if (flow === undefined || !flow.steps.some((st) => st.id === s.step))
      gaps.set(q, `The workspace has no step ${s.flow} · ${s.step}`);
  }
  return gaps;
}

export const rows: readonly Readonly<{ id: Row; name: string; sub: string }>[] =
  [
    { id: "define", name: "Define", sub: "idea, evidence and decision" },
    { id: "build", name: "Build", sub: "spec, plan and execution" },
    { id: "launch", name: "Launch", sub: "rollout, signal and learning" },
  ];

export const questions: Readonly<Record<QuestionId, Question>> = {
  why: {
    id: "why",
    row: "define",
    text: "Why does it matter?",
    automatic: false,
    origin: "flow idea · step register",
    unlock: "Opens with the idea",
    decides: "Product",
  },
  "how-we-know": {
    id: "how-we-know",
    row: "define",
    text: "How will we know it worked?",
    automatic: false,
    origin: "flow idea · step frame",
    unlock: "After the idea is registered",
    decides: "Product",
  },
  "what-we-know": {
    id: "what-we-know",
    row: "define",
    text: "What do we already know?",
    automatic: false,
    origin: "flow bet · step evidence",
    unlock: "After the idea is framed",
    decides: "Product and engineering, with hidden verdicts",
  },
  what: {
    id: "what",
    row: "build",
    text: "What changes?",
    automatic: false,
    origin: "flow change · step spec",
    unlock: "After the decision to build",
    decides: "Product and engineering",
  },
  "how-built": {
    id: "how-built",
    row: "build",
    text: "How is it built?",
    automatic: false,
    origin: "flow change · step plan",
    unlock: "After the spec is approved",
    decides: "Engineering",
  },
  "good-enough": {
    id: "good-enough",
    row: "build",
    text: "Is it good enough?",
    automatic: true,
    origin: "Orchestrator execution: implement and validate",
    unlock: "After the plan is approved",
    decides:
      "Automatic: checks; engineering when it touches payments, data or sign-in",
  },
  "how-it-ships": {
    id: "how-it-ships",
    row: "launch",
    text: "How does it ship?",
    automatic: true,
    origin: "Studio · launch",
    unlock: "After the execution merges",
    decides: "Automatic guards and recorded decisions",
  },
  "what-people-do": {
    id: "what-people-do",
    row: "launch",
    text: "What do people do?",
    automatic: true,
    origin: "Orchestrator · metric signal against the threshold",
    unlock: "After the rollout starts",
    decides: "Automatic; the hypothesis owner decides when the window ends",
  },
  "what-we-learned": {
    id: "what-we-learned",
    row: "launch",
    text: "What did we learn?",
    automatic: false,
    origin: "flow learning · step read",
    unlock: "After the observation window",
    decides: "Product and engineering",
  },
};

export const grid: Readonly<Record<Row, readonly QuestionId[]>> = {
  define: ["why", "how-we-know", "what-we-know"],
  build: ["what", "how-built", "good-enough"],
  launch: ["how-it-ships", "what-people-do", "what-we-learned"],
};

export const questionOrder: readonly QuestionId[] = [
  ...grid.define,
  ...grid.build,
  ...grid.launch,
];

export const isQuestion = (value: string): value is QuestionId =>
  value in questions;

/**
 * done: answered. waiting: a person has to act. running: AI or the
 * Orchestrator is working. pending: its step is done but what follows it has
 * not started (an approved plan with no execution yet). locked: its source
 * does not exist yet. missing: it exists in the process but Studio's API does
 * not carry it. stopped: the hypothesis stopped before it.
 */
export type CellState =
  | "done"
  | "waiting"
  | "running"
  | "pending"
  | "locked"
  | "missing"
  | "stopped"
  | "resolved";

export type Source =
  | Readonly<{ kind: "step"; flowRun: string; step: string; flow: string }>
  | Readonly<{ kind: "execution"; run: string }>
  | Readonly<{ kind: "orchestrator" }>;

export type Cell = Readonly<{
  question: QuestionId;
  state: CellState;
  /** The short answer, from one field of one version; null when there is none yet. */
  answer: string | null;
  /** The origin of this moment, such as "flow change · step spec · v2". */
  origin: string;
  /** Why it is locked, missing or stopped; or a short status. */
  note: string | null;
  source: Source | null;
}>;

/** The steps read for one artifact, by `flow/step` (the latest run of each flow). */
export type StepReads = ReadonlyMap<string, Step | null>;

export const readKey = (flow: string, step: string) => `${flow}/${step}`;

export type HypothesisState =
  | "defining"
  | "decided"
  | "building"
  | "live"
  | "learned"
  | "stopped";

export const stateName: Readonly<Record<HypothesisState, string>> = {
  defining: "Defining",
  decided: "Decided",
  building: "Building",
  live: "Live",
  learned: "Learned",
  stopped: "Stopped",
};

export const runningStates: readonly HypothesisState[] = [
  "defining",
  "decided",
  "building",
  "live",
];

export const decisionWord: Readonly<Record<DecisionChoice, string>> = {
  build: "Build",
  stop: "Stop",
  reshape: "Reframe",
};

/**
 * The decision in the app's words when the step wrote exactly one of its words
 * (build, stop or reframe); null for any other text.
 * Presentation only: it never decides a state.
 */
export function decisionLabel(text: string | null): string | null {
  const word = text?.trim().toLowerCase().replace(/[.!]$/, "") ?? "";
  const choice: DecisionChoice | null =
    word === "build"
      ? "build"
      : word === "stop"
        ? "stop"
        : word === "reframe" || word === "reshape"
          ? "reshape"
          : null;
  return choice === null ? null : decisionWord[choice];
}

/** "3 of 9 questions answered", for the small matrix. */
export function answeredText(
  m: Readonly<{
    rows: readonly Readonly<{
      cells: readonly Readonly<{ state: CellState }>[];
    }>[];
  }>,
): string {
  const cells = m.rows.flatMap((r) => r.cells);
  const done = cells.filter((c) => c.state === "done").length;
  return `${done} of ${cells.length} questions answered`;
}

export const outcomeWord: Readonly<
  Record<LearningOutcome | "stopped", string>
> = {
  confirmed: "Confirmed",
  refuted: "Refuted",
  inconclusive: "Inconclusive",
  stopped: "Stopped",
};

export const originOf = (s: SquareSource): string =>
  isExecutionSource(s)
    ? `Orchestrator execution · ${s.execution}`
    : `flow ${s.flow} · step ${s.step}`;

/** The latest run of a flow on the artifact, or null. */
export const runOf = (artifact: Artifact, flow: string): FlowRun | null =>
  artifact.flowRuns.filter((r) => r.flow.id === flow).at(-1) ?? null;

const finished = (artifact: Artifact, flow: string) =>
  runOf(artifact, flow)?.state === "finished";

/** Whether the artifact is a hypothesis (it went through the idea flow), not a quick fix. */
export const isHypothesis = (
  config: PlaybookConfig,
  artifact: Artifact,
): boolean => runOf(artifact, config.roles.idea) !== null;

export const isFix = (config: PlaybookConfig, artifact: Artifact): boolean =>
  !isHypothesis(config, artifact) && runOf(artifact, config.roles.fix) !== null;

/** The execution the build role triggers: the one its square names, latest run. */
export function latestExecution(
  config: PlaybookConfig,
  runs: readonly RunView[],
): RunView | null {
  const names = new Set(
    Object.values(config.squares).flatMap((s) =>
      s !== undefined && isExecutionSource(s) ? [s.execution] : [],
    ),
  );
  return (
    runs
      .filter((r) => r.execution === null || names.has(r.execution.id))
      .at(-1) ?? null
  );
}

const merged = (run: RunView | null) =>
  run !== null && run.state === "finished";

/**
 * The hypothesis's state, matching the rows: Defining while Define has
 * something pending or no decision; Decided once the decision is made and the
 * spec has not started; Building while Build has something pending; Live
 * while Launch does; Learned when the learning is read. Stopped needs the
 * decision as a choice, which only the extras can tell.
 */
export function hypothesisState(
  config: PlaybookConfig,
  artifact: Artifact,
  runs: readonly RunView[],
  extras: ArtifactExtras,
): HypothesisState {
  const r = config.roles;
  if (finished(artifact, r.learning)) return "learned";
  if (!finished(artifact, r.decision)) return "defining";
  if (extras.decision.kind === "known" && extras.decision.value === "stop")
    return "stopped";
  if (extras.decision.kind === "known" && extras.decision.value === "reshape")
    return "defining";
  if (runOf(artifact, r.build) === null) return "decided";
  if (!finished(artifact, r.build) || !merged(latestExecution(config, runs)))
    return "building";
  // A merge does not prove the change reached people: Live needs the rollout
  // to say production, or the learning to have started.
  const live =
    (extras.rollout.kind === "known" && extras.rollout.value.inProduction) ||
    runOf(artifact, r.learning) !== null;
  return live ? "live" : "building";
}

const text = (value: Json | undefined): string | null => {
  if (typeof value === "string")
    return value.trim() === "" ? null : value.trim();
  if (typeof value === "number") return String(value);
  return null;
};

/**
 * A field's value on the step's current version, or on its final content once
 * it finished. A field people answer (register) has no value of its own: then
 * the answer an approval kept, else the latest answer given.
 */
export function fieldText(step: Step | null, field: string): string | null {
  if (step === null) return null;
  const fields = step.current?.fields ?? step.content?.fields ?? [];
  const own = text(fields.find((f) => f.name === field)?.value);
  if (own !== null) return own;
  for (const a of step.content?.approvals ?? []) {
    const snap = a.snapshot;
    if (snap && typeof snap === "object" && !Array.isArray(snap)) {
      const v = text((snap as Readonly<Record<string, Json>>)[field]);
      if (v !== null) return v;
    }
  }
  for (const h of step.history.toSorted((x, y) => y.number - x.number))
    for (const i of h.inputs)
      if (i.field === field) {
        const v = text(i.value);
        if (v !== null) return v;
      }
  return null;
}

const versionOf = (step: Step | null): number | null =>
  step?.current?.number ?? step?.content?.number ?? null;

/** The first sentence of an answer, short enough for a square. */
export function short(answer: string | null, max = 180): string | null {
  if (answer === null) return null;
  // One line per person stays one line per person; other runs of space close up.
  const one = answer
    .replace(/[^\S\n]+/g, " ")
    .replace(/ *\n+ */g, "\n")
    .trim();
  if (one.length <= max) return one;
  const cut = one.slice(0, max);
  const end = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
  return `${(end > 60 ? cut.slice(0, end + 1) : cut.replace(/\s+\S*$/, "")).trim()}…`;
}

export type PlaybookInput = Readonly<{
  config: PlaybookConfig;
  artifact: Artifact;
  reads: StepReads;
  runs: readonly RunView[];
  extras: ArtifactExtras;
}>;

function stepCell(
  input: PlaybookInput,
  q: QuestionId,
  from: StepSource,
  unlock: string,
): Cell {
  const { flow, step: stepId, field } = from;
  const originBase = originOf(from);
  const run = runOf(input.artifact, flow);
  const entry = run?.steps.find((s) => s.id === stepId) ?? null;
  if (run === null || entry === null || entry.state === "waiting")
    return {
      question: q,
      state: "locked",
      answer: null,
      origin: originBase,
      note: unlock,
      source: null,
    };
  const read = input.reads.get(readKey(flow, stepId)) ?? null;
  const version = versionOf(read) ?? entry.version;
  const origin = `${originBase}${version ? ` · v${version}` : ""}${entry.state === "open" ? " open" : entry.state === "writing" ? " being written" : ""}`;
  const source: Source = { kind: "step", flowRun: run.id, step: stepId, flow };
  const own = fieldText(read, field);
  const shown =
    own ??
    (from.fallback
      ? ((f) => (f === null ? null : `${from.fallback?.label}: ${f}`))(
          fieldText(read, from.fallback.field),
        )
      : null);
  const answer = short(shown);
  switch (entry.state) {
    case "writing":
      return {
        question: q,
        state: "running",
        answer,
        origin,
        note: "AI is writing",
        source,
      };
    case "failed":
      return {
        question: q,
        state: "waiting",
        answer,
        origin,
        note: "AI failed; you can try again",
        source,
      };
    case "open":
      return {
        question: q,
        state: "waiting",
        answer,
        origin,
        note: openNote(read),
        source,
      };
    default:
      return { question: q, state: "done", answer, origin, note: null, source };
  }
}

/** "1 of 2 approvals" and the like, from the step's rule. */
export function openNote(step: Step | null): string | null {
  if (step === null) return null;
  const counted = step.rule.counted.length;
  const needed = step.rule.minPeople;
  if (step.current === null) return null;
  return `${counted} of ${needed} ${needed === 1 ? "approval" : "approvals"}`;
}

const lock = (q: QuestionId, note: string): Cell => ({
  question: q,
  state: "locked",
  answer: null,
  origin: questions[q].origin,
  note,
  source: null,
});

/** Why a square has not opened yet: its flow can start now, or what has to happen first. */
function unlockOf(
  input: PlaybookInput,
  q: QuestionId,
  first: SquareSource | undefined,
): string {
  const r = input.config.roles;
  if (
    first !== undefined &&
    !isExecutionSource(first) &&
    runOf(input.artifact, first.flow) === null
  ) {
    if (first.flow === r.decision && finished(input.artifact, r.idea))
      return "Ready to start: start the bet";
    if (first.flow === r.build && finished(input.artifact, r.decision))
      return "Opens when someone starts building";
    if (
      first.flow === r.learning &&
      merged(latestExecution(input.config, input.runs))
    )
      return "Ready to start: start the learning";
  }
  return questions[q].unlock;
}

/** The automatic square of the execution: writing the code, validating and merging, as one. */
function executionCell(
  input: PlaybookInput,
  q: QuestionId,
  s: ExecutionSource,
): Cell {
  const exec = latestExecution(input.config, input.runs);
  const origin = originOf(s);
  if (exec === null)
    return finished(input.artifact, input.config.roles.build)
      ? {
          question: q,
          state: "pending",
          answer: null,
          origin,
          note: "Plan approved; the execution has not started",
          source: null,
        }
      : lock(q, questions[q].unlock);
  const source: Source = { kind: "execution", run: exec.id };
  const done = exec.steps.filter((st) => st.state === "done").length;
  const pulls = exec.pulls
    .map((p) => `${p.repository} #${p.number}`)
    .join(", ");
  const answer = `${done} of ${exec.steps.length} steps done${pulls ? `; ${pulls}` : ""}.`;
  const base = { question: q, answer, origin, source };
  const hold = rolloutWaitOf(
    exec,
    input.artifact.executionRuns?.find(({ id }) => id === exec.id),
  );
  if (hold) return { ...base, state: "waiting", note: rolloutWaitTitle(hold) };
  if (exec.state === "running" && exec.review?.waiting)
    return {
      ...base,
      state: "waiting",
      note: "Waiting for approval on GitHub",
    };
  if (exec.state === "running")
    return { ...base, state: "running", note: "Runs on its own" };
  if (exec.state === "finished") return { ...base, state: "done", note: null };
  if (exec.state === "resolved")
    return { ...base, state: "resolved", note: "Resolved" };
  return {
    ...base,
    state: "waiting",
    note:
      exec.state === "cancelled"
        ? "Stopped at the limit"
        : "The execution stopped",
  };
}

/** One square of the matrix: its one source, or why it has not opened. */
export function cell(
  input: PlaybookInput,
  q: QuestionId,
  gaps?: ReadonlyMap<QuestionId, string>,
): Cell {
  const { artifact, runs, extras, config } = input;
  const stopped =
    extras.decision.kind === "known" &&
    extras.decision.value === "stop" &&
    questions[q].row !== "define";
  if (stopped)
    return {
      question: q,
      state: "stopped",
      answer: null,
      origin: questions[q].origin,
      note: "The hypothesis stopped at the decision",
      source: null,
    };
  const gap = gaps?.get(q);
  if (gap !== undefined) return lock(q, gap);
  if (q === "how-it-ships" && artifact.launches?.length) {
    const launches = artifact.launches;
    const state = launches.some((launch) => launch.pending !== null)
      ? "waiting"
      : launches.some((launch) =>
            ["starting", "observing", "protecting"].includes(launch.stage),
          )
        ? "running"
        : "pending";
    return {
      question: q,
      state,
      origin: questions[q].origin,
      answer: count(launches.length, "launch", "launches"),
      note: null,
      source: { kind: "orchestrator" },
    };
  }
  const exec = latestExecution(config, runs);
  if (q === "how-it-ships" || q === "what-people-do") {
    if (!merged(exec)) return lock(q, questions[q].unlock);
    if (extras.rollout.kind === "missing")
      return {
        question: q,
        state: "missing",
        answer: null,
        origin: questions[q].origin,
        note: q === "how-it-ships" ? emptyLaunches : extras.rollout.reason,
        source: { kind: "orchestrator" },
      };
    const r = extras.rollout.value;
    if (q === "how-it-ships") {
      const done = r.steps.every((s) => s.mark === "done");
      return {
        question: q,
        state: done ? "done" : "running",
        answer: `${r.audience ? `${r.audience}: ` : ""}${r.current}.`,
        origin: questions[q].origin,
        note: null,
        source: { kind: "orchestrator" },
      };
    }
    if (!r.inProduction) return lock(q, questions[q].unlock);
    if (extras.signal.kind === "missing")
      return {
        question: q,
        state: "missing",
        answer: null,
        origin: questions[q].origin,
        note: extras.signal.reason,
        source: { kind: "orchestrator" },
      };
    const s = extras.signal.value;
    const last =
      s.series.filter((v): v is number => v !== null).at(-1) ?? s.before;
    const reading = runOf(artifact, config.roles.learning) !== null;
    return {
      question: q,
      state: reading ? "done" : "running",
      answer: `${last}${s.unit} (goal ${s.goal}${s.unit}).`,
      origin: questions[q].origin,
      note: s.decides,
      source: { kind: "orchestrator" },
    };
  }
  const source = config.squares[q];
  if (source === undefined)
    return lock(q, "No source in this workspace's playbook");
  if (isExecutionSource(source)) return executionCell(input, q, source);
  return stepCell(input, q, source, unlockOf(input, q, source));
}

export type Decision = Readonly<{
  state: CellState;
  choice: DecisionChoice | null;
  /** The decision as the step wrote it. */
  text: string | null;
  rationale: string | null;
  origin: string;
  source: Source | null;
  /** Why the decision's kind is unknown, when it is only text. */
  choiceMissing: string | null;
}>;

/** The band between Define and Build: the step bet·decision. */
export function decision(input: PlaybookInput): Decision {
  const d = input.config.decision;
  const c = stepCell(input, "what-we-know", d, "After the evidence");
  const read = input.reads.get(readKey(d.flow, d.step)) ?? null;
  return {
    state: c.state,
    choice:
      input.extras.decision.kind === "known"
        ? input.extras.decision.value
        : null,
    text: fieldText(read, d.field),
    rationale: short(fieldText(read, d.rationale), 240),
    origin: c.origin,
    source: c.source,
    choiceMissing:
      input.extras.decision.kind === "missing"
        ? input.extras.decision.reason
        : null,
  };
}

export type Matrix = Readonly<{
  state: HypothesisState;
  rows: readonly Readonly<{
    row: Row;
    name: string;
    sub: string;
    cells: readonly Cell[];
  }>[];
  decision: Decision;
}>;

export function matrix(
  input: PlaybookInput,
  gaps?: ReadonlyMap<QuestionId, string>,
): Matrix {
  return {
    state: hypothesisState(
      input.config,
      input.artifact,
      input.runs,
      input.extras,
    ),
    rows: rows.map((r) => ({
      ...r,
      row: r.id,
      cells: grid[r.id].map((q) => cell(input, q, gaps)),
    })),
    decision: decision(input),
  };
}

/** Every step source the playbook names: squares, decision, risk flags and titles. */
export function stepSources(config: PlaybookConfig): readonly StepSource[] {
  const all = [
    ...Object.values(config.squares).flatMap((s) =>
      s !== undefined && !isExecutionSource(s) ? [s] : [],
    ),
    config.decision,
    ...(config.riskFlags ? [config.riskFlags] : []),
    ...(config.statement ? [config.statement] : []),
    ...(config.evidence ? [config.evidence] : []),
  ];
  return all.filter(
    (s, i) =>
      all.findIndex((o) => o.flow === s.flow && o.step === s.step) === i,
  );
}

/** The steps the matrix reads for an artifact: every configured step its flows reached, latest run of each flow. */
export function stepsToRead(
  config: PlaybookConfig,
  artifact: Artifact,
): readonly Readonly<{ flow: string; flowRun: string; step: string }>[] {
  return stepSources(config).flatMap((s) => {
    const run = runOf(artifact, s.flow);
    const entry = run?.steps.find((st) => st.id === s.step);
    return run && entry && entry.state !== "waiting"
      ? [{ flow: s.flow, flowRun: run.id, step: s.step }]
      : [];
  });
}

/** The square a step is, or null: each step is in one square at most. */
export function questionOfStep(
  config: PlaybookConfig,
  flow: string,
  step: string,
): QuestionId | null {
  for (const q of questionOrder) {
    const s = config.squares[q];
    if (
      s !== undefined &&
      !isExecutionSource(s) &&
      s.flow === flow &&
      s.step === step
    )
      return q;
  }
  return null;
}

/** The 3×3 states of a hypothesis, row by row, for its small glyph. */
export const glyphStates = (m: Matrix): readonly CellState[] =>
  m.rows.flatMap((r) => r.cells.map((c) => c.state));

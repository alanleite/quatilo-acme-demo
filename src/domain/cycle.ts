// The cycle the navigation file names, decided from what Studio answers: the
// stage of an artifact, the counts, the boards, an artifact's journey and next
// action, the open steps a person can act on, titles and the thin-spec meter.
// Nothing here knows a flow, a step or a field by name.
import type {
  Artifact,
  Catalog,
  Flow,
  FlowRun,
  Flows,
  Json,
  ReactionKind,
  Step,
  StepState,
} from "./api.ts";
import { artifactName, currentStep } from "./artifacts.ts";
import { isFilled, valueText } from "./fields.ts";
import {
  type Navigation,
  type Section,
  type Stage,
  type StartButton,
  stageFlows,
  stageOfFlow,
} from "./navigation.ts";
import { roleLabel } from "./words.ts";

const flowName = (flows: Flows, id: string): string =>
  flows.flows.find((f) => f.id === id)?.name ?? id;

const stepName = (flows: Flows, flow: string, step: string): string =>
  flows.flows.find((f) => f.id === flow)?.steps.find((s) => s.id === step)
    ?.name ?? step;

/** A list of names: `A`, `A and B`, `A, B and C`. */
const names = (items: readonly string[]): string =>
  items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/** The artifact's latest flow run, by ordinal. */
export const latestRun = (artifact: Artifact): FlowRun | null =>
  artifact.flowRuns.toSorted((a, b) => b.ordinal - a.ordinal)[0] ?? null;

/** The stage of the artifact's latest flow, or null: no flow run, or a flow no stage names. */
export function stageOf(
  navigation: Navigation,
  artifact: Artifact,
): Stage | null {
  const run = latestRun(artifact);
  return run === null ? null : stageOfFlow(navigation, run.flow.id);
}

/** Newest first, as the generic list. */
const newestFirst = (artifacts: readonly Artifact[]): readonly Artifact[] =>
  artifacts.toSorted((a, b) =>
    a.createdAt === b.createdAt
      ? b.id.localeCompare(a.id)
      : b.createdAt.localeCompare(a.createdAt),
  );

/** Whether a start button may show: Studio starts on a new artifact only a flow that requires none. */
export const canStartNew = (flows: Flows, button: StartButton): boolean =>
  flows.flows.some((f) => f.id === button.flow && f.requires.length === 0);

/** What may come after a finished flow: the next journey flow, the journey's end, or nothing. */
export function afterFinished(
  navigation: Navigation,
  flows: Flows,
  flow: string,
): string {
  const index = navigation.journey.indexOf(flow);
  if (index < 0) return "Outside the journey";
  const next = navigation.journey[index + 1];
  return next === undefined
    ? "End of the journey"
    : `Next: ${flowName(flows, next)}`;
}

export type BoardCard = Readonly<{
  artifact: string;
  title: string;
  flowRun: string;
  flow: string;
  flowName: string;
  /** The step the card opens, the current one or a finished flow's last. */
  step: string | null;
  stepName: string | null;
  state: StepState | "finished";
  version: number | null;
  note: string | null;
}>;

export type Column = Readonly<{
  id: string;
  label: string;
  note: string;
  cards: readonly BoardCard[];
}>;

/** An artifact's title as the screens show it: from the cache, else today's name. */
export type TitleOf = (artifact: Artifact) => string;

function card(
  navigation: Navigation,
  flows: Flows,
  artifact: Artifact,
  run: FlowRun,
  title: TitleOf,
): BoardCard {
  const step = currentStep(run);
  const finished = run.state === "finished";
  return {
    artifact: artifact.id,
    title: title(artifact),
    flowRun: run.id,
    flow: run.flow.id,
    flowName: run.flow.name,
    step: step?.id ?? null,
    stepName: step?.name ?? null,
    state: finished ? "finished" : (step?.state ?? "waiting"),
    version: step?.version ?? null,
    note: finished ? afterFinished(navigation, flows, run.flow.id) : null,
  };
}

/**
 * A stage's board: one column per step it names, Other steps for an
 * artifact of the stage at a step the board does not list, then Finished.
 * Other steps shows only when it holds a card.
 */
export function board(
  navigation: Navigation,
  stage: Stage,
  flows: Flows,
  artifacts: readonly Artifact[],
  title: TitleOf,
): readonly Column[] {
  const mine = newestFirst(artifacts).flatMap((a) => {
    const run = latestRun(a);
    return run !== null && stageFlows(stage).includes(run.flow.id)
      ? [{ artifact: a, run, card: card(navigation, flows, a, run, title) }]
      : [];
  });
  const running = mine.filter((m) => m.run.state === "running");
  const onBoard = (flow: string, step: string | null) =>
    stage.board.some((b) => b.flow === flow && b.step === step);
  const columns = stage.board.map((b) => ({
    id: `${b.flow}.${b.step}`,
    label: stepName(flows, b.flow, b.step),
    note: "",
    cards: running
      .filter((m) => m.run.flow.id === b.flow && m.card.step === b.step)
      .map((m) => m.card),
  }));
  const other = running
    .filter((m) => !onBoard(m.run.flow.id, m.card.step))
    .map((m) => m.card);
  const finished = mine
    .filter((m) => m.run.state === "finished")
    .map((m) => m.card);
  return [
    ...columns,
    ...(other.length > 0
      ? [
          {
            id: "other",
            label: "Other steps",
            note: "",
            cards: other,
          },
        ]
      : []),
    {
      id: "finished",
      label: "Finished",
      note: "",
      cards: finished,
    },
  ];
}

export type StageCount = Readonly<{
  stage: Stage;
  /** Null for a coming stage, which shows no number. */
  total: number | null;
  rows: readonly Readonly<{ label: string; count: number }>[];
}>;

/** Per stage, the artifacts in it and how many sit in each column of its board. */
export function stageCounts(
  navigation: Navigation,
  flows: Flows,
  artifacts: readonly Artifact[],
): readonly StageCount[] {
  return navigation.stages.map((stage) => {
    if (stage.coming !== null) return { stage, total: null, rows: [] };
    const columns = board(navigation, stage, flows, artifacts, artifactName);
    return {
      stage,
      total: columns.reduce((sum, c) => sum + c.cards.length, 0),
      rows: columns.map((c) => ({ label: c.label, count: c.cards.length })),
    };
  });
}

/** The artifacts whose latest flow is one of the section's, newest first. */
export const sectionArtifacts = (
  section: Section,
  artifacts: readonly Artifact[],
): readonly Artifact[] =>
  newestFirst(artifacts).filter((a) => {
    const run = latestRun(a);
    return run !== null && section.flows.includes(run.flow.id);
  });

/** How many artifacts each section lists, by `stage/section`. */
export const sectionCounts = (
  navigation: Navigation,
  artifacts: readonly Artifact[],
): Readonly<Record<string, number>> =>
  Object.fromEntries(
    navigation.stages.flatMap((stage) =>
      stage.sections.map((section) => [
        `${stage.id}/${section.id}`,
        sectionArtifacts(section, artifacts).length,
      ]),
    ),
  );

export type JourneyState =
  | Readonly<{ kind: "finished"; finishedAt: string | null }>
  | Readonly<{
      kind: "running";
      step: Readonly<{
        id: string;
        name: string;
        state: StepState;
        version: number | null;
      }>;
      index: number;
      total: number;
    }>
  | Readonly<{ kind: "can-start" }>
  | Readonly<{ kind: "blocked"; missing: readonly string[] }>
  | Readonly<{ kind: "waiting"; text: string }>
  | Readonly<{ kind: "unavailable"; text: string }>;

export type JourneyEntry = Readonly<{
  flow: string;
  name: string;
  state: JourneyState;
  flowRun: string | null;
  /** The step a click opens: the current one, or a finished run's last. */
  step: string | null;
}>;

export type Journey = Readonly<{
  entries: readonly JourneyEntry[];
  /** Flows that ran here and are not in the journey, such as a fast lane. */
  others: readonly JourneyEntry[];
}>;

function runEntry(run: FlowRun): JourneyEntry {
  const step = currentStep(run);
  const index = step === null ? 0 : run.steps.indexOf(step) + 1;
  return {
    flow: run.flow.id,
    name: run.flow.name,
    flowRun: run.id,
    step: step?.id ?? null,
    state:
      run.state === "finished" || step === null
        ? { kind: "finished", finishedAt: run.finishedAt }
        : {
            kind: "running",
            step: {
              id: step.id,
              name: step.name,
              state: step.state,
              version: step.version,
            },
            index,
            total: run.steps.length,
          },
  };
}

/** The artifact's journey: each journey flow with its state, then the other flows that ran. */
export function journey(
  navigation: Navigation,
  flows: Flows,
  artifact: Artifact,
): Journey {
  const runOf = (id: string) =>
    artifact.flowRuns
      .filter((r) => r.flow.id === id)
      .toSorted((a, b) => b.ordinal - a.ordinal)[0];
  const entries = navigation.journey.map((id): JourneyEntry => {
    const run = runOf(id);
    if (run !== undefined) return runEntry(run);
    const option = artifact.startable?.find((o) => o.id === id);
    const base = {
      flow: id,
      name: flowName(flows, id),
      flowRun: null,
      step: null,
    };
    if (option === undefined)
      return {
        ...base,
        state: {
          kind: "unavailable",
          text: "No answer from Studio.",
        },
      };
    if (option.canStart) return { ...base, state: { kind: "can-start" } };
    if (option.reason?.code === "requirements-unmet")
      return {
        ...base,
        state: {
          kind: "blocked",
          missing: (option.reason.missing ?? []).map((m) => flowName(flows, m)),
        },
      };
    if (option.reason?.code === "flow-run-going") {
      // Studio names the flow run going first; what the flow requires still shows.
      const missing = (
        flows.flows.find((f) => f.id === id)?.requires ?? []
      ).filter((r) => !artifact.flows.some((f) => f.id === r && f.finished));
      return missing.length > 0
        ? {
            ...base,
            state: {
              kind: "blocked",
              missing: missing.map((m) => flowName(flows, m)),
            },
          }
        : {
            ...base,
            state: {
              kind: "waiting",
              text: "Waiting for the flow in progress.",
            },
          };
    }
    return {
      ...base,
      state: {
        kind: "unavailable",
        text: option.reason?.message ?? "Unavailable right now.",
      },
    };
  });
  const others = artifact.flowRuns
    .filter((r) => !navigation.journey.includes(r.flow.id))
    .toSorted((a, b) => a.ordinal - b.ordinal)
    .map(runEntry);
  return { entries, others };
}

/** A journey state as the page words it. */
export function journeyText(state: JourneyState): string {
  switch (state.kind) {
    case "finished":
      return "Finished";
    case "running":
      return `${state.step.name} · step ${state.index} of ${state.total}`;
    case "can-start":
      return "Ready to start";
    case "blocked":
      return `Waiting for ${names(state.missing)}`;
    case "waiting":
    case "unavailable":
      return state.text;
  }
}

export type NextAction =
  | Readonly<{
      kind: "open" | "retry" | "wait";
      label: string;
      text: string;
      flowRun: string;
      step: string;
    }>
  | Readonly<{ kind: "start"; label: string; text: string; flow: string }>
  | Readonly<{ kind: "none"; text: string }>;

const acts = (step: Step | null): boolean =>
  step?.actions.some(
    (a) => a === "approve" || a === "request-revision" || a === "save-input",
  ) ?? false;

/**
 * What the person can do next on the artifact: act on the running flow's
 * current step, wait for it, or start the first journey flow that can start.
 * `read` is the current step's answer, when it could be read.
 */
export function nextAction(
  artifact: Artifact,
  path: Journey,
  read: Step | null,
): NextAction {
  const running = artifact.flowRuns.find((r) => r.state === "running");
  const step = running === undefined ? null : currentStep(running);
  if (running !== undefined && step !== null) {
    const at = { flowRun: running.id, step: step.id };
    switch (step.state) {
      case "open":
        return acts(read) || read === null
          ? {
              kind: "open",
              label: "Open step",
              text: step.name,
              ...at,
            }
          : {
              kind: "wait",
              label: "Open step",
              text: `${step.name} · waiting for other people`,
              ...at,
            };
      case "failed":
        return read?.actions.includes("retry")
          ? {
              kind: "retry",
              label: "Ask AI again",
              text: `${step.name} · AI failed`,
              ...at,
            }
          : {
              kind: "wait",
              label: "Open step",
              text: `${step.name} · AI failed`,
              ...at,
            };
      case "writing":
        return {
          kind: "wait",
          label: "Open step",
          text: `${step.name} · AI writing`,
          ...at,
        };
      default:
        return {
          kind: "wait",
          label: "Open step",
          text: `${running.flow.name} · ${step.name}`,
          ...at,
        };
    }
  }
  const startable = path.entries.find((e) => e.state.kind === "can-start");
  if (startable !== undefined)
    return {
      kind: "start",
      label: `Start ${startable.name}`,
      text: `${startable.name} is ready to start.`,
      flow: startable.flow,
    };
  return path.entries.every((e) => e.state.kind === "finished")
    ? { kind: "none", text: "Journey finished." }
    : { kind: "none", text: "Nothing to start right now." };
}

/** The rule's progress as one line: `1 of 2 people · missing engineering`. */
export function ruleProgress(step: Step): string {
  const { rule } = step;
  const counted = `${rule.counted.length} of ${rule.minPeople} ${rule.minPeople === 1 ? "approval" : "approvals"}`;
  if (rule.met) return `${counted} · rule met`;
  return rule.missingRoles.length > 0
    ? `${counted} · waiting for ${names(rule.missingRoles.map(roleLabel))}`
    : counted;
}

export type OpenCandidate = Readonly<{
  artifact: string;
  flowRun: string;
  step: string;
  /** For a title read from another source than the navigation's title: its field. */
  field?: string | null;
}>;

/** The current steps that are open, one per artifact with a flow run going: what Home reads. */
export const openCandidates = (
  artifacts: readonly Artifact[],
): readonly OpenCandidate[] =>
  newestFirst(artifacts).flatMap((a) => {
    const run = a.flowRuns.find((r) => r.state === "running");
    const step = run === undefined ? null : currentStep(run);
    return run !== undefined && step !== null && step.state === "open"
      ? [{ artifact: a.id, flowRun: run.id, step: step.id }]
      : [];
  });

export type OpenItem = Readonly<{
  artifact: string;
  title: string;
  flowRun: string;
  step: string;
  stepName: string;
  flowName: string;
  /** The flow's place in the journey, or null when it is not in it. */
  place: Readonly<{ index: number; total: number }> | null;
  /** The caller's reaction on the current version, or null. */
  mine: ReactionKind | null;
  status: string;
  rule: string;
}>;

/**
 * The open steps where Studio offers the caller a reaction or an input now,
 * those they have not reacted to first; `unread` counts the steps whose read
 * was refused.
 */
export function openForMe(
  navigation: Navigation,
  me: string,
  artifacts: readonly Artifact[],
  reads: readonly Readonly<{ candidate: OpenCandidate; step: Step | null }>[],
  title: TitleOf,
): Readonly<{ items: readonly OpenItem[]; unread: number }> {
  const items = reads.flatMap(({ candidate, step }) => {
    const artifact = artifacts.find((a) => a.id === candidate.artifact);
    const run = artifact?.flowRuns.find((r) => r.id === candidate.flowRun);
    if (
      step === null ||
      artifact === undefined ||
      run === undefined ||
      !acts(step)
    )
      return [];
    const mine =
      step.current?.reactions.find((r) => r.person === me)?.reaction ?? null;
    const index = navigation.journey.indexOf(run.flow.id);
    const reacts = step.actions.some(
      (a) => a === "approve" || a === "request-revision",
    );
    const number = step.current?.number;
    return [
      {
        artifact: artifact.id,
        title: title(artifact),
        flowRun: run.id,
        step: step.step.id,
        stepName: step.step.name,
        flowName: run.flow.name,
        place:
          index < 0
            ? null
            : { index: index + 1, total: navigation.journey.length },
        mine,
        status:
          mine === "approve"
            ? `You approved v${number}`
            : mine === "request-revision"
              ? `You requested changes to v${number}`
              : reacts
                ? "Your approval is pending"
                : "Fill in the required answers",
        rule: ruleProgress(step),
      },
    ];
  });
  return {
    items: items
      .filter((i) => i.mine === null)
      .concat(items.filter((i) => i.mine !== null)),
    unread: reads.filter((r) => r.step === null).length,
  };
}

/**
 * The title the screens show: the artifact's own (Quatilo PR #59), else
 * today's name. A null or blank title, or a Studio that sends none, keeps the
 * name and never changes the navigation.
 */
export const displayTitle: TitleOf = (artifact) =>
  typeof artifact.title === "string" && artifact.title.trim() !== ""
    ? artifact.title
    : artifactName(artifact);

export type MeterView = Readonly<{
  fields: number;
  words: number;
  minutes: number;
  maxWords: number;
  thin: boolean;
  text: string;
}>;

const wordCount = (value: Json): number =>
  valueText(value)
    .split(/\s+/)
    .filter((w) => w !== "").length;

/**
 * The thin-spec meter of a step the navigation names: the read-only fields
 * that hold a value, their words and the reading time at 200 words a minute;
 * null for another step or a version with no value yet.
 */
export function meter(
  navigation: Navigation,
  flow: string,
  step: string,
  fields: readonly Readonly<{ readOnly: boolean; value: Json }>[],
): MeterView | null {
  const config = navigation.meters.find(
    (m) => m.flow === flow && m.step === step,
  );
  if (config === undefined) return null;
  const filled = fields.filter((f) => f.readOnly && isFilled(f.value));
  if (filled.length === 0) return null;
  const words = filled.reduce((sum, f) => sum + wordCount(f.value), 0);
  const minutes = Math.max(1, Math.ceil(words / 200));
  const thin = words <= config.maxWords;
  const counts = `${filled.length} ${filled.length === 1 ? "field" : "fields"} · ${words} ${words === 1 ? "word" : "words"} · ${minutes} min read`;
  return {
    fields: filled.length,
    words,
    minutes,
    maxWords: config.maxWords,
    thin,
    text: thin
      ? `Thin spec · ${counts}`
      : `Long spec · ${counts} · over ${config.maxWords} words`,
  };
}

/** A step's rule as one line: `2 people · product, engineering`. */
export const ruleText = (rule: Flow["steps"][number]["rule"]): string =>
  `${rule.minPeople} ${rule.minPeople === 1 ? "person" : "people"}${rule.roles.length > 0 ? ` · ${rule.roles.map(roleLabel).join(", ")}` : " · any role"}`;

export type FlowRow = Readonly<{
  id: string;
  name: string;
  version: number;
  requires: readonly string[];
  stage: string | null;
  /** The flow's place in the journey, from 1, or null. */
  place: number | null;
  /** Whether a start button names it while Studio never starts it on a new artifact. */
  hiddenStart: boolean;
  steps: readonly Readonly<{
    id: string;
    name: string;
    kind: string;
    rule: string;
  }>[];
}>;

/** The workspace's flows for How it works: journey flows in order, then the others by name. */
export function flowRows(
  flows: Flows,
  navigation: Navigation | null,
): readonly FlowRow[] {
  const journeyOrder = navigation?.journey ?? [];
  const place = (id: string) => {
    const i = journeyOrder.indexOf(id);
    return i < 0 ? null : i + 1;
  };
  const buttons = navigation
    ? [
        ...(navigation.primaryAction ? [navigation.primaryAction] : []),
        ...navigation.stages.flatMap((s) => s.start),
      ]
    : [];
  return flows.flows
    .toSorted((a, b) => {
      const pa = place(a.id);
      const pb = place(b.id);
      if (pa !== null && pb !== null) return pa - pb;
      if (pa !== null) return -1;
      if (pb !== null) return 1;
      return a.name.localeCompare(b.name);
    })
    .map((f) => ({
      id: f.id,
      name: f.name,
      version: f.version,
      requires: f.requires.map((r) => flowName(flows, r)),
      stage:
        navigation === null
          ? null
          : (stageOfFlow(navigation, f.id)?.label ?? null),
      place: place(f.id),
      hiddenStart:
        f.requires.length > 0 && buttons.some((b) => b.flow === f.id),
      steps: f.steps.map((s) => ({
        id: s.id,
        name: s.name,
        kind:
          s.skills.start === undefined && s.skills.revision === undefined
            ? "Form"
            : "AI writes",
        rule: ruleText(s.rule),
      })),
    }));
}

export type ComponentRow = Readonly<{
  name: string;
  description: string;
  props: string;
}>;

/** The catalog's components for How it works, by name. */
export const catalogRows = (catalog: Catalog): readonly ComponentRow[] =>
  Object.entries(catalog.components)
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([name, c]) => ({
      name,
      description: c.description,
      props: Object.entries(c.props)
        .map(
          ([prop, t]) =>
            `${prop} (${t.type ?? "JSON Schema"}${t.required ? ", required" : ""}${prop === c.value ? ", value" : ""})`,
        )
        .join(", "),
    }));

// The demo's Studio: an in-memory world of initiatives that answers the
// StudioApi as Studio would, with just enough of its rules for every button
// to work: inputs, comments, reactions and the rule, AI rounds that arrive a
// few seconds later from a script, failed rounds and retries, and starting
// flows where their requirements finished. Development only: the production
// page never imports this folder (test/build.test.ts).
import {
  type ApiRefusal,
  type Artifact,
  type ArtifactEvent,
  apiRefusal,
  type Catalog,
  type Comment,
  type ExecutionRunView,
  type Field,
  type FileEntry,
  type Flow,
  type FlowField,
  type GenerationFile,
  type Json,
  type LaunchView,
  type LibrarySelection,
  launchNoteLimit,
  type Ran,
  type Reaction,
  restartNoteLimit,
  type Step,
  type StepState,
  type UpdateEvent,
  validResolutionNote,
} from "../domain/api.ts";
import {
  canPromoteLaunch,
  launchComparisonSnapshot,
  validLaunchNote,
} from "../domain/launch.ts";
import { executionRuns, restartActivity } from "../executions/model.ts";
import type { StudioApi } from "../ports.ts";
import {
  fakeLibraries,
  type LibrarySeed,
} from "../testing/artifact-library.fake.ts";
import {
  fakeList,
  fakeNeedsAction,
  fakeSummary,
} from "../testing/artifact-list.fake.ts";
import { restartStartEvents } from "./executions.ts";
import { demoLaunchProgress } from "./launches.ts";

export type Member = Readonly<{ username: string; roles: readonly string[] }>;

export type DemoVersion = {
  number: number;
  ran: Ran | null;
  /** Read-only fields with their values, and the inputs with none. */
  fields: Field[];
  files: FileEntry[];
  fileContents?: Readonly<Record<string, string>>;
  generationFiles?: readonly GenerationFile[] | null;
  inputs: { person: string; field: string; value: Json }[];
  comments: Comment[];
  reactions: (Reaction & { snapshot: Json; selectionRevision?: number })[];
};

export type DemoRound = {
  startedAt: string;
  attempt: number;
  runner: string | null;
  /** When the scripted version arrives, on the world's clock. */
  readyAt: number;
  /** The round fails instead, after its three attempts. */
  fails: boolean;
  problems: string[];
  generationFiles?: readonly GenerationFile[];
};

export type DemoStep = {
  id: string;
  state: StepState;
  versions: DemoVersion[];
  round: DemoRound | null;
  approvedSelection?: LibrarySelection;
};

export type DemoRun = {
  id: string;
  ordinal: number;
  flow: Flow;
  state: "running" | "finished";
  startedBy: string;
  startedAt: string;
  finishedAt: string | null;
  steps: DemoStep[];
};

export type DemoArtifact = {
  id: string;
  /** A person's title (Quatilo PR #59); once set, generation never replaces it. */
  title?: string | null;
  archive?: { at: string; by: string };
  createdBy: string;
  createdAt: string;
  runs: DemoRun[];
  library?: LibrarySeed;
  launches?: LaunchView[];
};

/** What AI writes in a round: the read-only fields' values, and fields it adds. */
export type Writer = (
  context: Readonly<{
    artifact: DemoArtifact;
    run: DemoRun;
    step: DemoStep;
    kind: "start" | "revision";
    number: number;
  }>,
) => Readonly<{
  values: Readonly<Record<string, Json>>;
  added?: readonly Field[];
  fileContents?: Readonly<Record<string, string>>;
}>;

/** An activity event before it has a position. */
export type SeedEvent = Readonly<{
  time: string;
  artifact: string;
  type: string;
  fields: Readonly<Record<string, Json>>;
}>;

/** An activity event that happens later, on the world's clock. */
export type LaterEvent = Readonly<{
  atMs: number;
  artifact: string;
  type: string;
  fields: Readonly<Record<string, Json>>;
}>;

/**
 * The title Studio would generate: the "title" field of the artifact's latest
 * version that has one (the workspace declares it; here every flow's "title"),
 * as the AI wrote it or, while the version is open, as a person typed it.
 */
export function generatedTitle(artifact: DemoArtifact): string | null {
  const versions = artifact.runs
    .toSorted((a, b) => a.ordinal - b.ordinal)
    .flatMap((r) => r.steps.flatMap((s) => s.versions));
  for (const v of versions.toReversed()) {
    const field = v.fields.find((f) => f.name === "title");
    const value = [
      field?.value,
      ...v.inputs.filter((i) => i.field === "title").map((i) => i.value),
    ].find((x): x is string => typeof x === "string" && x.trim() !== "");
    if (value !== undefined) return value;
  }
  return null;
}

export type WorldSeed = Readonly<{
  flows: readonly Flow[];
  catalog: Catalog;
  members: readonly Member[];
  artifacts: DemoArtifact[];
  write: Writer;
  /** How long a scripted round takes, in ms. */
  roundMs?: number;
  /** Activity beyond what the seeded flow runs tell, such as execution runs. */
  events?: readonly SeedEvent[];
  later?: readonly LaterEvent[];
  /** Studio accepts a resolution at once; otherwise it rejects each run's first request. */
  acceptResolutions?: boolean;
}>;

/**
 * The activity Studio would have recorded for the seeded flow runs: starts,
 * versions, reactions, finished steps and runs, failed rounds, in time order.
 */
export function studioEvents(
  artifacts: readonly DemoArtifact[],
): readonly SeedEvent[] {
  const out: SeedEvent[] = [];
  for (const artifact of artifacts)
    for (const run of artifact.runs) {
      const push = (time: number, type: string, fields: Record<string, Json>) =>
        out.push({
          time: new Date(time).toISOString(),
          artifact: artifact.id,
          type,
          fields: { flowRun: run.id, ...fields },
        });
      let cursor = Date.parse(run.startedAt);
      push(cursor, "flow-run.started", {
        person: run.startedBy,
        flow: {
          id: run.flow.id,
          name: run.flow.name,
          version: run.flow.version,
        },
      });
      for (const step of run.steps) {
        for (const v of step.versions) {
          const first = [
            ...v.reactions.map((r) => Date.parse(r.at)),
            ...v.comments.map((c) => Date.parse(c.at)),
          ]
            .filter((n) => !Number.isNaN(n))
            .toSorted((a, b) => a - b)[0];
          cursor = Math.max(
            cursor + 1000,
            (first ?? cursor + 120_000) - 60_000,
          );
          push(cursor, "version.recorded", { step: step.id, number: v.number });
          for (const r of v.reactions.toSorted((a, b) =>
            a.at.localeCompare(b.at),
          )) {
            cursor = Math.max(cursor + 1000, Date.parse(r.at));
            push(
              cursor,
              r.reaction === "approve"
                ? "version.approved"
                : "version.revision-requested",
              { person: r.person, step: step.id, number: v.number },
            );
          }
        }
        if (step.state === "finished") {
          cursor += 1000;
          push(cursor, "step.finished", {
            step: step.id,
            number: step.versions.at(-1)?.number ?? 1,
          });
        }
        if (step.state === "failed" && step.round !== null) {
          cursor = Math.max(
            cursor + 1000,
            Date.parse(step.round.startedAt) + 60_000,
          );
          push(cursor, "round.failed", { step: step.id });
        }
      }
      if (run.state === "finished" && run.finishedAt !== null)
        push(
          Math.max(cursor + 1000, Date.parse(run.finishedAt)),
          "flow-run.finished",
          {
            flow: run.flow.id,
          },
        );
    }
  return out;
}

const conflict = (code: string, message: string) =>
  apiRefusal(409, code, message);
const archivedRefusal = () =>
  conflict("artifact-archived", "the hypothesis is archived");
const notFound = () => apiRefusal(404, "not-found", "not found");
const unauthenticated = () =>
  apiRefusal(401, "unauthenticated", "invalid session");

const isEmpty = (value: Json | undefined) =>
  value === undefined ||
  value === null ||
  (typeof value === "string" && value.trim() === "");

const clone = <T>(value: T): T => structuredClone(value);

export function demoVersionFiles(
  fileContents: Readonly<Record<string, string>> = {},
) {
  return {
    fileContents,
    files: Object.entries(fileContents).map(([path, text]) => ({
      path,
      size: new TextEncoder().encode(text).length,
    })),
  };
}

export type World = Readonly<{
  api: StudioApi;
  /** Moves scripted rounds whose time came; the API calls it on every read. */
  advance: () => void;
  /** Revision of the whole world, for the updates streams. */
  revision: () => number;
  artifacts: () => readonly DemoArtifact[];
  member: (username: string) => Member | undefined;
  /** The token's person, for the demo's other ports. */
  person: (token: string) => string | undefined;
  /** Marks an artifact as changed, for ports outside the StudioApi. */
  touch: () => void;
  /** Every activity event so far, in position order. */
  events: () => readonly ArtifactEvent[];
  /** Records activity the Orchestrator reports later, on the world's clock. */
  schedule: (events: readonly LaterEvent[]) => void;
  /** Records an activity event now, such as a launch's protection check. */
  record: (
    artifact: string,
    type: string,
    fields: Readonly<Record<string, Json>>,
  ) => void;
  /** Sets a launch's projection and records its progress, as Studio would. */
  putLaunch: (artifact: string, view: LaunchView) => void;
}>;

export function createWorld(
  seed: WorldSeed,
  options: { now?: () => number; id?: () => string } = {},
): World {
  const now = options.now ?? (() => Date.now());
  let counter = 0;
  const nextId =
    options.id ??
    (() => {
      counter += 1;
      return `d0000000-0000-4000-8000-${String(counter).padStart(12, "0")}`;
    });
  const iso = () => new Date(now()).toISOString();
  const roundMs = seed.roundMs ?? 7000;
  const flows = seed.flows;
  const artifacts = seed.artifacts;
  const tokens = new Map<string, string>();
  let revision = 0;
  const log: ArtifactEvent[] = [];
  const append = (
    time: string,
    artifact: string,
    type: string,
    fields: Readonly<Record<string, Json>>,
  ) => {
    log.push({
      ...fields,
      position: String(log.length + 1),
      type,
      time,
      artifact,
    });
  };
  for (const e of [...studioEvents(artifacts), ...(seed.events ?? [])].toSorted(
    (a, b) => a.time.localeCompare(b.time),
  ))
    append(e.time, e.artifact, e.type, e.fields);
  const later = [...(seed.later ?? [])].toSorted((a, b) => a.atMs - b.atMs);
  const launchChanges: { atMs: number; apply: () => void }[] = [];
  const laterLaunch = (apply: () => void) => {
    launchChanges.push({ atMs: now() + 1800, apply });
    launchChanges.sort((a, b) => a.atMs - b.atMs);
  };
  const emit = (
    artifact: string,
    type: string,
    fields: Readonly<Record<string, Json>>,
  ) => append(new Date(now()).toISOString(), artifact, type, fields);
  const changed = () => {
    revision += 1;
  };
  const libraries = fakeLibraries({
    seeds: artifacts.flatMap((artifact) =>
      artifact.library ? [[artifact.id, artifact.library] as const] : [],
    ),
    access: (token, artifactId) => {
      const person = tokens.get(token);
      if (person === undefined) return unauthenticated();
      const artifact = artifacts.find((item) => item.id === artifactId);
      return artifact
        ? { person, archived: artifact.archive !== undefined }
        : notFound();
    },
    id: nextId,
    now: iso,
    record: (artifact, { file, person, action }, name) => {
      emit(artifact, "artifact.file-changed", { file, person, action, name });
      changed();
    },
  });

  const member = (username: string) =>
    seed.members.find((m) => m.username === username);
  const holdsLaunchRole = (person: string) =>
    member(person)?.roles.includes("engineering") === true;
  const launchDetail = (artifact: DemoArtifact, person: string) =>
    artifact.launches?.map((launch) => ({
      ...launch,
      canDecide:
        !artifact.archive &&
        !launch.decisionPending &&
        launch.pending !== null &&
        holdsLaunchRole(person),
    }));
  const eventsOf = (id: string) => log.filter((event) => event.artifact === id);
  const executionDetail = (
    artifact: DemoArtifact,
    person: string,
  ): readonly ExecutionRunView[] => {
    const events = eventsOf(artifact.id);
    const runs = executionRuns(events);
    const engineering = member(person)?.roles.includes("engineering") === true;
    const busy =
      restartActivity(events) === "waiting" ||
      runs.some((run) => run.state === "running" || run.state === "stopped");
    const reason =
      artifact.archive !== undefined
        ? archivedRefusal()
        : busy
          ? conflict("execution-run-going", "an execution is in progress")
          : !engineering
            ? apiRefusal(403, "role-required", "engineering role required")
            : null;
    return runs.flatMap((run) =>
      run.execution === null
        ? []
        : [
            {
              id: run.id,
              execution: run.execution,
              state: run.state === "running" ? "going" : run.state,
              kind:
                run.state === "finished" || run.state === "resolved"
                  ? null
                  : (run.ending?.kind ?? null),
              canResolve:
                artifact.archive === undefined &&
                run.state === "stopped" &&
                engineering,
              ...(run.resolution?.status === "pending"
                ? { resolutionPending: true }
                : {}),
              startedAt: run.startedAt,
              endedAt: run.ending?.at ?? null,
              restart:
                reason === null
                  ? { canRestart: true }
                  : {
                      canRestart: false,
                      reason: { code: reason.code, message: reason.message },
                    },
            },
          ],
    );
  };
  const flowById = (id: string) => flows.find((f) => f.id === id);
  const findRun = (id: string) => {
    for (const artifact of artifacts)
      for (const run of artifact.runs)
        if (run.id === id) return { artifact, run };
    return undefined;
  };
  const stepDef = (run: DemoRun, step: string) =>
    run.flow.steps.find((s) => s.id === step);
  const current = (step: DemoStep): DemoVersion | null =>
    step.versions.at(-1) ?? null;

  const blankVersion = (
    artifact: string,
    run: DemoRun,
    step: DemoStep,
  ): DemoVersion => {
    const def = stepDef(run, step.id);
    return {
      number: step.versions.length + 1,
      ran: null,
      fields: (def?.fields ?? []).map((f) => ({ ...clone(f) })),
      files: [],
      generationFiles: libraries.generationFiles(artifact),
      inputs: [],
      comments: [],
      reactions: [],
    };
  };

  const startRound = (artifact: string, step: DemoStep) => {
    step.state = "writing";
    step.round = {
      startedAt: iso(),
      attempt: 1,
      runner: null,
      readyAt: now() + roundMs,
      fails: false,
      problems: [],
      generationFiles: libraries.generationFiles(artifact),
    };
  };

  /** A step starts: a round writes its first version, or the form opens. */
  const openStep = (artifact: DemoArtifact, run: DemoRun, index: number) => {
    const step = run.steps[index];
    const def = stepDef(run, step?.id ?? "");
    if (step === undefined || def === undefined) return;
    if (def.skills.start !== undefined) startRound(artifact.id, step);
    else {
      step.state = "open";
      const version = blankVersion(artifact.id, run, step);
      step.versions.push(version);
      emit(artifact.id, "version.recorded", {
        flowRun: run.id,
        step: step.id,
        number: version.number,
      });
    }
  };

  const record = (
    artifact: DemoArtifact,
    run: DemoRun,
    step: DemoStep,
    kind: "start" | "revision",
  ) => {
    const def = stepDef(run, step.id);
    const number = step.versions.length + 1;
    const written = seed.write({ artifact, run, step, kind, number });
    const fields: Field[] = [
      ...(def?.fields ?? []).map((f) =>
        f.readOnly
          ? { ...clone(f), value: written.values[f.name] ?? "" }
          : { ...clone(f) },
      ),
      ...(written.added ?? []).map((f) => clone(f)),
    ];
    emit(artifact.id, "version.recorded", {
      flowRun: run.id,
      step: step.id,
      number,
    });
    step.versions.push({
      number,
      ran: { model: "acme-ai/assistant", thinking: null, fallback: null },
      fields,
      ...demoVersionFiles(written.fileContents),
      generationFiles: step.round?.generationFiles ?? null,
      inputs: [],
      comments: [],
      reactions: [],
    });
    step.state = "open";
    step.round = null;
  };

  const advance = () => {
    const t = now();
    while ((launchChanges[0]?.atMs ?? Infinity) <= t)
      launchChanges.shift()?.apply();
    while (
      later.length > 0 &&
      (later[0]?.atMs ?? Number.POSITIVE_INFINITY) <= t
    ) {
      const e = later.shift();
      if (e) {
        emit(e.artifact, e.type, e.fields);
        changed();
      }
    }
    for (const artifact of artifacts)
      for (const run of artifact.runs)
        for (const step of run.steps) {
          const round = step.round;
          if (step.state !== "writing" || round === null) continue;
          if (
            round.runner === null &&
            t >= Date.parse(round.startedAt) + 1200
          ) {
            round.runner = "runner-1";
            changed();
          }
          if (t < round.readyAt) continue;
          if (round.fails) {
            if (round.attempt < 3) {
              round.attempt += 1;
              round.readyAt = t + roundMs / 2;
              round.problems = [
                'fields.json: the required field "cause" came back empty',
              ];
            } else {
              step.state = "failed";
              emit(artifact.id, "round.failed", {
                flowRun: run.id,
                step: step.id,
              });
            }
            changed();
            continue;
          }
          record(
            artifact,
            run,
            step,
            step.versions.length === 0 ? "start" : "revision",
          );
          changed();
        }
  };

  const rolesOf = (person: string) => member(person)?.roles ?? [];

  const counts = (
    rule: Flow["steps"][number]["rule"],
    roles: readonly string[],
  ) => rule.roles.length === 0 || roles.some((r) => rule.roles.includes(r));

  const ruleOf = (
    run: DemoRun,
    step: DemoStep,
    reactions: readonly Reaction[],
  ): Step["rule"] => {
    const def = stepDef(run, step.id);
    const rule = def?.rule ?? { minPeople: 1, roles: [] };
    const counted = reactions.filter((r) => r.counts);
    const people = counted.map((r) => r.person);
    const missingRoles = rule.roles.filter(
      (role) => !counted.some((r) => r.roles.includes(role)),
    );
    return {
      minPeople: rule.minPeople,
      roles: [...rule.roles],
      counted: people,
      missingRoles,
      met: people.length >= rule.minPeople && missingRoles.length === 0,
    };
  };

  const startable = (artifact: DemoArtifact) =>
    flows.map((flow) => {
      if (artifact.archive !== undefined)
        return {
          id: flow.id,
          name: flow.name,
          canStart: false,
          reason: archivedRefusal(),
        };
      const going = artifact.runs.some((r) => r.state === "running");
      const ran = artifact.runs.some((r) => r.flow.id === flow.id);
      const missing = flow.requires.filter(
        (req) =>
          !artifact.runs.some(
            (r) => r.flow.id === req && r.state === "finished",
          ),
      );
      if (ran)
        return {
          id: flow.id,
          name: flow.name,
          canStart: false,
          reason: {
            code: "flow-already-ran",
            message: "This flow already ran.",
          },
        };
      if (going)
        return {
          id: flow.id,
          name: flow.name,
          canStart: false,
          reason: {
            code: "flow-run-going",
            message: "A flow is in progress.",
          },
        };
      if (missing.length > 0)
        return {
          id: flow.id,
          name: flow.name,
          canStart: false,
          reason: {
            code: "requirements-unmet",
            message: "Depends on other flows.",
            missing,
          },
        };
      return { id: flow.id, name: flow.name, canStart: true };
    });

  const artifactOf = (
    artifact: DemoArtifact,
    withStartable: boolean,
  ): Artifact => {
    const ranFlows = [...new Set(artifact.runs.map((r) => r.flow.id))];
    return {
      id: artifact.id,
      title: artifact.title ?? generatedTitle(artifact),
      archived: artifact.archive !== undefined,
      archivedAt: artifact.archive?.at ?? null,
      archivedBy: artifact.archive?.by ?? null,
      createdBy: artifact.createdBy,
      createdAt: artifact.createdAt,
      flows: ranFlows.map((id) => ({
        id,
        name: flowById(id)?.name ?? id,
        finished: artifact.runs.some(
          (r) => r.flow.id === id && r.state === "finished",
        ),
      })),
      flowRuns: artifact.runs.map((run) => ({
        id: run.id,
        ordinal: run.ordinal,
        flow: {
          id: run.flow.id,
          name: run.flow.name,
          version: run.flow.version,
        },
        state: run.state,
        startedBy: run.startedBy,
        startedAt: run.startedAt,
        finishedAt: run.finishedAt,
        steps: run.steps.map((s) => ({
          id: s.id,
          name: stepDef(run, s.id)?.name ?? s.id,
          state: s.state,
          version: current(s)?.number ?? null,
        })),
      })),
      ...(withStartable ? { startable: startable(artifact) } : {}),
    };
  };

  const snapshotOf = (version: DemoVersion, person: string): Json =>
    Object.fromEntries(
      version.inputs
        .filter((i) => i.person === person && !isEmpty(i.value))
        .map((i) => [i.field, i.value]),
    );

  const stepOf = (
    artifact: DemoArtifact,
    run: DemoRun,
    step: DemoStep,
    me: string,
  ): Step => {
    const def = stepDef(run, step.id);
    const version = current(step);
    const open = step.state === "open";
    const finished = step.state === "finished";
    const selection = finished
      ? (step.approvedSelection ?? {
          selectionRevision: 0,
          consideredFiles: [],
        })
      : libraries.selection(artifact.id);
    const reactions = (version?.reactions ?? []).filter(
      (r) => (r.selectionRevision ?? 0) === selection.selectionRevision,
    );
    const history =
      finished || step.state === "failed" || step.state === "writing"
        ? step.versions.slice(
            0,
            finished ? -1 : step.state === "writing" ? undefined : -1,
          )
        : step.versions.slice(0, -1);
    const shown = step.state === "writing" ? null : version;
    const hasInputs = (version?.fields ?? []).some((f) => !f.readOnly);
    const actions: Step["actions"] = open
      ? [
          ...(hasInputs ? (["save-input"] as const) : []),
          "comment",
          "approve",
          ...(def?.skills.revision !== undefined
            ? (["request-revision"] as const)
            : []),
        ]
      : step.state === "failed"
        ? ["retry"]
        : [];
    const fieldsFor = (v: DemoVersion, mine: boolean): Field[] =>
      v.fields.map((f) => {
        if (f.readOnly || !mine) return { ...f };
        const input = v.inputs.find(
          (i) => i.person === me && i.field === f.name,
        );
        return input === undefined ? { ...f } : { ...f, input: input.value };
      });
    const historyOf = (v: DemoVersion) => ({
      number: v.number,
      ran: v.ran,
      fields: v.fields.map((f) => ({ ...f })),
      files: [...v.files],
      generationFiles: v.generationFiles ?? null,
      inputs: v.inputs.filter((i) => !isEmpty(i.value)).map((i) => ({ ...i })),
      comments: [...v.comments],
      reactions: v.reactions.map((r) => ({ ...r })),
    });
    return {
      artifact: artifact.id,
      flowRun: run.id,
      callerRoles: rolesOf(me),
      ...selection,
      step: {
        id: step.id,
        name: def?.name ?? step.id,
        state: step.state,
        fields: (def?.fields ?? []).map((f) => f.name),
        skills: { ...(def?.skills ?? {}) },
      },
      current:
        shown === null
          ? null
          : {
              number: shown.number,
              ran: shown.ran,
              fields: fieldsFor(shown, open),
              files: [...shown.files],
              generationFiles: shown.generationFiles ?? null,
              comments: [...shown.comments],
              reactions: reactions.map((r) => ({ ...r })),
            },
      round:
        step.round === null
          ? null
          : {
              state: step.state === "failed" ? "failed" : "running",
              attempts: step.round.attempt,
              ...(step.round.problems.length > 0
                ? { problems: [...step.round.problems] }
                : {}),
              startedAt: step.round.startedAt,
              attempt: step.round.attempt,
              attemptLimit: 3,
              runner: step.round.runner,
            },
      rule: ruleOf(run, step, reactions),
      history: history.map(historyOf),
      content:
        finished && version !== null
          ? {
              number: version.number,
              fields: version.fields.map((f) => ({ ...f })),
              files: [...version.files],
              generationFiles: version.generationFiles ?? null,
              approvals: reactions
                .filter((r) => r.reaction === "approve")
                .map((r) => ({
                  person: r.person,
                  roles: r.roles,
                  counts: r.counts,
                  snapshot: r.snapshot,
                })),
            }
          : null,
      actions,
    };
  };

  const guard = <T>(
    token: string,
    then: (person: string) => T | ApiRefusal,
  ): Promise<T | ApiRefusal> => {
    advance();
    const person = tokens.get(token);
    return Promise.resolve(
      person === undefined ? unauthenticated() : then(person),
    );
  };

  const stepAccess =
    (write: boolean) =>
    <T>(
      token: string,
      flowRun: string,
      stepId: string,
      then: (
        person: string,
        found: { artifact: DemoArtifact; run: DemoRun; step: DemoStep },
      ) => T | ApiRefusal,
    ) =>
      guard(token, (person) => {
        const found = findRun(flowRun);
        const step = found?.run.steps.find((s) => s.id === stepId);
        if (found === undefined || step === undefined) return notFound();
        if (write && found.artifact.archive !== undefined)
          return archivedRefusal();
        return then(person, { ...found, step });
      });
  const withStep = stepAccess(false);
  const writeStep = stepAccess(true);

  const readVersionFile = <T>(
    token: string,
    flowRun: string,
    stepId: string,
    version: number,
    path: string,
    read: (file: string) => T,
  ) =>
    withStep(token, flowRun, stepId, (_person, { step }) => {
      const files = step.versions.find(
        (entry) => entry.number === version,
      )?.fileContents;
      const file =
        files && Object.hasOwn(files, path) ? files[path] : undefined;
      return file === undefined ? notFound() : read(file);
    });

  const setArchived = (token: string, id: string, archive: boolean) =>
    guard(token, (person) => {
      const artifact = artifacts.find((a) => a.id === id);
      if (artifact === undefined) return notFound();
      if (archive === (artifact.archive !== undefined))
        return archive
          ? archivedRefusal()
          : conflict("artifact-not-archived", "the hypothesis is not archived");
      if (archive) {
        const writing = artifact.runs.some((r) =>
          r.steps.some((s) => s.state === "writing"),
        );
        const events = eventsOf(id);
        const executing =
          restartActivity(events) === "waiting" ||
          executionRuns(events).some(
            (r) => r.state === "running" || r.state === "stopped",
          );
        if (
          writing ||
          executing ||
          artifact.launches?.some(
            (launch) =>
              launch.stage !== "protected" && launch.stage !== "promoted",
          )
        )
          return conflict("artifact-busy", "work is in progress");
        artifact.archive = { at: iso(), by: person };
      } else {
        delete artifact.archive;
      }
      emit(id, archive ? "artifact.archived" : "artifact.unarchived", {
        person,
      });
      changed();
      return null;
    });

  const writable = (step: DemoStep, version: number): ApiRefusal | null => {
    if (step.state === "writing")
      return conflict("round-writing", "AI is writing");
    if (step.state === "failed") return conflict("round-failed", "failed");
    if (step.state === "finished") return conflict("step-finished", "finished");
    if (step.state === "waiting") return conflict("step-waiting", "waiting");
    if (current(step)?.number !== version)
      return conflict("stale-version", "stale version");
    return null;
  };

  const finishStep = (
    artifact: DemoArtifact,
    run: DemoRun,
    step: DemoStep,
    person: string,
  ) => {
    step.state = "finished";
    emit(artifact.id, "step.finished", {
      flowRun: run.id,
      person,
      step: step.id,
      number: current(step)?.number ?? 1,
    });
    const index = run.steps.indexOf(step);
    if (index + 1 < run.steps.length) openStep(artifact, run, index + 1);
    else {
      run.state = "finished";
      run.finishedAt = iso();
      emit(artifact.id, "flow-run.finished", {
        flowRun: run.id,
        person,
        flow: run.flow.id,
      });
    }
  };

  async function* updates(
    token: string,
    signal: AbortSignal,
  ): AsyncGenerator<UpdateEvent | ApiRefusal> {
    if (!tokens.has(token)) {
      yield unauthenticated();
      return;
    }
    let seen = revision;
    yield "open";
    let quiet = 0;
    while (!signal.aborted && tokens.has(token)) {
      await new Promise((done) => setTimeout(done, 500));
      if (signal.aborted || !tokens.has(token)) return;
      advance();
      quiet += 500;
      if (revision !== seen) {
        seen = revision;
        quiet = 0;
        yield "changed";
      } else if (quiet >= 15_000) {
        quiet = 0;
        yield "alive";
      }
    }
  }

  const api: StudioApi = {
    ...libraries.api,
    signIn: (username, password) => {
      if (member(username) === undefined || password === "")
        return Promise.resolve(
          apiRefusal(401, "unauthenticated", "wrong username or password"),
        );
      const token = `demo-${username}-${nextId()}`;
      tokens.set(token, username);
      return Promise.resolve({
        token,
        username,
        expiresAt: new Date(now() + 12 * 3600_000).toISOString(),
      });
    },
    signOut: async (token) => (tokens.delete(token) ? null : unauthenticated()),
    catalog: (token) => guard(token, () => clone(seed.catalog)),
    flows: (token) =>
      guard(token, () => ({ flows: clone(flows), refused: [] })),
    startFlowRun: (token, flowId, artifactId) =>
      guard(token, (person) => {
        const flow = flowById(flowId);
        if (flow === undefined) return notFound();
        let artifact: DemoArtifact | undefined;
        if (artifactId === null) {
          if (flow.requires.length > 0)
            return conflict("requirements-unmet", "depends on other flows");
          artifact = {
            id: nextId(),
            createdBy: person,
            createdAt: iso(),
            runs: [],
            launches: [],
          };
          artifacts.unshift(artifact);
        } else {
          artifact = artifacts.find((a) => a.id === artifactId);
          if (artifact === undefined) return notFound();
          const option = startable(artifact).find((o) => o.id === flowId);
          if (option?.canStart !== true)
            return apiRefusal(
              409,
              option?.reason?.code ?? "invalid-request",
              option?.reason?.message ?? "",
            );
        }
        const run: DemoRun = {
          id: nextId(),
          ordinal: artifact.runs.length + 1,
          flow: clone(flow),
          state: "running",
          startedBy: person,
          startedAt: iso(),
          finishedAt: null,
          steps: flow.steps.map((s) => ({
            id: s.id,
            state: "waiting",
            versions: [],
            round: null,
          })),
        };
        artifact.runs.push(run);
        emit(artifact.id, "flow-run.started", {
          flowRun: run.id,
          person,
          flow: { id: flow.id, name: flow.name, version: flow.version },
        });
        openStep(artifact, run, 0);
        changed();
        return { artifact: artifact.id, flowRun: run.id };
      }),
    artifacts: (token, archived = false) =>
      guard(token, () =>
        artifacts
          .filter((a) => (a.archive !== undefined) === archived)
          .map((a) => artifactOf(a, false)),
      ),
    artifactList: (token, query) =>
      guard(token, (person) => {
        const roles = member(person)?.roles ?? [];
        const rows = artifacts.map((artifact) => {
          const events = eventsOf(artifact.id);
          const summary = fakeSummary(
            artifactOf(artifact, false),
            events.at(-1)?.time ?? artifact.createdAt,
          );
          const stops = executionRuns(events).flatMap((run) =>
            run.state === "stopped" && run.ending !== null
              ? [
                  {
                    executionRun: run.id,
                    kind: run.ending.kind,
                    reason: run.ending.need ?? "",
                  },
                ]
              : [],
          );
          const pendingLaunches = (artifact.launches ?? []).flatMap(
            ({ launch, execution, pending }) =>
              pending === null
                ? []
                : [{ launch, execution, reason: pending.reason }],
          );
          return {
            ...summary,
            ...(stops.length > 0 ? { stoppedExecutions: stops } : {}),
            ...(pendingLaunches.length > 0 ? { pendingLaunches } : {}),
          };
        });
        return fakeList(query, rows, (row) => {
          if (row.stoppedExecutions?.length && roles.includes("engineering"))
            return true;
          if (row.pendingLaunches?.length && holdsLaunchRole(person))
            return true;
          const run = artifacts
            .find((artifact) => artifact.id === row.id)
            ?.runs.at(-1);
          const step = run?.steps.find(
            (item) => item.id === row.flowRun?.step?.id,
          );
          const reacted =
            step &&
            current(step)?.reactions.some(
              (reaction) =>
                reaction.person === person &&
                (reaction.selectionRevision ?? 0) ===
                  libraries.selection(row.id).selectionRevision,
            );
          return fakeNeedsAction(
            row.flowRun,
            run && step ? (stepDef(run, step.id)?.rule.roles ?? []) : [],
            roles,
            reacted ?? false,
          );
        });
      }),
    listUpdates: updates,
    archiveArtifact: (token, id) => setArchived(token, id, true),
    unarchiveArtifact: (token, id) => setArchived(token, id, false),
    renameArtifact: (token, id, title) =>
      guard(token, (person) => {
        const artifact = artifacts.find((a) => a.id === id);
        if (artifact === undefined) return notFound();
        if (artifact.archive !== undefined) return archivedRefusal();
        if (title.trim() === "")
          return apiRefusal(
            400,
            "invalid-request",
            "the title cannot be empty",
          );
        if (artifact.title === title) return null;
        artifact.title = title;
        emit(id, "artifact.title-changed", { title, person });
        changed();
        return null;
      }),
    artifact: (token, id) =>
      guard(token, (person) => {
        const artifact = artifacts.find((a) => a.id === id);
        return artifact === undefined
          ? notFound()
          : {
              ...artifactOf(artifact, true),
              executionRuns: executionDetail(artifact, person),
              ...(artifact.launches
                ? { launches: launchDetail(artifact, person) ?? [] }
                : {}),
            };
      }),
    decideLaunch: (token, id, launchId, request, action, note) =>
      guard(token, (person) => {
        const artifact = artifacts.find((a) => a.id === id);
        if (!artifact) return notFound();
        if (artifact.archive) return archivedRefusal();
        if (note !== undefined && note.length > launchNoteLimit)
          return apiRefusal(400, "invalid-request", "note too long");
        const views = artifact.launches ?? [];
        const index = views.findIndex((launch) => launch.launch === launchId);
        const launch = views[index];
        if (!launch) return notFound();
        if (!holdsLaunchRole(person))
          return apiRefusal(403, "role-required", "engineering role required");
        if (
          launch.pending?.id !== request ||
          launch.decisionPending ||
          !launch.pending.actions.includes(action) ||
          (action === "promote" && !canPromoteLaunch(launch))
        )
          return conflict(
            "execution-run-going",
            "the launch request does not accept a decision",
          );
        if (!validLaunchNote(action, note ?? ""))
          return apiRefusal(
            400,
            "invalid-request",
            "a promotion requires a note",
          );

        const decision = nextId();
        const comparison =
          action === "promote" ? launchComparisonSnapshot(launch) : null;
        const replace = (view: LaunchView) => {
          views[index] = view;
          const progress = demoLaunchProgress(id, iso(), view);
          emit(id, progress.type, progress.fields);
          changed();
        };
        const recordEffect = (
          effect: string,
          outcome: LaunchView["effects"][number]["outcome"],
        ) =>
          emit(id, "launch.effect-recorded", {
            launch: launchId,
            effect,
            outcome,
          });
        views[index] = {
          ...launch,
          decisionPending: true,
          decisionRejection: null,
        };
        emit(id, "launch.decision-requested", {
          launch: launchId,
          request,
          action,
          factId: decision,
          person,
        });
        changed();
        laterLaunch(() => {
          const current = views[index];
          if (
            !current ||
            current.pending?.id !== request ||
            !current.decisionPending ||
            !current.pending.actions.includes(action)
          ) {
            emit(id, "launch.decision-answered", {
              launch: launchId,
              request,
              decision,
              accepted: false,
              reason: "The request is no longer the current one.",
            });
            changed();
            return;
          }
          const rejection =
            action === "promote" &&
            (!canPromoteLaunch(current) ||
              launchComparisonSnapshot(current) !== comparison)
              ? "The comparison changed."
              : null;
          emit(id, "launch.decision-answered", {
            launch: launchId,
            request,
            decision,
            accepted: rejection === null,
            reason: rejection,
          });
          if (rejection !== null) {
            replace({
              ...current,
              pending: { ...current.pending, id: nextId(), reason: rejection },
              decisionPending: false,
              decisionRejection: null,
            });
            return;
          }
          const cleared = {
            ...current,
            pending: null,
            decisionPending: false,
            decisionRejection: null,
          };
          if (action === "recheck") {
            replace({
              ...cleared,
              stage: "observing",
              reason: null,
              nextCheckAt: new Date(now() + 60_000).toISOString(),
              readings: current.readings.map((reading) => ({
                ...reading,
                sampleCount: 75,
                value: 0.01,
                observedAt: iso(),
                problem: null,
              })),
            });
            return;
          }
          if (action === "service-reversal") {
            replace({
              ...cleared,
              pending: {
                id: nextId(),
                kind: "service-handoff",
                reason:
                  "The manual reversal was recorded. The exposure still awaits a decision.",
                actions: ["recheck", "disable"],
              },
            });
            return;
          }
          if (action === "promote") {
            const promoting: LaunchView = {
              ...cleared,
              stage: "promoting",
              reason: null,
              effects: [
                ...current.effects,
                { effect: "promote", outcome: "requested" },
              ],
            };
            recordEffect("promote", "requested");
            replace(promoting);
            laterLaunch(() => {
              if (views[index] !== promoting) return;
              const ending: LaunchView = {
                ...promoting,
                effects: [
                  ...current.effects,
                  { effect: "promote", outcome: "confirmed" },
                  { effect: "end", outcome: "requested" },
                ],
              };
              recordEffect("promote", "confirmed");
              recordEffect("end", "requested");
              replace(ending);
              laterLaunch(() => {
                if (views[index] !== ending) return;
                recordEffect("end", "confirmed");
                replace({
                  ...ending,
                  stage: "promoted",
                  effects: [
                    ...current.effects,
                    { effect: "promote", outcome: "confirmed" },
                    { effect: "end", outcome: "confirmed" },
                  ],
                });
              });
            });
            return;
          }
          const protecting: LaunchView = {
            ...cleared,
            stage: "protecting",
            reason: "Turning the flag off.",
            effects: [
              ...current.effects,
              { effect: "disable", outcome: "requested" },
            ],
          };
          replace(protecting);
          laterLaunch(() => {
            if (views[index] !== protecting) return;
            for (const effect of ["disable", "end"])
              recordEffect(effect, "confirmed");
            replace({
              ...protecting,
              stage: "protected",
              reason: null,
              effects: [
                ...current.effects,
                { effect: "disable", outcome: "confirmed" },
                { effect: "end", outcome: "confirmed" },
              ],
            });
          });
        });
        return { launch: launchId };
      }),
    restartExecutionRun: (token, id, runId, mode, note) =>
      guard(token, (person) => {
        const artifact = artifacts.find((a) => a.id === id);
        if (artifact === undefined) return notFound();
        if (artifact.archive !== undefined) return archivedRefusal();
        const run = executionDetail(artifact, person).find(
          (r) => r.id === runId,
        );
        if (run === undefined) return notFound();
        if (mode !== "from-scratch")
          return conflict(
            "restart-mode-unavailable",
            "can only run from scratch",
          );
        if (note !== null && note.length > restartNoteLimit)
          return apiRefusal(400, "invalid-request", "note too long");
        if (!run.restart.canRestart) {
          const { code, message } = run.restart.reason;
          return apiRefusal(
            code === "role-required" ? 403 : 409,
            code,
            message,
          );
        }
        emit(id, "execution-run.restart-requested", {
          executionRun: runId,
          execution: run.execution.id,
          mode,
          person,
        });
        later.push(...restartStartEvents(id, nextId(), run.execution, now()));
        later.sort((a, b) => a.atMs - b.atMs);
        changed();
        return { executionRun: runId, mode };
      }),
    resolveExecutionRun: (token, id, runId, note) =>
      guard(token, (person) => {
        const artifact = artifacts.find((a) => a.id === id);
        if (artifact === undefined) return notFound();
        if (artifact.archive !== undefined) return archivedRefusal();
        if (!validResolutionNote(note))
          return apiRefusal(
            400,
            "invalid-request",
            "note required or too long",
          );
        const run = executionDetail(artifact, person).find(
          (r) => r.id === runId,
        );
        if (run === undefined) return notFound();
        if (run.state !== "stopped" || run.resolutionPending)
          return conflict(
            "execution-run-going",
            "the execution does not accept a request",
          );
        if (!run.canResolve)
          return apiRefusal(403, "role-required", "engineering role required");
        const retry =
          seed.acceptResolutions === true ||
          eventsOf(id).some(
            (event) =>
              event.type === "execution-run.resolution-rejected" &&
              event.executionRun === runId,
          );
        const request = nextId();
        emit(id, "execution-run.resolution-requested", {
          executionRun: runId,
          execution: run.execution.id,
          note: note.trim(),
          person,
          factId: request,
        });
        later.push({
          artifact: id,
          atMs: now() + 5000,
          type: retry
            ? "execution-run.resolved"
            : "execution-run.resolution-rejected",
          fields: {
            executionRun: runId,
            request,
            ...(retry ? {} : { reason: "the demo rejected the first request" }),
          },
        });
        later.sort((a, b) => a.atMs - b.atMs);
        changed();
        return { executionRun: runId };
      }),
    step: (token, flowRun, stepId) =>
      withStep(token, flowRun, stepId, (person, { artifact, run, step }) =>
        stepOf(artifact, run, step, person),
      ),
    versionFile: (token, flowRun, stepId, version, path) =>
      readVersionFile(token, flowRun, stepId, version, path, (file) => file),
    downloadVersionFile: (token, flowRun, stepId, version, path) =>
      readVersionFile(
        token,
        flowRun,
        stepId,
        version,
        path,
        (file) => new Blob([file]),
      ),
    saveInput: (token, flowRun, stepId, field, version, value) =>
      writeStep(token, flowRun, stepId, (person, { step }) => {
        const refused = writable(step, version);
        if (refused) return refused;
        const v = current(step);
        const f = v?.fields.find((x) => x.name === field);
        if (v === null || f === undefined) return notFound();
        if (f.readOnly) return conflict("not-an-input", "AI field");
        v.inputs = v.inputs.filter(
          (i) => !(i.person === person && i.field === field),
        );
        if (!isEmpty(value)) v.inputs.push({ person, field, value });
        changed();
        return null;
      }),
    comment: (token, flowRun, stepId, version, field, text, anchor) =>
      writeStep(token, flowRun, stepId, (person, { step }) => {
        const refused = writable(step, version);
        if (refused) return refused;
        const v = current(step);
        if (v === null) return notFound();
        if (
          anchor?.file !== undefined &&
          !v.files.some((f) => f.path === anchor.file)
        )
          return notFound();
        const id = nextId();
        v.comments.push({
          id,
          field,
          person,
          text,
          at: iso(),
          ...(anchor === undefined ? {} : { anchor }),
        });
        changed();
        return { id };
      }),
    react: (token, flowRun, stepId, version, reaction, selectionRevision = 0) =>
      writeStep(token, flowRun, stepId, (person, { artifact, run, step }) => {
        const refused = writable(step, version);
        if (refused) return refused;
        const selection = libraries.selection(artifact.id);
        if (selection.selectionRevision !== selectionRevision)
          return conflict("stale-selection", "the considered files changed");
        const def = stepDef(run, step.id);
        const v = current(step);
        if (v === null || def === undefined) return notFound();
        if (
          reaction === "request-revision" &&
          def.skills.revision === undefined
        )
          return conflict("no-revision-skill", "no revision");
        const missing = v.fields.filter(
          (f) =>
            !f.readOnly &&
            f.required &&
            isEmpty(
              v.inputs.find((i) => i.person === person && i.field === f.name)
                ?.value,
            ),
        );
        if (missing.length > 0)
          return conflict("required-input", "required answers are missing");
        const roles = rolesOf(person);
        v.reactions = v.reactions.filter((r) => r.person !== person);
        v.reactions.push({
          person,
          reaction,
          roles: [...roles],
          counts: counts(def.rule, roles),
          at: iso(),
          snapshot: snapshotOf(v, person),
          selectionRevision,
        });
        emit(
          artifact.id,
          reaction === "approve"
            ? "version.approved"
            : "version.revision-requested",
          { flowRun: run.id, person, step: step.id, number: v.number },
        );
        const reactions = v.reactions.filter(
          (r) => (r.selectionRevision ?? 0) === selectionRevision,
        );
        const rule = ruleOf(run, step, reactions);
        if (rule.met) {
          const revise = reactions.some(
            (r) => r.counts && r.reaction === "request-revision",
          );
          if (revise) startRound(artifact.id, step);
          else {
            step.approvedSelection = selection;
            finishStep(artifact, run, step, person);
          }
        }
        changed();
        return { state: step.state };
      }),
    retry: (token, flowRun, stepId) =>
      writeStep(token, flowRun, stepId, (_person, { artifact, step }) => {
        if (step.state !== "failed")
          return conflict("round-not-failed", "nothing to retry");
        startRound(artifact.id, step);
        changed();
        return { state: step.state };
      }),
    artifactEvents: (token, artifact) =>
      guard(token, () => {
        if (!artifacts.some((a) => a.id === artifact)) return notFound();
        const events = log.filter((e) => e.artifact === artifact);
        return {
          events: clone(events),
          position: events.at(-1)?.position ?? "0",
        };
      }),
    artifactEventStream: (token, artifact, after, signal) => ({
      async *[Symbol.asyncIterator](): AsyncGenerator<
        ArtifactEvent | ApiRefusal
      > {
        if (!tokens.has(token)) {
          yield unauthenticated();
          return;
        }
        if (!artifacts.some((a) => a.id === artifact)) {
          yield notFound();
          return;
        }
        if (!/^(0|[1-9][0-9]*)$/.test(after)) {
          yield apiRefusal(400, "invalid-request", "invalid position");
          return;
        }
        let position = BigInt(after);
        while (!signal.aborted && tokens.has(token)) {
          advance();
          for (const e of log)
            if (e.artifact === artifact && BigInt(e.position) > position) {
              if (signal.aborted || !tokens.has(token)) return;
              position = BigInt(e.position);
              yield clone(e);
            }
          await new Promise((done) => setTimeout(done, 400));
        }
      },
    }),
    updates: (token, _artifact, signal) => updates(token, signal),
  };

  return {
    api,
    advance,
    revision: () => revision,
    artifacts: () => artifacts,
    member,
    person: (token) => tokens.get(token),
    touch: changed,
    events: () => log,
    schedule: (events) => {
      later.push(...events);
      later.sort((a, b) => a.atMs - b.atMs);
    },
    record: (artifact, type, fields) => {
      emit(artifact, type, fields);
      changed();
    },
    putLaunch: (id, view) => {
      const artifact = artifacts.find((a) => a.id === id);
      if (artifact === undefined) return;
      const views = artifact.launches ?? [];
      artifact.launches = views;
      const index = views.findIndex((l) => l.launch === view.launch);
      if (index < 0) views.push(view);
      else views[index] = view;
      const progress = demoLaunchProgress(id, iso(), view);
      emit(id, progress.type, progress.fields);
      changed();
    },
  };
}

/** A flow field as the workspace declares it. */
export const declared = (
  name: string,
  component: string,
  label: string,
  readOnly: boolean,
  required = true,
  placeholder?: string,
): FlowField => ({
  name,
  component,
  props: { label, ...(placeholder ? { placeholder } : {}) },
  readOnly,
  required,
});

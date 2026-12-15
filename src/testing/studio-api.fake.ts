// An in-memory Studio for the StudioApi contract: accounts, form steps (no
// rounds), inputs, comments, reactions with the rule, and the updates signal.
// Steps with skills are outside the contract, so the fake starts none.
import {
  type ApiRefusal,
  type Artifact,
  type ArtifactEvent,
  apiRefusal,
  type Catalog,
  type Flow,
  type FlowField,
  type Json,
  type LibrarySelection,
  type ReactionKind,
  type Step,
  type StepState,
} from "../domain/api.ts";
import type { StudioApi } from "../ports.ts";
import { fakeLibraries } from "./artifact-library.fake.ts";
import {
  fakeList,
  fakeNeedsAction,
  fakeSummary,
} from "./artifact-list.fake.ts";
import {
  catalogFile,
  followFlow,
  formFlow,
  pairFlow,
  password,
  teamFile,
} from "./workspace.ts";

type Member = { username: string; roles: readonly string[] };

type Reaction = {
  person: string;
  reaction: ReactionKind;
  roles: readonly string[];
  counts: boolean;
  at: string;
  snapshot: Json;
  selectionRevision: number;
};

type StepRow = {
  state: StepState;
  version: number | null;
  inputs: Map<string, Json>;
  comments: {
    id: string;
    field: string;
    person: string;
    text: string;
    at: string;
  }[];
  reactions: Reaction[];
  approvedSelection?: LibrarySelection;
};

type Run = {
  id: string;
  ordinal: number;
  flow: Flow;
  state: "running" | "finished";
  startedBy: string;
  startedAt: string;
  finishedAt: string | null;
  steps: StepRow[];
};

type ArtifactRow = {
  id: string;
  title?: string | null;
  archive?: { at: string; by: string };
  createdBy: string;
  createdAt: string;
  runs: Run[];
};

const asFlow = (
  yaml: typeof formFlow | typeof pairFlow | typeof followFlow,
): Flow => ({
  id: yaml.id,
  name: yaml.name,
  version: yaml.version,
  requires: "requires" in yaml ? [...yaml.requires] : [],
  steps: yaml.steps.map((s) => ({
    id: s.id,
    name: s.name,
    skills: {},
    fields: s.fields.map(
      (f): FlowField => ({
        name: f.name,
        component: f.component,
        props: { ...f.props },
        readOnly: false,
        required: "required" in f ? f.required : false,
      }),
    ),
    rule: {
      minPeople: s.rule.minPeople,
      roles: "roles" in s.rule ? [...s.rule.roles] : [],
    },
  })),
});

const refusalOf = {
  unauthenticated: () => apiRefusal(401, "unauthenticated", "no valid session"),
  notFound: () => apiRefusal(404, "not-found", "not found"),
  conflict: (code: string) => apiRefusal(409, code, code),
  invalid: (message: string) => apiRefusal(400, "invalid-request", message),
};

const isEmpty = (value: Json | undefined) =>
  value === undefined ||
  value === null ||
  (typeof value === "string" && value.trim() === "");

/** A fake Studio with `maya` (product) and `leo` (engineering), both with the workspace's password. */
export function createFakeStudioApi(
  options: { now?: () => string; id?: () => string } = {},
): StudioApi {
  let counter = 0;
  const now = options.now ?? (() => new Date(0).toISOString());
  const nextId =
    options.id ??
    (() => {
      counter += 1;
      return `00000000-0000-4000-8000-${String(counter).padStart(12, "0")}`;
    });
  const members: Member[] = teamFile.members.map((m) => ({
    username: m.username,
    roles: [...m.roles],
  }));
  const flows = [asFlow(followFlow), asFlow(formFlow), asFlow(pairFlow)];
  const tokens = new Map<string, string>();
  const artifacts: ArtifactRow[] = [];
  const revisions = new Map<string, number>();
  const touched = new Map<string, string>();
  let collectionRevision = 0;
  const waiters = new Set<() => void>();
  const eventLog: ArtifactEvent[] = [];
  const record = (
    artifact: string,
    type: string,
    extra: Record<string, Json>,
  ) => {
    eventLog.push({
      position: String(eventLog.length + 1),
      type,
      time: now(),
      artifact,
      ...extra,
    });
  };

  const changed = (artifact: string) => {
    collectionRevision += 1;
    touched.set(artifact, now());
    revisions.set(artifact, (revisions.get(artifact) ?? 0) + 1);
    for (const wake of [...waiters]) wake();
  };
  const person = (token: string) => tokens.get(token);
  async function* updates(
    token: string,
    revision: () => number,
    signal: AbortSignal,
  ) {
    const who = person(token);
    if (who === undefined) {
      yield refusalOf.unauthenticated();
      return;
    }
    let seen = revision();
    yield "open" as const;
    while (!signal.aborted && tokens.has(token)) {
      if (revision() !== seen) {
        seen = revision();
        yield "changed" as const;
        continue;
      }
      await new Promise<void>((wake) => {
        const done = () => {
          waiters.delete(done);
          signal.removeEventListener("abort", done);
          wake();
        };
        waiters.add(done);
        signal.addEventListener("abort", done);
      });
    }
  }
  const setArchived = async (token: string, id: string, archive: boolean) => {
    const who = person(token);
    if (who === undefined) return refusalOf.unauthenticated();
    const artifact = artifacts.find((a) => a.id === id);
    if (artifact === undefined) return refusalOf.notFound();
    if (archive === (artifact.archive !== undefined))
      return refusalOf.conflict(
        archive ? "artifact-archived" : "artifact-not-archived",
      );
    if (archive) artifact.archive = { at: now(), by: who };
    else delete artifact.archive;
    record(id, archive ? "artifact.archived" : "artifact.unarchived", {
      person: who,
    });
    changed(id);
    return null;
  };
  const libraries = fakeLibraries({
    access: (token, id) => {
      const who = person(token);
      if (who === undefined) return refusalOf.unauthenticated();
      const artifact = artifacts.find((a) => a.id === id);
      if (artifact === undefined) return refusalOf.notFound();
      return { person: who, archived: artifact.archive !== undefined };
    },
    id: nextId,
    now,
    record: (artifact, { file, person, action }, name) => {
      record(artifact, "artifact.file-changed", { file, person, action, name });
      changed(artifact);
    },
  });
  const findRun = (id: string) => {
    for (const a of artifacts)
      for (const r of a.runs) if (r.id === id) return { artifact: a, run: r };
    return undefined;
  };
  const openStep = (run: Run, index: number) => {
    const row = run.steps[index];
    if (row) {
      row.state = "open";
      row.version = 1;
    }
  };
  const fieldsOf = (run: Run, index: number) =>
    run.flow.steps[index]?.fields ?? [];

  /** Why a flow cannot start on an artifact, a new one when undefined, as Studio decides it. */
  const startRefusal = (
    flow: Flow,
    artifact: ArtifactRow | undefined,
  ): ApiRefusal | undefined => {
    if (artifact?.archive !== undefined)
      return refusalOf.conflict("artifact-archived");
    if (artifact?.runs.some((r) => r.state === "running"))
      return refusalOf.conflict("flow-run-going");
    if (artifact?.runs.some((r) => r.flow.id === flow.id))
      return refusalOf.conflict("flow-already-ran");
    const missing = flow.requires.filter(
      (id) =>
        !artifact?.runs.some((r) => r.flow.id === id && r.state === "finished"),
    );
    return missing.length === 0
      ? undefined
      : apiRefusal(409, "requirements-unmet", "requirements-unmet", missing);
  };

  const artifactView = (a: ArtifactRow): Artifact => ({
    id: a.id,
    title: a.title ?? null,
    archived: a.archive !== undefined,
    archivedAt: a.archive?.at ?? null,
    archivedBy: a.archive?.by ?? null,
    createdBy: a.createdBy,
    createdAt: a.createdAt,
    flows: [...new Set(a.runs.map((r) => r.flow.id))].map((id) => {
      const runs = a.runs.filter((r) => r.flow.id === id);
      return {
        id,
        name: runs.at(-1)?.flow.name ?? id,
        finished: runs.some((r) => r.state === "finished"),
      };
    }),
    flowRuns: a.runs.map((r) => ({
      id: r.id,
      ordinal: r.ordinal,
      flow: { id: r.flow.id, name: r.flow.name, version: r.flow.version },
      state: r.state,
      startedBy: r.startedBy,
      startedAt: r.startedAt,
      finishedAt: r.finishedAt,
      steps: r.flow.steps.map((s, i) => ({
        id: s.id,
        name: s.name,
        state: r.steps[i]?.state ?? "waiting",
        version: r.steps[i]?.version ?? null,
      })),
    })),
  });

  const inputKey = (personName: string, field: string) =>
    `${personName}\u0000${field}`;

  const snapshotOf = (
    run: Run,
    index: number,
    row: StepRow,
    who: string,
  ): Json =>
    Object.fromEntries(
      fieldsOf(run, index).flatMap((f) => {
        const value = row.inputs.get(inputKey(who, f.name));
        return isEmpty(value) ? [] : [[f.name, value as Json]];
      }),
    );

  const lastReactions = (row: StepRow, revision: number) => {
    const relevant = row.reactions.filter(
      (r) => r.selectionRevision === revision,
    );
    return relevant.filter(
      (r, i) => !relevant.slice(i + 1).some((l) => l.person === r.person),
    );
  };

  const progress = (
    run: Run,
    index: number,
    reactions: readonly Reaction[],
  ) => {
    const rule = run.flow.steps[index]?.rule ?? { minPeople: 1, roles: [] };
    const counted = reactions.filter((r) => r.counts);
    const missingRoles = rule.roles.filter(
      (role) => !counted.some((r) => r.roles.includes(role)),
    );
    return {
      minPeople: rule.minPeople,
      roles: [...rule.roles],
      counted: counted.map((r) => r.person),
      missingRoles,
      met: counted.length >= rule.minPeople && missingRoles.length === 0,
    };
  };

  const stepOf = (
    token: string,
    flowRun: string,
    stepId: string,
    write = false,
  ) => {
    const who = person(token);
    if (who === undefined) return refusalOf.unauthenticated();
    const found = findRun(flowRun);
    if (!found) return refusalOf.notFound();
    const index = found.run.flow.steps.findIndex((s) => s.id === stepId);
    const row = found.run.steps[index];
    if (index < 0 || row === undefined) return refusalOf.notFound();
    if (write && found.artifact.archive !== undefined)
      return refusalOf.conflict("artifact-archived");
    return { who, ...found, index, row };
  };

  const writable = (row: StepRow, version: number): ApiRefusal | undefined => {
    if (row.state === "finished") return refusalOf.conflict("step-finished");
    if (row.state === "waiting") return refusalOf.conflict("step-waiting");
    if (row.version !== version) return refusalOf.conflict("stale-version");
    return undefined;
  };

  const unavailableOperation = async (token: string, id: string) => {
    if (person(token) === undefined) return refusalOf.unauthenticated();
    const found = artifacts.find((a) => a.id === id);
    return found?.archive !== undefined
      ? refusalOf.conflict("artifact-archived")
      : refusalOf.notFound();
  };

  const api: StudioApi = {
    ...libraries.api,
    signIn: async (username, given) => {
      if (given !== password || !members.some((m) => m.username === username))
        return refusalOf.unauthenticated();
      const token = `token-${nextId()}`;
      tokens.set(token, username);
      return { token, username, expiresAt: "2999-01-01T00:00:00.000Z" };
    },
    signOut: async (token) => {
      if (!tokens.delete(token)) return refusalOf.unauthenticated();
      for (const wake of [...waiters]) wake();
      return null;
    },
    catalog: async (token) =>
      person(token) === undefined
        ? refusalOf.unauthenticated()
        : (structuredClone(catalogFile) as unknown as Catalog),
    flows: async (token) =>
      person(token) === undefined
        ? refusalOf.unauthenticated()
        : { flows, refused: [] },
    startFlowRun: async (token, flowId, artifactId) => {
      const who = person(token);
      if (who === undefined) return refusalOf.unauthenticated();
      const flow = flows.find((f) => f.id === flowId);
      if (!flow) return refusalOf.notFound();
      const existing =
        artifactId === null
          ? undefined
          : artifacts.find((a) => a.id === artifactId);
      if (artifactId !== null && !existing) return refusalOf.notFound();
      const refused = startRefusal(flow, existing);
      if (refused) return refused;
      const artifact = existing ?? {
        id: nextId(),
        createdBy: who,
        createdAt: now(),
        runs: [],
      };
      if (!existing) artifacts.push(artifact);
      const run: Run = {
        id: nextId(),
        ordinal: artifact.runs.length + 1,
        flow,
        state: "running",
        startedBy: who,
        startedAt: now(),
        finishedAt: null,
        steps: flow.steps.map(() => ({
          state: "waiting",
          version: null,
          inputs: new Map(),
          comments: [],
          reactions: [],
        })),
      };
      artifact.runs.push(run);
      openStep(run, 0);
      record(artifact.id, "flow-run.started", {
        flowRun: run.id,
        person: who,
        flow: { id: flow.id, name: flow.name, version: flow.version },
      });
      if (flow.steps[0])
        record(artifact.id, "version.recorded", {
          flowRun: run.id,
          person: who,
          step: flow.steps[0].id,
          number: 1,
        });
      changed(artifact.id);
      return { artifact: artifact.id, flowRun: run.id };
    },
    artifacts: async (token, archived = false) =>
      person(token) === undefined
        ? refusalOf.unauthenticated()
        : artifacts
            .filter((a) => (a.archive !== undefined) === archived)
            .map(artifactView),
    artifactList: async (token, query) => {
      const who = person(token);
      if (who === undefined) return refusalOf.unauthenticated();
      const roles =
        members.find((member) => member.username === who)?.roles ?? [];
      return fakeList(
        query,
        artifacts.map((item) =>
          fakeSummary(
            artifactView(item),
            touched.get(item.id) ?? item.createdAt,
          ),
        ),
        (summary) => {
          const run = artifacts
            .find((item) => item.id === summary.id)
            ?.runs.at(-1);
          const index =
            run?.flow.steps.findIndex(
              (step) => step.id === summary.flowRun?.step?.id,
            ) ?? -1;
          const step = run?.steps[index];
          return fakeNeedsAction(
            summary.flowRun,
            run?.flow.steps[index]?.rule.roles ?? [],
            roles,
            step?.reactions.some(
              (reaction) =>
                reaction.person === who &&
                reaction.selectionRevision ===
                  libraries.selection(summary.id).selectionRevision,
            ) ?? false,
          );
        },
      );
    },
    listUpdates: (token, signal) =>
      updates(token, () => collectionRevision, signal),
    archiveArtifact: (token, id) => setArchived(token, id, true),
    unarchiveArtifact: (token, id) => setArchived(token, id, false),
    restartExecutionRun: unavailableOperation,
    resolveExecutionRun: unavailableOperation,
    decideLaunch: unavailableOperation,
    renameArtifact: async (token, id, title) => {
      const who = person(token);
      if (who === undefined) return refusalOf.unauthenticated();
      const found = artifacts.find((a) => a.id === id);
      if (found === undefined) return refusalOf.notFound();
      if (found.archive !== undefined)
        return refusalOf.conflict("artifact-archived");
      if (title.trim() === "")
        return refusalOf.invalid("title must not be blank");
      found.title = title;
      record(id, "artifact.title-changed", { title, person: who });
      changed(id);
      return null;
    },
    artifact: async (token, id) => {
      if (person(token) === undefined) return refusalOf.unauthenticated();
      const found = artifacts.find((a) => a.id === id);
      return found
        ? {
            ...artifactView(found),
            startable: flows.map((f) => {
              const refused = startRefusal(f, found);
              return refused === undefined
                ? { id: f.id, name: f.name, canStart: true }
                : {
                    id: f.id,
                    name: f.name,
                    canStart: false,
                    reason: {
                      code: refused.code,
                      message: refused.message,
                      ...(refused.code === "requirements-unmet"
                        ? { missing: refused.problems }
                        : {}),
                    },
                  };
            }),
          }
        : refusalOf.notFound();
    },
    step: async (token, flowRun, stepId) => {
      const s = stepOf(token, flowRun, stepId);
      if ("kind" in s) return s;
      const { who, run, index, row } = s;
      const declared = run.flow.steps[index];
      const fields = fieldsOf(run, index);
      const open = row.state === "open";
      const finished = row.state === "finished";
      const selection =
        row.approvedSelection ?? libraries.selection(s.artifact.id);
      const reactions = lastReactions(row, selection.selectionRevision);
      const unfilled = fields.some(
        (f) => f.required && isEmpty(row.inputs.get(inputKey(who, f.name))),
      );
      const view: Step = {
        artifact: s.artifact.id,
        flowRun,
        ...selection,
        step: {
          id: stepId,
          name: declared?.name ?? stepId,
          state: row.state,
          fields: fields.map((f) => f.name),
          skills: {},
        },
        current:
          open && row.version !== null
            ? {
                number: row.version,
                ran: null,
                fields: fields.map((f) => ({
                  ...f,
                  input: row.inputs.get(inputKey(who, f.name)) ?? null,
                })),
                files: [],
                comments: row.comments.map((c) => ({ ...c })),
                reactions: reactions.map((r) => ({
                  person: r.person,
                  reaction: r.reaction,
                  roles: r.roles,
                  counts: r.counts,
                  at: r.at,
                  ...(r.person === who ? { snapshot: r.snapshot } : {}),
                })),
              }
            : null,
        round: null,
        rule: progress(run, index, reactions),
        history: finished
          ? [
              {
                number: row.version ?? 1,
                ran: null,
                fields: fields.map((f) => ({ ...f })),
                files: [],
                inputs: [...row.inputs.entries()].map(([key, value]) => {
                  const [p, field] = key.split("\u0000");
                  return { person: p ?? "", field: field ?? "", value };
                }),
                comments: row.comments.map((c) => ({ ...c })),
                reactions: row.reactions.map((r) => ({ ...r })),
              },
            ]
          : [],
        content: finished
          ? {
              number: row.version ?? 1,
              fields: fields.map((f) => ({ ...f })),
              files: [],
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
        actions: open
          ? [
              "save-input",
              "comment",
              ...(unfilled ? [] : (["approve"] as const)),
            ]
          : [],
      };
      return view;
    },
    versionFile: async (token, flowRun, stepId) => {
      const s = stepOf(token, flowRun, stepId);
      return "kind" in s ? s : refusalOf.notFound();
    },
    downloadVersionFile: async (token, flowRun, stepId) => {
      const s = stepOf(token, flowRun, stepId);
      return "kind" in s ? s : refusalOf.notFound();
    },
    saveInput: async (token, flowRun, stepId, field, version, value) => {
      const s = stepOf(token, flowRun, stepId, true);
      if ("kind" in s) return s;
      const refusal = writable(s.row, version);
      if (refusal) return refusal;
      const declared = fieldsOf(s.run, s.index).find((f) => f.name === field);
      if (!declared) return refusalOf.notFound();
      const fits =
        value === null ||
        (declared.component === "number"
          ? typeof value === "number"
          : typeof value === "string");
      if (!fits) return refusalOf.conflict("invalid-value");
      s.row.inputs.set(inputKey(s.who, field), value);
      changed(s.artifact.id);
      return null;
    },
    comment: async (token, flowRun, stepId, version, field, text, anchor) => {
      const s = stepOf(token, flowRun, stepId, true);
      if ("kind" in s) return s;
      const refusal = writable(s.row, version);
      if (refusal) return refusal;
      if (anchor?.file !== undefined) return refusalOf.notFound();
      const id = nextId();
      s.row.comments.push({
        id,
        field,
        person: s.who,
        text,
        at: now(),
        ...(anchor === undefined ? {} : { anchor }),
      });
      changed(s.artifact.id);
      return { id };
    },
    react: async (
      token,
      flowRun,
      stepId,
      version,
      reaction,
      selectionRevision = 0,
    ) => {
      const s = stepOf(token, flowRun, stepId, true);
      if ("kind" in s) return s;
      const refusal = writable(s.row, version);
      if (refusal) return refusal;
      const { run, index, row, who } = s;
      const selection = libraries.selection(s.artifact.id);
      if (selection.selectionRevision !== selectionRevision)
        return refusalOf.conflict("stale-selection");
      if (
        fieldsOf(run, index).some(
          (f) => f.required && isEmpty(row.inputs.get(inputKey(who, f.name))),
        )
      )
        return refusalOf.conflict("required-input");
      if (reaction === "request-revision")
        return refusalOf.conflict("no-revision-skill");
      const roles =
        members.find((m) => m.username === who)?.roles ??
        ([] as readonly string[]);
      const rule = run.flow.steps[index]?.rule;
      const snapshot = snapshotOf(run, index, row, who);
      const latest = row.reactions.findLast((r) => r.person === who);
      if (
        latest !== undefined &&
        latest.reaction === reaction &&
        latest.selectionRevision === selectionRevision &&
        JSON.stringify(latest.roles.toSorted()) ===
          JSON.stringify(roles.toSorted()) &&
        JSON.stringify(latest.snapshot) === JSON.stringify(snapshot)
      )
        return { state: row.state };
      row.reactions.push({
        person: who,
        reaction,
        roles,
        counts:
          (rule?.roles.length ?? 0) === 0 ||
          roles.some((r) => rule?.roles.includes(r)),
        at: now(),
        snapshot,
        selectionRevision,
      });
      record(s.artifact.id, "version.approved", {
        flowRun,
        person: who,
        step: stepId,
        number: version,
      });
      const rule2 = progress(run, index, lastReactions(row, selectionRevision));
      if (rule2.met) {
        row.state = "finished";
        row.approvedSelection = selection;
        record(s.artifact.id, "step.finished", {
          flowRun,
          person: who,
          step: stepId,
          number: version,
        });
        if (index + 1 < run.steps.length) {
          openStep(run, index + 1);
          const next = run.flow.steps[index + 1];
          if (next)
            record(s.artifact.id, "version.recorded", {
              flowRun,
              person: who,
              step: next.id,
              number: 1,
            });
        } else {
          run.state = "finished";
          run.finishedAt = now();
          record(s.artifact.id, "flow-run.finished", {
            flowRun,
            person: who,
            flow: run.flow.id,
          });
        }
      }
      changed(s.artifact.id);
      return { state: row.state };
    },
    retry: async (token, flowRun, stepId) => {
      const s = stepOf(token, flowRun, stepId, true);
      if ("kind" in s) return s;
      return refusalOf.conflict("round-not-failed");
    },
    artifactEvents: async (token, artifact) => {
      if (person(token) === undefined) return refusalOf.unauthenticated();
      if (!artifacts.some((a) => a.id === artifact))
        return refusalOf.notFound();
      const events = eventLog.filter((event) => event.artifact === artifact);
      return {
        events: structuredClone(events),
        position: events.at(-1)?.position ?? "0",
      };
    },
    artifactEventStream: (token, artifact, after, signal) => ({
      async *[Symbol.asyncIterator]() {
        if (person(token) === undefined) {
          yield refusalOf.unauthenticated();
          return;
        }
        if (!artifacts.some((a) => a.id === artifact)) {
          yield refusalOf.notFound();
          return;
        }
        let position = after;
        while (!signal.aborted && tokens.has(token)) {
          const events = eventLog.filter(
            (event) =>
              event.artifact === artifact &&
              BigInt(event.position) > BigInt(position),
          );
          if (events.length) {
            for (const event of events) {
              if (signal.aborted || !tokens.has(token)) return;
              position = event.position;
              yield structuredClone(event);
            }
            continue;
          }
          await new Promise<void>((wake) => {
            const done = () => {
              waiters.delete(done);
              signal.removeEventListener("abort", done);
              wake();
            };
            waiters.add(done);
            signal.addEventListener("abort", done);
          });
        }
      },
    }),
    updates: (token, artifact, signal) =>
      updates(token, () => revisions.get(artifact) ?? 0, signal),
  };
  return api;
}

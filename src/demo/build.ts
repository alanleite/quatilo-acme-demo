// Builders for the demo's flow runs, shared by the hand-written artifacts
// (data.ts) and the generated high-volume ones (volume.ts). Every date is
// minutes before the base time.
import type { Field, Json, ReactionKind } from "../domain/api.ts";
import { type Brief, contentFor } from "./briefs.ts";
import { flows, members } from "./flows.ts";
import type { DemoRound, DemoRun, DemoStep, DemoVersion } from "./world.ts";

export const artifactId = (n: number) =>
  `a${String(n).padStart(7, "0")}-0000-4000-8000-000000000000`;
export const flowRunId = (n: number, order: number) =>
  `r${String(n).padStart(4, "0")}${order}00-0000-4000-8000-000000000000`;
export const executionRunId = (n: number) =>
  `e${String(n).padStart(7, "0")}-0000-4000-8000-000000000000`;

export const day = 1440;

const roles = (person: string): readonly string[] =>
  members.find((m) => m.username === person)?.roles ?? [];

/** Someone whose approval counts for product: the person, or maya. */
export const productPerson = (person: string) =>
  roles(person).includes("product") ? person : "maya";
/** Someone whose approval counts for engineering: the person, or sam. */
export const engineeringPerson = (person: string) =>
  roles(person).includes("engineering") ? person : "sam";

export type Reacting = Readonly<{
  person: string;
  reaction?: ReactionKind;
  minutes: number;
  snapshot?: Readonly<Record<string, string>>;
}>;

export type Input = Readonly<{ person: string; field: string; value: string }>;

export type VersionOptions = Readonly<{
  values?: Readonly<Record<string, string>>;
  inputs?: readonly Input[];
  reactions?: readonly Reacting[];
  comments?: readonly Readonly<{
    person: string;
    field: string;
    text: string;
    minutes: number;
  }>[];
  added?: readonly Field[];
  ai?: boolean;
}>;

export function builders(baseMs: number, briefOf: (artifact: string) => Brief) {
  const at = (minutesAgo: number) =>
    new Date(baseMs - minutesAgo * 60_000).toISOString();
  const flow = (fid: string) => {
    const found = flows.find((x) => x.id === fid);
    if (found === undefined) throw new Error(`no demo flow ${fid}`);
    return found;
  };
  const ruleOf = (fid: string, sid: string) =>
    flow(fid).steps.find((s) => s.id === sid)?.rule ?? {
      minPeople: 1,
      roles: [],
    };

  const version = (
    artifact: string,
    fid: string,
    sid: string,
    number: number,
    o: VersionOptions = {},
  ): DemoVersion => {
    const def = flow(fid).steps.find((s) => s.id === sid);
    const content = o.values ?? contentFor(fid, sid, briefOf(artifact));
    const rule = ruleOf(fid, sid);
    return {
      number,
      ran:
        o.ai === false || (def?.skills.start === undefined && number === 1)
          ? null
          : { model: "acme-ai/assistant", thinking: null, fallback: null },
      fields: [
        ...(def?.fields ?? []).map((field) =>
          field.readOnly
            ? { ...field, value: content[field.name] ?? "" }
            : { ...field },
        ),
        ...(o.added ?? []),
      ],
      files: [],
      inputs: (o.inputs ?? []).map((i) => ({ ...i })),
      comments: (o.comments ?? []).map((c, index) => ({
        id: `${artifact}-${sid}-${number}-c${index}`,
        field: c.field,
        person: c.person,
        text: c.text,
        at: at(c.minutes),
      })),
      reactions: (o.reactions ?? []).map((r) => ({
        person: r.person,
        reaction: r.reaction ?? "approve",
        roles: [...roles(r.person)],
        counts:
          rule.roles.length === 0 ||
          roles(r.person).some((x) => rule.roles.includes(x)),
        at: at(r.minutes),
        snapshot: (r.snapshot ?? {}) as Json,
      })),
    };
  };

  const step = (
    sid: string,
    state: DemoStep["state"],
    versions: DemoVersion[],
    round: DemoStep["round"] = null,
  ): DemoStep => ({ id: sid, state, versions, round });

  /** An AI round that started some minutes ago and lands ten minutes after the base time. */
  const round = (
    minutesAgo: number,
    o: Partial<
      Pick<DemoRound, "attempt" | "runner" | "fails" | "problems">
    > = {},
  ): DemoRound => ({
    startedAt: at(minutesAgo),
    attempt: o.attempt ?? 1,
    runner: o.runner ?? "runner-1",
    readyAt: baseMs + 10 * 60_000,
    fails: o.fails ?? false,
    problems: o.problems ?? [],
  });

  const run = (
    n: number,
    order: number,
    fid: string,
    startedBy: string,
    started: number,
    finished: number | null,
    steps: DemoStep[],
  ): DemoRun => ({
    id: flowRunId(n, order),
    ordinal: order,
    flow: flow(fid),
    state: finished === null ? "running" : "finished",
    startedBy,
    startedAt: at(started),
    finishedAt: finished === null ? null : at(finished),
    steps: flow(fid).steps.map(
      (s) => steps.find((x) => x.id === s.id) ?? step(s.id, "waiting", []),
    ),
  });

  /** The register form, filled by its author and approved. */
  const registerDone = (n: number, person: string, start: number) => {
    const a = artifactId(n);
    const b = briefOf(a);
    const filled = {
      title: b.title,
      seen: b.seen,
      who: b.who,
      evidence: b.evidence,
      "evidence-strength": b.strength,
    };
    const approver = productPerson(person);
    return step("register", "finished", [
      version(a, "idea", "register", 1, {
        ai: false,
        inputs: Object.entries(filled).map(([field, value]) => ({
          person,
          field,
          value,
        })),
        reactions: [
          { person: approver, minutes: start - 20, snapshot: filled },
        ],
      }),
    ]);
  };

  /** An idea flow that finished: the register form and the framed bet. */
  const ideaDone = (n: number, person: string, start: number) =>
    run(n, 1, "idea", person, start, start - 120, [
      registerDone(n, person, start),
      step("frame", "finished", [
        version(artifactId(n), "idea", "frame", 1, {
          reactions: [{ person: productPerson(person), minutes: start - 120 }],
        }),
      ]),
    ]);

  type Verdict = Readonly<{ person: string; observed: string }>;

  /** A bet flow that finished: two verdicts on the evidence, and the decision. */
  const betDone = (
    n: number,
    start: number,
    o: Readonly<{
      end?: number;
      verdict?: string;
      verdicts?: readonly Verdict[];
    }> = {},
  ) => {
    const end = o.end ?? start - 600;
    const verdict = o.verdict ?? "build";
    const verdicts = o.verdicts ?? [
      { person: "maya", observed: "6 of 8 shoppers found it without help." },
      {
        person: "sam",
        observed: "The data already exists in the api; the work is the page.",
      },
    ];
    const middle = Math.round((start + end) / 2);
    return run(n, 2, "bet", verdicts[0]?.person ?? "maya", start, end, [
      step("evidence", "finished", [
        version(artifactId(n), "bet", "evidence", 1, {
          inputs: verdicts.flatMap((v) => [
            { person: v.person, field: "observed", value: v.observed },
            { person: v.person, field: "verdict", value: verdict },
          ]),
          reactions: verdicts.map((v, index) => ({
            person: v.person,
            minutes: middle - index * 10,
            snapshot: { verdict },
          })),
        }),
      ]),
      step("decision", "finished", [
        version(artifactId(n), "bet", "decision", 1, {
          reactions: verdicts.map((v, index) => ({
            person: v.person,
            minutes: end + 10 - index * 5,
          })),
        }),
      ]),
    ]);
  };

  /** A change flow that finished: the spec approved by two, the plan by engineering. */
  const changeDone = (
    n: number,
    start: number,
    o: Readonly<{ end?: number; owner?: string }> = {},
  ) => {
    const end = o.end ?? start - 400;
    const owner = productPerson(o.owner ?? "maya");
    return run(n, 3, "change", "leo", start, end, [
      step("spec", "finished", [
        version(artifactId(n), "change", "spec", 1, {
          reactions: [
            { person: owner, minutes: Math.round((start + end) / 2) },
            { person: "sam", minutes: Math.round((start + end) / 2) - 10 },
          ],
        }),
      ]),
      step("plan", "finished", [
        version(artifactId(n), "change", "plan", 1, {
          reactions: [{ person: "sam", minutes: end }],
        }),
      ]),
    ]);
  };

  /** A learning flow that finished: the owner's reading, then AI's, approved. */
  const learningDone = (
    n: number,
    owner: string,
    start: number,
    end: number,
  ) => {
    const a = artifactId(n);
    const b = briefOf(a);
    const reader = productPerson(owner);
    return run(n, 4, "learning", reader, start, end, [
      step("read", "finished", [
        version(a, "learning", "read", 1, {
          ai: false,
          values: {},
          inputs: [
            { person: reader, field: "measured-result", value: b.measured },
            { person: reader, field: "own-reading", value: b.ownReading },
          ],
          reactions: [
            {
              person: reader,
              reaction: "request-revision",
              minutes: start - 10,
            },
          ],
        }),
        version(a, "learning", "read", 2, {
          reactions: [{ person: reader, minutes: end }],
        }),
      ]),
    ]);
  };

  return {
    at,
    version,
    step,
    round,
    run,
    registerDone,
    ideaDone,
    betDone,
    changeDone,
    learningDone,
  };
}

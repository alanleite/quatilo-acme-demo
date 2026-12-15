// What the playbook shows that Studio's public API does not carry today:
// rollout, production signal, the service's metrics, pull request details,
// the model of each execution step, and the structured choices (decision,
// learning outcome, test numbers). Screens read it only through this port, so
// the day Quatilo delivers a piece, one adapter changes and no screen does.
// The production adapter answers `missing` with the reason; the demo answers
// fictitious values.

export type Missing = Readonly<{ kind: "missing"; reason: string }>;
export type Known<T> = Readonly<{ kind: "known"; value: T }>;
export type Maybe<T> = Known<T> | Missing;

export const known = <T>(value: T): Known<T> => ({ kind: "known", value });
export const missing = (reason: string): Missing => ({
  kind: "missing",
  reason,
});
export const knownValue = <T>(m: Maybe<T>): T | null =>
  m.kind === "known" ? m.value : null;

export type DecisionChoice = "build" | "stop" | "reshape";
export type LearningOutcome = "confirmed" | "refuted" | "inconclusive";

export type TestScore = Readonly<{
  /** What the test counted, such as "understood the delivery date without help". */
  measures: string;
  expected: number;
  observed: number;
  total: number;
}>;

export type AcceptanceScore = Readonly<{ passing: number; total: number }>;

export type StepMark = "done" | "now" | "next";

export type Rollout = Readonly<{
  /** Where the change runs now, such as "staging" or "production 50%". */
  current: string;
  audience: string | null;
  steps: readonly Readonly<{ name: string; mark: StepMark }>[];
  /** Whether it reached production at all; the signal starts there. */
  inProduction: boolean;
}>;

export type Signal = Readonly<{
  metric: string;
  unit: string;
  before: number;
  goal: number;
  /** One value per day of the observation window so far; null where the signal was missing. */
  series: readonly (number | null)[];
  window: number;
  decides: string | null;
  /** The spec's guardrail on the same change, when the Orchestrator reads it. */
  guardrail?: Readonly<{
    name: string;
    value: number;
    limit: number;
    unit: string;
  }>;
}>;

export type Service = Readonly<{
  name: string;
  repository: string;
  metrics: readonly string[];
}>;

export type ServiceMetric = Readonly<{
  name: string;
  unit: string;
  source: string;
  before: readonly (number | null)[];
  after: readonly (number | null)[];
  limit: number;
  limitText: string;
}>;

export type CheckResult = "passed" | "failed" | "running";

export type PullDetail = Readonly<{
  branch: string;
  state: "open" | "merged" | "closed";
  checks: readonly Readonly<{
    name: string;
    result: CheckResult;
    took: string;
  }>[];
  diff: Readonly<{ added: number; removed: number; files: number }>;
  review: Readonly<{ requested: boolean; text: string }>;
}>;

/** Everything the API lacks about one artifact. */
export type ArtifactExtras = Readonly<{
  decision: Maybe<DecisionChoice>;
  outcome: Maybe<LearningOutcome>;
  test: Maybe<TestScore>;
  acceptance: Maybe<AcceptanceScore>;
  rollout: Maybe<Rollout>;
  signal: Maybe<Signal>;
  service: Maybe<Service>;
  metrics: Maybe<readonly ServiceMetric[]>;
  /** By `repository#number`. */
  pulls: Maybe<Readonly<Record<string, PullDetail>>>;
  /** The model each execution step runs on, by step id. */
  models: Maybe<Readonly<Record<string, string>>>;
}>;

/** The demo's "high volume" switch; null outside the demo. */
export type VolumeSwitch = Readonly<{ on: boolean; toggle: () => void }>;

export type ExtrasSource = Readonly<{
  forArtifact: (artifact: string) => ArtifactExtras;
  volume: VolumeSwitch | null;
}>;

export const pullKey = (repository: string, number: number): string =>
  `${repository}#${number}`;

/** Why each piece is missing from Studio's API today. */
export const reasons = {
  decision: "The decision is free text: the catalog has no choice component.",
  outcome: "The learning outcome is free text: there is no choice component.",
  test: "The test numbers are free text; there is no number field.",
  acceptance:
    "The execution events carry only categories, without counting examples.",
  rollout:
    "The rollout belongs to the Orchestrator and is not in Studio's API.",
  signal: "The production signal is not in Studio's API.",
  service: "The service file (services/) is not in Studio's API.",
  metrics:
    "The service metrics come from the Orchestrator's scripts, outside the API.",
  pulls:
    "Branch, checks, diff and review live on GitHub; Studio's API does not carry them.",
  models: "The model of each step is workspace configuration, outside the API.",
} as const;

/** What Studio's API sustains today: every extra missing, with its reason. */
export const nothingExtra: ArtifactExtras = {
  decision: missing(reasons.decision),
  outcome: missing(reasons.outcome),
  test: missing(reasons.test),
  acceptance: missing(reasons.acceptance),
  rollout: missing(reasons.rollout),
  signal: missing(reasons.signal),
  service: missing(reasons.service),
  metrics: missing(reasons.metrics),
  pulls: missing(reasons.pulls),
  models: missing(reasons.models),
};

export const studioOnly: ExtrasSource = {
  forArtifact: () => nothingExtra,
  volume: null,
};

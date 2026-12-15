// The live demo's script: Maya, Leo and Sam take the hero hypothesis
// (story.ts) from an idea to a learning while the visitor watches. People act
// through the same StudioApi the page uses; what Studio projects from the
// Runner and the Orchestrator, such as execution steps and launch checks, is
// recorded as the activity events and launch projection Studio would show.
// Times are script seconds at speed 1; a scene is the moment its beats start.
import {
  isApiRefusal,
  type Json,
  type LaunchView,
  type ReactionKind,
} from "../domain/api.ts";
import { formatRoute, type Route } from "../domain/route.ts";
import type { StudioApi } from "../ports.ts";
import { artifactIds } from "./data.ts";
import { execution, pr, sha } from "./executions.ts";
import {
  heroComparison,
  heroIdea,
  heroReadings,
  heroRollout,
} from "./story.ts";
import type { World } from "./world.ts";

export type Person = "maya" | "leo" | "sam";
export const people: readonly Person[] = ["maya", "leo", "sam"];

/** The hero's identifiers, known once the timeline created them. */
export type HeroIds = {
  artifact?: string;
  idea?: string;
  bet?: string;
  change?: string;
  learning?: string;
};

export const heroExecutionRun = "e0de1000-0000-4000-8000-000000000001";
export const heroLaunch = "1a400000-0000-4000-8000-000000000004";
const comparisonRequest = "1a410000-0000-4000-8000-000000000004";
const pulls = {
  api: pr("api", "acme-example/api", 42),
  web: pr("web", "acme-example/web", 57),
};

export type SceneId =
  | "start"
  | "idea"
  | "framing"
  | "bet"
  | "spec"
  | "approval"
  | "mockup"
  | "plan"
  | "execution"
  | "launch"
  | "metrics"
  | "comparison"
  | "result"
  | "end";

export type Scene = Readonly<{
  id: SceneId;
  title: string;
  /** Script second when the scene starts. */
  at: number;
  /** Who to watch it as. */
  person: Person;
  /** Where the scene happens, once its first beats ran. */
  route: (ids: HeroIds) => Route;
}>;

const home: Route = { screen: "home" };
const question =
  (
    q:
      | "why"
      | "what-we-know"
      | "what"
      | "how-built"
      | "good-enough"
      | "what-we-learned",
  ) =>
  (ids: HeroIds): Route =>
    ids.artifact
      ? { screen: "question", id: ids.artifact, question: q, tab: "product" }
      : home;
const stepRoute =
  (run: "idea" | "bet" | "change" | "learning", step: string) =>
  (ids: HeroIds): Route => {
    const flowRun = ids[run];
    return flowRun ? { screen: "step", flowRun, step } : home;
  };
const launchRoute = (ids: HeroIds): Route =>
  ids.artifact
    ? { screen: "launch", id: ids.artifact, launch: heroLaunch }
    : home;

export const scenes: readonly Scene[] = [
  { id: "start", title: "Home", at: 0, person: "maya", route: () => home },
  {
    id: "idea",
    title: "Idea",
    at: 3,
    person: "maya",
    route: stepRoute("idea", "register"),
  },
  {
    id: "framing",
    title: "AI frames the bet",
    at: 11,
    person: "maya",
    route: stepRoute("idea", "frame"),
  },
  {
    id: "bet",
    title: "Evidence and decision",
    at: 27,
    person: "leo",
    route: stepRoute("bet", "evidence"),
  },
  {
    id: "spec",
    title: "Spec with two approvals",
    at: 59,
    person: "leo",
    route: stepRoute("change", "spec"),
  },
  {
    id: "approval",
    title: "Maya approved, Leo reviewing",
    at: 75,
    person: "leo",
    route: stepRoute("change", "spec"),
  },
  {
    id: "mockup",
    title: "Commented mockup",
    at: 80,
    person: "maya",
    route: stepRoute("change", "spec"),
  },
  {
    id: "plan",
    title: "Plan",
    at: 115,
    person: "sam",
    route: stepRoute("change", "plan"),
  },
  {
    id: "execution",
    title: "Execution",
    at: 127,
    person: "sam",
    route: question("good-enough"),
  },
  {
    id: "launch",
    title: "Launch and rollout",
    at: 170,
    person: "sam",
    route: launchRoute,
  },
  {
    id: "metrics",
    title: "Metrics and guardrails",
    at: 186,
    person: "sam",
    route: launchRoute,
  },
  {
    id: "comparison",
    title: "A/B decision",
    at: 260,
    person: "sam",
    route: launchRoute,
  },
  {
    id: "result",
    title: "Result and learning",
    at: 288,
    person: "maya",
    route: stepRoute("learning", "read"),
  },
  {
    id: "end",
    title: "Learned",
    at: 325,
    person: "maya",
    route: (ids) =>
      ids.artifact ? { screen: "hypothesis", id: ids.artifact } : home,
  },
];

export const sceneById = (id: string): Scene | undefined =>
  scenes.find((scene) => scene.id === id);

export const sceneRoute = (scene: Scene, ids: HeroIds): string =>
  formatRoute(scene.route(ids));

/** What a beat can do: act as a person, or record what Studio would project. */
export type Stage = Readonly<{
  api: StudioApi;
  world: World;
  ids: HeroIds;
  token: (person: Person) => string;
  /** The current time on the world's clock, in ms. */
  now: () => number;
  /** The real time of a script second, in ms. */
  timeOf: (second: number) => number;
}>;

type Beat = Readonly<{ at: number; act: (stage: Stage) => Promise<void> }>;

async function currentVersion(
  s: Stage,
  person: Person,
  flowRun: string | undefined,
  step: string,
): Promise<number | null> {
  if (flowRun === undefined) return null;
  const answer = await s.api.step(s.token(person), flowRun, step);
  return isApiRefusal(answer) ? null : (answer.current?.number ?? null);
}

const save =
  (
    person: Person,
    run: keyof HeroIds,
    step: string,
    values: Readonly<Record<string, Json>>,
  ) =>
  async (s: Stage) => {
    const version = await currentVersion(s, person, s.ids[run], step);
    const flowRun = s.ids[run];
    if (version === null || flowRun === undefined) return;
    for (const [field, value] of Object.entries(values))
      await s.api.saveInput(
        s.token(person),
        flowRun,
        step,
        field,
        version,
        value,
      );
  };

const react =
  (person: Person, run: keyof HeroIds, step: string, kind: ReactionKind) =>
  async (s: Stage) => {
    const flowRun = s.ids[run];
    const version = await currentVersion(s, person, flowRun, step);
    if (version === null || flowRun === undefined) return;
    const answer = await s.api.step(s.token(person), flowRun, step);
    const revision = isApiRefusal(answer) ? 0 : answer.selectionRevision;
    await s.api.react(s.token(person), flowRun, step, version, kind, revision);
  };

const comment =
  (
    person: Person,
    run: keyof HeroIds,
    step: string,
    field: string,
    text: string,
    point?: Readonly<{ x: number; y: number }>,
  ) =>
  async (s: Stage) => {
    const flowRun = s.ids[run];
    const version = await currentVersion(s, person, flowRun, step);
    if (version === null || flowRun === undefined) return;
    await s.api.comment(
      s.token(person),
      flowRun,
      step,
      version,
      field,
      text,
      point === undefined
        ? undefined
        : { file: "mockup.html", data: { x: point.x, y: point.y } },
    );
  };

const start =
  (person: Person, flow: string, run: keyof HeroIds) => async (s: Stage) => {
    const answer = await s.api.startFlowRun(
      s.token(person),
      flow,
      s.ids.artifact ?? null,
    );
    if (isApiRefusal(answer)) return;
    s.ids.artifact = answer.artifact;
    s.ids[run] = answer.flowRun;
  };

/** Records an execution event on the hero, as Studio projects the Orchestrator's facts. */
const executionEvent =
  (type: string, fields: Readonly<Record<string, Json>> = {}) =>
  async (s: Stage) => {
    if (s.ids.artifact === undefined) return;
    s.world.record(s.ids.artifact, type, {
      executionRun: heroExecutionRun,
      ...fields,
    });
  };

const minute = 60_000;
const iso = (ms: number) => new Date(ms).toISOString();

const launchBase = (s: Stage): LaunchView => ({
  launch: heroLaunch,
  execution: execution.id,
  stage: "queued",
  area: "Product page",
  service: heroRollout.service,
  environment: heroRollout.environment,
  reason: null,
  exposedAt: null,
  nextCheckAt: null,
  windowEnd: null,
  pending: null,
  canDecide: false,
  decisionPending: false,
  decisionRejection: null,
  comparison: null,
  readings: [],
  effects: [],
  ...(s.world
    .artifacts()
    .find((a) => a.id === s.ids.artifact)
    ?.launches?.find((l) => l.launch === heroLaunch) ?? {}),
});

const effect =
  (name: string, outcome: "requested" | "confirmed") => async (s: Stage) => {
    if (s.ids.artifact === undefined) return;
    s.world.record(s.ids.artifact, "launch.effect-recorded", {
      launch: heroLaunch,
      effect: name,
      outcome,
      reason: null,
    });
    const views = s.world
      .artifacts()
      .find((a) => a.id === s.ids.artifact)?.launches;
    const index = views?.findIndex((l) => l.launch === heroLaunch) ?? -1;
    const view = views?.[index];
    if (views === undefined || view === undefined) return;
    views[index] = {
      ...view,
      effects: [
        ...view.effects.filter((e) => e.effect !== name),
        { effect: name, outcome },
      ],
    };
    s.world.touch();
  };

const checks = 8;
const checkEvery = 10;
const firstCheck = 188;

/**
 * When the two hours of exposure start, so that they end with the last check:
 * the demo compresses each quarter of an hour of exposure into a few seconds,
 * and each check covers its own 15 minutes, in the past of the moment it
 * arrives, as the Orchestrator's checks cover the time since the last one.
 */
const exposureStart = (s: Stage) =>
  s.timeOf(firstCheck + (checks - 1) * checkEvery) -
  heroRollout.minimumWindowMinutes * minute;

const protectionCheck = (check: number) => async (s: Stage) => {
  if (s.ids.artifact === undefined) return;
  const exposedAt = exposureStart(s);
  const windowEnd = exposedAt + heroRollout.minimumWindowMinutes * minute;
  const checkedTo = exposedAt + check * 15 * minute;
  const readings = heroReadings(check, iso(checkedTo));
  s.world.record(s.ids.artifact, "launch.protection-checked", {
    launch: heroLaunch,
    windowStart: iso(checkedTo - 15 * minute),
    windowEnd: iso(checkedTo),
    readings,
    groupBreach: false,
    serviceBreach: false,
  });
  const last = check === checks;
  const comparison = last
    ? {
        status: "ready" as const,
        experiment: heroComparison.experiment,
        metric: heroComparison.metric,
        windowStart: iso(exposedAt),
        windowEnd: iso(windowEnd),
        criteria: heroComparison.criteria,
        groups: heroComparison.groups.map((g) => ({ ...g })) as [
          { variant: string; value: number; sampleCount: number },
          { variant: string; value: number; sampleCount: number },
        ],
        difference: heroComparison.difference,
        observedAt: iso(windowEnd),
      }
    : null;
  if (comparison)
    s.world.record(s.ids.artifact, "launch.comparison-recorded", {
      launch: heroLaunch,
      comparison,
    });
  s.world.putLaunch(s.ids.artifact, {
    ...launchBase(s),
    stage: last ? "awaiting-comparison" : "observing",
    reason: null,
    exposedAt: iso(exposedAt),
    nextCheckAt: last ? null : iso(checkedTo + 15 * minute),
    windowEnd: iso(windowEnd),
    readings,
    comparison,
    pending: last
      ? {
          id: comparisonRequest,
          kind: "comparison",
          reason:
            "The window ended. Promote the treatment or turn the exposure off.",
          actions: ["promote", "disable", "recheck"],
        }
      : null,
  });
};

const beats: readonly Beat[] = [
  // Idea: Maya writes what she saw; AI frames the bet.
  // The idea gets its title as it is created, so no list shows it untitled.
  {
    at: 3,
    act: async (s) => {
      await start("maya", "idea", "idea")(s);
      await save("maya", "idea", "register", { title: heroIdea.title })(s);
    },
  },
  { at: 5, act: save("maya", "idea", "register", { seen: heroIdea.seen }) },
  {
    at: 7,
    act: save("maya", "idea", "register", {
      who: heroIdea.who,
      evidence: heroIdea.evidence,
      "evidence-strength": heroIdea["evidence-strength"],
    }),
  },
  { at: 10, act: react("maya", "idea", "register", "approve") },
  { at: 22, act: react("maya", "idea", "frame", "approve") },
  // Bet: AI proposes the test, Maya and Leo give their verdicts.
  { at: 27, act: start("maya", "bet", "bet") },
  {
    at: 37,
    act: save("maya", "bet", "evidence", {
      observed:
        "31 of 40 shoppers recalled the delivery date; 27 said they would add the shoes without asking support.",
      verdict: "build",
    }),
  },
  {
    at: 40,
    act: save("leo", "bet", "evidence", {
      observed:
        "Shoppers trusted the date. Two asked what happens on remote postcodes, where carrier estimates slip.",
      verdict: "build",
    }),
  },
  { at: 42, act: react("maya", "bet", "evidence", "approve") },
  // Meanwhile Sam resolves a stopped execution of another hypothesis.
  {
    at: 48,
    act: async (s) => {
      const artifact = await s.api.artifact(
        s.token("sam"),
        artifactIds.orderExport,
      );
      const stopped = isApiRefusal(artifact)
        ? undefined
        : artifact.executionRuns?.find((run) => run.canResolve === true);
      if (stopped === undefined) return;
      await s.api.resolveExecutionRun(
        s.token("sam"),
        artifactIds.orderExport,
        stopped.id,
        "Merged the web pull request by hand after fixing the conflict in the export button. Both services are live.",
      );
    },
  },
  { at: 44, act: react("leo", "bet", "evidence", "approve") },
  { at: 54, act: react("maya", "bet", "decision", "approve") },
  { at: 56, act: react("leo", "bet", "decision", "approve") },
  // Spec: AI writes the spec, preview and rollout; Maya approves, Leo reviews.
  { at: 59, act: start("maya", "change", "change") },
  {
    at: 69,
    act: comment(
      "maya",
      "change",
      "spec",
      "primary-metric",
      "Add-to-cart is the right signal. I'll also read orders per session in the learning, as a secondary check.",
    ),
  },
  { at: 74, act: react("maya", "change", "spec", "approve") },
  {
    at: 81,
    act: comment(
      "leo",
      "change",
      "spec",
      "mockup",
      "Put the cut-off on the same line as the date. Two lines push Add to cart below the fold on a phone.",
      { x: 0.72, y: 0.32 },
    ),
  },
  {
    at: 87,
    act: comment(
      "leo",
      "change",
      "spec",
      "mockup",
      "This must stay above the fold at 375 px: the acceptance examples say so.",
      { x: 0.74, y: 0.53 },
    ),
  },
  {
    at: 92,
    act: comment(
      "sam",
      "change",
      "spec",
      "experiment",
      "Carrier estimates are slow at peak hours. We'll cache them per postcode so the page stays fast.",
    ),
  },
  { at: 97, act: react("leo", "change", "spec", "request-revision") },
  { at: 108, act: react("maya", "change", "spec", "approve") },
  { at: 111, act: react("leo", "change", "spec", "approve") },
  // Plan: AI plans the work in api and web; Sam approves.
  {
    at: 120,
    act: comment(
      "sam",
      "change",
      "plan",
      "approach",
      "Good order: the endpoint ships first and web reads it behind the flag.",
    ),
  },
  { at: 124, act: react("sam", "change", "plan", "approve") },
  // Execution: the listener starts it; implement, validate, merge.
  { at: 127, act: executionEvent("execution-run.started", { execution }) },
  {
    at: 128,
    act: executionEvent("execution-step.started", {
      step: "implement",
      start: 1,
    }),
  },
  {
    at: 141,
    act: executionEvent("execution-step.ended", {
      step: "implement",
      start: 1,
      outcome: "done",
      need: null,
    }),
  },
  { at: 142, act: executionEvent("pull-request.branch-updated", pulls.api) },
  { at: 142, act: executionEvent("pull-request.branch-updated", pulls.web) },
  {
    at: 143,
    act: executionEvent("execution-step.started", {
      step: "validate",
      start: 2,
    }),
  },
  {
    at: 153,
    act: executionEvent("execution-step.ended", {
      step: "validate",
      start: 2,
      outcome: "done",
      need: null,
    }),
  },
  {
    at: 154,
    act: executionEvent("execution-step.started", { step: "merge", start: 3 }),
  },
  {
    at: 155,
    act: executionEvent("execution-review.wait-changed", { waiting: true }),
  },
  {
    at: 162,
    act: executionEvent("execution-review.wait-changed", { waiting: false }),
  },
  {
    at: 163,
    act: executionEvent("pull-request.merged", {
      ...pulls.api,
      commit: sha("delivery-date-api"),
    }),
  },
  {
    at: 165,
    act: executionEvent("pull-request.merged", {
      ...pulls.web,
      commit: sha("delivery-date-web"),
    }),
  },
  {
    at: 166,
    act: executionEvent("execution-step.ended", {
      step: "merge",
      start: 3,
      outcome: "done",
      need: null,
    }),
  },
  {
    at: 167,
    act: executionEvent("execution-run.finished", { merged: ["api", "web"] }),
  },
  // Launch: the Orchestrator queues it in its area, configures the flag and
  // the experiment, then exposes half of the sessions.
  {
    at: 170,
    act: async (s) => {
      if (s.ids.artifact === undefined) return;
      s.world.putLaunch(s.ids.artifact, {
        ...launchBase(s),
        stage: "queued",
        reason: "Next in the Product page area.",
      });
    },
  },
  {
    at: 174,
    act: async (s) => {
      if (s.ids.artifact === undefined) return;
      s.world.putLaunch(s.ids.artifact, {
        ...launchBase(s),
        stage: "starting",
        reason: null,
      });
    },
  },
  { at: 175, act: effect("configure", "requested") },
  { at: 177, act: effect("configure", "confirmed") },
  { at: 178, act: effect("target", "requested") },
  { at: 180, act: effect("target", "confirmed") },
  {
    at: 182,
    act: async (s) => {
      if (s.ids.artifact === undefined) return;
      const exposedAt = exposureStart(s);
      s.world.putLaunch(s.ids.artifact, {
        ...launchBase(s),
        stage: "observing",
        exposedAt: iso(exposedAt),
        nextCheckAt: iso(exposedAt + 15 * minute),
        windowEnd: iso(exposedAt + heroRollout.minimumWindowMinutes * minute),
      });
    },
  },
  // Metrics: a protection check every quarter of an hour; the comparison at
  // the end of the window; Sam promotes the treatment.
  ...Array.from({ length: checks }, (_, i) => ({
    at: firstCheck + i * checkEvery,
    act: protectionCheck(i + 1),
  })),
  {
    at: firstCheck + checks * checkEvery + 6,
    act: async (s) => {
      if (s.ids.artifact === undefined) return;
      await s.api.decideLaunch(
        s.token("sam"),
        s.ids.artifact,
        heroLaunch,
        comparisonRequest,
        "promote",
        "Add-to-cart is 1.3 points above control and page errors are flat. Promote to everyone.",
      );
    },
  },
  // Result: Maya records what she measured; AI reads it against the spec.
  { at: 288, act: start("maya", "learning", "learning") },
  {
    at: 292,
    act: save("maya", "learning", "read", {
      "measured-result":
        "Two hours, 38,420 product page sessions. Add-to-cart: control 8.1%, treatment 9.4%. Page errors 0.21% and 0.22%.",
    }),
  },
  {
    at: 295,
    act: save("maya", "learning", "read", {
      "own-reading":
        "The date moved shoppers to add to cart. Support also saw fewer pre-purchase chats about delivery this afternoon.",
    }),
  },
  { at: 299, act: react("maya", "learning", "read", "request-revision") },
  { at: 318, act: react("maya", "learning", "read", "approve") },
];

/** A run of the script on one world: `play` runs every beat whose time came. */
export type Director = Readonly<{
  ids: HeroIds;
  /** Script seconds since the start, at the given time. */
  position: (atMs: number) => number;
  /** Runs, in order, every beat due by `untilMs`, each at its own time. */
  play: (untilMs: number) => Promise<void>;
  finished: () => boolean;
}>;

export type DemoClock = Readonly<{
  now: () => number;
  /** Holds the clock at a time while a beat runs; `null` lets it follow the real one. */
  pin: (atMs: number | null) => void;
}>;

/** The world's clock: the real one, never going backwards, pinned while a beat plays. */
export function demoClock(real: () => number = () => Date.now()): DemoClock {
  let pinned: number | null = null;
  let last = 0;
  return {
    now: () => {
      last = Math.max(last, pinned ?? real());
      return last;
    },
    pin: (atMs) => {
      pinned = atMs;
    },
  };
}

export function createDirector(
  input: Readonly<{
    world: World;
    clock: DemoClock;
    /** Real time of script second 0. */
    originMs: number;
    speed: number;
    ids?: HeroIds;
  }>,
): Director {
  const { world, clock, originMs, speed } = input;
  const ids: HeroIds = input.ids ?? {};
  const tokens = new Map<Person, string>();
  const stage: Stage = {
    api: world.api,
    world,
    ids,
    token: (person) => tokens.get(person) ?? "",
    now: clock.now,
    timeOf: (second) => originMs + (second * 1000) / speed,
  };
  const ordered = beats.toSorted((a, b) => a.at - b.at);
  const timeOf = (beat: Beat) => originMs + (beat.at * 1000) / speed;
  /** Rounds and later events move on a second at a time between beats. */
  const stepMs = 1000 / speed;
  let next = 0;
  let advanced = originMs;
  let playing: Promise<void> = Promise.resolve();

  const advanceTo = (untilMs: number) => {
    for (let t = advanced + stepMs; t < untilMs; t += stepMs) {
      clock.pin(t);
      world.advance();
    }
    clock.pin(untilMs);
    world.advance();
    advanced = Math.max(advanced, untilMs);
  };

  const run = async (untilMs: number) => {
    try {
      clock.pin(advanced);
      for (const person of people)
        if (!tokens.has(person)) {
          const session = await world.api.signIn(person, "demo");
          if (!isApiRefusal(session)) tokens.set(person, session.token);
        }
      while (next < ordered.length) {
        const beat = ordered[next];
        if (beat === undefined || timeOf(beat) > untilMs) break;
        next += 1;
        advanceTo(timeOf(beat));
        await beat.act(stage);
      }
      advanceTo(untilMs);
    } finally {
      clock.pin(null);
    }
  };

  return {
    ids,
    position: (atMs) => ((atMs - originMs) * speed) / 1000,
    play: (untilMs) => {
      playing = playing.then(() => run(untilMs));
      return playing;
    },
    finished: () => next >= ordered.length,
  };
}

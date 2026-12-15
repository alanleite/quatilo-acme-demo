import { expect, test } from "bun:test";
import playbookFile from "../../src/adapters/page/playbook.json";
import type {
  Artifact,
  ArtifactEvent,
  FlowRun,
  Step,
  StepState,
} from "../../src/domain/api.ts";
import { artifactName } from "../../src/domain/artifacts.ts";
import { displayTitle } from "../../src/domain/cycle.ts";
import { known, nothingExtra } from "../../src/domain/extras.ts";
import {
  pendingItem,
  pendingKind,
  pendingStatus,
  runningAlone,
  waitingOthers,
} from "../../src/domain/hypotheses.ts";
import {
  answeredText,
  cell,
  decisionLabel,
  fieldText,
  hypothesisState,
  matrix,
  type PlaybookConfig,
  readPlaybook,
  workspaceGaps,
} from "../../src/domain/playbook.ts";
import {
  executionRuns,
  groups,
  repositoryName,
  runTag,
  timeline,
  validationSummary,
} from "../../src/executions/model.ts";
import { fakeSummary } from "../../src/testing/artifact-list.fake.ts";

const config = readPlaybook(playbookFile) as PlaybookConfig;

const run = (
  flow: string,
  steps: Readonly<Record<string, StepState>>,
  state: "running" | "finished" = "running",
  n = 1,
): FlowRun => ({
  id: `${flow}-run`,
  ordinal: n,
  flow: { id: flow, name: flow, version: 1 },
  state,
  startedBy: "leo",
  startedAt: "2026-12-01T12:00:00Z",
  finishedAt: state === "finished" ? "2026-12-03T12:00:00Z" : null,
  steps: Object.entries(steps).map(([id, s]) => ({
    id,
    name: id,
    state: s,
    version: s === "waiting" ? null : 1,
  })),
});

const artifact = (...flowRuns: FlowRun[]): Artifact => ({
  id: "a1",
  createdBy: "leo",
  createdAt: "2026-12-01T12:00:00Z",
  flows: flowRuns.map((r) => ({
    id: r.flow.id,
    name: r.flow.name,
    finished: r.state === "finished",
  })),
  flowRuns,
});

const input = (
  a: Artifact,
  events: readonly ArtifactEvent[] = [],
  extras = nothingExtra,
) => ({
  config,
  artifact: a,
  reads: new Map(),
  runs: executionRuns(events),
  extras,
});

test("the playbook file reads; a broken one lists its problems", () => {
  expect(Array.isArray(readPlaybook(playbookFile))).toBe(false);
  expect(readPlaybook({ squares: { nope: [] } })).toEqual(
    expect.arrayContaining([
      "missing role idea",
      "missing decision",
      "unknown square: nope",
    ]),
  );
});

test("one step, one square: the playbook refuses a step in two squares (the decision band counts)", () => {
  const file = playbookFile as unknown as Record<string, unknown> & {
    squares: Record<string, unknown>;
  };
  expect(
    readPlaybook({
      ...file,
      squares: {
        ...file.squares,
        what: { flow: "idea", step: "frame", field: "problem" },
      },
    }),
  ).toEqual(["step idea · frame is in two squares: how-we-know and what"]);
  expect(
    readPlaybook({
      ...file,
      squares: {
        ...file.squares,
        what: { flow: "bet", step: "decision", field: "decision" },
      },
    }),
  ).toEqual(["step bet · decision is in two squares: what and decision"]);
  expect(
    readPlaybook({
      ...file,
      squares: {
        ...file.squares,
        what: [{ flow: "change", step: "spec", field: "x" }],
      },
    }),
  ).toEqual(["what: a square has one source only (a step or an execution)"]);
});

test("a flow's steps take consecutive squares: register, then frame, each its own square", () => {
  const registering = artifact(
    run("idea", { register: "open", frame: "waiting" }),
  );
  expect(cell(input(registering), "why")).toMatchObject({
    state: "waiting",
    origin: "flow idea · step register · v1 open",
  });
  expect(cell(input(registering), "how-we-know")).toMatchObject({
    state: "locked",
    note: "After the idea is registered",
  });
  const framing = artifact(
    run("idea", { register: "finished", frame: "writing" }),
  );
  expect(cell(input(framing), "why")).toMatchObject({
    state: "done",
    origin: "flow idea · step register · v1",
  });
  expect(cell(input(framing), "how-we-know")).toMatchObject({
    state: "running",
    origin: "flow idea · step frame · v1 being written",
  });
  expect(cell(input(framing), "what-we-know").state).toBe("locked");
});

test("a square opens only once its source exists; then the next flow can start", () => {
  const ideaDone = artifact(
    run("idea", { register: "finished", frame: "finished" }, "finished"),
  );
  expect(cell(input(ideaDone), "what-we-know")).toMatchObject({
    state: "locked",
    note: "Ready to start: start the bet",
  });
  expect(cell(input(ideaDone), "what").state).toBe("locked");
  expect(hypothesisState(config, ideaDone, [], nothingExtra)).toBe("defining");
});

test("states follow the rows: decided, building with an approved plan and no execution, live only once production is known", () => {
  const idea = run(
    "idea",
    { register: "finished", frame: "finished" },
    "finished",
  );
  const bet = run(
    "bet",
    { evidence: "finished", decision: "finished" },
    "finished",
    2,
  );
  expect(hypothesisState(config, artifact(idea, bet), [], nothingExtra)).toBe(
    "decided",
  );
  const change = run(
    "change",
    { spec: "finished", plan: "finished" },
    "finished",
    3,
  );
  const built = artifact(idea, bet, change);
  expect(hypothesisState(config, built, [], nothingExtra)).toBe("building");
  expect(cell(input(built), "how-built").state).toBe("done");
  expect(cell(input(built), "good-enough")).toMatchObject({
    state: "pending",
    note: "Plan approved; the execution has not started",
  });
  const merged: ArtifactEvent[] = [
    {
      position: "1",
      type: "execution-run.started",
      time: "2026-12-04T10:00:00Z",
      artifact: "a1",
      executionRun: "e1",
      execution: { id: "implement", name: "Implement", version: 1 },
    },
    {
      position: "2",
      type: "execution-step.started",
      time: "2026-12-04T10:00:01Z",
      artifact: "a1",
      executionRun: "e1",
      step: "implement",
      start: 1,
      workItem: "w1",
    },
    {
      position: "3",
      type: "execution-run.finished",
      time: "2026-12-04T11:00:00Z",
      artifact: "a1",
      executionRun: "e1",
      merged: ["api"],
    },
  ];
  // A merge alone does not prove the change reached people: without the rollout it stays Building.
  const m = matrix(input(built, merged));
  expect(m.state).toBe("building");
  expect(
    hypothesisState(config, built, executionRuns(merged), {
      ...nothingExtra,
      rollout: known({
        current: "production 10%",
        audience: null,
        steps: [],
        inProduction: true,
      }),
    }),
  ).toBe("live");
  // Rollout and the signal are not in Studio's API: the squares keep their place, without data.
  expect(cell(input(built, merged), "how-it-ships")).toMatchObject({
    state: "missing",
  });
  expect(cell(input(built, merged), "what-people-do")).toMatchObject({
    state: "missing",
  });
});

test("stop and reshape need the decision as a choice: only the extras can say it", () => {
  const decided = artifact(
    run("idea", {}, "finished"),
    run("bet", { decision: "finished" }, "finished", 2),
  );
  expect(hypothesisState(config, decided, [], nothingExtra)).toBe("decided");
  expect(
    hypothesisState(config, decided, [], {
      ...nothingExtra,
      decision: known("stop"),
    }),
  ).toBe("stopped");
  expect(
    cell(
      input(decided, [], { ...nothingExtra, decision: known("stop") }),
      "what",
    ).state,
  ).toBe("stopped");
});

test("a workspace without a step the playbook names: the square says so instead of breaking", () => {
  const gaps = workspaceGaps(config, [
    { id: "idea", steps: [{ id: "register" }] },
  ]);
  expect(gaps.get("how-we-know")).toBe(
    "The workspace has no step idea · frame",
  );
  const a = artifact(run("idea", { register: "open", frame: "waiting" }));
  expect(cell(input(a), "how-we-know", gaps)).toMatchObject({
    state: "locked",
    note: "The workspace has no step idea · frame",
  });
});

// A1 with Quatilo PR #59: the title comes from the artifact, not from a
// field the playbook names; null or a Studio before #59 keeps the default name.
test("the playbook names no title field: the title is the artifact's own (A1)", () => {
  expect("title" in config).toBe(false);
  const a = artifact(run("idea", { register: "finished" }, "finished"));
  expect(displayTitle({ ...a, title: "Delivery alert" })).toBe(
    "Delivery alert",
  );
  expect(displayTitle({ ...a, title: null })).toBe(artifactName(a));
  expect(displayTitle(a)).toBe(artifactName(a));
});

// B3: what waits for me says what Studio offers, not always "approval".
test("the pending words follow the actions Studio offers (B3)", () => {
  const base = {
    flowRun: "idea-run",
    step: {
      id: "register",
      name: "Register",
      state: "open",
      fields: [],
      skills: {},
    },
    current: {
      number: 1,
      ran: null,
      fields: [
        {
          name: "seen",
          component: "textarea",
          props: {},
          readOnly: false,
          required: true,
        },
      ],
      files: [],
      comments: [],
      reactions: [],
    },
    rule: {
      minPeople: 1,
      roles: [],
      counted: [],
      missingRoles: [],
      met: false,
    },
  };
  const s = (actions: string[]) => ({ ...base, actions }) as unknown as Step;
  expect(pendingStatus(s(["save-input", "request-revision"]))).toBe(
    "Send for review",
  );
  expect(pendingStatus(s(["approve", "request-revision"]))).toBe(
    "Your approval is pending",
  );
  expect(pendingStatus(s(["save-input"]))).toBe("Fill in your answers");
  expect(pendingStatus(s(["comment"]))).toBeNull();
  const a = artifact(run("idea", { register: "open" }));
  const item = pendingItem(config, "leo", {
    step: s(["save-input", "request-revision"]),
    row: fakeSummary(a, a.createdAt),
    detail: null,
    runs: [],
    startedAt: null,
    title: "Idea",
  });
  expect(item).toMatchObject({
    kind: "Write the idea",
    status: "Send for review",
  });
});

// C1/C2 with the events Quatilo's staging answered (positions 110–145).
const staging: ArtifactEvent[] = [
  {
    position: "110",
    type: "execution-run.started",
    time: "2026-12-09T18:14:25Z",
    artifact: "a1",
    executionRun: "e7",
    execution: {
      id: "implement",
      name: "Implement the approved plan",
      version: 1,
    },
  },
  {
    position: "111",
    type: "execution-step.started",
    time: "2026-12-09T18:14:25Z",
    artifact: "a1",
    executionRun: "e7",
    step: "implement",
    start: 1,
    workItem: "w1",
  },
  {
    position: "123",
    type: "run.pull-request-ready",
    time: "2026-12-09T18:15:39Z",
    artifact: "a1",
    runId: "w1",
    url: "https://github.com/maya/quatilo-test-1/pull/4",
    number: 4,
    opened: true,
    service: "api",
    flowRun: "f1",
  },
  {
    position: "142",
    type: "execution-step.started",
    time: "2026-12-09T18:16:25Z",
    artifact: "a1",
    executionRun: "e7",
    step: "merge",
    start: 3,
    workItem: null,
  },
  {
    position: "143",
    type: "execution-review.wait-changed",
    time: "2026-12-09T18:16:31Z",
    artifact: "a1",
    executionRun: "e7",
    waiting: true,
  },
];

test("a pull request shows as soon as it is ready, found through the work item (C1)", () => {
  const [r] = executionRuns(staging.slice(0, 3));
  expect(r?.pulls).toEqual([
    {
      service: "api",
      repository: "maya/quatilo-test-1",
      number: 4,
      url: "https://github.com/maya/quatilo-test-1/pull/4",
      merged: false,
      commit: null,
    },
  ]);
});

test("PR ready names its execution run when Studio knows it (PR #59), even without the work item's step", () => {
  const ready = staging.find((e) => e.type === "run.pull-request-ready");
  if (ready === undefined) throw new Error("no ready event");
  const started = staging[0];
  if (started === undefined) throw new Error("no start");
  const [r] = executionRuns([started, { ...ready, executionRun: "e7" }]);
  expect(r?.id).toBe("e7");
  expect(r?.pulls.map((p) => p.number)).toEqual([4]);
  expect(executionRuns([started, ready])[0]?.pulls).toEqual([]);
});

test("waiting for the PR review is its own state, not 'Running' (C2)", () => {
  const [r] = executionRuns(staging);
  expect(r?.review).toEqual({ waiting: true, since: "2026-12-09T18:16:31Z" });
  expect(runTag(r as never)).toEqual({
    label: "Waiting for approval on GitHub",
    tone: "amber",
  });
  expect(groups(executionRuns(staging)).attention.map((x) => x.id)).toEqual([
    "e7",
  ]);
  const done = executionRuns([
    ...staging,
    {
      position: "144",
      type: "execution-review.wait-changed",
      time: "2026-12-09T18:32:45Z",
      artifact: "a1",
      executionRun: "e7",
      waiting: false,
    },
  ])[0];
  expect(runTag(done as never).label).toBe("Running");
  const a = artifact(
    run("idea", {}, "finished"),
    run("bet", {}, "finished", 2),
    run("change", { spec: "finished", plan: "finished" }, "finished", 3),
  );
  expect(cell(input(a, staging), "good-enough")).toMatchObject({
    state: "waiting",
    note: "Waiting for approval on GitHub",
  });
});

test("on Home, a run waiting for its PR review waits for a person: not 'andando sozinha' (C2)", () => {
  const runs = executionRuns(staging);
  expect(runningAlone(0, runs)).toBe(0);
  expect(
    waitingOthers(config, "leo", [], runs, () => "Hypothesis").map(
      (b) => b.text,
    ),
  ).toEqual(["Waiting for approval on GitHub"]);
});

test("a rollout wait takes precedence over PR approval and is never counted as running alone", () => {
  const runs = executionRuns(staging);
  for (const review of [runs[0]?.review ?? null, null]) {
    const held = runs.map((run) => ({
      ...run,
      review,
      rolloutWait: {
        kind: "external-merge" as const,
        reason: "No verified merge",
      },
    }));
    expect(runningAlone(0, held)).toBe(0);
    expect(groups(held).running).toEqual([]);
    expect(groups(held).attention).toEqual(held);
    expect(
      waitingOthers(config, "leo", [], held, () => "Hypothesis").map(
        (item) => item.text,
      ),
    ).toEqual(["External merge without a rollout check"]);
  }
});

test("a group never says Approve when Studio does not offer approve (B3)", () => {
  const spec = {
    flowRun: "change-run",
    step: {
      id: "spec",
      name: "Write the spec",
      state: "open",
      fields: [],
      skills: {},
    },
    current: {
      number: 1,
      ran: null,
      fields: [
        {
          name: "x",
          component: "textarea",
          props: {},
          readOnly: false,
          required: true,
        },
      ],
      files: [],
      comments: [],
      reactions: [],
    },
    rule: {
      minPeople: 2,
      roles: [],
      counted: [],
      missingRoles: [],
      met: false,
    },
  };
  expect(
    pendingKind(config, "change", {
      ...spec,
      actions: ["save-input", "request-revision"],
    } as unknown as Step),
  ).toBe("Send for review: Write the spec");
  expect(
    pendingKind(config, "change", {
      ...spec,
      actions: ["approve"],
    } as unknown as Step),
  ).toBe("Approve the spec");
});

test("a square of a step people answer shows the approved answer, not a dash", () => {
  const step = {
    current: null,
    content: {
      number: 1,
      fields: [
        {
          name: "seen",
          component: "textarea",
          props: {},
          readOnly: false,
          required: true,
        },
      ],
      approvals: [
        {
          person: "maya",
          roles: ["product"],
          counts: true,
          snapshot: { seen: "Shoppers abandon checkout" },
        },
      ],
    },
    history: [
      {
        number: 1,
        inputs: [
          {
            person: "maya",
            field: "who",
            value: "Shoppers who start checkout",
          },
        ],
      },
    ],
  } as unknown as Step;
  expect(fieldText(step, "seen")).toBe("Shoppers abandon checkout");
  expect(fieldText(step, "who")).toBe("Shoppers who start checkout");
  expect(fieldText(step, "nothing")).toBeNull();
});

test("a version that consolidated people's answers asks for approval, not for the verdict again", () => {
  const evidence = (readOnly: boolean, actions: string[]) =>
    ({
      flowRun: "bet-run",
      step: {
        id: "evidence",
        name: "Test the assumption",
        state: "open",
        fields: [],
        skills: {},
      },
      current: {
        number: 2,
        ran: null,
        fields: [
          {
            name: "cheapest-test",
            component: "textarea",
            props: {},
            readOnly: true,
            required: true,
            value: "x",
          },
          {
            name: "verdict",
            component: "text",
            props: {},
            readOnly,
            required: true,
            ...(readOnly ? { value: "maya: Build" } : {}),
          },
        ],
        files: [],
        comments: [],
        reactions: [],
      },
      rule: {
        minPeople: 2,
        roles: [],
        counted: [],
        missingRoles: [],
        met: false,
      },
      actions,
    }) as unknown as Step;
  expect(
    pendingKind(
      config,
      "bet",
      evidence(false, ["save-input", "request-revision"]),
    ),
  ).toBe("Give verdict");
  expect(
    pendingKind(
      config,
      "bet",
      evidence(true, ["comment", "approve", "request-revision"]),
    ),
  ).toBe("Approve: Test the assumption");
});

test("the decision's word in the app's language, only for an exact word", () => {
  expect(decisionLabel("build")).toBe("Build");
  expect(decisionLabel(" Stop. ")).toBe("Stop");
  expect(decisionLabel("reframe")).toBe("Reframe");
  expect(decisionLabel("reshape")).toBe("Reframe");
  expect(decisionLabel("build")).toBe("Build");
  expect(decisionLabel("build it with a smaller scope")).toBeNull();
  expect(decisionLabel(null)).toBeNull();
});

test("'What do we already know?' shows what people observed; before that, the proposed test, labelled", () => {
  const read = (
    fields: Record<string, string | null>,
    state: "open" | "finished",
  ) =>
    ({
      step: {
        id: "evidence",
        name: "Test the assumption",
        state,
        fields: [],
        skills: {},
      },
      current: {
        number: 1,
        ran: null,
        fields: Object.entries(fields).map(([name, value]) => ({
          name,
          component: "textarea",
          props: {},
          readOnly: value !== null,
          required: true,
          ...(value === null ? {} : { value }),
        })),
        files: [],
        comments: [],
        reactions: [],
      },
      content: null,
      history: [],
      rule: {
        minPeople: 2,
        roles: [],
        counted: [],
        missingRoles: [],
        met: false,
      },
      actions: [],
    }) as unknown as Step;
  const a = artifact(
    run("idea", { register: "finished", frame: "finished" }, "finished"),
    run("bet", { evidence: "open", decision: "waiting" }, "running", 2),
  );
  const at = (s: Step) =>
    cell({ ...input(a), reads: new Map([["bet/evidence", s]]) }, "what-we-know")
      .answer;
  expect(
    at(
      read(
        { "cheapest-test": "Interviews with 8 shoppers.", observed: null },
        "open",
      ),
    ),
  ).toBe("Proposed test: Interviews with 8 shoppers.");
  expect(
    at(
      read(
        {
          "cheapest-test": "Interviews with 8 shoppers.",
          observed: "maya: 7 of 9 would open the app.",
        },
        "open",
      ),
    ),
  ).toBe("maya: 7 of 9 would open the app.");
  expect(
    at(
      read(
        {
          "cheapest-test": "x",
          observed: "maya: they need this\nrevisor:   dependem disso",
        },
        "open",
      ),
    ),
  ).toBe("maya: they need this\nrevisor: dependem disso");
});

test("Define answered with the decision still open says so", () => {
  expect(
    answeredText({
      rows: [
        { cells: [{ state: "done" }, { state: "done" }, { state: "waiting" }] },
        { cells: [{ state: "locked" }] },
      ],
    }),
  ).toBe("2 of 4 questions answered");
});

test("a pull request names its repository as owner/repo, whatever form the event gives", () => {
  expect(repositoryName("https://github.com/maya/quatilo-test-3.git")).toBe(
    "maya/quatilo-test-3",
  );
  expect(repositoryName("maya/quatilo-test-3")).toBe("maya/quatilo-test-3");
  expect(repositoryName("https://github.com/maya/quatilo-test-3.git/")).toBe(
    "maya/quatilo-test-3",
  );
  const [r] = executionRuns([
    staging[0] as ArtifactEvent,
    {
      position: "200",
      type: "pull-request.merged",
      time: "2026-12-09T23:21:49Z",
      artifact: "a1",
      executionRun: "e7",
      service: "quatilo-test-3",
      repository: "https://github.com/maya/quatilo-test-3.git",
      number: 1,
      url: "https://github.com/maya/quatilo-test-3/pull/1",
      commit: "2072fcd",
    },
  ]);
  expect(r?.pulls[0]?.repository).toBe("maya/quatilo-test-3");
});

test("while the PR waits for approval, the timeline says so, not 'Running'; the validation is read from its attempts only", () => {
  const [r] = executionRuns(staging);
  if (r === undefined) throw new Error("no run");
  expect(timeline(r, Date.parse("2026-12-09T20:00:00Z"))[0]?.result).toBe(
    "Waiting for approval on GitHub",
  );
  expect(validationSummary(r, "validate").text).toBe(
    "Validation has not started",
  );
  expect(validationSummary(r, "nothing").text).toBe(
    "Validation has not started",
  );
});

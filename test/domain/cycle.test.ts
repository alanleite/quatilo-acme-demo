import { expect, test } from "bun:test";
import type { Step } from "../../src/domain/api.ts";
import { artifactName } from "../../src/domain/artifacts.ts";
import {
  afterFinished,
  board,
  canStartNew,
  catalogRows,
  displayTitle,
  flowRows,
  journey,
  journeyText,
  latestRun,
  meter,
  nextAction,
  openCandidates,
  openForMe,
  ruleProgress,
  sectionArtifacts,
  sectionCounts,
  stageCounts,
  stageOf,
} from "../../src/domain/cycle.ts";
import {
  isNavigation,
  type Navigation,
  readNavigation,
} from "../../src/domain/navigation.ts";
import {
  closed,
  cycleArtifacts,
  cycleFlows,
  cycleNavigationSource,
  deciding,
  decisionStep,
  empty,
  fixing,
  framed,
  registering,
  specifying,
  specStep,
} from "../../src/testing/cycle-fixtures.ts";
import { failedStep } from "../../src/testing/fixtures.ts";

const navigation = ((): Navigation => {
  const read = readNavigation(cycleNavigationSource);
  if (!isNavigation(read)) throw new Error(read.problems.join("; "));
  return read;
})();
const stage = (id: string) => {
  const found = navigation.stages.find((s) => s.id === id);
  if (found === undefined) throw new Error(id);
  return found;
};

test("an artifact is in the stage of its latest flow run, or in none", () => {
  expect(latestRun(deciding)?.flow.id).toBe("bet");
  expect(stageOf(navigation, registering)?.id).toBe("ideation");
  expect(stageOf(navigation, framed)?.id).toBe("ideation");
  expect(stageOf(navigation, deciding)?.id).toBe("upstream");
  expect(stageOf(navigation, fixing)?.id).toBe("upstream");
  expect(stageOf(navigation, closed)?.id).toBe("learning");
  expect(stageOf(navigation, empty)).toBeNull();
});

test("Home counts artifacts per stage and per column; a coming stage has no number", () => {
  const counts = stageCounts(navigation, cycleFlows, cycleArtifacts);
  expect(
    counts.map((c) => [
      c.stage.id,
      c.total,
      c.rows.map((r) => [r.label, r.count]),
    ]),
  ).toEqual([
    [
      "ideation",
      2,
      [
        ["Register the idea", 1],
        ["Frame the bet", 0],
        ["Finished", 1],
      ],
    ],
    [
      "upstream",
      3,
      [
        ["Test the riskiest assumption", 0],
        ["Decide", 1],
        ["Thin spec", 1],
        ["Plan", 0],
        ["Other steps", 1],
        ["Finished", 0],
      ],
    ],
    ["downstream", null, []],
    [
      "learning",
      1,
      [
        ["Read the result", 0],
        ["Finished", 1],
      ],
    ],
  ]);
});

test("a board places each artifact in its running step's column, Other steps, or Finished", () => {
  const columns = board(
    navigation,
    stage("upstream"),
    cycleFlows,
    cycleArtifacts,
    artifactName,
  );
  expect(columns.map((c) => c.id)).toEqual([
    "bet.evidence",
    "bet.decision",
    "change.spec",
    "change.plan",
    "other",
    "finished",
  ]);
  const decide = columns[1]?.cards[0];
  expect(decide).toMatchObject({
    artifact: deciding.id,
    flowRun: "r3b",
    step: "decision",
    state: "open",
    version: 2,
    note: null,
  });
  expect(columns[2]?.cards[0]).toMatchObject({ state: "writing" });
  expect(columns[4]?.cards.map((c) => c.artifact)).toEqual([fixing.id]);
  const ideation = board(
    navigation,
    stage("ideation"),
    cycleFlows,
    cycleArtifacts,
    artifactName,
  );
  expect(ideation.map((c) => c.id)).toEqual([
    "idea.register",
    "idea.frame",
    "finished",
  ]);
  expect(ideation[2]?.cards[0]).toMatchObject({
    artifact: framed.id,
    state: "finished",
    step: "frame",
    note: "Next: Bet",
  });
  const learning = board(
    navigation,
    stage("learning"),
    cycleFlows,
    cycleArtifacts,
    artifactName,
  );
  expect(learning[1]?.cards[0]?.note).toBe("End of the journey");
});

test("after a finished flow: the next journey flow, the end, or outside the journey", () => {
  expect(afterFinished(navigation, cycleFlows, "bet")).toBe("Next: Change");
  expect(afterFinished(navigation, cycleFlows, "learning")).toBe(
    "End of the journey",
  );
  expect(afterFinished(navigation, cycleFlows, "fix")).toBe(
    "Outside the journey",
  );
});

test("sections list the artifacts whose latest flow is theirs, newest first", () => {
  const changes = stage("upstream").sections[1];
  if (changes === undefined) throw new Error("no section");
  expect(sectionArtifacts(changes, cycleArtifacts).map((a) => a.id)).toEqual([
    specifying.id,
  ]);
  expect(sectionCounts(navigation, cycleArtifacts)).toEqual({
    "ideation/ideas": 2,
    "upstream/bets": 1,
    "upstream/changes": 1,
    "upstream/fixes": 1,
    "learning/learnings": 1,
  });
});

test("a start button shows only for a flow that requires none", () => {
  const [fix, change] = stage("upstream").start;
  if (fix === undefined || change === undefined) throw new Error("no start");
  expect(canStartNew(cycleFlows, fix)).toBe(true);
  expect(canStartNew(cycleFlows, change)).toBe(false);
  expect(canStartNew(cycleFlows, { label: "X", flow: "missing" })).toBe(false);
});

test("the journey: finished, running, blocked with what must finish, and other flows", () => {
  const path = journey(navigation, cycleFlows, deciding);
  expect(path.entries.map((e) => [e.flow, journeyText(e.state)])).toEqual([
    ["idea", "Finished"],
    ["bet", "Decide · step 2 of 2"],
    ["change", "Waiting for Bet"],
    ["learning", "Waiting for Change"],
  ]);
  const going = journey(navigation, cycleFlows, {
    ...fixing,
    flows: [
      ...fixing.flows,
      { id: "idea", name: "Idea", finished: true },
      { id: "bet", name: "Bet", finished: true },
    ],
  });
  expect(journeyText(going.entries[2]?.state ?? { kind: "can-start" })).toBe(
    "Waiting for the flow in progress.",
  );
  expect(path.entries[1]).toMatchObject({ flowRun: "r3b", step: "decision" });
  expect(path.others).toEqual([]);
  const idle = journey(navigation, cycleFlows, framed);
  expect(idle.entries.map((e) => journeyText(e.state))).toEqual([
    "Finished",
    "Ready to start",
    "Waiting for Bet",
    "Waiting for Change",
  ]);
  expect(idle.entries[0]).toMatchObject({ step: "frame" });
  const lane = journey(navigation, cycleFlows, fixing);
  expect(lane.others.map((e) => [e.flow, journeyText(e.state)])).toEqual([
    ["fix", "Describe the fix · step 1 of 2"],
  ]);
  const unknown = journey(navigation, cycleFlows, { ...framed, startable: [] });
  expect(journeyText(unknown.entries[1]?.state ?? { kind: "can-start" })).toBe(
    "No answer from Studio.",
  );
  const refusedOther = journey(navigation, cycleFlows, {
    ...framed,
    startable: (framed.startable ?? []).map((o) =>
      o.id === "bet"
        ? { ...o, canStart: false, reason: { code: "x", message: "Not now." } }
        : o,
    ),
  });
  expect(
    journeyText(refusedOther.entries[1]?.state ?? { kind: "can-start" }),
  ).toBe("Not now.");
});

test("the next action: open, wait, ask again, start, or nothing left", () => {
  const open = nextAction(
    deciding,
    journey(navigation, cycleFlows, deciding),
    decisionStep(null),
  );
  expect(open).toMatchObject({
    kind: "open",
    label: "Open step",
    text: "Decide",
    flowRun: "r3b",
    step: "decision",
  });
  const onlyComment: Step = { ...decisionStep(null), actions: ["comment"] };
  expect(
    nextAction(
      deciding,
      journey(navigation, cycleFlows, deciding),
      onlyComment,
    ),
  ).toMatchObject({
    kind: "wait",
    label: "Open step",
    text: "Decide · waiting for other people",
  });
  expect(
    nextAction(deciding, journey(navigation, cycleFlows, deciding), null).kind,
  ).toBe("open");
  expect(
    nextAction(specifying, journey(navigation, cycleFlows, specifying), null),
  ).toMatchObject({ kind: "wait", text: "Thin spec · AI writing" });
  const failing = {
    ...deciding,
    flowRuns: deciding.flowRuns.map((r) =>
      r.state === "running"
        ? {
            ...r,
            steps: r.steps.map((s) =>
              s.id === "decision" ? { ...s, state: "failed" as const } : s,
            ),
          }
        : r,
    ),
  };
  expect(
    nextAction(failing, journey(navigation, cycleFlows, failing), failedStep()),
  ).toMatchObject({
    kind: "retry",
    label: "Ask AI again",
    text: "Decide · AI failed",
  });
  expect(
    nextAction(failing, journey(navigation, cycleFlows, failing), null).kind,
  ).toBe("wait");
  expect(
    nextAction(framed, journey(navigation, cycleFlows, framed), null),
  ).toEqual({
    kind: "start",
    label: "Start Bet",
    text: "Bet is ready to start.",
    flow: "bet",
  });
  expect(
    nextAction(closed, journey(navigation, cycleFlows, closed), null),
  ).toEqual({
    kind: "none",
    text: "Journey finished.",
  });
  const stuck = { ...framed, startable: [] };
  expect(
    nextAction(stuck, journey(navigation, cycleFlows, stuck), null),
  ).toEqual({
    kind: "none",
    text: "Nothing to start right now.",
  });
});

test("the rule's progress names what is missing", () => {
  expect(ruleProgress(decisionStep("maya"))).toBe(
    "1 of 2 approvals · waiting for engineering",
  );
  expect(ruleProgress(decisionStep(null))).toBe(
    "0 of 2 approvals · waiting for product and engineering",
  );
  const met = decisionStep("maya");
  expect(ruleProgress({ ...met, rule: { ...met.rule, met: true } })).toBe(
    "1 of 2 approvals · rule met",
  );
});

test("Home lists the open steps the caller can act on, not reacted first, and counts unread ones", () => {
  const candidates = openCandidates(cycleArtifacts);
  expect(candidates.map((c) => c.step)).toEqual([
    "describe",
    "decision",
    "register",
  ]);
  const fixStep: Step = {
    ...decisionStep(null),
    artifact: fixing.id,
    flowRun: "r5",
    step: {
      ...decisionStep(null).step,
      id: "describe",
      name: "Describe the fix",
    },
    actions: ["save-input", "comment"],
  };
  const byStep = new Map<string, Step | null>([
    ["describe", fixStep],
    ["decision", decisionStep("maya")],
    ["register", null],
  ]);
  const list = openForMe(
    navigation,
    "maya",
    cycleArtifacts,
    candidates.map((candidate) => ({
      candidate,
      step: byStep.get(candidate.step) ?? null,
    })),
    artifactName,
  );
  expect(list.unread).toBe(1);
  const decide = candidates[1];
  if (decide === undefined) throw new Error("no candidate");
  expect(
    list.items.map((i) => [i.stepName, i.status, i.place, i.mine]),
  ).toEqual([
    ["Describe the fix", "Fill in the required answers", null, null],
    ["Decide", "You approved v2", { index: 2, total: 4 }, "approve"],
  ]);
  expect(list.items[1]?.rule).toBe(
    "1 of 2 approvals · waiting for engineering",
  );
  const notMine = openForMe(
    navigation,
    "leo",
    cycleArtifacts,
    [{ candidate: decide, step: decisionStep(null) }],
    artifactName,
  );
  expect(notMine.items[0]?.status).toBe("Your approval is pending");
  const nothing = openForMe(
    navigation,
    "maya",
    cycleArtifacts,
    [
      {
        candidate: decide,
        step: { ...decisionStep(null), actions: [] },
      },
    ],
    artifactName,
  );
  expect(nothing.items).toEqual([]);
});

test("the title is the artifact's own (PR #59); null, blank or absent keeps today's name", () => {
  expect(displayTitle({ ...framed, title: "Saved carts" })).toBe("Saved carts");
  expect(displayTitle({ ...framed, title: null })).toBe(artifactName(framed));
  expect(displayTitle({ ...framed, title: "   " })).toBe(artifactName(framed));
  const { title: _none, ...before59 } = { ...framed, title: null };
  expect(displayTitle(before59)).toBe(artifactName(framed));
});

test("the meter counts read-only fields with a value and their words, minutes rounded up", () => {
  const fields = (step: Step) =>
    (step.current?.fields ?? []).map((f) => ({
      readOnly: f.readOnly,
      value: (f.readOnly ? f.value : f.input) ?? null,
    }));
  expect(meter(navigation, "change", "spec", fields(specStep(290)))).toEqual({
    fields: 3,
    words: 290,
    minutes: 2,
    maxWords: 500,
    thin: true,
    text: "Thin spec · 3 fields · 290 words · 2 min read",
  });
  expect(
    meter(navigation, "change", "spec", fields(specStep(620))),
  ).toMatchObject({
    thin: false,
    minutes: 4,
    text: "Long spec · 3 fields · 620 words · 4 min read · over 500 words",
  });
  expect(
    meter(navigation, "change", "spec", [{ readOnly: true, value: "one" }])
      ?.text,
  ).toBe("Thin spec · 1 field · 1 word · 1 min read");
  expect(meter(navigation, "change", "plan", fields(specStep(10)))).toBeNull();
  expect(
    meter(navigation, "change", "spec", [{ readOnly: true, value: null }]),
  ).toBeNull();
});

test("How it works: journey flows first, requirements, form or AI, rules, and hidden starts", () => {
  const rows = flowRows(cycleFlows, navigation);
  expect(rows.map((r) => [r.id, r.place, r.stage])).toEqual([
    ["idea", 1, "Ideation"],
    ["bet", 2, "Upstream"],
    ["change", 3, "Upstream"],
    ["learning", 4, "Learning"],
    ["fix", null, "Upstream"],
  ]);
  expect(rows[1]?.requires).toEqual(["Idea"]);
  expect(rows[0]?.steps).toEqual([
    {
      id: "register",
      name: "Register the idea",
      kind: "Form",
      rule: "1 person · any role",
    },
    {
      id: "frame",
      name: "Frame the bet",
      kind: "AI writes",
      rule: "1 person · product",
    },
  ]);
  expect(rows[1]?.steps[0]?.rule).toBe("2 people · product, engineering");
  expect(rows.filter((r) => r.hiddenStart).map((r) => r.id)).toEqual([
    "change",
  ]);
  expect(flowRows(cycleFlows, null).map((r) => r.id)).toEqual([
    "bet",
    "change",
    "fix",
    "idea",
    "learning",
  ]);
  expect(
    catalogRows({
      components: {
        textarea: {
          description: "Several lines.",
          value: "value",
          props: {
            label: { type: "string", required: true },
            value: { type: "string" },
          },
        },
        number: { description: "A number.", value: "value", props: {} },
      },
    }),
  ).toEqual([
    { name: "number", description: "A number.", props: "" },
    {
      name: "textarea",
      description: "Several lines.",
      props: "label (string, required), value (string, value)",
    },
  ]);
});

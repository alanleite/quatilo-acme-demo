import { expect, test } from "bun:test";
import type { Step } from "../../src/domain/api.ts";
import { parseInput } from "../../src/domain/fields.ts";
import {
  isPlanRefused,
  reactionPlan,
  runningFor,
  stepPage,
  versionPage,
  writtenBy,
} from "../../src/domain/step-page.ts";
import {
  failedStep,
  finishedStep,
  formStep,
  ideaArtifact,
  knownComponents,
  openStep,
  pendingRevisionStep,
  uncountedStep,
  waitingStep,
  writingStep,
} from "../../src/testing/fixtures.ts";

const run = ideaArtifact.flowRuns[0] ?? null;
const page = (step = openStep(), drafts = {}, me = "maya") =>
  stepPage(step, run, me, knownComponents, drafts);

test("the header names the step, its place, its version and state", () => {
  const p = page();
  expect([p.title, p.flowName, p.position, p.tag]).toEqual([
    "Shape the idea",
    "Idea",
    { index: 2, total: 2 },
    { label: "v2 · Open", tone: "purple" },
  ]);
  expect(
    stepPage(openStep(), null, "maya", knownComponents, {}).position,
  ).toBeNull();
});

test("read-only fields come first, then inputs; added and unknown fields are marked", () => {
  const p = page(openStep({ which: "Two" }));
  expect(p.fields.map((f) => [f.name, f.readOnly, f.added, f.known])).toEqual([
    ["problem", true, false, true],
    ["audience", true, false, true],
    ["confidence", true, true, false],
    ["which-partner", false, true, true],
    ["estimate", false, true, true],
  ]);
  expect(p.fields.find((f) => f.name === "which-partner")?.value).toBe("Two");
  expect(p.comments.problem?.map((c) => c.text)).toEqual(["Is this web only?"]);
  expect(p.files).toEqual([{ path: "fields.json", size: 812 }]);
  expect([p.canComment, p.canEdit]).toEqual([true, true]);
});

test("an empty required input disables both reactions with a note; typing a first value enables them", () => {
  const first = { anaReacted: false };
  const empty = page(openStep({ ...first, which: null }));
  expect(empty.approve).toEqual({
    enabled: false,
    label: "Approve",
    note: "Fill in Which partner did you talk to?.",
  });
  expect(empty.requestRevision).toEqual({
    enabled: false,
    label: "Send for review",
    note: "Fill in Which partner did you talk to?.",
  });
  const typed = page(openStep({ ...first, which: null }), {
    "which-partner": parseInput("text", "Two", 2),
  });
  expect(typed.approve).toEqual({
    enabled: true,
    label: "Approve",
    note: null,
  });
  const stale = page(openStep({ ...first, which: null }), {
    "which-partner": parseInput("text", "Two", 1),
  });
  expect(stale.approve?.enabled).toBe(false);
  const invalid = page(openStep({ ...first, which: "x" }), {
    estimate: parseInput("number", "four", 2),
  });
  expect(invalid.approve).toEqual({
    enabled: false,
    label: "Approve",
    note: "Not a number: Installments.",
  });
});

test("after a revision request the rule waits for: the person's reaction, what is missing, done and changing buttons", () => {
  const p = page(pendingRevisionStep());
  expect(p.feedback).toEqual({
    mine: "You requested changes to v2. It counts for the rule.",
    status: "Waiting for 1 more approval.",
  });
  expect(p.requestRevision).toEqual({
    enabled: false,
    label: "Sent for review",
    note: null,
  });
  expect(p.approve).toEqual({
    enabled: true,
    label: "Switch to approve",
    note: null,
  });
  expect(p.reactions.map((r) => [r.person, r.label, r.mine])).toEqual([
    ["maya", "Requested changes", true],
  ]);
});

test("an approval: the approve button is done and the other one changes it", () => {
  const p = page(openStep({ which: "Two, no contract yet" }));
  expect(p.feedback?.mine).toBe("You approved v2. It counts for the rule.");
  expect([p.approve?.label, p.approve?.enabled]).toEqual(["Approved", false]);
  expect([p.requestRevision?.label, p.requestRevision?.enabled]).toEqual([
    "Switch to send for review",
    true,
  ]);
});

test("inputs changed since the reaction, saved or typed, let the person react again with them", () => {
  const saved = page(openStep({ which: "Three" }));
  expect([saved.approve?.label, saved.approve?.enabled]).toEqual([
    "Approve with your changes",
    true,
  ]);
  const typed = page(openStep({ which: "Two, no contract yet" }), {
    estimate: parseInput("number", "4", 2),
  });
  expect(typed.approve?.label).toBe("Approve with your changes");
  const typedBack = page(openStep({ which: "Three" }), {
    "which-partner": parseInput("text", "Two, no contract yet", 2),
  });
  expect(typedBack.approve?.label).toBe("Approved");
  const revision = page(pendingRevisionStep(), {
    "which-partner": parseInput("text", "", 2),
  });
  expect(revision.requestRevision?.label).toBe("Send again with your changes");
  expect(revision.requestRevision?.enabled).toBe(false);
});

test("what the rule waits for names the people and the roles still missing", () => {
  const missing = page({
    ...openStep({ anaReacted: false }),
    rule: {
      ...openStep().rule,
      counted: ["maya"],
      missingRoles: ["engineering"],
    },
  });
  expect(missing.feedback).toEqual({
    mine: null,
    status: "Waiting for approval from engineering.",
  });
  const nobody = page({
    ...openStep({ anaReacted: false }),
    rule: {
      ...openStep().rule,
      minPeople: 3,
      counted: [],
      missingRoles: ["product", "engineering", "analyst"],
    },
  });
  expect(nobody.feedback?.status).toBe(
    "Waiting for approval from product, engineering and analysis.",
  );
  const people = page({
    ...openStep({ anaReacted: false }),
    rule: { ...openStep().rule, minPeople: 3, counted: [], missingRoles: [] },
  });
  expect(people.feedback?.status).toBe("Waiting for 3 more approvals.");
  const uncounted = page(uncountedStep());
  expect(uncounted.feedback).toEqual({
    mine: "You approved v2. It does not count: you lack the required roles.",
    status: "Waiting for approval from product and engineering.",
  });
});

test("a writing step says the rule is met and AI writes the next version; other states say nothing", () => {
  expect(page(writingStep()).feedback).toEqual({
    mine: "You approved v2. It counts for the rule.",
    status: "Changes requested: AI is writing v3.",
  });
  for (const s of [failedStep(), finishedStep(), waitingStep()])
    expect(page(s).feedback).toBeNull();
});

test("a step without a revision skill offers no revision request", () => {
  const p = stepPage(formStep("An idea"), run, "maya", knownComponents, {});
  expect(p.approve?.enabled).toBe(true);
  expect(p.requestRevision).toBeNull();
});

test("the rule's progress and each person's last reaction, the caller's marked", () => {
  const p = page();
  expect(p.rule).toEqual({
    counted: 2,
    minPeople: 2,
    roles: [
      { role: "product", met: true },
      { role: "engineering", met: true },
    ],
    met: false,
  });
  expect(p.reactions.map((r) => [r.person, r.label, r.counts, r.mine])).toEqual(
    [
      ["leo", "Requested changes", true, false],
      ["maya", "Approved", true, true],
    ],
  );
  const half = page({
    ...openStep(),
    rule: {
      ...openStep().rule,
      counted: ["maya"],
      missingRoles: ["engineering"],
    },
  });
  expect(half.rule.roles).toEqual([
    { role: "product", met: true },
    { role: "engineering", met: false },
  ]);
});

test("a banner for each state that is not open", () => {
  expect(page().banner).toBeNull();
  expect(page(writingStep()).banner).toEqual({
    kind: "writing",
    text: "AI is writing v3.",
    startedAt: "2026-12-08T12:00:00.000Z",
    runner: "Runner runner-1.",
    retry: "Attempt 2 of 3.",
  });
  const writing = page(writingStep());
  expect([
    writing.approve,
    writing.requestRevision,
    writing.canComment,
  ]).toEqual([null, null, false]);
  expect(page(failedStep()).banner).toEqual({
    kind: "failed",
    text: "AI could not write v3 in 3 attempts.",
    problems: ["fields.json: the field problem has no value"],
    retry: true,
  });
  expect(page(waitingStep()).banner?.kind).toBe("waiting");
  expect(page(waitingStep()).fields).toEqual([]);
  const done = page(finishedStep());
  expect(done.banner).toEqual({
    kind: "finished",
    text: "Finished at v1.",
  });
  expect(done.version).toBe(1);
  expect(done.fields.map((f) => f.name)).toEqual(["idea"]);
  expect(done.approvals.map((a) => [a.person, a.counts])).toEqual([
    ["maya", true],
  ]);
  expect(done.comments.idea?.map((c) => c.text)).toEqual([
    "Clear enough to shape.",
  ]);
  expect(done.approvedInputs).toEqual({
    idea: [{ person: "maya", value: "Saved carts" }],
  });
  expect(done.history).toEqual([
    { number: 1, writtenBy: null, comments: 1, reactions: 1, approved: true },
  ]);
});

test("the history lists earlier versions with their counts and the model that wrote each", () => {
  expect(page().history).toEqual([
    {
      number: 1,
      writtenBy:
        "Written by openrouter/anthropic/claude-haiku-5.5 · thinking low",
      comments: 1,
      reactions: 1,
      approved: false,
    },
  ]);
});

test("the shown version says which model wrote it and, on the fallback, why", () => {
  expect(page().writtenBy).toBe(
    "Written by opencode-go/claude-haiku-5-5 · thinking low · on the fallback model: usage limit",
  );
  expect(
    stepPage(finishedStep(), run, "maya", knownComponents, {}).writtenBy,
  ).toBeNull();
});

test("what ran reads as words: no thinking, each fallback reason, and an unknown one", () => {
  const ran = { model: "openai/gpt-5.5", thinking: null, fallback: null };
  expect(writtenBy(ran)).toBe("Written by openai/gpt-5.5");
  expect(writtenBy(null)).toBeNull();
  expect(writtenBy(undefined)).toBeNull();
  expect(
    [
      "credential-refused",
      "usage-limit",
      "rate-limit",
      "provider-unavailable",
      "brand-new-reason",
    ].map((fallback) => writtenBy({ ...ran, fallback })),
  ).toEqual([
    "Written by openai/gpt-5.5 · on the fallback model: credential refused",
    "Written by openai/gpt-5.5 · on the fallback model: usage limit",
    "Written by openai/gpt-5.5 · on the fallback model: rate limit",
    "Written by openai/gpt-5.5 · on the fallback model: provider unavailable",
    "Written by openai/gpt-5.5 · on the fallback model: brand new reason",
  ]);
});

test("a reaction saves pending edits of the shown version, including a revert to the last read value (CI-002)", () => {
  const step = openStep({ which: "Two", estimate: 4 });
  const drafts = {
    "which-partner": parseInput("text", "Three", 2),
    estimate: parseInput("number", "4", 2),
    old: parseInput("text", "from version 1", 1),
  };
  const p = page(step, drafts);
  expect(reactionPlan(p, drafts, "approve")).toEqual({
    saves: [
      { field: "which-partner", value: "Three" },
      { field: "estimate", value: 4 },
    ],
    react: "approve",
    version: 2,
  });
  const cleared = { estimate: parseInput("number", "", 2) };
  expect(
    reactionPlan(page(step, cleared), cleared, "request-revision"),
  ).toEqual({
    saves: [{ field: "estimate", value: null }],
    react: "request-revision",
    version: 2,
  });
  const fromOther = { "which-partner": parseInput("text", "Typed on v1", 1) };
  expect(reactionPlan(page(step, fromOther), fromOther, "approve")).toEqual({
    saves: [],
    react: "approve",
    version: 2,
  });
});

test("a reaction with an invalid input, or no version, is refused before anything is sent", () => {
  const drafts = { estimate: parseInput("number", "four", 2) };
  const refused = reactionPlan(page(openStep(), drafts), drafts, "approve");
  expect(isPlanRefused(refused)).toBe(true);
  expect(isPlanRefused(reactionPlan(page(waitingStep()), {}, "approve"))).toBe(
    true,
  );
});

test("an earlier version shows everyone's inputs, comments, reactions and files", () => {
  const v = versionPage(openStep(), 1, knownComponents, "maya");
  expect(v?.fields.map((f) => [f.view.name, f.inputs])).toEqual([
    ["problem", []],
    ["audience", []],
    [
      "which-partner",
      [
        { person: "maya", value: "None yet" },
        { person: "leo", value: "Ask support" },
      ],
    ],
  ]);
  expect(v?.comments.audience?.map((c) => c.person)).toEqual(["maya"]);
  expect(v?.reactions.map((r) => [r.person, r.label, r.mine])).toEqual([
    ["maya", "Requested changes", true],
  ]);
  expect(v?.files.map((f) => f.path)).toEqual(["fields.json", "idea.md"]);
  expect(versionPage(openStep(), 9, knownComponents, "maya")).toBeNull();
});

test("a writing round with no Runner yet, on its first attempt, says it waits and does not mention a retry", () => {
  const step = writingStep();
  const banner = page({
    ...step,
    round: {
      ...(step.round as NonNullable<typeof step.round>),
      attempt: 1,
      runner: null,
    },
  }).banner;
  expect(banner).toMatchObject({
    kind: "writing",
    runner: "Queued.",
    retry: null,
  });
});

test("the running time counts from the round's start and never goes below zero", () => {
  const start = "2026-12-08T12:00:00.000Z";
  const at = (s: number) => Date.parse(start) + s * 1000;
  expect(runningFor(start, at(0))).toBe("For 0 s.");
  expect(runningFor(start, at(42.9))).toBe("For 42 s.");
  expect(runningFor(start, at(125))).toBe("For 2 min 5 s.");
  expect(runningFor(start, at(-3))).toBe("For 0 s.");
  expect(runningFor(null, at(10))).toBe("In progress.");
});

// B1/B2 (Quatilo PR #56): the reactions offered are exactly the ones Studio
// lists in the step's actions; a version with inputs sends for revision.
test("only the reactions Studio lists are offered: an editable version without approve offers only sending for revision", () => {
  const editable = {
    ...openStep({ anaReacted: false, which: "Two" }),
    actions: ["save-input", "comment", "request-revision"] as const,
  };
  const p = page(editable as unknown as Step);
  expect(p.approve).toBeNull();
  expect(p.requestRevision?.label).toBe("Send for review");
});

test("a read-only version offers approve and asks for revision with its own words; without the action no button", () => {
  const base = openStep({ anaReacted: false, which: "Two" });
  const readOnly = {
    ...base,
    current: base.current && {
      ...base.current,
      fields: base.current.fields.map((f) => ({ ...f, readOnly: true })),
    },
    actions: ["comment", "approve", "request-revision"],
  } as unknown as Step;
  const p = page(readOnly);
  expect(p.approve?.label).toBe("Approve");
  expect(p.requestRevision?.label).toBe("Request changes");
  const none = page({ ...readOnly, actions: ["comment"] } as unknown as Step);
  expect([none.approve, none.requestRevision]).toEqual([null, null]);
});

test("the revision skill no longer decides the button: the action does (B2)", () => {
  const base = openStep({ anaReacted: false, which: "Two" });
  const noSkill = {
    ...base,
    step: { ...base.step, skills: {} },
  } as unknown as Step;
  expect(page(noSkill).requestRevision).not.toBeNull();
});

test("inputs not saved yet: no reaction is offered, a note says the actions come once the answers are saved (B1)", () => {
  const unsaved = {
    ...openStep({ anaReacted: false, which: null }),
    actions: ["save-input", "comment"],
  } as unknown as Step;
  const p = page(unsaved);
  expect([p.approve, p.requestRevision]).toEqual([null, null]);
  expect(p.reactionNote).toContain(
    "The actions show once your answers are saved",
  );
});

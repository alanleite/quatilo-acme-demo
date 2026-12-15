import { expect, test } from "bun:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { SignInView, UiRoot } from "../../src/adapters/page/App.tsx";
import { knownComponents } from "../../src/adapters/page/fields.tsx";
import {
  type StepHandlers,
  StepView,
} from "../../src/adapters/page/screens/Step.tsx";
import { VersionView } from "../../src/adapters/page/screens/Version.tsx";
import type { Field, Step } from "../../src/domain/api.ts";
import type { Drafts } from "../../src/domain/fields.ts";
import { parseInput } from "../../src/domain/fields.ts";
import { stepPage, versionPage } from "../../src/domain/step-page.ts";
import {
  failedStep,
  finishedStep,
  formStep,
  ideaArtifact,
  openStep,
  pendingRevisionStep,
  uncountedStep,
  waitingStep,
  writingStep,
} from "../../src/testing/fixtures.ts";

const html = (element: ReactElement) =>
  renderToStaticMarkup(<UiRoot>{element}</UiRoot>);
const text = (markup: string) =>
  markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const noop = () => {};
const on: StepHandlers = {
  type: noop,
  leave: noop,
  comment: async () => true,
  react: noop,
  retry: noop,
  go: noop,
  readFile: async () => "Synthetic file contents",
  downloadFile: async () => new Blob(),
};
const run = ideaArtifact.flowRuns[0] ?? null;

function step(
  data: Step,
  drafts: Drafts = {},
  dropped: { label: string; text: string }[] = [],
  busy = false,
  archived = false,
) {
  return html(
    <StepView
      step={data}
      run={run}
      page={stepPage(data, run, "maya", knownComponents, drafts, archived)}
      drafts={drafts}
      dropped={dropped}
      error={null}
      busy={busy}
      on={on}
    />,
  );
}

/** The button with this label, as markup, or undefined. */
const button = (markup: string, label: string) =>
  [...markup.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].find(
    (m) => text(m[1] ?? "").trim() === label,
  )?.[0];

test("a field whose component the map does not hold is shown with its name, value and a note (CI-003)", () => {
  const markup = step(openStep());
  expect(text(markup)).toContain("Confidence");
  expect(text(markup)).toContain("Component rating has no dedicated view");
  expect(markup).toContain("&quot;stars&quot;: 4");
});

test("AI's fields, the inputs it added, and the comments are shown; added fields are marked", () => {
  const t = text(step(openStep({ which: "Two" })));
  expect(t).toContain("Customers drop out at the payment step.");
  expect(t).toContain("AI questions");
  expect(t).toContain("AI-generated question");
  expect(t).toContain("Is this web only?");
  expect(t).toContain("fields.json (812 B)");
  // No per-field version kicker on AI fields.
  expect(t).not.toContain("IA · v");
});

test.each([
  { component: "mockup", readOnly: true, expected: "AI-generated mockup" },
  { component: "text", readOnly: true, expected: "AI-generated text" },
  { component: "textarea", readOnly: true, expected: "AI-generated text" },
  { component: "number", readOnly: true, expected: "AI-generated number" },
  { component: "rating", readOnly: true, expected: "AI-generated content" },
  { component: "text", readOnly: false, expected: "AI-generated question" },
  { component: "textarea", readOnly: false, expected: "AI-generated question" },
  { component: "number", readOnly: false, expected: "AI-generated question" },
  { component: "mockup", readOnly: true, declared: true, expected: null },
  { component: "text", readOnly: false, declared: true, expected: null },
])(
  "labels the $component field only when AI added it ($expected), on the step and in history",
  ({ component, readOnly, declared, expected }) => {
    const original = openStep();
    const current = original.current;
    const past = original.history[0];
    if (!current || !past) throw new Error("Missing fixture versions");
    const field: Field = {
      name: "sample",
      component,
      props: { label: "Example field" },
      readOnly,
      required: false,
      ...(readOnly
        ? { value: component === "number" ? 3 : "sample.html" }
        : {}),
    };
    const data: Step = {
      ...original,
      step: { ...original.step, fields: declared ? [field.name] : [] },
      current: { ...current, fields: [field] },
      history: [{ ...past, fields: [field] }],
    };
    const historical = versionPage(data, past.number, knownComponents, "maya");
    if (historical === null) throw new Error("Missing historical view");
    for (const markup of [
      step(data),
      html(<VersionView step={data} version={historical} go={noop} />),
    ]) {
      expect(text(markup)).toContain("Example field");
      const badges = [
        ...text(markup).matchAll(
          /AI-generated (?:mockup|text|number|content|question)/g,
        ),
      ].map(([label]) => label);
      expect(badges).toEqual(expected === null ? [] : [expected]);
    }
  },
);

test("an input shows the caller's own value only: never another person's input or snapshot (CI-001)", () => {
  const markup = step(openStep({ which: "Two" }));
  expect(markup).toContain('value="Two"');
  expect(markup).not.toContain("Ask support");
  expect(markup).not.toContain("None yet");
  expect(markup).not.toContain("Two, no contract yet");
});

test("an archived open step preserves saved values, comments, files and history while removing writes", () => {
  const markup = step(
    openStep({ which: "Saved answer", anaReacted: false }),
    { "which-partner": parseInput("text", "Unsaved answer", 2) },
    [],
    false,
    true,
  );
  for (const retained of [
    "read-only",
    "Saved answer",
    "Is this web only?",
    "fields.json (812 B)",
    "Versions",
    "Idea steps",
  ])
    expect(text(markup)).toContain(retained);
  expect(markup).not.toContain("Unsaved answer");
  expect(markup).not.toContain("cz-comment-trigger");
  expect(markup).not.toMatch(/<(input|textarea|select)\b/);
  expect(markup).toContain('aria-label="Download fields.json"');
  expect(button(markup, "Approve")).toBeUndefined();
  expect(button(markup, "Send for review")).toBeUndefined();
  const failed = step(failedStep(), {}, [], false, true);
  expect(button(failed, "Ask AI again")).toBeUndefined();
  expect(text(failed)).toContain("AI failed");
});

test("an empty required input disables both reactions with a note; a typed value enables them", () => {
  const empty = step(openStep({ which: null, anaReacted: false }));
  expect(button(empty, "Approve")).toContain("disabled");
  expect(button(empty, "Send for review")).toContain("disabled");
  expect(text(empty)).toContain("Fill in Which partner did you talk to?.");
  const typed = step(openStep({ which: null, anaReacted: false }), {
    "which-partner": parseInput("text", "Two", 2),
  });
  expect(button(typed, "Approve")).not.toContain("disabled");
  expect(typed).toContain('value="Two"');
});

test("after a revision request that does not meet the rule, the step says so, lists it, and the button cannot repeat it", () => {
  const markup = step(pendingRevisionStep());
  const t = text(markup);
  expect(t).toContain("You requested changes to v2. It counts for the rule.");
  expect(t).toContain("Waiting for 1 more approval.");
  expect(t).toContain("maya (you)");
  expect(t).toContain("Requested changes");
  expect(button(markup, "Sent for review")).toContain("disabled");
  expect(button(markup, "Send for review")).toBeUndefined();
  expect(button(markup, "Switch to approve")).not.toContain("disabled");
  expect(markup).toContain('role="status"');
});

test("an approval whose inputs changed since offers to approve again with them; a reaction that does not count says why", () => {
  const changed = step(openStep({ which: "Three" }));
  expect(button(changed, "Approve with your changes")).not.toContain(
    "disabled",
  );
  expect(button(changed, "Switch to send for review")).toBeDefined();
  expect(text(step(uncountedStep()))).toContain(
    "It does not count: you lack the required roles.",
  );
});

test("a step without a revision skill offers approve only", () => {
  const markup = step(formStep("An idea"));
  expect(button(markup, "Approve")).toBeDefined();
  expect(button(markup, "Request changes")).toBeUndefined();
});

test("the step names the files under review above the reaction and preserves the legacy view", () => {
  const legacy = formStep("An idea");
  expect(text(step(legacy))).not.toContain("Considered files");
  const current = text(
    step({
      ...legacy,
      selectionRevision: 3,
      consideredFiles: [{ id: "file", name: "research.md", size: 42 }],
    }),
  );
  expect(current).toContain("Considered files");
  expect(current.indexOf("research.md")).toBeGreaterThan(-1);
  expect(current.indexOf("research.md")).toBeLessThan(
    current.indexOf("Approve"),
  );
  expect(
    text(step({ ...legacy, selectionRevision: 4, consideredFiles: [] })),
  ).toContain("No files in this selection.");
});

test("the rule's progress, the roles and each reaction, the caller's own marked", () => {
  const t = text(
    step({
      ...openStep(),
      rule: {
        ...openStep().rule,
        counted: ["maya"],
        missingRoles: ["engineering"],
      },
    }),
  );
  expect(t).toContain("1 of 2");
  // removed from the UI: the role chips ("product ✓", "waiting for engineering");
  // each reviewer row still names its roles, and the rule names the missing one.
  expect(t).toContain("Waiting for approval from engineering.");
  expect(t).toContain("product maya (you) Approved");
  expect(t).not.toContain("product ✓");
  expect(t).toContain("Requested changes");
  expect(t).toContain("engineering Has not approved yet");
});

test("writing, failed with retry, waiting and finished steps", () => {
  const writing = step(writingStep());
  expect(text(writing)).toContain("AI is writing v3.");
  expect(text(writing)).toMatch(/For \d+ (min \d+ )?s\. Runner runner-1\./);
  expect(text(writing)).toContain("Attempt 2 of 3.");
  expect(button(writing, "Approve")).toBeUndefined();
  expect(text(writing)).toContain("Changes requested: AI is writing v3.");
  expect(writing).not.toContain("＋ Add comment");
  const failed = step(failedStep());
  expect(text(failed)).toContain("AI failed");
  expect(failed).toContain("cz-feedback--error");
  expect(text(failed)).toContain("fields.json: the field problem has no value");
  expect(button(failed, "Ask AI again")).toBeDefined();
  expect(text(step(waitingStep()))).toContain("Waiting for the previous step.");
  const finished = step(finishedStep());
  expect(text(finished)).toContain("Finished at v1.");
  expect(text(finished)).toContain("Approved by maya");
  expect(button(finished, "Approve")).toBeUndefined();
  expect(finished).not.toContain("<textarea");
  expect(text(finished)).toContain("Saved carts");
  expect(text(finished)).not.toContain("Not filled in.");
  expect(text(finished)).toContain("Clear enough to shape.");
});

test("text typed on a version that is gone is shown, not sent", () => {
  const t = text(
    step(openStep(), {}, [
      { label: "Which partner did you talk to?", text: "My long answer" },
    ]),
  );
  expect(t).toContain("A new version arrived");
  expect(t).toContain("My long answer");
});

test("an earlier version shows everyone's inputs, its comments, reactions and files", () => {
  const data = openStep();
  const version = versionPage(data, 1, knownComponents, "maya");
  if (version === null) throw new Error("fixture");
  const t = text(html(<VersionView step={data} version={version} go={noop} />));
  expect(t).toContain("Version 1");
  expect(t).toContain("None yet");
  expect(t).toContain("Ask support");
  expect(t).toContain("Only above 600.");
  expect(t).toContain("Requested changes");
  expect(t).toContain("idea.md (120 B)");
});

test("the step and historical version show their own generation files separately from the live selection", () => {
  const data = openStep();
  const [earlier] = data.history;
  if (!earlier || !data.current) throw new Error("fixture");
  const historyFile = {
    id: "old",
    name: "Historical research.pdf",
    size: 1_572_864,
    mediaType: "application/pdf",
  };
  const withSelection: Step = {
    ...data,
    consideredFiles: [
      { id: "current", name: "Current selection.md", size: 12 },
    ],
    current: { ...data.current, generationFiles: [] },
    history: [{ ...earlier, generationFiles: [historyFile] }],
  };
  const current = text(step(withSelection));
  expect(current).toContain("Generation files No files received.");
  expect(current).toContain("Considered files Current selection.md");
  expect(current).not.toContain(historyFile.name);
  const historical = versionPage(
    withSelection,
    earlier.number,
    knownComponents,
    "maya",
  );
  if (!historical) throw new Error("fixture");
  const markup = html(
    <VersionView
      step={withSelection}
      version={historical}
      go={noop}
      downloadFile={async () => new Blob()}
    />,
  );
  expect(markup).toContain('aria-label="Download idea.md"');
  expect(text(markup)).toContain(
    "Generation files Historical research.pdf (1.5 MB)",
  );
  expect(markup).not.toContain("Current selection.md");

  for (const unknown of [
    data.current,
    { ...data.current, generationFiles: null },
  ]) {
    expect(text(step({ ...withSelection, current: unknown }))).toContain(
      "Generation files Unknown selection.",
    );
  }
});

test("a version a round wrote says which model and thinking ran, and on the fallback, why; a form version says nothing", () => {
  const shown = text(step(openStep()));
  expect(shown).toContain(
    "Written by opencode-go/claude-haiku-5-5 · thinking low · on the fallback model: usage limit",
  );
  expect(shown).toContain(
    "Written by openrouter/anthropic/claude-haiku-5.5 · thinking low",
  );
  const data = openStep();
  const version = versionPage(data, 1, knownComponents, "maya");
  if (version === null) throw new Error("fixture");
  const earlierMarkup = html(
    <VersionView step={data} version={version} go={noop} />,
  );
  expect(text(earlierMarkup)).toContain(
    "Written by openrouter/anthropic/claude-haiku-5.5 · thinking low",
  );
  expect(earlierMarkup).not.toContain("opencode-go/claude-haiku-5-5");
  expect(earlierMarkup).not.toContain("fallback model");
  for (const quiet of [step(finishedStep()), step(formStep(null))]) {
    expect(quiet).not.toContain("Written by");
    expect(quiet).not.toContain("Written by");
  }
});

test("the exact rollout files can be previewed only on the approved version, with or without history navigation", () => {
  const data = openStep();
  const files = [
    { path: "spec.md", size: 12 },
    { path: "rollout.json", size: 15 },
    { path: "draft/spec.md", size: 20 },
    { path: "Rollout.json", size: 18 },
  ];
  const current = data.current;
  if (!current) throw new Error("fixture");
  const history = data.history.map((version) => ({ ...version, files }));
  const open: Step = { ...data, history, current: { ...current, files } };
  const approved: Step = {
    ...open,
    step: { ...open.step, state: "finished" },
    current: null,
    content: { number: 1, files, fields: [], approvals: [] },
  };
  function historical(data: Step) {
    const version = versionPage(data, 1, knownComponents, "maya");
    if (!version) throw new Error("fixture history");
    return html(
      <VersionView
        step={data}
        version={version}
        go={noop}
        readFile={async () => "Synthetic file contents"}
      />,
    );
  }
  for (const markup of [step(open), historical(open)]) {
    expect(markup).toContain("spec.md");
    expect(markup).not.toContain("View ");
  }
  for (const markup of [step(approved), historical(approved)]) {
    expect(markup).toContain("View spec.md");
    expect(markup).toContain("View rollout.json");
    expect(markup).not.toContain("View draft/spec.md");
    expect(markup).not.toContain("View Rollout.json");
    expect(markup).not.toContain("Synthetic file contents");
  }
});

test("the sign-in form shows its refusal", () => {
  const t = text(
    html(
      <SignInView
        notice="Your session ended. Sign in again."
        error="Wrong username or password."
        busy={false}
        onSubmit={noop}
      />,
    ),
  );
  expect(t).toContain("Sign in");
  expect(t).toContain("Your session ended. Sign in again.");
  expect(t).toContain("Wrong username or password.");
});

test("while a reaction is on its way, inputs take no typing and the buttons wait", () => {
  const markup = step(
    openStep({ which: "Two", anaReacted: false }),
    {},
    [],
    true,
  );
  expect(markup).not.toContain('value="Two"');
  expect(markup).not.toContain("<textarea");
  expect(text(markup)).toContain("Two");
  expect(button(markup, "Approve")).toContain("disabled");
});

test("an input of a component the app does not know keeps its note in the history and in a finished step", () => {
  const budget = {
    name: "budget",
    component: "money",
    props: { label: "Budget" },
    readOnly: false,
    required: false,
  };
  const done = finishedStep();
  const finished: Step = {
    ...done,
    content: done.content && {
      ...done.content,
      fields: [...(done.content.fields ?? []), budget],
      approvals: done.content.approvals.map((a) => ({
        ...a,
        snapshot: { idea: "Saved carts", budget: { amount: 10 } },
      })),
    },
  };
  const t = text(step(finished));
  expect(t).toContain("Component money has no dedicated view");
  expect(t).toContain("&quot;amount&quot;: 10");
  const open = openStep();
  const withHistory: Step = {
    ...open,
    history: open.history.map((h) => ({
      ...h,
      fields: [...h.fields, budget],
      inputs: [
        ...h.inputs,
        { person: "leo", field: "budget", value: { amount: 7 } },
      ],
    })),
  };
  const version = versionPage(withHistory, 1, knownComponents, "maya");
  if (version === null) throw new Error("fixture");
  const v = text(
    html(<VersionView step={withHistory} version={version} go={noop} />),
  );
  expect(v).toContain("Component money has no dedicated view");
  expect(v).toContain("&quot;amount&quot;: 7");
});

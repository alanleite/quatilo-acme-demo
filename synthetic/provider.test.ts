import { describe, expect, test } from "bun:test";
import {
  type Answer,
  type ChatRequest,
  type OutputField,
  parseRound,
  respond,
  rollout,
  serve,
  streamChunks,
  writes,
} from "./provider.ts";
import { rolloutProblems } from "./rollout-contract.ts";

const catalog = {
  components: {
    text: {
      value: "value",
      props: { label: { type: "string" }, value: { type: "string" } },
    },
    textarea: {
      value: "value",
      props: { label: { type: "string" }, value: { type: "string" } },
    },
    number: {
      value: "value",
      props: { label: { type: "string" }, value: { type: "number" } },
    },
    mockup: {
      value: "value",
      props: { label: { type: "string" }, value: { type: "string" } },
    },
  },
};

type FieldSpec = Readonly<{
  name: string;
  component?: string;
  input?: boolean;
  required?: boolean;
  declared?: boolean;
}>;

const field = (spec: FieldSpec) => ({
  name: spec.name,
  component: spec.component ?? "textarea",
  props: { label: `Label of ${spec.name}` },
  readOnly: !spec.input,
  required: spec.required ?? true,
  declared: spec.declared ?? true,
});
const outputs = (...names: string[]) => names.map((name) => field({ name }));
const inputs = (...names: string[]) =>
  names.map((name) => field({ name, input: true }));

type Snapshot = Readonly<Record<string, string>>;
const reviewed = (
  number: number,
  snapshots: Readonly<Record<string, Snapshot>>,
  saved: readonly { person: string; field: string; value: string }[] = [],
) => ({
  number,
  version: `r1-step-${number}`,
  fields: [],
  files: [],
  inputs: saved,
  comments: [],
  reactions: Object.entries(snapshots).map(([person, snapshot]) => ({
    person,
    reaction: "request-revision",
    roles: [],
    counts: true,
    snapshot,
  })),
});

const request = (
  flow: string,
  step: string,
  kind: "start" | "revision",
  fields: readonly ReturnType<typeof field>[],
  history: readonly ReturnType<typeof reviewed>[] = [],
) => ({
  kind,
  artifact: "art-123",
  flowRun: {
    id: "run-1",
    flow: { id: flow, name: `Flow ${flow}`, version: 1 },
  },
  step: { id: step, name: `Step ${step}`, version: history.length + 1 },
  catalog,
  fields,
  finishedSteps: [],
  history,
  problems: null,
  generationFiles: [],
  output: "/run/output/files",
});

const roundText = "# How a round works\n\nWrite `fields.json` in `output`.";
const prompt = (skill: string, skillText: string, body: unknown) =>
  `<skill_content name="${skill}">\n${skillText}\n</skill_content>\n\n${roundText}\n\n${JSON.stringify(body)}`;
const chat = (
  text: string,
  extra: ChatRequest["messages"] = [],
): ChatRequest => ({
  model: "main",
  messages: [
    { role: "system", content: "You are a coding agent." },
    { role: "user", content: text },
    ...(extra as unknown[]),
  ],
});

const written = (answer: Answer): Record<string, string> => {
  if (answer.kind !== "write") throw new Error(`no files: ${answer.kind}`);
  return Object.fromEntries(
    answer.files.map((file) => [
      file.path.replace("/run/output/files/", ""),
      file.content,
    ]),
  );
};
const fieldsOf = (answer: Answer): OutputField[] =>
  (
    JSON.parse(written(answer)["fields.json"] ?? "") as {
      fields: OutputField[];
    }
  ).fields;
const byName = (fields: readonly OutputField[], name: string) => {
  const found = fields.find((item) => item.name === name);
  if (found === undefined) throw new Error(`no field ${name}`);
  return found;
};

const plainSkill = "**Files.** Only `fields.json`.";
const specSkill =
  "**Files.** In the same `output`, write `fields.json`, then `spec.md`, then `rollout.json`. `spec.md` is a nonempty narrative. If any required value of `rollout.json` is missing, do not fabricate a valid `rollout.json`: write a JSON object containing only the known values.";
const frameSkill =
  '**Files.** `fields.json`. When the idea changes something people see on a screen, also write `mockup.html`, a static sketch, and add the field `round.md` describes: `name` and `component` `mockup`, `readOnly` true, `required` false, `props.label` "Screen sketch" and `value` `mockup.html`. Otherwise only `fields.json`.';

const allReadOnlyWithValues = (fields: readonly OutputField[]) => {
  for (const item of fields) {
    expect(item.readOnly).toBe(true);
    if (item.required) expect(item.value).toBeDefined();
  }
};

describe("idea", () => {
  test("register: a revision consolidates the answers and names the idea", () => {
    const body = request(
      "idea",
      "register",
      "revision",
      [
        field({ name: "title", component: "text", required: false }),
        ...inputs("seen", "who"),
        field({ name: "evidence", input: true, required: false }),
        field({
          name: "evidence-strength",
          component: "text",
          input: true,
          required: false,
        }),
      ],
      [
        reviewed(1, {
          maya: { seen: "Carts are left at the address form.", who: "Old" },
          leo: { seen: "People retype their card." },
        }),
        reviewed(2, { maya: { who: "Returning customers", seen: "" } }),
      ],
    );
    const fields = fieldsOf(
      respond(chat(prompt("structure-idea", plainSkill, body))),
    );
    expect(fields.map((item) => item.name)).toEqual([
      "title",
      "seen",
      "who",
      "evidence",
      "evidence-strength",
    ]);
    expect(typeof byName(fields, "title").value).toBe("string");
    expect(byName(fields, "seen").value).toBe(
      "maya: Carts are left at the address form.\n\nleo: People retype their card.",
    );
    expect(byName(fields, "who").value).toBe("maya: Returning customers");
    expect(byName(fields, "evidence")).toEqual({
      name: "evidence",
      component: "textarea",
      props: { label: "Label of evidence" },
      required: false,
      readOnly: true,
    });
    allReadOnlyWithValues(fields);
  });

  test("register: a required input nobody answered stays open", () => {
    const body = request("idea", "register", "revision", inputs("seen"), [
      reviewed(1, { maya: {} }),
    ]);
    const fields = fieldsOf(
      respond(chat(prompt("structure-idea", plainSkill, body))),
    );
    expect(byName(fields, "seen")).toMatchObject({ readOnly: false });
    expect(byName(fields, "seen").value).toBeUndefined();
  });

  test("register: saved inputs count when no reaction answered the field", () => {
    const body = request("idea", "register", "revision", inputs("seen"), [
      reviewed(1, {}, [{ person: "sam", field: "seen", value: "Slow page" }]),
    ]);
    const fields = fieldsOf(
      respond(chat(prompt("structure-idea", plainSkill, body))),
    );
    expect(byName(fields, "seen").value).toBe("sam: Slow page");
  });

  test("frame: fills the card and adds a static mockup", () => {
    const names = [
      "problem",
      "who",
      "evidence",
      "we-believe",
      "will-result-in",
      "we-will-know-when",
      "riskiest-assumption",
      "non-goals",
    ];
    const body = request("idea", "frame", "start", [
      ...outputs(...names),
      field({ name: "appetite", component: "text" }),
    ]);
    const answer = respond(chat(prompt("frame-bet", frameSkill, body)));
    const files = written(answer);
    expect(Object.keys(files)).toEqual(["fields.json", "mockup.html"]);
    const fields = fieldsOf(answer);
    expect(fields.map((item) => item.name)).toEqual([
      ...names,
      "appetite",
      "mockup",
    ]);
    expect(byName(fields, "mockup")).toEqual({
      name: "mockup",
      component: "mockup",
      props: { label: "Screen sketch" },
      readOnly: true,
      required: false,
      value: "mockup.html",
    });
    allReadOnlyWithValues(fields);
    for (const item of fields) expect(typeof item.value).toBe("string");
    const html = files["mockup.html"] ?? "";
    expect(html).toStartWith("<!doctype html>");
    expect(html).not.toMatch(/<script|<link|https?:|src=/i);
  });

  test("frame: a revision drops the mockup it added before and adds it again", () => {
    const body = request(
      "idea",
      "frame",
      "revision",
      [
        ...outputs("problem"),
        field({
          name: "mockup",
          component: "mockup",
          required: false,
          declared: false,
        }),
      ],
      [reviewed(1, {})],
    );
    const fields = fieldsOf(
      respond(chat(prompt("revise-bet-card", frameSkill, body))),
    );
    expect(fields.map((item) => item.name)).toEqual(["problem", "mockup"]);
  });
});

describe("bet", () => {
  test("evidence: fills the test and copies the inputs without values", () => {
    const body = request("bet", "evidence", "start", [
      ...outputs("riskiest-assumption", "cheapest-test", "materials"),
      ...inputs("observed", "verdict"),
    ]);
    const fields = fieldsOf(
      respond(chat(prompt("plan-evidence", plainSkill, body))),
    );
    expect(fields.slice(3)).toEqual([
      {
        name: "observed",
        component: "textarea",
        props: { label: "Label of observed" },
        required: true,
        readOnly: false,
      },
      {
        name: "verdict",
        component: "textarea",
        props: { label: "Label of verdict" },
        required: true,
        readOnly: false,
      },
    ]);
    for (const item of fields.slice(0, 3)) expect(item.value).toBeString();
  });

  test("evidence: a revision consolidates what people observed", () => {
    const body = request(
      "bet",
      "evidence",
      "revision",
      [
        ...outputs("riskiest-assumption", "cheapest-test", "materials"),
        ...inputs("observed", "verdict"),
      ],
      [
        reviewed(1, {
          maya: { observed: "4 of 5 finished", verdict: "build" },
          leo: { observed: "3 of 5 finished", verdict: "build" },
        }),
      ],
    );
    const fields = fieldsOf(
      respond(chat(prompt("revise-evidence", plainSkill, body))),
    );
    expect(byName(fields, "verdict")).toMatchObject({
      readOnly: true,
      value: "maya: build\n\nleo: build",
    });
    allReadOnlyWithValues(fields);
  });

  test("decision: writes one of the decision words", () => {
    const body = request(
      "bet",
      "decision",
      "start",
      outputs("evidence-vs-hypothesis", "divergence", "decision", "rationale"),
    );
    const fields = fieldsOf(
      respond(chat(prompt("consolidate-decision", plainSkill, body))),
    );
    expect(byName(fields, "decision").value).toBe("build");
    allReadOnlyWithValues(fields);
  });
});

describe("change", () => {
  const specFields = [
    ...outputs(
      "what-changes",
      "primary-metric",
      "guardrails",
      "rollback-threshold",
    ),
    field({ name: "observation-window", component: "text" }),
    ...outputs(
      "acceptance-examples",
      "non-goals",
      "irreversible-effects",
      "experiment",
    ),
  ];

  test("spec: writes fields, spec.md and a valid rollout.json", () => {
    const answer = respond(
      chat(
        prompt(
          "write-spec",
          specSkill,
          request("change", "spec", "start", specFields),
        ),
      ),
    );
    const files = written(answer);
    expect(Object.keys(files)).toEqual([
      "fields.json",
      "spec.md",
      "rollout.json",
    ]);
    allReadOnlyWithValues(fieldsOf(answer));
    const document: unknown = JSON.parse(files["rollout.json"] ?? "");
    expect(rolloutProblems(document)).toEqual([]);
    expect(document).toMatchObject({
      service: "api",
      environment: "test",
      flag: "checkout",
      productMetric: { name: "orders" },
      protectionMetrics: [{ name: "errors", worseWhen: "higher" }],
    });
    const spec = files["spec.md"] ?? "";
    expect(spec).toStartWith("# Step spec\n");
    for (const item of specFields)
      expect(spec).toContain(`## Label of ${item.name}`);
    expect(spec).toContain("MUST NOT");
    const acceptance = String(
      byName(fieldsOf(answer), "acceptance-examples").value,
    );
    for (const line of acceptance.split("\n"))
      expect(line).toMatch(/^MUST( NOT)? /);
  });

  test("spec: a revision writes the pair again", () => {
    const body = request("change", "spec", "revision", specFields, [
      reviewed(1, {}),
    ]);
    const files = written(
      respond(chat(prompt("revise-spec", specSkill, body))),
    );
    expect(rolloutProblems(JSON.parse(files["rollout.json"] ?? ""))).toEqual(
      [],
    );
  });

  test("plan: a skill that only reads the rollout writes no rollout files", () => {
    const skill =
      "Read the spec's `rollout.json` for the flag. **Files.** Only `fields.json`.";
    const body = request(
      "change",
      "plan",
      "start",
      outputs("approach", "services", "risk-flags"),
    );
    const answer = respond(chat(prompt("write-plan", skill, body)));
    expect(Object.keys(written(answer))).toEqual(["fields.json"]);
    allReadOnlyWithValues(fieldsOf(answer));
  });
});

describe("learning", () => {
  test("read: consolidates people's measures and reads the outcome", () => {
    const body = request(
      "learning",
      "read",
      "revision",
      [
        ...inputs("measured-result", "own-reading"),
        ...outputs("outcome", "reading", "what-changes", "next-bets"),
      ],
      [
        reviewed(1, {
          sam: {
            "measured-result": "orders +3 points",
            "own-reading": "It worked",
          },
        }),
      ],
    );
    const fields = fieldsOf(
      respond(chat(prompt("read-result", plainSkill, body))),
    );
    expect(fields.map((item) => item.name)).toEqual([
      "measured-result",
      "own-reading",
      "outcome",
      "reading",
      "what-changes",
      "next-bets",
    ]);
    expect(byName(fields, "measured-result").value).toBe(
      "sam: orders +3 points",
    );
    expect(["confirmed", "refuted", "inconclusive"]).toContain(
      String(byName(fields, "outcome").value),
    );
    for (const line of String(byName(fields, "next-bets").value).split("\n"))
      expect(line).toEndWith("(art-123)");
    expect(byName(fields, "what-changes").value).toStartWith("Keep");
    allReadOnlyWithValues(fields);
  });
});

describe("fix", () => {
  test("describe: a revision names the bug and consolidates the report", () => {
    const body = request(
      "fix",
      "describe",
      "revision",
      [
        field({ name: "title", component: "text", required: false }),
        ...inputs("what-happens", "where", "metric"),
      ],
      [
        reviewed(1, {
          leo: {
            "what-happens": "Pay does nothing",
            where: "web checkout",
            metric: "errors",
          },
        }),
      ],
    );
    const fields = fieldsOf(
      respond(chat(prompt("structure-fix", plainSkill, body))),
    );
    expect(byName(fields, "where").value).toBe("leo: web checkout");
    expect(byName(fields, "title").value).toBeString();
    allReadOnlyWithValues(fields);
  });

  test("plan: fills every field", () => {
    const body = request(
      "fix",
      "plan",
      "start",
      outputs("cause", "fix", "metric", "rollback", "services", "risk-flags"),
    );
    const fields = fieldsOf(
      respond(chat(prompt("plan-fix", plainSkill, body))),
    );
    expect(fields).toHaveLength(6);
    allReadOnlyWithValues(fields);
  });
});

describe("any flow", () => {
  test("an unknown field gets a value of its component's type", () => {
    const body = request("other", "step", "start", [
      field({ name: "estimate", component: "number" }),
      field({ name: "something-new" }),
    ]);
    const fields = fieldsOf(respond(chat(prompt("any", plainSkill, body))));
    expect(byName(fields, "estimate").value).toBe(3);
    expect(byName(fields, "something-new").value).toBe(
      "Label of something-new: a synthetic example written without an AI provider.",
    );
  });

  test("a numeric input takes the latest number people gave", () => {
    const body = request(
      "other",
      "step",
      "revision",
      [field({ name: "count", component: "number", input: true })],
      [reviewed(1, { maya: { count: "7" } })],
    );
    const fields = fieldsOf(respond(chat(prompt("any", plainSkill, body))));
    expect(byName(fields, "count").value).toBe(7);
  });

  test("fields an earlier round added are left out", () => {
    const body = request("other", "step", "revision", [
      ...outputs("kept"),
      field({ name: "extra-question", input: true, declared: false }),
    ]);
    const fields = fieldsOf(respond(chat(prompt("any", plainSkill, body))));
    expect(fields.map((item) => item.name)).toEqual(["kept"]);
  });

  test("a round without round text is parsed too", () => {
    const body = request("other", "step", "start", outputs("kept"));
    const text = `<skill_content name="any">x</skill_content>${JSON.stringify(body)}`;
    expect(parseRound(text)?.request.step.id).toBe("step");
  });

  test("message content given as parts is read", () => {
    const body = request("other", "step", "start", outputs("kept"));
    const answer = respond({
      messages: [
        {
          role: "user",
          content: [{ type: "text", text: prompt("any", plainSkill, body) }],
        },
      ],
    });
    expect(answer.kind).toBe("write");
  });

  test("after the tools ran it answers done", () => {
    const body = request("other", "step", "start", outputs("kept"));
    const answer = respond(
      chat(prompt("any", plainSkill, body), [
        { role: "assistant", content: null },
        { role: "tool", content: "Wrote file successfully." },
      ]),
    );
    expect(answer).toEqual({ kind: "text", text: "done" });
  });

  test("a title request gets a short title", () => {
    const body = request("idea", "frame", "start", outputs("problem"));
    const answer = respond({
      model: "main",
      messages: [
        {
          role: "system",
          content: "You name conversations so the user can find them.",
        },
        { role: "user", content: prompt("frame-bet", frameSkill, body) },
      ],
    });
    expect(answer).toEqual({ kind: "text", text: "Flow idea: Step frame" });
  });

  test("anything else is unexpected", () => {
    expect(
      respond({ messages: [{ role: "user", content: "hello" }] }).kind,
    ).toBe("unexpected");
    expect(respond({}).kind).toBe("unexpected");
    const broken = { ...request("x", "y", "start", []), kind: "other" };
    expect(respond(chat(prompt("any", plainSkill, broken))).kind).toBe(
      "unexpected",
    );
  });

  test("the files are streamed as write tool calls", () => {
    const body = request("other", "step", "start", outputs("kept"));
    const chunks = streamChunks(
      respond(chat(prompt("any", plainSkill, body))),
      "main",
    );
    expect(chunks.at(-1)).toBe("data: [DONE]\n\n");
    const first = JSON.parse((chunks[0] ?? "").slice("data: ".length)) as {
      choices: {
        delta: {
          tool_calls: { function: { name: string; arguments: string } }[];
        };
      }[];
    };
    const call = first.choices[0]?.delta.tool_calls[0];
    expect(call?.function.name).toBe("write");
    expect(JSON.parse(call?.function.arguments ?? "")).toMatchObject({
      path: "/run/output/files/fields.json",
    });
    expect(chunks[1]).toContain('"finish_reason":"tool_calls"');
  });

  test("it requires the release's write tool when OpenCode advertises tools", () => {
    const body = request("other", "step", "start", outputs("kept"));
    const chatRequest = chat(prompt("any", plainSkill, body));
    expect(
      respond({ ...chatRequest, tools: [{ function: { name: "write" } }] })
        .kind,
    ).toBe("write");
    expect(
      respond({ ...chatRequest, tools: [{ function: { name: "Write" } }] }),
    ).toEqual({
      kind: "unexpected",
      reason: "OpenCode did not offer its write tool",
    });
  });

  test("the chat endpoint rejects rounds targeting another output directory", async () => {
    const server = serve(0);
    try {
      const body = { ...request("other", "step", "start", []), output: "/tmp" };
      const response = await fetch(
        new URL("/v1/chat/completions", server.url),
        {
          method: "POST",
          body: JSON.stringify(chat(prompt("any", plainSkill, body))),
        },
      );
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { message: "unexpected synthetic request: not a Studio round" },
      });
    } finally {
      server.stop(true);
    }
  });

  test("only a sentence that says to write a file counts", () => {
    expect(writes(specSkill, "rollout.json")).toBe(true);
    expect(writes("Never write `rollout.json`.", "rollout.json")).toBe(false);
    expect(writes("Read `rollout.json`.", "rollout.json")).toBe(false);
  });
});

describe("rollout contract check", () => {
  test("the scripted rollout is valid", () => {
    expect(rolloutProblems(rollout)).toEqual([]);
  });

  test("it catches what Quatilo refuses", () => {
    const broken = (change: Record<string, unknown>) =>
      rolloutProblems({ ...rollout, ...change });
    expect(broken({ extra: 1 })).toContain("rollout: unknown key extra");
    expect(broken({ service: "Api" })).toContain("service is not a safe name");
    expect(
      broken({
        experiment: { ...rollout.experiment, allocations: [60, 50] },
      }),
    ).toContain("experiment: allocations do not split 100");
    expect(
      broken({ experiment: { ...rollout.experiment, treatment: "control" } }),
    ).toContain("experiment: treatment is not the second variant");
    expect(broken({ protectionMetrics: [] })).toContain(
      "protectionMetrics: empty",
    );
    expect(
      broken({
        protectionMetrics: [
          { ...rollout.protectionMetrics[0], name: "orders" },
        ],
      }),
    ).toContain("metric names are not unique");
    expect(broken({ minimumWindowDays: 7 }).length).toBeGreaterThan(0);
    expect(broken({ irreversibleEffects: [{ description: "x" }] })).toContain(
      "irreversibleEffects[0]: missing responsible",
    );
  });
});

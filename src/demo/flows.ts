// The demo's flows and catalog: the same flow, step and field ids as the
// example workspace (workspace/flows), as Studio answers them.
import type { Catalog, Flow } from "../domain/api.ts";
import { declared as f } from "./world.ts";

export const catalog: Catalog = {
  components: {
    text: {
      description: "One line of free text.",
      value: "value",
      props: {
        label: { type: "string", required: true },
        placeholder: { type: "string" },
        value: { type: "string" },
      },
    },
    textarea: {
      description: "Several lines of free text.",
      value: "value",
      props: {
        label: { type: "string", required: true },
        placeholder: { type: "string" },
        maxLength: { type: "integer" },
        value: { type: "string" },
      },
    },
    number: {
      description: "A number.",
      value: "value",
      props: {
        label: { type: "string", required: true },
        value: { type: "number" },
      },
    },
  },
};

const product = { minPeople: 1, roles: ["product"] };
const pair = { minPeople: 2, roles: ["product", "engineering"] };
const engineer = { minPeople: 1, roles: ["engineering"] };

export const flows: readonly Flow[] = [
  {
    id: "idea",
    name: "Idea",
    version: 1,
    requires: [],
    steps: [
      {
        id: "register",
        name: "Record an idea",
        skills: {},
        fields: [
          f(
            "title",
            "text",
            "Idea title",
            false,
            true,
            "What should we call this idea",
          ),
          f(
            "seen",
            "textarea",
            "What happened?",
            false,
            true,
            "The problem or the opportunity, in your own words",
          ),
          f(
            "who",
            "textarea",
            "Which shoppers are affected?",
            false,
            true,
            "Who is affected and how many, if you know",
          ),
          f(
            "evidence",
            "textarea",
            "Supporting observations",
            false,
            false,
            "Data, conversations, tickets; leave empty if you have none yet",
          ),
          f(
            "evidence-strength",
            "text",
            "Evidence strength",
            false,
            false,
            "Opinion, data, customer conversations, test or experiment",
          ),
        ],
        rule: product,
      },
      {
        id: "frame",
        name: "Frame a bet",
        skills: { start: "frame-bet", revision: "revise-bet-card" },
        fields: [
          f("problem", "textarea", "Problem to solve", true),
          f("who", "textarea", "Shopper segment", true),
          f("evidence", "textarea", "Best evidence so far", true),
          f("we-believe", "textarea", "Proposed change", true),
          f("will-result-in", "textarea", "Expected shopper behavior", true),
          f("we-will-know-when", "textarea", "Signal of success", true),
          f(
            "riskiest-assumption",
            "textarea",
            "Assumption worth testing first",
            true,
          ),
          f("appetite", "text", "Time worth spending", true),
          f("non-goals", "textarea", "Out of scope", true),
        ],
        rule: product,
      },
    ],
  },
  {
    id: "bet",
    name: "Bet",
    version: 1,
    requires: ["idea"],
    steps: [
      {
        id: "evidence",
        name: "Test the assumption",
        skills: { start: "plan-evidence", revision: "revise-evidence" },
        fields: [
          f("riskiest-assumption", "textarea", "Assumption under test", true),
          f("cheapest-test", "textarea", "Smallest informative test", true),
          f("materials", "textarea", "What to use for the test", true),
          f("observed", "textarea", "What did you observe?", false),
          f(
            "verdict",
            "text",
            "Verdict: build, stop or reframe",
            false,
            true,
            "Build, stop or reframe",
          ),
        ],
        rule: pair,
      },
      {
        id: "decision",
        name: "Choose a direction",
        skills: { start: "consolidate-decision", revision: "revise-decision" },
        fields: [
          f(
            "evidence-vs-hypothesis",
            "textarea",
            "Evidence against the bet",
            true,
          ),
          f("divergence", "textarea", "Where reviewers differ", true),
          f("decision", "text", "Decision: build, stop or reframe", true),
          f("rationale", "textarea", "Why this direction", true),
        ],
        rule: pair,
      },
    ],
  },
  {
    id: "change",
    name: "Change",
    version: 1,
    requires: ["bet"],
    steps: [
      {
        id: "spec",
        name: "Define the change",
        skills: { start: "write-spec", revision: "revise-spec" },
        fields: [
          f("what-changes", "textarea", "What shoppers will see", true),
          f(
            "primary-metric",
            "textarea",
            "Product signal and success target",
            true,
          ),
          f("guardrails", "textarea", "Guardrails", true),
          f("rollback-threshold", "textarea", "When to revert", true),
          f("observation-window", "text", "Observation schedule", true),
          f("acceptance-examples", "textarea", "Acceptance examples", true),
          f("non-goals", "textarea", "Out of scope", true),
          f(
            "irreversible-effects",
            "textarea",
            "Effects a rollback cannot undo",
            true,
          ),
          f("experiment", "textarea", "How shoppers enter the test", true),
        ],
        rule: pair,
      },
      {
        id: "plan",
        name: "Plan the implementation",
        skills: { start: "write-plan", revision: "revise-plan" },
        fields: [
          f("approach", "textarea", "Implementation sequence", true),
          f("services", "textarea", "Affected services", true),
          f("risk-flags", "textarea", "Engineering risks", true),
        ],
        rule: engineer,
      },
    ],
  },
  {
    id: "fix",
    name: "Fix",
    version: 1,
    requires: [],
    steps: [
      {
        id: "describe",
        name: "Describe the fault",
        skills: {},
        fields: [
          f(
            "title",
            "text",
            "Fault title",
            false,
            true,
            "What should we call this bug",
          ),
          f("what-happens", "textarea", "What breaks?", false),
          f("where", "textarea", "Where can we reproduce it?", false),
          f(
            "metric",
            "text",
            "Signal to watch",
            false,
            true,
            "Such as an error rate",
          ),
        ],
        rule: { minPeople: 1, roles: [] },
      },
      {
        id: "plan",
        name: "Plan the repair",
        skills: { start: "plan-fix", revision: "revise-fix-plan" },
        fields: [
          f("cause", "textarea", "Likely cause", true),
          f("fix", "textarea", "Smallest repair", true),
          f("metric", "textarea", "Recovery signal", true),
          f("rollback", "textarea", "How to undo the repair", true),
          f("services", "textarea", "Affected services", true),
          f("risk-flags", "textarea", "Risks during repair", true),
        ],
        rule: engineer,
      },
    ],
  },
  {
    id: "learning",
    name: "Learning",
    version: 1,
    requires: ["change"],
    steps: [
      {
        id: "read",
        name: "Interpret the outcome",
        skills: { revision: "read-result" },
        fields: [
          f(
            "measured-result",
            "textarea",
            "Observed metrics and time range",
            false,
            false,
          ),
          f("own-reading", "textarea", "Your interpretation", false, false),
          f(
            "outcome",
            "text",
            "Outcome: confirmed, refuted or inconclusive",
            true,
            false,
          ),
          f("reading", "textarea", "What the evidence supports", true, false),
          f("what-changes", "textarea", "What to do now", true, false),
          f("next-bets", "textarea", "Follow-up questions", true, false),
        ],
        rule: product,
      },
    ],
  },
];

export const members = [
  { username: "leo", roles: ["engineering", "product"] },
  { username: "maya", roles: ["product"] },
  { username: "sam", roles: ["engineering"] },
] as const;

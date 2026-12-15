// The workspace the StudioApi contract suite runs on, for the fake and for a
// real Studio: form steps only, so no round and no model call. JSON is YAML,
// so an integration test writes these objects as the workspace's files.

export const password = "a-long-password";

export const catalogFile = {
  components: {
    text: {
      description: "One line of text.",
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
} as const;

export const optionsFile = {
  version: 1,
  session: { contextLimit: 200000, timeoutSeconds: 900 },
} as const;

export const modelsFile = {
  version: 1,
  default: { model: "provider/model" },
  fallback: { model: "provider/other-model" },
} as const;

export const opencodeFile = { provider: { provider: {} } } as const;

/** Two form steps, each finished by one person. */
export const formFlow = {
  version: 1,
  id: "form",
  name: "Form",
  steps: [
    {
      id: "ask",
      name: "Ask",
      fields: [
        {
          name: "topic",
          component: "textarea",
          props: { label: "Topic" },
          required: true,
        },
        { name: "count", component: "number", props: { label: "Count" } },
      ],
      rule: { minPeople: 1 },
    },
    {
      id: "confirm",
      name: "Confirm",
      fields: [{ name: "note", component: "text", props: { label: "Note" } }],
      rule: { minPeople: 1 },
    },
  ],
} as const;

/** One step that a product person and an engineer approve. */
export const pairFlow = {
  version: 1,
  id: "pair",
  name: "Pair",
  steps: [
    {
      id: "agree",
      name: "Agree",
      fields: [
        { name: "remark", component: "text", props: { label: "Remark" } },
      ],
      rule: { minPeople: 2, roles: ["product", "engineering"] },
    },
  ],
} as const;

/** One form step one person finishes, which starts only where `form` finished. */
export const followFlow = {
  version: 1,
  id: "follow",
  name: "Follow",
  requires: ["form"],
  steps: [
    {
      id: "next",
      name: "Next",
      fields: [{ name: "plan", component: "text", props: { label: "Plan" } }],
      rule: { minPeople: 1 },
    },
  ],
} as const;

export const teamFile = {
  version: 1,
  members: [
    {
      email: "maya@acme.example",
      name: "Maya",
      username: "maya",
      roles: ["product"],
    },
    {
      email: "leo@acme.example",
      name: "Leo",
      username: "leo",
      roles: ["engineering"],
    },
  ],
} as const;

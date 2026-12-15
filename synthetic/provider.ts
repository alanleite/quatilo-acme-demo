import { appendFileSync } from "node:fs";

type Json =
  | string
  | number
  | boolean
  | null
  | readonly Json[]
  | { readonly [key: string]: Json };
type Message = Readonly<{ role?: unknown; content?: unknown }>;
export type ChatRequest = Readonly<{
  model?: unknown;
  messages?: unknown;
  tools?: unknown;
}>;

export type Field = Readonly<{
  name: string;
  component: string;
  props: Json;
  readOnly: boolean;
  required: boolean;
  declared?: boolean;
}>;
type HistoryEntry = Readonly<{ inputs?: unknown; reactions?: unknown }>;
type Component = Readonly<{
  value?: unknown;
  props?: Readonly<Record<string, { type?: unknown }>>;
}>;

export type RoundRequest = Readonly<{
  kind: "start" | "revision";
  artifact: string;
  flowRun?: Readonly<{ flow?: Readonly<{ id?: unknown; name?: unknown }> }>;
  step: Readonly<{ id: string; name?: unknown; version?: unknown }>;
  catalog?: Readonly<{ components?: Readonly<Record<string, Component>> }>;
  fields: readonly Field[];
  history?: readonly HistoryEntry[];
  output: string;
}>;

export type Round = Readonly<{
  request: RoundRequest;
  skill: string;
}>;

export type OutputField = {
  name: string;
  component: string;
  props: Json;
  readOnly: boolean;
  required: boolean;
  value?: string | number;
};
export type OutputFile = Readonly<{ path: string; content: string }>;

export type Answer =
  | Readonly<{ kind: "write"; files: readonly OutputFile[] }>
  | Readonly<{ kind: "text"; text: string }>
  | Readonly<{ kind: "unexpected"; reason: string }>;

export const rollout = {
  version: 1,
  area: "checkout",
  service: "api",
  environment: "test",
  flag: "checkout",
  experiment: {
    name: "checkout",
    variants: ["control", "treatment"],
    allocations: [50, 50],
    treatment: "treatment",
  },
  productMetric: {
    name: "orders",
    minimumSample: 100,
    anomalyRules: ["sample-imbalance"],
  },
  protectionMetrics: [
    {
      name: "errors",
      worseWhen: "higher",
      absoluteLimit: 0.01,
      minimumSample: 100,
      anomalyRules: ["sample-imbalance"],
    },
  ],
  minimumWindowMinutes: 10,
  checkEveryMinutes: 5,
  decisionCriteria:
    "Promote when the treatment's order rate is at least two percentage points above control over the whole window and its error rate stays within 0.01 of control.",
  irreversibleEffects: [
    {
      description: "Payments taken during the experiment cannot be undone.",
      responsible: "The engineering on-call refunds a wrong charge.",
    },
  ],
} as const;

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const textOf = (content: unknown): string =>
  typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content
          .map((part) =>
            isRecord(part) && typeof part.text === "string" ? part.text : "",
          )
          .join("")
      : "";

const messagesOf = (request: ChatRequest): readonly Message[] | null =>
  Array.isArray(request.messages) && request.messages.every(isRecord)
    ? (request.messages as readonly Message[])
    : null;

const isField = (value: unknown): value is Field =>
  isRecord(value) &&
  typeof value.name === "string" &&
  typeof value.component === "string" &&
  isRecord(value.props) &&
  typeof value.readOnly === "boolean" &&
  typeof value.required === "boolean";

const isRoundRequest = (value: unknown): value is RoundRequest =>
  isRecord(value) &&
  (value.kind === "start" || value.kind === "revision") &&
  typeof value.artifact === "string" &&
  isRecord(value.step) &&
  typeof value.step.id === "string" &&
  value.output === "/run/output/files" &&
  Array.isArray(value.fields) &&
  value.fields.every(isField) &&
  (value.history === undefined || Array.isArray(value.history));

export function parseRound(text: string): Round | null {
  const close = text.lastIndexOf("</skill_content>");
  const skill =
    text.startsWith("<skill_content ") && close > 0 ? text.slice(0, close) : "";
  const candidates = [
    close >= 0 ? text.slice(close + "</skill_content>".length) : text,
    text.slice(text.lastIndexOf("\n") + 1),
  ];
  for (const candidate of candidates) {
    const json = candidate.trim();
    if (!json.startsWith("{")) continue;
    try {
      const request: unknown = JSON.parse(json);
      if (isRoundRequest(request)) return { request, skill };
    } catch {}
  }
  return null;
}

const sentence = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== ""
    ? value.trim()
    : typeof value === "number"
      ? String(value)
      : null;

export function answers(
  request: RoundRequest,
): ReadonlyMap<string, ReadonlyMap<string, string>> {
  const submitted = new Map<string, Map<string, string>>();
  const saved = new Map<string, Map<string, string>>();
  const add = (
    into: Map<string, Map<string, string>>,
    field: string,
    person: unknown,
    value: unknown,
  ) => {
    const text = sentence(value);
    if (typeof person !== "string" || text === null) return;
    const byPerson = into.get(field) ?? new Map<string, string>();
    byPerson.set(person, text);
    into.set(field, byPerson);
  };
  for (const entry of request.history ?? []) {
    if (!isRecord(entry)) continue;
    for (const reaction of Array.isArray(entry.reactions)
      ? entry.reactions
      : [])
      if (isRecord(reaction) && isRecord(reaction.snapshot))
        for (const [field, value] of Object.entries(reaction.snapshot))
          add(submitted, field, reaction.person, value);
    for (const input of Array.isArray(entry.inputs) ? entry.inputs : [])
      if (isRecord(input) && typeof input.field === "string")
        add(saved, input.field, input.person, input.value);
  }
  for (const [field, byPerson] of saved)
    if (!submitted.has(field)) submitted.set(field, byPerson);
  return submitted;
}

const labelOf = (field: Field): string =>
  isRecord(field.props) && typeof field.props.label === "string"
    ? field.props.label
    : field.name;

const valueType = (request: RoundRequest, field: Field): string => {
  const component = request.catalog?.components?.[field.component];
  const prop = typeof component?.value === "string" ? component.value : "value";
  const type = component?.props?.[prop]?.type;
  return typeof type === "string" ? type : "string";
};

const isNumeric = (type: string) => type === "number" || type === "integer";

const examples: Readonly<Record<string, (request: RoundRequest) => string>> = {
  title: () => "One-page checkout for returning customers",
  problem: () =>
    "Returning customers type their address and payment details again at every checkout, and many leave before paying.",
  who: () =>
    "Returning customers who buy on the web store; nobody said how many.",
  evidence: () =>
    "Support conversations mention abandoned checkouts after the address form. Strength: user conversations.",
  "we-believe": () =>
    "a one-page checkout that remembers the address and payment method of returning customers",
  "will-result-in": () =>
    "returning customers finishing their orders faster and more often",
  "we-will-know-when": () =>
    "orders from returning customers' checkouts rise by two percentage points or more.",
  "riskiest-assumption": () =>
    "Returning customers leave because of the repeated form, not because of the price or the delivery date.",
  appetite: () => "Two weeks (a proposal).",
  "non-goals": () =>
    "No new payment methods.\nNo change to delivery options.\nNo change to guest checkout.",
  "cheapest-test": () =>
    "Five conversations with returning customers walking through a sketch of the one-page checkout. It supports the assumption when most finish without hesitation and name the form as what stopped them before; it refutes it when most name price or delivery instead.",
  materials: () =>
    "Script: 1. Tell me about the last time you left a checkout. 2. Walk me through this sketch. 3. What would stop you from buying here?\nSketch: one screen with the saved address, the saved card and one Pay button.",
  "evidence-vs-hypothesis": () =>
    "What people observed supports the hypothesis: the repeated form is the step returning customers named most. Nothing observed contradicts the signal in we-will-know-when.",
  divergence: () =>
    "The verdicts agree that the form, not the price, stops returning customers.",
  decision: () => "build",
  rationale: () =>
    "Every counted verdict is build, and the observations match the riskiest assumption. Evidence that customers leave over price would change the decision.",
  "what-changes": () =>
    "Returning customers see one page with their saved address and card and pay with one button. Everyone else keeps the current checkout.",
  "primary-metric": () =>
    "orders: the share of checkout sessions that end in an order. The hypothesis is confirmed when the treatment's share is at least two percentage points above control over the whole window.",
  guardrails: () =>
    "errors: checkout errors in the treatment; worse when higher.\napi-errors: the api service's error rate, the service guardrail; worse when higher.",
  "rollback-threshold": () =>
    "orders: roll back when the treatment is less than two percentage points above control at the end of the window.\nerrors: roll back when the treatment's error rate exceeds control's by more than 0.01.\napi-errors: roll back when the service error rate goes above 0.02.",
  "observation-window": () => "10 minutes, checked every 5 minutes.",
  "acceptance-examples": () =>
    "MUST show the saved address and card to a signed-in returning customer.\nMUST let the customer change the address before paying.\nMUST NOT charge the card before the customer presses Pay.\nMUST NOT show saved details to a signed-out visitor.",
  "irreversible-effects": () =>
    "Payments taken during the experiment cannot be undone; the engineering on-call refunds a wrong charge.",
  experiment: () =>
    "Flag checkout in environment test: half of the returning customers see the one-page checkout (treatment) and half keep the current form (control), for 10 minutes.",
  approach: () =>
    "Serve the one-page checkout behind the checkout flag, reusing the saved address and payment endpoints of the api.",
  services: () => "api",
  "risk-flags": () =>
    "Saved payment details are sensitive: the change reads them only through the existing payment endpoint.",
  outcome: () => "confirmed",
  reading: () =>
    "Orders in the treatment reached the value the spec declared over the whole window, and errors stayed within 0.01 of control. People's own readings agree.",
  "read/what-changes": () =>
    "Keep the one-page checkout for every returning customer and remove the old form.",
  "next-bets": (request) =>
    `Offer the one-page checkout to first-time customers (${request.artifact})\nRemember the preferred delivery slot (${request.artifact})`,
  cause: () =>
    "The Pay button stays disabled until a slow address lookup answers, and the page never retries it.",
  fix: () =>
    "Enable the Pay button once the address is complete and retry the lookup in the background.",
  metric: () =>
    "errors: checkout errors on the Pay step drop back to their level of last week.",
  rollback: () =>
    "Turn the checkout flag off; the old button behavior returns.",
};

export function exampleValue(
  request: RoundRequest,
  field: Field,
): string | number {
  if (isNumeric(valueType(request, field))) return 3;
  if (field.component === "mockup") return "mockup.html";
  const example =
    examples[`${request.step.id}/${field.name}`] ?? examples[field.name];
  if (example !== undefined) return example(request);
  return `${labelOf(field)}: a synthetic example written without an AI provider.`;
}

const consolidated = (
  request: RoundRequest,
  field: Field,
  byPerson: ReadonlyMap<string, string>,
): string | number => {
  if (isNumeric(valueType(request, field))) {
    const latest = Number([...byPerson.values()].at(-1));
    return Number.isFinite(latest) ? latest : exampleValue(request, field);
  }
  return [...byPerson]
    .map(([person, answer]) => `${person}: ${answer}`)
    .join("\n\n");
};

export const writes = (skill: string, file: string): boolean =>
  skill
    .replaceAll("**", "")
    .split(/(?<=\.)\s+|\n+/)
    .some(
      (sentence) =>
        /\bwrite\b/i.test(sentence) &&
        !/\b(never|not|no)\b/i.test(sentence) &&
        (sentence.split(/\bwrite\b/i)[1] ?? "").includes(`\`${file}\``),
    );

const mockupLabel = (skill: string) =>
  skill.match(/`props\.label` "([^"]+)"/)?.[1] ?? "Screen sketch";

export function versionFields(round: Round): OutputField[] {
  const { request, skill } = round;
  const given = answers(request);
  const fields: OutputField[] = request.fields
    .filter((field) => field.declared !== false)
    .map((field) => {
      const base = {
        name: field.name,
        component: field.component,
        props: field.props,
        required: field.required,
      };
      const answered = request.kind === "revision" && given.get(field.name);
      if (answered && answered.size > 0)
        return {
          ...base,
          readOnly: true,
          value: consolidated(request, field, answered),
        };
      if (!field.readOnly) {
        return request.kind === "revision" && !field.required
          ? { ...base, readOnly: true }
          : { ...base, readOnly: false };
      }
      return { ...base, readOnly: true, value: exampleValue(request, field) };
    });
  const hasMockup = fields.some((field) => field.component === "mockup");
  if (
    !hasMockup &&
    writes(skill, "mockup.html") &&
    request.catalog?.components?.mockup !== undefined
  )
    fields.push({
      name: "mockup",
      component: "mockup",
      props: { label: mockupLabel(skill) },
      readOnly: true,
      required: false,
      value: "mockup.html",
    });
  return fields;
}

export const mockupHtml = `<!doctype html>
<html lang="en">
<head><meta charset="utf-8"><title>One-page checkout</title></head>
<body style="margin:0;font-family:ui-sans-serif,system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;background:#f4f4f5;color:#18181b">
<main style="width:720px;height:480px;margin:16px auto;background:#fff;border-radius:12px;padding:24px;box-sizing:border-box">
<h1 style="margin:0 0 16px;font-size:22px">Checkout</h1>
<section style="display:flex;gap:16px">
<div style="flex:1;border:1px solid #e4e4e7;border-radius:8px;padding:16px">
<h2 style="margin:0 0 8px;font-size:15px">Deliver to</h2>
<p style="margin:0">Jordan Example<br>12 Sample Street<br>Springfield 00000</p>
<p style="margin:8px 0 0;color:#4f46e5">Change</p>
</div>
<div style="flex:1;border:1px solid #e4e4e7;border-radius:8px;padding:16px">
<h2 style="margin:0 0 8px;font-size:15px">Pay with</h2>
<p style="margin:0">Card ending in 0000</p>
<p style="margin:8px 0 0;color:#4f46e5">Change</p>
</div>
</section>
<section style="margin-top:16px;border-top:1px solid #e4e4e7;padding-top:16px">
<p style="margin:0">2 items &middot; Total $48.00</p>
<p style="margin:16px 0 0"><span style="display:inline-block;background:#4f46e5;color:#fff;border-radius:8px;padding:12px 32px;font-weight:600">Pay</span></p>
</section>
</main>
</body>
</html>
`;

const specMarkdown = (round: Round, fields: readonly OutputField[]) => {
  const name =
    typeof round.request.step.name === "string"
      ? round.request.step.name
      : round.request.step.id;
  const sections = fields
    .filter(
      (field) => field.value !== undefined && field.component !== "mockup",
    )
    .map((field) => `## ${labelOf(field)}\n\n${field.value}\n`);
  return `# ${name}\n\n${sections.join("\n")}`;
};

export function roundFiles(round: Round): OutputFile[] {
  const fields = versionFields(round);
  const at = (file: string) =>
    `${round.request.output.replace(/\/+$/, "")}/${file}`;
  const files: OutputFile[] = [
    { path: at("fields.json"), content: JSON.stringify({ fields }) },
  ];
  if (
    round.request.flowRun?.flow?.id === "change" &&
    round.request.step.id === "spec"
  ) {
    files.push({ path: at("spec.md"), content: specMarkdown(round, fields) });
    files.push({
      path: at("rollout.json"),
      content: `${JSON.stringify(rollout, null, 2)}\n`,
    });
  }
  if (fields.some((field) => field.value === "mockup.html"))
    files.push({ path: at("mockup.html"), content: mockupHtml });
  return files;
}

const isTitleRequest = (messages: readonly Message[]) =>
  messages.some(
    (message) =>
      message.role === "system" &&
      textOf(message.content).startsWith("You name conversations"),
  );

export function respond(request: ChatRequest): Answer {
  if (request.model !== undefined && request.model !== "main")
    return { kind: "unexpected", reason: "unknown synthetic model" };
  const messages = messagesOf(request);
  if (messages === null) return { kind: "unexpected", reason: "no messages" };
  const users = messages.filter((message) => message.role === "user");
  const prompt =
    users.find((message) =>
      textOf(message.content).startsWith("<skill_content "),
    ) ?? users.at(-1);
  const round =
    prompt === undefined ? null : parseRound(textOf(prompt.content));
  if (isTitleRequest(messages)) {
    const flow = round?.request.flowRun?.flow?.name;
    const step = round?.request.step.name;
    return {
      kind: "text",
      text:
        typeof flow === "string" && typeof step === "string"
          ? `${flow}: ${step}`
          : "Synthetic round",
    };
  }
  if (round === null)
    return { kind: "unexpected", reason: "not a Studio round" };
  const toolResults = messages.filter((message) => message.role === "tool");
  if (toolResults.length > 0) return { kind: "text", text: "done" };
  if (
    Array.isArray(request.tools) &&
    !request.tools.some(
      (tool: unknown) =>
        isRecord(tool) &&
        isRecord(tool.function) &&
        tool.function.name === "write",
    )
  )
    return {
      kind: "unexpected",
      reason: "OpenCode did not offer its write tool",
    };
  return { kind: "write", files: roundFiles(round) };
}

export function streamChunks(answer: Answer, model: unknown): string[] {
  if (answer.kind === "unexpected") return [];
  const chunk = (delta: unknown, finishReason: string | null) =>
    `data: ${JSON.stringify({
      id: "chatcmpl-synthetic",
      object: "chat.completion.chunk",
      created: 1,
      model: typeof model === "string" ? model : "synthetic",
      choices: [{ index: 0, delta, finish_reason: finishReason }],
      ...(finishReason === null
        ? {}
        : {
            usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
          }),
    })}\n\n`;
  const delta =
    answer.kind === "write"
      ? {
          role: "assistant",
          tool_calls: answer.files.map((file, index) => ({
            index,
            id: `call_synthetic_${index}`,
            type: "function",
            function: {
              name: "write",
              arguments: JSON.stringify({
                path: file.path,
                content: file.content,
              }),
            },
          })),
        }
      : { role: "assistant", content: answer.text };
  return [
    chunk(delta, null),
    chunk({}, answer.kind === "write" ? "tool_calls" : "stop"),
    "data: [DONE]\n\n",
  ];
}

function logUnexpected(reason: string): void {
  console.error(`synthetic provider: unexpected request: ${reason}`);
  const log = process.env.SYNTHETIC_UNEXPECTED_LOG;
  if (log === undefined || log === "") return;
  try {
    appendFileSync(log, `${new Date().toISOString()} ${reason}\n`);
  } catch (error) {
    console.error(`synthetic provider: cannot write ${log}: ${error}`);
  }
}

export function serve(port = 18080) {
  return Bun.serve({
    hostname: "127.0.0.1",
    port,
    async fetch(request) {
      let reason = "invalid request";
      try {
        if (
          request.method === "POST" &&
          new URL(request.url).pathname === "/v1/chat/completions"
        ) {
          const body = (await request.json()) as ChatRequest;
          const answer = respond(body);
          if (answer.kind !== "unexpected")
            return new Response(streamChunks(answer, body.model).join(""), {
              headers: { "content-type": "text/event-stream" },
            });
          reason = answer.reason;
        } else reason = `${request.method} ${new URL(request.url).pathname}`;
      } catch {
        reason = "invalid request";
      }
      logUnexpected(reason);
      return Response.json(
        { error: { message: `unexpected synthetic request: ${reason}` } },
        { status: 400 },
      );
    },
  });
}

if (import.meta.main) {
  const server = serve(Number(process.env.SYNTHETIC_PORT ?? 18080));
  console.error(`synthetic provider: listening on ${server.url}`);
}

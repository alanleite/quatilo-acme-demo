// The live demo's hero: one hypothesis about Acme's product pages that the
// timeline (timeline.ts) takes from an idea to a learning. What AI writes for
// it, the static preview, the approved rollout and the launch's readings.
// Fictitious texts and numbers.
import type { Field, Json, LaunchView } from "../domain/api.ts";
import { type Brief, brief } from "./briefs.ts";
import { writer } from "./data.ts";
import { declared, type Writer } from "./world.ts";

export const heroTitle = "Delivery date on product pages";

/** What Maya types when she records the idea. */
export const heroIdea = {
  title: heroTitle,
  seen: 'Shoppers ask support when an order will arrive before they buy. The product page only says "Ships in 1-3 business days".',
  who: "Shoppers on product pages: about 38,000 visits a day, 70% on phones.",
  evidence:
    'Last month 142 pre-purchase chats asked for a delivery date. In the exit survey, "not sure when it arrives" is the second reason to leave.',
  "evidence-strength": "Data and customer conversations",
} as const;

const whatChanges = (revised: boolean) =>
  revised
    ? 'Product pages show "Arrives Thursday · order within 3 h 12 min" on one line under the price. The cut-off appears only while today\'s cut-off has not passed. On phones the line stays on one row, so Add to cart stays above the fold.'
    : 'Product pages show "Arrives Thursday" under the price, and "Order within 3 h 12 min" below it while today\'s cut-off has not passed. Shoppers without a postcode see the date for the store\'s default region.';

export const heroBrief: Brief = brief({
  title: heroTitle,
  seen: heroIdea.seen,
  who: heroIdea.who,
  evidence: heroIdea.evidence,
  strength: "data and customer conversations",
  problem:
    "Shoppers cannot tell when an order would arrive, so they leave the product page to ask support or to compare with other stores.",
  belief:
    "showing the estimated delivery date, with the order cut-off time, next to Add to cart",
  result: "more shoppers adding the product to the cart on their first visit.",
  signal:
    "the add-to-cart rate on product pages rises by at least one percentage point.",
  risk: "that shoppers trust a delivery date more than the shipping range, even when the carrier's estimate can slip by a day.",
  appetite: "2 weeks",
  nonGoals:
    "No change to shipping prices.\nNo carrier choice on the product page.\nNo delivery date for marketplace sellers.",
  test: "Five-second test with 40 shoppers on two product pages, the current shipping range and the delivery date. It supports the assumption if at least 24 of 40 recall the date and say they would add the product without asking.",
  materials:
    "Two static product pages: the current shipping range, and the delivery date with the cut-off.\nScreener: bought online in the last month.\nOne question afterwards: when would this order arrive?",
  evidenceRead:
    "31 of 40 shoppers recalled the delivery date and 27 said they would add the product without asking. That supports the riskiest assumption; nobody mentioned distrust of the date.",
  divergence:
    "Maya and Leo both say build. Leo notes that carrier estimates for remote postcodes are less reliable.",
  decision: "build",
  rationale:
    "The date answers the question shoppers bring to support. Build it behind a flag and measure add-to-cart against the current page; remote postcodes keep the shipping range.",
  whatChanges: whatChanges(false),
  metric:
    "add-to-cart: the share of product page sessions that add the product to the cart. Confirmed when the treatment is at least one percentage point above control over the whole window.",
  guardrails:
    "page-errors: product page errors in each group; worse when higher.\napi-errors: the api service's error rate, the service guardrail; worse when higher.",
  rollback:
    "page-errors: turn the exposure off when the treatment's error rate passes 0.5%.\napi-errors: roll back when the service error rate passes 2%.",
  acceptance:
    "MUST show the delivery date under the price for an in-stock product.\nMUST show the cut-off only while today's cut-off has not passed.\nMUST NOT show a date for out-of-stock or marketplace products.\nMUST keep Add to cart above the fold on a 375 px wide screen.",
  irreversible:
    "None: the date is display only, and orders keep the carrier's own dates.",
  experiment:
    "Flag delivery-date in production: half of the product page sessions see the date (treatment) and half keep the shipping range (control).",
  approach:
    "1. api: a delivery-estimate endpoint that reads the carrier's estimate per postcode, cached for 30 minutes.\n2. web: the date line under the price, behind the delivery-date flag.\n3. Tests for each acceptance example, including a 375 px layout check.",
  services: "api, web",
  risks:
    "The carrier API is slow at peak hours: the page renders without the date when the estimate takes over 150 ms.",
  measured:
    "Two hours, 38,420 product page sessions. Add-to-cart: control 8.1%, treatment 9.4%. Page errors 0.21% and 0.22%.",
  ownReading:
    "The date moved shoppers to add to cart, and support says pre-purchase chats about delivery dropped this afternoon.",
  outcome: "confirmed",
  reading:
    "The treatment's add-to-cart rate was 1.3 points above control over the whole window, above the one point the spec declared, with page errors flat. The hypothesis is confirmed for in-stock products.",
  learned:
    "Keep the delivery date for every shopper and remove the shipping range from in-stock product pages.",
  nextBets:
    "Show the delivery date in the cart and at checkout.\nTry a date for marketplace sellers that share their carrier data.",
});

/** The approved rollout: what the Orchestrator launches once the change merges. */
export const heroRollout = {
  version: 1,
  area: "product-page",
  service: "web",
  environment: "production",
  flag: "delivery-date",
  experiment: {
    name: "delivery-date",
    variants: ["control", "treatment"],
    allocations: [50, 50],
    treatment: "treatment",
  },
  productMetric: {
    name: "add-to-cart",
    minimumSample: 5000,
    anomalyRules: ["sample-imbalance"],
  },
  protectionMetrics: [
    {
      name: "page-errors",
      worseWhen: "higher",
      absoluteLimit: 0.005,
      minimumSample: 1000,
      anomalyRules: ["sample-imbalance"],
    },
  ],
  minimumWindowMinutes: 120,
  checkEveryMinutes: 15,
  decisionCriteria:
    "Promote when add-to-cart in the treatment is at least one percentage point above control over the whole window and page errors stay below 0.5%.",
  irreversibleEffects: [],
} as const;

const mockupField: Field = {
  ...declared("mockup", "mockup", "Product page preview", true, false),
  value: "mockup.html",
};

export const mockupComponent = {
  description: "A static HTML preview of a version file.",
  value: "value",
  props: {
    label: { type: "string", required: true },
    value: { schema: { type: "string" } },
  },
};

/** The static preview of the product page; the revision puts the cut-off on the date's line. */
export function heroMockup(revised: boolean): string {
  const delivery = revised
    ? `<p class="date"><strong>Arrives Thursday</strong> · order within 3 h 12 min</p>`
    : `<p class="date"><strong>Arrives Thursday</strong></p>
<p class="cutoff">Order within 3 h 12 min</p>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Product page preview</title>
<style>
body { margin: 0; font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; background: #f4f4f5; color: #18181b; }
main { width: 760px; margin: 16px auto; background: #fff; border-radius: 12px; padding: 24px; box-sizing: border-box; display: flex; gap: 28px; }
.photo { flex: 0 0 300px; height: 340px; border-radius: 10px; background: linear-gradient(135deg, #fed7aa, #fb923c 55%, #c2410c); }
.info { flex: 1; }
.crumbs { margin: 0 0 8px; font-size: 13px; color: #71717a; }
h1 { margin: 0 0 6px; font-size: 26px; }
.price { margin: 0 0 14px; font-size: 22px; font-weight: 600; }
.date { margin: 0; font-size: 16px; color: #166534; }
.cutoff { margin: 4px 0 0; font-size: 14px; color: #3f3f46; }
.sizes { margin: 18px 0; display: flex; gap: 8px; }
.sizes span { border: 1px solid #d4d4d8; border-radius: 8px; padding: 8px 12px; font-size: 14px; }
.sizes span.on { border-color: #18181b; font-weight: 600; }
.cart { display: inline-block; background: #4f46e5; color: #fff; border-radius: 10px; padding: 14px 40px; font-weight: 600; font-size: 16px; }
.note { margin: 14px 0 0; font-size: 13px; color: #71717a; }
</style>
</head>
<body>
<main>
<div class="photo" role="img" aria-label="Trail Runner 2 in ember"></div>
<div class="info">
<p class="crumbs">Shoes / Running</p>
<h1>Trail Runner 2 · Ember</h1>
<p class="price">$89.00</p>
${delivery}
<div class="sizes"><span>8</span><span class="on">9</span><span>10</span><span>11</span></div>
<span class="cart">Add to cart</span>
<p class="note">Free returns within 30 days.</p>
</div>
</main>
</body>
</html>
`;
}

const specMarkdown = (values: Readonly<Record<string, Json>>) =>
  [
    `# ${heroTitle}`,
    ...Object.entries(values).map(
      ([name, value]) => `## ${name}\n\n${String(value)}`,
    ),
  ].join("\n\n");

/**
 * What the demo's AI writes for the hero: the brief's content, and for the
 * spec the preview, `spec.md` and `rollout.json`, revised after Leo's notes.
 */
export function heroWriter(
  fallback: Writer,
  hero: () => string | undefined,
): Writer {
  const base = writer((artifact) =>
    artifact === hero() ? heroBrief : undefined,
  );
  return (context) => {
    if (context.artifact.id !== hero()) return fallback(context);
    const written = base(context);
    const flowStep = `${context.run.flow.id}/${context.step.id}`;
    if (flowStep !== "change/spec") return written;
    const revised = context.number > 1;
    const values = {
      ...written.values,
      "what-changes": whatChanges(revised),
      "observation-window": "2 hours, checked every 15 minutes.",
    };
    return {
      values,
      added: [mockupField],
      fileContents: {
        "spec.md": specMarkdown(values),
        "rollout.json": `${JSON.stringify(heroRollout, null, 2)}\n`,
        "mockup.html": heroMockup(revised),
      },
    };
  };
}

/** Page errors per 15-minute window: treatment edges up mid-window, well under the limit. */
const pageErrors = {
  control: [0.0021, 0.0019, 0.0022, 0.002, 0.0021, 0.0023, 0.002, 0.0021],
  treatment: [0.0022, 0.0021, 0.0026, 0.0031, 0.0027, 0.0023, 0.0022, 0.0022],
};
const apiErrors = [
  0.0061, 0.0058, 0.0057, 0.0064, 0.006, 0.0059, 0.0056, 0.0058,
];
const sessions = [2312, 2398, 2441, 2405, 2367, 2420, 2452, 2445];

/**
 * Protection readings of check `check` (1 to 8), summarized over its own
 * 15-minute window as the metrics provider reports them.
 */
export function heroReadings(
  check: number,
  observedAt: string,
): LaunchView["readings"] {
  const index = Math.min(Math.max(check, 1), 8) - 1;
  const samples = sessions[index] ?? 2400;
  const group = (variant: "control" | "treatment") => ({
    metric: "page-errors",
    variant,
    minimumSample: 1000,
    anomalyRules: ["sample-imbalance"],
    worseWhen: "higher" as const,
    limit: 0.005,
    value: pageErrors[variant][index] ?? 0.002,
    sampleCount: variant === "treatment" ? samples - 8 * check : samples,
    observedAt,
    problem: null,
  });
  return [
    group("control"),
    group("treatment"),
    {
      metric: "api-errors",
      variant: null,
      minimumSample: 100,
      anomalyRules: [],
      worseWhen: "higher",
      limit: 0.02,
      value: apiErrors[index] ?? 0.006,
      sampleCount: samples * 4 + 310,
      observedAt,
      problem: null,
    },
  ];
}

/** The A/B comparison at the end of the window. */
export const heroComparison = {
  experiment: "delivery-date",
  metric: "add-to-cart",
  criteria: heroRollout.decisionCriteria,
  groups: [
    { variant: "control", value: 0.081, sampleCount: 19_240 },
    { variant: "treatment", value: 0.094, sampleCount: 19_180 },
  ],
  difference: 0.013,
} as const;

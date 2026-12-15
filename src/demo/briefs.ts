// What the demo's AI writes for each hypothesis, step by step: one brief per
// artifact, with every field the workspace's steps carry. Fictitious texts
// about Acme's online store.

export type Brief = Readonly<{
  title: string;
  seen: string;
  who: string;
  evidence: string;
  strength: string;
  problem: string;
  belief: string;
  result: string;
  signal: string;
  risk: string;
  appetite: string;
  nonGoals: string;
  test: string;
  materials: string;
  verdictLine: string;
  /** What the evidence said, in the decision step. */
  evidenceRead: string;
  divergence: string;
  decision: string;
  rationale: string;
  whatChanges: string;
  metric: string;
  guardrails: string;
  rollback: string;
  acceptance: string;
  irreversible: string;
  experiment: string;
  approach: string;
  services: string;
  risks: string;
  /** The learning flow: what the owner measured and wrote, and what AI read. */
  measured: string;
  ownReading: string;
  outcome: string;
  reading: string;
  learned: string;
  nextBets: string;
  /** A quick fix's plan, by field. */
  fixPlan: Readonly<Record<string, string>> | null;
}>;

export const brief = (
  b: Partial<Brief> & Pick<Brief, "title" | "seen">,
): Brief => ({
  who: "Shoppers who ordered in the last 90 days and the support team that answers them.",
  evidence:
    "Support tickets from the last month and notes from weekly support calls.",
  strength: "customer conversations",
  problem: b.seen,
  belief: `solving "${b.title.toLowerCase()}" cuts support tickets and makes shoppers trust the store more.`,
  result:
    "fewer support tickets and more shoppers coming back within the month.",
  signal: "support tickets on the topic drop 30% within 4 weeks.",
  risk: "that shoppers would rather find this in the store than ask support.",
  appetite: "2 weeks",
  nonGoals: "Changes to prices or promotions. Changes to the mobile apps.",
  test: "Clickable prototype shown to 8 shoppers in 20-minute calls; confirms if 6 of 8 find the information without help.",
  materials:
    "A 5-question script, a 3-screen prototype and an observation sheet.",
  verdictLine: "build",
  evidenceRead:
    "The test confirmed the assumption: 7 of 8 shoppers found the information without help.",
  divergence:
    "Both verdicts say build. Engineering asks to start with signed-in shoppers only.",
  decision: "build",
  rationale:
    "Both verdicts say build; it would change if a test with first-time shoppers showed they still ask support.",
  whatChanges: "Shoppers see in the store what they ask support for today.",
  metric:
    "Support tickets on the topic per active shopper; confirms with a 30% drop in 4 weeks.",
  guardrails: "API error rate below 0.5%. Checkout conversion does not drop.",
  rollback:
    "Errors above 1% for 30 minutes or checkout conversion down 2 points in a day.",
  acceptance:
    "MUST show the data with the time it was last updated. MUST NOT show data from another account.",
  irreversible:
    "None: the change sits behind a feature flag. Engineering turns the flag off.",
  experiment:
    "Feature flag for 20% of signed-in shoppers, assigned by account.",
  approach:
    "A new endpoint in the api, a new section in the web app behind the flag, no change to the data model.",
  services: "api, web",
  risks:
    "A slow sync can show stale data; the page shows when it was last updated.",
  measured:
    "The primary metric passed the threshold within the window. Guardrails held.",
  ownReading: "Passed the threshold; worth keeping.",
  outcome: "confirmed",
  reading:
    "The primary metric passed the threshold within the window, and the guardrails held.",
  learned: "The change stays on for every shopper.",
  nextBets: "Test the same idea with another audience.",
  fixPlan: null,
  ...b,
});

const cartFix: Readonly<Record<string, string>> = {
  cause:
    "The cart merge runs twice when the sign-in and the session refresh arrive together, so the guest cart is added on top of itself.",
  fix: "Merge carts by (cart, product, variant) and make the merge idempotent.",
  metric:
    "Carts with doubled quantities after sign-in; back to zero within 3 days.",
  rollback:
    "Revert the api deploy; a cleanup script restores quantities from the cart log.",
  services: "api",
  "risk-flags":
    "Touches checkout totals: compare cart totals before and after on 20 accounts.",
};

/** The read-only values AI writes for a step, from the artifact's brief. */
export function contentFor(
  flow: string,
  step: string,
  b: Brief,
): Readonly<Record<string, string>> {
  switch (`${flow}/${step}`) {
    case "idea/frame":
      return {
        problem: b.problem,
        who: b.who,
        evidence: b.evidence,
        "we-believe": b.belief,
        "will-result-in": b.result,
        "we-will-know-when": b.signal,
        "riskiest-assumption": b.risk,
        appetite: b.appetite,
        "non-goals": b.nonGoals,
      };
    case "bet/evidence":
      return {
        "riskiest-assumption": b.risk,
        "cheapest-test": b.test,
        materials: b.materials,
      };
    case "bet/decision":
      return {
        "evidence-vs-hypothesis": b.evidenceRead,
        divergence: b.divergence,
        decision: b.decision,
        rationale: b.rationale,
      };
    case "change/spec":
      return {
        "what-changes": b.whatChanges,
        "primary-metric": b.metric,
        guardrails: b.guardrails,
        "rollback-threshold": b.rollback,
        "observation-window": "30 days",
        "acceptance-examples": b.acceptance,
        "non-goals": b.nonGoals,
        "irreversible-effects": b.irreversible,
        experiment: b.experiment,
      };
    case "change/plan":
      return {
        approach: b.approach,
        services: b.services,
        "risk-flags": b.risks,
      };
    case "fix/plan":
      return b.fixPlan ?? cartFix;
    case "learning/read":
      return {
        outcome: b.outcome,
        reading: b.reading,
        "what-changes": b.learned,
        "next-bets": b.nextBets,
      };
    default:
      return {};
  }
}

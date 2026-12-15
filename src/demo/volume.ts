// High volume: 24 more hypotheses on top of the hand-written ones, so the
// demo has about 40 spread over the states, ten waiting for leo and six for
// someone else, created over the last ten weeks. Generated the same way every
// time from the rows below: no randomness, only the row's index.
import type { ArtifactExtras } from "../domain/extras.ts";
import { known, missing } from "../domain/extras.ts";
import { type Brief, brief } from "./briefs.ts";
import {
  artifactId,
  builders,
  day,
  engineeringPerson,
  executionRunId,
} from "./build.ts";
import { pr, scripts } from "./executions.ts";
import { extras, pullDetail, pulls, rollout, services } from "./extras.ts";
import type { DemoArtifact, LaterEvent, SeedEvent } from "./world.ts";

type Variant =
  | "verdict-mine"
  | "verdict-other"
  | "register-mine"
  | "start-other"
  | "spec-mine"
  | "spec-other"
  | "validation-stopped"
  | "observing"
  | "observing-read"
  | "confirmed"
  | "refuted"
  | "inconclusive"
  | "stop";

type Row = Readonly<{
  variant: Variant;
  problem: string;
  hypothesis: string;
  owner: string;
  created: string;
  closed?: string;
  /** Days the open item has been waiting. */
  waits?: number;
}>;

const rows: readonly Row[] = [
  {
    variant: "verdict-mine",
    problem: "Shoppers cannot see the delivery cost before checkout",
    hypothesis:
      "Showing the delivery cost on the product page cuts abandoned carts.",
    owner: "maya",
    created: "2026-11-30",
    waits: 4,
  },
  {
    variant: "verdict-other",
    problem: "Shoppers return items that looked different in the photos",
    hypothesis: "Customer photos in reviews lower returns.",
    owner: "maya",
    created: "2026-11-26",
    waits: 9,
  },
  {
    variant: "register-mine",
    problem: "Small add-ons do not seem worth the shipping",
    hypothesis: "Suggesting add-ons that ship free raises the average order.",
    owner: "maya",
    created: "2026-12-07",
    waits: 2,
  },
  {
    variant: "verdict-other",
    problem: "Shoppers cannot find their past orders",
    hypothesis: "An order history in the account menu cuts support tickets.",
    owner: "sam",
    created: "2026-11-21",
    waits: 12,
  },
  {
    variant: "start-other",
    problem: "Promo codes fail without saying why",
    hypothesis: "Saying why a code failed cuts abandoned checkouts.",
    owner: "maya",
    created: "2026-11-14",
    waits: 5,
  },
  {
    variant: "start-other",
    problem: "Households share one account to see their orders",
    hypothesis: "Shared household lists raise orders per household.",
    owner: "maya",
    created: "2026-11-18",
    waits: 6,
  },
  {
    variant: "spec-mine",
    problem: "Shoppers cannot change their email in the account",
    hypothesis: "Changing the email in the account cuts support tickets.",
    owner: "sam",
    created: "2026-11-10",
    waits: 5,
  },
  {
    variant: "spec-other",
    problem: "Recommendations show up without saying why",
    hypothesis: "A one-line reason raises clicks on recommendations.",
    owner: "maya",
    created: "2026-11-12",
    waits: 3,
  },
  {
    variant: "validation-stopped",
    problem: "Returns stall on the photo of the item",
    hypothesis: "Accepting photos from the gallery raises finished returns.",
    owner: "leo",
    created: "2026-11-05",
    waits: 8,
  },
  {
    variant: "observing-read",
    problem: "Shoppers do not know when a sale ends",
    hypothesis: "A countdown on sale items raises sale orders.",
    owner: "maya",
    created: "2026-10-20",
    waits: 1,
  },
  {
    variant: "observing-read",
    problem: "Small carts get no recommendations",
    hypothesis: "Recommendations from $10 raise small orders.",
    owner: "maya",
    created: "2026-10-15",
    waits: 2,
  },
  {
    variant: "observing-read",
    problem: "Shoppers do not understand the delivery options",
    hypothesis: "A delivery date next to each option raises express orders.",
    owner: "sam",
    created: "2026-10-22",
    waits: 3,
  },
  {
    variant: "confirmed",
    problem: "Shoppers cannot tell if a price is good",
    hypothesis: "Showing the price history raises orders on discounted items.",
    owner: "leo",
    created: "2026-09-02",
    closed: "2026-10-28",
  },
  {
    variant: "confirmed",
    problem: "Shoppers do not trust reviews without context",
    hypothesis: "A verified purchase badge raises orders from product pages.",
    owner: "maya",
    created: "2026-09-20",
    closed: "2026-11-12",
  },
  {
    variant: "confirmed",
    problem: "Shoppers forget items left in the cart",
    hypothesis: "A cart reminder the next day recovers abandoned carts.",
    owner: "maya",
    created: "2026-10-10",
    closed: "2026-12-04",
  },
  {
    variant: "refuted",
    problem: "Shoppers want to chat with support",
    hypothesis: "A chat in the store raises satisfaction with support.",
    owner: "sam",
    created: "2026-08-25",
    closed: "2026-09-30",
  },
  {
    variant: "refuted",
    problem: "Best-seller lists get clicks but not orders",
    hypothesis: "A best-seller ranking raises orders from category pages.",
    owner: "maya",
    created: "2026-09-10",
    closed: "2026-11-05",
  },
  {
    variant: "refuted",
    problem: "Shoppers do not read the monthly newsletter",
    hypothesis: "A newsletter page in the store raises newsletter reads.",
    owner: "maya",
    created: "2026-10-01",
    closed: "2026-11-26",
  },
  {
    variant: "inconclusive",
    problem: "Shoppers distrust automatic recommendations",
    hypothesis: "Showing who picked a recommendation raises clicks on it.",
    owner: "leo",
    created: "2026-09-15",
    closed: "2026-10-20",
  },
  {
    variant: "inconclusive",
    problem: "Sign-up takes too long",
    hypothesis: "Skipping the preferences screen raises finished sign-ups.",
    owner: "sam",
    created: "2026-10-05",
    closed: "2026-12-01",
  },
  {
    variant: "stop",
    problem: "Shoppers ask for products from other sellers",
    hypothesis:
      "Opening the store to other sellers raises orders from young shoppers.",
    owner: "maya",
    created: "2026-09-05",
    closed: "2026-09-22",
  },
  {
    variant: "stop",
    problem: "Shoppers ask to pay later with store credit",
    hypothesis: "Store credit makes shoppers stay with us longer.",
    owner: "maya",
    created: "2026-10-08",
    closed: "2026-10-30",
  },
  {
    variant: "stop",
    problem: "Shoppers lose the habit of ordering",
    hypothesis: "Badges for monthly orders raise repeat orders.",
    owner: "sam",
    created: "2026-11-02",
    closed: "2026-11-20",
  },
  {
    variant: "stop",
    problem: "Shoppers want to copy someone else's wishlist",
    hypothesis: "Copying a curated wishlist raises first orders.",
    owner: "leo",
    created: "2026-11-11",
    closed: "2026-12-03",
  },
];

/** The "today" the rows' dates are counted from. */
const today = Date.UTC(2026, 11, 9);

/** Days before today, with what is older than 30 days squeezed so that everything fits in ten weeks. */
const daysAgo = (iso: string) => {
  const d = Math.round((today - Date.parse(`${iso}T00:00:00Z`)) / 86_400_000);
  return d <= 30 ? d : Math.round(30 + ((d - 30) * 40) / 81);
};

const first = 101;

export const volumeIds: readonly string[] = rows.map((_, i) =>
  artifactId(first + i),
);

const sources = [
  "Usage data",
  "Interviews",
  "Prototype test",
  "Support tickets",
];
const samples = [
  [96, 120],
  [7, 10],
  [9, 12],
  [210, 300],
] as const;

const name = (person: string) =>
  person.charAt(0).toUpperCase() + person.slice(1);

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);

const stopped = (v: Variant) => v === "stop";

function briefOfRow(row: Row, i: number): Brief {
  const sample = samples[i % 4] ?? samples[0];
  const total = sample[1];
  const observed = stopped(row.variant) ? Math.round(total * 0.2) : sample[0];
  const amount = `${total} ${i % 4 === 3 ? "tickets" : "shoppers"}`;
  const outcome =
    row.variant === "confirmed"
      ? "confirmed"
      : row.variant === "refuted"
        ? "refuted"
        : "inconclusive";
  return brief({
    title: row.problem,
    seen: `${row.problem}.`,
    problem: `${12 + ((i * 7) % 40)}% of shoppers mention this to support.`,
    who: "Acme shoppers.",
    evidence: `${sources[i % 4]}: ${amount}.`,
    belief: lower(row.hypothesis),
    signal: "behavior changes in the group that got it.",
    test: `${sources[i % 4]} with ${amount}; confirms if more than half change their behavior.`,
    verdictLine: stopped(row.variant) ? "stop" : "build",
    evidenceRead: stopped(row.variant)
      ? `${amount}: only ${observed} changed their behavior. The result did not support the hypothesis.`
      : `${amount}: ${observed} changed their behavior. The result supported the hypothesis.`,
    divergence: "Both verdicts agree.",
    decision: stopped(row.variant) ? "stop" : "build",
    rationale: stopped(row.variant)
      ? "The test did not support the hypothesis; we stopped before any code."
      : "The test supported the hypothesis.",
    whatChanges: row.hypothesis,
    metric: "Shoppers who change their behavior: from 30% to 40%.",
    guardrails: "Complaints to support: at most 5 a week.",
    rollback: "Roll back if the metric falls below where it started.",
    acceptance: "The common cases and the edge cases the team listed.",
    nonGoals: "Nothing beyond the scope.",
    outcome,
    measured:
      row.variant === "confirmed"
        ? "From 30% to 42% within the window."
        : row.variant === "refuted"
          ? "Stayed at 30% within the window."
          : "From 30% to 33%, with the signal missing for two days.",
    ownReading:
      row.variant === "confirmed"
        ? "Passed the goal."
        : row.variant === "refuted"
          ? "Nothing changed."
          : "The signal was missing.",
    reading:
      row.variant === "confirmed"
        ? "Behavior changed beyond the goal and held."
        : row.variant === "refuted"
          ? "Behavior did not change; the hypothesis did not hold."
          : "The signal was missing for part of the window; we cannot conclude.",
    nextBets: "Test with another audience.",
  });
}

export const volumeBriefs: Readonly<Record<string, Brief>> = Object.fromEntries(
  rows.map((row, i) => [artifactId(first + i), briefOfRow(row, i)]),
);

export type VolumeWorld = Readonly<{
  artifacts: readonly DemoArtifact[];
  events: readonly SeedEvent[];
  later: readonly LaterEvent[];
  extras: Readonly<Record<string, ArtifactExtras>>;
}>;

export function volumeWorld(baseMs: number): VolumeWorld {
  const b = builders(
    baseMs,
    (a) => volumeBriefs[a] ?? brief({ title: "New idea", seen: "" }),
  );
  const s = scripts(baseMs);
  const { version, step, run } = b;
  const artifacts: DemoArtifact[] = [];
  const table: Record<string, ArtifactExtras> = {};

  rows.forEach((row, i) => {
    const n = first + i;
    const a = artifactId(n);
    const owner = row.owner;
    const created = daysAgo(row.created);
    const closed = row.closed === undefined ? 0 : daysAgo(row.closed);
    const span = created - closed;
    /** Minutes ago at a fraction of the way from creation to the close (or now). */
    const t = (fraction: number) =>
      Math.round((created - fraction * span) * day);
    const waits = (row.waits ?? 1) * day;
    const partner = engineeringPerson(owner) === owner ? "maya" : "sam";
    const verdicts = [
      {
        person: owner,
        observed: `${sources[i % 4]}: the result ${stopped(row.variant) ? "did not support" : "supported"} the hypothesis.`,
      },
      { person: partner, observed: "I agree with the reading of the test." },
    ];
    const sample = samples[i % 4] ?? samples[0];
    const test = known({
      measures: "changed their behavior in the test",
      expected: Math.ceil(sample[1] / 2),
      observed: stopped(row.variant) ? Math.round(sample[1] * 0.2) : sample[0],
      total: sample[1],
    });
    const pull = pr("api", "acme-example/api", 50 + i);
    const slug = `vol-${i + 1}`;
    const health = known([
      {
        name: "API p95",
        unit: " ms",
        source: "production, before and after the rollout",
        before: [300 + i, 310 + i, 305 + i, 298 + i, 312 + i, 306 + i],
        after: [308 + i, 315 + i, 311 + i, 304 + i, 318 + i, 309 + i],
        limit: 800,
        limitText: "service limit: 800 ms",
      },
      {
        name: "5xx rate",
        unit: "%",
        source: "production",
        before: [0.1, 0.12, 0.11, 0.1, 0.12, 0.11],
        after: [0.11, 0.1, 0.12, 0.11, 0.1, 0.12],
        limit: 1,
        limitText: "service limit: 1%",
      },
    ]);
    const merged = pulls([
      [
        pull,
        pullDetail(`quatilo/${slug}-r1`, "merged", {
          checks: [
            { name: "lint", result: "passed", took: "1 min" },
            { name: "unit tests", result: "passed", took: "7 min" },
            { name: "image", result: "passed", took: "4 min" },
          ],
          diff: [180 + i * 11, 20 + i, 4 + (i % 9)],
          review: null,
        }),
      ],
    ]);
    const signalOf = (series: readonly (number | null)[], window: number) =>
      known({
        metric: "Shoppers who change their behavior",
        unit: "%",
        before: 30,
        goal: 40,
        series,
        window,
        decides:
          row.variant === "observing" || row.variant === "observing-read"
            ? `${name(owner)} decides on day 14 · goal ≥ 40%`
            : null,
      });
    const idea = () => b.ideaDone(n, owner, t(0));
    const bet = (end: number) =>
      b.betDone(n, t(0.1), {
        end,
        verdict: stopped(row.variant) ? "stop" : "build",
        verdicts,
      });
    const runs: DemoArtifact["runs"] = [];

    switch (row.variant) {
      case "register-mine":
        runs.push(
          run(n, 1, "idea", owner, waits, null, [
            step("register", "open", [
              version(a, "idea", "register", 1, {
                ai: false,
                inputs: [
                  { person: owner, field: "title", value: row.problem },
                  { person: owner, field: "seen", value: `${row.problem}.` },
                  { person: "maya", field: "seen", value: row.hypothesis },
                ],
              }),
            ]),
          ]),
        );
        table[a] = extras({});
        break;
      case "verdict-mine":
      case "verdict-other": {
        const mine = row.variant === "verdict-mine";
        const voter = mine ? owner : "leo";
        runs.push(
          idea(),
          run(n, 2, "bet", owner, waits + 60, null, [
            step("evidence", "open", [
              version(a, "bet", "evidence", 1, {
                inputs: [
                  {
                    person: voter,
                    field: "observed",
                    value: verdicts[0]?.observed ?? "",
                  },
                  { person: voter, field: "verdict", value: "build" },
                ],
                reactions: [
                  {
                    person: voter,
                    minutes: waits - 60,
                    snapshot: { verdict: "build" },
                  },
                ],
              }),
            ]),
          ]),
        );
        table[a] = extras({
          decision: missing(
            mine
              ? "Waiting for Leo's verdict."
              : `Waiting for ${name(owner)}'s verdict.`,
          ),
          test,
        });
        break;
      }
      case "start-other":
        runs.push(idea(), bet(waits));
        table[a] = extras({ decision: known("build"), test });
        break;
      case "spec-mine":
      case "spec-other":
        runs.push(
          idea(),
          bet(t(0.5)),
          run(n, 3, "change", owner, waits + 60, null, [
            step("spec", "open", [
              version(a, "change", "spec", 1, {
                reactions: [
                  {
                    person: row.variant === "spec-mine" ? "sam" : "leo",
                    minutes: waits - 60,
                  },
                ],
              }),
            ]),
          ]),
        );
        table[a] = extras({
          decision: known("build"),
          test,
          service: known(services.api),
        });
        break;
      case "validation-stopped":
        runs.push(
          idea(),
          bet(t(0.4)),
          b.changeDone(n, t(0.5), { end: t(0.6), owner }),
        );
        s.limited(a, executionRunId(n + 100), waits + 120, pull);
        table[a] = extras({
          decision: known("build"),
          test,
          acceptance: known({ passing: 7, total: 8 }),
          rollout: missing(
            "Validation stopped at its limit; nothing reached the rollout.",
          ),
          service: known(services.api),
          metrics: health,
          pulls: pulls([
            [
              pull,
              pullDetail(`quatilo/${slug}-r1`, "open", {
                checks: [
                  { name: "lint", result: "passed", took: "1 min" },
                  { name: "unit tests", result: "passed", took: "7 min" },
                  {
                    name: "e2e: edge case",
                    result: "failed",
                    took: "9 min",
                  },
                ],
                diff: [240 + i * 9, 31, 8],
                review: "Touches personal data: engineering review required.",
              }),
            ],
          ]),
        });
        break;
      case "observing":
      case "observing-read":
        runs.push(
          idea(),
          bet(t(0.25)),
          b.changeDone(n, t(0.3), { end: t(0.4), owner }),
        );
        if (row.variant === "observing-read")
          runs.push(
            run(n, 4, "learning", owner, waits, null, [
              step("read", "open", [
                version(a, "learning", "read", 1, { ai: false, values: {} }),
              ]),
            ]),
          );
        s.integrated(a, executionRunId(n + 100), t(0.45), [pull]);
        table[a] = extras({
          decision: known("build"),
          test,
          acceptance: known({ passing: 8, total: 8 }),
          rollout: known(rollout(2, "Acme shoppers")),
          signal: signalOf([30, 31, 33, 34, 36, 37], 14),
          service: known(services.api),
          metrics: health,
          pulls: merged,
        });
        break;
      case "confirmed":
      case "refuted":
      case "inconclusive":
        runs.push(
          idea(),
          bet(t(0.25)),
          b.changeDone(n, t(0.3), { end: t(0.4), owner }),
          b.learningDone(n, owner, t(0.85), t(1)),
        );
        s.integrated(a, executionRunId(n + 100), t(0.45), [pull]);
        table[a] = extras({
          decision: known("build"),
          outcome: known(row.variant),
          test,
          acceptance: known({ passing: 8, total: 8 }),
          rollout: known(rollout(3, "Acme shoppers", ["10%", "50%", "100%"])),
          signal: signalOf(
            row.variant === "confirmed"
              ? [30, 33, 36, 39, 41, 42]
              : row.variant === "refuted"
                ? [30, 30, 31, 30, 29, 30]
                : [30, 31, null, null, 32, 33],
            6,
          ),
          service: known(services.api),
          metrics: health,
          pulls: merged,
        });
        break;
      case "stop":
        runs.push(idea(), bet(t(1)));
        table[a] = extras({
          decision: known("stop"),
          outcome: missing(
            "Stopped at the decision: there was no result to read.",
          ),
          test,
          rollout: missing("Stopped before any code."),
          signal: missing("Stopped before any code."),
          pulls: missing("Stopped before any code."),
        });
        break;
    }
    artifacts.push({
      id: a,
      createdBy: owner,
      createdAt: b.at(row.variant === "register-mine" ? waits : t(0)),
      runs,
    });
  });
  return { artifacts, events: s.events, later: s.later, extras: table };
}

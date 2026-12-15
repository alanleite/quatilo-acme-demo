// What the demo knows beyond Studio's API, per artifact (src/domain/extras.ts):
// decisions and outcomes as choices, test and acceptance numbers, rollout,
// production signal, the service and its metrics, pull request details and
// the model of each execution step. Fictitious values about Acme's online
// store. Where a value makes no sense yet, it stays missing with a short
// reason.
import {
  type AcceptanceScore,
  type ArtifactExtras,
  type ExtrasSource,
  known,
  missing,
  type PullDetail,
  pullKey,
  type Rollout,
  type Service,
  type ServiceMetric,
  type Signal,
  type TestScore,
  type VolumeSwitch,
} from "../domain/extras.ts";
import { artifactIds as ids } from "./data.ts";
import { demoPulls, type Pull } from "./executions.ts";

/** The model each step of the `implement` execution runs on (workspace config). */
export const models = {
  implement: "acme-ai/assistant",
  validate: "acme-ai/assistant",
} as const;

/** Nothing decided or measured yet: what a hypothesis has before its decision. */
export const fresh: ArtifactExtras = {
  decision: missing("No decision yet."),
  outcome: missing("No reading of the result yet."),
  test: missing("The test has not run yet."),
  acceptance: missing("The execution has not validated yet."),
  rollout: missing("It has not reached the rollout yet."),
  signal: missing("The signal starts in production."),
  service: missing("The plan has not named the service yet."),
  metrics: missing("No metrics before the execution."),
  pulls: missing("No pull requests yet."),
  models: known(models),
};

export const extras = (o: Partial<ArtifactExtras>): ArtifactExtras => ({
  ...fresh,
  ...o,
});

export const services = {
  api: {
    name: "api",
    repository: "acme-example/api",
    metrics: ["API p95", "5xx rate"],
  },
  web: {
    name: "web",
    repository: "acme-example/web",
    metrics: ["errors per session", "page load time"],
  },
} as const satisfies Readonly<Record<string, Service>>;

const steps = (now: number, names: readonly string[]) =>
  names.map((name, i) => ({
    name,
    mark:
      i < now
        ? ("done" as const)
        : i === now
          ? ("now" as const)
          : ("next" as const),
  }));

const ladder = ["staging", "production 10%", "50%", "100%"];

/** Where the change runs: `now` is the index in staging, 10%, 50%, 100%; past the end means everyone. */
export const rollout = (
  now: number,
  audience: string | null,
  names: readonly string[] = ladder,
): Rollout => ({
  current:
    now >= names.length
      ? "production 100%"
      : now === 0
        ? (names[0] ?? "staging")
        : `production ${(names[now] ?? "").replace("production ", "")}`,
  audience,
  steps: steps(now, names),
  inProduction: now >= 1,
});

const checks = (
  list: readonly (readonly [string, "passed" | "failed" | "running", string])[],
) => list.map(([name, result, took]) => ({ name, result, took }));

export const pullDetail = (
  branch: string,
  state: PullDetail["state"],
  o: Readonly<{
    checks: PullDetail["checks"];
    diff: readonly [number, number, number];
    review: string | null;
  }>,
): PullDetail => ({
  branch,
  state,
  checks: o.checks,
  diff: { added: o.diff[0], removed: o.diff[1], files: o.diff[2] },
  review:
    o.review === null
      ? {
          requested: false,
          text: "The plan flagged no risk (payments, personal data, sign-in).",
        }
      : { requested: true, text: o.review },
});

export const pulls = (
  entries: readonly (readonly [Pull, PullDetail])[],
): ArtifactExtras["pulls"] =>
  known(
    Object.fromEntries(
      entries.map(([p, detail]) => [pullKey(p.repository, p.number), detail]),
    ),
  );

const test = (
  measures: string,
  expected: number,
  observed: number,
  total: number,
): ArtifactExtras["test"] =>
  known<TestScore>({ measures, expected, observed, total });

const acceptance = (
  passing: number,
  total: number,
): ArtifactExtras["acceptance"] => known<AcceptanceScore>({ passing, total });

const signal = (s: Signal): ArtifactExtras["signal"] => known(s);

const metrics = (list: readonly ServiceMetric[]): ArtifactExtras["metrics"] =>
  known(list);

const build = known("build" as const);
const p = demoPulls;

/** The hand-written artifacts' extras, by artifact id. */
export const demoExtrasTable: Readonly<Record<string, ArtifactExtras>> = {
  [ids.sizeGuide]: fresh,
  [ids.backInStock]: fresh,
  [ids.giftWrap]: fresh,
  [ids.offerTiming]: extras({
    test: missing("AI is still preparing the test."),
  }),
  [ids.deliveryTracking]: extras({
    decision: missing("Waiting for Leo's verdict."),
    test: test("read the delivery estimate without help", 6, 7, 8),
  }),
  [ids.installments]: extras({
    decision: build,
    test: test("finished the purchase", 6, 8, 10),
    service: known(services.api),
  }),
  [ids.guestCheckout]: extras({
    decision: build,
    test: test("paid as guests", 4, 5, 6),
    service: known(services.web),
  }),
  [ids.addressAutocomplete]: extras({
    decision: build,
    test: test("finished the address in under 30 seconds", 14, 17, 20),
    service: known(services.web),
  }),
  [ids.typoSearch]: extras({
    decision: build,
    test: test("zero-result searches with a typo", 200, 256, 640),
    acceptance: acceptance(10, 12),
    rollout: known(rollout(0, "Every shopper who searches")),
    signal: missing(
      "The signal starts in production; the change is in staging.",
    ),
    service: known(services.api),
    metrics: metrics([
      {
        name: "Search p95 (GET /v1/search)",
        unit: " ms",
        source: "production today × staging with the change",
        before: [210, 198, 225, 204, 215, 201],
        after: [232, 241, 228, 236],
        limit: 400,
        limitText: "service limit: 400 ms",
      },
      {
        name: "Corrections undone",
        unit: "%",
        source: "staging, replayed searches",
        before: [null, null, null, null, null, null],
        after: [3.1, 2.4, 2.8, 2.2],
        limit: 5,
        limitText: "spec guardrail: at most 5%; roll back above it",
      },
    ]),
    pulls: pulls([
      [
        p.search,
        pullDetail("quatilo/typo-tolerant-search-r1", "open", {
          checks: checks([
            ["lint", "passed", "1 min"],
            ["unit tests (412)", "passed", "6 min"],
            ["search e2e", "failed", "9 min"],
            ["image", "passed", "4 min"],
          ]),
          diff: [842, 37, 14],
          review: null,
        }),
      ],
    ]),
  }),
  [ids.invoices]: extras({
    decision: build,
    test: test("invoice requests from business customers", 600, 840, 1200),
    acceptance: acceptance(11, 12),
    rollout: missing(
      "Validation stopped at its limit; nothing reached the rollout.",
    ),
    service: known(services.api),
    metrics: metrics([
      {
        name: "Invoice p95 (GET /v1/orders/{id}/invoice)",
        unit: " ms",
        source: "staging with the change",
        before: [null, null, null, null, null, null],
        after: [1240, 1180, 1310, 1205],
        limit: 2000,
        limitText: "service limit: 2 s",
      },
      {
        name: "5xx rate",
        unit: "%",
        source: "staging",
        before: [0.1, 0.12, 0.1, 0.11, 0.1, 0.12],
        after: [0.12, 0.1, 0.11, 0.13],
        limit: 1,
        limitText: "service limit: 1%",
      },
    ]),
    pulls: pulls([
      [
        p.invoices,
        pullDetail("quatilo/downloadable-invoices-r1", "open", {
          checks: checks([
            ["lint", "passed", "1 min"],
            ["unit tests (1,180)", "passed", "8 min"],
            ["invoice e2e: orders with partial refunds", "failed", "11 min"],
            ["image", "passed", "4 min"],
          ]),
          diff: [1126, 88, 22],
          review:
            "Shows billing data: engineering review required, not done yet.",
        }),
      ],
    ]),
  }),
  [ids.pointsBalance]: extras({
    decision: build,
    test: test("said their balance without help", 6, 8, 10),
    service: known(services.api),
    pulls: known({}),
  }),
  [ids.orderExport]: extras({
    decision: build,
    service: known(services.api),
    pulls: pulls([
      [
        p.exportApi,
        pullDetail("quatilo/export-orders-api", "merged", {
          checks: checks([["CSV contract", "passed", "2 min"]]),
          diff: [61, 3, 4],
          review: null,
        }),
      ],
      [
        p.exportWeb,
        pullDetail("quatilo/export-orders-web", "open", {
          checks: checks([["export orders", "passed", "3 min"]]),
          diff: [44, 6, 3],
          review: null,
        }),
      ],
    ]),
  }),
  [ids.editOrder]: extras({
    decision: build,
    test: test("changed their order without help", 6, 7, 10),
    acceptance: missing("The execution stopped before validation."),
    rollout: missing("The execution stopped before the rollout."),
    service: known(services.api),
    pulls: known({}),
  }),
  [ids.onePageCheckout]: extras({
    decision: build,
    test: test("finished checkout on their own", 12, 16, 20),
    acceptance: acceptance(12, 12),
    rollout: known(rollout(2, "New checkout sessions")),
    signal: signal({
      metric: "Checkouts finished in the same session",
      unit: "%",
      before: 38,
      goal: 55,
      series: [38, 41, 44, 47, 46, 49, 50, 51, 51],
      window: 14,
      decides: "Leo decides on day 14 · goal ≥ 55%",
      guardrail: {
        name: "Failed payments",
        value: 0.4,
        limit: 2,
        unit: "%",
      },
    }),
    service: known(services.web),
    metrics: metrics([
      {
        name: "Checkout p95 (POST /v1/checkout)",
        unit: " ms",
        source: "production, before and after the rollout",
        before: [420, 410, 435, 428, 415, 422],
        after: [438, 445, 431, 440, 436, 442],
        limit: 800,
        limitText: "service limit: 800 ms",
      },
      {
        name: "Failed payments",
        unit: "%",
        source: "production",
        before: [0.3, 0.4, 0.3, 0.35, 0.3, 0.4],
        after: [0.4, 0.45, 0.38, 0.42, 0.4, 0.4],
        limit: 2,
        limitText: "spec guardrail: roll back above 2%",
      },
      {
        name: "5xx rate",
        unit: "%",
        source: "production",
        before: [0.12, 0.1, 0.14, 0.11, 0.12, 0.1],
        after: [0.11, 0.13, 0.12, 0.1, 0.12, 0.11],
        limit: 1,
        limitText: "service limit: 1%",
      },
    ]),
    pulls: pulls([
      [
        p.checkoutApi,
        pullDetail("quatilo/one-page-checkout-r2", "merged", {
          checks: checks([
            ["lint", "passed", "1 min"],
            ["unit tests (1,204)", "passed", "8 min"],
            ["checkout e2e", "passed", "12 min"],
            ["image", "passed", "4 min"],
          ]),
          diff: [1310, 214, 31],
          review: "Touches payments: Sam approved.",
        }),
      ],
      [
        p.checkoutWeb,
        pullDetail("quatilo/one-page-checkout-r2", "merged", {
          checks: checks([
            ["type check", "passed", "2 min"],
            ["component tests (96)", "passed", "5 min"],
          ]),
          diff: [688, 92, 18],
          review: "Touches payments: Sam approved.",
        }),
      ],
    ]),
  }),
  [ids.freeShippingBar]: extras({
    decision: build,
    outcome: known("confirmed"),
    test: test("did not know the free shipping threshold", 5, 7, 10),
    acceptance: acceptance(9, 9),
    rollout: known(
      rollout(3, "Every shopper with a cart", ["10%", "50%", "100%"]),
    ),
    signal: signal({
      metric: "Orders above the free shipping threshold",
      unit: "%",
      before: 18,
      goal: 25,
      series: [18, 19, 21, 23, 24, 26, 27, 28, 29],
      window: 9,
      decides: "Maya decided at the end of the window",
    }),
    service: known(services.web),
    metrics: metrics([
      {
        name: "Cart p95 (GET /v1/cart)",
        unit: " ms",
        source: "production, before and after the rollout",
        before: [310, 305, 320, 315, 300, 312],
        after: [318, 322, 315, 320, 317, 319],
        limit: 600,
        limitText: "service limit: 600 ms",
      },
      {
        name: "5xx rate",
        unit: "%",
        source: "production",
        before: [0.1, 0.11, 0.12, 0.1, 0.1, 0.11],
        after: [0.1, 0.12, 0.11, 0.1, 0.11, 0.1],
        limit: 1,
        limitText: "service limit: 1%",
      },
    ]),
    pulls: pulls([
      [
        p.shippingApi,
        pullDetail("quatilo/free-shipping-bar-r1", "merged", {
          checks: checks([
            ["lint", "passed", "1 min"],
            ["unit tests (1,090)", "passed", "7 min"],
            ["image", "passed", "4 min"],
          ]),
          diff: [412, 30, 9],
          review: null,
        }),
      ],
      [
        p.shippingWeb,
        pullDetail("quatilo/free-shipping-bar-r1", "merged", {
          checks: checks([
            ["type check", "passed", "2 min"],
            ["component tests (88)", "passed", "5 min"],
          ]),
          diff: [356, 12, 7],
          review: null,
        }),
      ],
    ]),
  }),
  [ids.reorderReminder]: extras({
    decision: build,
    outcome: known("inconclusive"),
    test: missing(
      "The evidence was the order history, with no test and no expected number.",
    ),
    acceptance: acceptance(6, 6),
    rollout: known(
      rollout(1, "Shoppers with a repeat everyday item", ["100%"]),
    ),
    signal: signal({
      metric: "Shoppers who reorder every month",
      unit: "%",
      before: 41,
      goal: 48,
      series: [41, 42, null, null, null, 42, 43, 43, 44],
      window: 9,
      decides: "Maya decided at the end of the window",
    }),
    service: known(services.api),
    metrics: metrics([
      {
        name: "Push send p95",
        unit: " s",
        source: "production",
        before: [1.2, 1.1, 1.3, 1.2, 1.2, 1.1],
        after: [1.3, 1.2, 1.3, 1.4, 1.2, 1.3],
        limit: 5,
        limitText: "service limit: 5 s",
      },
      {
        name: "Push unsubscribes",
        unit: "%",
        source: "production",
        before: [0.2, 0.2, 0.3, 0.2, 0.2, 0.3],
        after: [0.4, 0.5, 0.4, 0.3, 0.4, 0.4],
        limit: 1,
        limitText: "spec guardrail: turn off above 1%",
      },
    ]),
    pulls: pulls([
      [
        p.reminder,
        pullDetail("quatilo/reorder-reminders-r1", "merged", {
          checks: checks([
            ["lint", "passed", "1 min"],
            ["tests (214)", "passed", "3 min"],
          ]),
          diff: [268, 14, 6],
          review: null,
        }),
      ],
    ]),
  }),
  [ids.videoShopping]: extras({
    decision: known("stop"),
    outcome: missing("Stopped at the decision: there was no result to read."),
    test: test("booked a call", 6, 2, 12),
    acceptance: missing("Stopped before any code."),
    rollout: missing("Stopped before any code."),
    signal: missing("Stopped before any code."),
    service: missing("Stopped before the plan."),
    metrics: missing("Stopped before any code."),
    pulls: missing("Stopped before any code."),
  }),
  [ids.doubledCart]: extras({
    decision: missing("A fix has no decision."),
    test: missing("A fix has no evidence test."),
    service: known(services.api),
  }),
  [ids.passkeySignIn]: extras({
    decision: missing("A fix has no decision."),
    test: missing("A fix has no evidence test."),
    acceptance: acceptance(5, 5),
    rollout: known(rollout(1, "Every shopper on Safari", ["100%"])),
    signal: signal({
      metric: "Passkey sign-in errors",
      unit: "%",
      before: 4.8,
      goal: 0.5,
      series: [4.8, 1.2, 0.4],
      window: 3,
      decides: "Verified in 3 days",
    }),
    service: known(services.web),
    pulls: pulls([
      [
        p.passkey,
        pullDetail("quatilo/passkey-safari-r1", "merged", {
          checks: checks([
            ["type check", "passed", "2 min"],
            ["component tests (101)", "passed", "5 min"],
          ]),
          diff: [94, 21, 3],
          review: "Touches sign-in: Sam approved.",
        }),
      ],
    ]),
  }),
};

/** The demo's port: a table by artifact; artifacts made in the demo get `fresh`. */
export const extrasSource = (
  table: Readonly<Record<string, ArtifactExtras>>,
  volume: VolumeSwitch | null,
): ExtrasSource => ({
  forArtifact: (artifact) => table[artifact] ?? fresh,
  volume,
});

/** Where the browser keeps the high-volume choice. */
export const volumeKey = "acme-demo.volume";

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** The switch on the browser's storage: turning it reloads the page with the other world. */
export function storedVolume(storage: Store, reload: () => void): VolumeSwitch {
  const on = storage.getItem(volumeKey) === "high";
  return {
    on,
    toggle: () => {
      if (on) storage.removeItem(volumeKey);
      else storage.setItem(volumeKey, "high");
      reload();
    },
  };
}

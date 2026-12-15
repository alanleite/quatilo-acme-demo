// A launch's history for the charts comes only from Studio's artifact events.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
  ComparisonBars,
  GuardrailCharts,
} from "../../src/adapters/page/screens/LaunchCharts.tsx";
import type { ArtifactEvent, LaunchView } from "../../src/domain/api.ts";
import {
  launchHistory,
  niceTicks,
  relativeDifference,
} from "../../src/domain/launch-history.ts";

const launch = "1a400000-0000-4000-8000-000000000004";
let position = 0;
const event = (type: string, fields: Record<string, unknown>): ArtifactEvent =>
  ({
    position: String(++position),
    type,
    time: "2026-12-08T12:00:00.000Z",
    artifact: "a",
    launch,
    ...fields,
  }) as unknown as ArtifactEvent;

const reading = (variant: string | null, value: number | null) => ({
  metric: variant === null ? "api-errors" : "page-errors",
  variant,
  minimumSample: 100,
  anomalyRules: [],
  worseWhen: "higher",
  limit: variant === null ? 0.02 : 0.005,
  value,
  sampleCount: 2400,
  observedAt: null,
  problem: null,
});

const check = (end: string, values: [number, number | null]) =>
  event("launch.protection-checked", {
    windowStart: "2026-12-08T10:00:00.000Z",
    windowEnd: end,
    readings: [
      reading("control", values[0]),
      reading("treatment", values[1]),
      reading(null, 0.006),
      { metric: "broken" },
    ],
    groupBreach: false,
    serviceBreach: false,
  });

const ready = {
  status: "ready" as const,
  experiment: "delivery-date",
  metric: "add-to-cart",
  windowStart: "2026-12-08T10:00:00.000Z",
  windowEnd: "2026-12-08T12:00:00.000Z",
  criteria: "Promote when B beats A by a point.",
  groups: [
    { variant: "control", value: 0.081, sampleCount: 19_240 },
    { variant: "treatment", value: 0.094, sampleCount: 19_180 },
  ] as const,
  difference: 0.013,
  observedAt: "2026-12-08T12:00:00.000Z",
};

const events = [
  event("launch.progress-changed", { stage: "observing" }),
  check("2026-12-08T10:30:00.000Z", [0.002, 0.0031]),
  check("2026-12-08T10:15:00.000Z", [0.0021, 0.0022]),
  check("2026-12-08T10:45:00.000Z", [0.0019, null]),
  { ...check("2026-12-08T11:00:00.000Z", [9, 9]), launch: "another" },
  event("launch.comparison-recorded", { comparison: ready }),
  event("launch.comparison-recorded", {
    comparison: { ...ready, status: "unavailable", reason: "stale" },
  }),
  event("launch.progress-changed", { stage: "promoted" }),
];

test("each protection metric becomes one series per variant, ordered by the checks' window ends", () => {
  const history = launchHistory(events, launch);
  const errors = history.protection.get("page-errors") ?? [];
  expect(errors.map((s) => s.variant)).toEqual(["control", "treatment"]);
  expect(errors[0]?.points.map((p) => p.value)).toEqual([
    0.0021, 0.002, 0.0019,
  ]);
  expect(errors[1]?.points.map((p) => p.value)).toEqual([0.0022, 0.0031]);
  expect(errors[0]?.limit).toBe(0.005);
  expect(history.protection.get("api-errors")?.[0]?.variant).toBeNull();
  expect(history.protection.has("broken")).toBe(false);
  expect(history.stages.map((s) => s.stage)).toEqual(["observing", "promoted"]);
  expect(history.comparisons.map((c) => c.difference)).toEqual([0.013]);
});

test("ticks are round numbers and the relative difference needs a non-zero A", () => {
  expect(niceTicks(0, 0.0057, 4)).toEqual([0, 0.002, 0.004]);
  expect(niceTicks(0, 100, 4)).toEqual([0, 25, 50, 75, 100]);
  expect(relativeDifference(0.081, 0.013)).toBeCloseTo(0.1605, 3);
  expect(relativeDifference(0, 0.04)).toBeNull();
});

test("the charts draw the limit, the exposure and both groups; the bars show the gap", () => {
  const history = launchHistory(events, launch);
  const view = {
    exposedAt: "2026-12-08T10:00:00.000Z",
    windowEnd: "2026-12-08T12:00:00.000Z",
  } as LaunchView;
  const charts = renderToStaticMarkup(
    <GuardrailCharts launch={view} history={history} />,
  );
  expect(charts).toContain("Limit 0.005");
  expect(charts).toContain("Exposure");
  expect(charts).toContain("A · control · 0.0019 · 2400 samples");
  expect(charts).toContain("B · treatment · 0.0031");
  expect(charts).toContain("Service-wide · 0.006");
  expect(charts).toContain("Window ends");
  const bars = renderToStaticMarkup(<ComparisonBars comparison={ready} />);
  expect(bars).toContain("A 0.081, B 0.094, difference +0.013");
  expect(bars).toContain("19240 samples");
  expect(charts + bars).not.toMatch(/interval|confidence|significan/i);
});

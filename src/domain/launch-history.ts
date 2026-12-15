// A launch's history as charts read it, only from the artifact events Studio
// returns: each protection check's readings at the end of its window, the
// stages the launch went through, and every recorded A/B comparison.
import type { ArtifactEvent, LaunchComparison, LaunchView } from "./api.ts";

type Reading = LaunchView["readings"][number];

export type SeriesPoint = Readonly<{
  at: number;
  value: number;
  sampleCount: number | null;
}>;

export type MetricSeries = Readonly<{
  metric: string;
  /** The variant, or null for the service-wide reading. */
  variant: string | null;
  limit: number;
  worseWhen: "higher" | "lower";
  points: readonly SeriesPoint[];
}>;

export type StageMark = Readonly<{ stage: string; at: number }>;

export type ComparisonPoint = Readonly<{
  at: number;
  groups: Extract<LaunchComparison, { status: "ready" }>["groups"];
  difference: number;
}>;

export type LaunchHistory = Readonly<{
  /** Protection metrics by name, each with its series by variant. */
  protection: ReadonlyMap<string, readonly MetricSeries[]>;
  stages: readonly StageMark[];
  comparisons: readonly ComparisonPoint[];
}>;

const time = (value: unknown): number | null => {
  if (typeof value !== "string") return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
};

const isReading = (value: unknown): value is Reading => {
  const r = value as Partial<Reading> | null;
  return (
    typeof r === "object" &&
    r !== null &&
    typeof r.metric === "string" &&
    (r.variant === null || typeof r.variant === "string") &&
    typeof r.limit === "number" &&
    (r.worseWhen === "higher" || r.worseWhen === "lower") &&
    (r.value === null || typeof r.value === "number") &&
    (r.sampleCount === null || typeof r.sampleCount === "number")
  );
};

const isReadyComparison = (
  value: unknown,
): value is Extract<LaunchComparison, { status: "ready" }> => {
  const c = value as Partial<Extract<LaunchComparison, { status: "ready" }>>;
  return (
    typeof c === "object" &&
    c !== null &&
    c.status === "ready" &&
    Array.isArray(c.groups) &&
    c.groups.length === 2 &&
    c.groups.every(
      (g) =>
        typeof g?.variant === "string" &&
        typeof g.value === "number" &&
        typeof g.sampleCount === "number",
    ) &&
    typeof c.difference === "number"
  );
};

export function launchHistory(
  events: readonly ArtifactEvent[],
  launch: string,
): LaunchHistory {
  const series = new Map<string, MetricSeries & { points: SeriesPoint[] }>();
  const stages: StageMark[] = [];
  const comparisons: ComparisonPoint[] = [];
  for (const event of events) {
    if (event.launch !== launch) continue;
    if (event.type === "launch.progress-changed") {
      const at = time(event.time);
      const stage = event.stage;
      if (
        at !== null &&
        typeof stage === "string" &&
        stages.at(-1)?.stage !== stage
      )
        stages.push({ stage, at });
    }
    if (event.type === "launch.protection-checked") {
      const end = time(event.windowEnd) ?? time(event.time);
      const readings = Array.isArray(event.readings) ? event.readings : [];
      for (const reading of readings) {
        if (!isReading(reading) || reading.value === null || end === null)
          continue;
        const key = JSON.stringify([reading.metric, reading.variant]);
        const current = series.get(key) ?? {
          metric: reading.metric,
          variant: reading.variant,
          limit: reading.limit,
          worseWhen: reading.worseWhen,
          points: [],
        };
        current.points.push({
          at: end,
          value: reading.value,
          sampleCount: reading.sampleCount,
        });
        series.set(key, { ...current, limit: reading.limit });
      }
    }
    if (event.type === "launch.comparison-recorded") {
      const comparison = event.comparison as unknown;
      const at =
        time((comparison as { observedAt?: unknown } | null)?.observedAt) ??
        time(event.time);
      if (isReadyComparison(comparison) && at !== null)
        comparisons.push({
          at,
          groups: comparison.groups,
          difference: comparison.difference,
        });
    }
  }
  const protection = new Map<string, MetricSeries[]>();
  for (const one of series.values()) {
    const points = one.points.toSorted((a, b) => a.at - b.at);
    protection.set(one.metric, [
      ...(protection.get(one.metric) ?? []),
      { ...one, points },
    ]);
  }
  return { protection, stages, comparisons };
}

/** B relative to A, such as 0.16 for 16% above; null when A is zero. */
export const relativeDifference = (control: number, difference: number) =>
  control === 0 ? null : difference / Math.abs(control);

/** Round numbers for an axis from `low` to `high`, about `count` of them. */
export function niceTicks(low: number, high: number, count = 4): number[] {
  if (!Number.isFinite(low) || !Number.isFinite(high)) return [];
  if (high === low) return [low];
  const raw = (high - low) / count;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step =
    [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw) ??
    10 * power;
  const first = Math.ceil(low / step) * step;
  const ticks: number[] = [];
  for (let t = first; t <= high + step / 1e6; t += step)
    ticks.push(Number(t.toPrecision(12)));
  return ticks;
}

// The launch's charts, drawn in SVG from what Studio returns: each protection
// metric over the checks, control against treatment, with its limit and the
// exposure; the product metric's comparisons over time when there are
// several; and the A/B comparison with its difference.
import type { LaunchComparison, LaunchView } from "../../../domain/api.ts";
import {
  type ComparisonPoint,
  type LaunchHistory,
  type MetricSeries,
  niceTicks,
  type StageMark,
} from "../../../domain/launch-history.ts";
import { count } from "../../../domain/words.ts";

const width = 640;
const height = 220;
const margin = { top: 18, right: 18, bottom: 30, left: 58 };
const plotW = width - margin.left - margin.right;
const plotH = height - margin.top - margin.bottom;

const clock = new Intl.DateTimeFormat(undefined, {
  hour: "numeric",
  minute: "2-digit",
});

export const formatValue = (value: number) =>
  Math.abs(value) >= 1000
    ? Math.round(value).toLocaleString("en-US")
    : String(Number(value.toPrecision(3)));

export const signed = (value: number) =>
  `${value > 0 ? "+" : value < 0 ? "−" : ""}${formatValue(Math.abs(value))}`;

type Line = Readonly<{
  key: string;
  label: string;
  tone: "control" | "treatment" | "service";
  points: readonly { at: number; value: number; sampleCount: number | null }[];
}>;

const toneOf = (variant: string | null, index: number): Line["tone"] =>
  variant === null ? "service" : index === 0 ? "control" : "treatment";

const variantLabel = (variant: string | null, index: number) =>
  variant === null ? "Service-wide" : `${index === 0 ? "A" : "B"} · ${variant}`;

const markLabels: Readonly<Record<string, string>> = {
  promoted: "Promoted",
  protected: "Exposure off",
  held: "On hold",
};

function TimeChart({
  title,
  lines,
  limit,
  exposedAt,
  windowEnd,
  marks,
}: {
  title: string;
  lines: readonly Line[];
  limit: Readonly<{ value: number; worseWhen: "higher" | "lower" }> | null;
  exposedAt: number | null;
  windowEnd: number | null;
  marks: readonly StageMark[];
}) {
  const points = lines.flatMap((line) => line.points);
  if (points.length === 0) return null;
  const times = [
    ...points.map((p) => p.at),
    ...(exposedAt === null ? [] : [exposedAt]),
    ...(windowEnd === null ? [] : [windowEnd]),
  ];
  const shownMarks = marks.filter((m) => markLabels[m.stage] !== undefined);
  const lastTime = Math.max(...times, ...shownMarks.map((m) => m.at));
  const firstTime = Math.min(...times);
  const span = Math.max(lastTime - firstTime, 60_000);
  const x = (at: number) => margin.left + ((at - firstTime) / span) * plotW;
  const values = [
    ...points.map((p) => p.value),
    ...(limit ? [limit.value] : []),
  ];
  const low = Math.min(0, ...values);
  const high = Math.max(...values) * 1.15 || 1;
  const y = (value: number) =>
    margin.top + plotH - ((value - low) / (high - low)) * plotH;
  const yTicks = niceTicks(low, high, 4);
  const xTicks = Array.from(
    { length: 5 },
    (_, i) => firstTime + (span * i) / 4,
  );
  const exposureEnd = windowEnd ?? lastTime;
  return (
    <figure className="pb-lchart">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        style={{ aspectRatio: `${width} / ${height}` }}
        role="img"
        aria-label={`${title} over time${limit ? `, limit ${formatValue(limit.value)}` : ""}`}
      >
        {exposedAt !== null ? (
          <g className="pb-lchart__exposure">
            <rect
              x={x(exposedAt)}
              y={margin.top}
              width={Math.max(0, x(exposureEnd) - x(exposedAt))}
              height={plotH}
            />
            <text x={x(exposedAt) + 6} y={margin.top + 12}>
              Exposure
            </text>
          </g>
        ) : null}
        {yTicks.map((tick) => (
          <g key={`y${tick}`} className="pb-lchart__grid">
            <line
              x1={margin.left}
              x2={margin.left + plotW}
              y1={y(tick)}
              y2={y(tick)}
            />
            <text x={margin.left - 8} y={y(tick) + 4} textAnchor="end">
              {formatValue(tick)}
            </text>
          </g>
        ))}
        {xTicks.map((tick, i) => (
          <text
            key={`x${tick}`}
            className="pb-lchart__axis"
            x={x(tick)}
            y={height - 8}
            textAnchor={i === 0 ? "start" : i === 4 ? "end" : "middle"}
          >
            {clock.format(tick)}
          </text>
        ))}
        {windowEnd !== null && windowEnd <= lastTime ? (
          <g className="pb-lchart__mark">
            <line
              x1={x(windowEnd)}
              x2={x(windowEnd)}
              y1={margin.top}
              y2={margin.top + plotH}
            />
            <text
              x={x(windowEnd) - 4}
              y={margin.top + plotH - 6}
              textAnchor="end"
            >
              Window ends
            </text>
          </g>
        ) : null}
        {shownMarks.map((mark, index) => (
          <g key={`${mark.stage}${mark.at}`} className="pb-lchart__mark">
            <line
              x1={x(mark.at)}
              x2={x(mark.at)}
              y1={margin.top}
              y2={margin.top + plotH}
            />
            <text
              x={x(mark.at) - 4}
              y={margin.top + plotH - 20 - 14 * index}
              textAnchor="end"
            >
              {markLabels[mark.stage]}
            </text>
          </g>
        ))}
        {limit ? (
          <g className="pb-lchart__limit">
            <line
              x1={margin.left}
              x2={margin.left + plotW}
              y1={y(limit.value)}
              y2={y(limit.value)}
            />
            <text
              x={margin.left + plotW - 4}
              y={y(limit.value) + (limit.worseWhen === "higher" ? -6 : 14)}
              textAnchor="end"
            >
              Limit {formatValue(limit.value)}
            </text>
          </g>
        ) : null}
        {lines.map((line) => (
          <g
            key={line.key}
            className={`pb-lchart__line pb-lchart__${line.tone}`}
          >
            <polyline
              points={line.points
                .map((p) => `${x(p.at)},${y(p.value)}`)
                .join(" ")}
            />
            {line.points.map((p) => (
              <circle key={p.at} cx={x(p.at)} cy={y(p.value)} r={3}>
                <title>
                  {`${line.label}: ${formatValue(p.value)} at ${clock.format(p.at)}${p.sampleCount === null ? "" : `, ${count(p.sampleCount, "sample", "samples")}`}`}
                </title>
              </circle>
            ))}
          </g>
        ))}
      </svg>
      <figcaption className="pb-lchart__legend">
        {lines.map((line) => {
          const last = line.points.at(-1);
          return (
            <span key={line.key} className={`pb-lchart__${line.tone}`}>
              <i aria-hidden="true" />
              {line.label}
              {last
                ? ` · ${formatValue(last.value)}${last.sampleCount === null ? "" : ` · ${count(last.sampleCount, "sample", "samples")}`}`
                : ""}
            </span>
          );
        })}
      </figcaption>
    </figure>
  );
}

const time = (value: string | null) =>
  value === null ? null : Date.parse(value) || null;

export function GuardrailCharts({
  launch,
  history,
}: {
  launch: LaunchView;
  history: LaunchHistory;
}) {
  if (history.protection.size === 0) return null;
  return (
    <div className="pb-lchart-list">
      {[...history.protection].map(([metric, series]) => {
        const groups = series.filter((s) => s.variant !== null);
        const service = series.filter((s) => s.variant === null);
        const charts: (readonly [string, readonly MetricSeries[]])[] = [
          ...(groups.length ? [[metric, groups] as const] : []),
          ...(service.length
            ? [[`${metric} · service`, service] as const]
            : []),
        ];
        return charts.map(([title, shown]) => (
          <section key={title} className="pb-lchart-block">
            <h3 className="pb-h3">{title}</h3>
            <TimeChart
              title={title}
              lines={shown.map((s, index) => ({
                key: JSON.stringify([s.metric, s.variant]),
                label: variantLabel(s.variant, index),
                tone: toneOf(s.variant, index),
                points: s.points,
              }))}
              limit={
                shown[0]
                  ? { value: shown[0].limit, worseWhen: shown[0].worseWhen }
                  : null
              }
              exposedAt={time(launch.exposedAt)}
              windowEnd={time(launch.windowEnd)}
              marks={history.stages}
            />
          </section>
        ));
      })}
    </div>
  );
}

export function ProductMetricChart({
  metric,
  comparisons,
  launch,
  marks,
}: {
  metric: string;
  comparisons: readonly ComparisonPoint[];
  launch: LaunchView;
  marks: readonly StageMark[];
}) {
  if (comparisons.length < 2) return null;
  const variants = comparisons[0]?.groups.map((g) => g.variant) ?? [];
  return (
    <TimeChart
      title={metric}
      lines={variants.map((variant, index) => ({
        key: variant,
        label: variantLabel(variant, index),
        tone: toneOf(variant, index),
        points: comparisons.flatMap((c) => {
          const group = c.groups.find((g) => g.variant === variant);
          return group
            ? [{ at: c.at, value: group.value, sampleCount: group.sampleCount }]
            : [];
        }),
      }))}
      limit={null}
      exposedAt={time(launch.exposedAt)}
      windowEnd={time(launch.windowEnd)}
      marks={marks}
    />
  );
}

/** Both groups on one axis, with the gap between them: the difference Studio recorded. */
export function ComparisonBars({
  comparison,
}: {
  comparison: Extract<LaunchComparison, { status: "ready" }>;
}) {
  const [a, b] = comparison.groups;
  const top = Math.max(a.value, b.value, 0) * 1.15 || 1;
  const bottom = Math.min(a.value, b.value, 0);
  const w = 640;
  const left = 172;
  const right = 90;
  const x = (value: number) =>
    left + ((value - bottom) / (top - bottom)) * (w - left - right);
  const rows = [
    { group: a, label: `A · ${a.variant}`, tone: "control", y: 14 },
    { group: b, label: `B · ${b.variant}`, tone: "treatment", y: 70 },
  ] as const;
  return (
    <figure className="pb-lchart pb-lchart--bars">
      <svg
        viewBox={`0 0 ${w} 120`}
        style={{ aspectRatio: `${w} / 120` }}
        role="img"
        aria-label={`${comparison.metric}: A ${formatValue(a.value)}, B ${formatValue(b.value)}, difference ${signed(comparison.difference)}`}
      >
        {rows.map(({ group, label, tone, y }) => (
          <g key={label} className={`pb-lchart__bar pb-lchart__${tone}`}>
            <text className="pb-lchart__axis" x={0} y={y + 12}>
              {label}
            </text>
            <text className="pb-lchart__note" x={0} y={y + 34}>
              {count(group.sampleCount, "sample", "samples")}
            </text>
            <rect
              x={x(Math.min(0, group.value))}
              y={y}
              width={Math.abs(x(group.value) - x(0))}
              height={26}
              rx={4}
            />
            <text
              className="pb-lchart__value"
              x={x(group.value) + 8}
              y={y + 18}
            >
              {formatValue(group.value)}
            </text>
          </g>
        ))}
        <g className="pb-lchart__gap">
          <line x1={x(a.value)} x2={x(a.value)} y1={14} y2={96} />
          <rect
            x={Math.min(x(a.value), x(b.value))}
            y={70}
            width={Math.abs(x(b.value) - x(a.value))}
            height={26}
            rx={2}
          />
        </g>
      </svg>
    </figure>
  );
}

// Small pieces the playbook screens share: the nine-square glyph, a state
// dot with its words, the place kept for what Studio's API does not carry,
// and the small charts. Colour only for state.
import type { ReactNode } from "react";
import type { Maybe, ServiceMetric, Signal } from "../../domain/extras.ts";
import type { CellState } from "../../domain/playbook.ts";
import { formatRoute, type Route } from "../../domain/route.ts";

export function Glyph({
  states,
  big = false,
}: {
  states: readonly CellState[];
  big?: boolean;
}) {
  const done = states.filter((s) => s === "done").length;
  return (
    <span
      className={`pb-glyph${big ? " pb-glyph--big" : ""}`}
      role="img"
      aria-label={`${done} of 9 questions answered`}
    >
      {states.map((s, i) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: one square per question, in order
        <i key={i} className={s} />
      ))}
    </span>
  );
}

export function Dot({
  tone,
}: {
  tone: "done" | "waiting" | "running" | "pending" | "bad" | "hollow" | "none";
}) {
  return (
    <i
      className={`pb-dot${tone === "none" ? "" : ` pb-dot--${tone}`}`}
      aria-hidden="true"
    />
  );
}

export function StateText({
  tone,
  children,
}: {
  tone: "done" | "waiting" | "running" | "pending" | "bad" | "none";
  children: ReactNode;
}) {
  return (
    <span className={`pb-state${tone === "none" ? "" : ` pb-state--${tone}`}`}>
      <Dot tone={tone} />
      {children}
    </span>
  );
}

/** The place kept for a value Studio's API does not carry, with why. */
export function NoData({ label, reason }: { label: string; reason: string }) {
  return (
    <div className="pb-missing" role="note">
      <b>{label}: no data</b>
      <span>{reason}</span>
    </div>
  );
}

/** Renders the value when known, else its empty place. */
export function Known<T>({
  value,
  label,
  children,
}: {
  value: Maybe<T>;
  label: string;
  children: (v: T) => ReactNode;
}) {
  return value.kind === "known" ? (
    children(value.value)
  ) : (
    <NoData label={label} reason={value.reason} />
  );
}

export function Link({
  to,
  className,
  children,
  current,
}: {
  to: Route;
  className?: string;
  children: ReactNode;
  current?: boolean;
}) {
  return (
    <a
      href={formatRoute(to)}
      className={className}
      aria-current={current ? "page" : undefined}
    >
      {children}
    </a>
  );
}

/** A line over months, or bars. */
export function Spark({
  values,
  bars = false,
  max = null,
}: {
  values: readonly (number | null)[];
  bars?: boolean;
  max?: number | null;
}) {
  const w = 220;
  const h = 48;
  const nums = values.filter((v): v is number => v !== null);
  if (nums.length === 0)
    return <svg viewBox={`0 0 ${w} ${h}`} aria-hidden="true" />;
  const top = max ?? Math.max(...nums) * 1.1;
  const n = values.length;
  if (bars)
    return (
      <svg
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="none"
        aria-hidden="true"
      >
        {[...values.entries()].map(([i, v]) => {
          const bh = v === null ? 0 : Math.max(2, (v / (top || 1)) * h);
          return (
            <rect
              key={i}
              x={i * (w / n) + 3}
              y={h - bh}
              width={w / n - 6}
              height={bh}
              rx={2}
              style={{
                fill: i === n - 1 ? "var(--cz-ink)" : "var(--pb-bar-ink)",
              }}
            />
          );
        })}
      </svg>
    );
  const pts = values.map((v, i) =>
    v === null
      ? null
      : ([(i / Math.max(1, n - 1)) * w, h - (v / (top || 1)) * h] as const),
  );
  const d = pts
    .filter((p): p is readonly [number, number] => p !== null)
    .map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`)
    .join(" ");
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path className="pb-area" d={`${d} L${w},${h} L0,${h} Z`} />
      <path className="pb-line" vectorEffect="non-scaling-stroke" d={d} />
    </svg>
  );
}

/** The production signal against its goal over the observation window; labels outside the drawing so they never stretch. */
export function SignalChart({
  signal,
  height = 160,
}: {
  signal: Signal;
  height?: number;
}) {
  const w = 600;
  const h = height;
  const nums = signal.series.filter((v): v is number => v !== null);
  const lo = Math.min(signal.before, ...nums) - 4;
  const hi = Math.max(signal.goal, ...nums) + 4;
  const y = (v: number) => h - ((v - lo) / (hi - lo)) * h;
  const x = (i: number) => (i / Math.max(1, signal.window - 1)) * w;
  let d = "";
  const gaps: string[] = [];
  let prev: { i: number; v: number } | null = null;
  signal.series.forEach((v, i) => {
    if (v === null) return;
    if (prev !== null && i - prev.i > 1)
      gaps.push(`M${x(prev.i)},${y(prev.v)} L${x(i)},${y(v)}`);
    d += `${prev === null || i - prev.i > 1 ? "M" : "L"}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
    prev = { i, v };
  });
  const lastI = signal.series.length - 1;
  return (
    <>
      <svg
        viewBox={`0 0 ${w} ${h}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${signal.metric}: ${nums.at(-1) ?? "—"}${signal.unit}, goal ${signal.goal}${signal.unit}`}
      >
        {signal.series.length < signal.window ? (
          <rect
            className="pb-sig-window"
            x={x(lastI)}
            y={0}
            width={w - x(lastI)}
            height={h}
          />
        ) : null}
        <line
          className="pb-sig-base"
          x1={0}
          x2={w}
          y1={y(signal.before)}
          y2={y(signal.before)}
          vectorEffect="non-scaling-stroke"
        />
        <line
          className="pb-sig-goal"
          x1={0}
          x2={w}
          y1={y(signal.goal)}
          y2={y(signal.goal)}
          vectorEffect="non-scaling-stroke"
        />
        {gaps.map((g) => (
          <path
            key={g}
            className="pb-sig-gap"
            vectorEffect="non-scaling-stroke"
            d={g}
          />
        ))}
        <path className="pb-sig-line" vectorEffect="non-scaling-stroke" d={d} />
      </svg>
      <div className="pb-axisrow">
        <span>
          before {signal.before}
          {signal.unit}
        </span>
        <span className="pb-goal">
          goal {signal.goal}
          {signal.unit}
        </span>
        <span>
          day {signal.series.length} of {signal.window}
        </span>
      </div>
    </>
  );
}

/** A guardrail's value against its limit, as one bar. */
export function Guardrail({ g }: { g: NonNullable<Signal["guardrail"]> }) {
  const scale = g.limit * 1.5;
  return (
    <div className="pb-field pb-guard">
      <p className="pb-field__label">Guardrail · {g.name}</p>
      <span className="pb-guard__bar">
        <i style={{ width: `${Math.min(100, (g.value / scale) * 100)}%` }} />
        <b style={{ left: `${(g.limit / scale) * 100}%` }} />
      </span>
      <span className="pb-axisrow">
        <span>
          {g.value}
          {g.unit} now
        </span>
        <span>
          rolls back above {g.limit}
          {g.unit}
        </span>
      </span>
    </div>
  );
}

/** A service metric before and with the change, against its limit. */
export function MetricChart({ metric }: { metric: ServiceMetric }) {
  const w = 320;
  const h = 72;
  const vals = [...metric.before, ...metric.after];
  const nums = vals.filter((v): v is number => v !== null);
  const hi = Math.max(metric.limit * 1.1, ...nums);
  const n = vals.length;
  const x = (i: number) => (i / Math.max(1, n - 1)) * w;
  const y = (v: number) => h - (v / hi) * h;
  const path = (from: number, to: number) => {
    let d = "";
    let open = false;
    for (let i = from; i < to; i++) {
      const v = vals[i];
      if (v === null || v === undefined) {
        open = false;
        continue;
      }
      d += `${open ? "L" : "M"}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
      open = true;
    }
    return d;
  };
  const split = metric.before.length - 0.5;
  const last = nums.at(-1);
  const shown = last ?? "—";
  return (
    <div className="pb-mdev">
      <div className="pb-mdev__head">
        <span>{metric.name}</span>
        <b>
          {shown}
          {metric.unit}
        </b>
      </div>
      <svg
        viewBox={`0 0 ${w} ${h + 14}`}
        preserveAspectRatio="none"
        role="img"
        aria-label={`${metric.name}: ${shown}${metric.unit}; ${metric.limitText}`}
      >
        <rect
          className="pb-sig-window"
          x={x(split)}
          y={0}
          width={w - x(split)}
          height={h}
        />
        <line
          className="pb-sig-limit"
          x1={0}
          x2={w}
          y1={y(metric.limit)}
          y2={y(metric.limit)}
          vectorEffect="non-scaling-stroke"
        />
        <path
          className="pb-sig-before"
          vectorEffect="non-scaling-stroke"
          d={path(0, metric.before.length)}
        />
        <path
          className="pb-sig-line"
          vectorEffect="non-scaling-stroke"
          d={path(Math.max(0, metric.before.length - 1), n)}
        />
      </svg>
      <span className="pb-axisrow">
        <span>before</span>
        <span>with the change</span>
      </span>
      <span className="pb-small pb-faint">
        {metric.source} · {metric.limitText}
      </span>
    </div>
  );
}

/** Steps as a strip, such as staging → production 10% → 50% → 100%. */
export function Steps({
  steps,
}: {
  steps: readonly Readonly<{ name: string; mark: "done" | "now" | "next" }>[];
}) {
  return (
    <span className="pb-steps">
      {steps.map((s) => (
        <span
          key={s.name}
          className={
            s.mark === "done"
              ? "is-done"
              : s.mark === "now"
                ? "is-now"
                : undefined
          }
        >
          {s.name}
        </span>
      ))}
    </span>
  );
}

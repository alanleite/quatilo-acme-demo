export type Reading = Readonly<{
  metric: string;
  service: string;
  environment: string;
  experiment?: string;
  variant?: string;
  at: string;
  value: number;
  samples: number;
  detected?: readonly string[];
}>;

export type Window = Readonly<{
  metric: string;
  service: string;
  environment: string;
  experiment?: string;
  variant?: string;
  windowStart: string;
  windowEnd: string;
}>;

export type Summary = Readonly<{
  value: number;
  sampleCount: number;
  anomalies: readonly Readonly<{ rule: string; state: "clear" | "detected" }>[];
}>;

type Data = Record<string, unknown>;

const isText = (value: unknown): value is string =>
  typeof value === "string" && value !== "";

export function parseReadings(value: unknown): readonly Reading[] {
  if (!Array.isArray(value)) throw new Error("invalid readings");
  return value.map((item: Data) => {
    const valid =
      item !== null &&
      typeof item === "object" &&
      ["metric", "service", "environment", "at"].every((key) =>
        isText(item[key]),
      ) &&
      Number.isFinite(Date.parse(item.at as string)) &&
      (item.experiment === undefined) === (item.variant === undefined) &&
      (item.experiment === undefined || isText(item.experiment)) &&
      (item.variant === undefined || isText(item.variant)) &&
      typeof item.value === "number" &&
      Number.isFinite(item.value) &&
      Number.isInteger(item.samples) &&
      (item.samples as number) >= 0 &&
      (item.detected === undefined ||
        (Array.isArray(item.detected) && item.detected.every(isText)));
    if (!valid) throw new Error("invalid reading");
    return item as Reading;
  });
}

export function summarize(
  readings: readonly Reading[],
  window: Window,
  rules: readonly string[],
): Summary | null {
  const start = Date.parse(window.windowStart);
  const end = Date.parse(window.windowEnd);
  const inWindow = readings.filter((reading) => {
    const at = Date.parse(reading.at);
    return (
      reading.metric === window.metric &&
      reading.service === window.service &&
      reading.environment === window.environment &&
      reading.experiment === window.experiment &&
      reading.variant === window.variant &&
      at >= start &&
      at < end
    );
  });
  if (inWindow.length === 0) return null;
  const sampleCount = inWindow.reduce((sum, r) => sum + r.samples, 0);
  const value =
    sampleCount > 0
      ? inWindow.reduce((sum, r) => sum + r.value * r.samples, 0) / sampleCount
      : inWindow.reduce((sum, r) => sum + r.value, 0) / inWindow.length;
  return {
    value,
    sampleCount,
    anomalies: rules.map((rule) => ({
      rule,
      state: inWindow.some((r) => r.detected?.includes(rule))
        ? "detected"
        : "clear",
    })),
  };
}

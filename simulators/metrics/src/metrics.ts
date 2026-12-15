import { type Reading, summarize, type Window } from "./readings.ts";

export type Resource = Readonly<{
  metric: string;
  service: string;
  environment: string;
}>;

type Data = Record<string, unknown>;

export const source = "acme-metrics-simulator";

function text(data: Data, key: string): string {
  const value = data[key];
  if (typeof value !== "string" || value === "")
    throw new Error(`metrics request needs ${key}`);
  return value;
}

export function parseInventory(value: unknown): readonly Resource[] {
  if (!Array.isArray(value)) throw new Error("invalid metrics inventory");
  return value.map((item: Data) => ({
    metric: text(item, "metric"),
    service: text(item, "service"),
    environment: text(item, "environment"),
  }));
}

function windowOf(data: Data, now: string): Window {
  const window = {
    metric: text(data, "metric"),
    service: text(data, "service"),
    environment: text(data, "environment"),
    windowStart: text(data, "windowStart"),
    windowEnd: text(data, "windowEnd"),
    ...(data.experiment === undefined
      ? {}
      : {
          experiment: text(data, "experiment"),
          variant: text(data, "variant"),
        }),
  };
  const start = Date.parse(window.windowStart);
  const end = Date.parse(window.windowEnd);
  if (!(start < end)) throw new Error("the window is not valid");
  if (end > Date.parse(now)) throw new Error("the window has not ended yet");
  return window;
}

export function handle(
  inventory: readonly Resource[] | undefined,
  readings: readonly Reading[],
  operation: string,
  raw: unknown,
  now: string,
): Data {
  const data = (raw ?? {}) as Data;
  if (operation === "exists") {
    const resource = parseInventory([data])[0] as Resource;
    const found = inventory?.some(
      (item) =>
        item.metric === resource.metric &&
        item.service === resource.service &&
        item.environment === resource.environment,
    );
    return {
      ...resource,
      existence: found === undefined ? "unknown" : found ? "present" : "absent",
      observedAt: now,
    };
  }
  if (operation !== "observe" && operation !== "observeEvidence")
    throw new Error("unsupported operation");
  const window = windowOf(data, now);
  if (operation === "observe" && window.experiment !== undefined)
    throw new Error("a plain observation has no experiment");
  const rules =
    operation === "observeEvidence" && Array.isArray(data.rules)
      ? (data.rules as string[])
      : [];
  const summary = summarize(readings, window, rules);
  if (!summary) throw new Error("no readings in this window");
  return operation === "observe"
    ? { ...window, value: summary.value, source, observedAt: now }
    : { ...window, ...summary, source, observedAt: now };
}

import { type Reading, summarize } from "./readings.ts";

export type Entry =
  | Readonly<{
      kind: "configure";
      experiment: string;
      operationId: string;
      variants: readonly string[];
    }>
  | Readonly<{
      kind: "split";
      experiment: string;
      operationId: string;
      variants: readonly [string, string];
      allocations: readonly [number, number];
      flag: string;
      treatment: string;
    }>
  | Readonly<{ kind: "end"; experiment: string; operationId: string }>;

type Data = Record<string, unknown>;

export const source = "acme-experiments-simulator";

const isText = (value: unknown): value is string =>
  typeof value === "string" && value !== "";

function text(data: Data, key: string): string {
  const value = data[key];
  if (!isText(value)) throw new Error(`experiments request needs ${key}`);
  return value;
}

function variantsOf(data: Data, exactlyTwo: boolean): string[] {
  const value = data.variants;
  if (
    !Array.isArray(value) ||
    value.length < 2 ||
    (exactlyTwo && value.length !== 2) ||
    !value.every(isText) ||
    new Set(value).size !== value.length
  )
    throw new Error("experiments request needs distinct variants");
  return value;
}

function splitOf(data: Data): Extract<Entry, { kind: "split" }> {
  const variants = variantsOf(data, true) as [string, string];
  const allocations = data.allocations;
  if (
    !Array.isArray(allocations) ||
    allocations.length !== 2 ||
    !allocations.every((n) => Number.isInteger(n) && n >= 1 && n <= 99) ||
    allocations[0] + allocations[1] !== 100
  )
    throw new Error("experiments request needs two allocations totaling 100");
  const treatment = text(data, "treatment");
  if (treatment !== variants[1])
    throw new Error("the treatment must be the second variant");
  return {
    kind: "split",
    experiment: text(data, "experiment"),
    operationId: text(data, "operationId"),
    variants,
    allocations: allocations as [number, number],
    flag: text(data, "flag"),
    treatment,
  };
}

export function parseEntries(value: unknown): readonly Entry[] {
  if (!Array.isArray(value)) throw new Error("invalid experiments state");
  const entries = value.map((item: Data): Entry => {
    if (item?.kind === "split") return splitOf(item);
    const base = {
      experiment: text(item, "experiment"),
      operationId: text(item, "operationId"),
    };
    if (item?.kind === "end") return { kind: "end", ...base };
    if (item?.kind === "configure")
      return { kind: "configure", ...base, variants: variantsOf(item, false) };
    throw new Error("invalid experiments state");
  });
  if (new Set(entries.map((r) => r.operationId)).size !== entries.length)
    throw new Error("invalid experiments state");
  return entries;
}

const same = (a: unknown, b: unknown) =>
  JSON.stringify(a) === JSON.stringify(b);

export function bucket(experiment: string, subject: string): number {
  let hash = 2166136261;
  for (const char of `${experiment}\u0000${subject}`)
    hash = Math.imul(hash ^ (char.codePointAt(0) ?? 0), 16777619) >>> 0;
  return hash % 100;
}

function answer(entry: Entry, state: string, observedAt: string): Data {
  const { kind: _, ...fields } = entry;
  return { ...fields, state, observedAt };
}

export type Outcome = Readonly<{ entries: readonly Entry[]; data: Data }>;

export function handle(
  entries: readonly Entry[],
  readings: readonly Reading[],
  operation: string,
  raw: unknown,
  now: string,
): Outcome {
  const data = (raw ?? {}) as Data;
  const experiment = text(data, "experiment");
  const history = entries.filter((r) => r.experiment === experiment);
  const current = history.at(-1);
  const active = current && current.kind !== "end" ? current : undefined;
  const byId = isText(data.operationId)
    ? entries.find((r) => r.operationId === data.operationId)
    : undefined;
  const keep = (result: Data): Outcome => ({ entries, data: result });
  const add = (entry: Entry, result: Data): Outcome => ({
    entries: [...entries, entry],
    data: result,
  });

  switch (operation) {
    case "configure":
    case "configureSplit": {
      const asked: Entry =
        operation === "configure"
          ? {
              kind: "configure",
              experiment,
              operationId: text(data, "operationId"),
              variants: variantsOf(data, false),
            }
          : splitOf(data);
      if (byId) {
        if (!same(byId, asked))
          throw new Error("the operation id was used for another change");
        return keep(answer(byId, "applied", now));
      }
      if (
        active &&
        !same({ ...active, operationId: "" }, { ...asked, operationId: "" })
      )
        throw new Error("the experiment is running with another setup");
      return add(asked, answer(asked, "applied", now));
    }
    case "observe": {
      if (byId?.kind !== "configure" || byId.experiment !== experiment)
        throw new Error("no such configuration");
      return keep(answer(byId, "applied", now));
    }
    case "observeSplit": {
      const asked = splitOf(data);
      if (!byId) return keep(answer(asked, "unknown", now));
      if (!same(byId, asked)) throw new Error("the split does not match");
      return keep(answer(byId, "applied", now));
    }
    case "end": {
      const operationId = text(data, "operationId");
      if (byId) {
        if (byId.kind !== "end" || byId.experiment !== experiment)
          throw new Error("the operation id was used for another change");
        return keep(answer(byId, "ended", now));
      }
      if (!current) throw new Error("the experiment was never configured");
      const entry: Entry = { kind: "end", experiment, operationId };
      return add(entry, answer(entry, "ended", now));
    }
    case "observeEnd": {
      const operationId = text(data, "operationId");
      return byId?.kind === "end" && byId.experiment === experiment
        ? keep(answer(byId, "ended", now))
        : keep({ experiment, operationId, state: "unknown", observedAt: now });
    }
    case "assign": {
      const variants = variantsOf(data, false);
      const subject = text(data, "subject");
      if (active?.kind !== "configure" || !same(active.variants, variants))
        throw new Error("the experiment is not running with these variants");
      const index = bucket(experiment, subject) % variants.length;
      return keep({
        experiment,
        subject,
        variants,
        variant: variants[index],
        state: "applied",
        observedAt: now,
      });
    }
    case "assignSplit": {
      const subject = text(data, "subject");
      if (active?.kind !== "split")
        throw new Error("the experiment is not running a split");
      const variant =
        bucket(experiment, subject) < active.allocations[0]
          ? active.variants[0]
          : active.variants[1];
      return keep({ ...answer(active, "applied", now), subject, variant });
    }
    case "observeResults":
      return keep(results(readings, data, now));
    default:
      throw new Error("unsupported operation");
  }
}

function results(readings: readonly Reading[], data: Data, now: string): Data {
  const variants = variantsOf(data, true);
  const window = {
    metric: text(data, "metric"),
    service: text(data, "service"),
    environment: text(data, "environment"),
    experiment: text(data, "experiment"),
    windowStart: text(data, "windowStart"),
    windowEnd: text(data, "windowEnd"),
  };
  if (!(Date.parse(window.windowStart) < Date.parse(window.windowEnd)))
    throw new Error("the window is not valid");
  if (Date.parse(window.windowEnd) > Date.parse(now))
    throw new Error("the window has not ended yet");
  const rules = Array.isArray(data.rules) ? (data.rules as string[]) : [];
  const groups = variants.map((variant) => {
    const summary = summarize(readings, { ...window, variant }, rules);
    if (!summary) throw new Error(`no readings for ${variant} in this window`);
    return { variant, ...summary };
  });
  return { ...window, variants, groups, source, observedAt: now };
}

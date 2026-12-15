export type Identity = Readonly<{ flag: string; environment: string }>;

export type Change = Identity &
  Readonly<{ operationId: string }> &
  (
    | Readonly<{ percentage: number }>
    | Readonly<{ experiment: string; variant: string }>
  );

type Data = Record<string, unknown>;

function text(data: Data, key: string): string {
  const value = data[key];
  if (typeof value !== "string" || value === "")
    throw new Error(`flags request needs ${key}`);
  return value;
}

function percentageOf(data: Data): number {
  const value = data.percentage;
  if (typeof value !== "number" || !(value >= 0 && value <= 100))
    throw new Error("flags request needs a percentage from 0 to 100");
  return value;
}

export function parseInventory(value: unknown): readonly Identity[] {
  if (!Array.isArray(value)) throw new Error("invalid flags inventory");
  return value.map((item) => ({
    flag: text(item as Data, "flag"),
    environment: text(item as Data, "environment"),
  }));
}

export function parseChanges(value: unknown): readonly Change[] {
  if (!Array.isArray(value)) throw new Error("invalid flags state");
  const changes = value.map((item): Change => {
    const data = item as Data;
    const base = {
      flag: text(data, "flag"),
      environment: text(data, "environment"),
      operationId: text(data, "operationId"),
    };
    return "percentage" in data
      ? { ...base, percentage: percentageOf(data) }
      : {
          ...base,
          experiment: text(data, "experiment"),
          variant: text(data, "variant"),
        };
  });
  if (new Set(changes.map((c) => c.operationId)).size !== changes.length)
    throw new Error("invalid flags state");
  return changes;
}

export type Outcome = Readonly<{ changes: readonly Change[]; data: Data }>;

export function handle(
  changes: readonly Change[],
  inventory: readonly Identity[] | undefined,
  operation: string,
  raw: unknown,
  observedAt: string,
): Outcome {
  const data = (raw ?? {}) as Data;
  const identity = {
    flag: text(data, "flag"),
    environment: text(data, "environment"),
  };
  const known = inventory?.some(
    (item) =>
      item.flag === identity.flag && item.environment === identity.environment,
  );
  if (operation === "exists")
    return {
      changes,
      data: {
        ...identity,
        existence:
          known === undefined ? "unknown" : known ? "present" : "absent",
        observedAt,
      },
    };
  const targeted = operation === "setTarget" || operation === "observeTarget";
  if (!["set", "observe", "setTarget", "observeTarget"].includes(operation))
    throw new Error("unsupported operation");
  const operationId = text(data, "operationId");
  const setting = operation === "set" || operation === "setTarget";
  const asked: Change | undefined = !setting
    ? undefined
    : targeted
      ? {
          ...identity,
          operationId,
          experiment: text(data, "experiment"),
          variant: text(data, "variant"),
        }
      : { ...identity, operationId, percentage: percentageOf(data) };
  if (setting && known !== true)
    throw new Error("the flag is not in the inventory");
  const recorded = changes.find((c) => c.operationId === operationId);
  if (setting && recorded && !sameChange(recorded, asked as Change))
    throw new Error("the operation id was used for another change");
  const next = setting && !recorded ? [...changes, asked as Change] : changes;
  const change = recorded ?? (setting ? asked : undefined);
  const current = next.findLast(
    (c) => c.flag === identity.flag && c.environment === identity.environment,
  );
  const matches =
    change !== undefined &&
    change.flag === identity.flag &&
    change.environment === identity.environment &&
    "experiment" in change === targeted &&
    (!targeted ||
      !("experiment" in data) ||
      ("experiment" in change &&
        change.experiment === data.experiment &&
        change.variant === data.variant));
  const state =
    matches && current?.operationId === change.operationId
      ? "applied"
      : "unknown";
  return {
    changes: next,
    data: {
      ...identity,
      operationId,
      ...(targeted
        ? {
            experiment:
              (data.experiment as string | undefined) ??
              (change && "experiment" in change
                ? change.experiment
                : "unknown"),
            variant:
              (data.variant as string | undefined) ??
              (change && "variant" in change ? change.variant : "unknown"),
          }
        : {
            percentage:
              change && "percentage" in change ? change.percentage : 0,
          }),
      state,
      observedAt,
    },
  };
}

const changeKeys = [
  "flag",
  "environment",
  "operationId",
  "percentage",
  "experiment",
  "variant",
] as const;

function sameChange(a: Change, b: Change): boolean {
  return changeKeys.every((key) => (a as Data)[key] === (b as Data)[key]);
}

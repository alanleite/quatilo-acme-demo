export type Target = Readonly<{
  service: string;
  environment: string;
  version: string;
  operationId: string;
}>;

export type Action = Target & Readonly<{ operation: "deploy" | "rollback" }>;

export type Operation = "deploy" | "rollback" | "observe";

const keys = ["service", "environment", "version", "operationId"] as const;

export function parseTarget(data: unknown): Target {
  const record = (data ?? {}) as Record<string, unknown>;
  for (const key of keys)
    if (typeof record[key] !== "string" || record[key] === "")
      throw new Error(`deploy request needs ${key}`);
  return {
    service: record.service as string,
    environment: record.environment as string,
    version: record.version as string,
    operationId: record.operationId as string,
  };
}

export function parseActions(value: unknown): readonly Action[] {
  if (!Array.isArray(value)) throw new Error("invalid deploy state");
  const actions = value.map((item) => {
    const operation = (item as { operation?: unknown })?.operation;
    if (operation !== "deploy" && operation !== "rollback")
      throw new Error("invalid deploy state");
    return { ...parseTarget(item), operation } as Action;
  });
  if (new Set(actions.map((a) => a.operationId)).size !== actions.length)
    throw new Error("invalid deploy state");
  return actions;
}

const same = (a: Target, b: Target) => keys.every((key) => a[key] === b[key]);

export function decide(
  actions: readonly Action[],
  operation: Operation,
  target: Target,
): Readonly<{ actions: readonly Action[]; state: "applied" | "unknown" }> {
  const recorded = actions.find((a) => a.operationId === target.operationId);
  if (operation === "observe")
    return {
      actions,
      state: recorded && same(recorded, target) ? "applied" : "unknown",
    };
  if (recorded) {
    if (recorded.operation !== operation || !same(recorded, target))
      throw new Error("the operation id was used for another effect");
    return { actions, state: "applied" };
  }
  return { actions: [...actions, { ...target, operation }], state: "applied" };
}

export type Alert = Readonly<{
  alertId: string;
  operationId: string;
  message: string;
}>;

type Data = Record<string, unknown>;

function text(data: Data, key: string): string {
  const value = data[key];
  if (typeof value !== "string" || value === "")
    throw new Error(`alerts request needs ${key}`);
  return value;
}

export function parseAlert(value: unknown): Alert {
  const data = (value ?? {}) as Data;
  return {
    alertId: text(data, "alertId"),
    operationId: text(data, "operationId"),
    message: text(data, "message"),
  };
}

export function handle(
  recorded: Alert | undefined,
  operation: string,
  raw: unknown,
  observedAt: string,
): Readonly<{ record?: Alert; data: Data }> {
  const data = (raw ?? {}) as Data;
  const alertId = text(data, "alertId");
  const operationId = text(data, "operationId");
  if (operation === "send") {
    const asked = parseAlert(data);
    if (
      recorded &&
      (recorded.alertId !== asked.alertId || recorded.message !== asked.message)
    )
      throw new Error("the operation id was used for another alert");
    return {
      ...(recorded ? {} : { record: asked }),
      data: { alertId, operationId, state: "sent", observedAt },
    };
  }
  if (operation !== "observe") throw new Error("unsupported operation");
  return {
    data: {
      alertId,
      operationId,
      state: recorded?.alertId === alertId ? "sent" : "unknown",
      observedAt,
    },
  };
}

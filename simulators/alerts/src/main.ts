import { createHash } from "node:crypto";
import { join } from "node:path";
import { handle, parseAlert } from "./alerts.ts";
import { readJson, stateFolder, withLock, writeJson } from "./disk.ts";

type Request = Readonly<{
  capability: string;
  version: number;
  operation: string;
  data: unknown;
}>;

export function createAlertsSimulator(
  folder: string | undefined,
  now: () => string = () => new Date().toISOString(),
) {
  return async (request: Request) => {
    if (request.operation === "manifest") return { ...request, data: null };
    if (request.capability !== "alerts")
      throw new Error("this package provides alerts");
    const root = await stateFolder(folder);
    const operationId = (request.data as { operationId?: unknown })
      ?.operationId;
    if (typeof operationId !== "string" || operationId === "")
      throw new Error("alerts request needs operationId");
    const name = createHash("sha256").update(operationId).digest("hex");
    const file = join(root, `alert-${name}.json`);
    return withLock(root, async () => {
      const saved = await readJson(file, undefined);
      const result = handle(
        saved === undefined ? undefined : parseAlert(saved),
        request.operation,
        request.data,
        now(),
      );
      if (result.record)
        await writeJson(file, { ...result.record, sentAt: now() });
      return { ...request, data: result.data };
    });
  };
}

export default function plugin(request: Request) {
  return createAlertsSimulator(process.env.ACME_ALERTS_STATE)(request);
}

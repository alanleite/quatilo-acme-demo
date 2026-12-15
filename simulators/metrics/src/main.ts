import { join } from "node:path";
import { readJson, stateFolder } from "./disk.ts";
import { handle, parseInventory } from "./metrics.ts";
import { parseReadings } from "./readings.ts";

type Request = Readonly<{
  capability: string;
  version: number;
  operation: string;
  data: unknown;
}>;

export function createMetricsSimulator(
  folder: string | undefined,
  now: () => string = () => new Date().toISOString(),
) {
  return async (request: Request) => {
    if (request.operation === "manifest") return { ...request, data: null };
    if (request.capability !== "metrics")
      throw new Error("this package provides metrics");
    const root = await stateFolder(folder);
    const listed = await readJson(join(root, "inventory.json"), undefined);
    const readings = parseReadings(
      await readJson(join(root, "readings.json"), []),
    );
    return {
      ...request,
      data: handle(
        listed === undefined ? undefined : parseInventory(listed),
        readings,
        request.operation,
        request.data,
        now(),
      ),
    };
  };
}

export default function plugin(request: Request) {
  return createMetricsSimulator(process.env.ACME_METRICS_STATE)(request);
}

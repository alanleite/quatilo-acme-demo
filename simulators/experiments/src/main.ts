import { join } from "node:path";
import { readJson, stateFolder, withLock, writeJson } from "./disk.ts";
import { handle, parseEntries } from "./experiments.ts";
import { parseReadings } from "./readings.ts";

type Request = Readonly<{
  capability: string;
  version: number;
  operation: string;
  data: unknown;
}>;

export function createExperimentsSimulator(
  folder: string | undefined,
  now: () => string = () => new Date().toISOString(),
) {
  return async (request: Request) => {
    if (request.operation === "manifest") return { ...request, data: null };
    if (request.capability !== "experiments")
      throw new Error("this package provides experiments");
    const root = await stateFolder(folder);
    const file = join(root, "state.json");
    return withLock(root, async () => {
      const entries = parseEntries(await readJson(file, []));
      const readings = parseReadings(
        await readJson(join(root, "readings.json"), []),
      );
      const result = handle(
        entries,
        readings,
        request.operation,
        request.data,
        now(),
      );
      if (result.entries !== entries) await writeJson(file, result.entries);
      return { ...request, data: result.data };
    });
  };
}

export default function plugin(request: Request) {
  return createExperimentsSimulator(process.env.ACME_EXPERIMENTS_STATE)(
    request,
  );
}

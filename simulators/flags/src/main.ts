import { join } from "node:path";
import { readJson, stateFolder, withLock, writeJson } from "./disk.ts";
import { handle, parseChanges, parseInventory } from "./flags.ts";

type Request = Readonly<{
  capability: string;
  version: number;
  operation: string;
  data: unknown;
}>;

export function createFlagsSimulator(
  folder: string | undefined,
  now: () => string = () => new Date().toISOString(),
) {
  return async (request: Request) => {
    if (request.operation === "manifest") return { ...request, data: null };
    if (request.capability !== "flags")
      throw new Error("this package provides flags");
    const root = await stateFolder(folder);
    const file = join(root, "state.json");
    return withLock(root, async () => {
      const changes = parseChanges(await readJson(file, []));
      const listed = await readJson(join(root, "inventory.json"), undefined);
      const result = handle(
        changes,
        listed === undefined ? undefined : parseInventory(listed),
        request.operation,
        request.data,
        now(),
      );
      if (result.changes !== changes) await writeJson(file, result.changes);
      return { ...request, data: result.data };
    });
  };
}

export default function plugin(request: Request) {
  return createFlagsSimulator(process.env.ACME_FLAGS_STATE)(request);
}

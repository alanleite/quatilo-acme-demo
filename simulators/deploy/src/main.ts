import { join } from "node:path";
import { decide, type Operation, parseActions, parseTarget } from "./deploy.ts";
import { readJson, stateFolder, withLock, writeJson } from "./disk.ts";

type Request = Readonly<{
  capability: string;
  version: number;
  operation: string;
  data: unknown;
}>;

const operations = ["deploy", "rollback", "observe"];

export function createDeploySimulator(
  folder: string | undefined,
  now: () => string = () => new Date().toISOString(),
) {
  return async (request: Request) => {
    if (request.operation === "manifest") return { ...request, data: null };
    if (request.capability !== "deploy")
      throw new Error("this package provides deploy");
    if (!operations.includes(request.operation))
      throw new Error("unsupported operation");
    const target = parseTarget(request.data);
    const root = await stateFolder(folder);
    const file = join(root, "state.json");
    return withLock(root, async () => {
      const actions = parseActions(await readJson(file, []));
      const result = decide(actions, request.operation as Operation, target);
      if (result.actions !== actions) await writeJson(file, result.actions);
      return {
        ...request,
        data: { ...target, state: result.state, observedAt: now() },
      };
    });
  };
}

export default function plugin(request: Request) {
  return createDeploySimulator(process.env.ACME_DEPLOY_STATE)(request);
}

import { cp, mkdir, realpath, writeFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";

const capabilities = ["deploy", "flags", "experiments", "metrics", "alerts"];
const environment = "test";
const service = "api";
const flag = "checkout";
const metrics = ["orders", "errors", "api-errors"];

export function readings(start: Date) {
  return Array.from({ length: 30 }, (_, minute) => {
    const at = new Date(start.getTime() + minute * 60_000).toISOString();
    const common = { at, environment, service, samples: 120 };
    return [
      { ...common, metric: "api-errors", value: 0.004 },
      ...["control", "treatment"].flatMap((variant, index) => [
        {
          ...common,
          variant,
          experiment: flag,
          metric: "orders",
          value: 0.36 + index * 0.04,
        },
        {
          ...common,
          variant,
          experiment: flag,
          metric: "errors",
          value: 0.003,
        },
      ]),
    ];
  }).flat();
}

export async function seed(folder: string, start: Date) {
  const workspace = await realpath(resolve(folder));
  const source = await realpath(join(import.meta.dir, "..", "workspace"));
  const between = relative(source, workspace);
  if (!between || (!between.startsWith(`..${sep}`) && between !== ".."))
    throw new Error("Seed a disposable copy of workspace/.");
  if (!Number.isFinite(start.getTime()))
    throw new Error("Invalid reading start time.");
  if (!(await Bun.file(join(workspace, "plugins", "plugins.yaml")).exists()))
    throw new Error("Expected a copied workspace with plugins/plugins.yaml.");

  const packages = join(workspace, "node_modules", "@acme");
  const state = join(workspace, ".simulators");
  const env = capabilities.map(
    (name) => `ACME_${name.toUpperCase()}_STATE="${join(state, name)}"`,
  );
  await writeFile(join(workspace, ".env"), `${env.join("\n")}\n`, {
    flag: "wx",
  });
  await mkdir(state);
  await mkdir(packages, { recursive: true });
  const json = (name: string, value: unknown) =>
    writeFile(join(state, name), `${JSON.stringify(value, null, 2)}\n`, {
      flag: "wx",
    });

  for (const name of capabilities) {
    const target = join(packages, `simulator-${name}`);
    await mkdir(target);
    for (const part of ["package.json", "src"])
      await cp(join(import.meta.dir, name, part), join(target, part), {
        recursive: true,
      });
    await mkdir(join(state, name));
  }
  const samples = readings(start);
  await json("flags/inventory.json", [{ flag, environment }]);
  await json(
    "metrics/inventory.json",
    metrics.map((metric) => ({ metric, service, environment })),
  );
  await json("metrics/readings.json", samples);
  await json(
    "experiments/readings.json",
    samples.filter((sample) => "variant" in sample),
  );
  return workspace;
}

if (import.meta.main) {
  const [folder, start, ...extra] = Bun.argv.slice(2);
  if (!folder || extra.length)
    throw new Error(
      "Usage: bun simulators/seed.ts <workspace-copy> [reading-start-ISO]",
    );
  console.log(
    `Installed the simulators in ${await seed(folder, start ? new Date(start) : new Date())}`,
  );
}

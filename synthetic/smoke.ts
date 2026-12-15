import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { readings } from "../simulators/seed.ts";
import { buildImage } from "./image.ts";
import { model, opencodeJson, original } from "./prepare.ts";
import type { Field, OutputField } from "./provider.ts";
import { rolloutProblems } from "./rollout-contract.ts";

const workspace = resolve(process.argv[2] ?? original);
const image = process.argv[3] ?? buildImage();
const file = (path: string) => Bun.file(join(workspace, path)).text();
const flow = Bun.YAML.parse(await file("flows/change.yaml")) as {
  id: string;
  name: string;
  version: number;
  steps: {
    id: string;
    name: string;
    skills: { start: string };
    fields: Field[];
  }[];
};
const spec = flow.steps.find((step) => step.id === "spec");
if (spec === undefined) throw new Error("workspace has no change/spec step");

const skill = await file(`.opencode/skills/${spec.skills.start}/SKILL.md`);
const output = "/run/output/files";
const request = {
  kind: "start",
  artifact: "smoke-artifact",
  flowRun: {
    id: "smoke-run",
    flow: { id: flow.id, name: flow.name, version: flow.version },
  },
  step: { id: spec.id, name: spec.name, version: 1 },
  catalog: Bun.YAML.parse(await file("catalog.yaml")),
  fields: spec.fields.map((field) => ({
    ...field,
    readOnly: field.readOnly ?? false,
    required: field.required ?? false,
    declared: true,
  })),
  finishedSteps: [],
  history: [],
  problems: null,
  generationFiles: [],
  output,
};
const prompt =
  `<skill_content name="${spec.skills.start}">\n${skill}\n</skill_content>\n\n` +
  `${await file("round.md")}\n\n${JSON.stringify(request)}`;
const local = mkdtempSync(resolve(import.meta.dir, "../.synthetic-smoke-"));
const container = `acme-synthetic-smoke-${randomUUID()}`;
try {
  const config = join(local, "opencode.json");
  const files = join(local, "files");
  mkdirSync(files);
  await Bun.write(config, opencodeJson(await file("opencode.json")));
  const run = spawnSync(
    "docker",
    [
      "run",
      "--rm",
      "--name",
      container,
      "--network",
      "none",
      "--read-only",
      "--tmpfs",
      "/tmp",
      "--cap-drop",
      "ALL",
      "--security-opt",
      "no-new-privileges",
      "--user",
      `${process.getuid?.() ?? 0}:${process.getgid?.() ?? 0}`,
      "--env",
      "HOME=/tmp/home",
      "--workdir",
      "/run/workspace",
      "--mount",
      `type=bind,src=${config},dst=/run/workspace/opencode.json,readonly`,
      "--mount",
      `type=bind,src=${files},dst=${output}`,
      image,
      "run",
      "--standalone",
      "--model",
      model,
      "--format",
      "json",
      "--",
      prompt,
    ],
    { encoding: "utf8", timeout: 60_000 },
  );
  if (run.status !== 0 || run.stdout.includes('"type":"error"'))
    throw new Error(
      `OpenCode round failed:\n${run.error ?? ""}\n${run.stderr}\n${run.stdout}`,
    );
  const result = (name: string) => Bun.file(join(files, name));
  for (const name of ["fields.json", "spec.md", "rollout.json"])
    if (!(await result(name).exists()))
      throw new Error(
        `OpenCode did not write ${name}:\n${run.stderr}\n${run.stdout}`,
      );
  const { fields } = (await result("fields.json").json()) as {
    fields: OutputField[];
  };
  if (
    JSON.stringify(fields.map((field) => field.name)) !==
      JSON.stringify(request.fields.map((field) => field.name)) ||
    fields.some(
      (field) =>
        !field.readOnly || (field.required && field.value === undefined),
    )
  )
    throw new Error("OpenCode did not fill the declared spec fields");
  if (!(await result("spec.md").text()).trim())
    throw new Error("spec.md is empty");
  const declaration = await result("rollout.json").json();
  const problems = rolloutProblems(declaration);
  if (problems.length > 0) throw new Error(problems.join("\n"));
  const service = Bun.YAML.parse(await file("services/api.yaml")) as {
    id: string;
    launchGuardrail: { metric: string; limit: number };
  };
  const protections = declaration.protectionMetrics.map(
    (metric: { name: string }) => metric.name,
  );
  const sampleMetrics = new Set(
    readings(new Date(0))
      .filter(
        (sample) =>
          sample.service === declaration.service &&
          sample.environment === declaration.environment,
      )
      .map((sample) => sample.metric),
  );
  const thresholds = String(
    fields.find((field) => field.name === "rollback-threshold")?.value ?? "",
  );
  if (
    declaration.service !== service.id ||
    declaration.flag !== "checkout" ||
    ![
      declaration.productMetric.name,
      ...protections,
      service.launchGuardrail.metric,
    ].every((metric) => sampleMetrics.has(metric)) ||
    protections.includes(service.launchGuardrail.metric) ||
    !thresholds.includes(service.launchGuardrail.metric) ||
    !thresholds.includes(String(service.launchGuardrail.limit))
  )
    throw new Error(
      "the approval pair does not match the simulator inventory and service guardrail",
    );
  if (
    fields.some((field) => field.value === "mockup.html") &&
    !(await result("mockup.html").exists())
  )
    throw new Error("OpenCode did not write the referenced mockup");
  console.log(
    `${image}: OpenCode wrote ${fields.length} declared fields and a valid spec.md / rollout.json pair`,
  );
} finally {
  spawnSync("docker", ["rm", "-f", container], { stdio: "ignore" });
  rmSync(local, { recursive: true, force: true });
}

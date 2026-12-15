import { afterEach, expect, test } from "bun:test";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createAlertsSimulator } from "./alerts/src/main.ts";
import { createDeploySimulator } from "./deploy/src/main.ts";
import { createExperimentsSimulator } from "./experiments/src/main.ts";
import { createFlagsSimulator } from "./flags/src/main.ts";
import { createMetricsSimulator } from "./metrics/src/main.ts";
import { seed } from "./seed.ts";

const source = join(import.meta.dir, "..", "workspace");
const start = "2026-01-01T00:00:00.000Z";
const end = "2026-01-01T00:05:00.000Z";
const now = () => end;
const target = { service: "api", environment: "test" };
const flag = { flag: "checkout", environment: "test" };
const split = {
  experiment: "checkout",
  operationId: "split",
  variants: ["control", "treatment"],
  allocations: [50, 50],
  flag: flag.flag,
  treatment: "treatment",
};
const evidence = {
  windowStart: start,
  windowEnd: end,
  minimumSample: 100,
  rules: ["sample-imbalance"],
};
let trial: string | undefined;

afterEach(async () => {
  if (trial) await rm(trial, { recursive: true, force: true });
  trial = undefined;
});

test("a fresh workspace supports the checkout rollout and records operations once", async () => {
  trial = await mkdtemp(join(tmpdir(), "acme-simulators-"));
  const workspace = join(trial, "workspace");
  await cp(source, workspace, { recursive: true });
  await seed(workspace, new Date(start));
  await expect(seed(workspace, new Date(start))).rejects.toThrow("EEXIST");
  await expect(seed(source, new Date(start))).rejects.toThrow(
    "disposable copy",
  );
  const state = (name: string) => join(workspace, ".simulators", name);
  const installed = async (name: string) => {
    const { default: plugin } = await import(
      join(
        workspace,
        "node_modules",
        "@acme",
        `simulator-${name}`,
        "src",
        "main.ts",
      )
    );
    const request = {
      capability: name,
      version: 1,
      operation: "manifest",
      data: null,
    };
    expect(await plugin(request)).toEqual(request);
  };
  await Promise.all(
    ["deploy", "flags", "experiments", "metrics", "alerts"].map(installed),
  );

  const deploy = createDeploySimulator(state("deploy"), now);
  const flags = createFlagsSimulator(state("flags"), now);
  const experiments = createExperimentsSimulator(state("experiments"), now);
  const metrics = createMetricsSimulator(state("metrics"), now);
  const alerts = createAlertsSimulator(state("alerts"), now);
  const invoke = (
    provider:
      | typeof deploy
      | typeof flags
      | typeof experiments
      | typeof metrics
      | typeof alerts,
    capability: string,
    operation: string,
    data: unknown,
  ) => provider({ capability, version: 1, operation, data });

  const release = {
    ...target,
    operationId: "deploy-1",
    version: "test-revision",
  };
  expect(
    (await invoke(deploy, "deploy", "observe", release)).data,
  ).toMatchObject({ state: "unknown" });
  await Promise.all([
    invoke(deploy, "deploy", "deploy", release),
    invoke(deploy, "deploy", "deploy", release),
  ]);
  expect(
    await Bun.file(join(state("deploy"), "state.json")).json(),
  ).toHaveLength(1);
  await expect(
    invoke(deploy, "deploy", "deploy", { ...release, version: "other" }),
  ).rejects.toThrow("operation id");

  expect((await invoke(flags, "flags", "exists", flag)).data).toMatchObject({
    existence: "present",
  });
  const targeted = {
    ...flag,
    experiment: "checkout",
    variant: "treatment",
    operationId: "target",
  };
  await invoke(flags, "flags", "setTarget", targeted);
  expect(
    (await invoke(flags, "flags", "observeTarget", targeted)).data,
  ).toMatchObject({ state: "applied" });
  await invoke(flags, "flags", "set", {
    ...flag,
    percentage: 0,
    operationId: "rollback",
  });
  expect(
    (await invoke(flags, "flags", "observeTarget", targeted)).data,
  ).toMatchObject({ state: "unknown" });

  await invoke(experiments, "experiments", "configureSplit", split);
  const subject = { experiment: split.experiment, subject: "shopper-1" };
  const assignment = await invoke(
    experiments,
    "experiments",
    "assignSplit",
    subject,
  );
  expect(
    await invoke(experiments, "experiments", "assignSplit", subject),
  ).toEqual(assignment);
  expect(
    (
      await invoke(experiments, "experiments", "observeResults", {
        ...target,
        ...evidence,
        experiment: split.experiment,
        variants: split.variants,
        metric: "orders",
      })
    ).data,
  ).toMatchObject({
    groups: [
      { variant: "control", sampleCount: 600 },
      { variant: "treatment", sampleCount: 600 },
    ],
  });
  const stop = { experiment: split.experiment, operationId: "end" };
  await invoke(experiments, "experiments", "end", stop);
  expect(
    (await invoke(experiments, "experiments", "observeEnd", stop)).data,
  ).toMatchObject({ state: "ended" });

  const guardrail = { ...target, ...evidence, metric: "api-errors" };
  expect(
    (await invoke(metrics, "metrics", "observeEvidence", guardrail)).data,
  ).toMatchObject({
    sampleCount: 600,
    anomalies: [{ rule: "sample-imbalance", state: "clear" }],
  });
  await expect(
    invoke(metrics, "metrics", "observeEvidence", {
      ...guardrail,
      windowEnd: "2026-01-01T00:06:00.000Z",
    }),
  ).rejects.toThrow("has not ended");

  const alert = { alertId: "guardrail", operationId: "notify" };
  expect((await invoke(alerts, "alerts", "observe", alert)).data).toMatchObject(
    { state: "unknown" },
  );
  await invoke(alerts, "alerts", "send", {
    ...alert,
    message: "The launch is paused.",
  });
  expect((await invoke(alerts, "alerts", "observe", alert)).data).toMatchObject(
    { state: "sent" },
  );
  await expect(
    invoke(alerts, "alerts", "send", { ...alert, message: "Different alert." }),
  ).rejects.toThrow("operation id");
});

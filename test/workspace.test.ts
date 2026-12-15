import { expect, test } from "bun:test";
import navigation from "../src/adapters/page/navigation.json";
import playbook from "../src/adapters/page/playbook.json";
import type { StepSource } from "../src/domain/playbook.ts";

const workspace = new URL("../workspace/", import.meta.url);

async function readYaml<T>(path: string): Promise<T> {
  const contents = await Bun.file(new URL(path, workspace)).text();
  return Bun.YAML.parse(contents) as T;
}

test("the bundled navigation and playbook point to the example workspace", async () => {
  const flowIds = new Set([
    ...navigation.journey,
    ...Object.values(playbook.roles),
    ...navigation.stages.flatMap((stage) =>
      stage.sections.flatMap(({ flows }) => flows),
    ),
  ]);
  const flows = new Map(
    await Promise.all(
      [...flowIds].map(async (id) => {
        const flow = await readYaml<{
          id: string;
          steps: { id: string; fields: { name: string }[] }[];
        }>(`flows/${id}.yaml`);
        expect(flow.id).toBe(id);
        return [id, flow.steps] as const;
      }),
    ),
  );
  const findStep = (flow: string, step: string) =>
    flows.get(flow)?.find(({ id }) => id === step);
  const fieldSources: StepSource[] = [
    playbook.statement,
    playbook.evidence,
    playbook.decision,
    { ...playbook.decision, field: playbook.decision.rationale },
    playbook.riskFlags,
    ...Object.values(playbook.squares).filter((source) => "flow" in source),
  ];
  for (const source of fieldSources) {
    const fields = findStep(source.flow, source.step)?.fields.map(
      ({ name }) => name,
    );
    expect(fields).toContain(source.field);
    if (source.fallback) expect(fields).toContain(source.fallback.field);
  }
  for (const { flow, step } of [
    ...navigation.stages.flatMap(({ board }) => board),
    ...navigation.meters,
  ]) {
    expect(findStep(flow, step)).toBeDefined();
  }
  for (const source of Object.values(playbook.squares)) {
    if (!("execution" in source)) continue;
    const execution = await readYaml<{
      id: string;
      steps: { id: string }[];
    }>(`executions/${source.execution}.yaml`);
    expect(execution.id).toBe(source.execution);
    expect(execution.steps.map(({ id }) => id)).toContain(source.validation);
  }
});

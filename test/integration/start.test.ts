import { expect, test } from "bun:test";
import { readSteps, startFlow } from "../../src/adapters/page/start.ts";
import { isApiRefusal } from "../../src/domain/api.ts";
import type { StudioApi } from "../../src/ports.ts";
import { createFakeStudioApi } from "../../src/testing/studio-api.fake.ts";
import { password } from "../../src/testing/workspace.ts";

async function signedIn() {
  const api = createFakeStudioApi();
  const session = await api.signIn("maya", password);
  if (isApiRefusal(session)) throw new Error("sign-in");
  return { api, token: session.token };
}

test("starting a flow on a new artifact opens its first step", async () => {
  const { api, token } = await signedIn();
  const route = await startFlow(api, token, "form", null);
  expect(isApiRefusal(route)).toBe(false);
  if (isApiRefusal(route) || route.screen !== "step")
    throw new Error("no step route");
  expect(route.step).toBe("ask");
  const step = await api.step(token, route.flowRun, route.step);
  expect(isApiRefusal(step)).toBe(false);
});

test("a start Studio refuses answers the refusal and opens nothing", async () => {
  const { api, token } = await signedIn();
  const flows = await api.flows(token);
  if (isApiRefusal(flows)) throw new Error("flows");
  const needing = flows.flows.find((f) => f.requires.length > 0);
  if (needing === undefined)
    throw new Error("the fake has no flow with requirements");
  const answer = await startFlow(api, token, needing.id, null);
  expect(isApiRefusal(answer)).toBe(true);
  const unknown = await startFlow(api, token, "missing", null);
  expect(isApiRefusal(unknown)).toBe(true);
});

test("a start whose artifact cannot be read opens the hypothesis", async () => {
  const { api, token } = await signedIn();
  const blind: StudioApi = {
    ...api,
    artifact: async () => ({
      kind: "api-refusal",
      status: 0,
      code: "unreachable",
      message: "Studio does not answer",
      problems: [],
    }),
  };
  const route = await startFlow(blind, token, "form", null);
  expect(route).toMatchObject({ screen: "hypothesis" });
});

test("reading several steps answers each, a refused one as null", async () => {
  const { api, token } = await signedIn();
  const route = await startFlow(api, token, "form", null);
  if (isApiRefusal(route) || route.screen !== "step") throw new Error("start");
  const reads = await readSteps(api, token, [
    { artifact: "a", flowRun: route.flowRun, step: route.step },
    { artifact: "a", flowRun: "missing", step: "ask" },
  ]);
  expect(reads[0]?.step?.step.id).toBe("ask");
  expect(reads[1]?.step).toBeNull();
});

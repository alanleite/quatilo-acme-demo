// performReaction on the fake (CI-002, SC-004): the reaction waits for every
// save, and a refused save stops it.
import { expect, test } from "bun:test";
import { performReaction } from "../../src/adapters/page/reaction.ts";
import {
  type ApiRefusal,
  apiRefusal,
  isApiRefusal,
} from "../../src/domain/api.ts";
import type { StudioApi } from "../../src/ports.ts";
import { createFakeStudioApi } from "../../src/testing/studio-api.fake.ts";
import { password } from "../../src/testing/workspace.ts";

async function started() {
  const api = createFakeStudioApi();
  const session = await api.signIn("maya", password);
  if (isApiRefusal(session)) throw new Error("sign-in");
  const run = await api.startFlowRun(session.token, "form", null);
  if (isApiRefusal(run)) throw new Error("start");
  return { api, token: session.token, ...run };
}

/** The fake with its saves held until released, and every call recorded. */
function held(api: StudioApi) {
  const calls: string[] = [];
  const releases: (() => void)[] = [];
  const wrapped: StudioApi = {
    ...api,
    saveInput: async (...args) => {
      calls.push(`save ${args[3]}`);
      await new Promise<void>((release) => releases.push(release));
      return api.saveInput(...args);
    },
    react: async (...args) => {
      calls.push(`react ${args[4]}`);
      return api.react(...args);
    },
  };
  return { api: wrapped, calls, releases };
}

const tick = () => new Promise((done) => setTimeout(done, 5));

test("no reaction is sent while a save waits for Studio; it follows once the save is accepted", async () => {
  const s = await started();
  const h = held(s.api);
  const done = performReaction(
    h.api,
    s.token,
    s.flowRun,
    "ask",
    {
      saves: [
        { field: "topic", value: "Checkout" },
        { field: "count", value: 3 },
      ],
      react: "approve",
      version: 1,
    },
    0,
  );
  await tick();
  expect(h.calls).toEqual(["save topic"]);
  h.releases[0]?.();
  await tick();
  expect(h.calls).toEqual(["save topic", "save count"]);
  h.releases[1]?.();
  expect(await done).toEqual({ state: "finished" });
  expect(h.calls).toEqual(["save topic", "save count", "react approve"]);
  const step = await s.api.step(s.token, s.flowRun, "ask");
  expect(isApiRefusal(step) ? step.code : step.step.state).toBe("finished");
});

test("a refused save stops the reaction and answers the refusal", async () => {
  const s = await started();
  const calls: string[] = [];
  const refusing: StudioApi = {
    ...s.api,
    saveInput: async (...args) => {
      calls.push(`save ${args[3]}`);
      return apiRefusal(409, "stale-version", "stale");
    },
    react: async (...args) => {
      calls.push("react");
      return s.api.react(...args);
    },
  };
  const answer = (await performReaction(refusing, s.token, s.flowRun, "ask", {
    saves: [{ field: "topic", value: "Checkout" }],
    react: "approve",
    version: 1,
  })) as ApiRefusal;
  expect(answer.code).toBe("stale-version");
  expect(calls).toEqual(["save topic"]);
});

test("a refused reaction is answered as it came", async () => {
  const s = await started();
  const answer = await performReaction(s.api, s.token, s.flowRun, "ask", {
    saves: [],
    react: "approve",
    version: 1,
  });
  expect(isApiRefusal(answer) && answer.code).toBe("required-input");
});

test("when another person changes the selection during saves, the inputs are saved but the reaction waits for a fresh confirmation", async () => {
  const s = await started();
  const leo = await s.api.signIn("leo", password);
  if (isApiRefusal(leo)) throw new Error(leo.code);
  const attached = await s.api.attachFile(
    leo.token,
    s.artifact,
    new File(["evidence"], "evidence.txt"),
    "upload",
  );
  if (isApiRefusal(attached)) throw new Error(attached.code);
  const shown = await s.api.step(s.token, s.flowRun, "ask");
  if (isApiRefusal(shown)) throw new Error(shown.code);
  const h = held(s.api);
  const done = performReaction(
    h.api,
    s.token,
    s.flowRun,
    "ask",
    {
      saves: [{ field: "topic", value: "Checkout" }],
      react: "approve",
      version: 1,
    },
    shown.selectionRevision,
  );
  await tick();
  await s.api.considerFile(
    leo.token,
    s.artifact,
    attached.id,
    false,
    "exclude",
  );
  h.releases[0]?.();
  expect(await done).toMatchObject({ code: "stale-selection" });
  expect(h.calls).toEqual(["save topic"]);
  const current = await s.api.step(s.token, s.flowRun, "ask");
  if (isApiRefusal(current)) throw new Error(current.code);
  expect(current.consideredFiles).toEqual([]);
  expect(current.current?.fields[0]?.input).toBe("Checkout");
  expect(current.current?.reactions).toEqual([]);
  expect(
    await performReaction(
      h.api,
      s.token,
      s.flowRun,
      "ask",
      {
        saves: [],
        react: "approve",
        version: 1,
      },
      current.selectionRevision,
    ),
  ).toEqual({ state: "finished" });
});

test("a change after the step reread is refused by Studio using the revision already shown", async () => {
  const s = await started();
  const api: StudioApi = {
    ...s.api,
    react: async (...args) => {
      expect(args[5]).toBe(0);
      await s.api.attachFile(
        s.token,
        s.artifact,
        new File(["evidence"], "evidence.txt"),
        "upload",
      );
      return s.api.react(...args);
    },
  };
  expect(
    await performReaction(
      api,
      s.token,
      s.flowRun,
      "ask",
      {
        saves: [{ field: "topic", value: "Checkout" }],
        react: "approve",
        version: 1,
      },
      0,
    ),
  ).toMatchObject({ code: "stale-selection" });
  const current = await s.api.step(s.token, s.flowRun, "ask");
  expect(current).toMatchObject({
    selectionRevision: 1,
    consideredFiles: [{ name: "evidence.txt" }],
    current: { reactions: [] },
  });
});

test("a Studio without a library still saves pending inputs and accepts a reaction without a selection revision", async () => {
  const s = await started();
  const api: StudioApi = {
    ...s.api,
    step: async (...args) => {
      const answer = await s.api.step(...args);
      if (isApiRefusal(answer)) return answer;
      const {
        selectionRevision: _revision,
        consideredFiles: _files,
        ...legacy
      } = answer;
      return legacy;
    },
    react: (...args) => {
      expect(args[5]).toBeUndefined();
      return s.api.react(...args);
    },
  };
  expect(
    await performReaction(api, s.token, s.flowRun, "ask", {
      saves: [{ field: "topic", value: "Checkout" }],
      react: "approve",
      version: 1,
    }),
  ).toEqual({ state: "finished" });
});

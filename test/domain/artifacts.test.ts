import { expect, test } from "bun:test";
import type { Artifact } from "../../src/domain/api.ts";
import {
  artifactName,
  artifactRows,
  chosenFlow,
  currentStep,
  finishedFlows,
  initials,
  moment,
  nextStep,
  startOptions,
  stepNav,
} from "../../src/domain/artifacts.ts";
import {
  finishedIdeaArtifact,
  flows,
  ideaArtifact,
  otherArtifact,
} from "../../src/testing/fixtures.ts";

const bare: Artifact = {
  id: "aaaaaaaa-bbbb",
  createdBy: "leo",
  createdAt: "2026-12-08T15:00:00.000Z",
  flows: [],
  flowRuns: [],
};

const finished: Artifact = {
  ...ideaArtifact,
  id: "ffffffff-1",
  createdAt: "2026-12-07T10:00:00.000Z",
  flowRuns: ideaArtifact.flowRuns.map((r) => ({
    ...r,
    state: "finished" as const,
    finishedAt: "2026-12-07T11:00:00.000Z",
    steps: r.steps.map((s) => ({ ...s, state: "finished" as const })),
  })),
};

test("rows are newest first, named by their first flow and id, with what they are on", () => {
  const rows = artifactRows([finished, ideaArtifact, bare]);
  expect(rows.map((r) => r.name)).toEqual([
    "aaaaaaaa",
    "Idea · 3f2a1c9e",
    "Idea · ffffffff",
  ]);
  expect(rows.map((r) => r.status)).toEqual([
    "No flow",
    "Idea: Shape the idea · Open",
    "Idea: finished",
  ]);
  expect(rows[1]?.open).toEqual({
    flowRun: ideaArtifact.flowRuns[0]?.id,
    step: "shape",
  });
  expect(rows[2]?.open).toBeNull();
  expect(rows.map((r) => r.tone)).toEqual(["neutral", "purple", "green"]);
  expect(artifactName(bare)).toBe("aaaaaaaa");
});

test("a flow run is on its first unfinished step, else its last", () => {
  const run = ideaArtifact.flowRuns[0];
  if (!run) throw new Error("fixture");
  expect(currentStep(run)?.id).toBe("shape");
  expect(currentStep(finished.flowRuns[0] as never)?.id).toBe("shape");
  expect(stepNav(run, "describe").map((s) => [s.id, s.state, s.label])).toEqual(
    [
      ["describe", "active", "Finished"],
      ["shape", "waiting", "Open"],
    ],
  );
  expect(stepNav(run, "shape").map((s) => s.state)).toEqual(["done", "active"]);
});

test("a new artifact offers only flows without requirements; refused files are listed", () => {
  expect(startOptions(flows, null)).toEqual({
    flows: flows.flows.filter((f) => f.id === "idea"),
    reason: null,
    note: "Change depends on Idea.",
    blocked: [],
    refused: flows.refused,
  });
  const onlyRequiring = {
    flows: flows.flows.filter((f) => f.id === "change"),
    refused: [],
  };
  expect(startOptions(onlyRequiring, null).flows).toEqual([]);
  expect(startOptions(onlyRequiring, null).reason).toBe(
    "Every flow depends on another; start from an initiative.",
  );
});

test("an artifact offers what its startable list allows, and says why the others cannot start", () => {
  const done = startOptions(flows, finishedIdeaArtifact);
  expect(done.flows.map((f) => f.id)).toEqual(["change"]);
  expect(done.blocked).toEqual([
    {
      id: "idea",
      name: "Idea",
      why: "Already ran on this initiative.",
    },
  ]);
  const other = startOptions(flows, otherArtifact);
  expect(other.flows.map((f) => f.id)).toEqual(["idea"]);
  expect(other.blocked).toEqual([
    {
      id: "change",
      name: "Change",
      why: "Depends on Idea.",
    },
  ]);
  const going = startOptions(flows, ideaArtifact);
  expect(going.flows).toEqual([]);
  expect(going.blocked).toEqual([]);
  expect(going.reason).toBe("A flow is in progress.");
  expect(
    startOptions(flows, { ...otherArtifact, startable: undefined }).flows,
  ).toEqual([]);
  expect(finishedFlows(finishedIdeaArtifact)).toEqual(["Idea"]);
  expect(finishedFlows(ideaArtifact)).toEqual([]);
});

test("a chosen flow no longer offered is not started; the first offered one is", () => {
  const done = startOptions(flows, finishedIdeaArtifact);
  expect(chosenFlow(done, "change")).toBe("change");
  expect(chosenFlow(done, "idea")).toBe("change");
  expect(chosenFlow(done, null)).toBe("change");
  expect(chosenFlow(startOptions(flows, ideaArtifact), "change")).toBeNull();
});

test("an empty or refused workspace says so", () => {
  expect(startOptions({ flows: [], refused: flows.refused }, null).reason).toBe(
    "No valid flow in the workspace.",
  );
  expect(startOptions({ flows: [], refused: [] }, null).reason).toBe(
    "The workspace has no flows.",
  );
});

test("the step after a step, and none after the last", () => {
  const run = ideaArtifact.flowRuns[0];
  if (!run) throw new Error("fixture");
  expect(nextStep(run, "describe")).toBe("shape");
  expect(nextStep(run, "shape")).toBeNull();
  expect(nextStep(run, "nothing")).toBeNull();
});

test("initials and times", () => {
  expect(["maya", "maya.chen", "sam_rivera", "x"].map(initials)).toEqual([
    "MA",
    "MC",
    "SR",
    "X",
  ]);
  // Viewer's local time, UTC in tests.
  expect(moment("2026-12-08T14:32:10.000Z")).toBe("Dec 8, 2026, 2:32 PM");
  expect(moment("2026-12-09T01:05:00.000Z")).toBe("Dec 9, 2026, 1:05 AM");
  expect(moment("not a time")).toBe("not a time");
});

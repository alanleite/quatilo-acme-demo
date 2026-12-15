import { expect, test } from "bun:test";
import {
  describeArtifactEvent,
  emptyEvents,
  reduceArtifactEvent,
} from "../../src/domain/artifact-events.ts";
import { executionRuns, restartActivity } from "../../src/executions/model.ts";

test("events advance in order, ignore repeats and show failures", () => {
  const event = {
    position: "3",
    type: "execution-step.ended",
    time: "2026-12-08T10:00:00Z",
    artifact: "artifact",
    step: "test",
    start: 1,
    outcome: "failed",
    need: null,
  } as const;
  const state = reduceArtifactEvent(emptyEvents, event);
  expect(state.position).toBe("3");
  expect(reduceArtifactEvent(state, event)).toBe(state);
  expect(describeArtifactEvent(event)).toBe("test: failed (attempt 1)");
  expect(describeArtifactEvent({ ...event, start: 2 })).toBe(
    "test: failed (attempt 2)",
  );
});

test("a title edit is a line of the activity, with the person and the new title (PR #59)", () => {
  const event = {
    position: "9",
    type: "artifact.title-changed",
    time: "2026-12-09T19:30:00Z",
    artifact: "a",
    title: "Alert when delivery falls behind",
    person: "leo",
  } as const;
  expect(describeArtifactEvent(event)).toBe(
    "leo changed the title to “Alert when delivery falls behind”",
  );
  expect(
    describeArtifactEvent(
      { ...event, type: "version.approved", step: "frame", number: 2 },
      (id) => (id === "frame" ? "Frame the bet" : id),
    ),
  ).toBe("leo approved Frame the bet (v2)");
  expect(
    describeArtifactEvent(
      { ...event, type: "flow-run.finished", flow: "bet" },
      (id) => (id === "bet" ? "Aposta" : id),
    ),
  ).toBe("Aposta finished");
});

test("archive and run-again requests read in the app's words (Quatilo #73, #74)", () => {
  const base = {
    position: "1",
    time: "2026-12-11T00:00:00Z",
    artifact: "a",
    person: "maya",
  } as const;
  expect(describeArtifactEvent({ ...base, type: "artifact.archived" })).toBe(
    "maya archived it",
  );
  expect(describeArtifactEvent({ ...base, type: "artifact.unarchived" })).toBe(
    "maya unarchived it",
  );
  const restart = {
    ...base,
    type: "execution-run.restart-requested",
    executionRun: "e1",
    execution: {
      id: "implement",
      name: "Implement the approved plan",
      version: 1,
    },
    mode: "from-scratch",
  } as const;
  expect(describeArtifactEvent(restart)).toBe(
    "maya asked to run again: Implement the approved plan (from scratch)",
  );
  expect(
    describeArtifactEvent({ ...restart, mode: "continue" }, (id) =>
      id === "implement" ? "Implement the approved plan" : id,
    ),
  ).toBe("maya asked to run again: Implement the approved plan (continuing)");
  expect(
    describeArtifactEvent({
      ...restart,
      execution: "implement",
      note: "private",
    }),
  ).toBe("maya asked to run again: implement (from scratch)");
  expect(
    describeArtifactEvent({
      ...base,
      type: "artifact.archived",
      person: undefined,
    } as never),
  ).toBe("Someone archived it");
});

test("an accepted restart needs matching activity after the request cursor and a new start", () => {
  const base = { time: "2026-12-08T10:00:00Z", artifact: "a" } as const;
  const request = { run: "first", since: "99" };
  const asked = {
    ...base,
    position: "100",
    type: "execution-run.restart-requested",
    executionRun: "first",
    execution: "implement",
    mode: "from-scratch",
  } as const;
  const started = {
    ...base,
    position: "102",
    type: "execution-run.started",
    executionRun: "fresh",
    execution: { id: "implement", name: "Implement", version: 1 },
  } as const;
  expect(restartActivity([{ ...asked, position: "98" }], request)).toBeNull();
  expect(
    restartActivity([{ ...asked, executionRun: "other" }], request),
  ).toBeNull();
  expect(restartActivity([asked], request)).toBe("waiting");
  expect(executionRuns([asked])).toEqual([]);
  expect(
    restartActivity([asked, { ...started, executionRun: "first" }], request),
  ).toBe("waiting");
  expect(
    restartActivity(
      [asked, { ...started, execution: { id: "other" } }],
      request,
    ),
  ).toBe("waiting");
  expect(
    restartActivity(
      [asked, { ...started, type: "execution-run.cancelled" }],
      request,
    ),
  ).toBe("waiting");
  expect(restartActivity([asked, started], request)).toBe("started");
});

test("historical continue requests do not create or supersede a from-scratch wait", () => {
  const asked = {
    time: "2026-12-08T10:00:00Z",
    artifact: "a",
    position: "100",
    type: "execution-run.restart-requested",
    executionRun: "first",
    execution: "implement",
    mode: "from-scratch",
  } as const;
  const historical = { ...asked, position: "101", mode: "continue" };
  expect(restartActivity([historical])).toBeNull();
  expect(
    restartActivity([historical], { run: "first", since: "99" }),
  ).toBeNull();
  expect(restartActivity([asked, historical])).toBe("waiting");
});

test("archival supersedes a pending restart even before its request is projected", () => {
  const base = { time: "2026-12-08T10:00:00Z", artifact: "a" } as const;
  const asked = {
    ...base,
    position: "100",
    type: "execution-run.restart-requested",
    executionRun: "first",
    execution: "implement",
    mode: "from-scratch",
  } as const;
  const archived = { ...base, position: "102", type: "artifact.archived" };
  const unarchived = { ...base, position: "103", type: "artifact.unarchived" };
  const request = { run: "first", since: "99" };
  expect(restartActivity([asked, archived, unarchived])).toBe("archived");
  expect(
    restartActivity([
      asked,
      archived,
      unarchived,
      {
        ...base,
        position: "104",
        type: "execution-run.started",
        executionRun: "later",
        execution: { id: "implement" },
      },
    ]),
  ).toBe("archived");
  expect(restartActivity([asked, archived], request)).toBe("archived");
  expect(restartActivity([archived], request)).toBe("archived");
  expect(restartActivity([archived], { ...request, since: "102" })).toBeNull();
  expect(
    restartActivity([{ ...archived, position: "99" }, asked], request),
  ).toBe("waiting");
});

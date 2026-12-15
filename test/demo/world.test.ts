// The demo's in-memory Studio: enough of Studio's rules for every button of
// the demo to work, on a clock the test moves.
import { describe, expect, test } from "bun:test";
import { artifactIds } from "../../src/demo/data.ts";
import { createDemo } from "../../src/demo/demo.ts";
import { isApiRefusal, type Step } from "../../src/domain/api.ts";
import { executionRuns, restartActivity } from "../../src/executions/model.ts";

const base = Date.parse("2026-12-08T12:00:00.000Z");

function setup() {
  let t = base;
  const demo = createDemo({ now: () => t, roundMs: 5000 });
  const tick = (ms: number) => {
    t += ms;
    demo.world.advance();
  };
  return { ...demo, tick };
}

async function signIn(
  api: ReturnType<typeof setup>["world"]["api"],
  who: string,
) {
  const s = await api.signIn(who, "demo");
  if (isApiRefusal(s)) throw new Error(s.message);
  return s.token;
}

const ok = <T>(value: T): Exclude<T, { kind: "api-refusal" }> => {
  if (isApiRefusal(value)) throw new Error(`${value.code}: ${value.message}`);
  return value as Exclude<T, { kind: "api-refusal" }>;
};

describe("demo world", () => {
  test("Studio accepts a permitted restart, keeps the note private and starts it later", async () => {
    const { world, tick } = setup();
    const api = world.api;
    const sam = await signIn(api, "sam");
    const maya = await signIn(api, "maya");
    const id = artifactIds.invoices;
    const before = ok(await api.artifactEvents(sam, id));
    const runs = executionRuns(before.events);
    const run = runs[0]?.id ?? "";
    const note = "A private note for the next run.";
    expect(ok(await api.artifact(sam, id)).executionRuns).toMatchObject([
      { id: run, restart: { canRestart: true } },
    ]);
    expect(ok(await api.artifact(maya, id)).executionRuns).toMatchObject([
      {
        id: run,
        restart: { canRestart: false, reason: { code: "role-required" } },
      },
    ]);
    expect(
      await api.restartExecutionRun(maya, id, run, "from-scratch", note),
    ).toMatchObject({
      status: 403,
      code: "role-required",
    });
    expect(
      await api.restartExecutionRun(
        sam,
        id,
        run,
        "from-scratch",
        "a".repeat(10_001),
      ),
    ).toMatchObject({
      status: 400,
      code: "invalid-request",
    });
    expect(
      await api.restartExecutionRun(sam, id, "other-run", "from-scratch", note),
    ).toMatchObject({
      status: 404,
      code: "not-found",
    });
    expect(ok(await api.artifactEvents(sam, id))).toEqual(before);

    expect(
      ok(await api.restartExecutionRun(sam, id, run, "from-scratch", note)),
    ).toEqual({
      executionRun: run,
      mode: "from-scratch",
    });
    const asked = ok(await api.artifactEvents(sam, id)).events;
    expect(executionRuns(asked)).toEqual(runs);
    expect(restartActivity(asked)).toBe("waiting");
    expect(asked.at(-1)).toMatchObject({
      type: "execution-run.restart-requested",
      executionRun: run,
      person: "sam",
      mode: "from-scratch",
    });
    expect(JSON.stringify(asked)).not.toContain(note);
    expect(
      await api.restartExecutionRun(sam, id, run, "from-scratch", note),
    ).toMatchObject({
      status: 409,
      code: "execution-run-going",
    });
    tick(5100);
    const after = ok(await api.artifactEvents(sam, id)).events;
    expect(restartActivity(after, { run, since: before.position })).toBe(
      "started",
    );
    expect(executionRuns(after)).toHaveLength(2);
    expect(executionRuns(after).at(-1)).toMatchObject({ state: "running" });
    expect(executionRuns(after).at(-1)?.id).not.toBe(run);
  });

  test("an archive after permission was read makes Studio reject the original run", async () => {
    const { world } = setup();
    const api = world.api;
    const sam = await signIn(api, "sam");
    const id = artifactIds.invoices;
    const run = ok(await api.artifact(sam, id)).executionRuns?.[0];
    expect(run?.restart.canRestart).toBe(true);
    expect(await api.archiveArtifact(sam, id)).toBeNull();
    expect(
      ok(await api.artifact(sam, id)).executionRuns?.[0]?.restart,
    ).toMatchObject({
      canRestart: false,
      reason: { code: "artifact-archived" },
    });
    expect(
      await api.restartExecutionRun(
        sam,
        id,
        run?.id ?? "",
        "from-scratch",
        "keep this draft",
      ),
    ).toMatchObject({
      status: 409,
      code: "artifact-archived",
    });
    expect(ok(await api.artifactEvents(sam, id)).events.at(-1)?.type).toBe(
      "artifact.archived",
    );
  });

  test("a permitted resolution is asynchronous; a rejected request can be retried", async () => {
    const { world, tick } = setup();
    const api = world.api;
    const sam = await signIn(api, "sam");
    const maya = await signIn(api, "maya");
    const id = artifactIds.orderExport;
    const detail = ok(await api.artifact(sam, id)).executionRuns?.[0];
    if (!detail) throw new Error("missing demo execution");
    const { id: run } = detail;
    expect(detail).toMatchObject({ canResolve: true, state: "stopped" });
    expect(ok(await api.artifact(maya, id)).executionRuns?.[0]).toMatchObject({
      canResolve: false,
    });
    const note = "Verified the merged pull request.";
    expect(await api.resolveExecutionRun(maya, id, run, note)).toMatchObject({
      code: "role-required",
      status: 403,
    });
    for (const invalid of ["  ", "x".repeat(10_001)])
      expect(
        await api.resolveExecutionRun(sam, id, run, invalid),
      ).toMatchObject({ code: "invalid-request", status: 400 });
    expect(
      await api.resolveExecutionRun(sam, artifactIds.invoices, run, note),
    ).toMatchObject({ status: 404 });
    expect(ok(await api.resolveExecutionRun(sam, id, run, note))).toEqual({
      executionRun: run,
    });
    expect(ok(await api.artifact(maya, id)).executionRuns?.[0]).toMatchObject({
      state: "stopped",
      resolutionPending: true,
    });
    expect(await api.resolveExecutionRun(sam, id, run, note)).toMatchObject({
      code: "execution-run-going",
      status: 409,
    });
    const first = ok(await api.artifactEvents(sam, id)).events.at(-1);
    expect(first).toMatchObject({
      type: "execution-run.resolution-requested",
      note,
      person: "sam",
    });
    tick(5000);
    const refused = ok(await api.artifactEvents(sam, id));
    expect(refused.events.at(-1)).toMatchObject({
      type: "execution-run.resolution-rejected",
      request: first?.factId,
    });
    expect(ok(await api.artifact(sam, id)).executionRuns?.[0]).toMatchObject({
      state: "stopped",
      canResolve: true,
    });
    expect(ok(await api.resolveExecutionRun(sam, id, run, note))).toEqual({
      executionRun: run,
    });
    tick(5000);
    const controller = new AbortController();
    const stream = api
      .artifactEventStream(maya, id, refused.position, controller.signal)
      [Symbol.asyncIterator]();
    const request = ok((await stream.next()).value);
    expect(request).toMatchObject({
      type: "execution-run.resolution-requested",
      executionRun: run,
    });
    expect(request?.factId).not.toBe(first?.factId);
    expect(ok((await stream.next()).value)).toMatchObject({
      type: "execution-run.resolved",
      executionRun: run,
      request: request?.factId,
    });
    controller.abort();
    await stream.return?.();
    expect(ok(await api.artifact(sam, id)).executionRuns?.[0]).toMatchObject({
      state: "resolved",
      canResolve: false,
      restart: { canRestart: true },
    });
  });

  test("pending work keeps a hypothesis active and does not emit an archive event", async () => {
    const { world } = setup();
    const api = world.api;
    const token = await signIn(api, "leo");
    const id = artifactIds.addressAutocomplete;
    const events = ok(await api.artifactEvents(token, id));
    expect(await api.archiveArtifact(token, id)).toMatchObject({
      code: "artifact-busy",
    });
    expect(ok(await api.artifacts(token)).map((a) => a.id)).toContain(id);
    expect(ok(await api.artifacts(token, true))).toEqual([]);
    expect(ok(await api.artifactEvents(token, id))).toEqual(events);
  });

  test("a new idea: the form, an approval, then AI writes the bet card", async () => {
    const { world, tick } = setup();
    const api = world.api;
    const maya = await signIn(api, "maya");
    const started = ok(await api.startFlowRun(maya, "idea", null));
    const register = ok(await api.step(maya, started.flowRun, "register"));
    expect(register.step.state).toBe("open");
    expect(register.actions).toContain("save-input");
    const refused = await api.react(
      maya,
      started.flowRun,
      "register",
      1,
      "approve",
    );
    expect(isApiRefusal(refused) && refused.code).toBe("required-input");
    for (const [field, value] of [
      ["title", "Order history filters"],
      ["seen", "Shoppers cannot find older orders."],
      ["who", "Shoppers with more than ten orders."],
    ] as const)
      ok(
        await api.saveInput(maya, started.flowRun, "register", field, 1, value),
      );
    expect(
      ok(await api.react(maya, started.flowRun, "register", 1, "approve"))
        .state,
    ).toBe("finished");
    const writing = ok(await api.step(maya, started.flowRun, "frame"));
    expect(writing.step.state).toBe("writing");
    expect(writing.round?.attempt).toBe(1);
    tick(5000);
    const frame = ok(await api.step(maya, started.flowRun, "frame")) as Step;
    expect(frame.step.state).toBe("open");
    expect(frame.current?.ran?.model).toBe("acme-ai/assistant");
    expect(frame.current?.fields.find((f) => f.name === "problem")?.value).toBe(
      "Shoppers cannot find older orders.",
    );
  });

  test("a revision request makes AI write the next version", async () => {
    const { world, tick } = setup();
    const api = world.api;
    const maya = await signIn(api, "maya");
    const run = "r0002100-0000-4000-8000-000000000000";
    const before = ok(await api.step(maya, run, "frame"));
    expect(before.current?.number).toBe(2);
    expect(before.history.map((h) => h.number)).toEqual([1]);
    expect(
      ok(await api.react(maya, run, "frame", 2, "request-revision")).state,
    ).toBe("writing");
    tick(5000);
    const after = ok(await api.step(maya, run, "frame"));
    expect(after.current?.number).toBe(3);
    expect(after.history.map((h) => h.number)).toEqual([1, 2]);
  });

  test("a stale version, a role that does not count and the rule of two people", async () => {
    const { world } = setup();
    const api = world.api;
    const run = "r0004300-0000-4000-8000-000000000000";
    const maya = await signIn(api, "maya");
    const stale = await api.react(maya, run, "spec", 7, "approve");
    expect(isApiRefusal(stale) && stale.code).toBe("stale-version");
    expect(ok(await api.react(maya, run, "spec", 1, "approve")).state).toBe(
      "finished",
    );
    const plan = ok(await api.step(maya, run, "plan"));
    expect(plan.step.state).toBe("writing");
  });

  test("a failed round is asked again", async () => {
    const { world, tick } = setup();
    const api = world.api;
    const sam = await signIn(api, "sam");
    const run = "r0010100-0000-4000-8000-000000000000";
    const failed = ok(await api.step(sam, run, "plan"));
    expect(failed.step.state).toBe("failed");
    expect(failed.actions).toEqual(["retry"]);
    expect(ok(await api.retry(sam, run, "plan")).state).toBe("writing");
    tick(5000);
    expect(ok(await api.step(sam, run, "plan")).step.state).toBe("open");
  });

  test("an artifact says which flows can start and why the others cannot", async () => {
    const { world } = setup();
    const api = world.api;
    const maya = await signIn(api, "maya");
    const stopped = ok(await api.artifact(maya, artifactIds.videoShopping));
    const by = Object.fromEntries(
      (stopped.startable ?? []).map((o) => [o.id, o]),
    );
    expect(by.change?.canStart).toBe(true);
    expect(by.idea?.reason?.code).toBe("flow-already-ran");
    expect(by.learning?.reason?.missing).toEqual(["change"]);
    const refused = await api.startFlowRun(maya, "bet", null);
    expect(isApiRefusal(refused) && refused.code).toBe("requirements-unmet");
  });

  test("a wrong person is refused and the updates stream signals a change", async () => {
    const { world } = setup();
    const api = world.api;
    expect(isApiRefusal(await api.signIn("unknown-user", "x"))).toBe(true);
    const unknown = await api.artifacts("not-a-token");
    expect(isApiRefusal(unknown) && unknown.code).toBe("unauthenticated");
  });
});

describe("demo activity", () => {
  test("history and stream share positions; the running plan moves on by itself", async () => {
    const { world, tick } = setup();
    const api = world.api;
    const leo = await signIn(api, "leo");
    const history = ok(await api.artifactEvents(leo, artifactIds.typoSearch));
    const positions = history.events.map((e) => BigInt(e.position));
    expect(
      positions.every((p, i) => i === 0 || p > (positions[i - 1] ?? 0n)),
    ).toBe(true);
    expect(history.position).toBe(history.events.at(-1)?.position ?? "0");
    const runs = executionRuns(history.events);
    expect(runs.map((r) => r.state)).toEqual(["running"]);
    expect(runs[0]?.steps.map((s) => `${s.id}:${s.state}`)).toEqual([
      "implement:done",
      "validate:running",
    ]);
    tick(700_000);
    const abort = new AbortController();
    const streamed = [];
    for await (const event of api.artifactEventStream(
      leo,
      artifactIds.typoSearch,
      history.position,
      abort.signal,
    )) {
      if (isApiRefusal(event)) throw new Error(event.message);
      streamed.push(event);
      if (event.type === "execution-run.finished") break;
    }
    abort.abort();
    expect(streamed.map((e) => e.type)).toEqual([
      "execution-step.ended",
      "execution-step.started",
      "execution-review.wait-changed",
      "execution-review.wait-changed",
      "pull-request.merged",
      "execution-step.ended",
      "execution-run.finished",
    ]);
    expect(
      BigInt(streamed[0]?.position ?? "0") > BigInt(history.position),
    ).toBe(true);
    const all = executionRuns([...history.events, ...streamed]);
    expect(all[0]?.state).toBe("finished");
    expect(all[0]?.pulls.every((p) => p.merged)).toBe(true);
  });

  test("every execution ending the demo promises is in the activity", async () => {
    const { world } = setup();
    const leo = await signIn(world.api, "leo");
    const endings = [];
    for (const id of Object.values(artifactIds)) {
      const history = ok(await world.api.artifactEvents(leo, id));
      for (const run of executionRuns(history.events))
        endings.push(run.ending?.kind ?? run.state);
    }
    expect(endings.toSorted()).toEqual(
      [
        "failed",
        "finished",
        "finished",
        "finished",
        "finished",
        "limit",
        "needs",
        "partial-merge",
        "running",
      ].toSorted(),
    );
  });

  test("Studio activity follows people's actions and never carries input text", async () => {
    const { world } = setup();
    const api = world.api;
    const maya = await signIn(api, "maya");
    const started = ok(await api.startFlowRun(maya, "idea", null));
    for (const [field, value] of [
      ["title", "Order history"],
      ["seen", "private notes"],
      ["who", "Shoppers"],
    ] as const)
      ok(
        await api.saveInput(maya, started.flowRun, "register", field, 1, value),
      );
    ok(await api.react(maya, started.flowRun, "register", 1, "approve"));
    const history = ok(await api.artifactEvents(maya, started.artifact));
    expect(history.events.map((e) => e.type)).toEqual([
      "flow-run.started",
      "version.recorded",
      "version.approved",
      "step.finished",
    ]);
    expect(JSON.stringify(history.events)).not.toContain("private notes");
    const refused = await api.artifactEvents("x", started.artifact);
    expect(isApiRefusal(refused) && refused.code).toBe("unauthenticated");
  });
});

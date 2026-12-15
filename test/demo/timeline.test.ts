// The live demo's timeline: every scene reaches the state the demo script
// describes, through the same StudioApi the page reads, at any speed and when
// a visitor jumps straight to a scene.
import { describe, expect, test } from "bun:test";
import { artifactIds } from "../../src/demo/data.ts";
import { createLiveDemo, originFor } from "../../src/demo/live.ts";
import { heroTitle } from "../../src/demo/story.ts";
import {
  heroExecutionRun,
  heroLaunch,
  sceneById,
  sceneRoute,
  scenes,
} from "../../src/demo/timeline.ts";
import { isApiRefusal } from "../../src/domain/api.ts";
import { launchHistory } from "../../src/domain/launch-history.ts";
import { executionRuns } from "../../src/executions/model.ts";

const origin = Date.parse("2026-12-08T12:00:00.000Z");

const ok = <T>(value: T): Exclude<T, { kind: "api-refusal" }> => {
  if (isApiRefusal(value)) throw new Error(`${value.code}: ${value.message}`);
  return value as Exclude<T, { kind: "api-refusal" }>;
};

function playing(speed = 1) {
  let t = origin;
  const demo = createLiveDemo({ originMs: origin, speed, real: () => t });
  const at = async (second: number) => {
    t = origin + (second * 1000) / speed;
    await demo.director.play(t);
  };
  const token = async (person: string) =>
    ok(await demo.world.api.signIn(person, "demo")).token;
  return { demo, at, token };
}

async function heroStep(
  p: ReturnType<typeof playing>,
  run: "idea" | "bet" | "change" | "learning",
  step: string,
) {
  const flowRun = p.demo.director.ids[run];
  if (flowRun === undefined) throw new Error(`no ${run} run`);
  return ok(await p.demo.world.api.step(await p.token("leo"), flowRun, step));
}

describe("live demo timeline", () => {
  test("the idea is recorded and framed by AI", async () => {
    const p = playing();
    await p.at(26);
    const id = p.demo.director.ids.artifact ?? "";
    const artifact = ok(
      await p.demo.world.api.artifact(await p.token("maya"), id),
    );
    expect(artifact.title).toBe(heroTitle);
    expect(artifact.flowRuns.map((r) => [r.flow.id, r.state])).toEqual([
      ["idea", "finished"],
    ]);
  });

  test("Maya approved the spec and Leo has not: the rule waits for engineering", async () => {
    const p = playing();
    await p.at(76);
    const step = await heroStep(p, "change", "spec");
    expect(step.step.state).toBe("open");
    expect(step.current?.reactions.map((r) => [r.person, r.reaction])).toEqual([
      ["maya", "approve"],
    ]);
    expect(step.rule).toMatchObject({
      met: false,
      missingRoles: ["engineering"],
    });
    expect(step.current?.files.map((f) => f.path).toSorted()).toEqual([
      "mockup.html",
      "rollout.json",
      "spec.md",
    ]);
    expect(step.current?.fields.find((f) => f.name === "mockup")?.value).toBe(
      "mockup.html",
    );
  });

  test("Leo pins comments on the mockup, then the revised spec gets both approvals", async () => {
    const p = playing();
    await p.at(95);
    const reviewed = await heroStep(p, "change", "spec");
    const pinned = reviewed.current?.comments.filter(
      (c) => c.anchor?.file === "mockup.html",
    );
    expect(pinned?.map((c) => c.person)).toEqual(["leo", "leo"]);
    expect(pinned?.every((c) => typeof c.anchor?.data.x === "number")).toBe(
      true,
    );
    await p.at(126);
    const spec = await heroStep(p, "change", "spec");
    expect(spec.step.state).toBe("finished");
    expect(spec.content?.number).toBe(2);
    expect(spec.content?.approvals.map((a) => a.person).toSorted()).toEqual([
      "leo",
      "maya",
    ]);
    expect((await heroStep(p, "change", "plan")).step.state).toBe("finished");
  });

  test("the execution implements, validates and merges both pull requests", async () => {
    const p = playing();
    await p.at(168);
    const id = p.demo.director.ids.artifact ?? "";
    const events = ok(
      await p.demo.world.api.artifactEvents(await p.token("sam"), id),
    ).events;
    const run = executionRuns(events).find((r) => r.id === heroExecutionRun);
    expect(run?.state).toBe("finished");
    expect(
      events
        .filter((e) => e.type === "pull-request.merged")
        .map((e) => e.service),
    ).toEqual(["api", "web"]);
  });

  test("the launch observes with growing samples, compares A and B, and Sam promotes", async () => {
    const p = playing();
    const sam = async () => {
      const id = p.demo.director.ids.artifact ?? "";
      const artifact = ok(
        await p.demo.world.api.artifact(await p.token("sam"), id),
      );
      return artifact.launches?.find((l) => l.launch === heroLaunch);
    };
    await p.at(171);
    expect((await sam())?.stage).toBe("queued");
    await p.at(189);
    const first = await sam();
    expect(first?.stage).toBe("observing");
    expect(first?.effects).toEqual([
      { effect: "configure", outcome: "confirmed" },
      { effect: "target", outcome: "confirmed" },
    ]);
    await p.at(270);
    const id = p.demo.director.ids.artifact ?? "";
    const events = ok(
      await p.demo.world.api.artifactEvents(await p.token("sam"), id),
    ).events;
    const history = launchHistory(events, heroLaunch);
    const errors = history.protection.get("page-errors") ?? [];
    expect(errors.map((s) => [s.variant, s.points.length])).toEqual([
      ["control", 8],
      ["treatment", 8],
    ]);
    const times = errors[0]?.points.map((p) => p.at) ?? [];
    expect(times.slice(1).map((t, i) => t - (times[i] ?? 0))).toEqual(
      Array(7).fill(15 * 60_000),
    );
    expect(times[0]).toBe(Date.parse(first?.exposedAt ?? "") + 15 * 60_000);
    expect(history.comparisons.map((c) => c.difference)).toEqual([0.013]);
    const compared = await sam();
    expect(compared?.stage).toBe("awaiting-comparison");
    expect(compared?.canDecide).toBe(true);
    expect(compared?.comparison).toMatchObject({
      status: "ready",
      difference: 0.013,
    });
    await p.at(287);
    const promoted = await sam();
    expect(promoted?.stage).toBe("promoted");
    expect(promoted?.effects).toContainEqual({
      effect: "promote",
      outcome: "confirmed",
    });
  });

  test("the learning reads the result and the hypothesis is learned", async () => {
    const p = playing();
    await p.at(330);
    const read = await heroStep(p, "learning", "read");
    expect(read.step.state).toBe("finished");
    expect(read.content?.fields?.find((f) => f.name === "outcome")?.value).toBe(
      "confirmed",
    );
    expect(p.demo.director.finished()).toBe(true);
  });

  test("Sam resolves a stopped execution of another hypothesis", async () => {
    const p = playing();
    await p.at(60);
    const artifact = ok(
      await p.demo.world.api.artifact(
        await p.token("sam"),
        artifactIds.orderExport,
      ),
    );
    expect(artifact.executionRuns?.map((r) => r.state)).toEqual(["resolved"]);
  });

  test("jumping to a scene, at any speed, lands on the same state as watching", async () => {
    const watched = playing();
    await watched.at(270);
    const scene = sceneById("metrics");
    if (scene === undefined) throw new Error("no metrics scene");
    for (const speed of [1, 4]) {
      const now = origin + 1_000_000;
      const demo = createLiveDemo({
        originMs: originFor({ ...scene, at: 270 }, now, speed),
        speed,
        real: () => now,
      });
      await demo.director.play(now);
      expect(demo.director.ids).toEqual(watched.demo.director.ids);
      const token = ok(await demo.world.api.signIn("sam", "demo")).token;
      const artifact = ok(
        await demo.world.api.artifact(token, demo.director.ids.artifact ?? ""),
      );
      expect(
        artifact.launches?.find((l) => l.launch === heroLaunch)?.stage,
      ).toBe("awaiting-comparison");
      expect(sceneRoute(scene, demo.director.ids)).toBe(
        `#/hypothesis/${encodeURIComponent(demo.director.ids.artifact ?? "")}/launches/${heroLaunch}`,
      );
    }
  });

  test("scenes are in time order, each with a distinct id", () => {
    const times = scenes.map((s) => s.at);
    expect(times).toEqual(times.toSorted((a, b) => a - b));
    expect(new Set(scenes.map((s) => s.id)).size).toBe(scenes.length);
  });
});

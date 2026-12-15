// The demo covers the playbook: every hypothesis state and every square state
// comes from the world's flow runs and execution events, with the extras only
// where Studio's API lacks them; high volume gives about 40 hypotheses.
import { describe, expect, test } from "bun:test";
import playbookFile from "../../src/adapters/page/playbook.json";
import { artifactIds as ids } from "../../src/demo/data.ts";
import { createDemo } from "../../src/demo/demo.ts";
import { demoPulls } from "../../src/demo/executions.ts";
import { storedVolume, volumeKey } from "../../src/demo/extras.ts";
import { volumeIds } from "../../src/demo/volume.ts";
import {
  type Artifact,
  type ArtifactEvent,
  isApiRefusal,
  type Step,
} from "../../src/domain/api.ts";
import { pullKey } from "../../src/domain/extras.ts";
import {
  closedAt,
  lastVersionAt,
  summarize,
  waitingOthers,
  weeklyFlow,
} from "../../src/domain/hypotheses.ts";
import {
  type Cell,
  type HypothesisState,
  hypothesisState,
  isFix,
  isHypothesis,
  type Matrix,
  matrix,
  type PlaybookConfig,
  type QuestionId,
  readKey,
  readPlaybook,
  stepsToRead,
} from "../../src/domain/playbook.ts";
import { executionRuns, type RunView } from "../../src/executions/model.ts";

const base = Date.parse("2026-12-09T12:00:00.000Z");

const config = (() => {
  const read = readPlaybook(playbookFile);
  if (Array.isArray(read)) throw new Error(read.join("; "));
  return read as PlaybookConfig;
})();

const ok = <T>(value: T): Exclude<T, { kind: "api-refusal" }> => {
  if (isApiRefusal(value)) throw new Error(`${value.code}: ${value.message}`);
  return value as Exclude<T, { kind: "api-refusal" }>;
};

type Loaded = Readonly<{
  artifact: Artifact;
  events: readonly ArtifactEvent[];
  runs: readonly RunView[];
  matrix: Matrix;
  state: HypothesisState;
  open: readonly (Step | null)[];
}>;

async function load(volume: boolean, tickMs = 0) {
  let t = base;
  const demo = createDemo({
    now: () => t,
    volume: volume ? { on: true, toggle: () => {} } : null,
  });
  t += tickMs;
  demo.world.advance();
  const api = demo.world.api;
  const token = ok(await api.signIn("leo", "demo")).token;
  const all: Loaded[] = [];
  for (const listed of ok(await api.artifacts(token))) {
    const artifact = ok(await api.artifact(token, listed.id));
    const events = ok(await api.artifactEvents(token, artifact.id)).events;
    const runs = executionRuns(events);
    const reads = new Map<string, Step | null>();
    for (const s of stepsToRead(config, artifact))
      reads.set(
        readKey(s.flow, s.step),
        ok(await api.step(token, s.flowRun, s.step)),
      );
    const open: (Step | null)[] = [];
    for (const r of artifact.flowRuns)
      for (const s of r.steps)
        if (s.state === "open")
          open.push(ok(await api.step(token, r.id, s.id)));
    const extras = demo.extras.forArtifact(artifact.id);
    all.push({
      artifact,
      events,
      runs,
      matrix: matrix({ config, artifact, reads, runs, extras }),
      state: hypothesisState(config, artifact, runs, extras),
      open,
    });
  }
  return { demo, all, token };
}

const by = (all: readonly Loaded[], id: string) => {
  const found = all.find((l) => l.artifact.id === id);
  if (found === undefined) throw new Error(`no artifact ${id}`);
  return found;
};

const square = (l: Loaded, q: QuestionId): Cell => {
  const found = l.matrix.rows
    .flatMap((r) => r.cells)
    .find((c) => c.question === q);
  if (found === undefined) throw new Error(q);
  return found;
};

const states = (l: Loaded) =>
  Object.fromEntries(
    l.matrix.rows.flatMap((r) => r.cells).map((c) => [c.question, c.state]),
  );

const count = <T>(list: readonly T[]) => {
  const out: Record<string, number> = {};
  for (const k of list) out[String(k)] = (out[String(k)] ?? 0) + 1;
  return out;
};

describe("demo playbook, normal mode", () => {
  test("every hypothesis state, from the world's runs and events", async () => {
    const { all } = await load(false);
    const expected: Readonly<Record<string, HypothesisState>> = {
      [ids.sizeGuide]: "defining",
      [ids.backInStock]: "defining",
      [ids.deliveryTracking]: "defining",
      [ids.offerTiming]: "defining",
      [ids.giftWrap]: "defining",
      [ids.installments]: "decided",
      [ids.guestCheckout]: "building",
      [ids.addressAutocomplete]: "building",
      [ids.typoSearch]: "building",
      [ids.invoices]: "building",
      [ids.editOrder]: "building",
      [ids.pointsBalance]: "building",
      [ids.orderExport]: "building",
      [ids.onePageCheckout]: "live",
      [ids.freeShippingBar]: "learned",
      [ids.reorderReminder]: "learned",
      [ids.videoShopping]: "stopped",
    };
    const hypotheses = all.filter((l) => isHypothesis(config, l.artifact));
    expect(
      Object.fromEntries(hypotheses.map((l) => [l.artifact.id, l.state])),
    ).toEqual(expected);
    expect(
      all.filter((l) => isFix(config, l.artifact)).map((l) => l.artifact.id),
    ).toEqual(expect.arrayContaining([ids.doubledCart, ids.passkeySignIn]));
    expect(all).toHaveLength(Object.keys(ids).length);
  });

  test("the squares each state promises light up", async () => {
    const { all } = await load(false);
    const s = (id: string) => states(by(all, id));
    // Defining
    expect(square(by(all, ids.sizeGuide), "why")).toMatchObject({
      state: "waiting",
      source: { kind: "step", flow: "idea", step: "register" },
    });
    expect(s(ids.deliveryTracking)).toMatchObject({
      why: "done",
      "how-we-know": "done",
      "what-we-know": "waiting",
    });
    expect(square(by(all, ids.deliveryTracking), "what-we-know").note).toBe(
      "1 of 2 approvals",
    );
    expect(s(ids.offerTiming)["what-we-know"]).toBe("running");
    expect(s(ids.giftWrap)["how-we-know"]).toBe("running");
    expect(s(ids.backInStock)["how-we-know"]).toBe("waiting");
    // Decided
    const installments = by(all, ids.installments);
    expect(installments.matrix.decision).toMatchObject({
      state: "done",
      choice: "build",
    });
    expect(s(ids.installments).what).toBe("locked");
    // Building
    expect(s(ids.guestCheckout).what).toBe("waiting");
    expect(s(ids.addressAutocomplete)).toMatchObject({
      what: "done",
      "how-built": "running",
    });
    expect(s(ids.pointsBalance)["how-built"]).toBe("done");
    expect(s(ids.pointsBalance)["good-enough"]).toBe("pending");
    const search = by(all, ids.typoSearch);
    expect(s(ids.typoSearch)).toMatchObject({
      "how-built": "done",
      "good-enough": "running",
      "how-it-ships": "locked",
    });
    expect(square(search, "good-enough").answer).toContain(
      `${demoPulls.search.repository} #${demoPulls.search.number}`,
    );
    expect(s(ids.invoices)).toMatchObject({
      "how-built": "done",
      "good-enough": "waiting",
    });
    expect(by(all, ids.invoices).runs.at(-1)?.ending?.kind).toBe("limit");
    expect(square(by(all, ids.invoices), "good-enough").note).toBe(
      "Stopped at the limit",
    );
    expect(s(ids.editOrder)["good-enough"]).toBe("waiting");
    // Live
    const checkout = by(all, ids.onePageCheckout);
    expect(s(ids.onePageCheckout)).toMatchObject({
      "how-built": "done",
      "good-enough": "done",
      "how-it-ships": "waiting",
      "what-people-do": "running",
      "what-we-learned": "locked",
    });
    expect(square(checkout, "how-it-ships").answer).toBe("3 launches");
    expect(checkout.runs.at(-1)?.pulls.every((p) => p.merged && p.commit)).toBe(
      true,
    );
    // Learned
    for (const id of [ids.freeShippingBar, ids.reorderReminder])
      expect(Object.values(s(id)).every((x) => x === "done")).toBe(true);
    expect(
      square(by(all, ids.freeShippingBar), "what-we-learned").answer,
    ).toContain(
      "Seeing the free shipping bar made more shoppers add one more item",
    );
    // Stopped
    expect(s(ids.videoShopping)).toMatchObject({
      why: "done",
      "what-we-know": "done",
      "how-we-know": "done",
      what: "stopped",
      "what-we-learned": "stopped",
    });
    // Every state of a square shows somewhere, and no square is missing.
    const seen = new Set<string>(
      all
        .filter((l) => isHypothesis(config, l.artifact))
        .flatMap((l) => Object.values(states(l))),
    );
    expect([...seen].toSorted()).toEqual(
      ["done", "locked", "pending", "running", "stopped", "waiting"].toSorted(),
    );
  });

  test("outcomes, decisions and the done squares' answers", async () => {
    const { demo, all } = await load(false);
    const x = (id: string) => demo.extras.forArtifact(id);
    expect(x(ids.freeShippingBar).outcome).toEqual({
      kind: "known",
      value: "confirmed",
    });
    expect(x(ids.reorderReminder).outcome).toEqual({
      kind: "known",
      value: "inconclusive",
    });
    expect(x(ids.deliveryTracking).test).toMatchObject({
      kind: "known",
      value: { expected: 6, observed: 7, total: 8 },
    });
    expect(x(ids.typoSearch).acceptance).toMatchObject({
      value: { passing: 10, total: 12 },
    });
    expect(x(ids.invoices).acceptance).toMatchObject({
      value: { passing: 11, total: 12 },
    });
    for (const l of all.filter((l) => isHypothesis(config, l.artifact))) {
      const extras = x(l.artifact.id);
      if (l.state !== "defining") expect(extras.decision.kind).toBe("known");
      if (l.state === "learned") expect(extras.outcome.kind).toBe("known");
      if (l.state === "live" || l.state === "learned") {
        expect(extras.rollout.kind).toBe("known");
        expect(extras.signal.kind).toBe("known");
        expect(extras.service.kind).toBe("known");
        expect(extras.metrics.kind).toBe("known");
      }
      // A square with an answer has one; only the hidden register inputs and AI still writing have none.
      for (const c of l.matrix.rows.flatMap((r) => r.cells)) {
        const hidden =
          c.source?.kind === "step" && c.source.step === "register";
        const writing = c.state === "running" && c.source?.kind === "step";
        if (
          (c.state === "done" ||
            c.state === "waiting" ||
            c.state === "running") &&
          !hidden &&
          !writing
        )
          expect([l.artifact.id, c.question, c.answer]).not.toEqual([
            l.artifact.id,
            c.question,
            null,
          ]);
      }
    }
  });

  test("the running execution waits for the PR's approval on GitHub, then merges on its own; in staging it is still Building", async () => {
    const waiting = by((await load(false, 80_000)).all, ids.typoSearch);
    expect(states(waiting)["good-enough"]).toBe("waiting");
    expect(
      waiting.matrix.rows
        .flatMap((r) => r.cells)
        .find((c) => c.question === "good-enough")?.note,
    ).toBe("Waiting for approval on GitHub");
    const { all } = await load(false, 700_000);
    const search = by(all, ids.typoSearch);
    expect(search.state).toBe("building");
    expect(states(search)).toMatchObject({
      "how-it-ships": "running",
      "what-people-do": "locked",
    });
    expect(states(by(all, ids.pointsBalance))["good-enough"]).toBe("running");
  });

  test("every pull request in the events has its details, and every execution step its model", async () => {
    for (const volume of [false, true]) {
      const { demo, all } = await load(volume, 80_000);
      for (const l of all)
        for (const run of l.runs) {
          const extras = demo.extras.forArtifact(l.artifact.id);
          for (const p of run.pulls) {
            expect(extras.pulls.kind).toBe("known");
            if (extras.pulls.kind === "known")
              expect(Object.keys(extras.pulls.value)).toContain(
                pullKey(p.repository, p.number),
              );
          }
          for (const step of run.steps.filter((s) => s.id !== "merge"))
            expect(
              extras.models.kind === "known" && extras.models.value[step.id],
            ).toBeTruthy();
        }
    }
  });

  test("what Studio lists for Leo, including the stopped execution and failed round", async () => {
    const { demo, token } = await load(false);
    const mine = ok(
      await demo.world.api.artifactList(token, { needsMe: true }),
    );
    expect(mine.artifacts.map((p) => p.id).toSorted()).toEqual(
      [
        ids.sizeGuide,
        ids.backInStock,
        ids.deliveryTracking,
        ids.guestCheckout,
        ids.orderExport,
        ids.doubledCart,
        ids.onePageCheckout,
      ].toSorted(),
    );
  });
});

describe("demo playbook, high volume", () => {
  test("about 40 hypotheses spread over the states", async () => {
    const { all } = await load(true);
    const hypotheses = all.filter((l) => isHypothesis(config, l.artifact));
    expect(hypotheses).toHaveLength(41);
    expect(count(hypotheses.map((l) => l.state))).toEqual({
      defining: 9,
      decided: 3,
      building: 10,
      live: 4,
      learned: 10,
      stopped: 5,
    });
    expect(volumeIds).toHaveLength(24);
  });

  test("the Studio's inbox and the steps waiting for someone else remain separate", async () => {
    const { demo, all, token } = await load(true);
    const hyp = all.filter((l) => isHypothesis(config, l.artifact));
    const reads = hyp.flatMap((l) =>
      l.open.flatMap((step) => {
        if (step === null) return [];
        const run = l.artifact.flowRuns.find((r) => r.id === step.flowRun);
        return [
          {
            step,
            artifact: l.artifact.id,
            flow: run?.flow.id ?? "",
            title: "",
            since:
              lastVersionAt(l.events, step.flowRun, step.step.id) ??
              run?.startedAt ??
              null,
          },
        ];
      }),
    );
    const mine = ok(
      await demo.world.api.artifactList(token, { needsMe: true }),
    );
    expect(
      mine.artifacts.filter((a) => hyp.some((h) => h.artifact.id === a.id)),
    ).toHaveLength(12);
    const latest = hyp.flatMap((l) =>
      l.runs.length > 0 ? [l.runs.at(-1) as RunView] : [],
    );
    const others = waitingOthers(config, "leo", reads, latest, () => "");
    expect(others).toHaveLength(7);
  });

  test("creation and closing dates fill the weekly chart", async () => {
    const { demo, all } = await load(true);
    const hyp = all.filter((l) => isHypothesis(config, l.artifact));
    const summaries = hyp.map((l) =>
      summarize(
        config,
        l.artifact,
        l.runs,
        demo.extras.forArtifact(l.artifact.id),
        "",
      ),
    );
    const weeks = weeklyFlow(config, summaries, base);
    expect(weeks.filter((w) => w.in > 0).length).toBeGreaterThanOrEqual(6);
    expect(weeks.filter((w) => w.out > 0).length).toBeGreaterThanOrEqual(4);
    const oldest = Math.max(
      ...hyp.map((l) => (base - Date.parse(l.artifact.createdAt)) / 86_400_000),
    );
    expect(oldest).toBeLessThanOrEqual(71);
    for (const s of summaries)
      if (s.state === "learned" || s.state === "stopped")
        expect(closedAt(config, s.artifact, s.state)).not.toBeNull();
  });

  test("the same world every time", async () => {
    const a = await load(true);
    const b = await load(true);
    expect(
      a.all.map((l) => [l.artifact.id, l.state, l.artifact.createdAt]),
    ).toEqual(b.all.map((l) => [l.artifact.id, l.state, l.artifact.createdAt]));
  });

  test("the switch keeps the choice in the browser and reloads", () => {
    const memory = new Map<string, string>();
    const storage = {
      getItem: (k: string) => memory.get(k) ?? null,
      setItem: (k: string, v: string) => void memory.set(k, v),
      removeItem: (k: string) => void memory.delete(k),
    };
    let reloads = 0;
    const off = storedVolume(storage, () => {
      reloads += 1;
    });
    expect(off.on).toBe(false);
    off.toggle();
    expect(memory.get(volumeKey)).toBe("high");
    const on = storedVolume(storage, () => {
      reloads += 1;
    });
    expect(on.on).toBe(true);
    on.toggle();
    expect(memory.has(volumeKey)).toBe(false);
    expect(reloads).toBe(2);
  });
});

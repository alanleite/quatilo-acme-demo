import { expect, test } from "bun:test";
import { artifactIds } from "../../src/demo/data.ts";
import { createDemo } from "../../src/demo/demo.ts";
import { demoLaunchIds } from "../../src/demo/launches.ts";
import type { ApiRefusal, ArtifactEvent } from "../../src/domain/api.ts";
import { isApiRefusal, launchNoteLimit } from "../../src/domain/api.ts";
import { describeArtifactEvent } from "../../src/domain/artifact-events.ts";
import {
  confirmsLaunchRequest,
  launchDecisionActivity,
  offeredLaunchActions,
  prepareLaunchConfirmation,
  validLaunchNote,
} from "../../src/domain/launch.ts";

const ok = <T>(answer: T | ApiRefusal): T => {
  if (isApiRefusal(answer)) throw new Error(answer.code);
  return answer;
};

test("a confirmation belongs only to the current request and still-offered action", async () => {
  const { api } = createDemo().world;
  const id = artifactIds.onePageCheckout;
  const { token } = ok(await api.signIn("leo", "demo"));
  const artifact = ok(await api.artifact(token, id));
  const launch = artifact.launches?.[0];
  if (!launch?.pending) throw new Error("Missing launch");
  const confirmation = {
    request: launch.pending.id,
    action: "disable",
  } as const;
  expect(confirmsLaunchRequest(artifact, launch, confirmation)).toBe(true);
  expect(
    confirmsLaunchRequest(
      artifact,
      {
        ...launch,
        pending: { ...launch.pending, id: "replacement" },
      },
      confirmation,
    ),
  ).toBe(false);
  expect(
    confirmsLaunchRequest(artifact, launch, {
      ...confirmation,
      action: "service-reversal",
    }),
  ).toBe(false);
  expect(
    confirmsLaunchRequest(
      { ...artifact, archived: true },
      launch,
      confirmation,
    ),
  ).toBe(false);
  expect(
    confirmsLaunchRequest(
      artifact,
      { ...launch, canDecide: false },
      confirmation,
    ),
  ).toBe(false);
  expect(
    confirmsLaunchRequest(
      artifact,
      { ...launch, decisionPending: true },
      confirmation,
    ),
  ).toBe(false);
});

test("authorization, request receipt, decision and confirmed effects are separate reads", async () => {
  let now = Date.parse("2026-12-15T12:00:00Z");
  const { api } = createDemo({ now: () => now }).world;
  const id = artifactIds.onePageCheckout;
  const { token } = ok(await api.signIn("leo", "demo"));
  const reader = ok(await api.signIn("maya", "demo")).token;
  const launch = ok(await api.artifact(token, id)).launches?.[0];
  if (!launch?.pending) throw new Error("Missing launch");
  expect(launch.comparison?.status).toBe("unavailable");
  expect(launch.canDecide).toBe(true);
  expect(ok(await api.artifact(reader, id)).launches?.[0]?.canDecide).toBe(
    false,
  );
  expect(
    await api.decideLaunch(
      reader,
      id,
      launch.launch,
      launch.pending.id,
      "disable",
    ),
  ).toMatchObject({ status: 403 });
  expect(
    await api.decideLaunch(token, id, launch.launch, "old", "disable"),
  ).toMatchObject({ status: 409 });
  expect(
    await api.decideLaunch(
      token,
      id,
      launch.launch,
      launch.pending.id,
      "disable",
      "a".repeat(launchNoteLimit + 1),
    ),
  ).toMatchObject({ status: 400 });
  expect(
    ok(
      await api.decideLaunch(
        token,
        id,
        launch.launch,
        launch.pending.id,
        "disable",
        "Nota privada",
      ),
    ),
  ).toEqual({ launch: launch.launch });
  expect(ok(await api.artifact(token, id)).launches?.[0]).toMatchObject({
    stage: "held",
    canDecide: false,
    decisionPending: true,
    effects: launch.effects,
  });
  expect(
    await api.decideLaunch(
      token,
      id,
      launch.launch,
      launch.pending.id,
      "disable",
    ),
  ).toMatchObject({ status: 409 });

  now += 1800;
  expect(ok(await api.artifact(token, id)).launches?.[0]).toMatchObject({
    stage: "protecting",
    decisionPending: false,
    effects: [...launch.effects, { effect: "disable", outcome: "requested" }],
  });
  const { events } = ok(await api.artifactEvents(token, id));
  const { asked, answered } = launchDecisionActivity(events, launch.launch);
  expect(asked?.note).toBeUndefined();
  expect(answered).toMatchObject({
    request: launch.pending.id,
    decision: asked?.factId,
    accepted: true,
  });

  now += 1800;
  expect(ok(await api.artifact(token, id)).launches?.[0]).toMatchObject({
    stage: "protected",
    effects: [
      ...launch.effects,
      { effect: "disable", outcome: "confirmed" },
      { effect: "end", outcome: "confirmed" },
    ],
  });
});

test("a promotion confirmation is bound to the ordered evidence and ignores a newer observation time", async () => {
  const { api } = createDemo().world;
  const { token } = ok(await api.signIn("leo", "demo"));
  const artifact = ok(await api.artifact(token, artifactIds.onePageCheckout));
  const launch = artifact.launches?.find(
    ({ launch }) => launch === demoLaunchIds[2],
  );
  if (launch?.comparison?.status !== "ready" || !launch.pending)
    throw new Error("Missing promotion request");
  const { comparison, pending } = launch;
  const [control, treatment] = comparison.groups;
  const promotion = prepareLaunchConfirmation(launch, "promote");
  const disable = prepareLaunchConfirmation(launch, "disable");
  expect(confirmsLaunchRequest(artifact, launch, promotion)).toBe(true);
  expect(
    confirmsLaunchRequest(
      artifact,
      {
        ...launch,
        comparison: { ...comparison, observedAt: "2026-12-15T12:01:00Z" },
      },
      promotion,
    ),
  ).toBe(true);
  for (const changed of [
    { ...comparison, experiment: "other" },
    { ...comparison, metric: "other" },
    { ...comparison, windowStart: comparison.windowEnd },
    { ...comparison, windowEnd: comparison.observedAt },
    { ...comparison, criteria: "other" },
    { ...comparison, groups: [treatment, control] as const },
    { ...comparison, groups: [{ ...control, value: -1 }, treatment] as const },
    {
      ...comparison,
      groups: [control, { ...treatment, sampleCount: 999 }] as const,
    },
    { ...comparison, difference: 0 },
    { ...comparison, status: "unavailable", reason: "invalid" } as const,
    null,
    undefined,
  ]) {
    const current = { ...launch, comparison: changed };
    expect(confirmsLaunchRequest(artifact, current, promotion)).toBe(false);
    expect(confirmsLaunchRequest(artifact, current, disable)).toBe(true);
  }
  for (const current of [
    { ...launch, stage: "promoting" },
    { ...launch, canDecide: false },
    { ...launch, decisionPending: true },
    { ...launch, pending: { ...pending, id: "replacement" } },
    { ...launch, pending: { ...pending, actions: ["disable", "recheck"] } },
  ]) {
    expect(confirmsLaunchRequest(artifact, current, promotion)).toBe(false);
  }
  expect(
    confirmsLaunchRequest({ ...artifact, archived: true }, launch, promotion),
  ).toBe(false);
  expect(offeredLaunchActions(artifact, launch)).toEqual([
    "promote",
    "disable",
    "recheck",
  ]);
});

test("promotion notes must contain text and fit the transport limit", () => {
  expect(validLaunchNote("promote", "")).toBe(false);
  expect(validLaunchNote("promote", "\n \t")).toBe(false);
  expect(
    validLaunchNote("promote", ` ${"•".repeat(launchNoteLimit - 2)}\n`),
  ).toBe(true);
  expect(validLaunchNote("promote", ` ${"•".repeat(launchNoteLimit)}`)).toBe(
    false,
  );
  expect(validLaunchNote("disable", "")).toBe(true);
});

test("demo promotion separates receipt, approval, flag confirmation, and experiment closure", async () => {
  let now = Date.parse("2026-12-15T12:00:00Z");
  const world = createDemo({ now: () => now }).world;
  const { api } = world;
  const id = artifactIds.onePageCheckout;
  const { token } = ok(await api.signIn("leo", "demo"));
  const reader = ok(await api.signIn("maya", "demo")).token;
  const seeded = world
    .artifacts()
    .find(({ id: candidate }) => candidate === id);
  const launch = seeded?.launches?.find(
    ({ launch }) => launch === demoLaunchIds[2],
  );
  if (!seeded || !launch?.pending) throw new Error("Missing promotion request");
  seeded.launches = [launch];
  const read = async () => ok(await api.artifact(token, id)).launches?.[0];
  const { launch: launchId, pending } = launch;
  expect(
    await api.decideLaunch(reader, id, launchId, pending.id, "promote", "Nota"),
  ).toMatchObject({ status: 403 });
  expect(
    await api.decideLaunch(token, id, launchId, pending.id, "promote", " \n"),
  ).toMatchObject({ status: 400 });
  expect(
    await api.decideLaunch(token, id, launchId, "replaced", "promote", "Nota"),
  ).toMatchObject({ status: 409 });
  expect(
    ok(
      await api.decideLaunch(
        token,
        id,
        launchId,
        pending.id,
        "promote",
        "Nota",
      ),
    ),
  ).toEqual({ launch: launchId });
  expect(await read()).toMatchObject({
    stage: "awaiting-comparison",
    effects: launch.effects,
    decisionPending: true,
  });
  const { events: received } = ok(await api.artifactEvents(token, id));
  expect(launchDecisionActivity(received, launchId).answered).toBeUndefined();
  const comparisonRecorded = received.find(
    (event) =>
      event.type === "launch.comparison-recorded" && event.launch === launchId,
  );
  if (!comparisonRecorded) throw new Error("Missing comparison event");
  expect(describeArtifactEvent(comparisonRecorded)).toContain(
    "A/B comparison recorded",
  );

  now += 1800;
  expect(await read()).toMatchObject({
    stage: "promoting",
    decisionPending: false,
    effects: [...launch.effects, { effect: "promote", outcome: "requested" }],
  });
  const { events: reviewed } = ok(await api.artifactEvents(token, id));
  expect(launchDecisionActivity(reviewed, launchId).answered).toMatchObject({
    accepted: true,
    request: pending.id,
  });
  now += 1800;
  expect(await read()).toMatchObject({
    stage: "promoting",
    effects: [
      ...launch.effects,
      { effect: "promote", outcome: "confirmed" },
      { effect: "end", outcome: "requested" },
    ],
  });
  expect(await api.archiveArtifact(token, id)).toMatchObject({ status: 409 });
  now += 1800;
  expect(await read()).toMatchObject({
    stage: "promoted",
    effects: [
      ...launch.effects,
      { effect: "promote", outcome: "confirmed" },
      { effect: "end", outcome: "confirmed" },
    ],
  });
  expect(ok(await api.archiveArtifact(token, id))).toBeNull();
});

test("a queued demo decision does not replace a newer request in its callback", async () => {
  let now = Date.parse("2026-12-15T12:00:00Z");
  const world = createDemo({ now: () => now }).world;
  const { api } = world;
  const id = artifactIds.onePageCheckout;
  const { token } = ok(await api.signIn("leo", "demo"));
  const launches = world
    .artifacts()
    .find((artifact) => artifact.id === id)?.launches;
  const launch = launches?.[2];
  if (!launches || !launch?.pending)
    throw new Error("Missing promotion request");
  ok(
    await api.decideLaunch(
      token,
      id,
      launch.launch,
      launch.pending.id,
      "promote",
      "Nota",
    ),
  );
  const replacement = { ...launch.pending, id: "replacement" };
  launches[2] = { ...launch, pending: replacement };
  now += 1800;
  expect(ok(await api.artifact(token, id)).launches?.[2]).toMatchObject({
    pending: replacement,
    decisionRejection: null,
    effects: launch.effects,
  });
  const { events } = ok(await api.artifactEvents(token, id));
  expect(launchDecisionActivity(events, launch.launch).answered).toMatchObject({
    request: launch.pending.id,
    accepted: false,
  });
});

test("decision activity matches launch, request and the submitted fact, even on reattempts", () => {
  const fields = {
    artifact: "a",
    time: "2026-12-15T12:00:00Z",
    launch: "target",
    request: "same",
  };
  const events: ArtifactEvent[] = [
    {
      ...fields,
      type: "launch.decision-requested",
      position: "1",
      factId: "previous",
      action: "disable",
    },
    {
      ...fields,
      type: "launch.decision-answered",
      position: "2",
      decision: "previous",
      accepted: false,
    },
    {
      ...fields,
      type: "launch.decision-requested",
      position: "3",
      factId: "current",
      action: "disable",
    },
    {
      ...fields,
      type: "launch.decision-answered",
      position: "4",
      launch: "other",
      decision: "current",
      accepted: true,
    },
    {
      ...fields,
      type: "launch.decision-answered",
      position: "5",
      request: "wrong",
      decision: "current",
      accepted: true,
    },
  ];
  expect(launchDecisionActivity(events, "target").answered).toBeUndefined();
  events.push({
    ...fields,
    type: "launch.decision-answered",
    position: "6",
    decision: "current",
    accepted: true,
  });
  expect(launchDecisionActivity(events, "target").answered?.position).toBe("6");
  events.push({
    ...fields,
    type: "launch.decision-requested",
    position: "7",
    factId: "unsupported",
    action: "force-enable",
  });
  expect(launchDecisionActivity(events, "target").answered).toBeUndefined();
});

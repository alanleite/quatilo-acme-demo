// The playbook's screens rendered to HTML (no browser): the board with its
// columns and the Closed numbers, and one hypothesis's matrix, with the
// demo's extras and with what Studio's API carries today (production), where
// what is missing keeps its place as "No data".
import { expect, test } from "bun:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { UiRoot } from "../../src/adapters/page/App.tsx";
import type { InboxData } from "../../src/adapters/page/hypothesis-data.ts";
import { listStart } from "../../src/adapters/page/list.ts";
import playbookFile from "../../src/adapters/page/playbook.json";
import { ArtifactFiles } from "../../src/adapters/page/screens/ArtifactFiles.tsx";
import { HomeView } from "../../src/adapters/page/screens/Home.tsx";
import { HypothesesView } from "../../src/adapters/page/screens/Hypotheses.tsx";
import { HypothesisView } from "../../src/adapters/page/screens/Hypothesis.tsx";
import { HypothesisListView } from "../../src/adapters/page/screens/HypothesisList.tsx";
import {
  LaunchComparison,
  LaunchDecision,
  LaunchLinks,
  LaunchProtection,
  LaunchReadState,
  LaunchStatus,
} from "../../src/adapters/page/screens/Launch.tsx";
import { QueueView } from "../../src/adapters/page/screens/Lists.tsx";
import type { Loaded } from "../../src/adapters/page/screens/load.ts";
import { QuestionView } from "../../src/adapters/page/screens/Question.tsx";
import { placeOf } from "../../src/adapters/page/screens/Step.tsx";
import { type Studio, StudioContext } from "../../src/adapters/page/studio.tsx";
import { artifactIds as ids } from "../../src/demo/data.ts";
import { createDemo } from "../../src/demo/demo.ts";
import { demoPulls } from "../../src/demo/executions.ts";
import { demoLaunchIds } from "../../src/demo/launches.ts";
import {
  type Artifact,
  type ArtifactEvent,
  apiRefusal,
  isApiRefusal,
  type LaunchView,
  type Library,
  type Step,
} from "../../src/domain/api.ts";
import { activeFilters } from "../../src/domain/artifact-list.ts";
import { displayTitle } from "../../src/domain/cycle.ts";
import {
  type ExtrasSource,
  known,
  studioOnly,
} from "../../src/domain/extras.ts";
import {
  groupPending,
  pendingItems,
  summarize,
  waitingOthers,
} from "../../src/domain/hypotheses.ts";
import {
  isExecutionSource,
  isHypothesis,
  matrix,
  type PlaybookConfig,
  questionOfStep,
  questionOrder,
  readKey,
  readPlaybook,
  stepsToRead,
} from "../../src/domain/playbook.ts";
import { executionRuns } from "../../src/executions/model.ts";

const config = readPlaybook(playbookFile) as PlaybookConfig;
const noop = () => {};
const archiveFilters = { ...activeFilters, archive: "archived" } as const;

const ok = <T,>(v: T): Exclude<T, { kind: "api-refusal" }> => {
  if (isApiRefusal(v)) throw new Error(v.code);
  return v as Exclude<T, { kind: "api-refusal" }>;
};

async function world(tickMs = 0) {
  let now = Date.parse("2026-12-09T12:00:00Z");
  const demo = createDemo({ now: () => now, volume: null });
  const tick = (ms: number) => {
    now += ms;
    demo.world.advance();
  };
  tick(tickMs);
  const api = demo.world.api;
  const token = ok(await api.signIn("leo", "demo")).token;
  return { demo, api, token, tick };
}

const render = (
  node: ReactElement,
  extras: ExtrasSource,
  artifacts: readonly Artifact[] = [],
) =>
  renderToStaticMarkup(
    <UiRoot>
      <StudioContext.Provider
        value={
          {
            api: null,
            session: { token: "t", username: "leo", expiresAt: "2026-12-31" },
            go: noop,
            signOut: noop,
            live: null,
            setLive: noop,
            now: () => Date.parse("2026-12-09T12:00:00Z"),
            cycle: {
              flows: null,
              artifacts,
              refusal: null,
              resolved: null,
              title: displayTitle,
              reload: noop,
            },
            themeButton: null,
            extras,
            playbook: config,
          } as unknown as Studio
        }
      >
        {node}
      </StudioContext.Provider>
    </UiRoot>,
  );

const text = (markup: string) =>
  markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

test("the matrix, automatic question, Home and Queue point to the same launch detail", async () => {
  const id = ids.onePageCheckout;
  const { api, demo, token } = await world();
  const data = await hypothesis(id, studioOnly);
  const { artifact } = data;
  const row = ok(
    await api.artifactList(token, { needsMe: true }),
  ).artifacts.find((item) => item.id === id);
  const square = data.matrix.rows
    .flatMap((r) => r.cells)
    .find((cell) => cell.question === "how-it-ships");
  if (!row || !square) throw new Error("Missing launch and question");
  const groups = groupPending(
    pendingItems(config, "leo", {
      row,
      detail: artifact,
      step: null,
      runs: data.runs,
      title: data.title,
      startedAt: null,
      events: data.events,
    }),
  );
  const inbox: InboxData = {
    groups,
    more: false,
    refusal: null,
    busy: false,
    stale: false,
    connected: true,
    activityFailed: false,
    refresh: noop,
  };
  const screens = {
    matrix: <HypothesisView data={data} />,
    question: <QuestionView data={data} cell={square} tab="product" />,
    queue: <QueueView inbox={inbox} kind={null} now={Date.now()} />,
    home: (
      <HomeView
        me="leo"
        now={Date.now()}
        data={{
          inbox,
          summaries: null,
          funnelReady: false,
          historyStatus: "",
          others: null,
          alone: null,
          activeMore: false,
          activeStatus: "",
        }}
      />
    ),
  };
  for (const screen of Object.values(screens)) {
    const markup = render(screen, demo.extras);
    for (const launch of [demoLaunchIds[0], demoLaunchIds[2]])
      expect(markup).toContain(`#/hypothesis/${id}/launches/${launch}`);
  }
  const matrixMarkup = render(screens.matrix, studioOnly);
  expect(matrixMarkup).toContain(
    `#/hypothesis/${id}/launches/${demoLaunchIds[1]}`,
  );
  expect(text(matrixMarkup)).toContain("Queued");
  expect(artifact.launches?.[0]?.exposedAt).not.toBeNull();
  expect(data.matrix.state).toBe("building");
  const { launches, ...legacy } = artifact;
  expect(launches).toHaveLength(3);
  expect(render(<LaunchLinks artifact={legacy} />, studioOnly)).toContain(
    "No launches yet",
  );
  expect(
    render(
      <LaunchLinks artifact={{ ...artifact, launches: [] }} />,
      studioOnly,
    ),
  ).toContain("No launches yet");
});

test("a successful launch read is empty for omitted or empty launches; a failed read is unavailable", async () => {
  const data = await hypothesis(ids.freeShippingBar, studioOnly);
  const square = data.matrix.rows
    .flatMap(({ cells }) => cells)
    .find(({ question }) => question === "how-it-ships");
  if (!square) throw new Error("Missing launch square");
  expect(square.state).toBe("missing");
  const failure = "Could not read the hypothesis.";
  for (const launches of [undefined, []]) {
    const artifact = { ...data.artifact, launches };
    const successful = { ...data, artifact };
    for (const screen of [
      <HypothesisView key="matrix" data={successful} />,
      <QuestionView
        key="question"
        data={successful}
        cell={square}
        tab="product"
      />,
      <LaunchReadState key="detail" artifact={artifact} error={null} />,
    ]) {
      const html = render(screen, studioOnly);
      expect(html).toContain("No launches yet");
      expect(html).not.toContain("Launch data unavailable");
    }
    for (const screen of [
      <QuestionView
        key="question"
        data={{ ...successful, refusal: failure }}
        cell={square}
        tab="product"
      />,
      <LaunchReadState key="known" artifact={artifact} error={failure} />,
      <LaunchReadState key="initial" artifact={null} error={failure} />,
    ]) {
      const html = render(screen, studioOnly);
      expect(html).toContain("Launch data unavailable");
      expect(html).toContain(failure);
      expect(html).toContain('role="alert"');
      expect(html).not.toContain("No launches yet");
    }
    const staleMatrix = render(
      <HypothesisView data={{ ...successful, refusal: failure }} />,
      studioOnly,
    );
    expect(staleMatrix).toContain("Launch data unavailable");
    expect(staleMatrix).not.toContain("No launches yet");
  }
  const loading = render(
    <LaunchReadState artifact={null} error={null} />,
    studioOnly,
  );
  expect(loading).toContain("Loading launch");
  expect(loading).not.toContain("Launch data unavailable");
});

test("an early hypothesis keeps the launch row and question locked", async () => {
  const { api, token } = await world();
  const started = ok(await api.startFlowRun(token, "idea", null));
  const locked = await hypothesis(started.artifact, studioOnly, { api, token });
  const row = locked.matrix.rows.find(({ row }) => row === "launch");
  const square = row?.cells.find(({ question }) => question === "how-it-ships");
  if (!square) throw new Error("Missing launch square");
  expect(square.state).toBe("locked");
  const markup = render(<HypothesisView data={locked} />, studioOnly);
  expect(markup).toContain("Not yet:");
  const question = render(
    <QuestionView data={locked} cell={square} tab="product" />,
    studioOnly,
  );
  expect(question).toContain("Not yet");
  expect(question).not.toContain("No launches yet");
});

test("launch detail renders permissions, verdict, schedule, sample and effect outcomes independently", async () => {
  const { artifact } = await hypothesis(ids.onePageCheckout, studioOnly);
  const launch = artifact.launches?.[0];
  if (!launch) throw new Error("Missing launch");
  const view = {
    ...launch,
    effects: [
      { effect: "disable", outcome: "requested" },
      { effect: "configure", outcome: "confirmed" },
      { effect: "end", outcome: "unknown" },
      { effect: "alert", outcome: "failed" },
    ],
  } as const;
  const decision = (
    current = launch,
    archived = false,
    events: readonly ArtifactEvent[] = [],
    readFailed = false,
  ) =>
    render(
      <LaunchDecision
        artifact={{ ...artifact, archived }}
        launch={current}
        events={events}
        reload={async () => {}}
        readFailed={readFailed}
      />,
      studioOnly,
    );
  const status = render(<LaunchStatus launch={view} />, studioOnly);
  const protection = text(
    render(<LaunchProtection launch={view} />, studioOnly),
  );
  expect(status).toContain("Minimum window ends");
  expect(status).toContain("staging");
  expect(protection).toContain("12 samples");
  expect(protection).toContain("Reading unavailable");
  for (const label of ["Pending", "Confirmed", "Unknown", "Failed"])
    expect(protection).toContain(label);
  expect(decision()).toContain("Turn off exposure");
  expect(decision()).not.toContain("Record a manual rollback decision");
  expect(decision({ ...launch, canDecide: false })).not.toContain(
    "Turn off exposure",
  );
  expect(decision(launch, true)).not.toContain("Turn off exposure");
  expect(decision(launch, false, [], true)).not.toContain("Turn off exposure");
  expect(decision({ ...launch, decisionPending: true })).toContain(
    "Waiting for the Orchestrator",
  );
  expect(
    decision({
      ...launch,
      decisionRejection: "Request refused by the controller",
    }),
  ).toContain("Request refused by the controller");
  const previous = {
    artifact: artifact.id,
    launch: launch.launch,
    request: "previous",
    time: "2026-12-09T12:00:00Z",
  } as const;
  const rejectedEvents: ArtifactEvent[] = [
    {
      ...previous,
      position: "1",
      type: "launch.decision-requested",
      factId: "previous-decision",
      action: "disable",
    },
    {
      ...previous,
      position: "2",
      type: "launch.decision-answered",
      decision: "previous-decision",
      accepted: false,
      reason: "Previous request was refused",
    },
  ];
  expect(decision(launch, false, rejectedEvents)).not.toContain(
    "Previous request was refused",
  );
  expect(
    decision({ ...launch, pending: null }, false, rejectedEvents),
  ).not.toContain("Decision refused");
  expect(
    render(
      <LaunchProtection launch={{ ...view, stage: "protected" }} />,
      studioOnly,
    ),
  ).toContain("Protection does not roll back the deployment.");
});

test("a newer Studio launch projection never adds an unsupported action or effect", async () => {
  const { artifact } = await hypothesis(ids.onePageCheckout, studioOnly);
  const launch = artifact.launches?.[0];
  if (!launch?.pending) throw new Error("Missing launch decision");
  const newer = {
    ...launch,
    stage: "future-stage",
    pending: { ...launch.pending, actions: ["force-enable", "disable"] },
    effects: [
      ...launch.effects,
      { effect: "force-enable", outcome: "requested" as const },
    ],
  };
  const markup = text(
    render(
      <>
        <LaunchStatus launch={newer} />
        <LaunchDecision
          artifact={artifact}
          launch={newer}
          events={[]}
          reload={async () => {}}
          readFailed={false}
        />
        <LaunchProtection launch={newer} />
      </>,
      studioOnly,
    ),
  );
  expect(markup).toContain("State not shown in this version");
  expect(markup).toContain("Turn off exposure");
  expect(markup).not.toContain("force-enable");
});

test("the official comparison displays both ordered groups, exact values and the approved criterion", async () => {
  const { artifact } = await hypothesis(ids.onePageCheckout, studioOnly);
  const launch = artifact.launches?.find(
    ({ launch }) => launch === demoLaunchIds[2],
  );
  if (launch?.comparison?.status !== "ready")
    throw new Error("Missing comparison");
  const { comparison } = launch;
  const [control, treatment] = comparison.groups;
  const ready = text(render(<LaunchComparison launch={launch} />, studioOnly));
  expect(ready).toContain("Experiment payment-step-v2");
  expect(ready).toContain("Metric orders");
  expect(ready).toContain("Comparison window");
  expect(ready).toContain("Observed at");
  expect(ready).toContain("A · Control current-flow Value: 0 100 samples");
  expect(ready).toContain("B · Treatment new-flow Value: 0.04 120 samples");
  expect(ready.indexOf("A · Control")).toBeLessThan(
    ready.indexOf("B · Treatment"),
  );
  expect(ready).toMatch(/Difference B − A: \+\s*0.04/);
  expect(ready).toContain(`Approved criterion ${comparison.criteria}`);
  expect(ready).not.toMatch(/winner|won|significance/i);
  const negative = {
    ...launch,
    comparison: {
      ...comparison,
      groups: [
        control,
        { ...treatment, value: -0.04, sampleCount: 0 },
      ] as const,
      difference: -0.04,
    },
  };
  const markup = text(
    render(<LaunchComparison launch={negative} />, studioOnly),
  );
  expect(markup).toContain("Value: -0.04 0 samples");
  expect(markup).toContain("Difference B − A: -0.04");
});

test("the launch detail distinguishes missing and unusable evidence and keeps other offered actions", async () => {
  const { artifact } = await hypothesis(ids.onePageCheckout, studioOnly);
  const launch = artifact.launches?.find(
    ({ launch }) => launch === demoLaunchIds[2],
  );
  if (launch?.comparison?.status !== "ready")
    throw new Error("Missing comparison");
  const detail = (current = launch) =>
    text(
      render(
        <>
          <LaunchComparison launch={current} />
          <LaunchDecision
            artifact={artifact}
            launch={current}
            events={[]}
            reload={async () => {}}
            readFailed={false}
          />
        </>,
        studioOnly,
      ),
    );
  expect(detail()).toContain("Promote treatment to 100%");
  expect(detail({ ...launch, canDecide: false })).not.toContain(
    "Promote treatment",
  );
  for (const [reason, label] of [
    ["unavailable", "Verified data unavailable."],
    ["invalid", "The result does not meet the comparison requirements."],
    ["stale", "The observation is out of date."],
  ] as const) {
    const unavailable = detail({
      ...launch,
      comparison: { ...launch.comparison, status: "unavailable", reason },
    });
    expect(unavailable).toContain(`Comparison unavailable. ${label}`);
    expect(unavailable).not.toContain("Promote treatment");
    expect(unavailable).toContain("Turn off exposure");
    expect(unavailable).toContain("Ask for a new check");
  }
  for (const comparison of [null, undefined]) {
    const missing = detail({ ...launch, comparison });
    expect(missing).toContain("No comparison recorded.");
    expect(missing).not.toContain("Promote treatment");
  }
});

test("promotion stage, exposure uncertainty, and experiment closure are rendered separately", async () => {
  const { artifact } = await hypothesis(ids.onePageCheckout, studioOnly);
  const launch = artifact.launches?.find(
    ({ launch }) => launch === demoLaunchIds[2],
  );
  if (!launch) throw new Error("Missing launch");
  const pending = {
    ...launch,
    stage: "promoting",
    reason: "Promotion is waiting for provider confirmation.",
    pending: null,
    readings: [
      {
        metric: "errors",
        variant: "treatment",
        minimumSample: 100,
        anomalyRules: ["rate-spike"],
        worseWhen: "higher",
        limit: 0.02,
        value: 0.01,
        sampleCount: 120,
        observedAt: "2026-12-09T15:55:00Z",
        problem: null,
      },
    ],
    effects: [
      { effect: "promote", outcome: "unknown" },
      { effect: "end", outcome: "requested" },
    ],
  } as const;
  const status = (current: LaunchView = pending) =>
    text(
      render(
        <>
          <LaunchStatus launch={current} />
          <LaunchProtection launch={current} />
        </>,
        studioOnly,
      ),
    );
  const uncertain = status();
  expect(uncertain).toContain("Promoting");
  expect(uncertain).toContain(pending.reason);
  expect(uncertain).toContain("rules: rate-spike");
  expect(uncertain).toMatch(/Flag promotion to 100%:\s+Confirmation uncertain/);
  expect(uncertain).toMatch(/Experiment ended:\s+Pending/);
  expect(uncertain).not.toContain("Treatment promoted");
  const waitingForFlagOff = status({
    ...pending,
    stage: "protecting",
    effects: [
      { effect: "promote", outcome: "unknown" },
      { effect: "disable", outcome: "requested" },
    ],
  });
  expect(waitingForFlagOff).toContain(
    "Turning off the flag is waiting for confirmation of the earlier promotion.",
  );
  expect(waitingForFlagOff).not.toContain("Exposure turned off");
  const complete = status({
    ...launch,
    stage: "promoted",
    effects: [
      { effect: "promote", outcome: "confirmed" },
      { effect: "end", outcome: "confirmed" },
    ],
  });
  expect(complete).toContain("Treatment promoted");
  expect(complete).toMatch(/Flag promotion to 100%:\s+Confirmed/);
  expect(complete).toMatch(/Experiment ended:\s+Confirmed/);
  expect(complete).toContain("Promotion does not roll back the deployment.");
});

test("an empty launch list keeps the automatic square locked or stopped", async () => {
  const data = await hypothesis(ids.deliveryTracking, studioOnly);
  const artifact = { ...data.artifact, launches: [] };
  const squareFor = (extras: typeof data.extras) =>
    matrix({ ...data, config, artifact, extras })
      .rows.flatMap((row) => row.cells)
      .find(({ question }) => question === "how-it-ships");
  expect(squareFor(data.extras)?.state).toBe("locked");
  expect(squareFor({ ...data.extras, decision: known("stop") })).toMatchObject({
    state: "stopped",
    note: "The hypothesis stopped at the decision",
  });
});

test("the automatic question preserves the legacy rollout when no durable launch exists", async () => {
  const fixture = await world(700_000);
  const data = await hypothesis(ids.typoSearch, fixture.demo.extras, fixture);
  const square = data.matrix.rows
    .flatMap(({ cells }) => cells)
    .find(({ question }) => question === "how-it-ships");
  if (!square) throw new Error("Missing automatic square");
  for (const launches of [undefined, []]) {
    const legacy = { ...data, artifact: { ...data.artifact, launches } };
    const page = render(
      <QuestionView data={legacy} cell={square} tab="product" />,
      fixture.demo.extras,
    );
    expect(page).toContain("Audience");
    expect(page).toContain("Every shopper who searches");
    expect(page).not.toContain("Production signal");
  }
});

test("Home and Queue mark capped counts and ages; Home keeps the complete historical series", async () => {
  const { api, token, demo } = await world();
  const artifacts = ok(await api.artifacts(token));
  const summaries = await Promise.all(
    artifacts
      .filter((a) => isHypothesis(config, a))
      .map(async (a) =>
        summarize(
          config,
          a,
          executionRuns(ok(await api.artifactEvents(token, a.id)).events),
          demo.extras.forArtifact(a.id),
          displayTitle(a),
        ),
      ),
  );
  const now = Date.parse("2026-12-09T12:00:00Z");
  const inbox: InboxData = {
    groups: [
      {
        kind: "Failed round",
        items: [
          {
            artifact: "a1",
            title: "Fix",
            route: { screen: "step", flowRun: "f1", step: "plan" },
            kind: "Failed round",
            since: null,
            waiting: null,
            status: "Plan",
            unread: true,
          },
        ],
      },
    ],
    more: true,
    refusal: null,
    busy: false,
    stale: false,
    connected: true,
    activityFailed: false,
    refresh: noop,
  };
  const home = render(
    <HomeView
      me="leo"
      now={now}
      data={{
        inbox,
        summaries,
        historyStatus: "",
        funnelReady: true,
        others: [
          {
            key: "step2",
            artifact: "a2",
            title: "Other",
            since: null,
            text: "waiting for engineering",
          },
        ],
        alone: 3,
        activeMore: true,
        activeStatus: "",
      }}
    />,
    demo.extras,
    artifacts,
  );
  const queue = render(
    <QueueView inbox={inbox} kind={null} now={now} />,
    demo.extras,
  );
  for (const page of [home, queue]) {
    expect(page).toContain("1 loaded");
    expect(page).toContain("view=list&amp;needsMe=true");
    expect(page).toContain("Details unavailable");
    expect(page).toContain("age unavailable");
    expect(page).toContain('href="#/flow-runs/f1/steps/plan"');
    expect(page).not.toContain("no one waiting");
  }
  expect(text(home)).toContain("Partial results.");
  expect(text(home)).toContain("waiting for engineering");
  expect(text(home)).toContain("opened 14 closed 3");
  expect(home).toContain("Free shipping progress bar");
  expect(text(home)).toMatch(/From idea to decision .* days/);
});

test("a complete empty inbox, a failed first read and stale results are distinct", () => {
  const empty: InboxData = {
    groups: [],
    more: false,
    refusal: null,
    busy: false,
    stale: false,
    connected: true,
    activityFailed: false,
    refresh: noop,
  };
  const renderInbox = (inbox: InboxData) =>
    render(<QueueView inbox={inbox} kind={null} now={0} />, studioOnly);
  expect(renderInbox(empty)).toContain("Nothing needs you right now.");
  const refused = renderInbox({
    ...empty,
    groups: null,
    refusal: apiRefusal(503, "unreachable", "No response"),
  });
  expect(refused).toContain("Could not refresh the inbox.");
  expect(refused).not.toContain("Nothing needs you");
  const stale = renderInbox({ ...empty, connected: false, stale: true });
  expect(stale).toContain("Inbox is out of sync.");
  expect(stale).not.toContain("Nothing needs you");
});

async function hypothesis(
  id: string,
  extras: ExtrasSource,
  w?: Pick<Awaited<ReturnType<typeof world>>, "api" | "token">,
) {
  const { api, token } = w ?? (await world());
  const artifact = ok(await api.artifact(token, id)) as Artifact;
  const events = ok(await api.artifactEvents(token, id)).events;
  const runs = executionRuns(events);
  const reads = new Map<string, Step | null>();
  for (const s of stepsToRead(config, artifact))
    reads.set(
      readKey(s.flow, s.step),
      ok(await api.step(token, s.flowRun, s.step)),
    );
  const x = extras.forArtifact(id);
  return {
    artifact,
    reads,
    runs,
    extras: x,
    matrix: matrix({ config, artifact, reads, runs, extras: x }),
    title: displayTitle(artifact),
    events,
    refusal: null,
    reload: async () => {},
  };
}

test("the board: one column per running state and the Closed numbers with the history link", async () => {
  const { api, token, demo } = await world();
  const all = ok(await api.artifacts(token)).filter((a) =>
    isHypothesis(config, a),
  );
  const summaries = await Promise.all(
    all.map(async (a) =>
      summarize(
        config,
        a,
        executionRuns(ok(await api.artifactEvents(token, a.id)).events),
        demo.extras.forArtifact(a.id),
        a.id,
      ),
    ),
  );
  const t = text(
    render(<HypothesesView summaries={summaries} only={null} />, demo.extras),
  );
  for (const column of [
    "Defining",
    "Decided",
    "Building",
    "Live",
    "Closed",
    "Learned",
    "Confirmed",
    "Stopped at decision",
    "View history",
    "Archived",
  ])
    expect(t).toContain(column);
});

test("a hypothesis leaves the board for the archive and returns with its answers and activity", async () => {
  const w = await world();
  const { api, demo, token } = w;
  const id = ids.deliveryTracking;
  const title = "A hypothesis waiting for a person";
  const answer =
    "Every day shoppers email support to ask where their order is.";
  ok(await api.renameArtifact(token, id, title));

  const board = async () => {
    const summaries = ok(await api.artifacts(token))
      .filter((a) => isHypothesis(config, a))
      .map((a) =>
        summarize(
          config,
          a,
          [],
          demo.extras.forArtifact(a.id),
          displayTitle(a),
        ),
      );
    return render(
      <HypothesesView summaries={summaries} only={null} />,
      demo.extras,
    );
  };
  const detail = async () =>
    render(
      <HypothesisView data={await hypothesis(id, demo.extras, w)} />,
      demo.extras,
    );

  expect(await board()).toContain(`href="#/hypothesis/${id}"`);
  const active = await detail();
  expect(active).toContain("Edit title");
  expect(active).toContain(">Archive</button>");
  expect(active).toContain('class="pb-now"');

  ok(await api.archiveArtifact(token, id));
  expect(await board()).not.toContain(`href="#/hypothesis/${id}"`);
  const page = ok(await api.artifactList(token, { archive: "archived" }));
  const archived = render(
    <HypothesisListView
      list={{
        ...listStart(archiveFilters),
        rows: page.artifacts.map((summary) => ({
          summary,
          title: summary.title ?? summary.id,
        })),
        pages: 1,
      }}
      more={noop}
      refresh={noop}
      connected
    />,
    demo.extras,
  );
  expect(archived).toContain(`href="#/hypothesis/${id}"`);
  expect(archived).toContain(title);
  expect(archived).toContain(">Unarchive</button>");
  const archivedDetail = await detail();
  expect(archivedDetail).toContain(">Unarchive</button>");
  expect(archivedDetail).not.toContain("Edit title");
  expect(archivedDetail).not.toContain('class="pb-now"');
  expect(archivedDetail).toContain(`href="#/hypothesis/${id}/why"`);
  expect(archivedDetail).toContain(answer);
  expect(archivedDetail).toContain("leo archived it");

  ok(await api.unarchiveArtifact(token, id));
  expect(await board()).toContain(`href="#/hypothesis/${id}"`);
  expect(ok(await api.artifacts(token, true))).toEqual([]);
  const restored = await detail();
  expect(restored).toContain(title);
  expect(restored).toContain(answer);
  expect(restored).toContain("leo archived it");
  expect(restored).toContain("leo unarchived it");
  expect(restored).toContain("Edit title");
});

test("the archive distinguishes loading, a refusal, an empty page with a cursor and unread details", async () => {
  const w = await world();
  const data = await hypothesis(ids.deliveryTracking, w.demo.extras, w);
  const { archived, ...legacy } = data.artifact;
  expect(archived).toBe(false);
  const list = (patch: Partial<ReturnType<typeof listStart>> = {}) =>
    render(
      <HypothesisListView
        list={{ ...listStart(archiveFilters), ...patch }}
        more={noop}
        refresh={noop}
        connected
      />,
      w.demo.extras,
    );
  expect(list()).toContain("Loading…");
  expect(list({ pages: 1 })).toContain("No hypotheses found.");
  expect(list({ pages: 1, cursor: "next" })).toContain(">Load more</button>");
  expect(list({ pages: 1, unread: 1 })).toContain(
    "Studio did not return all details.",
  );
  expect(list({ pages: 1, unread: 1 })).not.toContain("No hypotheses");
  const failed = list({ refusal: apiRefusal(404, "not-found", "") });
  expect(failed).toContain('role="alert"');
  expect(failed).not.toContain("Loading…");
  expect(failed).not.toContain("No hypotheses found.");
  expect(failed).toContain('href="#/hypotheses"');
  const legacyDetail = render(
    <HypothesisView data={{ ...data, artifact: legacy }} />,
    w.demo.extras,
  );
  expect(legacyDetail).toContain(data.title);
  expect(legacyDetail).toContain("Edit title");
  expect(legacyDetail).not.toContain(">Archive</button>");
});

test("a live hypothesis with the demo's data shows rollout and signal; in production those squares keep their place, without data", async () => {
  const { demo } = await world();
  const demoData = await hypothesis(ids.onePageCheckout, demo.extras);
  const withData = text(
    render(<HypothesisView data={demoData} />, demo.extras),
  );
  expect(withData).toContain("Live");
  expect(withData).toContain("How does it ship?");
  expect(withData).not.toContain("No data");
  const prod = await hypothesis(ids.onePageCheckout, studioOnly);
  const real = text(render(<HypothesisView data={prod} />, studioOnly));
  expect(real).toContain("No data");
  expect(real).toContain(
    "The rollout belongs to the Orchestrator and is not in Studio&#x27;s API.",
  );
});

test("the hypothesis keeps its matrix and activity while the library loads, is empty, or is unavailable", async () => {
  const w = await world();
  const data = await hypothesis(ids.onePageCheckout, w.demo.extras, w);
  const page = (loaded: Loaded<Library>) =>
    text(
      render(
        <HypothesisView
          data={data}
          files={
            <ArtifactFiles
              artifact={data.artifact}
              loaded={loaded}
              refreshArtifact={noop}
            />
          }
        />,
        w.demo.extras,
      ),
    );
  const loading = page({ data: null, refusal: null, reload: async () => {} });
  const empty = page({
    data: ok(await w.api.library(w.token, data.artifact.id)),
    refusal: null,
    reload: async () => {},
  });
  const legacy = page({
    data: null,
    refusal: apiRefusal(404, "not-found", ""),
    reload: async () => {},
  });
  expect(loading).toContain("Loading files…");
  expect(empty).toContain("No attached files.");
  expect(legacy).toContain("Could not load files.");
  for (const rendered of [loading, empty, legacy]) {
    expect(rendered).toContain("How does it ship?");
    expect(rendered).toContain("Activity");
    expect(rendered).toContain("Files");
  }
});

test("the library displays the warning before attach and leaves only downloads on an archived artifact", async () => {
  const { api, token, demo } = await world();
  const id = ids.deliveryTracking;
  const artifact = ok(await api.artifact(token, id));
  const file = new File(["Fictitious research"], "research.md", {
    type: "text/markdown",
  });
  const attachment = ok(await api.attachFile(token, id, file, "upload"));
  ok(await api.considerFile(token, id, attachment.id, false, "exclude"));
  expect(
    await ok(await api.downloadFile(token, id, attachment.id)).text(),
  ).toBe("Fictitious research");
  const data = await hypothesis(id, demo.extras, { api, token });
  const loaded = {
    data: ok(await api.library(token, id)),
    refusal: null,
    reload: async () => {},
  };
  const active = text(
    render(
      <HypothesisView
        data={data}
        files={
          <ArtifactFiles
            artifact={artifact}
            loaded={loaded}
            refreshArtifact={noop}
          />
        }
      />,
      demo.extras,
    ),
  );
  const warning =
    "Attaching a file shares it with teammates and may send it to the AI";
  expect(active.indexOf(warning)).toBeGreaterThan(-1);
  expect(active.indexOf(warning)).toBeLessThan(active.indexOf(" Attach "));
  expect(active).toContain(
    "Each generation receives the files selected at that time.",
  );
  expect(active).toContain("Excluded");
  expect(active).toContain("leo attached “research.md”");
  expect(active).toContain("leo disregarded “research.md”");
  const archived = render(
    <ArtifactFiles
      artifact={{ ...artifact, archived: true }}
      loaded={loaded}
      refreshArtifact={noop}
    />,
    demo.extras,
  );
  expect(archived).toContain('aria-label="Download research.md"');
  expect(archived).toContain("read-only");
  expect(archived).not.toContain('type="file"');
  expect(archived).not.toContain('aria-label="Consider research.md"');
});

test("library history uses the flow run's names, version and local time for people and AI rounds", async () => {
  const demo = createDemo({
    mockup: true,
    now: () => Date.parse("2026-12-15T13:00:00Z"),
  });
  const { api } = demo.world;
  const { token } = ok(await api.signIn("leo", "demo"));
  const artifact = ok(await api.artifact(token, "demo-mockup-artifact"));
  const library = ok(await api.library(token, artifact.id));
  const markup = render(
    <ArtifactFiles
      artifact={artifact}
      loaded={{ data: library, refusal: null, reload: async () => {} }}
      refreshArtifact={noop}
    />,
    demo.extras,
  );
  const shown = text(markup);
  expect(shown).toContain(
    "AI run generated “Fictitious summary.md” · Mockup review › Review the card · Version 2",
  );
  expect(shown).toContain(
    "maya disregarded “Fictitious research.txt” · Mockup review › Review the card · Version 1",
  );
  expect(shown).toContain("leo attached “Fictitious research.txt”");
  expect(shown).toContain("Dec 15, 2026, 12:59 PM");
  expect(shown).not.toContain("UTC");
  expect(markup).toContain('title="demo-mockup-round-2"');
});

test("the Engineering tab: PRs from the events; branch, checks and metrics only when something carries them", async () => {
  const { demo } = await world();
  const data = await hypothesis(ids.onePageCheckout, studioOnly);
  const c = data.matrix.rows
    .flatMap((r) => r.cells)
    .find((x) => x.question === "good-enough");
  if (!c) throw new Error("no square");
  const t = text(
    render(<QuestionView data={data} cell={c} tab="engineering" />, studioOnly),
  );
  expect(t).toContain(`#${demoPulls.checkoutApi.number}`);
  expect(t).toContain("Branch, checks, diff, and review: no data");
  expect(t).toContain("Environment and rollout: no data");
  expect(t).toContain("Model");
  const withDemo = await hypothesis(ids.onePageCheckout, demo.extras);
  const cd = withDemo.matrix.rows
    .flatMap((r) => r.cells)
    .find((x) => x.question === "good-enough");
  if (!cd) throw new Error("no square");
  const td = text(
    render(
      <QuestionView data={withDemo} cell={cd} tab="engineering" />,
      demo.extras,
    ),
  );
  expect(td).toContain("Branch");
  expect(td).not.toContain("Branch, checks, diff, and review: no data");
});

test("both execution tabs use only the displayed run's permission and preserve legacy panels", async () => {
  const data = await hypothesis(ids.onePageCheckout, studioOnly);
  const cell = data.matrix.rows
    .flatMap((row) => row.cells)
    .find((entry) => entry.question === "good-enough");
  if (cell?.source?.kind !== "execution")
    throw new Error("no execution square");
  const run = cell.source.run;
  const { executionRuns, ...legacyArtifact } = data.artifact;
  if (executionRuns === undefined || executionRuns.length !== 2)
    throw new Error("expected two runs");
  const denied = {
    ...data.artifact,
    executionRuns: executionRuns.map((entry) =>
      entry.id === run
        ? {
            ...entry,
            restart: {
              canRestart: false as const,
              reason: { code: "role-required", message: "role required" },
            },
          }
        : entry,
    ),
  };
  for (const tab of ["product", "engineering"] as const) {
    expect(
      render(<QuestionView data={data} cell={cell} tab={tab} />, studioOnly),
    ).toContain("Run again");
    for (const artifact of [denied, legacyArtifact]) {
      const page = render(
        <QuestionView data={{ ...data, artifact }} cell={cell} tab={tab} />,
        studioOnly,
      );
      expect(page).not.toContain("Run again");
      expect(page).toContain(`#${demoPulls.checkoutApi.number}`);
    }
  }
});

test("rollout retention shows Studio's reason on the hypothesis and both execution tabs, then clears", async () => {
  const initial = await hypothesis(ids.onePageCheckout, studioOnly);
  const original = initial.matrix.rows
    .flatMap(({ cells }) => cells)
    .find(({ question }) => question === "good-enough");
  if (original?.source?.kind !== "execution")
    throw new Error("Missing execution square");
  const target = original.source.run;
  const wait = {
    kind: "resource-check",
    reason: "The approved flag was not found.",
  } as const;
  const artifact = {
    ...initial.artifact,
    executionRuns: initial.artifact.executionRuns?.map((entry) =>
      entry.id === target
        ? {
            ...entry,
            state: "stopped" as const,
            rolloutWait: wait,
            canResolve: false,
            restart: {
              canRestart: false as const,
              reason: { code: "execution-running", message: "" },
            },
          }
        : entry,
    ),
  };
  const dataWith = (released: boolean) => {
    const runs = initial.runs.map((run) =>
      run.id === target
        ? {
            ...run,
            state: "running" as const,
            ending: null,
            rolloutWait: released ? null : undefined,
          }
        : run,
    );
    return {
      ...initial,
      artifact,
      runs,
      matrix: matrix({
        config,
        artifact,
        runs,
        reads: initial.reads,
        extras: initial.extras,
      }),
    };
  };
  for (const released of [false, true]) {
    const data = dataWith(released);
    const cell = data.matrix.rows
      .flatMap(({ cells }) => cells)
      .find(({ question }) => question === "good-enough");
    if (!cell) throw new Error("Missing execution square");
    expect(data.matrix.state).toBe(initial.matrix.state);
    const screens = [
      render(<HypothesisView data={data} />, studioOnly),
      ...(["product", "engineering"] as const).map((tab) =>
        render(<QuestionView data={data} cell={cell} tab={tab} />, studioOnly),
      ),
    ];
    for (const markup of screens) {
      if (released) expect(markup).not.toContain(wait.reason);
      else {
        expect(markup).toContain(wait.reason);
        expect(markup).toContain("Merge held by the rollout check");
      }
      expect(markup).not.toContain("Resolve");
    }
  }
});

test("the execution square follows another session's request even with a stale artifact read", async () => {
  const w = await world();
  const data = await hypothesis(ids.invoices, studioOnly, w);
  const cellOf = (detail: typeof data) => {
    const cell = detail.matrix.rows
      .flatMap((row) => row.cells)
      .find((entry) => entry.question === "good-enough");
    if (cell?.source?.kind !== "execution")
      throw new Error("no execution square");
    return { cell, run: cell.source.run };
  };
  const original = cellOf(data);
  const note = "Private note from the other session";
  const other = ok(await w.api.signIn("sam", "demo"));
  ok(
    await w.api.restartExecutionRun(
      other.token,
      ids.invoices,
      original.run,
      "from-scratch",
      note,
    ),
  );
  const asked = await hypothesis(ids.invoices, studioOnly, w);
  expect(cellOf(asked).run).toBe(original.run);
  const waiting = render(
    <QuestionView
      data={{ ...asked, artifact: data.artifact }}
      cell={original.cell}
      tab="engineering"
    />,
    studioOnly,
  );
  expect(waiting).toContain("Rerun requested");
  expect(waiting).not.toContain("Run again");
  expect(waiting).toContain(`#${demoPulls.invoices.number}`);
  expect(render(<HypothesisView data={asked} />, studioOnly)).not.toContain(
    note,
  );
  w.tick(5100);
  const started = await hypothesis(ids.invoices, studioOnly, w);
  const current = cellOf(started);
  expect(current.run).not.toBe(original.run);
  const page = render(
    <QuestionView data={started} cell={current.cell} tab="engineering" />,
    studioOnly,
  );
  expect(page).not.toContain("Rerun requested");
  expect(page).toContain("No pull requests yet.");
});

test("the existing execution panel follows resolution, keeps the partial result and clears its block", async () => {
  const w = await world();
  const id = ids.orderExport;
  const before = await hypothesis(id, studioOnly, w);
  const cellOf = (data: typeof before) => {
    const cell = data.matrix.rows
      .flatMap((row) => row.cells)
      .find((entry) => entry.question === "good-enough");
    if (cell?.source?.kind !== "execution")
      throw new Error("missing test execution");
    return { cell, run: cell.source.run };
  };
  const page = (
    data: typeof before,
    tab: "product" | "engineering" = "product",
  ) =>
    render(
      <QuestionView data={data} cell={cellOf(data).cell} tab={tab} />,
      studioOnly,
    );

  const { run } = cellOf(before);
  for (const tab of ["product", "engineering"] as const) {
    expect(page(before, tab)).toContain("Resolve");
    expect(page(before, tab)).toContain("Stopped · Partial merge");
    const { executionRuns, ...artifact } = before.artifact;
    const view = executionRuns?.[0];
    if (!view) throw new Error("missing test execution permission");
    const { canResolve, ...legacy } = view;
    expect(canResolve).toBe(true);
    const otherRun = { ...view, id: "other-run" };
    for (const denied of [
      { ...artifact, executionRuns: [legacy, otherRun] },
      { ...artifact, executionRuns: [{ ...view, canResolve: false }] },
      { ...before.artifact, archived: true },
    ]) {
      expect(page({ ...before, artifact: denied }, tab)).not.toContain(
        "Resolve",
      );
      expect(page({ ...before, artifact: denied }, tab)).toContain(
        `#${demoPulls.exportApi.number}`,
      );
    }
  }

  const other = ok(await w.api.signIn("sam", "demo"));
  const note = "fictional resolution note";
  ok(await w.api.resolveExecutionRun(other.token, id, run, note));
  const requested = await hypothesis(id, studioOnly, w);
  for (const pending of [
    requested,
    { ...requested, artifact: before.artifact },
    { ...before, artifact: requested.artifact },
  ]) {
    const waiting = page(pending);
    expect(waiting).toContain("Resolution request pending");
    expect(waiting).toContain("Stopped · Partial merge");
    expect(waiting).not.toContain("Resolve");
    expect(waiting).not.toContain("Resolved");
  }
  const runningEvents = before.events.filter(
    (event) =>
      event.type !== "execution-run.stopped" || event.executionRun !== run,
  );
  const running = {
    ...before,
    events: runningEvents,
    runs: executionRuns(runningEvents),
  };
  expect(running.runs.find((entry) => entry.id === run)?.state).toBe("running");
  for (const artifact of [before.artifact, requested.artifact]) {
    const view = page({ ...running, artifact });
    expect(view).not.toContain("Resolve");
    expect(view).not.toContain("Resolution request pending");
  }
  w.tick(5000);
  const rejected = await hypothesis(id, studioOnly, w);
  const refused = page(rejected);
  expect(refused).toContain("Resolution request refused.");
  expect(refused).toContain("Resolve");
  expect(refused).toContain("Stopped · Partial merge");
  expect(refused).not.toContain("the demo rejected the first request");
  expect(
    waitingOthers(config, "leo", [], rejected.runs, () => ""),
  ).toHaveLength(1);

  ok(await w.api.resolveExecutionRun(w.token, id, run, note));
  const retried = await hypothesis(id, studioOnly, w);
  expect(page(retried)).toContain("Resolution request pending");
  expect(page(retried)).not.toContain("Resolution request refused");
  w.tick(5000);
  const resolved = await hypothesis(id, studioOnly, w);
  const { cell } = cellOf(resolved);
  expect(cell).toMatchObject({ state: "resolved", note: "Resolved" });
  expect(cell.answer).toBe(cellOf(before).cell.answer);
  for (const tab of ["product", "engineering"] as const) {
    const result = page(resolved, tab);
    expect(result).toContain("Resolved");
    expect(result).toContain("Part was already merged");
    expect(result).toContain(`#${demoPulls.exportApi.number}`);
    expect(result).toContain("Run again");
    expect(result).not.toMatch(/\bResolve\b/);
    expect(result).not.toContain("Execution completed");
  }
  const board = render(<HypothesisView data={resolved} />, studioOnly);
  expect(board).toContain("Resolved");
  expect(board).not.toContain(note);
  expect(waitingOthers(config, "leo", [], resolved.runs, () => "")).toEqual([]);
  const summary = summarize(
    config,
    resolved.artifact,
    resolved.runs,
    resolved.extras,
    resolved.title,
  );
  expect(summary).toMatchObject({ state: "building" });
});

test("the title comes from the API; a person's edit shows in the activity, and Studio refuses a blank one (PR #59)", async () => {
  const w = await world();
  const before = await hypothesis(ids.onePageCheckout, studioOnly, w);
  expect(before.title).toBe("One-page checkout");
  const blank = await w.api.renameArtifact(w.token, ids.onePageCheckout, "   ");
  expect(isApiRefusal(blank) ? [blank.status, blank.code] : blank).toEqual([
    400,
    "invalid-request",
  ]);
  expect(
    ok(
      await w.api.renameArtifact(
        w.token,
        ids.onePageCheckout,
        "Checkout without an account",
      ),
    ),
  ).toBeNull();
  const after = await hypothesis(ids.onePageCheckout, studioOnly, w);
  expect(after.title).toBe("Checkout without an account");
  const t = text(render(<HypothesisView data={after} />, studioOnly));
  expect(t).toContain("Checkout without an account");
  expect(t).toContain("Edit title");
  expect(t).toContain("Activity");
  expect(t).toContain("leo changed the title to “Checkout without an account”");
});

test("one step, one square: the step page says where it is and which square it is", () => {
  const steps = questionOrder.flatMap((q) => {
    const s = config.squares[q];
    return s !== undefined && !isExecutionSource(s)
      ? [`${s.flow}/${s.step}`]
      : [];
  });
  expect(new Set(steps).size).toBe(steps.length);
  expect(questionOfStep(config, "idea", "register")).toBe("why");
  expect(questionOfStep(config, "idea", "frame")).toBe("how-we-know");
  expect(questionOfStep(config, "bet", "evidence")).toBe("what-we-know");
  const page = {
    flowName: "Idea",
    title: "Frame the bet",
    position: { index: 2, total: 2 },
  };
  expect(placeOf(config, "idea", "frame", page)).toEqual({
    location: "Idea › Frame the bet (2 of 2)",
    question: "How will we know it worked?",
  });
});

test("the hypothesis page: decision in words, answered count, initial evidence, observed results and the pending decision", async () => {
  const w = await world();
  const data = await hypothesis(ids.deliveryTracking, studioOnly, w);
  const t = text(render(<HypothesisView data={data} />, studioOnly));
  expect(t).toMatch(/\d of 9 questions answered/);
  expect(t).toContain("Initial evidence:");
  expect(t).not.toMatch(/(?<!Initial )evidence: /i);
  const decided = await hypothesis(ids.onePageCheckout, studioOnly, w);
  const d = text(render(<HypothesisView data={decided} />, studioOnly));
  expect(d).not.toContain("Decision build");
  expect(d).toContain("Decision Build");
  expect(d).toContain("3 answered");
  expect(d).not.toContain("decision pending");
  const pending = {
    ...decided,
    matrix: {
      ...decided.matrix,
      decision: { ...decided.matrix.decision, state: "waiting" as const },
    },
  };
  expect(text(render(<HypothesisView data={pending} />, studioOnly))).toContain(
    "3 answered · decision pending",
  );
});

test("the execution screen: waiting for the PR's approval on GitHub, PRs as owner/repo, its name in English, the validation instead of a missing count", async () => {
  const w = await world(80_000);
  const data = await hypothesis(ids.typoSearch, studioOnly, w);
  const c = data.matrix.rows
    .flatMap((r) => r.cells)
    .find((x) => x.question === "good-enough");
  if (!c) throw new Error("no square");
  const t = text(
    render(<QuestionView data={data} cell={c} tab="product" />, studioOnly),
  );
  expect(t).toContain("Waiting for approval on GitHub");
  expect(t).toContain("Waiting for");
  expect(t).not.toMatch(/Merge\s+Running/);
  expect(t).toContain(
    `${demoPulls.search.repository} #${demoPulls.search.number}`,
  );
  expect(t).not.toContain(`search #${demoPulls.search.number}`);
  expect(t).toContain("Implement the approved plan · version 1");
  expect(t).toContain("Validation finished");
  expect(t).toContain("Per-example results unavailable");
  expect(t).not.toContain("Example count");
  const dev = text(
    render(<QuestionView data={data} cell={c} tab="engineering" />, studioOnly),
  );
  expect(dev).toContain("Waiting for approval on GitHub");
});

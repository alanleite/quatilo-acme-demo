// What the playbook screens read: across hypotheses (artifacts, their
// activity events and the open steps), and for one hypothesis (the artifact,
// every configured step it reached, its events and its extras).
import { useEffect, useMemo, useRef, useState } from "react";
import {
  type Artifact,
  type ArtifactEvent,
  type ArtifactSummary,
  isApiRefusal,
  type Step,
} from "../../domain/api.ts";
import type { ArtifactExtras } from "../../domain/extras.ts";
import {
  type Blocked,
  flowStartedAt,
  groupPending,
  hypotheses,
  lastVersionAt,
  type PendingGroup,
  pendingItems,
  runningAlone,
  type Summary,
  summarize,
  summaryTitle,
  waitingOthers,
} from "../../domain/hypotheses.ts";
import {
  type Matrix,
  matrix,
  type QuestionId,
  readKey,
  runOf,
  type StepReads,
  stepsToRead,
  workspaceGaps,
} from "../../domain/playbook.ts";
import { executionRuns, type RunView } from "../../executions/model.ts";
import { useActivities, useArtifactActivity } from "./activity-hook.ts";
import {
  type DashboardState,
  dashboardCollection,
  emptyDashboard,
  panelStepKey,
} from "./dashboard.ts";
import { followUpdates } from "./follow.ts";
import { sleep, useFollow } from "./follow-hook.ts";
import { useLoad } from "./screens/load.ts";
import { useStudio } from "./studio.tsx";

export type BoardData = Readonly<{
  summaries: readonly Summary[] | null;
  runs: readonly RunView[];
  status: string;
}>;

/** The squares the workspace cannot feed (a flow or step the playbook names is not there). */
export function useGaps(): ReadonlyMap<QuestionId, string> {
  const { cycle, playbook } = useStudio();
  return useMemo(
    () =>
      cycle.flows === null
        ? new Map()
        : workspaceGaps(playbook, cycle.flows.flows),
    [cycle.flows, playbook],
  );
}

export function useBoard(): BoardData {
  const { cycle, extras, playbook } = useStudio();
  const artifacts = cycle.artifacts;
  const ids = useMemo(() => artifacts?.map((a) => a.id) ?? null, [artifacts]);
  const activity = useActivities(ids);
  const runs = activity.runs ?? [];
  const summaries = useMemo(
    () =>
      artifacts === null || activity.runs === null
        ? null
        : hypotheses(playbook, artifacts).map((a) =>
            summarize(
              playbook,
              a,
              runs.filter((r) => r.artifact === a.id),
              extras.forArtifact(a.id),
              cycle.title(a),
            ),
          ),
    [artifacts, activity.runs, runs, extras, playbook, cycle.title],
  );
  return { summaries, runs, status: activity.status };
}

export type InboxData = Readonly<{
  groups: readonly PendingGroup[] | null;
  more: boolean;
  refusal: DashboardState["inbox"]["refusal"];
  busy: boolean;
  stale: boolean;
  connected: boolean;
  activityFailed: boolean;
  refresh: () => void;
}>;

export type HomeData = Readonly<{
  inbox: InboxData;
  summaries: readonly Summary[] | null;
  historyStatus: string;
  funnelReady: boolean;
  others: readonly Blocked[] | null;
  alone: number | null;
  activeMore: boolean;
  activeStatus: string;
}>;

export function useDashboard(home: boolean): HomeData {
  const { api, session, cycle, extras, playbook, now, live, setLive } =
    useStudio();
  const [state, setState] = useState(emptyDashboard);
  const refresh = useRef<(() => void) | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    const controller = dashboardCollection({
      api,
      token: session.token,
      home,
      publish: setState,
      refreshHistory: cycle.reload,
    });
    refresh.current = controller.refresh;
    setState(emptyDashboard);
    void followUpdates(
      {
        stream: (signal) => api.listUpdates(session.token, signal),
        read: controller.refresh,
        live: (state) => {
          controller.connected(state.phase === "live");
          setLive(state);
        },
        now,
        sleep,
      },
      abort.signal,
    );
    return () => {
      refresh.current = null;
      controller.stop();
      abort.abort();
      setLive(null);
    };
  }, [api, session.token, home, now, setLive, cycle.reload]);

  const inboxRows = state.inbox.page?.rows ?? null;
  const activeRows = state.active.page?.rows ?? null;
  const full = home ? cycle.artifacts : null;
  const artifacts = useMemo(
    () => new Map(cycle.artifacts?.map((a) => [a.id, a])),
    [cycle.artifacts],
  );
  const historyIds = useMemo(
    () =>
      full
        ?.filter(
          (a) =>
            runOf(a, playbook.roles.build)?.state === "finished" &&
            runOf(a, playbook.roles.learning)?.state !== "finished",
        )
        .map((a) => a.id) ?? [],
    [full, playbook],
  );
  const activeIds = useMemo(
    () =>
      (activeRows ?? [])
        .filter(({ id, flowRun, stoppedExecutions }) => {
          const known = artifacts.get(id);
          return (
            flowRun?.state === "finished" ||
            flowRun?.step?.state === "open" ||
            Boolean(stoppedExecutions?.length) ||
            known === undefined ||
            known.flowRuns.some((r) => r.state === "finished")
          );
        })
        .map((row) => row.id),
    [activeRows, artifacts],
  );
  const ids = useMemo(
    () => [
      ...new Set([
        ...historyIds,
        ...activeIds,
        ...(inboxRows?.map((a) => a.id) ?? []),
      ]),
    ],
    [historyIds, activeIds, inboxRows],
  );
  const activity = useActivities(ids, false);
  const runsByArtifact = activity.byArtifact;
  const summaries = useMemo(
    () =>
      full === null
        ? null
        : hypotheses(playbook, full).map((a) =>
            summarize(
              playbook,
              a,
              runsByArtifact.get(a.id) ?? [],
              extras.forArtifact(a.id),
              cycle.title(a),
            ),
          ),
    [full, playbook, runsByArtifact, extras, cycle.title],
  );

  const stepOf = ({ flowRun }: ArtifactSummary) => {
    const summary = flowRun?.step;
    if (!flowRun || !summary) return null;
    const step = state.steps.get(panelStepKey(flowRun.id, summary.id));
    if (!step || step.step.state !== summary.state) return null;
    if (
      summary.state === "open" &&
      summary.version !== (step.current?.number ?? null)
    )
      return null;
    return step;
  };
  const titleOf = (row: ArtifactSummary) => {
    const detail = state.artifacts.get(row.id) ?? artifacts.get(row.id);
    return row.title?.trim() || !detail
      ? summaryTitle(row)
      : cycle.title(detail);
  };
  const startedAt = (row: ArtifactSummary) =>
    artifacts.get(row.id)?.flowRuns.find((r) => r.id === row.flowRun?.id)
      ?.startedAt ?? null;
  const groups =
    inboxRows === null
      ? null
      : groupPending(
          inboxRows.flatMap((row) =>
            pendingItems(playbook, session.username, {
              row,
              step: stepOf(row),
              detail: state.artifacts.get(row.id) ?? null,
              runs: runsByArtifact.get(row.id) ?? [],
              events: activity.events.get(row.id) ?? [],
              startedAt: startedAt(row),
              title: titleOf(row),
            }),
          ),
        );

  const activeRuns = (activeRows ?? []).flatMap(
    (row) => runsByArtifact.get(row.id) ?? [],
  );
  const activeTitles = new Map(
    activeRows?.map((row) => [row.id, titleOf(row)]),
  );
  const reportedStops = (activeRows ?? []).flatMap((row) =>
    (row.stoppedExecutions ?? []).map((stop) => ({
      key: stop.executionRun,
      artifact: row.id,
      title: titleOf(row),
      text: "Stopped execution",
      since: null,
    })),
  );
  const stoppedIds = new Set(reportedStops.map((stop) => stop.key));
  const open = (activeRows ?? []).flatMap((row) => {
    const run = row.flowRun;
    if (run?.step?.state !== "open") return [];
    const events = activity.events.get(row.id);
    const version = run.step.version ?? undefined;
    return [
      {
        step: stepOf(row),
        artifact: row.id,
        flow: run.flow.id,
        title: titleOf(row),
        since:
          lastVersionAt(events, run.id, run.step.id, version) ??
          flowStartedAt(events, run.id) ??
          startedAt(row),
      },
    ];
  });
  const activeRead = activeIds.every((id) => activity.events.has(id));
  const historyRead = historyIds.every((id) => activity.events.has(id));
  const activeUnread =
    open.some(({ step }) => step?.step.state !== "open") ||
    activeIds.some((id) => activity.failed.has(id));
  const historyFailed = historyIds.some((id) => activity.failed.has(id));
  const outOfSync =
    state.stale || live?.phase === "lost" || live?.phase === "stale";
  return {
    inbox: {
      groups,
      more: state.inbox.page?.more ?? false,
      refusal: state.inbox.refusal,
      busy: state.busy,
      stale: outOfSync,
      connected: live?.phase === "live",
      activityFailed:
        inboxRows?.some((row) => activity.failed.has(row.id)) ?? false,
      refresh: () => refresh.current?.(),
    },
    summaries,
    historyStatus:
      cycle.refusal || historyFailed
        ? "Some history may be out of date or unavailable."
        : "",
    funnelReady: full !== null && historyRead,
    others:
      activeRows === null
        ? null
        : waitingOthers(
            playbook,
            session.username,
            open,
            activeRuns,
            (id) => activeTitles.get(id) ?? id,
            reportedStops,
          ),
    alone:
      activeRows === null || !activeRead
        ? null
        : runningAlone(
            activeRows.filter((row) => row.flowRun?.step?.state === "writing")
              .length,
            activeRuns.filter((run) => !stoppedIds.has(run.id)),
          ),
    activeMore: state.active.page?.more ?? false,
    activeStatus: state.active.refusal
      ? "Could not refresh progress."
      : outOfSync && activeRows !== null
        ? "Progress is out of sync."
        : activeUnread
          ? "Some progress may be out of date or unavailable."
          : activeRows !== null && !activeRead
            ? "Loading progress…"
            : "",
  };
}

export type HypothesisData = Readonly<{
  artifact: Artifact | null;
  reads: StepReads;
  runs: readonly RunView[];
  extras: ArtifactExtras;
  matrix: Matrix | null;
  title: string;
  /** The hypothesis's activity, oldest first. */
  events: readonly ArtifactEvent[];
  refusal: string | null;
  reload: () => Promise<void>;
}>;

/** One hypothesis: its artifact, every configured step it reached (read again on each change), its executions and extras. */
export function useHypothesis(id: string, follow?: () => void): HypothesisData {
  const { api, session, extras, playbook, cycle } = useStudio();
  const gaps = useGaps();
  const loaded = useLoad(async () => {
    const artifact = await api.artifact(session.token, id);
    if (isApiRefusal(artifact)) return artifact;
    const wanted = stepsToRead(playbook, artifact);
    const steps = await Promise.all(
      wanted.map(
        async (w) =>
          [
            readKey(w.flow, w.step),
            await api.step(session.token, w.flowRun, w.step),
          ] as const,
      ),
    );
    const reads = new Map<string, Step | null>(
      steps.map(([k, s]) => [k, isApiRefusal(s) ? null : s]),
    );
    return { artifact, reads };
  }, id);
  useFollow(id, () => {
    void loaded.reload();
    follow?.();
  });
  const activity = useArtifactActivity(id);
  const runs = useMemo(() => {
    const all = activity.state.events;
    return all.length === 0 ? [] : executionRuns(all);
  }, [activity.state.events]);
  const x = extras.forArtifact(id);
  const data = loaded.data;
  const m = useMemo(
    () =>
      data === null
        ? null
        : matrix(
            {
              config: playbook,
              artifact: data.artifact,
              reads: data.reads,
              runs,
              extras: x,
            },
            gaps,
          ),
    [data, runs, x, playbook, gaps],
  );
  return {
    artifact: data?.artifact ?? null,
    reads: data?.reads ?? new Map(),
    runs,
    extras: x,
    matrix: m,
    title: data?.artifact ? cycle.title(data.artifact) : "",
    events: activity.state.events,
    refusal: loaded.refusal
      ? loaded.refusal.message || "Could not read the hypothesis."
      : null,
    reload: loaded.reload,
  };
}

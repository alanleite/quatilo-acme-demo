import {
  type ApiRefusal,
  type Artifact,
  type ArtifactPage,
  type ArtifactSummary,
  isApiRefusal,
  type ListQuery,
  type Step,
  unreachable,
} from "../../domain/api.ts";
import type { StudioApi } from "../../ports.ts";
import { readBatch } from "./read-batch.ts";

type Page = Readonly<{ rows: readonly ArtifactSummary[]; more: boolean }>;

async function readPages(
  api: StudioApi,
  token: string,
  query: ListQuery,
  current: () => boolean,
): Promise<Page | ApiRefusal | null> {
  const rows = new Map<string, ArtifactSummary>();
  let cursor: string | null = null;
  for (let page = 0; page < 5 && current(); page += 1) {
    const answer: ArtifactPage | ApiRefusal = await api
      .artifactList(token, {
        ...query,
        limit: 100,
        ...(cursor === null ? {} : { cursor }),
      })
      .catch(() => unreachable());
    if (!current()) return null;
    if (isApiRefusal(answer)) return answer;
    for (const row of answer.artifacts)
      if (!rows.has(row.id)) rows.set(row.id, row);
    cursor = answer.nextCursor;
    if (cursor === null) break;
  }
  return current() ? { rows: [...rows.values()], more: cursor !== null } : null;
}

type Rows = Readonly<{
  page: Page | null;
  refusal: ApiRefusal | null;
}>;

export type DashboardState = Readonly<{
  inbox: Rows;
  active: Rows;
  steps: ReadonlyMap<string, Step | null>;
  artifacts: ReadonlyMap<string, Artifact | null>;
  busy: boolean;
  stale: boolean;
}>;

const noRows: Rows = { page: null, refusal: null };

export const emptyDashboard: DashboardState = {
  inbox: noRows,
  active: noRows,
  steps: new Map(),
  artifacts: new Map(),
  busy: false,
  stale: false,
};

export const panelStepKey = (flowRun: string, step: string) =>
  `${flowRun}/${step}`;

const needsDetail = (row: ArtifactSummary) =>
  Boolean(row.stoppedExecutions?.length || row.pendingLaunches?.length);

export function dashboardCollection({
  api,
  token,
  home,
  publish,
  refreshHistory,
}: {
  api: StudioApi;
  token: string;
  home: boolean;
  publish: (state: DashboardState) => void;
  refreshHistory: () => void;
}) {
  let state = emptyDashboard;
  let connected = false;
  let reading = false;
  let revision = 0;
  let stopped = false;
  let queued = false;

  const update = (patch: Partial<DashboardState>) => {
    state = { ...state, ...patch };
    publish(state);
  };

  function rowsOf(answer: Page | ApiRefusal | null, before: Rows): Rows {
    if (answer === null) return before;
    return isApiRefusal(answer)
      ? { ...before, refusal: answer }
      : { page: answer, refusal: null };
  }

  async function read(started: number) {
    const current = () => !stopped && connected && revision === started;
    const [inbox, active] = await Promise.all([
      readPages(api, token, { needsMe: true }, current),
      home ? readPages(api, token, {}, current) : null,
    ]);
    if (!current()) return;
    const steps = new Map<string, { run: string; step: string }>();
    for (const answer of [inbox, active]) {
      if (answer === null || isApiRefusal(answer)) continue;
      for (const { flowRun } of answer.rows) {
        const step = flowRun?.step;
        if (flowRun && (step?.state === "open" || step?.state === "failed")) {
          steps.set(panelStepKey(flowRun.id, step.id), {
            run: flowRun.id,
            step: step.id,
          });
        }
      }
    }
    const tasks: (() => Promise<void>)[] = [];
    const stepAnswers = new Map(state.steps);
    const artifactAnswers = new Map(state.artifacts);
    for (const [key, { run, step }] of steps) {
      tasks.push(async () => {
        const answer = await api
          .step(token, run, step)
          .catch(() => unreachable());
        stepAnswers.set(key, isApiRefusal(answer) ? null : answer);
      });
    }
    if (inbox !== null && !isApiRefusal(inbox)) {
      for (const row of inbox.rows) {
        if (!needsDetail(row)) continue;
        tasks.push(async () => {
          const answer = await api
            .artifact(token, row.id)
            .catch(() => unreachable());
          artifactAnswers.set(row.id, isApiRefusal(answer) ? null : answer);
        });
      }
    }
    await readBatch(tasks, (task) => task(), current);
    if (!current()) return;
    const nextInbox = rowsOf(inbox, state.inbox);
    const nextActive = rowsOf(active, state.active);
    const keepSteps = new Set<string>();
    const keepArtifacts = new Set<string>();
    for (const row of nextInbox.page?.rows ?? [])
      if (needsDetail(row)) keepArtifacts.add(row.id);
    for (const page of [nextInbox.page, nextActive.page]) {
      for (const { flowRun } of page?.rows ?? [])
        if (flowRun?.step)
          keepSteps.add(panelStepKey(flowRun.id, flowRun.step.id));
    }
    update({
      inbox: nextInbox,
      active: nextActive,
      steps: new Map([...stepAnswers].filter(([key]) => keepSteps.has(key))),
      artifacts: new Map(
        [...artifactAnswers].filter(([id]) => keepArtifacts.has(id)),
      ),
      busy: false,
      stale: false,
    });
  }

  function start() {
    if (!connected || reading || stopped || !queued) return;
    queued = false;
    reading = true;
    if (home && revision > 1) refreshHistory();
    update({ busy: true });
    void read(revision).finally(() => {
      reading = false;
      start();
    });
  }

  return {
    connected(next: boolean) {
      if (connected && !next) {
        revision += 1;
        update({ busy: false, stale: true });
      }
      connected = next;
    },
    refresh() {
      revision += 1;
      queued = true;
      if (state.inbox.page !== null || state.active.page !== null)
        update({ stale: true });
      start();
    },
    stop() {
      stopped = true;
    },
  };
}

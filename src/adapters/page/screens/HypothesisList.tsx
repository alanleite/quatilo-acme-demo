import { useEffect, useMemo, useState } from "react";
import type { ArchiveFilter, Flows } from "../../../domain/api.ts";
import {
  changedWindows,
  type ListFilters,
} from "../../../domain/artifact-list.ts";
import { stateLabel } from "../../../domain/artifacts.ts";
import { refusalText } from "../../../domain/refusal.ts";
import { moment } from "../../../domain/words.ts";
import { followUpdates } from "../follow.ts";
import { sleep } from "../follow-hook.ts";
import { Button } from "../kit/elements.tsx";
import { type ListState, listStart, paginatedList } from "../list.ts";
import { Link, StateText } from "../pb.tsx";
import { Shell } from "../shell.tsx";
import { useStudio } from "../studio.tsx";
import { ArchiveAction } from "./Hypothesis.tsx";

const board = { screen: "hypotheses", state: null } as const;

const archiveChoices: Readonly<Record<ArchiveFilter, string>> = {
  active: "Active",
  archived: "Archived",
  all: "All",
};

function Filters({
  flows,
  filters,
  change,
}: {
  flows: Flows | null;
  filters: ListFilters;
  change: (filters: ListFilters) => void;
}) {
  const flow = flows?.flows.find((item) => item.id === filters.flow);
  const select = (patch: Partial<ListFilters>) =>
    change({ ...filters, ...patch });
  return (
    <fieldset className="pb-list-filters" aria-label="Filters">
      <nav className="pb-chips" aria-label="Archive status">
        {Object.entries(archiveChoices).map(([archive, label]) => (
          <Link
            key={archive}
            className="pb-chip"
            current={archive === filters.archive}
            to={{
              screen: "hypothesis-list",
              filters: { ...filters, archive: archive as ArchiveFilter },
            }}
          >
            {label}
          </Link>
        ))}
      </nav>
      <label>
        Flow
        <select
          className="app-select"
          value={filters.flow ?? ""}
          onChange={({ currentTarget }) =>
            select({ flow: currentTarget.value || null, step: null })
          }
        >
          <option value="">All flows</option>
          {filters.flow !== null && !flow ? (
            <option value={filters.flow}>{filters.flow}</option>
          ) : null}
          {flows?.flows.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Step
        <select
          className="app-select"
          value={filters.step ?? ""}
          disabled={filters.flow === null}
          onChange={({ currentTarget }) =>
            select({ step: currentTarget.value || null })
          }
        >
          <option value="">
            {filters.flow === null ? "Choose a flow" : "All steps"}
          </option>
          {filters.step !== null &&
          !flow?.steps.some((step) => step.id === filters.step) ? (
            <option value={filters.step}>{filters.step}</option>
          ) : null}
          {flow?.steps.map((step) => (
            <option key={step.id} value={step.id}>
              {step.name}
            </option>
          ))}
        </select>
      </label>
      <label>
        Changed since
        <select
          className="app-select"
          value={filters.changed}
          onChange={({ currentTarget }) =>
            select({ changed: currentTarget.value as ListFilters["changed"] })
          }
        >
          {Object.entries(changedWindows).map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="pb-list-check">
        <input
          type="checkbox"
          checked={filters.needsMe}
          onChange={({ currentTarget }) =>
            select({ needsMe: currentTarget.checked })
          }
        />
        Needs me
      </label>
      <label className="pb-list-check">
        <input
          type="checkbox"
          checked={filters.stopped}
          onChange={({ currentTarget }) =>
            select({ stopped: currentTarget.checked })
          }
        />
        Stopped executions
      </label>
    </fieldset>
  );
}

export function HypothesisListView({
  list,
  more,
  refresh,
  connected,
}: {
  list: ListState;
  more: () => void;
  refresh: () => void;
  connected: boolean;
}) {
  const { go, cycle } = useStudio();
  const { filters, rows, unread, cursor, pages, changed, busy, refusal } = list;
  return (
    <div className="pb-page">
      <div className="pb-board-head">
        <h1 className="pb-title">
          {filters.archive === "archived"
            ? "Archived hypotheses"
            : "Hypotheses"}
        </h1>
        <div className="pb-board-head__tools">
          <Link className="pb-link" to={board}>
            Board
          </Link>
          <span aria-current="page">List</span>
        </div>
      </div>
      <Filters
        flows={cycle.flows}
        filters={filters}
        change={(next) => go({ screen: "hypothesis-list", filters: next })}
      />
      {refusal ? (
        <p className="pb-error" role="alert">
          Could not load the list. {refusalText(refusal)}
        </p>
      ) : null}
      {unread > 0 ? (
        <p className="pb-error" role="alert">
          Some hypotheses may be missing: Studio did not return all details.
        </p>
      ) : null}
      {changed ? (
        <p className="pb-muted" role="status">
          The list changed.
        </p>
      ) : null}
      {refusal || unread > 0 || changed ? (
        <div className="pb-list-actions">
          <Button
            variant="secondary"
            disabled={!connected || busy}
            onClick={refresh}
          >
            Refresh
          </Button>
        </div>
      ) : null}
      {pages === 0 && refusal === null ? (
        <p className="pb-muted" role="status">
          Loading…
        </p>
      ) : null}
      {pages > 0 && rows.length === 0 && unread === 0 && refusal === null ? (
        <p className="pb-muted">
          {cursor !== null
            ? "No hypotheses on this page. More results are available."
            : "No hypotheses found."}
        </p>
      ) : null}
      {rows.length > 0 ? (
        <ul className="pb-list pb-hypothesis-list">
          {rows.map(({ summary, title }) => {
            const run = summary.flowRun;
            const step = run?.step ?? null;
            const canOpenStep = run?.state === "running" && step !== null;
            return (
              <li className="pb-row" key={summary.id}>
                <div>
                  <Link
                    className="pb-row__title"
                    to={{ screen: "hypothesis", id: summary.id }}
                  >
                    {title}
                  </Link>
                  <span className="pb-row__sub">
                    {summary.createdBy} · Changed on{" "}
                    <time dateTime={summary.updatedAt}>
                      {moment(summary.updatedAt)}
                    </time>
                  </span>
                  {run !== null ? (
                    <span className="pb-row__sub">
                      {run.flow.name} ·{" "}
                      {canOpenStep
                        ? `${step.name} · ${stateLabel[step.state]}`
                        : run.state === "finished"
                          ? "Completed"
                          : "In progress"}
                    </span>
                  ) : null}
                </div>
                <div className="pb-row__side">
                  {summary.stoppedExecutions?.length ? (
                    <StateText tone="waiting">Stopped execution</StateText>
                  ) : null}
                  {canOpenStep ? (
                    <Link
                      className="pb-link"
                      to={{ screen: "step", flowRun: run.id, step: step.id }}
                    >
                      Open step
                    </Link>
                  ) : null}
                  {summary.archived ? (
                    <ArchiveAction id={summary.id} archived reload={refresh} />
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : null}
      {cursor !== null ? (
        <div className="pb-list-actions">
          <Button
            variant="secondary"
            disabled={!connected || busy}
            onClick={more}
          >
            Load more
          </Button>
        </div>
      ) : null}
    </div>
  );
}

export function HypothesisListScreen({ filters }: { filters: ListFilters }) {
  const {
    api,
    session: { token },
    playbook,
    now,
    live,
    setLive,
  } = useStudio();
  const [list, setList] = useState<ListState | null>(null);
  const controller = useMemo(
    () => paginatedList({ api, token, playbook, now, publish: setList }),
    [api, token, playbook, now],
  );
  useEffect(() => {
    const abort = new AbortController();
    void followUpdates(
      {
        stream: (signal) => api.listUpdates(token, signal),
        read: controller.invalidate,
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
      controller.stop();
      abort.abort();
      setLive(null);
    };
  }, [api, token, now, setLive, controller]);
  useEffect(() => controller.select(filters), [controller, filters]);
  return (
    <Shell
      crumbs={[
        { label: "Hypotheses", route: board },
        { label: filters.archive === "archived" ? "Archived" : "List" },
      ]}
      active="hypotheses"
    >
      <HypothesisListView
        list={list?.filters === filters ? list : listStart(filters)}
        more={controller.more}
        refresh={controller.refresh}
        connected={live?.phase === "live"}
      />
    </Shell>
  );
}

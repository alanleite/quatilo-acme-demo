import {
  type ApiRefusal,
  type ArtifactSummary,
  isApiRefusal,
  type ListQuery,
  unreachable,
} from "../../domain/api.ts";
import { type ListFilters, listQuery } from "../../domain/artifact-list.ts";
import { displayTitle } from "../../domain/cycle.ts";
import { isHypothesis, type PlaybookConfig } from "../../domain/playbook.ts";
import type { StudioApi } from "../../ports.ts";
import { readBatch } from "./read-batch.ts";

type HypothesisRow = Readonly<{ summary: ArtifactSummary; title: string }>;

export type ListState = Readonly<{
  filters: ListFilters;
  rows: readonly HypothesisRow[];
  unread: number;
  cursor: string | null;
  pages: number;
  busy: boolean;
  changed: boolean;
  refusal: ApiRefusal | null;
}>;

export const listStart = (filters: ListFilters): ListState => ({
  filters,
  rows: [],
  unread: 0,
  cursor: null,
  pages: 0,
  busy: false,
  changed: false,
  refusal: null,
});

async function classify(
  api: StudioApi,
  token: string,
  playbook: PlaybookConfig,
  summaries: readonly ArtifactSummary[],
  current: () => boolean,
) {
  const results = await readBatch(
    summaries,
    async (summary): Promise<HypothesisRow | "unread" | null> => {
      const flow = summary.flowRun?.flow;
      if (flow?.id === playbook.roles.idea) {
        return {
          summary,
          title: summary.title?.trim()
            ? summary.title
            : `${flow.name} · ${summary.id.slice(0, 8)}`,
        };
      }
      const detail = await api.artifact(token, summary.id);
      return isApiRefusal(detail)
        ? "unread"
        : isHypothesis(playbook, detail)
          ? {
              summary,
              title: summary.title?.trim()
                ? summary.title
                : displayTitle(detail),
            }
          : null;
    },
    current,
  );
  return {
    rows: results.filter(
      (row): row is HypothesisRow => row !== null && row !== "unread",
    ),
    unread: results.filter((row) => row === "unread").length,
  };
}

type Selection = {
  state: ListState;
  query: ListQuery | null;
  seen: Set<string>;
  signals: number;
  covered: number;
  refreshQueued: boolean;
};

export function paginatedList({
  api,
  token,
  playbook,
  now,
  publish,
}: {
  api: StudioApi;
  token: string;
  playbook: PlaybookConfig;
  now: () => number;
  publish: (state: ListState) => void;
}) {
  let selection: Selection | null = null;
  let ready = false;

  const update = (active: Selection, patch: Partial<ListState>) => {
    active.state = { ...active.state, ...patch };
    publish(active.state);
  };

  async function read(active: Selection, query: ListQuery, first: boolean) {
    const current = () => selection === active;
    let started = active.signals;
    update(active, { busy: true, refusal: null });
    try {
      let page = await api.artifactList(token, query);
      if (!current()) return;
      if (!first && isApiRefusal(page) && page.code === "invalid-request") {
        if (!ready) {
          active.refreshQueued = true;
          update(active, { busy: false });
          return;
        }
        first = true;
        query = listQuery(active.state.filters, now());
        started = active.signals;
        page = await api.artifactList(token, query);
        if (!current()) return;
      }
      if (isApiRefusal(page)) {
        update(active, { refusal: page });
      } else {
        const seen = first ? new Set<string>() : new Set(active.seen);
        const summaries = page.artifacts.filter((summary) => {
          if (seen.has(summary.id)) return false;
          seen.add(summary.id);
          return true;
        });
        const { rows, unread } = await classify(
          api,
          token,
          playbook,
          summaries,
          current,
        );
        if (!current()) return;
        if (first) {
          active.covered = started;
          active.query = query;
        }
        active.seen = seen;
        update(active, {
          rows: first ? rows : [...active.state.rows, ...rows],
          unread: unread + (first ? 0 : active.state.unread),
          cursor: page.nextCursor,
          pages: first ? 1 : active.state.pages + 1,
        });
      }
    } catch {
      if (current()) update(active, { refusal: unreachable() });
    }
    if (!current()) return;
    update(active, {
      busy: false,
      changed: active.state.pages > 1 && active.signals > active.covered,
    });
    if (
      active.refreshQueued ||
      (active.signals > started && active.state.pages <= 1)
    )
      refresh();
  }

  function refresh() {
    if (selection === null) return;
    if (!ready || selection.state.busy) {
      selection.refreshQueued = true;
      return;
    }
    selection.refreshQueued = false;
    void read(selection, listQuery(selection.state.filters, now()), true);
  }

  return {
    select(filters: ListFilters) {
      selection = {
        state: listStart(filters),
        query: null,
        seen: new Set(),
        signals: 0,
        covered: 0,
        refreshQueued: false,
      };
      publish(selection.state);
      if (ready) refresh();
    },
    connected(connected: boolean) {
      ready = connected;
    },
    invalidate() {
      if (selection === null) return;
      selection.signals += 1;
      if (selection.state.busy) return;
      if (selection.state.pages <= 1 || selection.refreshQueued) refresh();
      else update(selection, { changed: true });
    },
    more() {
      if (selection === null || !ready || selection.state.busy) return;
      const {
        query,
        state: { cursor },
      } = selection;
      if (query !== null && cursor !== null)
        void read(selection, { ...query, cursor }, false);
    },
    refresh,
    stop() {
      selection = null;
      ready = false;
    },
  };
}

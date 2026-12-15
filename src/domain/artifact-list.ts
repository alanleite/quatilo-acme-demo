import type { ArchiveFilter, ListQuery } from "./api.ts";

export const changedWindows = {
  any: "Any date",
  "24h": "Last 24 h",
  "7d": "Last 7 days",
  "30d": "Last 30 days",
} as const;

type ChangedWindow = keyof typeof changedWindows;

export type ListFilters = Readonly<{
  archive: ArchiveFilter;
  flow: string | null;
  step: string | null;
  needsMe: boolean;
  stopped: boolean;
  changed: ChangedWindow;
}>;

export const activeFilters: ListFilters = {
  archive: "active",
  flow: null,
  step: null,
  needsMe: false,
  stopped: false,
  changed: "any",
};

export function filtersFromParams(params: URLSearchParams): ListFilters {
  const archive = params.get("archive");
  const changed = params.get("changed");
  const flow = params.get("flow")?.trim() || null;
  return {
    archive: archive === "archived" || archive === "all" ? archive : "active",
    flow,
    step: flow === null ? null : params.get("step")?.trim() || null,
    needsMe: params.get("needsMe") === "true",
    stopped: params.get("stopped") === "true",
    changed:
      changed === "24h" || changed === "7d" || changed === "30d"
        ? changed
        : "any",
  };
}

export function filterParams(filters: ListFilters) {
  return {
    archive: filters.archive === "active" ? null : filters.archive,
    flow: filters.flow,
    step: filters.flow === null ? null : filters.step,
    needsMe: filters.needsMe ? "true" : null,
    stopped: filters.stopped ? "true" : null,
    changed: filters.changed === "any" ? null : filters.changed,
  };
}

const hours = { "24h": 24, "7d": 7 * 24, "30d": 30 * 24 };

export function listQuery(filters: ListFilters, now: number): ListQuery {
  return {
    archive: filters.archive,
    ...(filters.flow === null ? {} : { flow: filters.flow }),
    ...(filters.flow === null || filters.step === null
      ? {}
      : { step: filters.step }),
    ...(filters.needsMe ? { needsMe: true } : {}),
    ...(filters.stopped ? { executionStopped: true } : {}),
    ...(filters.changed === "any"
      ? {}
      : {
          updatedSince: new Date(
            now - hours[filters.changed] * 3_600_000,
          ).toISOString(),
        }),
    limit: 20,
  };
}

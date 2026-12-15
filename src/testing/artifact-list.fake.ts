import {
  type Artifact,
  type ArtifactSummary,
  apiRefusal,
  type ListQuery,
} from "../domain/api.ts";
import { currentStep } from "../domain/artifacts.ts";

export function fakeSummary(
  artifact: Artifact,
  updatedAt: string,
): ArtifactSummary {
  const latest = artifact.flowRuns.at(-1);
  return {
    id: artifact.id,
    title: artifact.title ?? null,
    createdAt: artifact.createdAt,
    createdBy: artifact.createdBy,
    updatedAt,
    archived: artifact.archived ?? false,
    archivedAt: artifact.archivedAt ?? null,
    archivedBy: artifact.archivedBy ?? null,
    flowRun: latest
      ? {
          id: latest.id,
          flow: latest.flow,
          state: latest.state,
          step: latest.state === "running" ? currentStep(latest) : null,
        }
      : null,
  };
}

export function fakeList(
  query: ListQuery,
  rows: readonly ArtifactSummary[],
  needsAction: (row: ArtifactSummary) => boolean,
) {
  const {
    archive = "active",
    flow,
    step,
    updatedSince,
    executionStopped = false,
    needsMe = false,
    limit = 50,
    cursor,
  } = query;
  const invalid = () =>
    apiRefusal(400, "invalid-request", "Invalid list query");
  if (limit < 1 || limit > 100 || !Number.isInteger(limit) || (step && !flow))
    return invalid();
  const filters = JSON.stringify([
    archive,
    flow,
    step,
    updatedSince,
    executionStopped,
    needsMe,
  ]);
  const cursorFor = (row: ArtifactSummary) =>
    JSON.stringify([filters, row.createdAt, row.id]);
  const sorted = rows.toSorted(
    (a, b) =>
      b.createdAt.localeCompare(a.createdAt) || a.id.localeCompare(b.id),
  );
  const start =
    cursor === undefined
      ? 0
      : sorted.findIndex((row) => cursorFor(row) === cursor) + 1;
  if (cursor !== undefined && start === 0) return invalid();
  const matches = sorted
    .slice(start)
    .filter(
      (row) =>
        (archive === "all" || row.archived === (archive === "archived")) &&
        (flow === undefined || row.flowRun?.flow.id === flow) &&
        (step === undefined || row.flowRun?.step?.id === step) &&
        (updatedSince === undefined || row.updatedAt >= updatedSince) &&
        (!executionStopped || Boolean(row.stoppedExecutions?.length)) &&
        (!needsMe || needsAction(row)),
    );
  return {
    artifacts: matches.slice(0, limit),
    nextCursor: matches.length > limit ? cursorFor(matches[limit - 1]) : null,
  };
}

export function fakeNeedsAction(
  step: ArtifactSummary["flowRun"],
  requiredRoles: readonly string[],
  roles: readonly string[],
  reacted: boolean,
): boolean {
  return (
    step?.step?.state === "failed" ||
    (step?.step?.state === "open" &&
      !reacted &&
      (requiredRoles.length === 0 ||
        requiredRoles.some((role) => roles.includes(role))))
  );
}

import {
  type Artifact,
  type ArtifactEvent,
  type LaunchChoice,
  type LaunchView,
  launchNoteLimit,
} from "./api.ts";

const launchStages = new Map([
  ["queued", "Queued"],
  ["starting", "Starting"],
  ["observing", "Observing"],
  ["held", "On hold"],
  ["awaiting-comparison", "Waiting for comparison"],
  ["promoting", "Promoting"],
  ["promoted", "Treatment promoted"],
  ["protecting", "Applying protection"],
  ["protected", "Exposure turned off"],
]);

export const launchStageLabel = (stage: string) =>
  launchStages.get(stage) ?? "State not shown in this version";

export const launchActionLabel: Readonly<Record<LaunchChoice, string>> = {
  recheck: "Ask for a new check",
  disable: "Turn off exposure",
  "service-reversal": "Record a manual rollback decision",
  promote: "Promote treatment to 100%",
};

const isLaunchChoice = (action: unknown): action is LaunchChoice =>
  typeof action === "string" && Object.hasOwn(launchActionLabel, action);

export const launchLabel = (id: string, area?: string | null) =>
  `${area ?? "Launch"} · ${id.slice(0, 8)}`;

export const emptyLaunches = "No launches yet";
export const unavailableLaunches = "Launch data unavailable";

export const canPromoteLaunch = (launch: LaunchView) =>
  launch.stage === "awaiting-comparison" &&
  launch.comparison?.status === "ready";

export function offeredLaunchActions(artifact: Artifact, launch: LaunchView) {
  return !artifact.archived && launch.canDecide && !launch.decisionPending
    ? (launch.pending?.actions.filter(
        (action): action is LaunchChoice =>
          isLaunchChoice(action) &&
          (action !== "promote" || canPromoteLaunch(launch)),
      ) ?? [])
    : [];
}

export function launchComparisonSnapshot(launch: LaunchView): string | null {
  const { comparison } = launch;
  if (comparison?.status !== "ready") return null;
  return JSON.stringify([
    comparison.experiment,
    comparison.metric,
    comparison.windowStart,
    comparison.windowEnd,
    comparison.criteria,
    comparison.groups.map(({ variant, value, sampleCount }) => [
      variant,
      value,
      sampleCount,
    ]),
    comparison.difference,
  ]);
}

export type LaunchConfirmation =
  | Readonly<{ request: string; action: Exclude<LaunchChoice, "promote"> }>
  | Readonly<{ request: string; action: "promote"; comparison: string }>;

export function prepareLaunchConfirmation(
  launch: LaunchView,
  action: LaunchChoice,
): LaunchConfirmation | null {
  const request = launch.pending?.id;
  if (request === undefined) return null;
  if (action !== "promote") return { request, action };
  const comparison = launchComparisonSnapshot(launch);
  return comparison === null ? null : { request, action, comparison };
}

export const validLaunchNote = (action: LaunchChoice, note: string) =>
  note.length <= launchNoteLimit &&
  (action !== "promote" || note.trim() !== "");

export const confirmsLaunchRequest = (
  artifact: Artifact,
  launch: LaunchView,
  confirmation: LaunchConfirmation | null,
) =>
  confirmation !== null &&
  launch.pending?.id === confirmation.request &&
  offeredLaunchActions(artifact, launch).includes(confirmation.action) &&
  (confirmation.action !== "promote" ||
    confirmation.comparison === launchComparisonSnapshot(launch));

export function launchDecisionActivity(
  events: readonly ArtifactEvent[],
  launch: string,
) {
  const asked = events.findLast(
    (event) =>
      event.launch === launch && event.type === "launch.decision-requested",
  );
  if (!isLaunchChoice(asked?.action))
    return { asked: undefined, answered: undefined };
  const answered = asked?.factId
    ? events.findLast(
        (event) =>
          event.launch === launch &&
          event.type === "launch.decision-answered" &&
          event.request === asked.request &&
          event.decision === asked.factId &&
          typeof event.accepted === "boolean",
      )
    : undefined;
  return { asked, answered };
}

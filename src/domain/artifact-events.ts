import type { ArtifactEvent, Json, RolloutWait } from "./api.ts";
import { launchLabel } from "./launch.ts";

export type EventState = Readonly<{
  position: string;
  events: readonly ArtifactEvent[];
}>;

export const emptyEvents: EventState = { position: "0", events: [] };

export function reduceArtifactEvent(
  state: EventState,
  event: ArtifactEvent,
): EventState {
  if (
    !/^[1-9][0-9]*$/.test(event.position) ||
    BigInt(event.position) <= BigInt(state.position)
  )
    return state;
  return { position: event.position, events: [...state.events, event] };
}

/**
 * A batch of events applied at once, as the reducer would one by one: each
 * position after the last applied, in order, copied once; the same state
 * when nothing is new.
 */
export function mergeArtifactEvents(
  state: EventState,
  events: readonly ArtifactEvent[],
): EventState {
  let last = BigInt(state.position);
  const fresh: ArtifactEvent[] = [];
  for (const event of events) {
    if (!/^[1-9][0-9]*$/.test(event.position)) continue;
    const position = BigInt(event.position);
    if (position <= last) continue;
    last = position;
    fresh.push(event);
  }
  if (fresh.length === 0) return state;
  return {
    position: fresh.at(-1)?.position ?? state.position,
    events: [...state.events, ...fresh],
  };
}

const text = (value: Json | undefined): string =>
  typeof value === "string" || typeof value === "number" ? String(value) : "";

export function readRolloutWait(value: unknown): RolloutWait | null {
  if (value === null || typeof value !== "object" || Array.isArray(value))
    return null;
  const { kind, reason } = value as Partial<RolloutWait>;
  return (kind === "resource-check" || kind === "external-merge") &&
    typeof reason === "string" &&
    reason.trim() !== ""
    ? { kind, reason }
    : null;
}

export const rolloutWaitTitle = (wait: RolloutWait): string =>
  wait.kind === "resource-check"
    ? "Merge held by the rollout check"
    : "External merge without a rollout check";

const nameOf = (value: Json | undefined): string =>
  value && typeof value === "object" && !Array.isArray(value)
    ? text((value as Readonly<Record<string, Json>>).name)
    : text(value);

export function libraryActionText(action: string): string {
  switch (action) {
    case "attached":
      return "attached";
    case "considered":
      return "considered";
    case "disregarded":
      return "disregarded";
    case "added":
      return "generated";
    default:
      return "changed";
  }
}

/**
 * One line of a hypothesis's activity, in the app's words. `stepName` turns a
 * workspace step or flow id into its name; an event the app does not know shows its type.
 */
export function describeArtifactEvent(
  event: ArtifactEvent,
  stepName: (id: string) => string = (id) => id,
): string {
  const step = stepName(text(event.step));
  const person = text(event.person);
  const who = person || "Someone";
  const n = text(event.number);
  const attempt = text(event.start);
  // An execution by the app's name for it when the caller knows one, else the API's.
  const execution = (value: Json | undefined): string => {
    const id =
      typeof value === "string"
        ? value
        : value && typeof value === "object" && !Array.isArray(value)
          ? text((value as Readonly<Record<string, Json>>).id)
          : "";
    const named = id ? stepName(id) : "";
    return (
      (named && named !== id ? named : nameOf(value) || id) || "the execution"
    );
  };
  switch (event.type) {
    case "launch.progress-changed":
      return `${launchLabel(text(event.launch))}: stage updated`;
    case "launch.protection-checked":
      return `${launchLabel(text(event.launch))}: protection checked`;
    case "launch.comparison-recorded":
      return `${launchLabel(text(event.launch))}: A/B comparison recorded`;
    case "launch.effect-recorded":
      return `${launchLabel(text(event.launch))}: effect recorded`;
    case "launch.decision-requested":
      return `${launchLabel(text(event.launch))}: ${who} sent a decision`;
    case "launch.decision-answered":
      return `${launchLabel(text(event.launch))}: decision ${event.accepted === true ? "accepted" : "refused"}`;
    case "artifact.file-changed":
      return `${who} ${libraryActionText(text(event.action))} “${text(event.name)}”`;
    case "artifact.archived":
      return `${who} archived it`;
    case "artifact.unarchived":
      return `${who} unarchived it`;
    case "execution-run.restart-requested":
      return `${who} asked to run again: ${execution(event.execution)}${text(event.mode) === "continue" ? " (continuing)" : " (from scratch)"}`;
    case "execution-run.resolution-requested":
      return `${who} asked to resolve ${execution(event.execution)}`;
    case "execution-run.resolution-rejected":
      return "Resolution request refused";
    case "execution-run.resolved":
      return "Execution resolved";
    case "artifact.title-changed":
      return `${who} changed the title to “${text(event.title)}”`;
    case "flow-run.started":
      return `${who} started ${stepName(nameOf(event.flow)) || "a flow"}`;
    case "flow-run.finished":
      return `${stepName(nameOf(event.flow)) || "Flow"} finished`;
    case "version.recorded":
      return `${step}: version ${n} opened`;
    case "version.approved":
      return `${who} approved ${step} (v${n})`;
    case "version.revision-requested":
      return `${who} requested changes to ${step}`;
    case "round.failed":
      return `AI failed on ${step}`;
    case "step.finished":
      return `${step}: finished`;
    case "execution-run.started":
      return `${nameOf(event.execution) || "Execution"} started`;
    case "execution-run.finished":
      return "Execution finished";
    case "execution-run.cancelled":
      return "Execution cancelled";
    case "execution-run.stopped":
      return "Execution stopped";
    case "execution-step.started":
      return `${step}: started (attempt ${attempt})`;
    case "execution-step.ended":
      return `${step}: ${text(event.outcome) === "failed" ? "failed" : "finished"} (attempt ${attempt})`;
    case "execution-step.sent-back":
      return `${stepName(text(event.from))} went back to ${stepName(text(event.to))}`;
    case "execution-review.wait-changed":
      return event.waiting === true
        ? "Waiting for approval on GitHub"
        : "PR review received";
    case "execution-rollout.wait-changed": {
      const wait = readRolloutWait(event.pending);
      return wait
        ? `${rolloutWaitTitle(wait)}: ${wait.reason}`
        : event.pending === null
          ? "Rollout hold released"
          : "Rollout wait updated";
    }
    case "run.pull-request-ready":
      return `PR #${n} ready`;
    case "pull-request.branch-updated":
      return `PR #${n} updated`;
    case "pull-request.merged":
      return `PR #${n} merged`;
    default:
      return event.type;
  }
}

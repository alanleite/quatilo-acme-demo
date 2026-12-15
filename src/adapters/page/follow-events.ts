// The artifact's activity: its history first, then the stream after the last
// position applied, again from that position after a break; the reducer
// applies each position once.
import { isApiRefusal } from "../../domain/api.ts";
import {
  type EventState,
  emptyEvents,
  mergeArtifactEvents,
  reduceArtifactEvent,
} from "../../domain/artifact-events.ts";
import type { StudioApi } from "../../ports.ts";

export async function followArtifactEvents(
  api: StudioApi,
  token: string,
  artifact: string,
  signal: AbortSignal,
  show: (state: EventState, status: string) => void,
  sleep: () => Promise<void>,
): Promise<void> {
  let current = emptyEvents;
  for (;;) {
    const history = await api.artifactEvents(token, artifact);
    if (signal.aborted) return;
    if (!isApiRefusal(history)) {
      current = mergeArtifactEvents(current, history.events);
      break;
    }
    if (history.status !== 0 && history.status < 500) {
      show(current, "Could not read progress.");
      return;
    }
    show(current, "Lost the progress connection; reconnecting…");
    await sleep();
    if (signal.aborted) return;
  }
  show(current, "");
  while (!signal.aborted) {
    try {
      for await (const event of api.artifactEventStream(
        token,
        artifact,
        current.position,
        signal,
      )) {
        if (isApiRefusal(event)) break;
        current = reduceArtifactEvent(current, event);
        if (!signal.aborted) show(current, "");
      }
    } catch {}
    if (!signal.aborted) {
      show(current, "Lost the progress connection; reconnecting…");
      await sleep();
    }
  }
}

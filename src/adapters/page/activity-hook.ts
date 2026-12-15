// The activity the screens read. One initiative follows its history and
// stream. A list reads every initiative's history, follows the stream only
// of those with a run going (a browser keeps few connections per origin),
// and reads the others' history again now and then; each reading is
// reduced by position, so nothing is applied twice.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type ArtifactEvent,
  isApiRefusal,
  unreachable,
} from "../../domain/api.ts";
import {
  type EventState,
  emptyEvents,
  mergeArtifactEvents,
} from "../../domain/artifact-events.ts";
import { executionRuns, type RunView } from "../../executions/model.ts";
import type { StudioApi } from "../../ports.ts";
import { followArtifactEvents } from "./follow-events.ts";
import { sleep } from "./follow-hook.ts";
import { readBatch } from "./read-batch.ts";
import { useStudio } from "./studio.tsx";

const wait = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** How long a list waits before reading the histories again. */
export const listRefreshMs = 20_000;
/** The most streams a list keeps open at once. */
export const maxStreams = 4;

export function useArtifactActivity(artifact: string | null): Readonly<{
  state: EventState;
  status: string;
  loaded: boolean;
}> {
  const { api, session } = useStudio();
  const [state, setState] = useState<EventState>(emptyEvents);
  const [status, setStatus] = useState("Loading…");
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (artifact === null) return;
    const abort = new AbortController();
    setState(emptyEvents);
    setStatus("Loading…");
    setLoaded(false);
    void followArtifactEvents(
      api,
      session.token,
      artifact,
      abort.signal,
      (next, text) => {
        setState(next);
        setStatus(text);
        if (text === "") setLoaded(true);
      },
      () => wait(1000),
    );
    return () => abort.abort();
  }, [api, session.token, artifact]);
  return { state, status, loaded };
}

/** The runs of one initiative's events, derived once per event list. */
const derived = new WeakMap<EventState["events"], readonly RunView[]>();
export const runsOfState = (state: EventState): readonly RunView[] => {
  const cached = derived.get(state.events);
  if (cached !== undefined) return cached;
  const runs = executionRuns(state.events);
  derived.set(state.events, runs);
  return runs;
};

export async function pollActivities(
  api: StudioApi,
  token: string,
  ids: readonly string[],
  signal: AbortSignal,
  apply: (id: string, events: readonly ArtifactEvent[]) => void,
  sampled: (failed: ReadonlySet<string>) => void,
  pause = sleep,
) {
  while (!signal.aborted) {
    const answers = await readBatch(
      ids,
      async (id) =>
        [
          id,
          await api.artifactEvents(token, id).catch(() => unreachable()),
        ] as const,
      () => !signal.aborted,
    );
    if (signal.aborted) return;
    const failed = new Set<string>();
    for (const [id, answer] of answers)
      if (isApiRefusal(answer)) failed.add(id);
      else apply(id, answer.events);
    sampled(failed);
    if (!signal.aborted) await pause(listRefreshMs, signal);
  }
}

export function useActivities(
  artifacts: readonly string[] | null,
  streamRunning = true,
): Readonly<{
  runs: readonly RunView[] | null;
  byArtifact: ReadonlyMap<string, readonly RunView[]>;
  /** Each initiative's events so far, by artifact. */
  events: ReadonlyMap<string, readonly ArtifactEvent[]>;
  status: string;
  failed: ReadonlySet<string>;
}> {
  const { api, session } = useStudio();
  const [states, setStates] = useState<ReadonlyMap<string, EventState>>(
    new Map(),
  );
  const [read, setRead] = useState<{
    key: string;
    failed: ReadonlySet<string>;
  } | null>(null);
  const latest = useRef(states);
  latest.current = states;
  const key = artifacts === null ? null : JSON.stringify(artifacts.toSorted());
  const ids = useMemo(
    () => (key === null ? [] : (JSON.parse(key) as string[])),
    [key],
  );

  /** Applies events to one initiative, keeping the map when nothing is new. */
  const apply = useCallback(
    (artifact: string, events: EventState["events"]) =>
      setStates((before) => {
        const old = before.get(artifact) ?? emptyEvents;
        const next = mergeArtifactEvents(old, events);
        if (next === old && before.has(artifact)) return before;
        const map = new Map(before);
        map.set(artifact, next);
        return map;
      }),
    [],
  );

  useEffect(() => {
    if (key === null) return;
    const abort = new AbortController();
    const wanted = new Set(ids);
    // Only the initiatives listed now are kept.
    setStates((before) => {
      const kept = new Map([...before].filter(([id]) => wanted.has(id)));
      return kept.size === before.size ? before : kept;
    });
    void pollActivities(
      api,
      session.token,
      ids,
      abort.signal,
      apply,
      (failed) => setRead({ key, failed }),
    );
    return () => abort.abort();
  }, [api, session.token, key, ids, apply]);

  const going = useMemo(
    () =>
      JSON.stringify(
        streamRunning
          ? ids
              .filter((id) => {
                const state = states.get(id);
                return (
                  state !== undefined &&
                  runsOfState(state).some((r) => r.state === "running")
                );
              })
              .slice(0, maxStreams)
          : [],
      ),
    [states, ids, streamRunning],
  );

  useEffect(() => {
    if (going === "[]") return;
    const abort = new AbortController();
    for (const artifact of JSON.parse(going) as string[]) {
      void (async () => {
        while (!abort.signal.aborted) {
          const after = latest.current.get(artifact)?.position ?? "0";
          try {
            for await (const event of api.artifactEventStream(
              session.token,
              artifact,
              after,
              abort.signal,
            )) {
              if (isApiRefusal(event)) break;
              apply(artifact, [event]);
            }
          } catch {}
          if (!abort.signal.aborted) await wait(1000);
        }
      })();
    }
    return () => abort.abort();
  }, [api, session.token, going, apply]);

  const byArtifact = useMemo(
    () => new Map([...states].map(([id, state]) => [id, runsOfState(state)])),
    [states],
  );
  const runs = useMemo(
    () =>
      read?.key === key ? ids.flatMap((id) => byArtifact.get(id) ?? []) : null,
    [byArtifact, read?.key, key, ids],
  );
  const events = useMemo(
    () => new Map([...states].map(([id, s]) => [id, s.events] as const)),
    [states],
  );
  const failed = read?.key === key ? read.failed : new Set<string>();
  return {
    runs,
    byArtifact,
    events,
    failed,
    status: failed.size === 0 ? "" : "Could not read some progress.",
  };
}

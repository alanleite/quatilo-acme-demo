import {
  type ApiRefusal,
  isApiRefusal,
  type Session,
} from "../../domain/api.ts";
import { signInRefusalText } from "../../domain/refusal.ts";
import type { StudioApi } from "../../ports.ts";

export const sessionKey = "acme-studio.session";

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

export type SessionStore = Readonly<{
  read: () => Session | null;
  write: (session: Session) => void;
  clear: () => void;
  clearIfCurrent: (token: string) => void;
}>;

export function sessionStore(
  storage: Storage,
  now: () => number,
): SessionStore {
  const clear = () => storage.removeItem(sessionKey);
  const stored = () => {
    try {
      return JSON.parse(
        storage.getItem(sessionKey) ?? "null",
      ) as Partial<Session> | null;
    } catch {
      return null;
    }
  };
  return {
    read: () => {
      const value = stored();
      if (
        typeof value?.token === "string" &&
        typeof value.username === "string" &&
        typeof value.expiresAt === "string" &&
        Date.parse(value.expiresAt) > now()
      )
        return {
          token: value.token,
          username: value.username,
          expiresAt: value.expiresAt,
        };
      clear();
      return null;
    },
    write: (session) => storage.setItem(sessionKey, JSON.stringify(session)),
    clear,
    clearIfCurrent: (token) => {
      if (stored()?.token === token) clear();
    },
  };
}

/** Signs in and keeps the session; a refusal is worded for the sign-in form. */
export async function signIn(
  api: StudioApi,
  store: SessionStore,
  username: string,
  password: string,
): Promise<Session | Readonly<{ kind: "refused"; text: string }>> {
  const answer = await api.signIn(username, password);
  if (isApiRefusal(answer))
    return { kind: "refused", text: signInRefusalText(answer) };
  store.write(answer);
  return answer;
}

const ended = (value: unknown): value is ApiRefusal =>
  isApiRefusal(value) && value.code === "unauthenticated";

/**
 * The API as the signed-in page uses it: any `unauthenticated` answer forgets
 * the session and calls `signedOut`, so the page returns to sign-in.
 */
export function guarded(
  api: StudioApi,
  store: SessionStore,
  currentToken: () => string | null,
  signedOut: () => void,
): StudioApi {
  const check = (token: string, answer: unknown) => {
    if (!ended(answer) || token !== currentToken()) return;
    store.clearIfCurrent(token);
    signedOut();
  };
  const watch =
    <A extends unknown[], R>(call: (token: string, ...args: A) => Promise<R>) =>
    async (token: string, ...args: A): Promise<R> => {
      const answer = await call(token, ...args);
      check(token, answer);
      return answer;
    };
  async function* watchStream<T>(
    token: string,
    signal: AbortSignal,
    events: AsyncIterable<T>,
  ): AsyncGenerator<T> {
    if (signal.aborted) return;
    for await (const event of events) {
      if (signal.aborted) return;
      check(token, event);
      yield event;
    }
  }

  return {
    signIn: api.signIn,
    signOut: api.signOut,
    catalog: watch(api.catalog),
    flows: watch(api.flows),
    startFlowRun: watch(api.startFlowRun),
    artifacts: watch(api.artifacts),
    artifactList: watch(api.artifactList),
    listUpdates: (token, signal) =>
      watchStream(token, signal, api.listUpdates(token, signal)),
    artifact: watch(api.artifact),
    archiveArtifact: watch(api.archiveArtifact),
    unarchiveArtifact: watch(api.unarchiveArtifact),
    renameArtifact: watch(api.renameArtifact),
    library: watch(api.library),
    attachFile: watch(api.attachFile),
    downloadFile: watch(api.downloadFile),
    considerFile: watch(api.considerFile),
    artifactEvents: watch(api.artifactEvents),
    restartExecutionRun: watch(api.restartExecutionRun),
    resolveExecutionRun: watch(api.resolveExecutionRun),
    decideLaunch: watch(api.decideLaunch),
    artifactEventStream: (token, artifact, after, signal) =>
      watchStream(
        token,
        signal,
        api.artifactEventStream(token, artifact, after, signal),
      ),
    step: watch(api.step),
    versionFile: watch(api.versionFile),
    downloadVersionFile: watch(api.downloadVersionFile),
    saveInput: watch(api.saveInput),
    comment: watch(api.comment),
    react: watch(api.react),
    retry: watch(api.retry),
    updates: (token, artifact, signal) =>
      watchStream(token, signal, api.updates(token, artifact, signal)),
  };
}

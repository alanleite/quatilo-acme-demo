// What every screen receives: the guarded API, the session, navigation and
// the live state the shell shows.
import { createContext, type ReactNode, useContext } from "react";
import type { ApiRefusal, Artifact, Flows, Session } from "../../domain/api.ts";
import type { TitleOf } from "../../domain/cycle.ts";
import type { ExtrasSource } from "../../domain/extras.ts";
import type { Live } from "../../domain/live.ts";
import type { Resolved } from "../../domain/navigation.ts";
import type { PlaybookConfig } from "../../domain/playbook.ts";
import type { Route } from "../../domain/route.ts";
import type { StudioApi } from "../../ports.ts";
import type { StepDraftBook } from "./step-drafts.ts";

/**
 * The flows and artifacts every screen of the cycle reads, read again on each
 * route change, with the navigation they resolve and the artifacts' titles.
 */
export type Cycle = Readonly<{
  flows: Flows | null;
  artifacts: readonly Artifact[] | null;
  refusal: ApiRefusal | null;
  /** Null until the flows arrive. */
  resolved: Resolved | null;
  title: TitleOf;
  reload: () => void;
}>;

export type Studio = Readonly<{
  api: StudioApi;
  session: Session;
  stepDrafts: StepDraftBook;
  sessionIsCurrent: () => boolean;
  go: (route: Route) => void;
  signOut: () => void;
  live: Live | null;
  setLive: (live: Live | null) => void;
  now: () => number;
  cycle: Cycle;
  themeButton: ReactNode;
  /** What the API lacks (rollout, signal, metrics…): missing in production, fictitious in the demo. */
  extras: ExtrasSource;
  /** Which workspace flows and steps feed each square (playbook.json). */
  playbook: PlaybookConfig;
  /** The page runs on the in-memory demo Studio, with no connection to show. */
  demo?: boolean;
}>;

export const StudioContext = createContext<Studio | null>(null);

export function useStudio(): Studio {
  const studio = useContext(StudioContext);
  if (studio === null) throw new Error("a screen rendered outside the app");
  return studio;
}

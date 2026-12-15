// The flows and artifacts the cycle's screens share, read again on each route
// change, and the navigation they resolve. Titles come with the artifacts.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type ApiRefusal,
  type Artifact,
  type Flows,
  isApiRefusal,
  type Session,
} from "../../domain/api.ts";
import { displayTitle } from "../../domain/cycle.ts";
import { resolveNavigation } from "../../domain/navigation.ts";
import type { StudioApi } from "../../ports.ts";
import type { Cycle } from "./studio.tsx";

type Answers = Readonly<{
  flows: Flows | null;
  artifacts: readonly Artifact[] | null;
  refusal: ApiRefusal | null;
}>;

const none: Answers = { flows: null, artifacts: null, refusal: null };

export function useCycle(
  api: StudioApi,
  session: Session | null,
  source: string,
  hash: string,
): Cycle {
  const token = session?.token ?? null;
  const scope = useMemo(() => ({ api, token, asked: 0 }), [api, token]);
  const current = useRef(scope);
  current.current = scope;
  const [loaded, setLoaded] = useState<{
    scope: typeof scope;
    answers: Answers;
  } | null>(null);
  const answers = loaded?.scope === scope ? loaded.answers : none;

  const reload = useCallback(() => {
    if (scope.token === null || current.current !== scope) return;
    const mine = ++scope.asked;
    void Promise.all([
      scope.api.flows(scope.token),
      scope.api.artifacts(scope.token),
    ]).then(([flows, artifacts]) => {
      if (mine !== scope.asked || current.current !== scope) return;
      setLoaded((loaded) => {
        const before = loaded?.scope === scope ? loaded.answers : none;
        return {
          scope,
          answers: {
            flows: isApiRefusal(flows) ? before.flows : flows,
            artifacts: isApiRefusal(artifacts) ? before.artifacts : artifacts,
            refusal: isApiRefusal(flows)
              ? flows
              : isApiRefusal(artifacts)
                ? artifacts
                : null,
          },
        };
      });
    });
  }, [scope]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: read again on each route change
  useEffect(() => {
    reload();
  }, [reload, hash]);

  const resolved = useMemo(
    () =>
      answers.flows === null ? null : resolveNavigation(source, answers.flows),
    [answers.flows, source],
  );

  const title = displayTitle;

  return { ...answers, resolved, title, reload };
}

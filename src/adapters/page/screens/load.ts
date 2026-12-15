// Loading what a screen shows, again on demand, keeping the last answer while
// the next one comes.
import { useCallback, useEffect, useRef, useState } from "react";
import {
  type ApiRefusal,
  isApiRefusal,
  unreachable,
} from "../../../domain/api.ts";

export type Loaded<T> = Readonly<{
  data: T | null;
  refusal: ApiRefusal | null;
  /** Reads again; resolves once this read's answer arrived. */
  reload: () => Promise<void>;
}>;

export function useLoad<T>(
  load: () => Promise<T | ApiRefusal>,
  key: string,
): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [refusal, setRefusal] = useState<ApiRefusal | null>(null);
  const latest = useRef(load);
  latest.current = load;
  const asked = useRef(0);
  const reload = useCallback(() => {
    asked.current += 1;
    const mine = asked.current;
    return latest.current().then(
      (answer) => {
        if (mine !== asked.current) return;
        if (isApiRefusal(answer)) setRefusal(answer);
        else {
          setData(answer);
          setRefusal(null);
        }
      },
      () => {
        if (mine === asked.current) setRefusal(unreachable());
      },
    );
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: reload again when the screen's key changes
  useEffect(() => {
    setData(null);
    setRefusal(null);
    reload();
  }, [key, reload]);
  return { data, refusal, reload };
}

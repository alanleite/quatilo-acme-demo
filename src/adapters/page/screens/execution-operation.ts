import type { Session } from "../../../domain/api.ts";

function operation<T>() {
  let value: T | null = null;
  const listeners = new Set<() => void>();
  return {
    read: () => value,
    subscribe: (listener: () => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    set: (next: T | null) => {
      value = next;
      for (const listener of listeners) listener();
    },
  };
}

export function executionOperations<T>() {
  const sessions = new WeakMap<
    Session,
    Map<string, ReturnType<typeof operation<T>>>
  >();
  return (session: Session, key: string) => {
    let operations = sessions.get(session);
    if (operations === undefined) {
      operations = new Map();
      sessions.set(session, operations);
    }
    let current = operations.get(key);
    if (current === undefined) {
      current = operation<T>();
      operations.set(key, current);
    }
    return current;
  };
}

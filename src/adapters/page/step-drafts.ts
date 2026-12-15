import { createSerial } from "./serial.ts";
import { createStepWriteLock } from "./step-write-lock.ts";

export type DraftStorage = Pick<
  globalThis.Storage,
  "getItem" | "setItem" | "removeItem"
> &
  Partial<Pick<globalThis.Storage, "key" | "length">>;

export type StepEdit = Readonly<{
  id: string;
  component: string;
  text: string;
  version: number;
}>;

type Edits = Readonly<Record<string, StepEdit>>;

function isEdit(value: unknown): value is StepEdit {
  if (value === null || typeof value !== "object") return false;
  const edit = value as Partial<StepEdit>;
  return (
    typeof edit.id === "string" &&
    typeof edit.component === "string" &&
    typeof edit.text === "string" &&
    typeof edit.version === "number" &&
    Number.isSafeInteger(edit.version) &&
    edit.version > 0
  );
}

function readEdits(storage: DraftStorage, key: string): Edits {
  const raw = storage.getItem(key);
  if (raw === null) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed !== null && typeof parsed === "object" && !Array.isArray(parsed))
      return Object.fromEntries(
        Object.entries(parsed).filter(([, edit]) => isEdit(edit)),
      );
  } catch {
    return {};
  }
  return {};
}

function stepEdits(
  storage: DraftStorage,
  key: string,
  lock: ReturnType<typeof createStepWriteLock>,
) {
  const listeners = new Set<() => void>();
  const saveListeners = new Set<() => void>();
  const acknowledged = new Map<string, string>();
  const serial = createSerial();
  let edits: Edits = {};
  let memoryOnly = false;
  try {
    edits = readEdits(storage, key);
  } catch {
    memoryOnly = true;
  }

  const publish = (next: Edits) => {
    edits = next;
    for (const listener of listeners) listener();
  };

  const refresh = () => {
    if (memoryOnly) return edits;
    try {
      const stored = readEdits(storage, key);
      if (
        Object.keys(stored).length !== Object.keys(edits).length ||
        Object.entries(stored).some(
          ([field, edit]) => edits[field]?.id !== edit.id,
        )
      )
        publish(stored);
    } catch {
      memoryOnly = true;
    }
    return edits;
  };

  const update = (change: (current: Edits) => Edits): boolean => {
    const next = change(refresh());
    try {
      if (Object.keys(next).length === 0) storage.removeItem(key);
      else storage.setItem(key, JSON.stringify(next));
      memoryOnly = false;
    } catch {
      memoryOnly = true;
    }
    publish(next);
    return !memoryOnly;
  };

  return {
    write: <T>(task: () => Promise<T>) => serial(() => lock(key, task)),
    isDurable: () => !memoryOnly,
    refresh,
    getSnapshot: () => edits,
    subscribe(listener: () => void) {
      listeners.add(listener);
      refresh();
      return () => {
        listeners.delete(listener);
      };
    },
    acknowledge(expected: Edits) {
      for (const [field, edit] of Object.entries(expected))
        acknowledged.set(field, edit.id);
      for (const listener of saveListeners) listener();
    },
    onSave(listener: () => void) {
      saveListeners.add(listener);
      return () => {
        saveListeners.delete(listener);
      };
    },
    wasAcknowledged(field: string, edit: StepEdit) {
      return acknowledged.get(field) === edit.id;
    },
    matches(expected: Edits, version: number) {
      const current = refresh();
      return (
        Object.entries(current).every(
          ([field, edit]) =>
            edit.version !== version || expected[field]?.id === edit.id,
        ) &&
        Object.entries(expected).every(
          ([field, edit]) =>
            current[field]?.id === edit.id ||
            (current[field] === undefined &&
              acknowledged.get(field) === edit.id),
        )
      );
    },
    clear() {
      acknowledged.clear();
      update(() => ({}));
    },
    type(field: string, component: string, text: string, version: number) {
      const id = crypto.getRandomValues(new Uint32Array(4)).join("-");
      return update((current) => ({
        ...current,
        [field]: { id, component, text, version },
      }));
    },
    discard(expected: Edits) {
      update((current) =>
        Object.fromEntries(
          Object.entries(current).filter(
            ([field, edit]) => expected[field]?.id !== edit.id,
          ),
        ),
      );
    },
  };
}

/** Coordinates writes for the account and step across screens and browser tabs. */
export function createStepDraftBook(storage: DraftStorage) {
  const prefixOf = (username: string) =>
    `acme-studio.step-drafts:${JSON.stringify(username)}:`;
  const steps = new Map<string, ReturnType<typeof stepEdits>>();
  const lock = createStepWriteLock();
  return {
    step(username: string, flowRun: string, step: string) {
      const key = `${prefixOf(username)}${JSON.stringify([flowRun, step])}`;
      const previous = steps.get(key);
      if (previous) return previous;
      const next = stepEdits(storage, key, lock);
      steps.set(key, next);
      return next;
    },
    refresh(key: string | null) {
      if (key !== null) steps.get(key)?.refresh();
      else for (const editor of steps.values()) editor.refresh();
    },
    clear(username: string) {
      const prefix = prefixOf(username);
      for (const [key, editor] of steps) {
        if (key.startsWith(prefix)) editor.clear();
      }
      try {
        for (let index = (storage.length ?? 0) - 1; index >= 0; index--) {
          const key = storage.key?.(index);
          if (key?.startsWith(prefix)) storage.removeItem(key);
        }
      } catch {
        // Storage can be blocked even for removal.
      }
    },
  };
}

export type StepDraftBook = ReturnType<typeof createStepDraftBook>;

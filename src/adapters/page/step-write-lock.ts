const leaseMs = 120_000;
const waitMs = 8_000;
const delay = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));

type Lease = Readonly<{ owner: string; expires: number }>;

function openLocks(factory: IDBFactory | null): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (factory === null) return resolve(null);
    const request = factory.open("acme-studio.step-writes", 1);
    request.onupgradeneeded = () => request.result.createObjectStore("leases");
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
    request.onsuccess = () => resolve(request.result);
  });
}

function changeLease(
  db: IDBDatabase,
  key: string,
  owner: string,
  action: "claim" | "renew" | "release",
): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const transaction = db.transaction("leases", "readwrite");
    const store = transaction.objectStore("leases");
    const request = store.get(key);
    let changed = false;
    request.onsuccess = () => {
      const previous = request.result as Lease | undefined;
      const now = Date.now();
      const owned = previous?.owner === owner;
      if (action === "claim" && (!previous || previous.expires <= now)) {
        store.put({ owner, expires: now + leaseMs }, key);
        changed = true;
      } else if (action === "renew" && owned) {
        store.put({ owner, expires: now + leaseMs }, key);
        changed = true;
      } else if (action === "release" && owned) {
        store.delete(key);
        changed = true;
      }
    };
    transaction.oncomplete = () => resolve(changed);
    transaction.onabort = () => reject(transaction.error);
  });
}

export class StepWriteBusy extends Error {}

export function createStepWriteLock(
  factory: IDBFactory | null = globalThis.indexedDB ?? null,
) {
  let connection: Promise<IDBDatabase | null> | undefined;
  return async <T>(key: string, write: () => Promise<T>): Promise<T> => {
    // Web Locks is unavailable over plain LAN HTTP. A short IndexedDB transaction
    // makes each claim atomic across tabs; the lease recovers after a tab dies.
    connection ??= openLocks(factory).catch(() => null);
    const db = await connection;
    if (db === null) throw new Error("Step write coordination is unavailable");
    const owner = crypto.getRandomValues(new Uint32Array(4)).join("-");
    const until = Date.now() + waitMs;
    while (!(await changeLease(db, key, owner, "claim"))) {
      if (Date.now() >= until) throw new StepWriteBusy();
      await delay(120);
    }
    const heartbeat = setInterval(() => {
      void changeLease(db, key, owner, "renew").catch(() => {});
    }, leaseMs / 8);
    try {
      return await write();
    } finally {
      clearInterval(heartbeat);
      await changeLease(db, key, owner, "release").catch(() => {});
    }
  };
}

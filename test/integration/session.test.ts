import { expect, test } from "bun:test";
import {
  guarded,
  sessionKey,
  sessionStore,
  signIn,
} from "../../src/adapters/page/session.ts";
import { apiRefusal, isApiRefusal, unreachable } from "../../src/domain/api.ts";
import type { StudioApi } from "../../src/ports.ts";
import { createFakeStudioApi } from "../../src/testing/studio-api.fake.ts";
import { password } from "../../src/testing/workspace.ts";

function memory() {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

test("a sign-in is kept, and read back until it expires", async () => {
  const storage = memory();
  const store = sessionStore(storage, () => Date.parse("2026-12-08T00:00:00Z"));
  const answer = await signIn(createFakeStudioApi(), store, "maya", password);
  expect("kind" in answer).toBe(false);
  expect(store.read()?.username).toBe("maya");
  const later = sessionStore(storage, () => Date.parse("3000-01-01T00:00:00Z"));
  expect(later.read()).toBeNull();
  expect(storage.items.has(sessionKey)).toBe(false);
});

test("a stored value that cannot be read is dropped", () => {
  const storage = memory();
  storage.setItem(sessionKey, "{not json");
  expect(sessionStore(storage, () => 0).read()).toBeNull();
  storage.setItem(sessionKey, JSON.stringify({ token: 1 }));
  expect(sessionStore(storage, () => 0).read()).toBeNull();
  expect(storage.items.size).toBe(0);
});

test("a wrong password and an unreachable Studio are told apart, and nothing is kept", async () => {
  const storage = memory();
  const store = sessionStore(storage, () => 0);
  expect(
    await signIn(createFakeStudioApi(), store, "maya", "wrong-password"),
  ).toEqual({
    kind: "refused",
    text: "Wrong username or password.",
  });
  const away: StudioApi = {
    ...createFakeStudioApi(),
    signIn: async () => unreachable(),
  };
  expect(await signIn(away, store, "maya", password)).toEqual({
    kind: "refused",
    text: "Studio is not responding.",
  });
  expect(storage.items.size).toBe(0);
});

test("signing out clears the storage", async () => {
  const storage = memory();
  const store = sessionStore(storage, () => 0);
  await signIn(createFakeStudioApi(), store, "maya", password);
  expect(storage.items.size).toBe(1);
  store.clear();
  expect(store.read()).toBeNull();
});

test("a later unauthenticated answer forgets the session and signs the page out; other refusals do not", async () => {
  const storage = memory();
  const store = sessionStore(storage, () => 0);
  const fake = createFakeStudioApi();
  const session = await signIn(fake, store, "maya", password);
  if ("kind" in session) throw new Error("sign-in");
  let token: string | null = session.token;
  let signedOut = 0;
  const forgetting: StudioApi = {
    ...fake,
    step: async () => apiRefusal(404, "not-found", "x"),
  };
  const api = guarded(
    forgetting,
    store,
    () => token,
    () => {
      token = null;
      signedOut += 1;
    },
  );
  expect(isApiRefusal(await api.step(session.token, "r", "s"))).toBe(true);
  expect(signedOut).toBe(0);
  expect(store.read()).not.toBeNull();
  token = "an-expired-token";
  store.write({ ...session, token });
  const answer = await api.artifacts(token);
  expect(isApiRefusal(answer) && answer.code).toBe("unauthenticated");
  expect(signedOut).toBe(1);
  expect(store.read()).toBeNull();
  token = "an-expired-token";
  store.write({ ...session, token });
  const events = [];
  for await (const e of api.updates(
    "an-expired-token",
    "a",
    new AbortController().signal,
  ))
    events.push(e);
  expect(signedOut).toBe(2);
});

test("archive and execution operations clear an expired session", async () => {
  const api = createFakeStudioApi();
  const store = sessionStore(memory(), () => 0);
  let token: string | null = null;
  let signedOut = 0;
  const signed = guarded(
    api,
    store,
    () => token,
    () => {
      token = null;
      signedOut += 1;
    },
  );
  for (const attempt of [
    () => signed.artifacts("expired", true),
    () => signed.artifactList("expired", {}),
    () => signed.archiveArtifact("expired", "a"),
    () => signed.unarchiveArtifact("expired", "a"),
    () =>
      signed.restartExecutionRun("expired", "a", "run", "from-scratch", null),
    () => signed.resolveExecutionRun("expired", "a", "run", "note"),
    () => signed.decideLaunch("expired", "a", "launch", "request", "disable"),
  ]) {
    const session = await signIn(api, store, "maya", password);
    if ("kind" in session) throw new Error("sign-in");
    token = "expired";
    store.write({ ...session, token });
    expect(store.read()).not.toBeNull();
    expect(await attempt()).toMatchObject({ code: "unauthenticated" });
    expect(store.read()).toBeNull();
  }
  expect(signedOut).toBe(7);
});

test("a refusal for the previous account never clears the current account, even after a late read or stream event", async () => {
  const store = sessionStore(memory(), () => 0);
  const fake = createFakeStudioApi();
  const unauthenticated = apiRefusal(401, "unauthenticated", "");
  const read = Promise.withResolvers<typeof unauthenticated>();
  const event = Promise.withResolvers<typeof unauthenticated>();
  const abort = new AbortController();
  let token: string | null = null;
  let signedOut = 0;
  const api = guarded(
    {
      ...fake,
      artifactList: () => read.promise,
      async *listUpdates() {
        yield "open";
        yield await event.promise;
      },
    },
    store,
    () => token,
    () => {
      token = null;
      signedOut += 1;
    },
  );
  const first = await signIn(fake, store, "maya", password);
  if ("kind" in first) throw new Error("sign-in");
  token = first.token;
  const page = api.artifactList(first.token, {});
  const iterator = api
    .listUpdates(first.token, abort.signal)
    [Symbol.asyncIterator]();
  expect(await iterator.next()).toEqual({ done: false, value: "open" });
  const pending = iterator.next();
  const second = await signIn(fake, store, "leo", password);
  if ("kind" in second) throw new Error("sign-in");
  token = second.token;
  abort.abort();
  event.resolve(unauthenticated);
  read.resolve(unauthenticated);
  expect(await pending).toMatchObject({ done: true });
  expect(await page).toEqual(unauthenticated);
  expect(store.read()).toEqual(second);
  expect(token).toBe(second.token);
  expect(signedOut).toBe(0);
});

test.each(["same token", "empty", "another token"] as const)(
  "a refusal from the current tab's collection stream ends the session with shared storage: %s",
  async (shared) => {
    const store = sessionStore(memory(), () => 0);
    const session = {
      username: "maya",
      token: "revoked",
      expiresAt: "2026-12-30T00:00:00Z",
    };
    const other = { ...session, username: "leo", token: "another-tab" };
    let token: string | null = session.token;
    store.write(session);
    if (shared === "empty") store.clear();
    if (shared === "another token") store.write(other);
    let signedOut = 0;
    const api = guarded(
      createFakeStudioApi(),
      store,
      () => token,
      () => {
        token = null;
        signedOut += 1;
      },
    );
    for await (const event of api.listUpdates(
      session.token,
      new AbortController().signal,
    ))
      expect(event).toMatchObject({ code: "unauthenticated" });
    expect(signedOut).toBe(1);
    expect(token).toBeNull();
    expect(store.read()).toEqual(shared === "another token" ? other : null);
  },
);

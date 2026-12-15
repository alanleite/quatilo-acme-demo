// The StudioApi contract: what the page
// relies on, on the workspace of ./workspace.ts with the accounts `maya`
// (product) and `leo` (engineering). Run on the fake and on the HTTP adapter
// against a real Studio.
import { expect, test } from "bun:test";
import {
  type ApiRefusal,
  isApiRefusal,
  type UpdateEvent,
} from "../domain/api.ts";
import type { StudioApi } from "../ports.ts";
import { password } from "./workspace.ts";

const ok = <T>(value: T | ApiRefusal): T => {
  if (isApiRefusal(value))
    throw new Error(`refused: ${value.code} ${value.message}`);
  return value;
};

const refused = (value: unknown): ApiRefusal => {
  if (!isApiRefusal(value))
    throw new Error(`expected a refusal, got ${JSON.stringify(value)}`);
  return value;
};

export function studioApiContract(create: () => Promise<StudioApi>) {
  const signIn = async (api: StudioApi, username: string) =>
    ok(await api.signIn(username, password)).token;

  const startForm = async (api: StudioApi, token: string) =>
    ok(await api.startFlowRun(token, "form", null));

  test("archiving an open form preserves its content and blocks stale writes until restored", async () => {
    const api = await create();
    const maya = await signIn(api, "maya");
    const leo = await signIn(api, "leo");
    const { artifact, flowRun } = await startForm(api, maya);
    ok(await api.renameArtifact(maya, artifact, "A hypothesis"));
    ok(await api.saveInput(maya, flowRun, "ask", "topic", 1, "A saved answer"));
    ok(await api.comment(maya, flowRun, "ask", 1, "topic", "A comment"));
    const before = ok(await api.step(maya, flowRun, "ask"));
    const activity = ok(await api.artifactEvents(maya, artifact)).events;

    expect(await api.archiveArtifact(leo, artifact)).toBeNull();
    expect(ok(await api.artifacts(maya)).map((a) => a.id)).not.toContain(
      artifact,
    );
    expect(ok(await api.artifacts(maya, true))).toContainEqual(
      expect.objectContaining({
        id: artifact,
        title: "A hypothesis",
        archived: true,
        archivedAt: expect.any(String),
        archivedBy: "leo",
      }),
    );
    expect(ok(await api.artifact(maya, artifact)).flowRuns).toContainEqual(
      expect.objectContaining({ id: flowRun }),
    );
    expect(ok(await api.step(maya, flowRun, "ask")).current).toEqual(
      before.current,
    );
    for (const rejected of [
      await api.archiveArtifact(maya, artifact),
      await api.renameArtifact(maya, artifact, "Changed"),
      await api.startFlowRun(maya, "form", artifact),
      await api.saveInput(maya, flowRun, "ask", "topic", 1, "Changed"),
      await api.comment(maya, flowRun, "ask", 1, "topic", "Another comment"),
      await api.react(maya, flowRun, "ask", 1, "approve"),
      await api.retry(maya, flowRun, "ask"),
    ])
      expect(refused(rejected).code).toBe("artifact-archived");

    expect(await api.unarchiveArtifact(maya, artifact)).toBeNull();
    expect(ok(await api.artifacts(maya, true)).map((a) => a.id)).not.toContain(
      artifact,
    );
    expect(ok(await api.artifacts(maya))).toContainEqual(
      expect.objectContaining({
        id: artifact,
        title: "A hypothesis",
        archived: false,
        archivedAt: null,
        archivedBy: null,
      }),
    );
    expect(ok(await api.step(maya, flowRun, "ask"))).toEqual(before);
    const restored = ok(await api.artifactEvents(maya, artifact)).events;
    expect(restored.slice(0, activity.length)).toEqual([...activity]);
    expect(restored.slice(activity.length)).toEqual([
      expect.objectContaining({ type: "artifact.archived", person: "leo" }),
      expect.objectContaining({ type: "artifact.unarchived", person: "maya" }),
    ]);
    expect(refused(await api.unarchiveArtifact(maya, artifact)).code).toBe(
      "artifact-not-archived",
    );
  });

  test("two people share file bytes, consideration, and ordered history without hashes", async () => {
    const api = await create();
    const maya = await signIn(api, "maya");
    const leo = await signIn(api, "leo");
    const { artifact, flowRun } = await startForm(api, maya);
    const separate = await startForm(api, leo);
    expect(ok(await api.library(maya, artifact))).toEqual({
      files: [],
      history: [],
      selectionRevision: 0,
    });
    const bytes = new Uint8Array([255, 216, 255, 0, 254, 3]);
    const file = new File([bytes], "reference.jpg", { type: "image/jpeg" });
    const attached = ok(
      await api.attachFile(maya, artifact, file, "upload-01"),
    );
    expect(await api.attachFile(maya, artifact, file, "upload-01")).toEqual(
      attached,
    );
    expect(
      refused(
        await api.attachFile(
          maya,
          artifact,
          new File(["other"], file.name),
          "upload-01",
        ),
      ).code,
    ).toBe("operation-conflict");
    expect(
      refused(await api.downloadFile("bad-token", artifact, attached.id)).code,
    ).toBe("unauthenticated");
    expect(
      refused(await api.downloadFile(leo, separate.artifact, attached.id)).code,
    ).toBe("not-found");
    const download = ok(await api.downloadFile(leo, artifact, attached.id));
    expect(new Uint8Array(await download.arrayBuffer())).toEqual(bytes);
    const reviewed = ok(await api.step(maya, flowRun, "ask"));
    expect(reviewed.selectionRevision).toBe(attached.selectionRevision);
    expect(reviewed.consideredFiles).toEqual([
      { id: attached.id, name: file.name, size: file.size },
    ]);
    const changed = ok(
      await api.considerFile(leo, artifact, attached.id, false, "exclude-01"),
    );
    expect(
      await api.considerFile(leo, artifact, attached.id, false, "exclude-01"),
    ).toEqual(changed);
    expect(
      await api.considerFile(leo, artifact, attached.id, false, "exclude-02"),
    ).toEqual(changed);
    expect(changed.selectionRevision).toBe(attached.selectionRevision + 1);
    const library = ok(await api.library(maya, artifact));
    expect(library.files).toEqual([
      {
        id: attached.id,
        name: file.name,
        size: file.size,
        mediaType: "image/jpeg",
        considered: false,
      },
    ]);
    expect(
      library.history.map(({ file, person, action }) => ({
        file,
        person,
        action,
      })),
    ).toEqual([
      { file: attached.id, person: "maya", action: "attached" },
      { file: attached.id, person: "leo", action: "disregarded" },
    ]);
    expect(
      library.history.every(({ at }) => Number.isFinite(Date.parse(at))),
    ).toBe(true);
    expect(JSON.stringify(library)).not.toContain("hash");
  });

  test("artifact history and resumed event stream share the same ordered facts", async () => {
    const api = await create();
    const token = await signIn(api, "maya");
    const { artifact, flowRun } = await startForm(api, token);
    const abort = new AbortController();
    const timeout = setTimeout(() => abort.abort(), 5000);
    const events = [];
    try {
      for await (const event of api.artifactEventStream(
        token,
        artifact,
        "0",
        abort.signal,
      )) {
        if (isApiRefusal(event)) throw new Error(event.message);
        events.push(event);
        if (event.type === "version.recorded") break;
      }
    } finally {
      clearTimeout(timeout);
      abort.abort();
    }
    expect(events.map((event) => event.type)).toEqual([
      "flow-run.started",
      "version.recorded",
    ]);
    const history = ok(await api.artifactEvents(token, artifact));
    expect(history.events.slice(0, 2)).toEqual(events);
    expect(refused(await api.artifactEvents("bad-token", artifact)).code).toBe(
      "unauthenticated",
    );
    ok(await api.saveInput(token, flowRun, "ask", "topic", 1, "private input"));
    ok(await api.react(token, flowRun, "ask", 1, "approve"));
    const resumed = new AbortController();
    const stop = setTimeout(() => resumed.abort(), 5000);
    const next = [];
    try {
      for await (const event of api.artifactEventStream(
        token,
        artifact,
        history.position,
        resumed.signal,
      )) {
        if (isApiRefusal(event)) throw new Error(event.message);
        next.push(event);
        if (event.type === "version.approved") break;
      }
    } finally {
      clearTimeout(stop);
      resumed.abort();
    }
    expect(next[0]?.type).toBe("version.approved");
    expect(JSON.stringify(next)).not.toContain("private input");
  });

  test("signing in gives a token for the username; a wrong password is unauthenticated", async () => {
    const api = await create();
    const session = ok(await api.signIn("maya", password));
    expect(session.username).toBe("maya");
    expect(session.token.length).toBeGreaterThan(10);
    expect(Number.isNaN(Date.parse(session.expiresAt))).toBe(false);
    const wrong = refused(await api.signIn("maya", "not-the-password"));
    expect([wrong.status, wrong.code]).toEqual([401, "unauthenticated"]);
  });

  test("an unknown token is unauthenticated", async () => {
    const api = await create();
    const answer = refused(await api.artifacts("not-a-token"));
    expect([answer.status, answer.code]).toEqual([401, "unauthenticated"]);
  });

  test("signing out revokes only the current token and closes its open stream", async () => {
    const api = await create();
    const token = await signIn(api, "maya");
    const other = await signIn(api, "maya");
    const signal = new AbortController().signal;
    const stream = api.listUpdates(token, signal)[Symbol.asyncIterator]();
    expect((await stream.next()).value).toBe("open");
    const pending = stream.next();

    expect(await api.signOut(token)).toBeNull();
    expect((await pending).done).toBe(true);
    expect(refused(await api.artifacts(token)).code).toBe("unauthenticated");
    expect(refused(await api.signOut(token)).code).toBe("unauthenticated");
    expect(ok(await api.artifacts(other))).toEqual([]);
  });

  test("the flows and the catalog are the workspace's", async () => {
    const api = await create();
    const token = await signIn(api, "maya");
    const flows = ok(await api.flows(token));
    expect(flows.flows.map((f) => f.id).toSorted()).toEqual([
      "follow",
      "form",
      "pair",
    ]);
    expect(flows.flows.map((f) => [f.id, f.requires])).toEqual([
      ["follow", ["form"]],
      ["form", []],
      ["pair", []],
    ]);
    expect(flows.refused).toEqual([]);
    const form = flows.flows.find((f) => f.id === "form");
    expect(form?.steps.map((s) => s.id)).toEqual(["ask", "confirm"]);
    expect(form?.steps[0]?.fields.map((f) => [f.name, f.component])).toEqual([
      ["topic", "textarea"],
      ["count", "number"],
    ]);
    const catalog = ok(await api.catalog(token));
    expect(Object.keys(catalog.components).toSorted()).toEqual([
      "number",
      "text",
      "textarea",
    ]);
  });

  test("starting a flow makes an artifact whose first step is open", async () => {
    const api = await create();
    const token = await signIn(api, "maya");
    const started = await startForm(api, token);
    const listed = ok(await api.artifacts(token));
    expect(listed.map((a) => a.id)).toContain(started.artifact);
    const artifact = ok(await api.artifact(token, started.artifact));
    expect(artifact.createdBy).toBe("maya");
    expect(artifact.flowRuns).toHaveLength(1);
    const [run] = artifact.flowRuns;
    expect(run?.id).toBe(started.flowRun);
    expect(run?.state).toBe("running");
    expect(run?.flow.id).toBe("form");
    expect(run?.steps.map((s) => [s.id, s.state, s.version])).toEqual([
      ["ask", "open", 1],
      ["confirm", "waiting", null],
    ]);
  });

  test("a step names its declared fields and skills, and offers no reaction before a required input", async () => {
    const api = await create();
    const token = await signIn(api, "maya");
    const { flowRun } = await startForm(api, token);
    const step = ok(await api.step(token, flowRun, "ask"));
    expect(step.step).toMatchObject({
      id: "ask",
      state: "open",
      fields: ["topic", "count"],
      skills: {},
    });
    expect(step.current?.number).toBe(1);
    expect(step.current?.ran).toBeNull();
    expect(
      step.current?.fields.map((f) => [f.name, f.readOnly, f.input]),
    ).toEqual([
      ["topic", false, null],
      ["count", false, null],
    ]);
    expect(step.actions).toEqual(["save-input", "comment"]);
    expect(step.round).toBeNull();
    expect(step.rule).toMatchObject({ minPeople: 1, met: false });
  });

  test("a saved input is read back only by its author, and opens the reactions", async () => {
    const api = await create();
    const maya = await signIn(api, "maya");
    const leo = await signIn(api, "leo");
    const { flowRun } = await startForm(api, maya);
    expect(
      ok(await api.saveInput(maya, flowRun, "ask", "topic", 1, "Checkout")),
    ).toBeNull();
    ok(await api.saveInput(maya, flowRun, "ask", "count", 1, 3));
    const mine = ok(await api.step(maya, flowRun, "ask"));
    expect(mine.current?.fields.map((f) => f.input)).toEqual(["Checkout", 3]);
    expect(mine.actions).toEqual(["save-input", "comment", "approve"]);
    const theirs = ok(await api.step(leo, flowRun, "ask"));
    expect(theirs.current?.fields.map((f) => f.input)).toEqual([null, null]);
  });

  test("writes on a version that is not current, and invalid values, are refused", async () => {
    const api = await create();
    const token = await signIn(api, "maya");
    const { flowRun } = await startForm(api, token);
    const stale = refused(
      await api.saveInput(token, flowRun, "ask", "topic", 2, "Late"),
    );
    expect([stale.status, stale.code]).toEqual([409, "stale-version"]);
    const text = refused(
      await api.saveInput(token, flowRun, "ask", "count", 1, "three"),
    );
    expect([text.status, text.code]).toEqual([409, "invalid-value"]);
    const early = refused(await api.react(token, flowRun, "ask", 1, "approve"));
    expect(early.code).toBe("required-input");
  });

  test("a comment is listed with its author", async () => {
    const api = await create();
    const token = await signIn(api, "maya");
    const { flowRun } = await startForm(api, token);
    const { id } = ok(
      await api.comment(token, flowRun, "ask", 1, "topic", "Which page?"),
    );
    const step = ok(await api.step(token, flowRun, "ask"));
    expect(step.current?.comments).toEqual([
      {
        id,
        field: "topic",
        person: "maya",
        text: "Which page?",
        at: expect.any(String),
      },
    ]);
  });

  test("a step without a revision skill refuses a revision request; retry needs a failed round", async () => {
    const api = await create();
    const token = await signIn(api, "maya");
    const { flowRun } = await startForm(api, token);
    ok(await api.saveInput(token, flowRun, "ask", "topic", 1, "Checkout"));
    const revision = refused(
      await api.react(token, flowRun, "ask", 1, "request-revision"),
    );
    expect(revision.code).toBe("no-revision-skill");
    const retry = refused(await api.retry(token, flowRun, "ask"));
    expect(retry.code).toBe("round-not-failed");
  });

  test("an approval that meets the rule finishes the step and opens the next; the finished step takes no write", async () => {
    const api = await create();
    const token = await signIn(api, "maya");
    const { flowRun, artifact } = await startForm(api, token);
    ok(await api.saveInput(token, flowRun, "ask", "topic", 1, "Checkout"));
    expect(ok(await api.react(token, flowRun, "ask", 1, "approve"))).toEqual({
      state: "finished",
    });
    const done = ok(await api.step(token, flowRun, "ask"));
    expect(done.step.state).toBe("finished");
    expect(done.current).toBeNull();
    expect(done.content?.number).toBe(1);
    expect(done.content?.approvals).toEqual([
      {
        person: "maya",
        roles: ["product"],
        counts: true,
        snapshot: { topic: "Checkout" },
      },
    ]);
    expect(done.actions).toEqual([]);
    const next = ok(await api.step(token, flowRun, "confirm"));
    expect([next.step.state, next.current?.number]).toEqual(["open", 1]);
    const late = refused(
      await api.comment(token, flowRun, "ask", 1, "topic", "Too late"),
    );
    expect(late.code).toBe("step-finished");
    const going = refused(await api.startFlowRun(token, "form", artifact));
    expect(going.code).toBe("flow-run-going");
  });

  test("an artifact says which flows can start, and starting agrees", async () => {
    const api = await create();
    const maya = await signIn(api, "maya");
    const leo = await signIn(api, "leo");
    const onNew = refused(await api.startFlowRun(maya, "follow", null));
    expect([onNew.code, onNew.problems]).toEqual([
      "requirements-unmet",
      ["form"],
    ]);
    const { artifact, flowRun } = ok(
      await api.startFlowRun(maya, "pair", null),
    );
    const reasons = async (id: string) =>
      (ok(await api.artifact(maya, id)).startable ?? []).map((o) => [
        o.id,
        o.canStart,
        o.reason?.code ?? null,
        o.reason?.missing ?? null,
      ]);
    const going = ok(await api.artifact(maya, artifact));
    expect(going.flows).toEqual([
      { id: "pair", name: "Pair", finished: false },
    ]);
    expect(await reasons(artifact)).toEqual([
      ["follow", false, "flow-run-going", null],
      ["form", false, "flow-run-going", null],
      ["pair", false, "flow-run-going", null],
    ]);
    ok(await api.react(maya, flowRun, "agree", 1, "approve"));
    ok(await api.react(leo, flowRun, "agree", 1, "approve"));
    const listed = ok(await api.artifacts(maya)).find((a) => a.id === artifact);
    expect(listed?.flows).toEqual([
      { id: "pair", name: "Pair", finished: true },
    ]);
    expect(await reasons(artifact)).toEqual([
      ["follow", false, "requirements-unmet", ["form"]],
      ["form", true, null, null],
      ["pair", false, "flow-already-ran", null],
    ]);
    expect(refused(await api.startFlowRun(maya, "follow", artifact)).code).toBe(
      "requirements-unmet",
    );
    expect(refused(await api.startFlowRun(maya, "pair", artifact)).code).toBe(
      "flow-already-ran",
    );
    const form = ok(await api.startFlowRun(maya, "form", artifact));
    ok(await api.saveInput(maya, form.flowRun, "ask", "topic", 1, "Checkout"));
    ok(await api.react(maya, form.flowRun, "ask", 1, "approve"));
    ok(await api.react(maya, form.flowRun, "confirm", 1, "approve"));
    expect(await reasons(artifact)).toEqual([
      ["follow", true, null, null],
      ["form", false, "flow-already-ran", null],
      ["pair", false, "flow-already-ran", null],
    ]);
    ok(await api.startFlowRun(maya, "follow", artifact));
  });

  test("a reaction from a person without a required role is recorded and does not count", async () => {
    const api = await create();
    const maya = await signIn(api, "maya");
    const leo = await signIn(api, "leo");
    const { flowRun } = ok(await api.startFlowRun(maya, "pair", null));
    ok(await api.react(maya, flowRun, "agree", 1, "approve"));
    const half = ok(await api.step(leo, flowRun, "agree"));
    expect(half.rule).toEqual({
      minPeople: 2,
      roles: ["product", "engineering"],
      counted: ["maya"],
      missingRoles: ["engineering"],
      met: false,
    });
    expect(
      half.current?.reactions.map((r) => [r.person, r.reaction, r.counts]),
    ).toEqual([["maya", "approve", true]]);
    expect(half.current?.reactions[0]?.snapshot).toBeUndefined();
    expect(ok(await api.react(leo, flowRun, "agree", 1, "approve"))).toEqual({
      state: "finished",
    });
  });

  test("the same reaction again records nothing; after a changed input it is recorded", async () => {
    const api = await create();
    const maya = await signIn(api, "maya");
    const leo = await signIn(api, "leo");
    const { flowRun } = ok(await api.startFlowRun(maya, "pair", null));
    const approve = async (token: string) =>
      ok(await api.react(token, flowRun, "agree", 1, "approve"));
    expect(await approve(maya)).toEqual({ state: "open" });
    expect(await approve(maya)).toEqual({ state: "open" });
    const once = ok(await api.step(maya, flowRun, "agree"));
    expect(
      once.current?.reactions.map((r) => [r.person, r.reaction, r.snapshot]),
    ).toEqual([["maya", "approve", {}]]);
    ok(await api.saveInput(maya, flowRun, "agree", "remark", 1, "Fine"));
    expect(await approve(maya)).toEqual({ state: "open" });
    expect(await approve(maya)).toEqual({ state: "open" });
    expect(await approve(leo)).toEqual({ state: "finished" });
    const done = ok(await api.step(maya, flowRun, "agree"));
    expect(
      done.history
        .find((h) => h.number === 1)
        ?.reactions.map((r) => [r.person, r.reaction, r.snapshot]),
    ).toEqual([
      ["maya", "approve", {}],
      ["maya", "approve", { remark: "Fine" }],
      ["leo", "approve", {}],
    ]);
  });

  test("unknown flow runs and steps are not found", async () => {
    const api = await create();
    const token = await signIn(api, "maya");
    const missing = refused(
      await api.step(token, "00000000-0000-4000-8000-000000000000", "ask"),
    );
    expect([missing.status, missing.code]).toEqual([404, "not-found"]);
  });

  test("the updates stream opens, then says the artifact changed after a write", async () => {
    const api = await create();
    const token = await signIn(api, "maya");
    const { flowRun, artifact } = await startForm(api, token);
    const abort = new AbortController();
    const seen: (UpdateEvent | string)[] = [];
    const reading = (async () => {
      for await (const event of api.updates(token, artifact, abort.signal)) {
        seen.push(isApiRefusal(event) ? event.code : event);
        if (event === "open")
          ok(await api.comment(token, flowRun, "ask", 1, "topic", "Hello"));
        if (event === "changed") break;
      }
    })();
    const timeout = new Promise((done) => setTimeout(done, 8000));
    await Promise.race([reading, timeout]);
    abort.abort();
    expect(seen[0]).toBe("open");
    expect(seen).toContain("changed");
  }, 10_000);

  test("the updates stream of an unknown token is refused", async () => {
    const api = await create();
    const abort = new AbortController();
    const seen: unknown[] = [];
    for await (const event of api.updates(
      "not-a-token",
      "00000000-0000-4000-8000-000000000000",
      abort.signal,
    ))
      seen.push(isApiRefusal(event) ? event.code : event);
    expect(seen).toEqual(["unauthenticated"]);
  });
}

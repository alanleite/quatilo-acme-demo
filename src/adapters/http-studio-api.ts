// StudioApi over HTTP: every call to
// `<base><path>` with the token as a bearer, its JSON body, or the refusal.
// The updates stream is read with fetch, since an EventSource cannot send the
// token's header.

import type { RestartMode } from "../domain/api.ts";
import {
  type ApiRefusal,
  type Artifact,
  type ArtifactEvent,
  type ArtifactPage,
  apiRefusal,
  isApiRefusal,
  refusalOf,
  type UpdateEvent,
  unreachable,
} from "../domain/api.ts";
import type { StudioApi } from "../ports.ts";

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

const enc = encodeURIComponent;

/** The events of an SSE text: comment lines are keep-alives, `event: changed` a change. */
export function sseEvents(
  block: string,
  waitForReady = false,
): readonly UpdateEvent[] {
  const lines = block.split(/\r?\n/);
  if (
    waitForReady &&
    lines.some(
      (line) => line.startsWith("event:") && line.slice(6).trim() === "ready",
    )
  )
    return ["open"];
  if (
    lines.some((l) => l.startsWith("event:") && l.slice(6).trim() === "changed")
  )
    return ["changed"];
  return lines.some((l) => l.startsWith(":")) ? ["alive"] : [];
}

export function createHttpStudioApi(
  base: string,
  fetchFn: Fetch = (input, init) => fetch(input, init),
): StudioApi {
  const root = base.replace(/\/+$/, "");

  async function call<T>(
    method: string,
    path: string,
    token: string | null,
    body?: unknown,
    expectedStatus?: number,
  ): Promise<T | ApiRefusal> {
    let response: Response;
    const multipart = body instanceof FormData;
    try {
      response = await fetchFn(`${root}${path}`, {
        method,
        headers: {
          ...(token === null ? {} : { authorization: `Bearer ${token}` }),
          ...(body === undefined || multipart
            ? {}
            : { "content-type": "application/json" }),
        },
        body: multipart ? body : JSON.stringify(body),
      });
    } catch {
      return unreachable();
    }
    let text: string;
    try {
      text = await response.text();
    } catch {
      return unreachable("Studio's answer was cut off");
    }
    let parsed: unknown = null;
    try {
      parsed = text === "" ? null : JSON.parse(text);
    } catch {
      if (response.ok) return unreachable("Studio's answer could not be read");
    }
    if (!response.ok) return refusalOf(response.status, parsed);
    if (expectedStatus !== undefined && response.status !== expectedStatus)
      return unreachable("Studio's answer had an unexpected status");
    if (parsed === null && response.status !== 204)
      return unreachable("Studio's answer was empty");
    return parsed as T;
  }

  const stepPath = (flowRun: string, step: string) =>
    `/flow-runs/${enc(flowRun)}/steps/${enc(step)}`;
  const filesPath = (artifact: string) => `/artifacts/${enc(artifact)}/files`;
  const executionPath = (artifact: string, executionRun: string) =>
    `/artifacts/${enc(artifact)}/execution-runs/${enc(executionRun)}`;

  async function* updates(
    path: string,
    token: string,
    signal: AbortSignal,
    waitForReady: boolean,
  ): AsyncGenerator<UpdateEvent | ApiRefusal> {
    if (signal.aborted) return;
    let response: Response;
    try {
      response = await fetchFn(`${root}${path}`, {
        headers: { authorization: `Bearer ${token}` },
        signal,
      });
    } catch {
      if (!signal.aborted) yield unreachable();
      return;
    }
    if (signal.aborted) {
      void response.body?.cancel().catch(() => {});
      return;
    }
    if (!response.ok || response.body === null) {
      const parsed: unknown = await response.json().catch(() => null);
      if (!signal.aborted) yield refusalOf(response.status, parsed);
      return;
    }
    const reader = response.body.getReader();
    const cancel = () => void reader.cancel().catch(() => {});
    signal.addEventListener("abort", cancel, { once: true });
    const decoder = new TextDecoder();
    let buffer = "";
    let ready = !waitForReady;
    try {
      if (ready) yield "open";
      while (!signal.aborted) {
        const { done, value } = await reader.read();
        if (done) return;
        buffer += decoder.decode(value, { stream: true });
        const blocks = buffer.split(/\r?\n\r?\n/);
        buffer = blocks.pop() ?? "";
        for (const block of blocks) {
          for (const event of sseEvents(block, waitForReady)) {
            if (signal.aborted) return;
            if (event === "open") {
              if (ready) continue;
              ready = true;
            }
            if (ready) yield event;
          }
        }
      }
    } catch {
      if (!signal.aborted) yield unreachable("the updates stream broke");
    } finally {
      signal.removeEventListener("abort", cancel);
      cancel();
    }
  }

  async function readVersionFile<T>(
    token: string,
    flowRun: string,
    step: string,
    version: number,
    path: string,
    read: (response: Response) => Promise<T>,
  ): Promise<T | ApiRefusal> {
    const segments = path.split("/");
    if (
      !path.isWellFormed() ||
      segments.some((part) => part === "" || part === "." || part === "..")
    )
      return apiRefusal(404, "not-found", "No such version file");
    const file = segments.map(enc).join("/");
    try {
      const response = await fetchFn(
        `${root}${stepPath(flowRun, step)}/versions/${version}/files/${file}`,
        {
          headers: { authorization: `Bearer ${token}` },
          redirect: "error",
        },
      );
      if (response.status === 200) return await read(response);
      return refusalOf(
        response.status,
        await response.json().catch(() => null),
      );
    } catch {
      return unreachable();
    }
  }

  return {
    signIn: (username, password) =>
      call("POST", "/sessions", null, { username, password }),
    signOut: (token) => call("DELETE", "/sessions", token, undefined, 204),
    catalog: (token) => call("GET", "/catalog", token),
    flows: (token) => call("GET", "/flows", token),
    startFlowRun: (token, flow, artifact) =>
      call("POST", "/flow-runs", token, {
        flow,
        ...(artifact === null ? {} : { artifact }),
      }),
    artifacts: async (token, archived = false) => {
      const answer = await call<{ artifacts: readonly Artifact[] }>(
        "GET",
        archived ? "/artifacts?archived=true" : "/artifacts",
        token,
      );
      if (isApiRefusal(answer)) return answer;
      return Array.isArray(answer.artifacts) ? answer.artifacts : unreachable();
    },
    artifactList: async (token, query) => {
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(query))
        if (value !== undefined) params.set(key, String(value));
      const search = params.toString();
      const answer = await call<ArtifactPage>(
        "GET",
        search === "" ? "/v1/artifacts" : `/v1/artifacts?${search}`,
        token,
      );
      if (isApiRefusal(answer)) return answer;
      return Array.isArray(answer.artifacts) &&
        (answer.nextCursor === null || typeof answer.nextCursor === "string")
        ? answer
        : unreachable("Studio did not return an artifact page");
    },
    listUpdates: (token, signal) =>
      updates("/v1/artifacts/updates", token, signal, true),
    artifact: (token, id) => call("GET", `/artifacts/${enc(id)}`, token),
    archiveArtifact: (token, id) =>
      call("POST", `/artifacts/${enc(id)}/archive`, token),
    unarchiveArtifact: (token, id) =>
      call("POST", `/artifacts/${enc(id)}/unarchive`, token),
    renameArtifact: (token, id, title) =>
      call("PUT", `/artifacts/${enc(id)}/title`, token, { title }),
    library: (token, id) => call("GET", filesPath(id), token),
    attachFile: (token, artifact, file, operationId) => {
      const form = new FormData();
      form.set("name", file.name);
      form.set("operationId", operationId);
      form.set("file", file);
      return call("POST", filesPath(artifact), token, form);
    },
    downloadFile: async (token, artifact, file) => {
      try {
        const response = await fetchFn(
          `${root}${filesPath(artifact)}/${enc(file)}`,
          {
            headers: { authorization: `Bearer ${token}` },
          },
        );
        if (response.ok) return await response.blob();
        return refusalOf(
          response.status,
          await response.json().catch(() => null),
        );
      } catch {
        return unreachable();
      }
    },
    considerFile: (token, artifact, file, considered, operationId) =>
      call("PUT", `${filesPath(artifact)}/${enc(file)}/consideration`, token, {
        considered,
        operationId,
      }),
    artifactEvents: (token, id) =>
      call("GET", `/artifacts/${enc(id)}/events`, token),
    restartExecutionRun: async (token, artifact, executionRun, mode, note) => {
      const answer = await call<{ executionRun: string; mode: RestartMode }>(
        "POST",
        `${executionPath(artifact, executionRun)}/restart`,
        token,
        { mode, ...(note?.trim() ? { note } : {}) },
        202,
      );
      if (isApiRefusal(answer)) return answer;
      return answer.executionRun === executionRun && answer.mode === mode
        ? answer
        : unreachable("Studio did not confirm the requested execution run");
    },
    resolveExecutionRun: async (token, artifact, executionRun, note) => {
      const answer = await call<{ executionRun: string }>(
        "POST",
        `${executionPath(artifact, executionRun)}/resolve`,
        token,
        { note },
        202,
      );
      if (isApiRefusal(answer)) return answer;
      return answer.executionRun === executionRun
        ? answer
        : unreachable("Studio did not confirm the requested execution run");
    },
    decideLaunch: async (token, artifact, launch, request, action, note) => {
      const answer = await call<{ launch: string }>(
        "POST",
        `/artifacts/${enc(artifact)}/launches/${enc(launch)}/decisions`,
        token,
        { request, action, ...(note === undefined ? {} : { note }) },
        202,
      );
      if (isApiRefusal(answer)) return answer;
      return answer.launch === launch
        ? answer
        : unreachable("Studio did not confirm the requested launch");
    },
    artifactEventStream: (token, artifact, after, signal) => ({
      async *[Symbol.asyncIterator]() {
        let response: Response;
        try {
          response = await fetchFn(
            `${root}/artifacts/${enc(artifact)}/events/stream?after=${enc(after)}`,
            { headers: { authorization: `Bearer ${token}` }, signal },
          );
        } catch {
          if (!signal.aborted) yield unreachable();
          return;
        }
        if (!response.ok || response.body === null) {
          let parsed: unknown = null;
          try {
            parsed = await response.json();
          } catch {}
          yield refusalOf(response.status, parsed);
          return;
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) return;
            buffer += decoder.decode(value, { stream: true });
            const blocks = buffer.split(/\r?\n\r?\n/);
            buffer = blocks.pop() ?? "";
            for (const block of blocks) {
              const data = block
                .split(/\r?\n/)
                .find((line) => line.startsWith("data:"));
              if (data) yield JSON.parse(data.slice(5).trim()) as ArtifactEvent;
            }
          }
        } catch {
          if (!signal.aborted)
            yield unreachable("the artifact event stream broke");
        } finally {
          reader.cancel().catch(() => {});
        }
      },
    }),
    step: (token, flowRun, step) => call("GET", stepPath(flowRun, step), token),
    versionFile: (token, flowRun, step, version, path) =>
      readVersionFile(token, flowRun, step, version, path, (r) => r.text()),
    downloadVersionFile: (token, flowRun, step, version, path) =>
      readVersionFile(token, flowRun, step, version, path, (r) => r.blob()),
    saveInput: (token, flowRun, step, field, version, value) =>
      call("PUT", `${stepPath(flowRun, step)}/inputs/${enc(field)}`, token, {
        version,
        value,
      }),
    comment: (token, flowRun, step, version, field, text, anchor) =>
      call("POST", `${stepPath(flowRun, step)}/comments`, token, {
        version,
        field,
        text,
        ...(anchor === undefined ? {} : { anchor }),
      }),
    react: (token, flowRun, step, version, reaction, selectionRevision) =>
      call("POST", `${stepPath(flowRun, step)}/reactions`, token, {
        version,
        reaction,
        selectionRevision,
      }),
    retry: (token, flowRun, step) =>
      call("POST", `${stepPath(flowRun, step)}/retry`, token),
    updates: (token, artifact, signal) =>
      updates(`/artifacts/${enc(artifact)}/updates`, token, signal, false),
  };
}

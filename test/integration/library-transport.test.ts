import { expect, test } from "bun:test";
import { createHttpStudioApi } from "../../src/adapters/http-studio-api.ts";
import { libraryWrite } from "../../src/adapters/page/library-write.ts";
import { createProxy } from "../../src/adapters/proxy.ts";
import { isApiRefusal } from "../../src/domain/api.ts";

const origin = "http://studio.acme.test";
const path = "/artifacts/hypothesis/files";
const disposition = "attachment; filename*=UTF-8''reference.jpg";
const bytes = new Uint8Array([255, 216, 255, 0, 254, 8]);
const file = new File([bytes], "reference.jpg", { type: "image/jpeg" });
const result = { id: "file", considered: true, selectionRevision: 1 };

test("authenticated library writes survive HTTP without randomUUID, including multipart bytes and retry identity", async () => {
  const uploads: {
    name: FormDataEntryValue | null;
    id: FormDataEntryValue | null;
    bytes: Uint8Array;
    type: string;
  }[] = [];
  const consideration: unknown[] = [];
  const reactions: unknown[] = [];
  const studio = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === path && request.method === "GET") {
        expect(request.headers.get("authorization")).toBe("Bearer writer");
        expect(request.headers.get("content-type")).toBeNull();
        return Response.json({ files: [], history: [], selectionRevision: 0 });
      }
      if (url.pathname === path && request.method === "POST") {
        expect(request.headers.get("authorization")).toBe("Bearer writer");
        expect(request.headers.get("content-type")).toMatch(
          /^multipart\/form-data; boundary=/,
        );
        const form = await request.formData();
        const upload = form.get("file");
        if (!(upload instanceof File)) throw new Error("expected a file part");
        uploads.push({
          name: form.get("name"),
          id: form.get("operationId"),
          bytes: new Uint8Array(await upload.arrayBuffer()),
          type: upload.type,
        });
        return Response.json(result);
      }
      expect(request.headers.get("authorization")).toBe("Bearer reviewer");
      if (url.pathname === `${path}/file`)
        return new Response(bytes, {
          headers: {
            "content-type": "image/jpeg",
            "content-disposition": disposition,
            "x-content-type-options": "nosniff",
          },
        });
      if (url.pathname === `${path}/file/consideration`) {
        consideration.push(await request.json());
        return Response.json({
          ...result,
          considered: false,
          selectionRevision: 2,
        });
      }
      reactions.push(await request.json());
      return Response.json({ state: "open" });
    },
  });
  const previousRandomUUID = Object.getOwnPropertyDescriptor(
    crypto,
    "randomUUID",
  );
  try {
    Object.defineProperty(crypto, "randomUUID", {
      configurable: true,
      value: undefined,
    });
    expect(crypto.randomUUID).toBeUndefined();
    const proxy = createProxy(studio.url.href);
    const lost = new Set(["POST", "PUT"]);
    const api = createHttpStudioApi(`${origin}/api`, async (input, init) => {
      const response = await proxy(new Request(input, init));
      if (input.endsWith(`${path}/file`)) {
        expect(response.headers.get("content-disposition")).toBe(disposition);
        expect(response.headers.get("content-type")).toBe("image/jpeg");
        expect(response.headers.get("x-content-type-options")).toBe("nosniff");
      }
      expect(response.headers.get("cache-control")).toBe("no-store");
      const method = init?.method ?? "";
      if (input.includes(path) && lost.delete(method)) {
        await response.body?.cancel();
        throw new Error("response lost after Studio wrote it");
      }
      return response;
    });
    const upload = libraryWrite(api, "writer", "hypothesis", {
      kind: "attach",
      file,
    });
    expect(await upload()).toMatchObject({ code: "unreachable" });
    expect(await upload()).toEqual(result);
    expect(uploads).toEqual([
      {
        name: file.name,
        id: expect.stringMatching(/^[\da-f]{32}$/),
        bytes,
        type: file.type,
      },
      uploads[0],
    ]);
    const download = await api.downloadFile("reviewer", "hypothesis", "file");
    if (isApiRefusal(download)) throw new Error(download.code);
    expect(new Uint8Array(await download.arrayBuffer())).toEqual(bytes);
    const change = libraryWrite(api, "reviewer", "hypothesis", {
      kind: "consider",
      file: "file",
      considered: false,
    });
    expect(await change()).toMatchObject({ code: "unreachable" });
    expect(await change()).toMatchObject({
      considered: false,
      selectionRevision: 2,
    });
    expect(consideration).toEqual([
      {
        considered: false,
        operationId: expect.stringMatching(/^[\da-f]{32}$/),
      },
      consideration[0],
    ]);
    await api.react("reviewer", "run", "step", 1, "approve", 0);
    await api.react("reviewer", "run", "step", 1, "approve");
    expect(reactions).toEqual([
      { version: 1, reaction: "approve", selectionRevision: 0 },
      { version: 1, reaction: "approve" },
    ]);
  } finally {
    if (previousRandomUUID)
      Object.defineProperty(crypto, "randomUUID", previousRandomUUID);
    else Reflect.deleteProperty(crypto, "randomUUID");
    studio.stop(true);
  }
});

test("version downloads keep encoded paths and exact binary bytes and refuse missing files and denied callers", async () => {
  const requests: { path: string; bearer: string | null }[] = [];
  const versionPath = "/flow-runs/run%20one/steps/review%3F/versions";
  const filePath = "documents/version #1%.bin";
  const encodedFile = "documents/version%20%231%25.bin";
  const first = new Uint8Array([0, 255, 192, 10]);
  const second = new Uint8Array([0, 255, 200, 13]);
  const studio = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const { pathname, search } = new URL(request.url);
      expect(search).toBe("");
      const bearer = request.headers.get("authorization");
      requests.push({ path: pathname, bearer });
      if (bearer === "Bearer denied")
        return new Response("Denied", { status: 403 });
      if (pathname === `${versionPath}/1/files/${encodedFile}`)
        return new Response(first);
      if (pathname === `${versionPath}/2/files/${encodedFile}`)
        return new Response(second);
      if (pathname === `${versionPath}/3/files/${encodedFile}`)
        return Response.redirect(new URL("/elsewhere", request.url));
      return Response.json({ error: { code: "not-found" } }, { status: 404 });
    },
  });
  try {
    const proxy = createProxy(studio.url.href);
    const api = createHttpStudioApi(`${origin}/api`, (input, init) => {
      expect(init?.redirect).toBe("error");
      return proxy(new Request(input, init));
    });
    const download = (token: string, version: number, file = filePath) =>
      api.downloadVersionFile(token, "run one", "review?", version, file);
    const one = await download("reviewer", 1);
    const two = await download("colleague", 2);
    if (!(one instanceof Blob) || !(two instanceof Blob))
      throw new Error("expected version files");
    expect(new Uint8Array(await one.arrayBuffer())).toEqual(first);
    expect(new Uint8Array(await two.arrayBuffer())).toEqual(second);
    expect(await download("denied", 1)).toMatchObject({ status: 403 });
    expect(await download("colleague", 9)).toMatchObject({ status: 404 });
    expect(await download("colleague", 3)).toMatchObject({ status: 302 });
    for (const invalid of ["../elsewhere.bin", "nested//a.bin", "\uD800.bin"])
      expect(await download("colleague", 2, invalid)).toMatchObject({
        status: 404,
      });
    expect(requests).toEqual(
      [
        [1, "reviewer"],
        [2, "colleague"],
        [1, "denied"],
        [9, "colleague"],
        [3, "colleague"],
      ].map(([number, caller]) => ({
        path: `${versionPath}/${number}/files/${encodedFile}`,
        bearer: `Bearer ${caller}`,
      })),
    );
  } finally {
    studio.stop(true);
  }
});

test("the proxy checks access before reading and enforces the total multipart limit", async () => {
  const limit = 10_100_000;
  const methods: string[] = [];
  const studio = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      methods.push(request.method);
      if (request.headers.get("authorization") === "Bearer missing")
        return Response.json({ error: { code: "not-found" } }, { status: 404 });
      if (!request.headers.has("authorization"))
        return Response.json(
          { error: { code: "unauthenticated" } },
          { status: 401 },
        );
      if (request.method === "POST")
        return Response.json({
          size: (await request.arrayBuffer()).byteLength,
        });
      return Response.json({});
    },
  });
  try {
    const proxy = createProxy(studio.url.href);
    const request = (
      authorization?: string,
      route = path,
      {
        chunks = [5_100_000, 5_100_000],
        declared,
      }: {
        chunks?: number[];
        declared?: number;
      } = {},
    ) => {
      let reads = 0;
      let cancelled = false;
      const body = new ReadableStream<Uint8Array>(
        {
          pull(controller) {
            const size = chunks[reads++];
            if (size === undefined) controller.close();
            else controller.enqueue(new Uint8Array(size));
          },
          cancel() {
            cancelled = true;
          },
        },
        { highWaterMark: 0 },
      );
      return {
        input: new Request(`${origin}/api${route}`, {
          method: "POST",
          headers: {
            "content-type": "multipart/form-data; boundary=boundary",
            ...(authorization ? { authorization } : {}),
            ...(declared === undefined
              ? {}
              : { "content-length": String(declared) }),
          },
          body,
        }),
        reads: () => reads,
        cancelled: () => cancelled,
      };
    };
    for (const [authorization, status] of [
      [undefined, 401],
      ["Bearer missing", 404],
    ] as const) {
      const upload = request(authorization);
      const refusal = await proxy(upload.input);
      expect(refusal.status).toBe(status);
      expect(refusal.headers.get("cache-control")).toBe("no-store");
      expect(upload.input.bodyUsed).toBe(false);
      expect(upload.reads()).toBe(0);
    }
    const encoded = request(undefined, "/%61rtifacts/hypothesis/f%69les");
    expect((await proxy(encoded.input)).status).toBe(401);
    expect(encoded.input.bodyUsed).toBe(false);
    expect(encoded.reads()).toBe(0);
    const exact = request("Bearer writer", path, {
      chunks: [10_000_000, 100_000],
    });
    const accepted = await proxy(exact.input);
    expect(accepted.status).toBe(200);
    expect(await accepted.json()).toEqual({ size: limit });

    const declared = request("Bearer writer", path, { declared: limit + 1 });
    const earlyRefusal = await proxy(declared.input);
    expect(earlyRefusal.status).toBe(413);
    expect(await earlyRefusal.json()).toMatchObject({
      error: { code: "file-too-large" },
    });
    expect(declared.input.bodyUsed).toBe(false);
    expect(declared.reads()).toBe(0);

    const upload = request("Bearer writer");
    const refused = await proxy(upload.input);
    expect(refused.status).toBe(413);
    expect(await refused.json()).toMatchObject({
      error: { code: "file-too-large" },
    });
    expect(upload.reads()).toBe(2);
    expect(upload.cancelled()).toBe(true);
    expect(methods).toEqual(["GET", "GET", "GET", "GET", "POST", "GET", "GET"]);
  } finally {
    studio.stop(true);
  }
});

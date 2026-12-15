// Passes a request under /api/ to Studio:
// the path after /api with its query, the method, the body, `authorization`
// and `content-type`; Studio's status, `content-type` and body come back as a
// stream. The browser's abort signal goes with it, so a page that closes its
// updates stream closes the call to Studio.

const passed = ["authorization", "content-type"];
const returned = [
  "content-type",
  "content-disposition",
  "x-content-type-options",
];
const maxUploadBody = 10_100_000;

function isLibraryUpload(method: string, path: string): boolean {
  if (method !== "POST") return false;
  const parts = path.split("/");
  if (parts.length !== 4 || !parts[2]) return false;
  try {
    return (
      decodeURIComponent(parts[1] ?? "") === "artifacts" &&
      decodeURIComponent(parts[3] ?? "") === "files"
    );
  } catch {
    return false;
  }
}

function proxyResponse(answer: Response): Response {
  const headers = new Headers({ "cache-control": "no-store" });
  for (const name of returned) {
    const value = answer.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  return new Response(answer.body, { status: answer.status, headers });
}

async function uploadBody(request: Request): Promise<Blob | null> {
  if (Number(request.headers.get("content-length")) > maxUploadBody)
    return null;
  if (request.body === null) return new Blob();
  const reader = request.body.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) return new Blob(chunks);
      size += part.value.byteLength;
      if (size > maxUploadBody) {
        void reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(part.value);
    }
  } finally {
    reader.releaseLock();
  }
}

export function createProxy(studio: string) {
  const base = studio.replace(/\/+$/, "");
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api(?=\/|$)/, "") || "/";
    const headers = new Headers();
    for (const name of passed) {
      const value = request.headers.get(name);
      if (value !== null) headers.set(name, value);
    }
    const hasBody = request.method !== "GET" && request.method !== "HEAD";
    try {
      const upload = isLibraryUpload(request.method, path);
      if (upload) {
        const authorization = headers.get("authorization");
        const permission = await fetch(`${base}${path}`, {
          headers: authorization === null ? {} : { authorization },
          signal: request.signal,
          redirect: "manual",
        });
        if (!permission.ok) return proxyResponse(permission);
        void permission.body?.cancel().catch(() => {});
      }
      const multipart = headers
        .get("content-type")
        ?.toLowerCase()
        .startsWith("multipart/form-data");
      const body = !hasBody
        ? undefined
        : upload || multipart
          ? await uploadBody(request)
          : await request.arrayBuffer();
      if (body === null)
        return Response.json(
          {
            error: { code: "file-too-large", message: "Request is too large" },
          },
          { status: 413, headers: { "cache-control": "no-store" } },
        );
      const answer = await fetch(`${base}${path}${url.search}`, {
        method: request.method,
        headers,
        body,
        signal: request.signal,
        redirect: "manual",
      });
      return proxyResponse(answer);
    } catch {
      return Response.json(
        { error: { code: "unreachable", message: "Studio does not answer" } },
        { status: 502, headers: { "cache-control": "no-store" } },
      );
    }
  };
}

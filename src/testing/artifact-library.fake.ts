import {
  type ApiRefusal,
  apiRefusal,
  type GenerationFile,
  isApiRefusal,
  type Library,
  type LibraryFile,
  type LibraryHistory,
  type LibrarySelection,
  type LibraryWrite,
} from "../domain/api.ts";
import type { StudioApi } from "../ports.ts";

type StoredFile = LibraryFile & { bytes: Uint8Array<ArrayBuffer> };
export type LibrarySeed = Omit<Library, "files"> & {
  files: readonly StoredFile[];
};
type Change =
  | { name: string; mediaType: string; bytes: Uint8Array<ArrayBuffer> }
  | { file: string; considered: boolean };
type Recorded = {
  change: Change;
  answer: LibraryWrite | ApiRefusal;
};
type MemoryLibrary = {
  files: StoredFile[];
  history: LibraryHistory[];
  revision: number;
  operations: Map<string, Recorded>;
};

const metadata = ({ bytes: _bytes, ...file }: StoredFile): LibraryFile => file;
const notFound = () => apiRefusal(404, "not-found", "not found");
const sameBytes = (left: Uint8Array, right: Uint8Array) =>
  left.length === right.length &&
  left.every((byte, index) => byte === right[index]);

function sameChange(left: Change, right: Change): boolean {
  if ("file" in left)
    return (
      "file" in right &&
      left.file === right.file &&
      left.considered === right.considered
    );
  return (
    "bytes" in right &&
    left.name === right.name &&
    left.mediaType === right.mediaType &&
    sameBytes(left.bytes, right.bytes)
  );
}

export function fakeLibraries({
  access,
  id,
  now,
  record,
  seeds = [],
}: {
  access: (
    token: string,
    artifact: string,
  ) => { person: string; archived: boolean } | ApiRefusal;
  id: () => string;
  now: () => string;
  record: (artifact: string, entry: LibraryHistory, name: string) => void;
  seeds?: readonly (readonly [string, LibrarySeed])[];
}) {
  const libraries = new Map<string, MemoryLibrary>(
    seeds.map(([artifact, seed]) => [
      artifact,
      {
        files: [...seed.files],
        history: [...seed.history],
        revision: seed.selectionRevision,
        operations: new Map(),
      },
    ]),
  );
  const forArtifact = (artifact: string) => {
    const found = libraries.get(artifact);
    if (found) return found;
    const library: MemoryLibrary = {
      files: [],
      history: [],
      revision: 0,
      operations: new Map(),
    };
    libraries.set(artifact, library);
    return library;
  };

  const commit = (
    library: MemoryLibrary,
    artifact: string,
    person: string,
    change: Change,
  ): LibraryWrite | ApiRefusal => {
    const upload = "bytes" in change;
    const file = upload
      ? library.files.find((item) => sameBytes(item.bytes, change.bytes))
      : library.files.find((item) => item.id === change.file);
    if (upload) {
      if (change.bytes.byteLength > 10_000_000)
        return apiRefusal(413, "file-too-large", "file exceeds the limit");
      if (
        !change.name ||
        change.name === "." ||
        change.name === ".." ||
        new TextEncoder().encode(change.name).length > 255 ||
        [...change.name].some(
          (c) =>
            c === "/" ||
            c === "\\" ||
            c.charCodeAt(0) < 32 ||
            c.charCodeAt(0) === 127,
        )
      )
        return apiRefusal(422, "invalid-file-name", "invalid name");
    }
    const considered = upload || change.considered;
    if (
      considered &&
      !file?.considered &&
      library.files.filter((item) => item.considered).length >= 20
    )
      return apiRefusal(409, "library-full", "too many considered files");
    const next = file
      ? { ...file, considered }
      : upload
        ? { ...change, id: id(), size: change.bytes.byteLength, considered }
        : null;
    if (next === null) return notFound();
    if (!file) library.files.push(next);
    else if (file.considered !== considered)
      library.files[library.files.indexOf(file)] = next;
    if (file?.considered !== considered) library.revision++;
    if (upload || file?.considered !== considered) {
      const entry: LibraryHistory = {
        file: next.id,
        person,
        at: now(),
        action: upload ? "attached" : considered ? "considered" : "disregarded",
      };
      library.history.push(entry);
      record(artifact, entry, next.name);
    }
    return { id: next.id, considered, selectionRevision: library.revision };
  };

  const write = (
    token: string,
    artifact: string,
    operationId: string,
    change: Change,
  ) => {
    const authorized = access(token, artifact);
    if (isApiRefusal(authorized)) return authorized;
    const { person, archived } = authorized;
    const library = forArtifact(artifact);
    const key = JSON.stringify([person, operationId]);
    const previous = library.operations.get(key);
    if (previous)
      return sameChange(previous.change, change)
        ? previous.answer
        : apiRefusal(
            409,
            "operation-conflict",
            "different request with the same ID",
          );
    const answer = archived
      ? apiRefusal(409, "artifact-archived", "artifact is archived")
      : commit(library, artifact, person, change);
    if (!isApiRefusal(answer) || answer.code !== "not-found")
      library.operations.set(key, { change, answer });
    return answer;
  };

  const api: Pick<
    StudioApi,
    "library" | "attachFile" | "downloadFile" | "considerFile"
  > = {
    library: async (token, artifact) => {
      const authorized = access(token, artifact);
      if (isApiRefusal(authorized)) return authorized;
      const library = forArtifact(artifact);
      return {
        files: library.files.map(metadata),
        selectionRevision: library.revision,
        history: [...library.history],
      };
    },
    attachFile: async (token, artifact, file, operationId) => {
      const authorized = access(token, artifact);
      if (isApiRefusal(authorized)) return authorized;
      return write(token, artifact, operationId, {
        name: file.name,
        mediaType: file.type || "application/octet-stream",
        bytes: new Uint8Array(await file.arrayBuffer()),
      });
    },
    downloadFile: async (token, artifact, id) => {
      const authorized = access(token, artifact);
      if (isApiRefusal(authorized)) return authorized;
      const file = forArtifact(artifact).files.find((entry) => entry.id === id);
      return file
        ? new Blob([file.bytes], { type: file.mediaType })
        : notFound();
    },
    considerFile: async (token, artifact, file, considered, operationId) =>
      write(token, artifact, operationId, { file, considered }),
  };
  return {
    api,
    generationFiles: (artifact: string): readonly GenerationFile[] =>
      forArtifact(artifact)
        .files.filter((file) => file.considered)
        .map(({ id, name, size, mediaType }) => ({
          id,
          name,
          size,
          mediaType,
        })),
    selection: (artifact: string): LibrarySelection => {
      const library = forArtifact(artifact);
      return {
        selectionRevision: library.revision,
        consideredFiles: library.files
          .filter((file) => file.considered)
          .map(({ id, name, size }) => ({ id, name, size })),
      };
    },
  };
}

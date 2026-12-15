import type { StudioApi } from "../../ports.ts";

export type LibraryChange =
  | Readonly<{ kind: "attach"; file: File }>
  | Readonly<{ kind: "consider"; file: string; considered: boolean }>;

export function libraryWrite(
  api: StudioApi,
  token: string,
  artifact: string,
  change: LibraryChange,
  random: Pick<Crypto, "getRandomValues"> = crypto,
) {
  const operationId = Array.from(
    random.getRandomValues(new Uint8Array(16)),
    (byte) => byte.toString(16).padStart(2, "0"),
  ).join("");
  return () =>
    change.kind === "attach"
      ? api.attachFile(token, artifact, change.file, operationId)
      : api.considerFile(
          token,
          artifact,
          change.file,
          change.considered,
          operationId,
        );
}

import { useRef, useState } from "react";
import {
  type Artifact,
  isApiRefusal,
  type Library,
  type LibraryFile,
} from "../../../domain/api.ts";
import { libraryActionText } from "../../../domain/artifact-events.ts";
import { refusalText } from "../../../domain/refusal.ts";
import { fileSize, moment } from "../../../domain/words.ts";
import { saveDownload } from "../downloads.ts";
import { Button } from "../kit/elements.tsx";
import { type LibraryChange, libraryWrite } from "../library-write.ts";
import { useStudio } from "../studio.tsx";
import type { Loaded } from "./load.ts";

export function ArtifactFiles({
  artifact,
  loaded,
  refreshArtifact,
}: {
  artifact: Artifact;
  loaded: Loaded<Library>;
  refreshArtifact: () => void;
}) {
  const { api, session } = useStudio();
  const [chosen, setChosen] = useState<File | null>(null);
  const [pending, setPending] = useState<{
    send: ReturnType<typeof libraryWrite>;
    kind: LibraryChange["kind"];
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [archiveRefusal, setArchiveRefusal] = useState<Artifact | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const { data, refusal, reload } = loaded;
  const archived = artifact.archived === true || archiveRefusal === artifact;
  const writable = !archived && !refusal && pending === null && !busy;
  const clearChosen = () => {
    setChosen(null);
    if (input.current) input.current.value = "";
  };

  const write = async (operation: NonNullable<typeof pending>) => {
    setBusy(true);
    setError(null);
    const answer = await operation.send();
    if (isApiRefusal(answer)) {
      setError(refusalText(answer));
      if (
        answer.status === 0 ||
        answer.status === 408 ||
        answer.status >= 500
      ) {
        setPending(operation);
      } else {
        setPending(null);
        if (answer.code === "artifact-archived") {
          setArchiveRefusal(artifact);
          refreshArtifact();
        }
      }
    } else {
      setPending(null);
      if (operation.kind === "attach") clearChosen();
    }
    await reload();
    setBusy(false);
  };
  const start = (change: LibraryChange) =>
    void write({
      kind: change.kind,
      send: libraryWrite(api, session.token, artifact.id, change),
    });

  const download = async (file: LibraryFile) => {
    setDownloading(file.id);
    setError(null);
    const answer = await api.downloadFile(session.token, artifact.id, file.id);
    if (isApiRefusal(answer)) setError(refusalText(answer));
    else saveDownload(answer, file.name);
    setDownloading(null);
  };

  return (
    <details className="pb-more pb-library">
      <summary>Files</summary>
      {refusal ? (
        <p className="pb-small pb-error" role="alert">
          Could not load files. {refusalText(refusal)}{" "}
          <button
            className="pb-linkbtn"
            type="button"
            onClick={() => void reload()}
          >
            Refresh
          </button>
        </p>
      ) : null}
      {data === null && refusal === null ? (
        <p className="pb-small pb-muted" role="status">
          Loading files…
        </p>
      ) : null}
      {data !== null ? (
        <>
          <p className="pb-small pb-muted">
            Each generation receives the files selected at that time.
          </p>
          {archived ? (
            <p className="pb-small pb-muted">Archived hypothesis · read-only</p>
          ) : (
            <form
              className="pb-library__form"
              onSubmit={(event) => {
                event.preventDefault();
                if (chosen !== null && writable)
                  start({ kind: "attach", file: chosen });
              }}
            >
              <p className="pb-small pb-muted" id="file-notice">
                Attaching a file shares it with teammates and may send it to the
                AI.
              </p>
              <label className="pb-small" htmlFor="artifact-file">
                Choose file
              </label>
              <input
                ref={input}
                id="artifact-file"
                type="file"
                aria-describedby="file-notice"
                disabled={!writable}
                onChange={(event) =>
                  setChosen(event.currentTarget.files?.[0] ?? null)
                }
              />
              <Button type="submit" disabled={chosen === null || !writable}>
                Attach
              </Button>
            </form>
          )}
          {error ? (
            <p className="pb-small pb-error" role="alert">
              {error}
            </p>
          ) : null}
          {pending !== null && !archived ? (
            <div className="pb-library__actions">
              <Button disabled={busy} onClick={() => void write(pending)}>
                Try again
              </Button>
              <Button
                variant="quiet"
                disabled={busy}
                onClick={() => {
                  if (pending.kind === "attach") clearChosen();
                  setPending(null);
                  setError(null);
                }}
              >
                Dismiss attempt
              </Button>
            </div>
          ) : null}
          {data.files.length === 0 ? (
            <p className="pb-small pb-muted">No attached files.</p>
          ) : (
            <ul className="pb-library__list">
              {data.files.map((file) => (
                <li key={file.id}>
                  <div>
                    <strong>{file.name}</strong>
                    <p className="pb-small pb-muted">
                      {file.considered ? "Considered" : "Excluded"} ·{" "}
                      {fileSize(file.size)}
                    </p>
                  </div>
                  <div className="pb-library__actions">
                    <Button
                      variant="secondary"
                      aria-label={`Download ${file.name}`}
                      disabled={downloading !== null}
                      onClick={() => void download(file)}
                    >
                      {downloading === file.id ? "Downloading…" : "Download"}
                    </Button>
                    {archived ? null : (
                      <Button
                        variant="quiet"
                        aria-label={`${file.considered ? "Exclude" : "Consider"} ${file.name}`}
                        disabled={!writable}
                        onClick={() =>
                          start({
                            kind: "consider",
                            file: file.id,
                            considered: !file.considered,
                          })
                        }
                      >
                        {file.considered ? "Exclude" : "Consider"}
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {data.history.length > 0 ? (
            <details>
              <summary>File history</summary>
              <ol className="pb-activity">
                {data.history.toReversed().map((entry, index) => {
                  const run = artifact.flowRuns.find(
                    (item) => item.id === entry.flowRun,
                  );
                  const step =
                    typeof entry.stepIndex === "number"
                      ? (run?.steps[entry.stepIndex]?.name ??
                        `Step ${entry.stepIndex + 1}`)
                      : null;
                  const place = [run?.flow.name, step]
                    .filter(Boolean)
                    .join(" › ");
                  const version =
                    typeof entry.version === "number"
                      ? `Version ${entry.version}`
                      : null;
                  const context = [place, version].filter(Boolean).join(" · ");
                  const file = data.files.find(
                    (item) => item.id === entry.file,
                  );
                  const actor =
                    entry.person ??
                    (entry.round || entry.action === "added"
                      ? "AI run"
                      : "Unknown author");
                  return (
                    // biome-ignore lint/suspicious/noArrayIndexKey: the history has no event ID, and can repeat an action within a timestamp
                    <li key={index}>
                      <time dateTime={entry.at}>{moment(entry.at)}</time>
                      <span>
                        <span title={entry.round ?? undefined}>{actor}</span>{" "}
                        {libraryActionText(entry.action)} “
                        {file?.name ?? entry.file}”
                        {context ? ` · ${context}` : null}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </details>
          ) : null}
        </>
      ) : null}
    </details>
  );
}

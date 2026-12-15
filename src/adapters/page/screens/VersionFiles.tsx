import { useState } from "react";
import {
  type ApiRefusal,
  type FileEntry,
  type GenerationFile,
  isApiRefusal,
} from "../../../domain/api.ts";
import { refusalText } from "../../../domain/refusal.ts";
import { fileSize } from "../../../domain/words.ts";
import { saveDownload } from "../downloads.ts";
import { useLoad } from "./load.ts";

type ReadFile = (path: string) => Promise<string | ApiRefusal>;

function FileText({ path, readFile }: { path: string; readFile: ReadFile }) {
  const { data, refusal } = useLoad(() => readFile(path), path);
  if (refusal)
    return (
      <p className="pb-error" role="alert">
        Could not read “{path}”. {refusalText(refusal)}
      </p>
    );
  if (data === null) return <p role="status">Loading file…</p>;
  return (
    <pre className="app-pre">
      <code>{data}</code>
    </pre>
  );
}

function ApprovedFilePreview({
  path,
  readFile,
}: {
  path: string;
  readFile: ReadFile;
}) {
  const [open, setOpen] = useState(false);
  return (
    <details onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="app-link">View {path}</summary>
      {open ? <FileText path={path} readFile={readFile} /> : null}
    </details>
  );
}

export function VersionFiles({
  files,
  downloadFile,
  readApprovedFile,
}: {
  files: readonly FileEntry[];
  downloadFile?: (path: string) => Promise<Blob | ApiRefusal>;
  readApprovedFile?: ReadFile;
}) {
  const [downloading, setDownloading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const download = async (path: string) => {
    if (!downloadFile || downloading !== null) return;
    setDownloading(path);
    setError(null);
    try {
      const answer = await downloadFile(path);
      if (isApiRefusal(answer)) {
        const reason =
          answer.status === 403
            ? "You do not have permission to download this file."
            : answer.status === 404
              ? "File not found."
              : refusalText(answer);
        setError(`Could not download “${path}”. ${reason}`);
        return;
      }
      saveDownload(answer, path.slice(path.lastIndexOf("/") + 1));
    } catch {
      setError(`Could not download “${path}”.`);
    } finally {
      setDownloading(null);
    }
  };

  if (files.length === 0) return null;
  return (
    <section className="cz-caption pb-library" aria-label="Version files">
      <strong>Version files</strong>
      <ul>
        {files.map(({ path, size }) => (
          <li key={path}>
            {downloadFile ? (
              <button
                type="button"
                className="app-link"
                aria-label={`Download ${path}`}
                disabled={downloading !== null}
                onClick={() => void download(path)}
              >
                {path}
              </button>
            ) : (
              path
            )}{" "}
            ({fileSize(size)}){downloading === path ? " · Downloading…" : null}
            {readApprovedFile &&
            (path === "spec.md" || path === "rollout.json") ? (
              <ApprovedFilePreview path={path} readFile={readApprovedFile} />
            ) : null}
          </li>
        ))}
      </ul>
      {error ? (
        <p className="pb-error" role="alert">
          {error}
        </p>
      ) : null}
    </section>
  );
}

export function GenerationFiles({
  files,
}: {
  files: readonly GenerationFile[] | null;
}) {
  return (
    <section className="cz-caption pb-library" aria-label="Generation files">
      <strong>Generation files</strong>
      {files === null ? (
        <p>Unknown selection.</p>
      ) : files.length === 0 ? (
        <p>No files received.</p>
      ) : (
        <ul>
          {files.map(({ id, name, size }) => (
            <li key={id}>
              {name} ({fileSize(size)})
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

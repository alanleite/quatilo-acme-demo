import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  isApiRefusal,
  resolutionNoteLimit,
  unreachable,
  validResolutionNote,
} from "../../../domain/api.ts";
import { refusalText } from "../../../domain/refusal.ts";
import type { RunView } from "../../../executions/model.ts";
import type { HypothesisData } from "../hypothesis-data.ts";
import { Button } from "../kit/elements.tsx";
import { useStudio } from "../studio.tsx";
import { executionOperations } from "./execution-operation.ts";

const operationFor =
  executionOperations<
    Readonly<{ status: "sending" | "accepted"; since: string }>
  >();

export function ExecutionResolution({
  data,
  run,
}: {
  data: HypothesisData;
  run: RunView;
}) {
  const { api, session } = useStudio();
  const { artifact, events, reload } = data;
  const operation = operationFor(
    session,
    JSON.stringify([run.artifact, run.id]),
  );
  const request = useSyncExternalStore(
    operation.subscribe,
    operation.read,
    operation.read,
  );
  const [note, setNote] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const noteId = useId();
  const noteInput = useRef<HTMLTextAreaElement>(null);
  const editing = note !== null;
  const tooLong = note !== null && note.trim().length > resolutionNoteLimit;

  const option = artifact?.executionRuns?.find((entry) => entry.id === run.id);
  const resolution = run.resolution;
  const observed =
    request?.status === "accepted" &&
    resolution !== undefined &&
    BigInt(resolution.position) > BigInt(request.since);
  const sending = request?.status === "sending";
  const pending =
    run.state === "stopped" &&
    (option?.resolutionPending === true ||
      resolution?.status === "pending" ||
      (request?.status === "accepted" && !observed));
  const available =
    run.state === "stopped" &&
    artifact?.id === run.artifact &&
    !artifact.archived &&
    option?.canResolve === true;
  const canSubmit =
    available &&
    !sending &&
    !pending &&
    note !== null &&
    validResolutionNote(note);

  const latestResolutionEvent = events.findLast(
    (event) =>
      event.executionRun === run.id &&
      (event.type === "execution-run.resolution-requested" ||
        event.type === "execution-run.resolution-rejected"),
  );
  useEffect(() => {
    if (latestResolutionEvent) void reload();
  }, [latestResolutionEvent, reload]);
  useEffect(() => {
    if ((observed || run.state === "resolved") && operation.read() === request)
      operation.set(null);
  }, [observed, operation, request, run.state]);
  useEffect(() => {
    if (editing) noteInput.current?.focus();
  }, [editing]);

  const submit = async () => {
    if (note === null || !canSubmit || operation.read() !== request) return;
    const since = events.at(-1)?.position ?? "0";
    operation.set({ status: "sending", since });
    setError(null);
    const answer = await api
      .resolveExecutionRun(session.token, run.artifact, run.id, note.trim())
      .catch(() => unreachable());
    if (isApiRefusal(answer)) {
      const text =
        answer.code === "role-required"
          ? "You do not have permission to resolve this execution."
          : answer.code === "execution-run-going"
            ? "Studio refused the request. The execution changed or a request is already pending."
            : refusalText(answer);
      setError(text);
      operation.set(null);
    } else {
      setNote(null);
      operation.set({ status: "accepted", since });
    }
    void reload();
  };

  const rejected =
    !sending && !pending && resolution?.status === "rejected" && error === null;
  if (run.state === "resolved") return null;
  if (!sending && !pending && !available && !editing && !rejected) return null;

  return (
    <div className="pb-restart">
      <div role="status">
        {sending ? "Requesting resolution…" : null}
        {!sending && pending ? "Resolution request pending" : null}
      </div>
      {editing ? (
        <form
          className="pb-restart__form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <label htmlFor={noteId}>
            Required note (up to 10,000 characters)
          </label>
          <textarea
            className="cz-textarea"
            id={noteId}
            ref={noteInput}
            value={note}
            required
            aria-invalid={tooLong || undefined}
            aria-describedby={tooLong ? `${noteId}-length` : undefined}
            readOnly={sending}
            onChange={(event) => setNote(event.currentTarget.value)}
          />
          {tooLong ? (
            <p
              id={`${noteId}-length`}
              className="pb-small pb-error"
              role="alert"
            >
              The note exceeds 10,000 characters.
            </p>
          ) : null}
          <div className="pb-titleform__actions">
            <Button type="submit" disabled={!canSubmit}>
              Confirm request
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={sending}
              onClick={() => {
                setNote(null);
                setError(null);
              }}
            >
              Cancel
            </Button>
          </div>
        </form>
      ) : available && !sending && !pending ? (
        <button
          type="button"
          className="pb-linkbtn"
          onClick={() => setNote("")}
        >
          Resolve
        </button>
      ) : null}
      {error || rejected ? (
        <p className="pb-small pb-error" role="alert">
          {error ?? "Resolution request refused."}
        </p>
      ) : null}
    </div>
  );
}

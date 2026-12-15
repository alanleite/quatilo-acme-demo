import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  apiRefusal,
  isApiRefusal,
  restartNoteLimit,
  unreachable,
} from "../../../domain/api.ts";
import { refusalText } from "../../../domain/refusal.ts";
import { restartActivity } from "../../../executions/model.ts";
import type { HypothesisData } from "../hypothesis-data.ts";
import { Button } from "../kit/elements.tsx";
import { useStudio } from "../studio.tsx";
import { executionOperations } from "./execution-operation.ts";

type Draft = Readonly<{ run: string; note: string }>;
type Request = Readonly<{
  run: string;
  since: string;
}> &
  (
    | Readonly<{ status: "sending" | "accepted" | "unknown" }>
    | Readonly<{ status: "refused"; error: string }>
  );

const operationFor = executionOperations<Request>();

export function ExecutionRestart({
  data,
  run,
}: {
  data: HypothesisData;
  run: string;
}) {
  const { api, session } = useStudio();
  const { artifact, events, reload } = data;
  const [draft, setDraft] = useState<Draft | null>(null);
  const operation = operationFor(session, artifact?.id ?? "");
  const request = useSyncExternalStore(
    operation.subscribe,
    operation.read,
    operation.read,
  );
  const noteId = useId();
  const noteInput = useRef<HTMLTextAreaElement>(null);

  const option = artifact?.executionRuns?.find(
    (entry) => entry.id === run,
  )?.restart;
  const activity = request === null ? null : restartActivity(events, request);
  const sending = request?.status === "sending";
  const settled = activity === "started" || activity === "archived";
  const pending =
    restartActivity(events) === "waiting" ||
    (request?.status === "accepted" && !settled);
  const unknown = request?.status === "unknown" && activity === null;
  const draftRun = draft?.run;
  const refusal = request?.status === "refused" ? request.error : null;
  const notice =
    refusal ??
    (draft === null
      ? null
      : draft.run !== run
        ? "The displayed execution changed. Close this request to run the current execution."
        : option?.canRestart === false
          ? refusalText(
              apiRefusal(0, option.reason.code, option.reason.message),
            )
          : null);

  const latestRunChange = events.findLast((event) =>
    [
      "artifact.archived",
      "artifact.unarchived",
      "execution-run.started",
      "execution-run.finished",
      "execution-run.cancelled",
      "execution-run.stopped",
      "execution-run.resolved",
    ].includes(event.type),
  );
  useEffect(() => {
    if (latestRunChange) void reload();
  }, [latestRunChange, reload]);
  useEffect(() => {
    if (request !== null && request.status !== "sending") void reload();
  }, [request, reload]);
  useEffect(() => {
    if (
      settled &&
      (request?.status === "accepted" || request?.status === "unknown") &&
      operation.read() === request
    )
      operation.set(null);
  }, [operation, request, settled]);
  useEffect(() => {
    if (draftRun !== undefined) noteInput.current?.focus();
  }, [draftRun]);

  const canSubmit =
    draft !== null &&
    draft.run === run &&
    draft.note.length <= restartNoteLimit &&
    option?.canRestart === true &&
    !sending &&
    !pending &&
    !unknown;

  const submit = async () => {
    if (
      artifact === null ||
      draft === null ||
      !canSubmit ||
      operation.read() !== request
    )
      return;
    const asked = { run: draft.run, since: events.at(-1)?.position ?? "0" };
    operation.set({ ...asked, status: "sending" });
    const answer = await api
      .restartExecutionRun(
        session.token,
        artifact.id,
        draft.run,
        "from-scratch",
        draft.note.trim() === "" ? null : draft.note,
      )
      .catch(() => unreachable());
    if (!isApiRefusal(answer)) {
      operation.set({ ...asked, status: "accepted" });
      setDraft(null);
    } else if (answer.status === 0 || answer.status >= 500) {
      operation.set({ ...asked, status: "unknown" });
    } else {
      operation.set({
        ...asked,
        status: "refused",
        error: refusalText(answer),
      });
    }
  };

  if (
    draft === null &&
    !sending &&
    !pending &&
    !unknown &&
    refusal === null &&
    option?.canRestart !== true
  )
    return null;

  return (
    <div className="pb-restart">
      <div role="status">
        {sending ? "Requesting a rerun…" : null}
        {!sending && pending ? "Rerun requested" : null}
        {!sending && !pending && unknown
          ? "Unconfirmed request. Waiting for Studio activity."
          : null}
      </div>
      {draft === null ? (
        !sending && !pending && !unknown && option?.canRestart === true ? (
          <button
            type="button"
            className="pb-linkbtn"
            onClick={() => {
              if (operation.read() !== request) return;
              if (refusal !== null) operation.set(null);
              setDraft({ run, note: "" });
            }}
          >
            Run again
          </button>
        ) : null
      ) : (
        <form
          className="pb-restart__form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <p>
            The execution starts from scratch. Any open branch may be rebuilt,
            overwriting its changes.
          </p>
          <label htmlFor={noteId}>Optional note</label>
          <textarea
            className="cz-textarea"
            id={noteId}
            ref={noteInput}
            value={draft.note}
            maxLength={restartNoteLimit}
            readOnly={sending || unknown}
            onChange={(event) =>
              setDraft({ ...draft, note: event.currentTarget.value })
            }
          />
          <div className="pb-titleform__actions">
            <Button type="submit" disabled={!canSubmit}>
              Run from scratch
            </Button>
            <Button
              type="button"
              variant="secondary"
              disabled={sending}
              onClick={() => {
                if (operation.read() === request && refusal !== null)
                  operation.set(null);
                setDraft(null);
              }}
            >
              {unknown ? "Close note" : "Cancel"}
            </Button>
          </div>
        </form>
      )}
      {notice ? (
        <p className="pb-small pb-error" role="alert">
          {notice}
        </p>
      ) : null}
    </div>
  );
}

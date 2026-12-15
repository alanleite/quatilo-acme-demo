// One hypothesis as its playbook: its state, the next move, and the 3×3
// matrix (Define, the decision, Build, Launch), each square from one
// source, greyed out until that source exists or marked "no data" when
// Studio's API does not carry it.
import { type ReactNode, useState } from "react";
import {
  type Artifact,
  isApiRefusal,
  type Library,
  type Step,
  unreachable,
} from "../../../domain/api.ts";
import { describeArtifactEvent } from "../../../domain/artifact-events.ts";
import { emptyLaunches, unavailableLaunches } from "../../../domain/launch.ts";
import {
  answeredText,
  type Cell,
  decisionLabel,
  decisionWord,
  fieldText,
  type HypothesisState,
  latestExecution,
  type Matrix,
  originOf,
  type PlaybookConfig,
  type QuestionId,
  questionOrder,
  questions,
  readKey,
  runOf,
  type StepReads,
  stateName,
} from "../../../domain/playbook.ts";
import { refusalText } from "../../../domain/refusal.ts";
import { names } from "../../../domain/words.ts";
import { rolloutWaitOf } from "../../../executions/model.ts";
import { type HypothesisData, useHypothesis } from "../hypothesis-data.ts";
import { Button } from "../kit/elements.tsx";
import { Glyph, Link, StateText } from "../pb.tsx";
import { Shell } from "../shell.tsx";
import { startFlow } from "../start.ts";
import { useStudio } from "../studio.tsx";
import { submitTitle } from "../title.ts";
import { ArtifactFiles } from "./ArtifactFiles.tsx";
import { RolloutWaitNotice } from "./Execution.tsx";
import { LaunchLinks } from "./Launch.tsx";
import { useLoad } from "./load.ts";

/**
 * The title, and a person's own version of it: Studio keeps it and the AI
 * never replaces it again (Quatilo PR #59). Studio, not the page, refuses an
 * empty title.
 */
function TitleEditor({
  artifact,
  title,
  saved,
}: {
  artifact: string;
  title: string;
  saved: () => void;
}) {
  const { api, session, cycle } = useStudio();
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (draft === null)
    return (
      <div className="pb-titlerow">
        <h1 className="pb-title">{title}</h1>
        <button
          type="button"
          className="pb-linkbtn"
          onClick={() => {
            setError(null);
            setDraft(title);
          }}
        >
          Edit title
        </button>
      </div>
    );
  return (
    <form
      className="pb-titleform"
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        void submitTitle(api, session.token, artifact, draft).then(
          (refused) => {
            setBusy(false);
            if (refused !== null) {
              setError(refused);
              return;
            }
            setDraft(null);
            cycle.reload();
            saved();
          },
        );
      }}
    >
      <label className="pb-small pb-muted" htmlFor="hypothesis-title">
        Hypothesis title
      </label>
      <input
        id="hypothesis-title"
        className="cz-input pb-titleform__input"
        value={draft}
        onChange={(e) => setDraft(e.currentTarget.value)}
        disabled={busy}
      />
      <span className="pb-titleform__actions">
        <Button type="submit" disabled={busy}>
          Save title
        </Button>
        <Button
          type="button"
          variant="secondary"
          disabled={busy}
          onClick={() => {
            setDraft(null);
            setError(null);
          }}
        >
          Cancel
        </Button>
      </span>
      {error ? (
        <p className="pb-small pb-error" role="alert">
          {error}
        </p>
      ) : null}
    </form>
  );
}

export function ArchiveAction({
  id,
  archived,
  reload,
}: {
  id: string;
  archived: boolean;
  reload: () => void | Promise<void>;
}) {
  const { api, session, cycle } = useStudio();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    setBusy(true);
    setError(null);
    try {
      const write = archived ? api.unarchiveArtifact : api.archiveArtifact;
      const answer = await write(session.token, id);
      if (isApiRefusal(answer)) {
        setError(refusalText(answer));
        if (
          answer.code === "artifact-archived" ||
          answer.code === "artifact-not-archived" ||
          answer.code === "unreachable"
        ) {
          cycle.reload();
          void reload();
        }
        return;
      }
      cycle.reload();
      await reload();
    } catch {
      setError(refusalText(unreachable()));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      {archived ? <span className="pb-small pb-muted">Archived</span> : null}
      <button
        type="button"
        className="pb-linkbtn"
        disabled={busy}
        onClick={() => void submit()}
      >
        {archived ? "Unarchive" : "Archive"}
      </button>
      {error ? (
        <p className="pb-small pb-error" role="alert">
          {error}
        </p>
      ) : null}
    </>
  );
}

/** The hypothesis's activity, newest first, in plain words. */
function Activity({ data }: { data: HypothesisData }) {
  const { playbook } = useStudio();
  const names = new Map([
    ...Object.entries(playbook.executionNames),
    ...(data.artifact?.flowRuns ?? []).flatMap((r) => [
      [r.flow.id, r.flow.name] as const,
      ...r.steps.map((s) => [s.id, s.name] as const),
    ]),
  ]);
  const lines = data.events.toReversed().slice(0, 30);
  return (
    <details className="pb-more" open={lines.length > 0 && lines.length <= 8}>
      <summary>Activity</summary>
      {lines.length === 0 ? (
        <p className="pb-small pb-faint">Nothing yet.</p>
      ) : (
        <ol className="pb-activity">
          {lines.map((e) => (
            <li key={e.position}>
              <time dateTime={e.time}>
                {new Date(e.time).toLocaleString("en-US", {
                  day: "numeric",
                  month: "short",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </time>
              <span>
                {describeArtifactEvent(e, (id) => names.get(id) ?? id)}
              </span>
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}

const trackOf = (state: HypothesisState): readonly HypothesisState[] =>
  state === "stopped"
    ? ["defining", "decided", "stopped"]
    : ["defining", "decided", "building", "live", "learned"];

function Track({
  state,
  decided,
}: {
  state: HypothesisState;
  decided: string | null;
}) {
  const steps = trackOf(state);
  const at = steps.indexOf(state);
  return (
    <div className="pb-track" title={`State: ${stateName[state]}`}>
      {steps.map((s, i) => (
        <span key={s} style={{ display: "contents" }}>
          {i > 0 ? <span className="pb-track__line" /> : null}
          <span
            className={`pb-track__step pb-track__step--${s === "stopped" ? "stop" : i < at ? "done" : i === at ? "now" : "next"}`}
          >
            <b />
            {s === "decided" && decided ? `Decided: ${decided}` : stateName[s]}
          </span>
        </span>
      ))}
    </div>
  );
}

const tone = (c: Cell) =>
  c.state === "done"
    ? "done"
    : c.state === "waiting"
      ? "waiting"
      : c.state === "running" || c.state === "pending"
        ? "running"
        : "none";

const people = (read: Step | null | undefined) =>
  read ? names(read.rule.counted) : "";

/** The square's question; an automatic one (the Orchestrator's) says so. */
function QuestionLine({ q }: { q: (typeof questions)[QuestionId] }) {
  return (
    <span className="pb-cell__q">
      {q.text}
      {q.automatic ? <span className="pb-auto">Automatic</span> : null}
    </span>
  );
}

export function CellView({
  cell,
  id,
  reads,
  launchReadFailed = false,
}: {
  cell: Cell;
  id: string;
  reads: StepReads;
  launchReadFailed?: boolean;
}) {
  const q = questions[cell.question];
  if (
    cell.state === "locked" ||
    cell.state === "missing" ||
    cell.state === "stopped"
  )
    return (
      <div
        className={`pb-cell pb-cell--${cell.state}${q.automatic ? " pb-cell--auto" : ""}`}
        aria-disabled="true"
      >
        <QuestionLine q={q} />
        <span className="pb-cell__a">
          {cell.note === emptyLaunches
            ? launchReadFailed
              ? unavailableLaunches
              : emptyLaunches
            : cell.state === "missing"
              ? "No data"
              : cell.state === "stopped"
                ? "Not built."
                : "Not yet"}
        </span>
        {cell.note && cell.note !== emptyLaunches ? (
          <span className="pb-cell__lock">{cell.note}</span>
        ) : null}
        <span className="pb-cell__foot">
          <span>
            {cell.state === "stopped"
              ? "The hypothesis stopped at the decision"
              : `Who decides: ${q.decides}`}
          </span>
        </span>
      </div>
    );
  const read =
    cell.source?.kind === "step"
      ? reads.get(readKey(cell.source.flow, cell.source.step))
      : null;
  return (
    <Link
      className={`pb-cell pb-cell--${cell.state}${q.automatic ? " pb-cell--auto" : ""}`}
      to={{ screen: "question", id, question: cell.question, tab: "product" }}
    >
      <QuestionLine q={q} />
      <span className="pb-cell__a">
        {cell.answer ?? (cell.state === "running" ? "Writing…" : "—")}
      </span>
      <span className="pb-cell__foot">
        {cell.state === "done" ? (
          <span>{people(read) || "Answered"}</span>
        ) : (
          <StateText tone={tone(cell)}>
            {cell.note ??
              (cell.state === "waiting"
                ? "Waiting for someone"
                : "In progress")}
          </StateText>
        )}
      </span>
    </Link>
  );
}

function Engine({ config }: { config: PlaybookConfig }) {
  return (
    <details className="pb-more">
      <summary>Where each answer comes from</summary>
      <table className="pb-table">
        <thead>
          <tr>
            <th>Question</th>
            <th>Source</th>
            <th>Opens</th>
            <th>Who decides</th>
          </tr>
        </thead>
        <tbody>
          {questionOrder.map((id) => (
            <tr key={id}>
              <td>{questions[id].text}</td>
              <td>
                {(() => {
                  const s = config.squares[id];
                  return s ? originOf(s) : questions[id].origin;
                })()}
              </td>
              <td>{questions[id].unlock}</td>
              <td>{questions[id].decides}</td>
            </tr>
          ))}
          <tr>
            <td>Decision</td>
            <td>{originOf(config.decision)}</td>
            <td>After the evidence</td>
            <td>Product and engineering</td>
          </tr>
        </tbody>
      </table>
    </details>
  );
}

/** The next move: a flow that can start now, or the first square waiting for someone. */
function Now({ data, m }: { data: HypothesisData; m: Matrix }) {
  const { api, session, go, playbook } = useStudio();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const artifact = data.artifact;
  if (artifact === null) return null;
  // Only the flow that comes next for this state is offered: the bet after
  // the idea, the build after the decision, the learning once it is live.
  const next =
    m.state === "defining" && runOf(artifact, playbook.roles.decision) === null
      ? playbook.roles.decision
      : m.state === "decided"
        ? playbook.roles.build
        : (m.state === "live" ||
              (m.state === "building" &&
                latestExecution(playbook, data.runs)?.state === "finished")) &&
            runOf(artifact, playbook.roles.learning) === null
          ? playbook.roles.learning
          : null;
  const canStart = (artifact.startable ?? []).filter(
    (o) => o.canStart && o.id === next,
  );
  const waiting = m.rows
    .flatMap((r) => r.cells)
    .find((c) => c.state === "waiting");
  const running = m.rows
    .flatMap((r) => r.cells)
    .find((c) => c.state === "running");
  const start = canStart[0];
  if (start)
    return (
      <div className="pb-now">
        <span>
          <span className="pb-now__q">
            {m.state === "decided" ? "Decided" : "Ready to start"}
          </span>
          <p className="pb-now__what">Start: {start.name}</p>
          {error ? <p className="pb-now__who">{error}</p> : null}
        </span>
        <Button
          disabled={busy}
          onClick={() => {
            setBusy(true);
            setError(null);
            void startFlow(api, session.token, start.id, artifact.id).then(
              (answer) => {
                setBusy(false);
                if (isApiRefusal(answer)) setError(refusalText(answer));
                else {
                  data.reload();
                  go(answer);
                }
              },
            );
          }}
        >
          Start
        </Button>
      </div>
    );
  const cell = waiting ?? running;
  if (!cell) return null;
  return (
    <div className="pb-now">
      <span>
        <span className="pb-now__q">{questions[cell.question].text}</span>
        <p className="pb-now__what">
          {cell.note ??
            (cell.state === "waiting" ? "Waiting for someone" : "In progress")}
        </p>
        <p className="pb-now__who">
          {cell.state === "waiting"
            ? `Who decides: ${questions[cell.question].decides}`
            : "No action needed now"}
        </p>
      </span>
      <Link
        className="pb-link"
        to={{
          screen: "question",
          id: artifact.id,
          question: cell.question,
          tab: "product",
        }}
      >
        Open
      </Link>
    </div>
  );
}

export function HypothesisView({
  data,
  files,
}: {
  data: HypothesisData;
  files?: ReactNode;
}) {
  const { playbook } = useStudio();
  const m = data.matrix;
  const artifact = data.artifact;
  if (m === null || artifact === null)
    return <p className="pb-page pb-muted">{data.refusal ?? "Loading…"}</p>;
  const archived = artifact.archived === true;
  const statement = playbook.statement
    ? fieldText(
        data.reads.get(
          readKey(playbook.statement.flow, playbook.statement.step),
        ) ?? null,
        playbook.statement.field,
      )
    : null;
  const evidence = playbook.evidence
    ? fieldText(
        data.reads.get(
          readKey(playbook.evidence.flow, playbook.evidence.step),
        ) ?? null,
        playbook.evidence.field,
      )
    : null;
  const decided = m.decision.choice
    ? decisionWord[m.decision.choice]
    : decisionLabel(m.decision.text);
  const band = (row: (typeof m.rows)[number]) => {
    const later = row.cells.every((c) => c.state === "locked");
    const past =
      !later &&
      m.state !== "learned" &&
      row.cells.every((c) => c.state === "done");
    return (
      <div
        key={row.row}
        className={`pb-band${later ? " pb-band--later" : ""}${past ? " pb-band--past" : ""}`}
      >
        <span className="pb-band__name">
          {row.name}
          <small>
            {past
              ? `${row.cells.length} answered${row.row === "define" && m.decision.state !== "done" ? " · decision pending" : ""}`
              : row.sub}
          </small>
        </span>
        {past ? (
          <button
            type="button"
            className="pb-band__toggle"
            onClick={(e) =>
              e.currentTarget.closest(".pb-band")?.classList.add("is-open")
            }
          >
            View answers
          </button>
        ) : null}
        {row.cells.map((c) =>
          c.question === "how-it-ships" &&
          artifact.launches?.length &&
          c.state !== "stopped" &&
          c.state !== "locked" ? (
            <LaunchCell key={c.question} cell={c} artifact={artifact} />
          ) : (
            <CellView
              key={c.question}
              cell={c}
              id={artifact.id}
              reads={data.reads}
              launchReadFailed={data.refusal !== null}
            />
          ),
        )}
        {later ? (
          <span className="pb-band__summary">
            Not yet: {row.cells[0]?.note?.toLowerCase()}
          </span>
        ) : null}
      </div>
    );
  };
  const [define, build, launch] = m.rows;
  const runIds = new Set([
    ...data.runs.map(({ id }) => id),
    ...(artifact.executionRuns ?? []).map(({ id }) => id),
  ]);
  return (
    <div className="pb-page">
      <Link className="pb-back" to={{ screen: "hypotheses", state: null }}>
        ← Hypotheses
      </Link>
      <div className="pb-head">
        <div>
          <p className="pb-eyebrow">
            Hypothesis by {artifact.createdBy} · since{" "}
            {new Date(artifact.createdAt)
              .toLocaleDateString("en-US", {
                day: "numeric",
                month: "short",
              })
              .replace(".", "")}
          </p>
          {archived ? (
            <h1 className="pb-title">{data.title}</h1>
          ) : (
            <TitleEditor
              key={data.title}
              artifact={artifact.id}
              title={data.title}
              saved={data.reload}
            />
          )}
          {statement ? <p className="pb-lead">{statement}</p> : null}
        </div>
        <div
          style={{
            display: "grid",
            gap: 8,
            justifyItems: "start",
            paddingTop: 4,
          }}
        >
          <span className="pb-small pb-faint">In this hypothesis</span>
          <Glyph
            states={m.rows.flatMap((r) => r.cells.map((c) => c.state))}
            big
          />
          <span className="pb-small pb-muted">{answeredText(m)}</span>
          {evidence ? (
            <span className="pb-small pb-faint">
              Initial evidence: {evidence}
            </span>
          ) : null}
          {typeof artifact.archived === "boolean" ? (
            <ArchiveAction
              key={`${artifact.id}/${artifact.archived}`}
              id={artifact.id}
              archived={artifact.archived}
              reload={data.reload}
            />
          ) : null}
        </div>
      </div>
      <Track state={m.state} decided={decided} />
      {archived ? null : <Now data={data} m={m} />}
      {[...runIds].map((id) => {
        const wait = rolloutWaitOf(
          data.runs.find((run) => run.id === id),
          artifact.executionRuns?.find((run) => run.id === id),
        );
        return wait ? <RolloutWaitNotice key={id} wait={wait} /> : null;
      })}
      <div className="pb-matrix">
        {define ? band(define) : null}
        <div className="pb-gate">
          <span className="pb-gate__label">Decision</span>
          <span className="pb-gate__body">
            {m.decision.state === "locked" ? (
              <span className="pb-muted">
                Build, stop, or reframe after reviewing the evidence.
              </span>
            ) : (
              <>
                {decided ? <b>{decided}</b> : null}
                {decided &&
                (m.decision.text?.trim().toLowerCase() ===
                  decided.toLowerCase() ||
                  decisionLabel(m.decision.text) !== null) ? null : (
                  <span>
                    {m.decision.text ??
                      (m.decision.state === "running" ? "Writing…" : "—")}
                  </span>
                )}
                {m.decision.rationale ? (
                  <span className="pb-small pb-muted">
                    {m.decision.rationale}
                  </span>
                ) : null}
                {m.decision.state === "waiting" ? (
                  <StateText tone="waiting">Waiting for approval</StateText>
                ) : null}
                {m.decision.source?.kind === "step" ? (
                  <Link
                    className="pb-link"
                    to={{
                      screen: "step",
                      flowRun: m.decision.source.flowRun,
                      step: m.decision.source.step,
                    }}
                  >
                    Open
                  </Link>
                ) : null}
                {m.decision.choiceMissing &&
                m.decision.state === "done" &&
                decisionLabel(m.decision.text) === null ? (
                  <span
                    className="pb-small pb-faint"
                    title={m.decision.choiceMissing}
                  >
                    decision type: no data
                  </span>
                ) : null}
              </>
            )}
          </span>
        </div>
        {m.state === "stopped" ? (
          <div className="pb-band">
            <span className="pb-band__name pb-faint">Build and launch</span>
            <div className="pb-stopped">
              <strong>Not built</strong>
              <span>
                Stopping is an outcome: the evidence answered the question
                before any code was needed.
              </span>
            </div>
          </div>
        ) : (
          <>
            {build ? band(build) : null}
            {launch ? band(launch) : null}
          </>
        )}
      </div>
      <p className="pb-small pb-faint" style={{ marginTop: 20 }}>
        A square opens when its step or event exists.
      </p>
      <Activity data={data} />
      {files}
      <Engine config={playbook} />
    </div>
  );
}

function LaunchCell({ cell, artifact }: { cell: Cell; artifact: Artifact }) {
  return (
    <div
      className={`pb-cell pb-cell--${cell.state} pb-cell--auto pb-cell--launch`}
    >
      <QuestionLine q={questions["how-it-ships"]} />
      <LaunchLinks artifact={artifact} />
      <Link
        className="pb-link"
        to={{
          screen: "question",
          id: artifact.id,
          question: "how-it-ships",
          tab: "product",
        }}
      >
        View launches
      </Link>
    </div>
  );
}

export function HypothesisScreen({ id }: { id: string }) {
  const { api, session } = useStudio();
  const library = useLoad<Library>(() => api.library(session.token, id), id);
  const data = useHypothesis(id, library.reload);
  return (
    <Shell
      crumbs={[
        { label: "Hypotheses", route: { screen: "hypotheses", state: null } },
        { label: data.title || "Hypothesis" },
      ]}
      active="hypotheses"
    >
      <HypothesisView
        data={data}
        files={
          data.artifact && (
            <ArtifactFiles
              artifact={data.artifact}
              loaded={library}
              refreshArtifact={data.reload}
            />
          )
        }
      />
    </Shell>
  );
}

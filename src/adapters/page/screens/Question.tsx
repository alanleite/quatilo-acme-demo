// One question of a hypothesis. A question answered by a step opens that
// step (its own screen, with the question on top). A question answered by
// the execution or the Orchestrator shows it here, with a Product tab and an
// Engineering tab for whoever programs. A question not open yet says what
// opens it; one Studio's API does not carry yet keeps its place, "no data".
import { type ArtifactExtras, pullKey } from "../../../domain/extras.ts";
import { emptyLaunches } from "../../../domain/launch.ts";
import {
  type Cell,
  fieldText,
  isExecutionSource,
  type PlaybookConfig,
  questions,
  readKey,
  rows,
} from "../../../domain/playbook.ts";
import type { Tab } from "../../../domain/route.ts";
import { shortMoment } from "../../../domain/words.ts";
import {
  needText,
  type RunView,
  rolloutWaitOf,
  stepName,
  validationSummary,
} from "../../../executions/model.ts";
import { type HypothesisData, useHypothesis } from "../hypothesis-data.ts";
import {
  Dot,
  Guardrail,
  Known,
  Link,
  MetricChart,
  NoData,
  SignalChart,
  StateText,
  Steps,
} from "../pb.tsx";
import { Shell } from "../shell.tsx";
import { useStudio } from "../studio.tsx";
import {
  ApprovalWait,
  Ending,
  RolloutWaitNotice,
  Steps as RunSteps,
  Side,
  Timeline,
} from "./Execution.tsx";
import { ExecutionResolution } from "./ExecutionResolution.tsx";
import { ExecutionRestart } from "./ExecutionRestart.tsx";
import { LaunchLinks, LaunchReadState } from "./Launch.tsx";
import { StepScreen } from "./Step.tsx";

const rowName = (row: string) => rows.find((r) => r.id === row)?.name ?? row;

function Head({
  data,
  cell,
  tab,
  engineering,
}: {
  data: HypothesisData;
  cell: Cell;
  tab: Tab;
  engineering: boolean;
}) {
  const q = questions[cell.question];
  const id = data.artifact?.id ?? "";
  return (
    <>
      <Link className="pb-back" to={{ screen: "hypothesis", id }}>
        ← {data.title || "Hypothesis"}
      </Link>
      <p className="pb-origin">{cell.origin}</p>
      <p className="pb-eyebrow">
        {rowName(q.row)}
        {q.automatic ? " · automatic" : ""}
      </p>
      <h1 className="pb-title">{q.text}</h1>
      {engineering ? (
        <nav className="pb-tabs" aria-label="View">
          <Link
            to={{
              screen: "question",
              id,
              question: cell.question,
              tab: "product",
            }}
            current={tab === "product"}
          >
            Product
          </Link>
          <Link
            to={{
              screen: "question",
              id,
              question: cell.question,
              tab: "engineering",
            }}
            current={tab === "engineering"}
          >
            Engineering
          </Link>
        </nav>
      ) : null}
    </>
  );
}

const outcomeLabel = (
  outcome: string | null,
  need: string | null,
  running: boolean,
) =>
  running
    ? "running"
    : outcome === "done"
      ? "completed"
      : outcome === "failed"
        ? "failed"
        : outcome === "needs"
          ? `needs someone${need ? `: ${needText(need).toLowerCase()}` : ""}`
          : "—";

function Attempts({
  run,
  only,
  extras,
}: {
  run: RunView;
  only: string | null;
  extras: ArtifactExtras;
}) {
  const attempts = run.steps
    .flatMap((s) => s.attempts.map((a, i) => ({ ...a, n: i + 1 })))
    .filter((a) => only === null || a.step === only)
    .toSorted((a, b) => a.start - b.start);
  const model = (step: string) =>
    extras.models.kind === "known" ? (extras.models.value[step] ?? "—") : null;
  return (
    <div className="pb-dev-table">
      <div className="pb-dev-row pb-dev-row--head">
        <span>Step</span>
        <span>Attempt</span>
        <span>Started</span>
        <span>Duration</span>
        <span>Model</span>
        <span>Outcome</span>
        <span>Returns to</span>
      </div>
      {attempts.map((a) => {
        const took = a.endedAt
          ? Math.max(
              0,
              Math.round(
                (Date.parse(a.endedAt) - Date.parse(a.startedAt)) / 60000,
              ),
            )
          : null;
        const m = model(a.step);
        const back = run.steps.find((s) =>
          s.attempts.some((x) => x.after?.from === a.step && x.start > a.start),
        );
        const after = back?.attempts.find(
          (x) => x.after?.from === a.step && x.start > a.start,
        )?.after;
        return (
          <div key={a.start} className="pb-dev-row">
            <span>
              <b>{stepName(a.step)}</b>
            </span>
            <span>{a.n}</span>
            <span>{shortMoment(a.startedAt)}</span>
            <span>{took === null ? "running" : `${took} min`}</span>
            <span>
              {m === null ? (
                <span
                  className="pb-faint"
                  title={
                    extras.models.kind === "missing" ? extras.models.reason : ""
                  }
                >
                  no data
                </span>
              ) : (
                <code className="pb-code">{m}</code>
              )}
            </span>
            <span>
              <Dot
                tone={
                  a.endedAt === null
                    ? "running"
                    : a.outcome === "done"
                      ? "done"
                      : a.outcome === "failed"
                        ? "bad"
                        : "waiting"
                }
              />
              {outcomeLabel(a.outcome, a.need, a.endedAt === null)}
            </span>
            <span>
              {after && back
                ? `${stepName(back.id)} · return ${after.returns} of ${after.max}`
                : "—"}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function Pulls({
  run,
  extras,
  checks = true,
}: {
  run: RunView;
  extras: ArtifactExtras;
  checks?: boolean;
}) {
  if (run.pulls.length === 0)
    return <p className="pb-muted">No pull requests yet.</p>;
  return (
    <>
      {run.pulls.map((p) => {
        const detail =
          extras.pulls.kind === "known"
            ? extras.pulls.value[pullKey(p.repository, p.number)]
            : undefined;
        return (
          <div key={`${p.repository}#${p.number}`} className="pb-dev-card">
            <div className="pb-dev-card__head">
              {/^https?:\/\//.test(p.url) ? (
                <a
                  className="pb-dev-link"
                  href={p.url}
                  target="_blank"
                  rel="noreferrer noopener"
                >
                  {p.repository} #{p.number}
                </a>
              ) : (
                <span className="pb-dev-link">
                  {p.repository} #{p.number}
                </span>
              )}
              <StateText tone={p.merged ? "done" : "running"}>
                {p.merged ? "Merged" : "Open"}
                {p.commit ? (
                  <>
                    {" "}
                    · <code className="pb-code">{p.commit.slice(0, 7)}</code>
                  </>
                ) : null}
              </StateText>
            </div>
            <dl className="pb-kv">
              <dt>Service</dt>
              <dd>{p.service}</dd>
            </dl>
            {detail ? (
              <>
                <dl className="pb-kv">
                  <dt>Branch</dt>
                  <dd>
                    <code className="pb-code">{detail.branch}</code>
                  </dd>
                  <dt>Diff</dt>
                  <dd>
                    <span className="pb-add">+{detail.diff.added}</span>{" "}
                    <span className="pb-del">−{detail.diff.removed}</span> ·{" "}
                    {detail.diff.files} files
                  </dd>
                  <dt>Checks</dt>
                  <dd>
                    {detail.checks.filter((c) => c.result === "passed").length}{" "}
                    of {detail.checks.length} pass
                  </dd>
                  <dt>Review</dt>
                  <dd>
                    {detail.review.requested
                      ? "Requested due to risk."
                      : "Not requested."}{" "}
                    <span className="pb-muted">{detail.review.text}</span>
                  </dd>
                </dl>
                {checks ? (
                  <div className="pb-checks">
                    {detail.checks.map((c) => (
                      <div key={c.name}>
                        <Dot
                          tone={
                            c.result === "passed"
                              ? "done"
                              : c.result === "failed"
                                ? "bad"
                                : "running"
                          }
                        />
                        <span>{c.name}</span>
                        <span className="pb-faint">{c.took}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </>
            ) : (
              <NoData
                label="Branch, checks, diff, and review"
                reason={
                  extras.pulls.kind === "missing"
                    ? extras.pulls.reason
                    : "No details for this pull request."
                }
              />
            )}
          </div>
        );
      })}
    </>
  );
}

function Service({
  extras,
  config,
  data,
}: {
  extras: ArtifactExtras;
  config: PlaybookConfig;
  data: HypothesisData;
}) {
  const risk = config.riskFlags
    ? fieldText(
        data.reads.get(readKey(config.riskFlags.flow, config.riskFlags.step)) ??
          null,
        config.riskFlags.field,
      )
    : null;
  return (
    <p className="pb-small pb-muted" style={{ marginTop: 18 }}>
      {extras.service.kind === "known" ? (
        <>
          Service{" "}
          <b style={{ color: "var(--cz-ink)" }}>{extras.service.value.name}</b>{" "}
          · {extras.service.value.repository} · default metrics:{" "}
          {extras.service.value.metrics.join(", ")}
        </>
      ) : (
        <>Service: no data ({extras.service.reason})</>
      )}
      {risk ? ` · plan risk flags: ${risk}` : ""}
    </p>
  );
}

const sec = (title: string, body: React.ReactNode) => (
  <section className="pb-dev-sec">
    <h2 className="pb-dev-h">{title}</h2>
    {body}
  </section>
);

function Environment({ extras }: { extras: ArtifactExtras }) {
  return (
    <Known value={extras.rollout} label="Environment and rollout">
      {(r) => (
        <div className="pb-tile">
          <span className="pb-tile__label">Current environment</span>
          <b style={{ fontSize: 18, color: "var(--cz-ink)" }}>{r.current}</b>
          <Steps steps={r.steps} />
        </div>
      )}
    </Known>
  );
}

function Metrics({ extras }: { extras: ArtifactExtras }) {
  return (
    <Known value={extras.metrics} label="Service metrics">
      {(ms) => (
        <div className="pb-metrics">
          {ms.map((m) => (
            <MetricChart key={m.name} metric={m} />
          ))}
        </div>
      )}
    </Known>
  );
}

function ExecutionBody({
  data,
  cell,
  tab,
  run: reported,
}: {
  data: HypothesisData;
  cell: Cell;
  tab: Tab;
  run: RunView;
}) {
  const { now, playbook } = useStudio();
  const x = data.extras;
  const hold = rolloutWaitOf(
    reported,
    data.artifact?.executionRuns?.find(({ id }) => id === reported.id),
  );
  const run = { ...reported, rolloutWait: hold };
  const notice = hold ? (
    <RolloutWaitNotice wait={hold} />
  ) : (
    <ApprovalWait run={run} now={now()} />
  );
  const source = playbook.squares[cell.question];
  const validation =
    source !== undefined && isExecutionSource(source)
      ? (source.validation ?? null)
      : null;
  // The execution is one automatic square: writing the code, validating, merging.
  if (tab === "engineering")
    return (
      <>
        <Service extras={x} config={playbook} data={data} />
        {notice}
        {run.state === "stopped" || run.state === "resolved" ? (
          <div className="pb-notice">
            <Ending run={run} />
          </div>
        ) : null}
        {sec("Pull requests and checks", <Pulls run={run} extras={x} />)}
        {sec(
          "Execution",
          <>
            <Timeline run={run} now={now()} />
            <Attempts run={run} only={null} extras={x} />
          </>,
        )}
        {sec("Service health", <Metrics extras={x} />)}
        {sec("Where it is", <Environment extras={x} />)}
      </>
    );
  return (
    <div className="pb-q-grid">
      <div>
        {notice}
        {run.ending ? (
          <div className="pb-notice">
            <Ending run={run} />
          </div>
        ) : null}
        <div className="pb-field">
          <p className="pb-field__label">Acceptance examples</p>
          {x.acceptance.kind === "known" ? (
            <>
              <p className="pb-big">
                {x.acceptance.value.passing}
                <small> of {x.acceptance.value.total} pass</small>
              </p>
              <span className="pb-people-dots">
                {Array.from({ length: x.acceptance.value.total }, (_, i) => (
                  <i
                    // biome-ignore lint/suspicious/noArrayIndexKey: one dot per example
                    key={i}
                    className={
                      x.acceptance.kind === "known" &&
                      i < x.acceptance.value.passing
                        ? "on"
                        : "bad"
                    }
                  />
                ))}
              </span>
            </>
          ) : validation !== null ? (
            (() => {
              const v = validationSummary(run, validation);
              return (
                <>
                  <p className="pb-field__value">
                    <StateText
                      tone={
                        v.tone === "green"
                          ? "done"
                          : v.tone === "red"
                            ? "waiting"
                            : v.tone === "blue"
                              ? "running"
                              : "none"
                      }
                    >
                      {v.text}
                    </StateText>
                  </p>
                  <p className="pb-small pb-faint">
                    Per-example results unavailable ·{" "}
                    <Link
                      className="pb-link"
                      to={{
                        screen: "question",
                        id: data.artifact?.id ?? "",
                        question: cell.question,
                        tab: "engineering",
                      }}
                    >
                      view attempts and PRs
                    </Link>
                  </p>
                </>
              );
            })()
          ) : (
            <p className="pb-small pb-faint">Per-example results unavailable</p>
          )}
        </div>
        <h2 className="acme-h2">Steps</h2>
        <RunSteps run={run} />
        <h2 className="acme-h2">Attempts</h2>
        <Timeline run={run} now={now()} />
      </div>
      <aside className="pb-aside">
        <Side run={run} />
      </aside>
    </div>
  );
}

function OrchestratorBody({
  data,
  cell,
  tab,
}: {
  data: HypothesisData;
  cell: Cell;
  tab: Tab;
}) {
  const { playbook } = useStudio();
  const x = data.extras;
  const run = data.runs.at(-1);
  if (tab === "engineering")
    return (
      <>
        <Service extras={x} config={playbook} data={data} />
        {cell.question === "how-it-ships" && !data.artifact?.launches?.length
          ? sec("Where it is", <Environment extras={x} />)
          : null}
        {cell.question === "how-it-ships" && run
          ? sec(
              "What was merged",
              <Pulls run={run} extras={x} checks={false} />,
            )
          : null}
        {sec("Service health", <Metrics extras={x} />)}
        {cell.question === "what-people-do"
          ? sec("Where it is", <Environment extras={x} />)
          : null}
      </>
    );
  if (cell.question === "how-it-ships")
    return (
      <div className="pb-q-grid">
        <Known value={x.rollout} label="Rollout">
          {(r) => (
            <div className="pb-field">
              <p className="pb-field__label">Audience</p>
              <p className="pb-field__value">{r.audience ?? "—"}</p>
              <div style={{ marginTop: 14 }}>
                <Steps steps={r.steps} />
              </div>
            </div>
          )}
        </Known>
      </div>
    );
  return (
    <Known value={x.signal} label="Production signal">
      {(s) => (
        <div className="pb-field pb-signal" style={{ marginTop: 30 }}>
          <p className="pb-field__label">{s.metric}</p>
          <p className="pb-big">
            {s.series.filter((v) => v !== null).at(-1) ?? "—"}
            {s.unit}{" "}
            <small>
              goal {s.goal}
              {s.unit} · before {s.before}
              {s.unit}
            </small>
          </p>
          <SignalChart signal={s} />
          {s.decides ? <p className="pb-small pb-muted">{s.decides}</p> : null}
          {s.guardrail ? (
            <div style={{ marginTop: 14 }}>
              <Guardrail g={s.guardrail} />
            </div>
          ) : null}
        </div>
      )}
    </Known>
  );
}

export function QuestionView({
  data,
  cell,
  tab,
}: {
  data: HypothesisData;
  cell: Cell;
  tab: Tab;
}) {
  const src = cell.source;
  const run =
    src?.kind === "execution"
      ? data.runs.find((r) => r.id === src.run)
      : undefined;
  const engineering =
    (src?.kind === "execution" || src?.kind === "orchestrator") &&
    (cell.state !== "missing" || cell.question === "how-it-ships");
  const effective: Tab = engineering ? tab : "product";
  return (
    <div
      className={`pb-page${effective === "engineering" ? " pb-page--dev" : ""}`}
    >
      <Head data={data} cell={cell} tab={effective} engineering={engineering} />
      {cell.question === "how-it-ships" && data.refusal ? (
        <LaunchReadState artifact={data.artifact} error={data.refusal} />
      ) : cell.question === "how-it-ships" &&
        data.artifact?.launches?.length &&
        cell.state !== "locked" &&
        cell.state !== "stopped" ? (
        <>
          <section className="pb-section">
            <h2 className="pb-h2">Launches</h2>
            <LaunchLinks artifact={data.artifact} />
          </section>
          {effective === "engineering" ? (
            <OrchestratorBody data={data} cell={cell} tab={effective} />
          ) : null}
        </>
      ) : cell.state === "locked" ||
        cell.state === "missing" ||
        cell.state === "stopped" ? (
        <div
          className={`pb-cell pb-cell--${cell.state}`}
          style={{ marginTop: 26, minHeight: 0 }}
        >
          <span className="pb-cell__a">
            {cell.note === emptyLaunches
              ? emptyLaunches
              : cell.state === "missing"
                ? "No data"
                : cell.state === "stopped"
                  ? "Not built"
                  : "Not yet"}
          </span>
          {cell.note && cell.note !== emptyLaunches ? (
            <span className="pb-cell__lock">{cell.note}</span>
          ) : null}
          <span className="pb-cell__foot">
            <span>Who decides: {questions[cell.question].decides}</span>
          </span>
        </div>
      ) : run ? (
        <>
          <ExecutionRestart data={data} run={run.id} />
          <ExecutionResolution
            key={`${run.artifact}/${run.id}`}
            data={data}
            run={run}
          />
          <ExecutionBody data={data} cell={cell} tab={effective} run={run} />
        </>
      ) : src?.kind === "orchestrator" ? (
        <OrchestratorBody data={data} cell={cell} tab={effective} />
      ) : null}
    </div>
  );
}

export function QuestionScreen({
  id,
  question,
  tab,
}: {
  id: string;
  question: keyof typeof questions;
  tab: Tab;
}) {
  const data = useHypothesis(id);
  const cell =
    data.matrix?.rows
      .flatMap((r) => r.cells)
      .find((c) => c.question === question) ?? null;
  if (cell?.source?.kind === "step")
    return (
      <StepScreen
        key={`${cell.source.flowRun}/${cell.source.step}`}
        flowRun={cell.source.flowRun}
        step={cell.source.step}
      />
    );
  return (
    <Shell
      crumbs={[
        { label: "Hypotheses", route: { screen: "hypotheses", state: null } },
        {
          label: data.title || "Hypothesis",
          route: { screen: "hypothesis", id },
        },
        { label: questions[question].text },
      ]}
      active="hypotheses"
    >
      {cell === null && question === "how-it-ships" ? (
        <LaunchReadState artifact={data.artifact} error={data.refusal} />
      ) : cell === null ? (
        <p className="pb-page pb-muted">{data.refusal ?? "Loading…"}</p>
      ) : (
        <QuestionView data={data} cell={cell} tab={tab} />
      )}
    </Shell>
  );
}

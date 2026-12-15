// The lists around the playbook: the whole queue of what waits for me,
// Learnings (the history of closed hypotheses), quick fixes, and
// Settings (the playbook's sources and the workspace's flows).

import { useState } from "react";
import { isApiRefusal } from "../../../domain/api.ts";
import { rolloutWaitTitle } from "../../../domain/artifact-events.ts";
import { reasons } from "../../../domain/extras.ts";
import {
  type ClosedOutcome,
  closedAt,
  isClosed,
  outcomeOf,
  slug,
} from "../../../domain/hypotheses.ts";
import {
  isExecutionSource,
  isFix,
  originOf,
  outcomeWord,
  questionOrder,
  questions,
  runOf,
} from "../../../domain/playbook.ts";
import { refusalText } from "../../../domain/refusal.ts";
import { formatRoute } from "../../../domain/route.ts";
import { roleLabel } from "../../../domain/words.ts";
import {
  approvalWaitLabel,
  awaitingApproval,
  rolloutWaitOf,
} from "../../../executions/model.ts";
import { type InboxData, useBoard, useDashboard } from "../hypothesis-data.ts";
import { Button } from "../kit/elements.tsx";
import { Link, StateText } from "../pb.tsx";
import { Shell } from "../shell.tsx";
import { startFlow } from "../start.ts";
import { useStudio } from "../studio.tsx";
import { InboxEmpty, InboxNotice, inboxCount, PendingRow } from "./Inbox.tsx";

export function QueueView({
  inbox,
  kind,
  now,
}: {
  inbox: InboxData;
  kind: string | null;
  now: number;
}) {
  const groups =
    inbox.groups?.filter((g) => kind === null || slug(g.kind) === kind) ?? null;
  return (
    <div className="pb-page pb-page--narrow">
      <Link className="pb-back" to={{ screen: "home" }}>
        ← Home
      </Link>
      <h1 className="pb-title">Needs me</h1>
      <p className="pb-lead">
        Items blocking the most people come first, then the oldest.
      </p>
      <InboxNotice inbox={inbox} />
      {kind ? (
        <p className="pb-small" style={{ marginTop: 12 }}>
          <Link className="pb-link" to={{ screen: "queue", kind: null }}>
            Show all kinds
          </Link>
        </p>
      ) : null}
      <div className="pb-groups pb-section" style={{ marginTop: 28 }}>
        {!groups?.length ? <InboxEmpty inbox={inbox} /> : null}
        {groups?.map((g) => (
          <div key={g.kind}>
            <div className="pb-group__head">
              <h3>
                {g.kind}
                <span className="pb-count">
                  {inboxCount(g.items.length, inbox)}
                </span>
              </h3>
            </div>
            <div className="pb-list">
              {g.items.map((i) => (
                <PendingRow
                  key={formatRoute(i.route)}
                  item={i}
                  now={now}
                  showStatus
                />
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

export function QueueScreen({ kind }: { kind: string | null }) {
  const { now } = useStudio();
  const { inbox } = useDashboard(false);
  return (
    <Shell
      crumbs={[
        { label: "Home", route: { screen: "home" } },
        { label: "Needs me" },
      ]}
      active="home"
    >
      <QueueView inbox={inbox} kind={kind} now={now()} />
    </Shell>
  );
}

const outcomes: readonly ClosedOutcome[] = [
  "confirmed",
  "refuted",
  "inconclusive",
  "stopped",
];

export function LearningsScreen({
  outcome,
  month,
}: {
  outcome: string | null;
  month: string | null;
}) {
  const { playbook, extras } = useStudio();
  const data = useBoard();
  const closed = (data.summaries ?? [])
    .filter((s) => isClosed(s.state))
    .map((s) => ({
      s,
      at: closedAt(playbook, s.artifact, s.state),
      outcome: outcomeOf(s, extras.forArtifact(s.artifact.id)),
    }))
    .toSorted((a, b) => Date.parse(b.at ?? "") - Date.parse(a.at ?? ""));
  const unknown = closed.some((c) => c.outcome === null);
  const months = [
    ...new Set(
      closed
        .map((c) => c.at?.slice(0, 7))
        .filter((m): m is string => Boolean(m)),
    ),
  ];
  const list = closed.filter(
    (c) =>
      (outcome === null || c.outcome === outcome) &&
      (month === null || c.at?.startsWith(month)),
  );
  const count = (o: ClosedOutcome) =>
    closed.filter((c) => c.outcome === o).length;
  const monthName = (m: string) =>
    new Date(`${m}-15T12:00:00Z`).toLocaleDateString("en-US", {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    });
  const word = (o: ClosedOutcome) => outcomeWord[o];
  return (
    <Shell crumbs={[{ label: "Learnings" }]} active="learnings">
      <div className="pb-page">
        <h1 className="pb-title">Learnings</h1>
        <p className="pb-lead">
          History of learned and stopped hypotheses. Each can lead to the next
          hypothesis.
        </p>
        <div className="pb-chips">
          <span>Outcome</span>
          <Link
            className="pb-chip"
            to={{ screen: "learnings", outcome: null, month }}
            current={outcome === null}
          >
            All · {closed.length}
          </Link>
          {outcomes.map((o) =>
            unknown ? (
              <span key={o} className="pb-chip" aria-disabled="true">
                {word(o)} · —
              </span>
            ) : (
              <Link
                key={o}
                className="pb-chip"
                to={{ screen: "learnings", outcome: o, month }}
                current={outcome === o}
              >
                {word(o)} · {count(o)}
              </Link>
            ),
          )}
        </div>
        {unknown ? (
          <p className="pb-small pb-faint" style={{ marginTop: 6 }}>
            Outcome by category: no data. {reasons.outcome}
          </p>
        ) : null}
        <div className="pb-chips">
          <span>Month</span>
          <Link
            className="pb-chip"
            to={{ screen: "learnings", outcome, month: null }}
            current={month === null}
          >
            All
          </Link>
          {months.map((m) => (
            <Link
              key={m}
              className="pb-chip"
              to={{ screen: "learnings", outcome, month: m }}
              current={month === m}
            >
              {monthName(m)}
            </Link>
          ))}
        </div>
        <div className="pb-list pb-section" style={{ marginTop: 24 }}>
          {data.summaries === null ? (
            <p className="pb-row pb-muted">Loading…</p>
          ) : null}
          {data.summaries !== null && list.length === 0 ? (
            <p className="pb-row pb-muted">
              No closed hypotheses match these filters.
            </p>
          ) : null}
          {list.map(({ s, at, outcome: o }) => (
            <Link
              key={s.artifact.id}
              className="pb-row"
              to={{ screen: "hypothesis", id: s.artifact.id }}
            >
              <span className="pb-row__title">{s.title}</span>
              <span className="pb-row__side">
                {o ? (
                  <span className={`pb-verdict pb-verdict--${o}`}>
                    {outcomeWord[o]}
                  </span>
                ) : (
                  <span className="pb-small pb-faint">outcome: no data</span>
                )}
                <span className="pb-small pb-faint">
                  {at
                    ? new Date(at)
                        .toLocaleDateString("en-US", {
                          day: "numeric",
                          month: "short",
                        })
                        .replace(".", "")
                    : ""}
                </span>
              </span>
            </Link>
          ))}
        </div>
      </div>
    </Shell>
  );
}

export function FixesScreen() {
  const { cycle, playbook, api, session, go } = useStudio();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const fixes = (cycle.artifacts ?? []).filter((a) => isFix(playbook, a));
  const board = useBoard();
  const execOf = (id: string) =>
    board.runs.filter((r) => r.artifact === id).at(-1) ?? null;
  return (
    <Shell crumbs={[{ label: "Fixes" }]} active="fixes">
      <div className="pb-page pb-page--narrow">
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "end",
            gap: 20,
            flexWrap: "wrap",
          }}
        >
          <div>
            <h1 className="pb-title">Fixes</h1>
            <p className="pb-lead">
              For small, known changes that require engineering approval.
            </p>
          </div>
          <Button
            disabled={busy}
            onClick={() => {
              setBusy(true);
              void startFlow(api, session.token, playbook.roles.fix, null).then(
                (answer) => {
                  setBusy(false);
                  if (isApiRefusal(answer)) setError(refusalText(answer));
                  else go(answer);
                },
              );
            }}
          >
            Quick fix
          </Button>
        </div>
        {error ? <p className="pb-notice pb-muted">{error}</p> : null}
        <div className="pb-list pb-section" style={{ marginTop: 32 }}>
          {cycle.artifacts === null ? (
            <p className="pb-row pb-muted">Loading…</p>
          ) : null}
          {cycle.artifacts !== null && fixes.length === 0 ? (
            <p className="pb-row pb-muted">No fixes yet.</p>
          ) : null}
          {fixes.map((a) => {
            const run = runOf(a, playbook.roles.fix);
            const step =
              run?.steps.find(
                (s) => s.state !== "finished" && s.state !== "waiting",
              ) ?? null;
            // The fix is done only once its execution merged: an approved plan is not code.
            const exec = execOf(a.id);
            const hold = rolloutWaitOf(
              exec ?? undefined,
              a.executionRuns?.find(({ id }) => id === exec?.id),
            );
            const done =
              run?.state === "finished" && exec?.state === "finished";
            const after =
              run?.state !== "finished"
                ? null
                : exec === null
                  ? "Plan approved; the execution has not started"
                  : exec.state === "running"
                    ? hold
                      ? rolloutWaitTitle(hold)
                      : awaitingApproval(exec)
                        ? approvalWaitLabel
                        : "Execution running"
                    : exec.state === "finished"
                      ? null
                      : exec.state === "resolved"
                        ? "Execution resolved"
                        : "Stopped execution";
            return (
              <Link
                key={a.id}
                className="pb-row"
                to={
                  run && step
                    ? { screen: "step", flowRun: run.id, step: step.id }
                    : run
                      ? {
                          screen: "step",
                          flowRun: run.id,
                          step: run.steps.at(-1)?.id ?? "",
                        }
                      : { screen: "fixes" }
                }
              >
                <span>
                  <span className="pb-row__title">{cycle.title(a)}</span>
                  <span className="pb-steps">
                    {(run?.steps ?? []).map((s) => (
                      <span
                        key={s.id}
                        className={
                          s.state === "finished"
                            ? "is-done"
                            : s.state === "waiting"
                              ? undefined
                              : "is-now"
                        }
                      >
                        {s.name}
                      </span>
                    ))}
                  </span>
                </span>
                <span className="pb-row__side">
                  <StateText
                    tone={
                      done
                        ? "done"
                        : step?.state === "writing" ||
                            (after !== null && after !== "Stopped execution")
                          ? "running"
                          : "waiting"
                    }
                  >
                    {done
                      ? "Merged"
                      : after !== null
                        ? after
                        : step?.state === "writing"
                          ? "AI is writing"
                          : step
                            ? step.name
                            : "—"}
                  </StateText>
                </span>
              </Link>
            );
          })}
        </div>
      </div>
    </Shell>
  );
}

export function ConfigScreen() {
  const { cycle, playbook, extras } = useStudio();
  const flows = cycle.flows?.flows ?? [];
  return (
    <Shell crumbs={[{ label: "Settings" }]} active="settings">
      <div className="pb-page">
        <p className="pb-eyebrow">Settings</p>
        <h1 className="pb-title">Flows and questions</h1>
        <p className="pb-lead">
          Flows come from the workspace. The playbook.json file maps each
          question to its source.
        </p>
        {extras.volume ? (
          <div
            className="pb-tile pb-section"
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 16,
              flexWrap: "wrap",
              marginTop: 28,
            }}
          >
            <span>
              <b style={{ color: "var(--cz-ink)" }}>High volume</b>
              <br />
              <span className="pb-small pb-muted">
                Simulates about 40 hypotheses, 10 pending items, and 15 closed
                hypotheses. This setting is saved in this browser.
              </span>
            </span>
            <Button variant="secondary" onClick={extras.volume.toggle}>
              {extras.volume.on ? "Turn off" : "Turn on"}
            </Button>
          </div>
        ) : null}
        <section className="pb-section">
          <h2 className="pb-h2">Where each answer comes from</h2>
          <table className="pb-table">
            <thead>
              <tr>
                <th>Question</th>
                <th>Source</th>
                <th>Opens</th>
              </tr>
            </thead>
            <tbody>
              {questionOrder.map((id) => (
                <tr key={id}>
                  <td>{questions[id].text}</td>
                  <td>
                    {(() => {
                      const s = playbook.squares[id];
                      return s ? originOf(s) : questions[id].origin;
                    })()}
                  </td>
                  <td>{questions[id].unlock}</td>
                </tr>
              ))}
              <tr>
                <td>Decision</td>
                <td>{originOf(playbook.decision)}</td>
                <td>After the evidence</td>
              </tr>
            </tbody>
          </table>
        </section>
        <section className="pb-section">
          <h2 className="pb-h2">Workspace flows</h2>
          <table className="pb-table">
            <thead>
              <tr>
                <th>Flow</th>
                <th>Steps and approval rule</th>
                <th>Depends on</th>
              </tr>
            </thead>
            <tbody>
              {flows.map((f) => (
                <tr key={f.id}>
                  <td>
                    {f.name} <code className="pb-code">{f.id}</code>
                  </td>
                  <td>
                    {f.steps
                      .map(
                        (s) =>
                          `${s.name} (${s.rule.minPeople} ${s.rule.minPeople === 1 ? "person" : "people"}${s.rule.roles.length ? `: ${s.rule.roles.map(roleLabel).join(", ")}` : ""})`,
                      )
                      .join(" → ")}
                  </td>
                  <td>{f.requires.length ? f.requires.join(", ") : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {Object.values(playbook.squares).some(
            (s) => s !== undefined && isExecutionSource(s),
          ) ? (
            <p className="pb-small pb-faint" style={{ marginTop: 10 }}>
              Orchestrator executions appear in each hypothesis’s activity.
            </p>
          ) : null}
        </section>
      </div>
    </Shell>
  );
}

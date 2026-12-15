import type { RolloutWait } from "../../../domain/api.ts";
import { rolloutWaitTitle } from "../../../domain/artifact-events.ts";
import { duration, moment, shortMoment } from "../../../domain/words.ts";
import {
  approvalWaitLabel,
  awaitingApproval,
  endingText,
  type RunView,
  returnsText,
  runTag,
  stepName,
  stepStateLabel,
  stepStateTone,
  timeline,
} from "../../../executions/model.ts";
import { FeedbackMessage } from "../kit/components.tsx";
import { Tag } from "../kit/elements.tsx";
import { useStudio } from "../studio.tsx";

const prName = (pr: RunView["pulls"][number]) =>
  `${pr.repository || pr.service} #${pr.number}`;

export function RolloutWaitNotice({ wait }: { wait: RolloutWait }) {
  return (
    <div className="pb-notice" role="status">
      <FeedbackMessage
        tone="warning"
        title={rolloutWaitTitle(wait)}
        text={wait.reason}
      />
    </div>
  );
}

/** The run waits for a person to approve its pull request: who acts, where, since when. */
export function ApprovalWait({ run, now }: { run: RunView; now: number }) {
  if (!awaitingApproval(run)) return null;
  const since = run.review?.since ?? null;
  const open = run.pulls.filter((p) => !p.merged);
  return (
    <div className="pb-notice pb-approval" role="status">
      <FeedbackMessage
        tone="warning"
        title={approvalWaitLabel}
        text={
          since
            ? `Waiting for ${now - Date.parse(since) < 60_000 ? "less than 1 min" : duration(now - Date.parse(since))}. No work is running. The merge resumes when the PR is approved.`
            : "No work is running. The merge resumes when the PR is approved."
        }
      />
      {open.length > 0 ? (
        <ul className="pb-approval__prs">
          {open.map((pr) => (
            <li key={`${pr.service}#${pr.number}`}>
              {/^https?:\/\//.test(pr.url) ? (
                <a href={pr.url} target="_blank" rel="noreferrer noopener">
                  {prName(pr)}
                </a>
              ) : (
                prName(pr)
              )}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export function Steps({ run }: { run: RunView }) {
  return (
    <ol className="acme-plan" aria-label="Execution steps">
      {run.steps.map((step, index) => {
        const state =
          run.state !== "running" && step.state === "running"
            ? null
            : step.state;
        const returns = returnsText(step);
        const waiting = state === "running" && awaitingApproval(run);
        return (
          <li
            key={step.id}
            className={`acme-plan__step acme-plan__step--${state ?? "waiting"}`}
          >
            <span className="acme-plan__index" aria-hidden="true">
              {index + 1}
            </span>
            <div className="acme-plan__body">
              <div className="acme-plan__head">
                <strong>{stepName(step.id)}</strong>
                <Tag
                  tone={
                    waiting
                      ? "amber"
                      : state === null
                        ? "neutral"
                        : stepStateTone[state]
                  }
                  label={
                    waiting
                      ? approvalWaitLabel
                      : state === null
                        ? "Interrupted"
                        : stepStateLabel[state]
                  }
                />
              </div>
              <span className="acme-plan__meta">
                {step.attempts.length === 1
                  ? "1 attempt"
                  : `${step.attempts.length} attempts`}
              </span>
              {returns ? (
                <span className="acme-plan__returns">{returns}</span>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export function Ending({ run }: { run: RunView }) {
  const ending = run.ending;
  const text = endingText(run);
  if (ending === null || text === null) return null;
  if (run.state === "resolved")
    return <FeedbackMessage tone="normal" title="Resolved" text={text} />;
  if (ending.kind === "finished")
    return (
      <FeedbackMessage
        tone="confirmed"
        title={`${runTag(run).label} · ${moment(ending.at)}`}
        text={text}
      />
    );
  return (
    <FeedbackMessage
      tone={
        ending.kind === "needs" || run.state === "stopped" ? "warning" : "error"
      }
      title={
        run.state === "stopped" &&
        (ending.kind === "partial-merge" || ending.kind === "merge-unknown")
          ? `Stopped · ${runTag(run).label}`
          : runTag(run).label
      }
      text={text}
    />
  );
}

export function Timeline({ run, now }: { run: RunView; now: number }) {
  const entries = timeline(run, now);
  if (entries.length === 0)
    return <p className="app-empty">No steps have started yet.</p>;
  return (
    <ol className="acme-timeline">
      {entries.map((e) => (
        <li key={e.key} className="acme-timeline__item">
          <span
            className={`acme-timeline__dot acme-timeline__dot--${e.tone}`}
            aria-hidden="true"
          />
          <div className="acme-timeline__body">
            <div className="acme-timeline__head">
              <strong>
                {e.stepName} · attempt {e.attemptNumber}
              </strong>
              <Tag tone={e.tone} label={e.result} />
            </div>
            <span className="acme-timeline__meta">
              {[e.cause || null, shortMoment(e.attempt.startedAt), e.took]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function Side({ run }: { run: RunView }) {
  const { playbook } = useStudio();
  return (
    <>
      <section className="acme-side">
        <span className="cz-kicker">Pull requests</span>
        {run.pulls.length === 0 ? (
          <p className="app-empty">None yet.</p>
        ) : (
          <ul className="acme-prs">
            {run.pulls.map((pr) => (
              <li key={`${pr.service}#${pr.number}`}>
                {/^https?:\/\//.test(pr.url) ? (
                  <a href={pr.url} target="_blank" rel="noreferrer noopener">
                    {prName(pr)}
                  </a>
                ) : (
                  <strong>{prName(pr)}</strong>
                )}
                <span className="acme-prs__tags">
                  <Tag
                    tone={pr.merged ? "green" : "blue"}
                    label={pr.merged ? "Merged" : "Open"}
                  />
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="acme-side">
        <span className="cz-kicker">Execution</span>
        <p className="acme-side__text">
          {run.execution
            ? `${playbook.executionNames[run.execution.id] ?? run.execution.name} · version ${run.execution.version}`
            : "—"}
        </p>
      </section>
    </>
  );
}

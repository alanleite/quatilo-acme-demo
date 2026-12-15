import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  type ApiRefusal,
  type Artifact,
  type ArtifactEvent,
  isApiRefusal,
  type LaunchChoice,
  type LaunchView,
  launchNoteLimit,
  unreachable,
} from "../../../domain/api.ts";
import {
  confirmsLaunchRequest,
  emptyLaunches,
  type LaunchConfirmation,
  launchActionLabel,
  launchDecisionActivity,
  launchLabel,
  launchStageLabel,
  offeredLaunchActions,
  prepareLaunchConfirmation,
  unavailableLaunches,
  validLaunchNote,
} from "../../../domain/launch.ts";
import {
  type LaunchHistory,
  launchHistory,
  relativeDifference,
} from "../../../domain/launch-history.ts";
import { refusalText } from "../../../domain/refusal.ts";
import { count, moment } from "../../../domain/words.ts";
import { useArtifactActivity } from "../activity-hook.ts";
import { useFollow } from "../follow-hook.ts";
import { Button } from "../kit/elements.tsx";
import { Link, StateText } from "../pb.tsx";
import { Shell } from "../shell.tsx";
import { useStudio } from "../studio.tsx";
import { executionOperations } from "./execution-operation.ts";
import {
  ComparisonBars,
  GuardrailCharts,
  ProductMetricChart,
} from "./LaunchCharts.tsx";
import { useLoad } from "./load.ts";

export function LaunchLinks({ artifact }: { artifact: Artifact }) {
  if (!artifact.launches?.length)
    return <span className="pb-small pb-muted">{emptyLaunches}</span>;
  return (
    <ul className="pb-launch-links">
      {artifact.launches.map((launch) => (
        <li key={launch.launch}>
          <Link
            className="pb-link"
            to={{ screen: "launch", id: artifact.id, launch: launch.launch }}
          >
            {launchLabel(launch.launch, launch.area)} ·{" "}
            {launchStageLabel(launch.stage)}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export function LaunchReadState({
  artifact,
  error,
}: {
  artifact: Artifact | null;
  error: string | null;
}) {
  if (error)
    return (
      <p className="pb-error" role="alert">
        {unavailableLaunches}. {error}
      </p>
    );
  return (
    <p className="pb-muted" role="status">
      {!artifact
        ? "Loading launch…"
        : artifact.launches?.length
          ? "Launch not found for this hypothesis."
          : emptyLaunches}
    </p>
  );
}

type Effect = LaunchView["effects"][number];
const effectLabels: Readonly<Record<Effect["effect"], string>> = {
  configure: "Experiment setup",
  target: "Exposure via flag",
  promote: "Flag promotion to 100%",
  disable: "Flag turned off",
  end: "Experiment ended",
  alert: "Alert sent",
};

const outcomeLabels: Readonly<Record<Effect["outcome"], string>> = {
  requested: "Pending",
  confirmed: "Confirmed",
  unknown: "Unknown",
  failed: "Failed",
};

const stageTones: Readonly<Record<string, "waiting" | "running" | "done">> = {
  queued: "waiting",
  starting: "running",
  observing: "running",
  held: "waiting",
  "awaiting-comparison": "waiting",
  promoting: "running",
  promoted: "done",
  protecting: "running",
  protected: "done",
} as const;

const date = (at: string | null, missing: string) =>
  at === null ? missing : <time dateTime={at}>{moment(at)}</time>;

export function LaunchStatus({ launch }: { launch: LaunchView }) {
  return (
    <section className="pb-section" aria-label="Stage and schedule">
      <StateText tone={stageTones[launch.stage] ?? "none"}>
        {launchStageLabel(launch.stage)}
      </StateText>
      {launch.reason && launch.reason !== launch.pending?.reason ? (
        <p className="pb-small">{launch.reason}</p>
      ) : null}
      <dl className="pb-launch-facts">
        <div>
          <dt>Area</dt>
          <dd>{launch.area ?? "Unavailable"}</dd>
        </div>
        <div>
          <dt>Service</dt>
          <dd>{launch.service ?? "Unavailable"}</dd>
        </div>
        <div>
          <dt>Environment</dt>
          <dd>{launch.environment ?? "Unavailable"}</dd>
        </div>
        <div>
          <dt>Exposure started</dt>
          <dd>{date(launch.exposedAt, "Not recorded")}</dd>
        </div>
        <div>
          <dt>Next check</dt>
          <dd>{date(launch.nextCheckAt, "Not scheduled")}</dd>
        </div>
        <div>
          <dt>Minimum window ends</dt>
          <dd>{date(launch.windowEnd, "Not recorded")}</dd>
        </div>
      </dl>
    </section>
  );
}

const comparisonProblems = {
  unavailable: "Verified data unavailable.",
  invalid: "The result does not meet the comparison requirements.",
  stale: "The observation is out of date.",
} as const;

const noHistory: LaunchHistory = {
  protection: new Map(),
  stages: [],
  comparisons: [],
};

const relativeText = (control: number, difference: number) => {
  const relative = relativeDifference(control, difference);
  if (relative === null || difference === 0) return "";
  const percent = Math.round(Math.abs(relative) * 1000) / 10;
  return ` (${relative > 0 ? "+" : "−"}${percent}% relative to A)`;
};

export function LaunchComparison({
  launch,
  history = noHistory,
}: {
  launch: LaunchView;
  history?: LaunchHistory;
}) {
  const { comparison } = launch;
  return (
    <section className="pb-section">
      <h2 className="pb-h2">A/B comparison</h2>
      {comparison ? (
        <>
          <dl className="pb-launch-facts">
            <div>
              <dt>Experiment</dt>
              <dd>{comparison.experiment}</dd>
            </div>
            <div>
              <dt>Metric</dt>
              <dd>{comparison.metric}</dd>
            </div>
            <div>
              <dt>Comparison window</dt>
              <dd>
                <time dateTime={comparison.windowStart}>
                  {moment(comparison.windowStart)}
                </time>
                {" to "}
                {date(comparison.windowEnd, "Not recorded")}
              </dd>
            </div>
            {comparison.status === "ready" ? (
              <div>
                <dt>Observed at</dt>
                <dd>{date(comparison.observedAt, "Not recorded")}</dd>
              </div>
            ) : null}
          </dl>
          {comparison.status === "ready" ? (
            <>
              <ProductMetricChart
                metric={comparison.metric}
                comparisons={history.comparisons}
                launch={launch}
                marks={history.stages}
              />
              <ComparisonBars comparison={comparison} />
              <dl className="pb-launch-facts pb-launch-groups">
                {comparison.groups.map(
                  ({ variant, value, sampleCount }, index) => (
                    <div key={variant}>
                      <dt>{index === 0 ? "A · Control" : "B · Treatment"}</dt>
                      <dd>
                        <strong>{variant}</strong>
                        <div>Value: {value}</div>
                        <div>{count(sampleCount, "sample", "samples")}</div>
                      </dd>
                    </div>
                  ),
                )}
              </dl>
              <p>
                Difference B − A:{" "}
                <strong>
                  {comparison.difference > 0 ? "+" : ""}
                  {comparison.difference}
                </strong>
                {relativeText(
                  comparison.groups[0].value,
                  comparison.difference,
                )}
              </p>
            </>
          ) : (
            <p>
              Comparison unavailable. {comparisonProblems[comparison.reason]}
            </p>
          )}
          <dl className="pb-launch-facts">
            <div>
              <dt>Approved criterion</dt>
              <dd>{comparison.criteria}</dd>
            </div>
          </dl>
        </>
      ) : (
        <p className="pb-muted">No comparison recorded.</p>
      )}
    </section>
  );
}

export function GuardrailEvidence({
  launch,
  history = noHistory,
}: {
  launch: LaunchView;
  history?: LaunchHistory;
}) {
  return (
    <section className="pb-section">
      <h2 className="pb-h2">Guardrail evidence</h2>
      <GuardrailCharts launch={launch} history={history} />
      {launch.readings.length > 0 && history.protection.size > 0 ? (
        <h3 className="pb-h3">Latest check</h3>
      ) : null}
      {launch.readings.length === 0 ? (
        <p className="pb-muted">No readings recorded.</p>
      ) : (
        <ul className="pb-launch-evidence">
          {launch.readings.map((reading) => (
            <li key={JSON.stringify([reading.metric, reading.variant])}>
              <strong>{reading.metric}</strong> · {reading.variant ?? "Service"}
              <div>
                {reading.value ?? "Reading unavailable"}
                {reading.problem ? ` · ${reading.problem}` : ""}
              </div>
              <div className="pb-small pb-muted">
                {reading.sampleCount === null
                  ? "Sample unavailable"
                  : count(reading.sampleCount, "sample", "samples")}
                {" · minimum "}
                {reading.minimumSample}
                {" · limit "}
                {reading.limit}
                {reading.worseWhen === "higher" ? " (above)" : " (below)"}
                {reading.anomalyRules.length
                  ? ` · rules: ${reading.anomalyRules.join(", ")}`
                  : ""}
                {" · "}
                {date(reading.observedAt, "Time unavailable")}
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function LaunchEffects({ launch }: { launch: LaunchView }) {
  const effects = launch.effects.filter(({ effect }) =>
    Object.hasOwn(effectLabels, effect),
  );
  const promotionOutstanding = effects.some(
    ({ effect, outcome }) =>
      effect === "promote" &&
      (outcome === "requested" || outcome === "unknown"),
  );
  const flagOff = effects.some(
    ({ effect, outcome }) => effect === "disable" && outcome === "confirmed",
  );
  return (
    <section className="pb-section">
      <h2 className="pb-h2">Guardrail and exposure effects</h2>
      {effects.length === 0 ? (
        <p className="pb-muted">No effects recorded.</p>
      ) : (
        <ul className="pb-launch-evidence">
          {effects.map(({ effect, outcome }) => (
            <li key={effect}>
              {effectLabels[effect]}:{" "}
              <strong>
                {effect === "promote" && outcome === "unknown"
                  ? "Confirmation uncertain"
                  : outcomeLabels[outcome]}
              </strong>
            </li>
          ))}
        </ul>
      )}
      {launch.stage === "protecting" && promotionOutstanding && !flagOff ? (
        <p className="pb-small pb-muted">
          Turning off the flag is waiting for confirmation of the earlier
          promotion.
        </p>
      ) : null}
      {launch.stage === "protecting" || launch.stage === "protected" ? (
        <p className="pb-small pb-muted">
          Protection does not roll back the deployment.
        </p>
      ) : null}
      {launch.stage === "promoting" || launch.stage === "promoted" ? (
        <p className="pb-small pb-muted">
          Promotion does not roll back the deployment.
        </p>
      ) : null}
    </section>
  );
}

export function LaunchProtection({
  launch,
  history = noHistory,
}: {
  launch: LaunchView;
  history?: LaunchHistory;
}) {
  return (
    <>
      <GuardrailEvidence launch={launch} history={history} />
      <LaunchEffects launch={launch} />
    </>
  );
}

type Submission =
  | Readonly<{ status: "sending" }>
  | Readonly<{
      request: string;
      status: "registered";
      since: string;
      action: LaunchChoice;
      previousRejection: string | null;
    }>
  | Readonly<{
      status: "refresh";
      before: Artifact;
      text: string;
    }>;

const decisionOperation = executionOperations<Submission>();

const decisionRefusal = (refusal: ApiRefusal) => {
  if (refusal.status === 0 || refusal.status >= 500)
    return "Could not confirm the request. Check Studio before trying again.";
  if (refusal.status === 403)
    return "You do not have permission to make decisions for this launch.";
  if (refusal.status === 409 && refusal.code !== "artifact-archived")
    return "The request changed or is already in progress. Check the current pending item.";
  return refusalText(refusal);
};

export function LaunchDecision({
  artifact,
  launch,
  events,
  reload,
  readFailed,
}: {
  artifact: Artifact;
  launch: LaunchView;
  events: readonly ArtifactEvent[];
  reload: () => Promise<void>;
  readFailed: boolean;
}) {
  const { api, session } = useStudio();
  const noteId = useId();
  const operation = decisionOperation(
    session,
    JSON.stringify([artifact.id, launch.launch]),
  );
  const submission = useSyncExternalStore(
    operation.subscribe,
    operation.read,
    operation.read,
  );
  const [confirmation, setConfirmation] = useState<LaunchConfirmation | null>(
    null,
  );
  const [note, setNote] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const latest = useRef(artifact);
  latest.current = artifact;
  const { pending } = launch;
  const actions = readFailed ? [] : offeredLaunchActions(artifact, launch);
  const { asked, answered } = launchDecisionActivity(events, launch.launch);
  const matchesDecision = pending
    ? pending.id === asked?.request
    : answered?.accepted === true;
  const verdict = matchesDecision ? answered : undefined;
  const projectedRejection = pending === null ? null : launch.decisionRejection;
  const registered = submission?.status === "registered" ? submission : null;
  const matchedRejection =
    registered !== null &&
    asked?.request === registered.request &&
    asked.person === session.username &&
    asked.action === registered.action &&
    BigInt(asked.position) > BigInt(registered.since) &&
    answered?.accepted === false;
  const currentRejection =
    projectedRejection !== null &&
    (projectedRejection !== registered?.previousRejection || matchedRejection);
  const observedRegistration =
    registered !== null &&
    (pending?.id !== registered.request ||
      launch.decisionPending ||
      currentRejection);
  const refreshed =
    submission?.status === "refresh" &&
    artifact !== submission.before &&
    !readFailed;
  useEffect(() => {
    if ((observedRegistration || refreshed) && operation.read() === submission)
      operation.set(null);
  }, [observedRegistration, refreshed, operation, submission]);

  const confirmationCurrent = confirmsLaunchRequest(
    artifact,
    launch,
    confirmation,
  );
  const ready = submission === null && !readFailed && confirmationCurrent;
  const noteValid =
    confirmation !== null && validLaunchNote(confirmation.action, note);
  useEffect(() => {
    if (
      submission === null &&
      !readFailed &&
      !confirmationCurrent &&
      confirmation !== null
    ) {
      setConfirmation(null);
      setNote("");
      if (confirmation.action === "promote")
        setMessage("The confirmation expired. Check the current request.");
    }
  }, [submission, readFailed, confirmationCurrent, confirmation]);

  async function submit() {
    if (
      !ready ||
      confirmation === null ||
      !noteValid ||
      operation.read() !== null
    )
      return;
    const { request, action } = confirmation;
    const since = events.at(-1)?.position ?? "0";
    operation.set({ status: "sending" });
    setMessage(null);
    const answer = await api
      .decideLaunch(
        session.token,
        artifact.id,
        launch.launch,
        request,
        action,
        note === "" ? undefined : note,
      )
      .catch(() => unreachable());
    if (isApiRefusal(answer)) {
      const text = decisionRefusal(answer);
      setMessage(text);
      operation.set({
        status: "refresh",
        before: latest.current,
        text,
      });
    } else {
      setConfirmation(null);
      setNote("");
      operation.set({
        request,
        status: "registered",
        since,
        action,
        previousRejection: projectedRejection,
      });
    }
    await reload();
  }

  if (pending === null && !submission && !message && !verdict) return null;
  const refusalReason =
    projectedRejection ?? (verdict?.accepted === false ? verdict.reason : null);
  const showVerdict = submission === null && !launch.decisionPending;
  return (
    <section className="pb-section">
      <h2 className="pb-h2">Launch decision</h2>
      {pending ? <p>{pending.reason}</p> : null}
      {message || submission?.status === "refresh" ? (
        <p className="pb-small" role="status">
          {message ??
            (submission?.status === "refresh" ? submission.text : null)}
        </p>
      ) : null}
      {submission?.status === "sending" ? (
        <p role="status">Sending request…</p>
      ) : null}
      {launch.decisionPending || submission?.status === "registered" ? (
        <p role="status">Request recorded. Waiting for the Orchestrator.</p>
      ) : null}
      {showVerdict &&
      (verdict?.accepted === false || projectedRejection !== null) ? (
        <p role="status">
          Decision refused
          {typeof refusalReason === "string" ? `: ${refusalReason}` : "."}
        </p>
      ) : showVerdict && verdict?.accepted === true ? (
        <p role="status">The Orchestrator accepted the last decision.</p>
      ) : null}
      {pending && actions.length === 0 && !launch.decisionPending ? (
        <p className="pb-small pb-muted">No actions currently available.</p>
      ) : null}
      {ready && confirmation !== null ? (
        <form
          className="pb-restart__form"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <strong>{launchActionLabel[confirmation.action]}</strong>
          <label htmlFor={noteId}>
            {confirmation.action === "promote"
              ? "Required note"
              : "Optional note"}{" "}
            (up to 10,000 characters)
          </label>
          <textarea
            id={noteId}
            className="cz-textarea"
            required={confirmation.action === "promote"}
            maxLength={launchNoteLimit}
            value={note}
            onChange={(event) => setNote(event.currentTarget.value)}
          />
          <div className="pb-titleform__actions">
            <Button type="submit" disabled={!noteValid}>
              Confirm request
            </Button>
            <Button variant="secondary" onClick={() => setConfirmation(null)}>
              Cancel
            </Button>
          </div>
        </form>
      ) : submission === null ? (
        <div className="pb-titleform__actions">
          {actions.map((action) => (
            <Button
              key={action}
              variant="secondary"
              onClick={() => {
                setNote("");
                setMessage(null);
                setConfirmation(prepareLaunchConfirmation(launch, action));
              }}
            >
              {launchActionLabel[action]}
            </Button>
          ))}
        </div>
      ) : null}
    </section>
  );
}

export function LaunchScreen({ id, launch }: { id: string; launch: string }) {
  const { api, session, cycle } = useStudio();
  const { data, refusal, reload } = useLoad(
    () => api.artifact(session.token, id),
    id,
  );
  useFollow(id, reload);
  const view = data?.launches?.find((item) => item.launch === launch);
  const { state, status } = useArtifactActivity(view ? id : null);
  const history = launchHistory(state.events, launch);
  const hypothesis = { screen: "hypothesis", id } as const;
  const question = {
    screen: "question",
    id,
    question: "how-it-ships",
    tab: "product",
  } as const;
  const title = data ? cycle.title(data) : "Hypothesis";
  return (
    <Shell
      active="hypotheses"
      crumbs={[
        { label: "Hypotheses", route: { screen: "hypotheses", state: null } },
        { label: title, route: hypothesis },
        { label: "How does it ship?", route: question },
        { label: "Launch" },
      ]}
    >
      <div className="pb-page pb-page--narrow pb-launch">
        <Link className="pb-back" to={question}>
          ← How does it ship?
        </Link>
        <p className="pb-eyebrow">Launch · automatic</p>
        <div className="pb-launch-head">
          <h1 className="pb-title">{launchLabel(launch, view?.area)}</h1>
          <Button variant="secondary" onClick={() => void reload()}>
            Refresh launch
          </Button>
        </div>
        {refusal || !view ? (
          <LaunchReadState
            artifact={data}
            error={refusal ? refusalText(refusal) : null}
          />
        ) : null}
        {data && view ? (
          <>
            <LaunchStatus launch={view} />
            <GuardrailEvidence launch={view} history={history} />
            <LaunchComparison launch={view} history={history} />
            {data.archived ? (
              <p className="pb-small pb-muted">
                Archived hypothesis · read-only
              </p>
            ) : null}
            <LaunchDecision
              artifact={data}
              launch={view}
              events={state.events}
              reload={reload}
              readFailed={refusal !== null}
            />
            {status && status !== "Loading…" ? (
              <p className="pb-small pb-muted">{status}</p>
            ) : null}
            <LaunchEffects launch={view} />
          </>
        ) : null}
      </div>
    </Shell>
  );
}

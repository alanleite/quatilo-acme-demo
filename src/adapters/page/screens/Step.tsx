// A step: its fields from the version's own structure, the person's inputs,
// comments, the rule's progress with the reactions, the history, and the
// round's state. Every action goes to Studio, which decides it again.
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import type {
  ApiRefusal,
  Artifact,
  CommentAnchor,
  FlowRun,
  ReactionKind,
  Step,
} from "../../../domain/api.ts";
import { apiRefusal, isApiRefusal, unreachable } from "../../../domain/api.ts";
import {
  flowRunOf,
  initials,
  moment,
  nextStep,
  stepNav,
} from "../../../domain/artifacts.ts";
import {
  type Composer,
  closedComposer,
  commentProblem,
} from "../../../domain/composer.ts";
import { type MeterView, meter } from "../../../domain/cycle.ts";
import {
  type Drafts,
  draftsOf,
  type FieldView,
  isUnsaved,
  parseInput,
  valueText,
} from "../../../domain/fields.ts";
import { mockupFile } from "../../../domain/mockup.ts";
import {
  type PlaybookConfig,
  questionOfStep,
  questions,
} from "../../../domain/playbook.ts";
import { refusalText } from "../../../domain/refusal.ts";
import type { Route } from "../../../domain/route.ts";
import {
  isPlanRefused,
  reactionPlan,
  type StepPage,
  stepPage,
} from "../../../domain/step-page.ts";
import { roleLabel } from "../../../domain/words.ts";
import {
  addedFieldChip,
  FieldBody,
  knownComponents,
  UnknownNote,
} from "../fields.tsx";
import { useFollow } from "../follow-hook.ts";
import { FeedbackMessage } from "../kit/components.tsx";
import { Button, Tag } from "../kit/elements.tsx";
import { PageHeader, ReviewLayout } from "../kit/layout.tsx";
import {
  DocBlock,
  PreviousCommentDraft,
  ReviewerRow,
  StepNav,
} from "../kit/review.tsx";
import { performReaction } from "../reaction.ts";
import { type Crumb, Shell } from "../shell.tsx";
import type { StepEdit } from "../step-drafts.ts";
import { StepWriteBusy } from "../step-write-lock.ts";
import { useStudio } from "../studio.tsx";
import { Writing } from "../writing.tsx";
import { useLoad } from "./load.ts";
import { GenerationFiles, VersionFiles } from "./VersionFiles.tsx";

/** What the playbook adds to a step: the hypothesis's title, the question it answers, its origin and the meter. */
export type StepCycle = Readonly<{
  subtitle: string;
  meter: MeterView | null;
  /** Where the step is, in plain words: "Idea › Frame the bet (2 of 2)". */
  location: string;
  /** The square this step is, when it is one: one step, one square. */
  question: string | null;
}>;

/** Where a step is, in plain words, and the square it is. */
export function placeOf(
  playbook: PlaybookConfig,
  flow: string,
  step: string,
  page: Pick<StepPage, "flowName" | "title" | "position">,
): Pick<StepCycle, "location" | "question"> {
  const q = questionOfStep(playbook, flow, step);
  return {
    location: `${page.flowName} › ${page.title}${page.position ? ` (${page.position.index} of ${page.position.total})` : ""}`,
    question: q === null ? null : questions[q].text,
  };
}

export type StepHandlers = Readonly<{
  type: (field: FieldView, text: string) => void;
  leave: (field: FieldView) => void;
  /** Resolves true once Studio accepted the comment. */
  comment: (
    field: string,
    text: string,
    anchor?: CommentAnchor,
  ) => Promise<boolean>;
  readFile?: (version: number, path: string) => Promise<string | ApiRefusal>;
  downloadFile?: (version: number, path: string) => Promise<Blob | ApiRefusal>;
  react: (reaction: ReactionKind) => void;
  retry: () => void;
  go: (route: Route) => void;
}>;

const plural = (count: number, one: string, many: string) =>
  `${count} ${count === 1 ? one : many}`;

const headingId = (name: string) =>
  `field-${name.replace(/[^A-Za-z0-9_-]/g, "_")}`;

function FieldBlock({
  step,
  view,
  page,
  drafts,
  busy,
  on,
  composer,
  updateComposer,
}: {
  step: Step;
  view: FieldView;
  page: StepPage;
  drafts: Drafts;
  busy: boolean;
  on: StepHandlers;
  composer: Composer;
  updateComposer: (state: Composer) => void;
}) {
  const entries = page.comments[view.name] ?? [];
  const comments = entries.map((c) => ({
    id: c.id,
    author: c.person,
    text: c.text,
    meta: moment(c.at),
  }));
  const finished = page.banner?.kind === "finished";
  const { version } = page;
  const file =
    view.component === "mockup" && view.readOnly
      ? mockupFile(view.value, page.files)
      : undefined;
  const scope = JSON.stringify([
    step.flowRun,
    step.step.id,
    version,
    view.name,
    file?.path ?? null,
  ]);
  const readFile = on.readFile;
  const review =
    file && readFile && version !== null
      ? {
          scope,
          path: file.path,
          comments: entries,
          readFile: (path: string) => readFile(version, path),
        }
      : undefined;
  const approved = page.approvedInputs[view.name] ?? [];
  const kicker = view.readOnly
    ? ""
    : finished
      ? "Answers from approvers"
      : "Your answer";
  return (
    <DocBlock
      kicker={kicker}
      title={view.label}
      titleId={headingId(view.name)}
      {...(view.required && !view.readOnly && !page.archived
        ? { titleNote: "required" }
        : {})}
      chips={addedFieldChip(view)}
      comments={comments}
      comment={{
        scope,
        state: composer,
        update: updateComposer,
        disabled: busy,
        submit: page.canComment
          ? (text, anchor) => on.comment(view.name, text, anchor)
          : undefined,
      }}
      renderBody={
        finished && !view.readOnly
          ? undefined
          : (selection) => (
              <FieldBody
                view={view}
                editable={!view.readOnly && page.canEdit && !busy}
                draft={drafts[view.name]}
                labelledBy={headingId(view.name)}
                onType={(text) => on.type(view, text)}
                onLeave={() => on.leave(view)}
                review={review && { ...review, ...selection }}
              />
            )
      }
    >
      {finished && !view.readOnly ? (
        approved.length === 0 ? (
          <p className="app-empty">No one answered.</p>
        ) : (
          <ul className="app-inputs">
            {view.known ? null : (
              <li>
                <UnknownNote component={view.component} />
              </li>
            )}
            {approved.map((i) => (
              <li key={i.person}>
                <strong>{i.person}</strong>
                <p style={{ whiteSpace: "pre-wrap" }}>{valueText(i.value)}</p>
              </li>
            ))}
          </ul>
        )
      ) : null}
    </DocBlock>
  );
}

function Banner({ page, on }: { page: StepPage; on: StepHandlers }) {
  const banner = page.banner;
  if (banner === null) return null;
  switch (banner.kind) {
    case "writing":
      return <Writing banner={banner} />;
    case "waiting":
      return <FeedbackMessage title="Waiting" text={banner.text} />;
    case "finished":
      return (
        <FeedbackMessage
          tone="confirmed"
          title="Completed"
          text={`${banner.text} Approved by ${page.approvals.map((a) => a.person).join(", ") || "no one"}.`}
        />
      );
    case "failed":
      return (
        <FeedbackMessage
          tone="error"
          title="AI failed"
          text={`${banner.text}${banner.problems.length > 0 ? ` Last issue: ${banner.problems.join("; ")}` : ""}`}
          {...(banner.retry
            ? { action: { label: "Ask AI again", onClick: on.retry } }
            : {})}
        />
      );
  }
}

function RulePanel({
  page,
  step,
  busy,
  selectionBlocked,
  refreshSelection,
  on,
}: {
  page: StepPage;
  step: Step;
  busy: boolean;
  selectionBlocked: boolean;
  refreshSelection?: () => void;
  on: StepHandlers;
}) {
  const { rule } = page;
  const finished = page.banner?.kind === "finished";
  const rows = finished ? page.approvals : page.reactions;
  const missing = rule.roles.filter((r) => !r.met);
  const note =
    page.approve?.note ??
    page.requestRevision?.note ??
    page.reactionNote ??
    null;
  return (
    <section className="cz-reviewers" aria-label="Approval">
      <span className="cz-kicker">Approval</span>
      <div className="app-counter">
        <strong>
          {rule.counted} of {rule.minPeople}
        </strong>
        <span>
          {rule.minPeople === 1
            ? "minimum 1 person"
            : `minimum ${rule.minPeople} people`}
          {rule.met ? " · rule met" : ""}
        </span>
      </div>
      <div className="app-rule-meter" aria-hidden="true">
        {Array.from(
          { length: Math.max(rule.minPeople, rule.counted) },
          (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: one mark per place in the rule
            <i key={i} className={i < rule.counted ? "on" : undefined} />
          ),
        )}
      </div>
      {page.feedback ? (
        <div className="app-reaction" role="status">
          {page.feedback.mine ? <strong>{page.feedback.mine}</strong> : null}
          <span>{page.feedback.status}</span>
        </div>
      ) : null}
      <ul className="cz-reviewers__list">
        {rows.map((r) => (
          <ReviewerRow
            key={r.person}
            role={r.roles.map(roleLabel).join(", ") || "No role"}
            person={r.mine ? `${r.person} (you)` : r.person}
            avatar={{
              initials: initials(r.person),
              tone: r.mine ? "purple" : "blue",
            }}
            status={{
              text: `${r.label}${r.counts ? "" : " · does not count"}`,
              tone: !r.counts
                ? "neutral"
                : r.reaction === "approve"
                  ? "success"
                  : "warning",
            }}
          />
        ))}
        {finished
          ? null
          : missing.map((r) => (
              <ReviewerRow
                key={`missing-${r.role}`}
                role={roleLabel(r.role)}
                emptyLabel="Has not approved yet"
                status={{ text: "Waiting", tone: "neutral" }}
              />
            ))}
        {rows.length === 0 && missing.length === 0 ? (
          <li className="cz-reviewer">
            <span className="app-empty">No reactions yet.</span>
          </li>
        ) : null}
      </ul>
      {step.consideredFiles !== undefined ? (
        <div className="app-reaction pb-library-selection" aria-live="polite">
          <strong>{finished ? "Approved files" : "Considered files"}</strong>
          {step.consideredFiles.length === 0 ? (
            <span>No files in this selection.</span>
          ) : (
            <ul>
              {step.consideredFiles.map((file) => (
                <li key={file.id}>{file.name}</li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
      {page.approve || page.requestRevision ? (
        <div className="cz-reviewers__actions" key={step.selectionRevision}>
          {selectionBlocked && !busy && refreshSelection ? (
            <Button variant="secondary" onClick={refreshSelection}>
              Refresh selection
            </Button>
          ) : null}
          {page.approve ? (
            <Button
              disabled={busy || selectionBlocked || !page.approve.enabled}
              onClick={() => on.react("approve")}
            >
              {page.approve.label}
            </Button>
          ) : null}
          {page.requestRevision ? (
            <Button
              variant="secondary"
              disabled={
                busy || selectionBlocked || !page.requestRevision.enabled
              }
              onClick={() => on.react("request-revision")}
            >
              {page.requestRevision.label}
            </Button>
          ) : null}
          {note ? <p className="cz-caption">{note}</p> : null}
        </div>
      ) : null}
    </section>
  );
}

function HistoryPanel({
  page,
  step,
  on,
}: {
  page: StepPage;
  step: Step;
  on: StepHandlers;
}) {
  if (page.history.length === 0 && page.version === null) return null;
  const finished = page.banner?.kind === "finished";
  return (
    <section className="cz-reviewers" aria-label="Versions">
      <span className="cz-kicker">History</span>
      <h2 className="cz-reviewers__heading">Versions</h2>
      <ul className="cz-reviewers__list">
        {!finished && page.version !== null ? (
          <li className="cz-reviewer">
            <span className="cz-avatar cz-avatar--blue" aria-hidden="true">
              v{page.version}
            </span>
            <div className="cz-reviewer__who">
              <strong className="cz-reviewer__role">
                Version {page.version}
              </strong>
              <small className="cz-reviewer__person">Displayed</small>
            </div>
            <span className="cz-reviewer__status cz-reviewer__status--success">
              Current
            </span>
          </li>
        ) : null}
        {page.history
          .toSorted((a, b) => b.number - a.number)
          .map((h) => (
            <li key={h.number} className="cz-reviewer">
              <span className="cz-avatar cz-avatar--purple" aria-hidden="true">
                v{h.number}
              </span>
              <div className="cz-reviewer__who">
                <strong className="cz-reviewer__role">
                  <button
                    type="button"
                    className="app-link"
                    onClick={() =>
                      on.go({
                        screen: "version",
                        flowRun: step.flowRun,
                        step: step.step.id,
                        number: h.number,
                      })
                    }
                  >
                    Version {h.number}
                  </button>
                </strong>
                <small className="cz-reviewer__person">
                  {plural(h.comments, "comment", "comments")} ·{" "}
                  {plural(h.reactions, "reaction", "reactions")}
                  {h.writtenBy ? ` · ${h.writtenBy}` : null}
                </small>
              </div>
              <span
                className={`cz-reviewer__status cz-reviewer__status--${h.approved ? "success" : "neutral"}`}
              >
                {h.approved ? "Approved" : "Previous"}
              </span>
            </li>
          ))}
      </ul>
    </section>
  );
}

export function StepView({
  step,
  run,
  page,
  drafts,
  dropped,
  dismissDropped,
  error,
  busy,
  selectionBlocked = false,
  refreshSelection,
  on,
  cycle = null,
}: {
  step: Step;
  run: FlowRun | null;
  page: StepPage;
  drafts: Drafts;
  dropped: readonly Readonly<{ label: string; text: string }>[];
  dismissDropped?: () => void;
  error: string | null;
  busy: boolean;
  selectionBlocked?: boolean;
  refreshSelection?: () => void;
  on: StepHandlers;
  cycle?: StepCycle | null;
}) {
  const [composers, setComposers] = useState<ReadonlyMap<string, Composer>>(
    () => new Map(),
  );
  const updateComposer = (field: string, state: Composer) =>
    setComposers((previous) => {
      const next = new Map(previous);
      if (state.open) next.set(field, state);
      else next.delete(field);
      return next;
    });
  const readOnly = page.fields.filter((f) => f.readOnly);
  const { version } = page;
  const downloadFile = on.downloadFile;
  const readFile = on.readFile;
  const inputs = page.fields.filter((f) => !f.readOnly && !f.added);
  const asked = page.fields.filter((f) => !f.readOnly && f.added);
  const shownFields = new Set(page.fields.map((field) => field.name));
  const fieldBlock = (view: FieldView) => (
    <FieldBlock
      key={view.name}
      step={step}
      view={view}
      page={page}
      drafts={drafts}
      busy={busy}
      on={on}
      composer={composers.get(view.name) ?? closedComposer}
      updateComposer={(state) => updateComposer(view.name, state)}
    />
  );
  const sidebar = (
    <>
      <RulePanel
        page={page}
        step={step}
        busy={busy}
        selectionBlocked={selectionBlocked}
        refreshSelection={refreshSelection}
        on={on}
      />
      <div style={{ marginTop: 38 }}>
        <HistoryPanel page={page} step={step} on={on} />
      </div>
      {run ? (
        <div style={{ marginTop: 38 }}>
          <StepNav
            heading={`${run.flow.name} steps`}
            steps={stepNav(run, step.step.id).map((s) => ({ ...s }))}
            onSelect={(id) =>
              on.go({ screen: "step", flowRun: step.flowRun, step: id })
            }
          />
        </div>
      ) : null}
    </>
  );
  return (
    <ReviewLayout
      stickySidebar
      sidebarLabel="Approval and steps"
      sidebar={sidebar}
    >
      <PageHeader
        eyebrow={
          cycle?.location ??
          [
            page.flowName,
            page.title,
            page.position
              ? `step ${page.position.index} of ${page.position.total}`
              : null,
          ]
            .filter(Boolean)
            .join(" · ")
        }
        title={page.title}
        {...(cycle ? { intro: cycle.subtitle } : {})}
        status={<Tag tone={page.tag.tone} label={page.tag.label} />}
        onBack={() => on.go({ screen: "hypothesis", id: step.artifact })}
        backLabel="Hypothesis"
      />
      {page.archived ? (
        <p className="app-note">Archived hypothesis · read-only</p>
      ) : null}
      {cycle?.question ? (
        <p className="pb-answers">Answers: {cycle.question}</p>
      ) : null}
      {page.writtenBy ? <p className="app-note">{page.writtenBy}</p> : null}
      {cycle?.meter ? (
        <div
          className={`app-meter${cycle.meter.thin ? "" : " app-meter--long"}`}
          role="status"
        >
          <strong>{cycle.meter.thin ? "Thin" : "Long"}</strong>
          <span>{cycle.meter.text}</span>
        </div>
      ) : null}
      {page.banner ? (
        <div className="app-notice">
          <Banner page={page} on={on} />
        </div>
      ) : null}
      {error ? (
        <div className="app-notice" role="alert">
          <FeedbackMessage title="Could not complete" text={error} />
        </div>
      ) : null}
      {dropped.length > 0 ? (
        <div className="app-notice">
          <FeedbackMessage
            title="A new version arrived"
            text={`Your edits were not sent: ${dropped.map((d) => `${d.label}: “${d.text}”`).join(" · ")}`}
          />
          {dismissDropped ? (
            <Button variant="secondary" onClick={dismissDropped}>
              Dismiss notice
            </Button>
          ) : null}
        </div>
      ) : null}
      {page.canEdit && Object.keys(drafts).length > 0 ? (
        <p className="app-notice" role="status">
          Local draft; Studio has not confirmed it yet.
        </p>
      ) : null}
      {[...composers].map(([field, state]) =>
        shownFields.has(field) ? null : (
          <PreviousCommentDraft
            key={field}
            state={state}
            dismiss={() => updateComposer(field, closedComposer)}
          />
        ),
      )}
      <div style={{ marginTop: 24 }}>
        {readOnly.map(fieldBlock)}
        {inputs.map(fieldBlock)}
      </div>
      {asked.length > 0 ? (
        <section className="cz-question-round">
          <div className="cz-question-round__heading">
            <span className="cz-question-round__mark" aria-hidden="true">
              ✦
            </span>
            <div>
              <h2 className="cz-question-round__title">AI questions</h2>
            </div>
          </div>
          <div style={{ marginTop: 8 }}>{asked.map(fieldBlock)}</div>
        </section>
      ) : null}
      {version !== null ? (
        <>
          <VersionFiles
            key={version}
            files={page.files}
            readApprovedFile={
              step.step.state === "finished" &&
              step.content?.number === version &&
              readFile
                ? (path) => readFile(version, path)
                : undefined
            }
            downloadFile={
              downloadFile ? (path) => downloadFile(version, path) : undefined
            }
          />
          <GenerationFiles files={page.generationFiles} />
        </>
      ) : null}
    </ReviewLayout>
  );
}

type Loaded = Readonly<{ step: Step; artifact: Artifact | ApiRefusal }>;

const parsedEdits = (edits: Readonly<Record<string, StepEdit>>): Drafts =>
  Object.fromEntries(
    Object.entries(edits).map(([name, edit]) => [
      name,
      parseInput(edit.component, edit.text, edit.version),
    ]),
  );

const writeBlocked = (error: unknown) =>
  apiRefusal(
    409,
    "step-write-blocked",
    error instanceof StepWriteBusy
      ? "Another tab is saving this step. Try again; your draft is still here."
      : "The browser could not coordinate the save. Your draft is still here.",
  );

export function StepScreen({
  flowRun,
  step: stepId,
}: {
  flowRun: string;
  step: string;
}) {
  const {
    api,
    session,
    sessionIsCurrent,
    stepDrafts,
    go,
    cycle: shared,
    playbook,
  } = useStudio();
  const editor = stepDrafts.step(session.username, flowRun, stepId);
  const edits = useSyncExternalStore(
    editor.subscribe,
    editor.getSnapshot,
    editor.getSnapshot,
  );
  const drafts = useMemo(() => parsedEdits(edits), [edits]);
  const loaded = useLoad<Loaded>(async () => {
    if (!sessionIsCurrent()) return unreachable();
    const step = await api.step(session.token, flowRun, stepId);
    if (isApiRefusal(step)) return step;
    const artifact = await api.artifact(session.token, step.artifact);
    return { step, artifact };
  }, `${flowRun}/${stepId}`);
  const reload = loaded.reload;
  useEffect(() => editor.onSave(reload), [editor, reload]);
  const [error, setError] = useState<string | null>(null);
  const showing = useRef(false);
  useEffect(() => {
    showing.current = true;
    return () => {
      showing.current = false;
    };
  }, []);
  const [busy, setBusy] = useState(false);
  const [rejectedSelection, setRejectedSelection] = useState<{
    revision: number | undefined;
  } | null>(null);
  useFollow(loaded.data?.step.artifact ?? null, loaded.reload);

  const data = loaded.data;
  const artifact = data && !isApiRefusal(data.artifact) ? data.artifact : null;
  const refusal =
    loaded.refusal ?? (isApiRefusal(data?.artifact) ? data.artifact : null);
  const run = artifact === null ? null : flowRunOf(artifact, flowRun);
  const page = data
    ? stepPage(
        refusal !== null || artifact === null
          ? { ...data.step, actions: [] }
          : data.step,
        run,
        session.username,
        knownComponents,
        drafts,
        artifact?.archived === true,
      )
    : null;
  const version = page?.version ?? null;
  const currentDrafts = page?.canEdit ? draftsOf(drafts, version) : {};
  const selectionRevision = data?.step.selectionRevision;
  const selectionBlocked =
    rejectedSelection !== null &&
    rejectedSelection.revision === selectionRevision;

  const obsolete =
    page === null || version === null || refusal !== null || page.archived
      ? []
      : Object.entries(edits).filter(
          ([field, edit]) =>
            edit.version < version && !editor.wasAcknowledged(field, edit),
        );

  useEffect(() => {
    if (page === null || version === null || refusal !== null) return;
    const confirmed = Object.entries(edits).filter(([name, edit]) => {
      if (!editor.wasAcknowledged(name, edit)) return false;
      if (edit.version < version) return true;
      const field = page.fields.find((field) => field.name === name);
      return (
        edit.version === version &&
        field !== undefined &&
        !isUnsaved(drafts[name], field.value)
      );
    });
    if (confirmed.length > 0) editor.discard(Object.fromEntries(confirmed));
  }, [drafts, editor, edits, page, refusal, version]);

  const refused = (answer: unknown) => {
    if (!isApiRefusal(answer)) return false;
    setError(refusalText(answer));
    return true;
  };

  const on: StepHandlers = {
    go,
    type: (field, text) => {
      if (!page?.canEdit || version === null) return;
      editor.type(field.name, field.component, text, version);
    },
    leave: (field) => {
      if (!page?.canEdit) return;
      const edit = editor.getSnapshot()[field.name];
      if (version === null || edit === undefined || edit.version !== version)
        return;
      const draft = parseInput(field.component, edit.text, version);
      if (draft.problem !== null) return;
      void editor
        .write(async () => {
          if (
            !sessionIsCurrent() ||
            editor.refresh()[field.name]?.id !== edit.id ||
            editor.wasAcknowledged(field.name, edit)
          )
            return null;
          const answer = await api
            .saveInput(
              session.token,
              flowRun,
              stepId,
              field.name,
              version,
              draft.value,
            )
            .catch(() => unreachable());
          if (!isApiRefusal(answer)) editor.acknowledge({ [field.name]: edit });
          return { answer };
        })
        .catch((error: unknown) => ({ answer: writeBlocked(error) }))
        .then((result) => {
          if (result === null || !sessionIsCurrent()) return;
          if (refused(result.answer)) void loaded.reload();
          else setError(null);
        });
    },
    comment: async (field, text, anchor) => {
      if (!page?.canComment || version === null) return false;
      const problem = commentProblem(text);
      if (problem !== null) {
        setError(problem);
        return false;
      }
      setBusy(true);
      const answer = await api.comment(
        session.token,
        flowRun,
        stepId,
        version,
        field,
        text,
        anchor,
      );
      setBusy(false);
      const accepted = !refused(answer);
      if (accepted) setError(null);
      loaded.reload();
      return accepted;
    },
    readFile: (number, path) =>
      api.versionFile(session.token, flowRun, stepId, number, path),
    downloadFile: (number, path) =>
      api.downloadVersionFile(session.token, flowRun, stepId, number, path),
    react: (reaction) => {
      if (
        artifact === null ||
        page === null ||
        refusal !== null ||
        page.archived ||
        selectionBlocked
      )
        return;
      const submitted = Object.fromEntries(
        Object.entries(editor.getSnapshot()).filter(
          ([, edit]) => edit.version === page.version,
        ),
      );
      const plan = reactionPlan(page, parsedEdits(submitted), reaction);
      if (isPlanRefused(plan)) {
        setError(plan.text);
        return;
      }
      setBusy(true);
      const saved = Object.fromEntries(
        plan.saves.flatMap(({ field }) =>
          submitted[field] ? [[field, submitted[field]]] : [],
        ),
      );
      void editor
        .write(async () => {
          const answer = await performReaction(
            api,
            session.token,
            flowRun,
            stepId,
            plan,
            selectionRevision,
            () => {
              if (!sessionIsCurrent())
                return apiRefusal(401, "unauthenticated", "");
              return editor.matches(submitted, plan.version)
                ? null
                : apiRefusal(
                    409,
                    "draft-changed",
                    "The draft changed. Review the text before submitting this step.",
                  );
            },
          ).catch(() => unreachable());
          if (!isApiRefusal(answer)) editor.acknowledge(saved);
          return answer;
        })
        .catch(writeBlocked)
        .then(async (answer) => {
          if (isApiRefusal(answer)) {
            setError(refusalText(answer));
            if (answer.code === "stale-selection") {
              setRejectedSelection({ revision: selectionRevision });
              await loaded.reload();
            } else void loaded.reload();
            setBusy(false);
            return;
          }
          setBusy(false);
          setRejectedSelection(null);
          setError(null);
          const next = run === null ? null : nextStep(run, stepId);
          if (answer.state === "finished" && next !== null) {
            editor.discard(saved);
            if (showing.current) go({ screen: "step", flowRun, step: next });
          }
        });
    },
    retry: () => {
      if (page?.banner?.kind !== "failed" || !page.banner.retry) return;
      setBusy(true);
      void api.retry(session.token, flowRun, stepId).then((answer) => {
        setBusy(false);
        if (!refused(answer)) setError(null);
        loaded.reload();
      });
    },
  };

  const navigation =
    shared.resolved?.mode === "cycle" ? shared.resolved.navigation : null;
  const stepCycle: StepCycle | null =
    artifact !== null && run !== null && page !== null
      ? {
          subtitle: shared.title(artifact),
          meter:
            navigation !== null
              ? meter(navigation, run.flow.id, stepId, page.fields)
              : null,
          ...placeOf(playbook, run.flow.id, stepId, page),
        }
      : null;
  const crumbs: Crumb[] = [
    { label: "Hypotheses", route: { screen: "hypotheses", state: null } },
    ...(artifact
      ? [
          {
            label: shared.title(artifact),
            route: { screen: "hypothesis" as const, id: artifact.id },
          },
        ]
      : []),
    { label: data?.step.step.name ?? stepId },
  ];
  return (
    <Shell crumbs={crumbs} active="hypotheses">
      {data && page ? (
        <StepView
          step={data.step}
          run={run}
          page={page}
          drafts={currentDrafts}
          dropped={obsolete
            .filter(([, edit]) => edit.text.trim() !== "")
            .map(([name, edit]) => ({
              label:
                page.fields.find((field) => field.name === name)?.label ?? name,
              text: edit.text,
            }))}
          dismissDropped={() => editor.discard(Object.fromEntries(obsolete))}
          error={
            error ??
            (refusal
              ? refusalText(refusal)
              : !editor.isDurable() && Object.keys(currentDrafts).length > 0
                ? "This browser could not store the draft. Save before closing or reloading the page."
                : null)
          }
          busy={busy}
          selectionBlocked={selectionBlocked}
          refreshSelection={() => void loaded.reload()}
          on={on}
          cycle={stepCycle}
        />
      ) : (
        <p className="app-page">
          {refusal ? refusalText(refusal) : "Loading…"}
        </p>
      )}
    </Shell>
  );
}

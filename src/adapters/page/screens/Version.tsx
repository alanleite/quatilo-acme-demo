// An earlier version of a step, read only: its fields, everyone's inputs,
// its comments, its reactions and its files.
import type { ApiRefusal, Step } from "../../../domain/api.ts";
import { initials, moment } from "../../../domain/artifacts.ts";
import { valueText } from "../../../domain/fields.ts";
import { mockupFile } from "../../../domain/mockup.ts";
import { refusalText } from "../../../domain/refusal.ts";
import type { Route } from "../../../domain/route.ts";
import { type VersionPage, versionPage } from "../../../domain/step-page.ts";
import { roleLabel } from "../../../domain/words.ts";
import {
  addedFieldChip,
  FieldBody,
  knownComponents,
  UnknownNote,
} from "../fields.tsx";
import { Tag } from "../kit/elements.tsx";
import { PageHeader } from "../kit/layout.tsx";
import { DocBlock, ReviewerRow } from "../kit/review.tsx";
import { Shell } from "../shell.tsx";
import { useStudio } from "../studio.tsx";
import { useLoad } from "./load.ts";
import { GenerationFiles, VersionFiles } from "./VersionFiles.tsx";

export function VersionView({
  step,
  version,
  go,
  readFile,
  downloadFile,
}: {
  step: Step;
  version: VersionPage;
  go: (route: Route) => void;
  readFile?: (path: string) => Promise<string | ApiRefusal>;
  downloadFile?: (path: string) => Promise<Blob | ApiRefusal>;
}) {
  return (
    <div className="app-page">
      <PageHeader
        eyebrow={`${step.step.name} · history`}
        title={`Version ${version.number}`}
        status={<Tag tone="neutral" label="Read-only" />}
        onBack={() =>
          go({ screen: "step", flowRun: step.flowRun, step: step.step.id })
        }
        backLabel={step.step.name}
      />
      {version.writtenBy ? (
        <p className="app-note">{version.writtenBy}</p>
      ) : null}
      <div style={{ marginTop: 24 }}>
        {version.fields.map(({ view, inputs }) => {
          const entries = version.comments[view.name] ?? [];
          const file =
            view.component === "mockup" && view.readOnly
              ? mockupFile(view.value, version.files)
              : undefined;
          return (
            <DocBlock
              key={view.name}
              kicker={view.readOnly ? "" : "Answers"}
              title={view.label}
              chips={addedFieldChip(view)}
              comments={entries.map((c) => ({
                id: c.id,
                author: c.person,
                text: c.text,
                meta: moment(c.at),
              }))}
            >
              {view.readOnly ? (
                <FieldBody
                  view={view}
                  editable={false}
                  draft={undefined}
                  labelledBy=""
                  onType={() => {}}
                  onLeave={() => {}}
                  review={
                    file && readFile
                      ? {
                          scope: JSON.stringify([
                            step.flowRun,
                            step.step.id,
                            version.number,
                            view.name,
                            file.path,
                          ]),
                          path: file.path,
                          comments: entries,
                          readFile,
                        }
                      : undefined
                  }
                />
              ) : inputs.length === 0 ? (
                <p className="app-empty">No one answered.</p>
              ) : (
                <ul className="app-inputs">
                  {view.known ? null : (
                    <li>
                      <UnknownNote component={view.component} />
                    </li>
                  )}
                  {inputs.map((i) => (
                    <li key={i.person}>
                      <strong>{i.person}</strong>
                      <p style={{ whiteSpace: "pre-wrap" }}>
                        {valueText(i.value)}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </DocBlock>
          );
        })}
      </div>
      <section className="cz-reviewers" style={{ marginTop: 26 }}>
        <span className="cz-kicker">Reactions</span>
        <ul className="cz-reviewers__list">
          {version.reactions.length === 0 ? (
            <li className="cz-reviewer">
              <span className="app-empty">No reactions.</span>
            </li>
          ) : (
            version.reactions.map((r, index) => (
              <ReviewerRow
                // biome-ignore lint/suspicious/noArrayIndexKey: every reaction of the version, in order
                key={index}
                role={r.roles.map(roleLabel).join(", ") || "No role"}
                person={`${r.person} · ${moment(r.at)}`}
                avatar={{ initials: initials(r.person), tone: "blue" }}
                status={{
                  text: `${r.label}${r.counts ? "" : " · does not count"}`,
                  tone: r.reaction === "approve" ? "success" : "warning",
                }}
              />
            ))
          )}
        </ul>
      </section>
      <VersionFiles
        key={version.number}
        files={version.files}
        downloadFile={downloadFile}
        readApprovedFile={
          step.step.state === "finished" &&
          step.content?.number === version.number
            ? readFile
            : undefined
        }
      />
      <GenerationFiles files={version.generationFiles} />
    </div>
  );
}

export function VersionScreen({
  flowRun,
  step: stepId,
  number,
}: {
  flowRun: string;
  step: string;
  number: number;
}) {
  const { api, session, go } = useStudio();
  const loaded = useLoad(
    () => api.step(session.token, flowRun, stepId),
    `${flowRun}/${stepId}/${number}`,
  );
  const step = loaded.data;
  const version =
    step === null
      ? null
      : versionPage(step, number, knownComponents, session.username);
  return (
    <Shell
      crumbs={[
        { label: "Hypotheses", route: { screen: "hypotheses", state: null } },
        {
          label: step?.step.name ?? stepId,
          route: { screen: "step", flowRun, step: stepId },
        },
        { label: `Version ${number}` },
      ]}
    >
      {step && version ? (
        <VersionView
          key={version.number}
          step={step}
          version={version}
          go={go}
          readFile={(path) =>
            api.versionFile(session.token, flowRun, stepId, number, path)
          }
          downloadFile={(path) =>
            api.downloadVersionFile(
              session.token,
              flowRun,
              stepId,
              number,
              path,
            )
          }
        />
      ) : (
        <p className="app-page">
          {loaded.refusal
            ? refusalText(loaded.refusal)
            : step
              ? `There is no earlier version ${number}.`
              : "Loading…"}
        </p>
      )}
    </Shell>
  );
}

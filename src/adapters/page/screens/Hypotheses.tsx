// The board: one column per running state, as wide as the screen allows and
// scrolling sideways below a comfortable width, and a narrow "Closed"
// column with numbers only that stays at the right edge.
import { activeFilters } from "../../../domain/artifact-list.ts";
import { knownValue, reasons } from "../../../domain/extras.ts";
import {
  isClosed,
  outcomeOf,
  type Summary,
} from "../../../domain/hypotheses.ts";
import {
  type HypothesisState,
  outcomeWord,
  runningStates,
  runOf,
  stateName,
} from "../../../domain/playbook.ts";
import { useBoard } from "../hypothesis-data.ts";
import { Dot, Glyph, Link, StateText } from "../pb.tsx";
import { Shell } from "../shell.tsx";
import { useStudio } from "../studio.tsx";

function Card({ s }: { s: Summary }) {
  const tone =
    s.move.kind === "person"
      ? "waiting"
      : s.move.kind === "auto"
        ? "running"
        : "none";
  return (
    <Link className="pb-card" to={{ screen: "hypothesis", id: s.artifact.id }}>
      <h4>{s.title}</h4>
      <span className="pb-card__foot">
        <Glyph states={s.glyph} />
        {s.move.text ? (
          <StateText tone={tone}>{s.move.text}</StateText>
        ) : (
          <span />
        )}
      </span>
    </Link>
  );
}

function Closed({ summaries }: { summaries: readonly Summary[] }) {
  const { extras, playbook } = useStudio();
  const closed = summaries.filter((s) => isClosed(s.state));
  const outcomes = closed.map((s) =>
    outcomeOf(s, extras.forArtifact(s.artifact.id)),
  );
  const n = (o: string) => outcomes.filter((x) => x === o).length;
  const learned = closed.filter((s) => s.state === "learned").length;
  const unknown = closed.filter(
    (s) =>
      s.state === "learned" &&
      knownValue(extras.forArtifact(s.artifact.id).outcome) === null,
  ).length;
  // Without the outcome or the decision as a choice the counts are unknown,
  // not zero: the place stays, marked "no data".
  const stopUnknown = summaries.some(
    (s) =>
      runOf(s.artifact, playbook.roles.decision)?.state === "finished" &&
      extras.forArtifact(s.artifact.id).decision.kind === "missing",
  );
  const line = (
    o: "confirmed" | "refuted" | "inconclusive" | "stopped",
    tone: "done" | "none" | "waiting" | "hollow",
  ) => {
    const label = (
      <span>
        <Dot tone={tone} />
        {outcomeWord[o]}
      </span>
    );
    const unknownHere = o === "stopped" ? stopUnknown : unknown > 0;
    return unknownHere ? (
      <span
        className="pb-closed__line"
        title={o === "stopped" ? reasons.decision : reasons.outcome}
      >
        {label}
        <span className="pb-small pb-faint">— · no data</span>
      </span>
    ) : (
      <Link
        className="pb-closed__line"
        to={{ screen: "learnings", outcome: o, month: null }}
      >
        {label}
        <b>{n(o)}</b>
      </Link>
    );
  };
  return (
    <section className="pb-col pb-col--closed" aria-label="Closed">
      <div className="pb-col__head">
        <h3>Closed</h3>
        <b>{closed.length}</b>
      </div>
      <div className="pb-closed">
        <span className="pb-closed__group">
          Learned <b>{learned}</b>
        </span>
        {line("confirmed", "done")}
        {line("refuted", "none")}
        {line("inconclusive", "waiting")}
        <span className="pb-closed__group" style={{ marginTop: 10 }}>
          Stopped at decision
        </span>
        {line("stopped", "hollow")}
        <Link
          className="pb-closed__line"
          to={{ screen: "learnings", outcome: null, month: null }}
        >
          <span>View history</span>
        </Link>
      </div>
    </section>
  );
}

export function HypothesesView({
  summaries,
  only,
}: {
  summaries: readonly Summary[] | null;
  only: HypothesisState | null;
}) {
  const states =
    only !== null && runningStates.includes(only) ? [only] : runningStates;
  const going = summaries?.filter((s) => !isClosed(s.state)).length ?? 0;
  const closed = summaries?.filter((s) => isClosed(s.state)).length ?? 0;
  return (
    <div className="pb-page pb-page--full">
      <div className="pb-board-head">
        <h1 className="pb-title">Hypotheses</h1>
        <div className="pb-board-head__tools">
          {only ? (
            <Link
              className="pb-link"
              to={{ screen: "hypotheses", state: null }}
            >
              Show all columns
            </Link>
          ) : (
            <span className="pb-small pb-faint">
              {going} in progress · {closed} closed
            </span>
          )}
          <Link
            className="pb-link"
            to={{ screen: "hypothesis-list", filters: activeFilters }}
          >
            List
          </Link>
          <Link
            className="pb-link"
            to={{
              screen: "hypothesis-list",
              filters: { ...activeFilters, archive: "archived" },
            }}
          >
            Archived
          </Link>
        </div>
      </div>
      {summaries === null ? (
        <p className="pb-muted">Loading…</p>
      ) : (
        <section
          className="pb-board-scroll"
          aria-label="Hypothesis board; scroll sideways"
        >
          <div
            className="pb-board"
            style={{ ["--cols" as string]: String(states.length) }}
          >
            {states.map((st) => {
              const list = summaries.filter((s) => s.state === st);
              return (
                <section key={st} className="pb-col">
                  <div className="pb-col__head">
                    <h3>{stateName[st]}</h3>
                    <b>{list.length}</b>
                  </div>
                  {list.length === 0 ? (
                    <p className="pb-small pb-faint">None.</p>
                  ) : (
                    list.map((s) => <Card key={s.artifact.id} s={s} />)
                  )}
                </section>
              );
            })}
            <Closed summaries={summaries} />
          </div>
        </section>
      )}
    </div>
  );
}

export function HypothesesScreen({ only }: { only: HypothesisState | null }) {
  const data = useBoard();
  return (
    <Shell crumbs={[{ label: "Hypotheses" }]} active="hypotheses">
      <HypothesesView summaries={data.summaries} only={only} />
    </Shell>
  );
}

// Home: what waits for me grouped by kind of action, what waits for others,
// how many move on their own, the age of my pending items, the hypotheses by
// state, the weekly in and out, the latest learnings and the cycle's speed.
// What Studio's API does not carry keeps its place, marked "no data".
import {
  ageBuckets,
  closedAt,
  cycleSpeed,
  isClosed,
  outcomeOf,
  slug,
  stoppedShare,
  weakSignalShare,
  weeklyFlow,
} from "../../../domain/hypotheses.ts";
import {
  outcomeWord,
  runningStates,
  stateName,
} from "../../../domain/playbook.ts";
import { formatRoute } from "../../../domain/route.ts";
import { type HomeData, useDashboard } from "../hypothesis-data.ts";
import { Link, NoData, Spark } from "../pb.tsx";
import { Shell } from "../shell.tsx";
import { useStudio } from "../studio.tsx";
import {
  ago,
  InboxEmpty,
  InboxNotice,
  inboxCount,
  PendingRow,
} from "./Inbox.tsx";

const monthLabel = (m: string) =>
  new Date(`${m}-15T12:00:00Z`)
    .toLocaleDateString("en-US", { month: "short", timeZone: "UTC" })
    .replace(".", "");

export function HomeView({
  data,
  me,
  now,
}: {
  data: HomeData;
  me: string;
  now: number;
}) {
  const { playbook, extras, cycle } = useStudio();
  const {
    summaries,
    inbox,
    others,
    alone,
    activeMore,
    activeStatus,
    historyStatus,
    funnelReady,
  } = data;
  const { groups } = inbox;
  const mineCount = groups?.reduce((n, g) => n + g.items.length, 0) ?? 0;
  const sinces =
    groups?.flatMap((g) =>
      g.items.flatMap((item) => (item.since === null ? [] : [item.since])),
    ) ?? [];
  const buckets = ageBuckets(sinces, now);
  const most = Math.max(1, ...buckets.map((b) => b.count));
  const counts = runningStates.map(
    (s) => [s, summaries?.filter((x) => x.state === s).length ?? 0] as const,
  );
  const closed = summaries?.filter((s) => isClosed(s.state)) ?? [];
  const funnelMost = Math.max(1, closed.length, ...counts.map(([, n]) => n));
  const flow = summaries ? weeklyFlow(playbook, summaries, now) : [];
  const flowMost = Math.max(1, ...flow.flatMap((w) => [w.in, w.out]));
  const speed = cycleSpeed(playbook, cycle.artifacts ?? [], now);
  const stopped = summaries
    ? stoppedShare(playbook, summaries, (id) => extras.forArtifact(id))
    : null;
  const weak =
    summaries && funnelReady
      ? weakSignalShare(summaries, (id) => extras.forArtifact(id))
      : null;
  const learned = closed
    .map((s) => ({ s, at: closedAt(playbook, s.artifact, s.state) }))
    .filter((x) => x.at !== null)
    .toSorted((a, b) => Date.parse(b.at ?? "") - Date.parse(a.at ?? ""))
    .slice(0, 4);
  const last = (v: readonly (number | null)[]) =>
    v.filter((n): n is number => n !== null).at(-1) ?? null;
  const first = (v: readonly (number | null)[]) =>
    v.find((n): n is number => n !== null) ?? null;
  const speedTile = (label: string, values: readonly (number | null)[]) => {
    const value = last(values);
    const was = first(values);
    return (
      <div className="pb-metric">
        <span className="pb-metric__label">{label}</span>
        <span className="pb-metric__value">
          {value === null ? "—" : Math.round(value)}
          <small> days</small>
        </span>
        <span className="pb-small pb-muted">
          {value === null
            ? summaries === null
              ? "history unavailable"
              : "no cases yet"
            : was !== null && was !== value
              ? `was ${Math.round(was)} in ${monthLabel(speed.months[values.indexOf(was)] ?? "")}`
              : "monthly median"}
        </span>
        <Spark values={values} />
      </div>
    );
  };
  const shareTile = (
    label: string,
    share: { value: number | null; missing: string | null } | null,
    note: string,
  ) => (
    <div className="pb-metric">
      <span className="pb-metric__label">{label}</span>
      {share?.missing ? (
        <NoData label="Share" reason={share.missing} />
      ) : (
        <>
          <span className="pb-metric__value">
            {share?.value ?? "—"}
            <small>%</small>
          </span>
          <span className="pb-small pb-muted">{note}</span>
        </>
      )}
    </div>
  );
  return (
    <div className="pb-page pb-page--home">
      <p className="pb-eyebrow">
        {new Date(now).toLocaleDateString("en-US", {
          weekday: "long",
          day: "numeric",
          month: "long",
        })}
      </p>
      <h1 className="pb-title">Hello, {me}</h1>

      <div className="pb-home-grid pb-section">
        <section>
          <div className="pb-section-head">
            <h2 className="pb-h2">
              Needs me
              {groups !== null ? (
                <span className="pb-count">{inboxCount(mineCount, inbox)}</span>
              ) : null}
            </h2>
            <Link to={{ screen: "queue", kind: null }}>
              {groups === null || inbox.more || inbox.stale || inbox.refusal
                ? "Open queue"
                : "Full queue"}
            </Link>
          </div>
          <InboxNotice inbox={inbox} />
          {!groups?.length ? (
            <InboxEmpty inbox={inbox} />
          ) : (
            <div className="pb-groups">
              {groups.map((g) => (
                <div key={g.kind}>
                  <div className="pb-group__head">
                    <h3>
                      {g.kind}
                      <span className="pb-count">
                        {inboxCount(g.items.length, inbox)}
                      </span>
                    </h3>
                    {g.items.length > 2 ? (
                      <Link
                        className="pb-link"
                        to={{ screen: "queue", kind: slug(g.kind) }}
                      >
                        {inbox.more || inbox.refusal || inbox.stale
                          ? "View in queue"
                          : `View all (${g.items.length})`}
                      </Link>
                    ) : null}
                  </div>
                  <div className="pb-list">
                    {g.items.slice(0, 2).map((i) => (
                      <PendingRow
                        key={formatRoute(i.route)}
                        item={i}
                        now={now}
                        showStatus={false}
                      />
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
        <aside className="pb-side">
          <div className="pb-tile">
            <span className="pb-tile__label">
              Stopped and waiting for someone
            </span>
            <span className="pb-tile__value">
              {others === null || (others.length === 0 && activeStatus)
                ? "—"
                : others.length}
            </span>
            {activeMore || activeStatus ? (
              <span className="pb-small pb-muted" role="status">
                {activeMore ? "Partial results. " : ""}
                {activeStatus}
              </span>
            ) : null}
            <div className="pb-tile__list">
              {(others ?? []).slice(0, 3).map((b) => (
                <Link
                  key={`${b.artifact}/${b.key}`}
                  to={{ screen: "hypothesis", id: b.artifact }}
                >
                  <span>{b.title}</span>
                  <span className="pb-small pb-muted">
                    {b.text}
                    {b.since === null ? "" : ` · ${ago(b.since, now)}`}
                  </span>
                </Link>
              ))}
            </div>
          </div>
          <Link className="pb-tile" to={{ screen: "hypotheses", state: null }}>
            <span className="pb-tile__label">In progress on their own</span>
            <span className="pb-tile__value">{alone ?? "—"}</span>
            {activeMore || activeStatus ? (
              <span className="pb-small pb-muted">
                {activeMore ? "Partial results. " : ""}
                {activeStatus}
              </span>
            ) : null}
          </Link>
          <div className="pb-tile">
            <span className="pb-tile__label">Age of items that need you</span>
            {inbox.more ||
            sinces.length < mineCount ||
            inbox.refusal ||
            inbox.stale ? (
              <span className="pb-small pb-muted">
                {sinces.length}{" "}
                {sinces.length === 1
                  ? "pending item with a known age"
                  : "pending items with a known age"}
              </span>
            ) : null}
            <div className="pb-hbars">
              {buckets.map((b, i) => (
                <div key={b.label} className="pb-hbar">
                  <span>{b.label}</span>
                  <span className="pb-hbar__track">
                    <i
                      style={{
                        width: `${(b.count / most) * 100}%`,
                        ...(i === 3 && b.count > 0
                          ? { background: "var(--pb-wait)" }
                          : {}),
                      }}
                    />
                  </span>
                  <b>{groups === null ? "—" : b.count}</b>
                </div>
              ))}
            </div>
          </div>
        </aside>
      </div>

      <section className="pb-section">
        <div className="pb-section-head">
          <h2 className="pb-h2">Hypotheses by state</h2>
          <Link to={{ screen: "hypotheses", state: null }}>Board</Link>
        </div>
        {historyStatus ? (
          <p className="pb-small pb-muted" role="status">
            {historyStatus}
          </p>
        ) : null}
        <div className="pb-funnel">
          {counts.map(([s, n]) => (
            <Link
              key={s}
              className="pb-funnel__step"
              to={{ screen: "hypotheses", state: s }}
            >
              <span className="pb-funnel__name">{stateName[s]}</span>
              <b>{funnelReady ? n : "—"}</b>
              <span className="pb-bar">
                <i
                  style={{
                    width: `${funnelReady ? (n / funnelMost) * 100 : 0}%`,
                  }}
                />
              </span>
            </Link>
          ))}
          <Link
            className="pb-funnel__step pb-funnel__step--closed"
            to={{ screen: "learnings", outcome: null, month: null }}
          >
            <span className="pb-funnel__name">Closed</span>
            <b>{summaries === null ? "—" : closed.length}</b>
            <span className="pb-bar">
              <i style={{ width: `${(closed.length / funnelMost) * 100}%` }} />
            </span>
          </Link>
        </div>
      </section>

      <section className="pb-section pb-two">
        <div>
          <div className="pb-section-head">
            <h2 className="pb-h2">Opened and closed</h2>
            <span className="pb-small pb-faint">per week</span>
          </div>
          <div className="pb-tile">
            <svg
              className="pb-chart"
              viewBox="0 0 600 108"
              preserveAspectRatio="none"
              role="img"
              aria-label="Hypotheses opened and closed per week"
            >
              {flow.map((w, i) => {
                const gap = 600 / flow.length;
                const x = i * gap + gap / 2;
                const hi = (w.in / flowMost) * 90;
                const ho = (w.out / flowMost) * 90;
                return (
                  <g key={w.weeksAgo}>
                    <rect
                      className="in"
                      x={x - 15}
                      y={90 - hi}
                      width={14}
                      height={Math.max(hi, 1.5)}
                      rx={2}
                    />
                    <rect
                      className="out"
                      x={x + 1}
                      y={90 - ho}
                      width={14}
                      height={Math.max(ho, 1.5)}
                      rx={2}
                    />
                    <text className="pb-axis" x={x} y={104} textAnchor="middle">
                      {w.weeksAgo === 0 ? "this week" : `−${w.weeksAgo}`}
                    </text>
                  </g>
                );
              })}
            </svg>
            <div className="pb-legend">
              <span>
                <i style={{ background: "var(--cz-ink)" }} />
                opened{" "}
                {summaries === null ? "—" : flow.reduce((n, w) => n + w.in, 0)}
              </span>
              <span>
                <i style={{ background: "var(--pb-bar-ink)" }} />
                closed{" "}
                {summaries === null ? "—" : flow.reduce((n, w) => n + w.out, 0)}
              </span>
            </div>
          </div>
        </div>
        <div>
          <div className="pb-section-head">
            <h2 className="pb-h2">Learnings recentes</h2>
            <Link to={{ screen: "learnings", outcome: null, month: null }}>
              History
            </Link>
          </div>
          <div className="pb-list">
            {summaries === null ? (
              <p className="pb-row pb-muted">
                {historyStatus ? "History unavailable." : "Loading…"}
              </p>
            ) : learned.length === 0 ? (
              <p className="pb-row pb-muted">No closed hypotheses yet.</p>
            ) : null}
            {learned.map(({ s }) => {
              const o = outcomeOf(s, extras.forArtifact(s.artifact.id));
              return (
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
                      <span className="pb-small pb-faint">
                        outcome: no data
                      </span>
                    )}
                  </span>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      <section className="pb-section">
        <div className="pb-section-head">
          <h2 className="pb-h2">Cycle speed</h2>
          <span className="pb-small pb-faint">monthly median</span>
        </div>
        <div className="pb-health">
          {speedTile("From idea to decision", speed.ideaToDecision)}
          {speedTile("From decision to learning", speed.decisionToLearning)}
          {shareTile(
            "Hypotheses stopped at decision",
            stopped,
            "stopping early costs less",
          )}
          {shareTile(
            "Missing or inconclusive signal",
            weak,
            "of live hypotheses",
          )}
        </div>
      </section>
      {extras.volume ? (
        <p className="pb-foot">
          <Link to={{ screen: "config" }}>Settings</Link> ·{" "}
          <button
            type="button"
            className="pb-foot-link"
            onClick={extras.volume.toggle}
            aria-pressed={extras.volume.on}
          >
            High volume: {extras.volume.on ? "on" : "off"}
          </button>
        </p>
      ) : (
        <p className="pb-foot">
          <Link to={{ screen: "config" }}>Settings</Link>
        </p>
      )}
    </div>
  );
}

export function HomeScreen() {
  const { session, now } = useStudio();
  const data = useDashboard(true);
  return (
    <Shell crumbs={[{ label: "Home" }]} active="home">
      <HomeView data={data} me={session.username} now={now()} />
    </Shell>
  );
}

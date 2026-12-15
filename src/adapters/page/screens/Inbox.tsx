import { activeFilters } from "../../../domain/artifact-list.ts";
import { daysBetween, type Pending } from "../../../domain/hypotheses.ts";
import { refusalText } from "../../../domain/refusal.ts";
import type { InboxData } from "../hypothesis-data.ts";
import { Button } from "../kit/elements.tsx";
import { Link, StateText } from "../pb.tsx";

export const ago = (iso: string, now: number) => {
  const days = daysBetween(iso, now);
  return days === 0 ? "today" : days === 1 ? "1 day ago" : `${days} days ago`;
};

export const inboxCount = (count: number, inbox: InboxData) =>
  inbox.more || inbox.stale || inbox.refusal
    ? `${count} ${count === 1 ? "loaded" : "loaded"}`
    : count;

export function InboxNotice({ inbox }: { inbox: InboxData }) {
  const {
    more,
    refusal,
    groups,
    stale,
    busy,
    connected,
    activityFailed,
    refresh,
  } = inbox;
  return (
    <>
      {refusal ? (
        <p className="pb-error" role="alert">
          Could not refresh the inbox. {refusalText(refusal)}
          {groups !== null ? " Showing the last successful read." : ""}
        </p>
      ) : null}
      {stale ? (
        <p className="pb-small pb-muted" role="status">
          {connected
            ? "Refreshing the inbox…"
            : groups === null
              ? "Inbox connection lost."
              : "Inbox is out of sync."}
        </p>
      ) : null}
      {more ? (
        <p className="pb-small pb-muted">
          More pages are available. Sorting and ages reflect only the pages
          loaded so far.{" "}
          <Link
            className="pb-link"
            to={{
              screen: "hypothesis-list",
              filters: { ...activeFilters, needsMe: true },
            }}
          >
            Open filtered list
          </Link>
        </p>
      ) : null}
      {activityFailed ? (
        <p className="pb-small pb-muted" role="status">
          Some ages and progress may be out of date or unavailable.
        </p>
      ) : null}
      <div className="pb-list-actions">
        <Button
          variant="secondary"
          disabled={!connected || busy}
          onClick={refresh}
        >
          Refresh
        </Button>
      </div>
    </>
  );
}

export function InboxEmpty({ inbox }: { inbox: InboxData }) {
  if (inbox.groups === null)
    return !inbox.refusal && !inbox.stale ? (
      <p className="pb-muted" role="status">
        Loading…
      </p>
    ) : null;
  return (
    <p className="pb-muted">
      {inbox.more || inbox.refusal || inbox.stale
        ? "No pending items on the loaded pages."
        : "Nothing needs you right now."}
    </p>
  );
}

export function PendingRow({
  item,
  now,
  showStatus,
}: {
  item: Pending;
  now: number;
  showStatus: boolean;
}) {
  return (
    <Link className="pb-row" to={item.route}>
      <span>
        <span className="pb-row__title">{item.title}</span>
        {showStatus || item.route.screen === "launch" ? (
          <span className="pb-row__sub">{item.status}</span>
        ) : null}
        {item.unread ? (
          <span className="pb-row__sub">Details unavailable</span>
        ) : null}
      </span>
      <span className="pb-row__side">
        {item.waiting !== null ? (
          <span className="pb-small pb-muted">
            {item.waiting === 0
              ? "no one waiting"
              : item.waiting === 1
                ? "1 person waiting"
                : `${item.waiting} people waiting`}
          </span>
        ) : null}
        <StateText tone="waiting">
          {item.since === null ? "age unavailable" : ago(item.since, now)}
        </StateText>
      </span>
    </Link>
  );
}

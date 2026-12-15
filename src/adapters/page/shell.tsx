// The frame of every signed-in screen: a text-only sidebar (Home,
// Hypotheses, Learnings, Fixes; Settings at the foot), the two
// starts (a new hypothesis and a quick fix, when Studio lets them start), the
// breadcrumb and the live indicator.
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
} from "react";
import { isApiRefusal } from "../../domain/api.ts";
import { initials } from "../../domain/artifacts.ts";
import { canStartNew } from "../../domain/cycle.ts";
import { knownValue } from "../../domain/extras.ts";
import { liveLabel } from "../../domain/live.ts";
import { isFix, isHypothesis, runOf } from "../../domain/playbook.ts";
import { refusalText } from "../../domain/refusal.ts";
import { formatRoute, type Route } from "../../domain/route.ts";
import { Logo } from "./brand.tsx";
import { FeedbackMessage } from "./kit/components.tsx";
import { Avatar, Button } from "./kit/elements.tsx";
import { AppShell, Breadcrumb, type NavSection } from "./kit/layout.tsx";
import { startFlow } from "./start.ts";
import { useStudio } from "./studio.tsx";

export type Crumb = Readonly<{ label: string; route?: Route }>;

/** Which sidebar entry the screen is: home, hypotheses, learnings, fixes, settings or none. */
export type Active = string;

export function LiveIndicator() {
  const { live, now, demo } = useStudio();
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  if (demo)
    return (
      <span className="app-live app-live--ok" role="status">
        Demo
      </span>
    );
  if (live === null) return null;
  const label = liveLabel(live, now());
  return (
    <span className={`app-live app-live--${label.tone}`} role="status">
      {label.text}
    </span>
  );
}

const counted = (label: string, count: number | null) => (
  <span className="app-nav">
    {label}
    {count === null || count === 0 ? null : <b>{count}</b>}
  </span>
);

type Frame = Readonly<{ crumbs: readonly Crumb[]; active: Active }>;

const FrameContext = createContext<((frame: Frame) => void) | null>(null);

/**
 * The sidebar and top bar, mounted once above the screens: changing screens
 * replaces only the main area, so the frame does not repaint on navigation.
 */
export function ShellFrame({ children }: { children: ReactNode }) {
  const [frame, setFrame] = useState<Frame>({ crumbs: [], active: "" });
  return (
    <FrameContext.Provider value={setFrame}>
      <ShellLayout crumbs={frame.crumbs} active={frame.active}>
        {children}
      </ShellLayout>
    </FrameContext.Provider>
  );
}

/** A screen's crumbs and sidebar entry, in the frame when there is one. */
export function Shell({
  crumbs,
  active = "",
  children,
}: {
  crumbs: readonly Crumb[];
  active?: Active;
  children: ReactNode;
}) {
  const setFrame = useContext(FrameContext);
  const key = JSON.stringify([crumbs, active]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the key holds crumbs and active
  useLayoutEffect(() => {
    setFrame?.({ crumbs, active });
  }, [setFrame, key]);
  if (setFrame === null)
    return (
      <ShellLayout crumbs={crumbs} active={active}>
        {children}
      </ShellLayout>
    );
  return <>{children}</>;
}

function ShellLayout({
  crumbs,
  active,
  children,
}: {
  crumbs: readonly Crumb[];
  active: Active;
  children: ReactNode;
}) {
  const { api, session, go, signOut, cycle, themeButton, playbook, extras } =
    useStudio();
  const [busy, setBusy] = useState(false);
  // The error belongs to the screen it happened on, as when each screen had its own frame.
  const [failure, setFailure] = useState<{ text: string; at: string } | null>(
    null,
  );
  const error = failure?.at === window.location.hash ? failure.text : null;
  const artifacts = cycle.artifacts;
  const open =
    artifacts === null
      ? null
      : artifacts.filter(
          (a) =>
            isHypothesis(playbook, a) &&
            runOf(a, playbook.roles.learning)?.state !== "finished" &&
            knownValue(extras.forArtifact(a.id).decision) !== "stop",
        ).length;
  const fixes =
    artifacts === null
      ? null
      : artifacts.filter(
          (a) =>
            isFix(playbook, a) && a.flowRuns.some((r) => r.state === "running"),
        ).length;
  const can = (flow: string) =>
    cycle.flows !== null && canStartNew(cycle.flows, { label: "", flow });
  const start = (flow: string) => {
    setBusy(true);
    setFailure(null);
    void startFlow(api, session.token, flow, null).then((answer) => {
      setBusy(false);
      if (isApiRefusal(answer))
        setFailure({ text: refusalText(answer), at: window.location.hash });
      else go(answer);
    });
  };
  const item = (id: string, label: ReactNode, route: Route) => ({
    id,
    label,
    href: formatRoute(route),
    active: active === id,
    onSelect: () => go(route),
  });
  const sections: NavSection[] = [
    {
      id: "main",
      items: [
        item("home", "Home", { screen: "home" }),
        item("hypotheses", counted("Hypotheses", open), {
          screen: "hypotheses",
          state: null,
        }),
        item("learnings", "Learnings", {
          screen: "learnings",
          outcome: null,
          month: null,
        }),
        item("fixes", counted("Fixes", fixes), { screen: "fixes" }),
      ],
    },
  ];
  return (
    <AppShell
      brand={
        <>
          <span className="app-brand">
            <Logo height={18} />
            <span className="app-brand__product">Studio</span>
          </span>
          <span className="app-primary pb-starts">
            {can(playbook.roles.idea) ? (
              <Button
                disabled={busy}
                onClick={() => start(playbook.roles.idea)}
              >
                + New idea
              </Button>
            ) : null}
            {can(playbook.roles.fix) ? (
              <Button
                variant="secondary"
                disabled={busy}
                onClick={() => start(playbook.roles.fix)}
              >
                Quick fix
              </Button>
            ) : null}
          </span>
        </>
      }
      sections={sections}
      footer={
        <span className="pb-shell-foot">
          <a
            href={formatRoute({ screen: "config" })}
            className={`pb-foot-link${active === "settings" ? " is-active" : ""}`}
          >
            Settings
          </a>
          {extras.volume ? (
            <button
              type="button"
              className="pb-foot-link"
              aria-pressed={extras.volume.on}
              onClick={extras.volume.toggle}
            >
              High volume: {extras.volume.on ? "on" : "off"}
            </button>
          ) : null}
          <span className="pb-me">
            <Avatar initials={initials(session.username)} tone="purple" />
            <span>{session.username}</span>
          </span>
        </span>
      }
      breadcrumb={
        <Breadcrumb
          items={crumbs.map((crumb, index) => ({
            id: `c${index}`,
            label: crumb.label,
            ...(crumb.route
              ? {
                  href: formatRoute(crumb.route),
                  onSelect: () => crumb.route && go(crumb.route),
                }
              : {}),
          }))}
        />
      }
      topbarEnd={
        <span className="app-topbar-end">
          <LiveIndicator />
          {themeButton}
          <Button variant="quiet" onClick={signOut}>
            Sign out
          </Button>
        </span>
      }
    >
      {error ? (
        <div className="app-notice app-shell-notice">
          <FeedbackMessage title="Could not start" text={error} />
        </div>
      ) : null}
      {children}
    </AppShell>
  );
}

// The page: sign-in, or the signed-in screens by hash route.
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { isApiRefusal, type Session } from "../../domain/api.ts";
import { type ExtrasSource, studioOnly } from "../../domain/extras.ts";
import type { Live } from "../../domain/live.ts";
import { type PlaybookConfig, readPlaybook } from "../../domain/playbook.ts";
import { formatRoute, parseRoute, type Route } from "../../domain/route.ts";
import type { StudioApi } from "../../ports.ts";
import { Logo } from "./brand.tsx";
import { useCycle } from "./cycle-hook.ts";
import { TextInput } from "./kit/components.tsx";
import { Button } from "./kit/elements.tsx";
import playbookFile from "./playbook.json";
import { HomeScreen } from "./screens/Home.tsx";
import { HypothesesScreen } from "./screens/Hypotheses.tsx";
import { HypothesisScreen } from "./screens/Hypothesis.tsx";
import { HypothesisListScreen } from "./screens/HypothesisList.tsx";
import { LaunchScreen } from "./screens/Launch.tsx";
import {
  ConfigScreen,
  FixesScreen,
  LearningsScreen,
  QueueScreen,
} from "./screens/Lists.tsx";
import { QuestionScreen } from "./screens/Question.tsx";
import { StepScreen } from "./screens/Step.tsx";
import { VersionScreen } from "./screens/Version.tsx";
import { guarded, type SessionStore, sessionStore, signIn } from "./session.ts";
import { ShellFrame } from "./shell.tsx";
import { createStepDraftBook, type DraftStorage } from "./step-drafts.ts";
import { StudioContext } from "./studio.tsx";
import { type Theme, ThemeButton, useTheme } from "./theme.tsx";

export const UiRoot = ({
  theme = "light",
  children,
}: {
  theme?: Theme;
  children: ReactNode;
}) => (
  <div className="cz-ui" data-theme={theme} lang="en-US">
    {children}
  </div>
);

export function SignInView({
  notice,
  error,
  busy,
  onSubmit,
  themeButton = null,
}: {
  notice: string | null;
  error: string | null;
  busy: boolean;
  onSubmit: (username: string, password: string) => void;
  themeButton?: ReactNode;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  return (
    <main className="app-signin">
      {themeButton ? (
        <div className="app-signin__corner">{themeButton}</div>
      ) : null}
      <div className="app-signin__box">
        <div className="app-brand">
          <Logo height={26} />
          <span className="app-brand__product">Studio</span>
        </div>
        <section className="cz-card">
          <h1 className="cz-card__heading">Sign in</h1>
          {notice ? <p className="app-notice">{notice}</p> : null}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              onSubmit(username.trim(), password);
            }}
          >
            <TextInput
              label="Username"
              name="username"
              value={username}
              onChange={setUsername}
            />
            <TextInput
              label="Password"
              name="password"
              type="password"
              value={password}
              onChange={setPassword}
              {...(error ? { error } : {})}
            />
            <div>
              <Button
                type="submit"
                disabled={busy || username.trim() === "" || password === ""}
              >
                Sign in
              </Button>
            </div>
          </form>
        </section>
      </div>
    </main>
  );
}

function SignIn({
  api,
  store,
  notice,
  onSignedIn,
  themeButton,
}: {
  api: StudioApi;
  store: SessionStore;
  notice: string | null;
  onSignedIn: (session: Session) => void;
  themeButton: ReactNode;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <SignInView
      themeButton={themeButton}
      notice={notice}
      error={error}
      busy={busy}
      onSubmit={(username, password) => {
        setBusy(true);
        setError(null);
        void signIn(api, store, username, password).then((answer) => {
          setBusy(false);
          if ("kind" in answer) setError(answer.text);
          else onSignedIn(answer);
        });
      }}
    />
  );
}

function Screen({ route }: { route: Route }) {
  switch (route.screen) {
    case "hypotheses":
      return <HypothesesScreen only={route.state} />;
    case "hypothesis-list":
      return <HypothesisListScreen filters={route.filters} />;
    case "hypothesis":
      return <HypothesisScreen key={route.id} id={route.id} />;
    case "launch":
      return (
        <LaunchScreen
          key={formatRoute(route)}
          id={route.id}
          launch={route.launch}
        />
      );
    case "question":
      return (
        <QuestionScreen
          key={`${route.id}/${route.question}`}
          id={route.id}
          question={route.question}
          tab={route.tab}
        />
      );
    case "learnings":
      return <LearningsScreen outcome={route.outcome} month={route.month} />;
    case "queue":
      return <QueueScreen kind={route.kind} />;
    case "fixes":
      return <FixesScreen />;
    case "config":
      return <ConfigScreen />;
    case "step":
      return (
        <StepScreen
          key={`${route.flowRun}/${route.step}`}
          flowRun={route.flowRun}
          step={route.step}
        />
      );
    case "version":
      return (
        <VersionScreen
          key={`${route.flowRun}/${route.step}/${route.number}`}
          flowRun={route.flowRun}
          step={route.step}
          number={route.number}
        />
      );
    default:
      return <HomeScreen />;
  }
}

/** The page's clock; one function, so memos and effects that take it stay put. */
const systemNow = () => Date.now();

export function App({
  api,
  storage,
  draftStorage = storage,
  navigation = "",
  now = systemNow,
  themeStorage,
  extras = studioOnly,
  playbook: playbookSource = playbookFile,
  demo = false,
}: {
  /** The in-memory demo Studio: the live indicator says Demo instead of a connection state. */
  demo?: boolean;
  /** The playbook config (playbook.json); another workspace passes its own. */
  playbook?: unknown;
  api: StudioApi;
  /** What Studio's API does not carry yet; the demo passes fictitious values. */
  extras?: ExtrasSource;
  /** Where the theme choice is kept; the session storage by default. */
  themeStorage?: Pick<Storage, "getItem" | "setItem">;
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  draftStorage?: DraftStorage;
  navigation?: string;
  now?: () => number;
}) {
  const store = useMemo(() => sessionStore(storage, now), [storage, now]);
  const stepDrafts = useMemo(
    () => createStepDraftBook(draftStorage),
    [draftStorage],
  );
  useEffect(() => {
    const changed = (event: StorageEvent) => {
      if (event.storageArea === draftStorage) stepDrafts.refresh(event.key);
    };
    window.addEventListener("storage", changed);
    return () => window.removeEventListener("storage", changed);
  }, [draftStorage, stepDrafts]);
  const [session, setSession] = useState<Session | null>(() => store.read());
  const currentToken = useRef(session?.token ?? null);
  const updateSession = useCallback((next: Session | null) => {
    currentToken.current = next?.token ?? null;
    setSession(next);
  }, []);
  const [notice, setNotice] = useState<string | null>(null);
  const [hash, setHash] = useState(() => window.location.hash);
  const [live, setLiveState] = useState<Live | null>(null);
  useEffect(() => {
    const changed = () => setHash(window.location.hash);
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);
  const go = useCallback((route: Route) => {
    window.location.hash = formatRoute(route);
  }, []);
  const signedOut = useCallback(() => {
    updateSession(null);
    setNotice("Your session ended. Sign in again.");
  }, [updateSession]);
  const signedApi = useMemo(
    () => guarded(api, store, () => currentToken.current, signedOut),
    [api, store, signedOut],
  );
  const setLive = useCallback((next: Live | null) => setLiveState(next), []);
  const playbook = useMemo(
    () => readPlaybook(playbookSource),
    [playbookSource],
  );
  const route = useMemo(() => parseRoute(hash), [hash]);
  const cycle = useCycle(
    signedApi,
    session,
    navigation,
    route.screen === "hypothesis-list" || route.screen === "queue"
      ? route.screen
      : hash,
  );
  const theme = useTheme(themeStorage ?? storage);
  const themeButton = (
    <ThemeButton choice={theme.choice} onCycle={theme.cycle} />
  );
  if (!("roles" in playbook))
    return (
      <UiRoot theme={theme.theme}>
        <main className="pb-page">
          <h1 className="pb-title">Could not read the playbook</h1>
          <ul>
            {playbook.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </main>
      </UiRoot>
    );
  if (session === null)
    return (
      <UiRoot theme={theme.theme}>
        <SignIn
          themeButton={themeButton}
          api={api}
          store={store}
          notice={notice}
          onSignedIn={(next) => {
            updateSession(next);
            setNotice(null);
            if (route.screen === "sign-in") go({ screen: "home" });
          }}
        />
      </UiRoot>
    );
  return (
    <UiRoot theme={theme.theme}>
      <StudioContext.Provider
        value={{
          api: signedApi,
          session,
          stepDrafts,
          sessionIsCurrent: () =>
            currentToken.current === session.token &&
            store.read()?.token === session.token,
          go,
          signOut: () => {
            stepDrafts.clear(session.username);
            store.clearIfCurrent(session.token);
            updateSession(null);
            setNotice("You signed out.");
            void api.signOut(session.token).then((answer) => {
              if (
                currentToken.current === null &&
                isApiRefusal(answer) &&
                answer.code !== "unauthenticated"
              ) {
                setNotice("Signed out here. Studio could not end the session.");
              }
            });
          },
          live,
          setLive,
          now,
          cycle,
          themeButton,
          extras,
          playbook: playbook as PlaybookConfig,
          demo,
        }}
      >
        <ShellFrame key={session.token}>
          <Screen route={route} />
        </ShellFrame>
      </StudioContext.Provider>
    </UiRoot>
  );
}

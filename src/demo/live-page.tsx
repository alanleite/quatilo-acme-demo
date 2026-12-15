// The live demo's browser entry: the production App on the in-memory Studio
// adapter (live.ts), with the hero's timeline playing in this tab. Every tab
// has its own world: nothing is shared, sent or stored beyond the tab's
// session storage, which keeps only where the timeline stands.
import "../adapters/page/styles/tokens.css";
import "../adapters/page/styles/base.css";
import "../adapters/page/styles/elements.css";
import "../adapters/page/styles/components.css";
import "../adapters/page/styles/layout.css";
import "../adapters/page/styles/review.css";
import "../adapters/page/styles/app.css";
import "../adapters/page/styles/cycle.css";
import "../adapters/page/styles/brand.css";
import "../adapters/page/styles/app-shell.css";
import "../adapters/page/styles/playbook.css";
import "./live-bar.css";
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { App } from "../adapters/page/App.tsx";
import navigation from "../adapters/page/navigation.json" with { type: "text" };
import { sessionKey } from "../adapters/page/session.ts";
import { isApiRefusal } from "../domain/api.ts";
import { createLiveDemo } from "./live.ts";
import {
  settledSearch,
  speeds,
  startOf,
  type Timeline,
  timelineKey,
} from "./live-session.ts";
import { type Person, people, sceneRoute, scenes } from "./timeline.ts";

type Memory = Pick<
  Storage,
  "getItem" | "setItem" | "removeItem" | "key" | "length"
>;

function memoryStorage(): Memory {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
    key: (index) => [...items.keys()][index] ?? null,
    get length() {
      return items.size;
    },
  };
}

const tab = {
  read: (key: string) => {
    try {
      return window.sessionStorage.getItem(key);
    } catch {
      return null;
    }
  },
  write: (key: string, value: string | null) => {
    try {
      if (value === null) window.sessionStorage.removeItem(key);
      else window.sessionStorage.setItem(key, value);
    } catch {}
  },
};

const start = startOf(
  window.location.search,
  tab.read(timelineKey),
  Date.now(),
);
const demo = createLiveDemo({ originMs: start.originMs, speed: start.speed });
await demo.director.play(Date.now());
const keep = (timeline: Timeline) =>
  tab.write(timelineKey, JSON.stringify(timeline));
keep(start);
const here = `${window.location.pathname}${settledSearch(window.location.search)}`;
window.history.replaceState(
  null,
  "",
  `${here}${
    start.scene && ["", "#", "#/"].includes(window.location.hash)
      ? sceneRoute(start.scene, demo.director.ids)
      : window.location.hash
  }`,
);
setInterval(() => void demo.director.play(Date.now()), 500);

const drafts = memoryStorage();
async function sessionFor(person: Person): Promise<Memory> {
  const storage = memoryStorage();
  const session = await demo.world.api.signIn(person, "demo");
  if (!isApiRefusal(session))
    storage.setItem(sessionKey, JSON.stringify(session));
  return storage;
}
const firstSession = await sessionFor(start.person);

const names: Readonly<Record<Person, string>> = {
  maya: "Maya · product",
  leo: "Leo · engineering and product",
  sam: "Sam · engineering",
};

function reloadAt(search: string, hash: string) {
  window.location.assign(`${window.location.pathname}${search}${hash}`);
}

function DemoBar({
  person,
  onPerson,
}: {
  person: Person;
  onPerson: (person: Person) => void;
}) {
  const [open, setOpen] = useState(false);
  const restart = () => {
    tab.write(timelineKey, null);
    window.history.replaceState(null, "", `${here}#/`);
    window.location.reload();
  };
  return (
    <aside className="live-bar" aria-label="Demo controls">
      <div className="live-bar__row">
        <span className="live-bar__notice">Demo · fictitious data</span>
        <button type="button" onClick={restart}>
          Restart demo
        </button>
        <button
          type="button"
          aria-expanded={open}
          aria-label={open ? "Hide demo controls" : "Show demo controls"}
          onClick={() => setOpen(!open)}
        >
          {open ? "×" : "⋯"}
        </button>
      </div>
      {open ? (
        <div className="live-bar__panel">
          <label>
            Scene
            <select
              defaultValue=""
              onChange={(event) =>
                event.target.value &&
                reloadAt(
                  `?scene=${event.target.value}&speed=${start.speed}`,
                  "",
                )
              }
            >
              <option value="">Jump to a scene…</option>
              {scenes.map((scene) => (
                <option key={scene.id} value={scene.id}>
                  {scene.title}
                </option>
              ))}
            </select>
          </label>
          <label>
            Speed
            <select
              value={String(start.speed)}
              onChange={(event) =>
                reloadAt(`?speed=${event.target.value}`, window.location.hash)
              }
            >
              {speeds.map((speed) => (
                <option key={speed} value={String(speed)}>
                  {speed}×
                </option>
              ))}
            </select>
          </label>
          <fieldset>
            <legend>Signed in as</legend>
            {people.map((p) => (
              <button
                key={p}
                type="button"
                aria-pressed={p === person}
                title={names[p]}
                onClick={() => onPerson(p)}
              >
                {p.charAt(0).toUpperCase() + p.slice(1)}
              </button>
            ))}
          </fieldset>
          <p>
            A demonstration with fictitious data. The timeline and your changes
            live only in this tab; nothing is sent anywhere.
          </p>
        </div>
      ) : null}
    </aside>
  );
}

function Root() {
  const [current, setCurrent] = useState({
    person: start.person,
    storage: firstSession,
  });
  const choose = async (person: Person) => {
    const storage = await sessionFor(person);
    const now = JSON.parse(tab.read(timelineKey) ?? "null") as Timeline | null;
    keep({ ...(now ?? start), person });
    setCurrent({ person, storage });
  };
  return (
    <>
      {start.bar ? (
        <DemoBar person={current.person} onPerson={(p) => void choose(p)} />
      ) : null}
      <App
        key={current.person}
        api={demo.world.api}
        storage={current.storage}
        draftStorage={drafts}
        themeStorage={window.localStorage}
        navigation={navigation as unknown as string}
        demo
      />
    </>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<Root />);

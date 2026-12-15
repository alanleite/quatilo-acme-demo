// The demo's browser entry: Acme's fictitious store on in-memory Studio.
// Defaults to Leo; use ?user=maya to switch or ?scenario=mockup to add a
// mockup review. Never part of the production page.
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
import { createRoot } from "react-dom/client";
import { App } from "../adapters/page/App.tsx";
import navigation from "../adapters/page/navigation.json" with { type: "text" };
import { sessionKey } from "../adapters/page/session.ts";
import { createDemo } from "./demo.ts";
import { storedVolume } from "./extras.ts";

const params = new URLSearchParams(window.location.search);
const person = params.get("user") ?? "leo";
const volume = storedVolume(window.localStorage, () =>
  window.location.reload(),
);
const demo = createDemo({
  volume,
  mockup: params.get("scenario") === "mockup",
});
const demoExtras = demo.extras;
const memory = new Map<string, string>();
const storage = {
  getItem: (key: string) => memory.get(key) ?? null,
  setItem: (key: string, value: string) => void memory.set(key, value),
  removeItem: (key: string) => void memory.delete(key),
};
const session = await demo.world.api.signIn(person, "demo");
if (!("kind" in session)) storage.setItem(sessionKey, JSON.stringify(session));
setInterval(() => demo.world.advance(), 1000);

const root = document.getElementById("root");
if (root)
  createRoot(root).render(
    <App
      api={demo.world.api}
      storage={storage}
      draftStorage={window.localStorage}
      themeStorage={window.localStorage}
      navigation={navigation as unknown as string}
      extras={demoExtras}
    />,
  );

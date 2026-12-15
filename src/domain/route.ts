// The page's screens as hash routes: Home, the hypotheses' board, one
// hypothesis and its questions, Learnings, the queue of what waits for me,
// quick fixes and Settings; steps and versions keep their own routes.
import {
  filterParams,
  filtersFromParams,
  type ListFilters,
} from "./artifact-list.ts";
import {
  type HypothesisState,
  isQuestion,
  type QuestionId,
} from "./playbook.ts";

export type Tab = "product" | "engineering";

export type Route =
  | Readonly<{ screen: "sign-in" }>
  | Readonly<{ screen: "home" }>
  | Readonly<{ screen: "hypotheses"; state: HypothesisState | null }>
  | Readonly<{ screen: "hypothesis-list"; filters: ListFilters }>
  | Readonly<{ screen: "hypothesis"; id: string }>
  | Readonly<{ screen: "question"; id: string; question: QuestionId; tab: Tab }>
  | Readonly<{ screen: "launch"; id: string; launch: string }>
  | Readonly<{
      screen: "learnings";
      outcome: string | null;
      month: string | null;
    }>
  | Readonly<{ screen: "queue"; kind: string | null }>
  | Readonly<{ screen: "fixes" }>
  | Readonly<{ screen: "config" }>
  | Readonly<{ screen: "step"; flowRun: string; step: string }>
  | Readonly<{
      screen: "version";
      flowRun: string;
      step: string;
      number: number;
    }>;

const segment = (text: string): string | undefined => {
  try {
    const decoded = decodeURIComponent(text);
    return decoded === "" ? undefined : decoded;
  } catch {
    return undefined;
  }
};

const states: readonly string[] = [
  "defining",
  "decided",
  "building",
  "live",
  "learned",
  "stopped",
];

/** The route of a hash such as `#/hypothesis/a1/what?tab=engineering`; anything unknown is Home. */
export function parseRoute(hash: string): Route {
  const [path = "", query = ""] = hash.replace(/^#/, "").split("?");
  const params = new URLSearchParams(query);
  const parts = path
    .split("/")
    .filter((p) => p !== "")
    .map(segment);
  if (parts.some((p) => p === undefined)) return { screen: "home" };
  const [a, b, c, d, e, f] = parts as string[];
  const n = parts.length;
  if (n === 1 && a === "sign-in") return { screen: "sign-in" };
  if (n === 2 && a === "hypotheses" && b === "archived")
    return {
      screen: "hypothesis-list",
      filters: { ...filtersFromParams(params), archive: "archived" },
    };
  if (n === 1 && a === "hypotheses") {
    if (params.get("view") === "list")
      return { screen: "hypothesis-list", filters: filtersFromParams(params) };
    const state = params.get("state");
    return {
      screen: "hypotheses",
      state:
        state !== null && states.includes(state)
          ? (state as HypothesisState)
          : null,
    };
  }
  if (n === 2 && a === "hypothesis" && b !== undefined)
    return { screen: "hypothesis", id: b };
  if (n === 4 && a === "hypothesis" && b && c === "launches" && d)
    return { screen: "launch", id: b, launch: d };
  if (
    n === 3 &&
    a === "hypothesis" &&
    b !== undefined &&
    c !== undefined &&
    isQuestion(c)
  )
    return {
      screen: "question",
      id: b,
      question: c,
      tab: params.get("tab") === "engineering" ? "engineering" : "product",
    };
  if (n === 1 && a === "learnings")
    return {
      screen: "learnings",
      outcome: params.get("outcome"),
      month: params.get("month"),
    };
  if (n === 1 && a === "queue")
    return { screen: "queue", kind: params.get("kind") };
  if (n === 1 && a === "fixes") return { screen: "fixes" };
  if (n === 1 && a === "settings") return { screen: "config" };
  if (
    a === "flow-runs" &&
    b !== undefined &&
    c === "steps" &&
    d !== undefined
  ) {
    if (n === 4) return { screen: "step", flowRun: b, step: d };
    const number = Number(f);
    if (n === 6 && e === "versions" && Number.isInteger(number) && number > 0)
      return { screen: "version", flowRun: b, step: d, number };
  }
  return { screen: "home" };
}

const enc = encodeURIComponent;

const withQuery = (
  path: string,
  params: Readonly<Record<string, string | null>>,
) => {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== null) q.set(k, v);
  const s = q.toString();
  return s === "" ? path : `${path}?${s}`;
};

export function formatRoute(route: Route): string {
  switch (route.screen) {
    case "sign-in":
      return "#/sign-in";
    case "home":
      return "#/";
    case "hypotheses":
      return withQuery("#/hypotheses", { state: route.state });
    case "hypothesis-list":
      return route.filters.archive === "archived"
        ? withQuery("#/hypotheses/archived", {
            ...filterParams(route.filters),
            archive: null,
          })
        : withQuery("#/hypotheses", {
            view: "list",
            ...filterParams(route.filters),
          });
    case "hypothesis":
      return `#/hypothesis/${enc(route.id)}`;
    case "launch":
      return `#/hypothesis/${enc(route.id)}/launches/${enc(route.launch)}`;
    case "question":
      return withQuery(`#/hypothesis/${enc(route.id)}/${route.question}`, {
        tab: route.tab === "engineering" ? "engineering" : null,
      });
    case "learnings":
      return withQuery("#/learnings", {
        outcome: route.outcome,
        month: route.month,
      });
    case "queue":
      return withQuery("#/queue", { kind: route.kind });
    case "fixes":
      return "#/fixes";
    case "config":
      return "#/settings";
    case "step":
      return `#/flow-runs/${enc(route.flowRun)}/steps/${enc(route.step)}`;
    case "version":
      return `#/flow-runs/${enc(route.flowRun)}/steps/${enc(route.step)}/versions/${route.number}`;
  }
}

import { expect, test } from "bun:test";
import { activeFilters } from "../../src/domain/artifact-list.ts";
import { formatRoute, parseRoute, type Route } from "../../src/domain/route.ts";

test("every route formats to a hash that parses back to it", () => {
  const routes: Route[] = [
    { screen: "home" },
    { screen: "sign-in" },
    { screen: "hypotheses", state: null },
    { screen: "hypotheses", state: "building" },
    { screen: "hypothesis-list", filters: activeFilters },
    {
      screen: "hypothesis-list",
      filters: {
        archive: "all",
        flow: "custom flow",
        step: "custom-step",
        changed: "7d",
        needsMe: true,
        stopped: true,
      },
    },
    {
      screen: "hypothesis-list",
      filters: { ...activeFilters, archive: "archived", changed: "24h" },
    },
    { screen: "hypothesis", id: "a1" },
    { screen: "launch", id: "a / 1", launch: "l / 2" },
    { screen: "question", id: "a1", question: "what", tab: "product" },
    {
      screen: "question",
      id: "a1",
      question: "how-built",
      tab: "engineering",
    },
    { screen: "learnings", outcome: null, month: null },
    { screen: "learnings", outcome: "stopped", month: "2026-11" },
    { screen: "queue", kind: null },
    { screen: "queue", kind: "give-verdict" },
    { screen: "fixes" },
    { screen: "config" },
    { screen: "step", flowRun: "r1", step: "shape" },
    { screen: "version", flowRun: "r1", step: "shape", number: 2 },
  ];
  for (const route of routes)
    expect(parseRoute(formatRoute(route))).toEqual(route);
});

test("the playbook's paths", () => {
  expect(
    formatRoute({
      screen: "question",
      id: "a1",
      question: "how-it-ships",
      tab: "engineering",
    }),
  ).toBe("#/hypothesis/a1/how-it-ships?tab=engineering");
  expect(formatRoute({ screen: "hypotheses", state: "live" })).toBe(
    "#/hypotheses?state=live",
  );
  expect(formatRoute({ screen: "launch", id: "a1", launch: "l2" })).toBe(
    "#/hypothesis/a1/launches/l2",
  );
  expect(
    formatRoute({ screen: "learnings", outcome: "refuted", month: "2026-11" }),
  ).toBe("#/learnings?outcome=refuted&month=2026-11");
  expect(formatRoute({ screen: "queue", kind: "give-verdict" })).toBe(
    "#/queue?kind=give-verdict",
  );
  expect(formatRoute({ screen: "fixes" })).toBe("#/fixes");
  expect(formatRoute({ screen: "config" })).toBe("#/settings");
  const archived = {
    screen: "hypothesis-list",
    filters: { ...activeFilters, archive: "archived" },
  } as const;
  expect(formatRoute(archived)).toBe("#/hypotheses/archived");
  expect(parseRoute("#/hypotheses/archived")).toEqual(archived);
  expect(parseRoute("#/hypotheses/archived?archive=all&step=invalid")).toEqual(
    archived,
  );
  expect(
    parseRoute("#/hypotheses?view=list&step=ignored&changed=unknown"),
  ).toEqual({
    screen: "hypothesis-list",
    filters: activeFilters,
  });
});

test("anything unknown is Home", () => {
  expect(parseRoute("#/artifacts/a1")).toEqual({ screen: "home" });
  expect(parseRoute("#/how-it-works")).toEqual({ screen: "home" });
  expect(parseRoute("#/stages/upstream")).toEqual({ screen: "home" });
  expect(parseRoute("#/hypothesis/a1/does-not-exist")).toEqual({
    screen: "home",
  });
  expect(parseRoute("#/hypotheses?state=anything")).toEqual({
    screen: "hypotheses",
    state: null,
  });
  expect(parseRoute("#/%E0")).toEqual({ screen: "home" });
});

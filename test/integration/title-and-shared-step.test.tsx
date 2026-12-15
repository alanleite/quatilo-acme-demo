// Quatilo PR #59 through the real HTTP adapter, and two squares on one step
// rendered as the same screen.
import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createHttpStudioApi } from "../../src/adapters/http-studio-api.ts";
import { UiRoot } from "../../src/adapters/page/App.tsx";
import { knownComponents } from "../../src/adapters/page/fields.tsx";
import playbookFile from "../../src/adapters/page/playbook.json";
import {
  placeOf,
  type StepHandlers,
  StepView,
} from "../../src/adapters/page/screens/Step.tsx";
import { submitTitle } from "../../src/adapters/page/title.ts";
import { artifactIds as ids } from "../../src/demo/data.ts";
import { createDemo } from "../../src/demo/demo.ts";
import { isApiRefusal, type Step } from "../../src/domain/api.ts";
import {
  type PlaybookConfig,
  readPlaybook,
} from "../../src/domain/playbook.ts";
import { stepPage } from "../../src/domain/step-page.ts";

const config = readPlaybook(playbookFile) as PlaybookConfig;
const noop = () => {};

test("the title goes to Studio as typed: a blank one is Studio's 400, shown in English; a good one is 204", async () => {
  const sent: { method: string; url: string; body: string }[] = [];
  const api = createHttpStudioApi("/api", async (url, init) => {
    const body = String(init?.body ?? "");
    sent.push({ method: init?.method ?? "GET", url, body });
    return JSON.parse(body).title.trim() === ""
      ? new Response(
          JSON.stringify({
            error: { code: "invalid-request", message: "title: required" },
          }),
          { status: 400 },
        )
      : new Response(null, { status: 204 });
  });
  expect(await submitTitle(api, "t", "a1", "   ")).toBe(
    "Studio refused: the title cannot be empty.",
  );
  expect(await submitTitle(api, "t", "a1", "Delivery alert")).toBeNull();
  expect(sent).toEqual([
    { method: "PUT", url: "/api/artifacts/a1/title", body: '{"title":"   "}' },
    {
      method: "PUT",
      url: "/api/artifacts/a1/title",
      body: '{"title":"Delivery alert"}',
    },
  ]);
});

test("each square opens its own step: register is 'Why does it matter?', frame is 'How will we know it worked?'", async () => {
  const demo = createDemo({
    now: () => Date.parse("2026-12-09T12:00:00Z"),
    volume: null,
  });
  demo.world.advance();
  const api = demo.world.api;
  const session = await api.signIn("leo", "demo");
  if (isApiRefusal(session)) throw new Error(session.code);
  const artifact = await api.artifact(session.token, ids.deliveryTracking);
  if (isApiRefusal(artifact)) throw new Error(artifact.code);
  const run = artifact.flowRuns.find((r) => r.flow.id === "idea") ?? null;
  if (run === null) throw new Error("no idea run");
  const on: StepHandlers = {
    type: noop,
    leave: noop,
    comment: async () => true,
    react: noop,
    retry: noop,
    go: noop,
  };
  const screen = async (stepId: string) => {
    const step = (await api.step(session.token, run.id, stepId)) as Step;
    const page = stepPage(step, run, "leo", knownComponents, {});
    return renderToStaticMarkup(
      <UiRoot>
        <StepView
          step={step}
          run={run}
          page={page}
          drafts={{}}
          dropped={[]}
          error={null}
          busy={false}
          on={on}
          cycle={{
            subtitle: "Monthly order summary",
            meter: null,
            ...placeOf(config, "idea", stepId, page),
          }}
        />
      </UiRoot>,
    );
  };
  const register = await screen("register");
  const frame = await screen("frame");
  const heading = (m: string) => m.match(/<h1[^>]*>(.*?)<\/h1>/)?.[1];
  expect(heading(register)).toBe("Record an idea");
  expect(heading(frame)).toBe("Frame a bet");
  expect(register).toContain("Idea › Record an idea (1 of 2)");
  expect(register).toContain("Answers: Why does it matter?");
  expect(frame).toContain("Idea › Frame a bet (2 of 2)");
  expect(frame).toContain("Answers: How will we know it worked?");
  expect(frame).not.toMatch(/pb-focus|Strategy|Measurement|You came from/);
});

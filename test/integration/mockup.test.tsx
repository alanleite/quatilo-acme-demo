import { expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { createHttpStudioApi } from "../../src/adapters/http-studio-api.ts";
import { UiRoot } from "../../src/adapters/page/App.tsx";
import { knownComponents } from "../../src/adapters/page/fields.tsx";
import { DocBlock } from "../../src/adapters/page/kit/review.tsx";
import { mockupDocument } from "../../src/adapters/page/mockup-document.ts";
import {
  type StepHandlers,
  StepView,
} from "../../src/adapters/page/screens/Step.tsx";
import { VersionView } from "../../src/adapters/page/screens/Version.tsx";
import { createProxy } from "../../src/adapters/proxy.ts";
import { createDemo } from "../../src/demo/demo.ts";
import { mockupPath, mockupRun } from "../../src/demo/mockup.ts";
import { type ApiRefusal, isApiRefusal } from "../../src/domain/api.ts";
import { catalogRows } from "../../src/domain/cycle.ts";
import {
  mockupFile,
  mockupPoint,
  previewPoint,
} from "../../src/domain/mockup.ts";
import { stepPage, versionPage } from "../../src/domain/step-page.ts";

function ok<T>(answer: T | ApiRefusal): T {
  if (isApiRefusal(answer)) throw new Error(answer.code);
  return answer;
}

test("a mockup uses the exact listed HTML path and only recognizes points for that file", () => {
  const files = [{ path: "screens/Review.html", size: 70 }];
  expect(mockupFile("screens/Review.html", files)).toEqual(files[0]);
  expect(mockupFile("screens/review.html", files)).toBeUndefined();
  expect(mockupFile("https://fixture.test/Review.html", files)).toBeUndefined();
  expect(mockupFile({ path: files[0]?.path ?? "" }, files)).toBeUndefined();
  expect(
    mockupFile("screens/notes.txt", [{ path: "screens/notes.txt", size: 1 }]),
  ).toBeUndefined();

  expect(
    mockupPoint({ file: "preview.html", data: { x: 0, y: 1 } }, "preview.html"),
  ).toEqual({ x: 0, y: 1 });
  expect(
    mockupPoint(
      { file: "preview.html", data: { x: 0.7, y: 0.3 } },
      "other.html",
    ),
  ).toBeNull();
  expect(
    mockupPoint(
      { file: "preview.html", data: { x: 1.1, y: 0.5 } },
      "preview.html",
    ),
  ).toBeNull();
  expect(
    mockupPoint(
      { file: "preview.html", data: { component: "screen" } },
      "preview.html",
    ),
  ).toBeNull();
  expect(previewPoint(-0.1, 1.1)).toEqual({ x: 0, y: 1 });
});

test("mockup preview accepts a declared size of 1 MiB and rejects one byte over", () => {
  const file = { path: "preview.html", size: 1_048_576 };
  expect(mockupFile(file.path, [file])).toBe(file);
  expect(
    mockupFile(file.path, [{ ...file, size: file.size + 1 }]),
  ).toBeUndefined();
});

test("the sanitized document retains static content and strips navigation and executable markup", () => {
  const html = mockupDocument(`<!doctype html>
    <html><head>
      <meta http-equiv="refresh" content="0;url=/elsewhere">
      <base href="/elsewhere">
      <link rel="stylesheet" href="/fixture.css">
      <style>@import "/fixture.css"; h1 { color: red }</style>
    </head><body style="margin:0;/*">
      <h1 onclick="void 0">Static preview</h1>
      <script>document.body.dataset.probe = "ran"</script>
      <noscript><b>Static content</b></noscript>
      <a href="/elsewhere" ping="/out">Link text</a>
      <form action="/elsewhere"><input name="query" autofocus></form>
      <iframe src="/elsewhere"></iframe><object data="/elsewhere"></object>
      <svg><image href="/drawing"></image></svg><math><mi>a</mi></math>
      <img alt="External" src="/picture" srcset="/picture 1x">
      <img alt="Vector" src="data:image/svg+xml;base64,abc=">
      <img alt="Raster" src="data:image/png;base64,abc=">
      <p style="background: url(/picture)">More content</p>
    </body></html>`);

  expect(html).toContain(
    "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'",
  );
  expect(html.indexOf("Content-Security-Policy")).toBeLessThan(
    html.indexOf("@import"),
  );
  expect(html).toContain("<h1>Static preview</h1>");
  expect(html).toContain('style="overflow:hidden!important;margin:0;/*');
  expect(html).toContain('inert=""');
  expect(html).toContain("<b>Static content</b>");
  expect(html).toContain("<a>Link text</a>");
  expect(html).toContain('src="data:image/png;base64,abc="');
  for (const excluded of [
    'http-equiv="refresh"',
    "<base",
    "<link",
    "<script",
    "onclick",
    "<form",
    "autofocus",
    "<iframe",
    "<object",
    "<svg",
    "<math",
    "href=",
    "srcset=",
    'src="/picture"',
    "data:image/svg",
  ]) {
    expect(html).not.toContain(excluded);
  }
});

test("the authenticated file path and optional comment anchor survive the app proxy", async () => {
  const prefix = "/flow-runs/run%20one/steps/review%3F";
  const file = `${prefix}/versions/2/files/screens/card%20%231.html`;
  const reads: string[] = [];
  const comments: unknown[] = [];
  const studio = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      expect(request.headers.get("authorization")).toBe("Bearer reviewer");
      const { pathname, search } = new URL(request.url);
      expect(search).toBe("");
      if (request.method === "POST" && pathname === `${prefix}/comments`) {
        comments.push(await request.json());
        return Response.json({ id: "comment" }, { status: 201 });
      }
      reads.push(pathname);
      if (pathname === file)
        return new Response("<h1>Version 2</h1>", {
          headers: { "content-type": "text/html" },
        });
      return Response.json({ error: { code: "not-found" } }, { status: 404 });
    },
  });
  try {
    const proxy = createProxy(studio.url.href);
    const api = createHttpStudioApi("http://acme.test/api", (input, init) =>
      proxy(new Request(input, init)),
    );
    const getFile = (version: number, path: string) =>
      api.versionFile("reviewer", "run one", "review?", version, path);
    expect(await getFile(2, mockupPath)).toBe("<h1>Version 2</h1>");
    expect(await getFile(1, mockupPath)).toMatchObject({ code: "not-found" });
    expect(await getFile(2, "../elsewhere.html")).toMatchObject({
      code: "not-found",
    });
    expect(reads).toEqual([file, file.replace("/versions/2/", "/versions/1/")]);

    const anchor = { file: mockupPath, data: { x: 0.2, y: 0.7 } };
    await api.comment(
      "reviewer",
      "run one",
      "review?",
      2,
      "field",
      "Pinned",
      anchor,
    );
    await api.comment("reviewer", "run one", "review?", 2, "field", "Plain");
    expect(comments).toEqual([
      { version: 2, field: "field", text: "Pinned", anchor },
      { version: 2, field: "field", text: "Plain" },
    ]);
  } finally {
    studio.stop(true);
  }
});

test("the mockup demo revises without inheriting comments and retains preview bytes and pins in history", async () => {
  let now = Date.parse("2026-12-15T12:00:00Z");
  const { world } = createDemo({ mockup: true, now: () => now, roundMs: 1000 });
  const { api } = world;
  const leo = ok(await api.signIn("leo", "demo")).token;
  const maya = ok(await api.signIn("maya", "demo")).token;
  const review = async (token: string) =>
    ok(await api.step(token, mockupRun, "review"));
  expect(
    catalogRows(ok(await api.catalog(leo))).find(
      ({ name }) => name === "mockup",
    )?.props,
  ).toContain("value (JSON Schema, value)");
  expect(
    ok(await api.versionFile(leo, mockupRun, "review", 1, mockupPath)),
  ).toContain("Fictitious card · version 1");
  expect(
    ok(await api.versionFile(leo, mockupRun, "review", 2, mockupPath)),
  ).toContain("Fictitious card · version 2");
  expect(
    await ok(
      await api.downloadVersionFile(maya, mockupRun, "review", 1, mockupPath),
    ).text(),
  ).toContain("Fictitious card · version 1");
  expect(
    await ok(
      await api.downloadVersionFile(leo, mockupRun, "review", 2, mockupPath),
    ).text(),
  ).toContain("Fictitious card · version 2");

  const anchor = { file: mockupPath, data: { x: 0.3, y: 0.6 } };
  ok(
    await api.comment(leo, mockupRun, "review", 2, "mockup", "Pin v2", anchor),
  );
  expect((await review(maya)).current?.comments.at(-1)).toMatchObject({
    text: "Pin v2",
    anchor,
  });
  expect(
    await api.comment(leo, mockupRun, "review", 2, "mockup", "Empty file", {
      ...anchor,
      file: "",
    }),
  ).toMatchObject({ code: "not-found" });
  const selection = await review(leo);
  expect(selection.current?.generationFiles).toEqual([]);
  expect(
    ok(
      await api.react(
        leo,
        mockupRun,
        "review",
        2,
        "request-revision",
        selection.selectionRevision,
      ),
    ),
  ).toEqual({ state: "writing" });
  const [considered] = selection.consideredFiles ?? [];
  if (!considered) throw new Error("missing live selection");
  ok(
    await api.considerFile(
      maya,
      selection.artifact,
      considered.id,
      false,
      "exclude-during-generation",
    ),
  );
  now += 1000;
  const before = await review(maya);
  expect(before.current).toMatchObject({ number: 3, comments: [] });
  expect(before.consideredFiles).toEqual([]);
  expect(before.current?.generationFiles?.map((file) => file.id)).toEqual([
    considered.id,
  ]);
  expect(
    before.history.find((version) => version.number === 1)?.generationFiles,
  ).toMatchObject([{ name: "Fictitious research.txt" }]);
  expect(
    before.history.find((version) => version.number === 2)?.generationFiles,
  ).toEqual([]);
  expect(
    ok(await api.versionFile(maya, mockupRun, "review", 3, mockupPath)),
  ).toContain("Fictitious card · version 3");
  expect(
    await api.comment(leo, mockupRun, "review", 2, "mockup", "Stale", anchor),
  ).toMatchObject({ code: "stale-version" });
  expect(
    versionPage(before, 2, knownComponents, "maya")?.comments.mockup?.at(-1),
  ).toMatchObject({ text: "Pin v2", anchor });
  expect(
    versionPage(before, 1, knownComponents, "maya")?.comments.mockup?.[0]?.text,
  ).toBe("Pin on the first version only.");

  const history = versionPage(before, 2, knownComponents, "maya");
  if (!history) throw new Error("missing version");
  const markup = renderToStaticMarkup(
    <UiRoot>
      <VersionView
        step={before}
        version={history}
        go={() => {}}
        readFile={async (path) =>
          api.versionFile(maya, mockupRun, "review", history.number, path)
        }
      />
    </UiRoot>,
  );
  expect(markup).toContain("Loading preview…");
  expect(markup).toContain("Pin v2");
  expect(markup).toContain("Comment without a pin.");
  expect(markup).toContain("Comment with an anchor in another format.");
  expect(markup).not.toContain("Pin on the first version only.");
  expect(markup).not.toContain("cz-comment-trigger");
});

test("a missing preview leaves its raw field value and text comments readable", async () => {
  const { api } = createDemo({ mockup: true }).world;
  const me = ok(await api.signIn("leo", "demo")).token;
  const data = ok(await api.step(me, mockupRun, "review"));
  if (!data.current) throw new Error("missing current version");
  const step = { ...data, current: { ...data.current, files: [] } };
  const on: StepHandlers = {
    go: () => {},
    type: () => {},
    leave: () => {},
    comment: async () => true,
    react: () => {},
    retry: () => {},
    readFile: async () => {
      throw new Error("unlisted path was read");
    },
  };
  const markup = renderToStaticMarkup(
    <UiRoot>
      <StepView
        step={step}
        run={null}
        page={stepPage(step, null, "leo", knownComponents, {})}
        drafts={{}}
        dropped={[]}
        error={null}
        busy={false}
        on={on}
      />
    </UiRoot>,
  );
  expect(markup).toContain("HTML preview unavailable.");
  expect(markup).toContain(mockupPath);
  expect(markup).toContain("Comment with an anchor in another format.");
  expect(markup).toContain("cz-comment-trigger");
  expect(markup).not.toContain("Loading preview");
});

test("a draft from an earlier scope stays readable without a send or picking control", () => {
  const markup = renderToStaticMarkup(
    <UiRoot>
      <DocBlock
        title="Card"
        comment={{
          scope: '["run","review",2,"mockup","screens/card.html"]',
          state: {
            open: true,
            text: "The button was too small.",
            sending: false,
            scope: '["run","review",1,"mockup","screens/card.html"]',
            anchor: { file: "screens/card.html", data: { x: 0.34, y: 0.8 } },
          },
          update: () => {},
          submit: async () => true,
          disabled: false,
        }}
        renderBody={({ pick, anchor }) => (
          <p>{pick || anchor ? "Still tied to current version" : "Unlinked"}</p>
        )}
      />
    </UiRoot>,
  );
  expect(markup).toContain("The button was too small.");
  expect(markup).toContain("Discard draft");
  expect(markup).toContain("Unlinked");
  expect(markup).not.toContain("<textarea");
});

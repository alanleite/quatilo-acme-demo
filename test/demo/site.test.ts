// The live demo's static site and where a visitor's timeline starts: built
// for any base path, with no Studio, network call or production page change.
import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import { type Bundle, buildPage } from "../../src/adapters/bundle.ts";
import {
  settledSearch,
  startOf,
  timelineKey,
} from "../../src/demo/live-session.ts";
import {
  buildSite,
  liveEntry,
  siteFiles,
  siteProblems,
} from "../../src/demo/site.ts";
import { sceneById } from "../../src/demo/timeline.ts";

const bundle: Bundle = {
  html: "<title>Acme Studio</title><!--style--><!--script-->",
  js: "js",
  css: "css",
};

describe("live demo site", () => {
  test("links its script and styles under the base path, for Pages and a custom domain", () => {
    const relative = siteFiles(bundle);
    expect(relative["index.html"]).toContain('src="./app.js"');
    expect(relative["index.html"]).toContain('href="./app.css"');
    expect(relative["404.html"]).toBe(relative["index.html"] ?? "");
    expect(relative[".nojekyll"]).toBe("");
    expect(relative.CNAME).toBeUndefined();
    const pages = siteFiles(bundle, {
      base: "/quatilo-product-app/",
      cname: "demo.example.com",
    });
    expect(pages["index.html"]).toContain('src="/quatilo-product-app/app.js"');
    expect(pages.CNAME).toBe("demo.example.com\n");
  });

  test("refuses a base path or domain it cannot serve", () => {
    expect(siteProblems({ base: "/demo/" })).toEqual([]);
    expect(siteProblems({ base: "demo" })).toHaveLength(1);
    expect(siteProblems({ base: "https://example.com/" })).toHaveLength(1);
    expect(siteProblems({ cname: "not a domain" })).toHaveLength(1);
  });

  test("the live bundle runs on the in-memory Studio: no HTTP adapter, no fetch", async () => {
    const live = (await buildPage(liveEntry)) as Bundle;
    expect(Array.isArray(live)).toBe(false);
    expect(live.js).toContain("Delivery date on product pages");
    expect(live.js).not.toContain("Studio's answer was cut off");
    expect(live.js).not.toMatch(
      /\b(?:fetch|eval|Function|XMLHttpRequest|WebSocket|EventSource|sendBeacon)\s*\(/,
    );
    expect(live.js).not.toContain("git.acme.example");
  }, 30_000);

  test("the static site blocks connections and carries its bundled licenses", async () => {
    const files = await buildSite();
    if (Array.isArray(files)) throw new Error(files.join("\n"));
    const site = files as Readonly<Record<string, string>>;
    const page = site["index.html"] ?? "";
    const script = page.match(/<script>([\s\S]*?)<\/script>/)?.[1];
    if (!script) throw new Error("The theme script is missing.");
    const hash = createHash("sha256").update(script).digest("base64");
    expect(page).toContain('http-equiv="Content-Security-Policy"');
    expect(page).toContain(`script-src 'self' 'sha256-${hash}'`);
    expect(page).toContain("connect-src 'none'");
    expect(page).not.toContain("'unsafe-eval'");
    expect(site["404.html"]).toBe(page);
    expect(site["LICENSE.txt"]).toContain("Apache License");
    for (const dependency of [
      "react",
      "react-dom",
      "scheduler",
      "parse5",
      "entities",
    ])
      expect(site["THIRD_PARTY_NOTICES.txt"]).toContain(`${dependency}\n`);
  });
});

describe("a visitor's timeline", () => {
  const now = Date.parse("2026-12-08T12:00:00.000Z");

  test("a scene in the address starts there, as the scene's person", () => {
    const scene = sceneById("metrics");
    const start = startOf("?scene=metrics&speed=2", null, now);
    expect(start.scene?.id).toBe("metrics");
    expect(start.person).toBe(scene?.person ?? "maya");
    expect(start.originMs).toBe(now - ((scene?.at ?? 0) * 1000) / 2);
  });

  test("a reload goes on from the tab's own timeline; a new speed keeps the position", () => {
    const stored = JSON.stringify({
      originMs: now - 60_000,
      speed: 1,
      person: "leo",
    });
    expect(startOf("", stored, now)).toMatchObject({
      originMs: now - 60_000,
      speed: 1,
      person: "leo",
      scene: null,
    });
    expect(startOf("?speed=2", stored, now).originMs).toBe(now - 30_000);
  });

  test("a new tab starts at the beginning as Maya; bad values are ignored", () => {
    expect(startOf("?speed=9&user=eve&scene=nope", "{", now)).toMatchObject({
      originMs: now,
      speed: 1,
      person: "maya",
      scene: null,
      bar: true,
    });
    expect(startOf("?bar=hidden", null, now).bar).toBe(false);
  });

  test("the settled address keeps other parameters and drops the starting ones", () => {
    expect(settledSearch("?scene=end&speed=2&user=sam&bar=hidden")).toBe(
      "?bar=hidden",
    );
    expect(settledSearch("?scene=end")).toBe("");
    expect(timelineKey).toBe("acme-demo.timeline");
  });
});

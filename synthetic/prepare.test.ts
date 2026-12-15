import { afterEach, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { compileTarget, dockerfile, imageTag, sessionImage } from "./image.ts";
import {
  modelsYaml,
  opencodeJson,
  original,
  prepare,
  stepModels,
  within,
} from "./prepare.ts";

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0))
    rmSync(folder, { recursive: true, force: true });
});

const copy = () => {
  const folder = mkdtempSync(join(tmpdir(), "synthetic-prepare-"));
  folders.push(folder);
  writeFileSync(join(folder, "models.yaml"), "version: 1\n");
  writeFileSync(
    join(folder, "opencode.json"),
    JSON.stringify({
      autoupdate: false,
      permission: { bash: "allow" },
      provider: { openrouter: {} },
    }),
  );
  mkdirSync(join(folder, "flows"));
  writeFileSync(
    join(folder, "flows", "idea.yaml"),
    "version: 1\nid: idea\nsteps:\n  - id: frame\n",
  );
  return folder;
};

describe("prepare", () => {
  test("models.yaml selects the image and the synthetic model", () => {
    expect(Bun.YAML.parse(modelsYaml("acme-synthetic-session:abc"))).toEqual({
      version: 1,
      image: "acme-synthetic-session:abc",
      default: { model: "synthetic/main" },
      fallback: { model: "synthetic/main" },
    });
  });

  test("opencode.json keeps its settings and serves only the synthetic provider", () => {
    const config = JSON.parse(
      opencodeJson(
        JSON.stringify({ permission: { edit: "allow" }, provider: { a: {} } }),
      ),
    ) as Record<string, unknown>;
    expect(config.permission).toEqual({ edit: "allow" });
    expect(Object.keys(config.provider as object)).toEqual(["synthetic"]);
    expect(config.small_model).toBe("synthetic/main");
    expect(config).toMatchObject({
      autoupdate: false,
      share: "disabled",
      model: "synthetic/main",
      enabled_providers: ["synthetic"],
      provider: {
        synthetic: {
          npm: "@ai-sdk/openai-compatible",
          options: { baseURL: "http://127.0.0.1:18080/v1" },
          models: { main: {} },
        },
      },
    });
  });

  test("it writes the overlay into a copy", () => {
    const folder = copy();
    prepare(folder, "acme-synthetic-session:abc");
    expect(readFileSync(join(folder, "models.yaml"), "utf8")).toBe(
      modelsYaml("acme-synthetic-session:abc"),
    );
    const config = JSON.parse(
      readFileSync(join(folder, "opencode.json"), "utf8"),
    ) as Record<string, unknown>;
    expect(config.permission).toEqual({ bash: "allow" });
    expect(Object.keys(config.provider as object)).toEqual(["synthetic"]);
  });

  test("it refuses the repository's workspace and folders around it", () => {
    expect(() => prepare(original, "tag")).toThrow(/never workspace/);
    expect(() => prepare(join(original, "flows"), "tag")).toThrow(
      /never workspace/,
    );
    expect(() => prepare(join(original, ".."), "tag")).toThrow(
      /never workspace/,
    );
  });

  test("it refuses a folder that is not a workspace", () => {
    const folder = mkdtempSync(join(tmpdir(), "synthetic-prepare-"));
    folders.push(folder);
    expect(() => prepare(folder, "tag")).toThrow(/no models.yaml/);
  });

  test("it refuses steps that name their own model", () => {
    const folder = copy();
    writeFileSync(
      join(folder, "flows", "change.yml"),
      "id: change\nsteps:\n  - id: spec\n    session:\n      model: openrouter/x\n",
    );
    expect(() => prepare(folder, "tag")).toThrow(/change.yml: step spec/);
    expect(stepModels({ "a.yaml": "steps:\n  - id: x\n" })).toEqual([]);
    expect(
      stepModels({
        "a.yaml":
          "steps:\n  - id: x\n    session:\n      model: synthetic/main\n",
      }),
    ).toEqual([]);
  });

  test("it refuses a copy with configuration linked to another workspace", () => {
    const source = join(copy(), "models.yaml");
    const folder = copy();
    const destination = join(folder, "models.yaml");
    rmSync(destination);
    symlinkSync(source, destination);
    expect(() => prepare(folder, "tag")).toThrow(/independent regular file/);
    expect(readFileSync(source, "utf8")).toBe("version: 1\n");
  });

  test("within compares folders, not names", () => {
    expect(within("/a/b", "/a")).toBe(true);
    expect(within("/a", "/a")).toBe(true);
    expect(within("/ab", "/a")).toBe(false);
    expect(within("/a/../c", "/a")).toBe(false);
  });
});

describe("image", () => {
  test("it builds from the release's OpenCode image", () => {
    expect(dockerfile).toStartWith(`FROM ${sessionImage}\n`);
    expect(sessionImage).toMatch(
      /^ghcr\.io\/anomalyco\/opencode@sha256:43f16071/,
    );
  });

  test("the tag names its inputs", () => {
    expect(imageTag(["a"])).toMatch(/^acme-synthetic-session:[0-9a-f]{24}$/);
    expect(imageTag(["a"])).not.toBe(imageTag(["b"]));
  });

  test("the provider compiles for the image's architecture", () => {
    expect(compileTarget("arm64")).toBe("bun-linux-arm64-musl");
    expect(compileTarget("amd64")).toBe("bun-linux-x64-musl");
    expect(() => compileTarget("s390x")).toThrow();
  });
});

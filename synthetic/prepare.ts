import {
  existsSync,
  lstatSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { buildImage } from "./image.ts";

export const original = resolve(import.meta.dir, "..", "workspace");

export const model = "synthetic/main";

export function modelsYaml(image: string): string {
  return `# Every session runs on the scripted provider of synthetic/, inside its
# session image; no AI provider is called. Written by synthetic/prepare.ts.
version: 1
image: ${JSON.stringify(image)}
default:
  model: ${model}
fallback:
  model: ${model}
`;
}

export const syntheticProvider = {
  npm: "@ai-sdk/openai-compatible",
  name: "Synthetic (scripted, no AI)",
  options: {
    baseURL: "http://127.0.0.1:18080/v1",
    apiKey: "synthetic-not-a-key",
  },
  models: { main: { name: "Synthetic main" } },
};

export function opencodeJson(current: string): string {
  const config = JSON.parse(current) as Record<string, unknown>;
  const next: Record<string, unknown> = {
    ...config,
    autoupdate: false,
    share: "disabled",
    enabled_providers: ["synthetic"],
    provider: { synthetic: syntheticProvider },
    model,
    small_model: model,
  };
  delete next.disabled_providers;
  return `${JSON.stringify(next, null, 2)}\n`;
}

const real = (path: string) => (existsSync(path) ? realpathSync(path) : path);

export const within = (inner: string, outer: string): boolean => {
  const path = relative(outer, inner);
  return (
    path === "" ||
    !(path === ".." || path.startsWith(`..${sep}`) || isAbsolute(path))
  );
};

export function stepModels(
  documents: Readonly<Record<string, string>>,
): string[] {
  const found: string[] = [];
  for (const [file, text] of Object.entries(documents)) {
    const flow = Bun.YAML.parse(text) as {
      steps?: { id?: unknown; session?: { model?: unknown } }[];
    } | null;
    for (const step of flow?.steps ?? [])
      if (step.session?.model !== undefined && step.session.model !== model)
        found.push(
          `${file}: step ${String(step.id)} names ${String(step.session.model)}`,
        );
  }
  return found;
}

export function prepare(folder: string, image: string): void {
  const target = real(resolve(folder));
  const source = real(original);
  if (within(target, source) || within(source, target))
    throw new Error(
      `refusing ${target}: prepare a copy of workspace/, never workspace/ itself`,
    );
  for (const file of ["models.yaml", "opencode.json"]) {
    const path = join(target, file);
    if (!existsSync(path))
      throw new Error(`${target} has no ${file}; is it a copy of workspace/?`);
    const entry = lstatSync(path);
    if (!entry.isFile() || entry.nlink !== 1)
      throw new Error(`${path} must be an independent regular file`);
  }
  const documents = Object.fromEntries(
    ["flows", "executions"].flatMap((name) => {
      const folder = join(target, name);
      if (!existsSync(folder)) return [];
      return readdirSync(folder)
        .filter((file) => /\.ya?ml$/.test(file))
        .map((file) => [
          `${name}/${file}`,
          readFileSync(join(folder, file), "utf8"),
        ]);
    }),
  );
  const named = stepModels(documents);
  if (named.length > 0)
    throw new Error(
      `steps name models the synthetic provider does not serve:\n${named.join("\n")}`,
    );
  const config = join(target, "opencode.json");
  writeFileSync(config, opencodeJson(readFileSync(config, "utf8")));
  writeFileSync(join(target, "models.yaml"), modelsYaml(image));
}

if (import.meta.main) {
  const [folder, option, image, ...extra] = process.argv.slice(2);
  if (
    !folder ||
    folder.startsWith("--") ||
    extra.length > 0 ||
    (option !== undefined && (option !== "--image" || !image))
  ) {
    console.error(
      "usage: bun synthetic/prepare.ts <workspace copy> [--image <tag>]",
    );
    process.exit(2);
  }
  try {
    const tag = image ?? buildImage();
    prepare(folder, tag);
    console.log(`prepared ${resolve(folder)} with ${tag}`);
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exit(1);
  }
}

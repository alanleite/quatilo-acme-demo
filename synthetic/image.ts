import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export const sessionImage =
  "ghcr.io/anomalyco/opencode@sha256:43f16071bfdb76c734c30d9b93d56cbfd6702846f821ac28ada5d2dc386ba15a";

const source = join(import.meta.dir, "provider.ts");

export const entry = `#!/bin/sh
set -eu
export SYNTHETIC_UNEXPECTED_LOG=/tmp/synthetic-unexpected.log
/usr/local/bin/synthetic-provider &
exec opencode "$@"
`;

export const dockerfile = `FROM ${sessionImage}
COPY provider /usr/local/bin/synthetic-provider
COPY entry /usr/local/bin/synthetic-entry
RUN chmod 755 /usr/local/bin/synthetic-provider /usr/local/bin/synthetic-entry
ENTRYPOINT ["/usr/local/bin/synthetic-entry"]
`;

export function compileTarget(architecture: string): string {
  if (architecture === "arm64") return "bun-linux-arm64-musl";
  if (architecture === "amd64") return "bun-linux-x64-musl";
  throw new Error(`unsupported session image architecture: ${architecture}`);
}

export function imageTag(contents: readonly string[]): string {
  const hash = createHash("sha256")
    .update(JSON.stringify(contents))
    .digest("hex");
  return `acme-synthetic-session:${hash.slice(0, 24)}`;
}

function run(command: string, args: readonly string[]): string {
  const result = spawnSync(command, args, { encoding: "utf8" });
  if (result.status !== 0)
    throw new Error(
      `${command} ${args[0]} failed: ${result.stderr || result.stdout || result.error}`,
    );
  return result.stdout.trim();
}

export function buildImage(): string {
  const architecture = run("docker", [
    "image",
    "inspect",
    sessionImage,
    "--format",
    "{{.Architecture}}",
  ]);
  const target = compileTarget(architecture);
  const tag = imageTag([
    sessionImage,
    Bun.version,
    target,
    entry,
    dockerfile,
    readFileSync(source, "utf8"),
  ]);
  if (spawnSync("docker", ["image", "inspect", tag]).status === 0) return tag;

  const folder = mkdtempSync(join(tmpdir(), "acme-synthetic-image-"));
  try {
    writeFileSync(join(folder, "Dockerfile"), dockerfile);
    writeFileSync(join(folder, "entry"), entry);
    run("bun", [
      "build",
      "--compile",
      `--target=${target}`,
      source,
      "--outfile",
      join(folder, "provider"),
    ]);
    run("docker", [
      "build",
      "--network",
      "none",
      "--pull=false",
      "-t",
      tag,
      folder,
    ]);
    return tag;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

if (import.meta.main) console.log(buildImage());

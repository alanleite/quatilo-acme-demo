import {
  mkdir,
  readFile,
  rename,
  rmdir,
  stat,
  writeFile,
} from "node:fs/promises";
import { isAbsolute, join } from "node:path";

const staleLockMs = 30_000;

export async function stateFolder(folder: string | undefined): Promise<string> {
  if (!folder || !isAbsolute(folder))
    throw new Error("the state folder must be an absolute path");
  if (!(await stat(folder)).isDirectory())
    throw new Error("the state folder is not a folder");
  return folder;
}

export async function withLock<T>(
  folder: string,
  work: () => Promise<T>,
): Promise<T> {
  const lock = join(folder, "lock");
  for (let attempt = 0; ; attempt++) {
    try {
      await mkdir(lock);
      break;
    } catch (error) {
      if ((error as { code?: string }).code !== "EEXIST") throw error;
      const since = await stat(lock).then(
        (info) => Date.now() - info.mtimeMs,
        () => 0,
      );
      if (since > staleLockMs) await rmdir(lock).catch(() => undefined);
      else if (attempt >= 100) throw new Error("the state folder is busy");
      else await Bun.sleep(20);
    }
  }
  try {
    return await work();
  } finally {
    await rmdir(lock);
  }
}

export async function readJson(path: string, missing: unknown) {
  try {
    return JSON.parse(await readFile(path, "utf8")) as unknown;
  } catch (error) {
    if ((error as { code?: string }).code === "ENOENT") return missing;
    throw error;
  }
}

export async function writeJson(path: string, value: unknown) {
  const next = `${path}.next`;
  await writeFile(next, `${JSON.stringify(value, null, 2)}\n`);
  await rename(next, path);
}

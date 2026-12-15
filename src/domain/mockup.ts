import type { CommentAnchor, FileEntry, Json } from "./api.ts";

export type Point = Readonly<{ x: number; y: number }>;

const maxMockupBytes = 1024 * 1024;

export function mockupFile(
  value: Json,
  files: readonly FileEntry[],
): FileEntry | undefined {
  return typeof value === "string" && /\.html$/i.test(value)
    ? files.find(({ path, size }) => path === value && size <= maxMockupBytes)
    : undefined;
}

const coordinate = (value: Json | undefined): value is number =>
  typeof value === "number" && value >= 0 && value <= 1;

export function mockupPoint(
  anchor: CommentAnchor | undefined,
  path: string,
): Point | null {
  if (anchor?.file !== path || !anchor.data) return null;
  const { x, y } = anchor.data;
  return coordinate(x) && coordinate(y) ? { x, y } : null;
}

const unit = (value: number) =>
  Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

export const previewPoint = (x: number, y: number): Point => ({
  x: unit(x),
  y: unit(y),
});

// WCAG AA in both themes: every pair of text and background the brand tokens
// make (src/adapters/page/styles/brand.css), read from the file.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const css = readFileSync(
  resolve(import.meta.dir, "../src/adapters/page/styles/brand.css"),
  "utf8",
);

function block(selector: string): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  if (start < 0) throw new Error(`no block ${selector}`);
  const body = css.slice(start, css.indexOf("\n}", start));
  const vars: Record<string, string> = {};
  for (const m of body.matchAll(/(--[\w-]+):\s*([^;]+);/g))
    vars[m[1] as string] = (m[2] as string).trim();
  return vars;
}

const light = block(".cz-ui");
const dark = { ...light, ...block('.cz-ui[data-theme="dark"]') };

function resolveColor(theme: Record<string, string>, name: string): string {
  let value = theme[name];
  for (let i = 0; value?.startsWith("var(") && i < 5; i++)
    value = theme[value.slice(4, -1).trim()];
  if (value === undefined || !/^#[0-9a-f]{6}$/i.test(value))
    throw new Error(`${name} is not a hex color: ${value}`);
  return value;
}

const channel = (hex: string, i: number) => {
  const c = Number.parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16) / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};
const luminance = (hex: string) =>
  0.2126 * channel(hex, 0) +
  0.7152 * channel(hex, 1) +
  0.0722 * channel(hex, 2);
export const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (hi + 0.05) / (lo + 0.05);
};

const surfaces = [
  "--cz-canvas",
  "--cz-surface",
  "--cz-surface-sunken",
  "--cz-hover",
];
const texts = [
  "--cz-ink",
  "--cz-ink-soft",
  "--cz-text",
  "--cz-muted",
  "--cz-faint",
  "--cz-placeholder",
  "--cz-disabled-fg",
  "--cz-accent-ink",
];
const pairs: readonly (readonly [string, string])[] = [
  ...texts.flatMap((t) => surfaces.map((s) => [t, s] as const)),
  ["--cz-on-accent", "--cz-accent"],
  ["--cz-on-accent", "--cz-accent-hover"],
  ["--cz-accent-ink", "--cz-accent-soft"],
  ["--cz-ink", "--cz-accent-soft"],
  ...["neutral", "purple", "green", "amber", "red", "blue", "peach"].map(
    (tone) => [`--cz-${tone}-fg`, `--cz-${tone}-bg`] as const,
  ),
  ["--cz-feedback-title", "--cz-feedback-bg"],
  ["--cz-feedback-text", "--cz-feedback-bg"],
  ["--cz-feedback-confirmed-title", "--cz-feedback-confirmed-bg"],
  ["--cz-feedback-confirmed-text", "--cz-feedback-confirmed-bg"],
  ["--cz-ink-soft", "--cz-code-bg"],
];

describe.each([
  ["light", light],
  ["dark", dark],
] as const)("%s theme", (_name, theme) => {
  test.each(pairs.map((p) => [...p]))("%s on %s has AA contrast", (fg, bg) => {
    expect(
      contrast(resolveColor(theme, fg), resolveColor(theme, bg)),
    ).toBeGreaterThanOrEqual(4.5);
  });

  test("focus and state marks stand out from the background (3:1)", () => {
    for (const mark of [
      "--cz-focus",
      "--cz-input-line",
      "--cz-green-fg",
      "--cz-red-fg",
      "--cz-amber-fg",
      "--cz-blue-fg",
    ])
      for (const bg of ["--cz-canvas", "--cz-surface", "--cz-surface-sunken"])
        expect(
          contrast(resolveColor(theme, mark), resolveColor(theme, bg)),
        ).toBeGreaterThanOrEqual(3);
  });
});

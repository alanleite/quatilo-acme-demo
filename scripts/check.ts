// The whole gate, in order: types, lint and format, tests, build.
const steps: readonly (readonly [string, readonly string[]])[] = [
  ["types", ["bun", "x", "tsc", "-p", "."]],
  ["lint", ["bun", "x", "biome", "check", "."]],
  ["tests", ["bun", "test"]],
  ["build", ["bun", "scripts/build.ts"]],
];

for (const [name, command] of steps) {
  const started = performance.now();
  const result = Bun.spawnSync([...command], {
    stdout: "inherit",
    stderr: "inherit",
  });
  const seconds = ((performance.now() - started) / 1000).toFixed(1);
  if (result.exitCode !== 0) {
    console.error(`check: ${name} failed (${seconds} s)`);
    process.exit(result.exitCode || 1);
  }
  console.error(`check: ${name} ok (${seconds} s)`);
}
console.error("check: ok");

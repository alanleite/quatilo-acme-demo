# Store launch simulators

These are local implementations of Quatilo's version 1 capability plugins. They return the real plugin responses while keeping inputs and side effects on disk. They require Bun and use no provider accounts, network endpoints or secrets.

```sh
bun simulators/seed.ts "$trial/workspace"
```

Run this once against a fresh disposable copy of [`workspace/`](../workspace/README.md). The command copies package manifests and code into `node_modules/@acme/` under the copy so the Quatilo loader can resolve them without a registry or external symlinks. It also creates an untracked `.env` with five absolute state directory paths; an existing `.env` is refused. If setup is interrupted, start with a fresh copy.

The seeded environment is `test`. Flag `checkout` controls the `checkout` experiment for service `api`, with `control` and `treatment` variants. The synthetic product metric is `orders`, the checkout guardrail is `errors`, and the service guardrail is `api-errors`.

Each capability has its own folder under `.simulators/` in the copy:

- `deploy`: `state.json` records deployment and rollback operation IDs and versions.
- `flags`: `inventory.json` lists known flags; `state.json` records percentage and experiment-target changes.
- `experiments`: `state.json` records configuration and end operations; `readings.json` contains per-variant results. A given experiment and fictional subject always map to the same bucket.
- `metrics`: `inventory.json` lists known metrics, and `readings.json` stores the observations. Samples are summarized over `[windowStart, windowEnd)` and weighted by sample count.
- `alerts`: `alert-<operation-hash>.json` records each sent alert locally.

Readings are seeded at one-minute intervals for 30 minutes from the current time, or from an explicit ISO timestamp passed after the workspace path. Choose a time that covers the observation window. The plugins refuse a window that has not ended and cannot report evidence for a window containing no readings. When exercising a later window, adjust the fixtures in the disposable copy; they are recorded samples rather than a live metric generator.

Each package has a `package.json` declaring the capability, entry and environment variable; `src/main.ts` handles requests and connects storage, `src/disk.ts` handles local file access, and the capability's namesake source file decides the response. Metrics and experiments each include `src/readings.ts` so both packages can summarize observations without external dependencies. `seed.ts` installs the packages and writes the sample fixture. `simulators.test.ts` exercises operation replay, evidence timing and all five capabilities using disposable state.

```sh
bun test simulators
```

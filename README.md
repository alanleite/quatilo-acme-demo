# Quatilo Product App

Acme Studio is a working example of a company's own app on top of
[Quatilo](https://github.com/alanleite/quatilo). It gives a product team one place
to record ideas, weigh evidence, approve specs and rollout plans, follow
implementation, and read results. The app runs on Bun and React; its example
workspace tells Quatilo what to run.

## Quick start

**See the app first.** With Bun 1.4.5 installed:

```sh
bun install --frozen-lockfile
bun run demo
```

Open <http://localhost:4401>. The [live demo](#live-demo) plays a scripted
story on fictitious data, in your browser, with no Studio behind it. Changes
reset when you restart the demo.

**Connect to a real Studio.** Install Quatilo from its release bundle, following
the instructions below. Then, from this repository:

```sh
bun install --frozen-lockfile
bun run serve --studio http://127.0.0.1:4310 --port 4400
```

Visit <http://127.0.0.1:4400>. Sign in with a Studio account for a username in
the [example team](workspace/teams/team.yaml). Start **New idea**, describe what
you saw, and send it for review. When the revised version comes back, approve
it and review the bet card. Continue with **Bet** and then **Change** on the same
hypothesis. Use the Product and Engineering accounts separately where two
people are required. Approving the spec freezes both `spec.md` and
`rollout.json`; approving the implementation plan finishes the Change flow
and triggers the example listener. With the scripted provider, stop at spec
approval; the example repositories are placeholders.

## Install Quatilo for this app

This example targets [Quatilo v0.1.0](https://github.com/alanleite/quatilo/releases/tag/v0.1.0)
with the official [`install.sh`](https://github.com/alanleite/quatilo/blob/v0.1.0/install.sh).
The installer requires the published release assets. See the
[installation requirements](https://github.com/alanleite/quatilo/blob/v0.1.0/docs/architecture/distribution.md#installing)
for Docker, the user service manager, and the tools used to verify the release.

From this repository, prepare a copy of `workspace/`. Choose a path Docker can
bind-mount; with Docker in a VM, choose a folder shared with that VM.

```sh
TRIAL="$(mktemp -d "$HOME/acme-quatilo.XXXXXX")"
cp -R workspace "$TRIAL/workspace"
mkdir -m 700 "$TRIAL/credentials"
bun simulators/seed.ts "$TRIAL/workspace"
```

Pull the session image the release's Runner uses:

```sh
docker pull ghcr.io/anomalyco/opencode@sha256:43f16071bfdb76c734c30d9b93d56cbfd6702846f821ac28ada5d2dc386ba15a
```

For a real provider, put its key file directly in the credentials directory
(for the example workspace, `"$TRIAL/credentials/openai"`), as the
[workspace guide](workspace/README.md) explains. For scripted responses with no
provider keys, keep the credentials directory empty and also run
`bun synthetic/prepare.ts "$TRIAL/workspace"` ([synthetic guide](synthetic/README.md)). If you already ran
that guide's setup, reuse its prepared directories.

```sh
curl -fsSL https://raw.githubusercontent.com/alanleite/quatilo/v0.1.0/install.sh \
  -o "$TRIAL/install.sh"
QUATILO_ROOT="$TRIAL" sh "$TRIAL/install.sh" --version v0.1.0 --port 4310

"$TRIAL/install/current/quatilo" user add maya --data "$TRIAL/install"
"$TRIAL/install/current/quatilo" user add leo --data "$TRIAL/install"
```

The CLI prompts for each password. Choose free ports if you have an existing
installation (`--port`, `--web-port`, `--database-port`); point the app at the
Studio port you actually selected. Keep the app on loopback for a local trial.
Deploy behind HTTPS when serving real accounts remotely.

## What to keep and what to adapt

Acme is a fictional digital product company with an online store. Acme's name,
wordmark, colors, people, store examples, metrics, service names and simulator
data are interchangeable. The reusable part is the experience: one artifact
per hypothesis; a three-by-three **Define → Build → Launch** playbook;
independent evidence and decisions; a reviewed spec and rollout; and a queue
for work that needs the signed-in person. A short **Fix** lane handles bugs.
The lifecycle terms are **Defining**, **Decided**, **Building**, **Live**,
**Learned** and **Stopped**. A **bet** is a testable product choice, a **spec**
describes what changes, and a **rollout** is the approved machine-readable
launch definition for that change.

1. Add your team, roles and accounts; adapt the flows, catalog and skills in
   [`workspace/`](workspace/README.md).
2. Map flow, step and field IDs to the cards and routes in
   [`playbook.json`](src/adapters/page/playbook.json) and
   [`navigation.json`](src/adapters/page/navigation.json). Keep each step in a
   single playbook square. Replace the wordmark and theme in
   [`brand.tsx`](src/adapters/page/brand.tsx) and
   [`brand.css`](src/adapters/page/styles/brand.css).
3. Replace the sample repositories and simulator providers with your own code
   host and capability providers before approving implementation plans for real
   services. The included simulator data represents no production outcome.

## Build your own Studio client

The small [Bun server](src/main.ts) serves the app and forwards `/api/*` to the
configured Studio, stripping `/api`. It forwards the bearer header and streams
responses on the same origin as the page. The
[HTTP adapter](src/adapters/http-studio-api.ts) implements the app's
[`StudioApi` port](src/ports.ts); the demo and tests can replace it.

- **Authenticate and load configuration.** `POST /sessions` returns an
  expiring bearer token. `DELETE /sessions` ends it. Read `GET /flows` and
  `GET /catalog` for available flows, steps, and the field components.
- **Find or start work.** `GET /v1/artifacts` has cursor-paginated summaries,
  including `needsMe=true`. `POST /flow-runs` starts a flow on a new or existing
  artifact. Read `GET /artifacts/{id}` for the artifact's flow runs, executable
  actions, and launches.
- **Render and submit a step.** Read `GET /flow-runs/{id}/steps/{step}` and
  offer the actions it returns. Save inputs, post comments, and send reactions
  with the version the person saw. Include the displayed `selectionRevision`
  in reactions. Read approved files from their exact version. The client
  sanitizes HTML mockups and renders them in a sandboxed iframe.
- **Follow activity.** Collection and artifact update streams tell the app to
  refresh; artifact events are a separate history and stream that resume after
  the last position. A `202` from an execution or launch decision means the
  request was recorded; the refreshed projection tells you what happened.

The [Studio architecture and API overview](https://github.com/alanleite/quatilo/blob/v0.1.0/docs/architecture/studio.md#studio-api)
and [API contract](https://github.com/alanleite/quatilo/blob/v0.1.0/specs/007-studio/contracts/api.md)
document the request and response shapes. Studio owns authentication,
permissions, field validation, approval rules and rollout validity.

## Live demo

The live demo is the production app on an in-memory adapter of the
[`StudioApi` port](src/ports.ts) ([`src/demo/live.ts`](src/demo/live.ts)),
chosen at build time. The adapter keeps Studio's rules for every button,
including its live update streams, and a script
([`src/demo/timeline.ts`](src/demo/timeline.ts)) plays a hypothesis from an
idea to a learning: AI rounds arrive, Maya and Leo approve the spec, Leo pins
comments on the mockup, the execution merges, the launch observes its
guardrails, the A/B comparison is recorded, Sam promotes the treatment and
Maya reads the result. Other hypotheses and quick fixes wait at every
stage around it.

Each browser tab runs its own Studio and timeline. Nothing is shared between
visitors or sent anywhere; the tab's session storage keeps only where the
timeline stands, so a reload goes on from there. The page has no credentials,
no Studio and no network calls. Sign-in is simulated: pick Maya, Leo or Sam in
the demo controls, or sign in on the app's own form with any password.

- `bun run demo [--host <address>] [--port <n>]` serves the static site
  locally, on 127.0.0.1:4401 unless told otherwise.
- `bun run build:demo [--out <folder>] [--base <path>] [--cname <domain>]`
  writes the static site to `dist/site/`: `index.html`, `404.html`, `app.js`,
  `app.css`, license notices, `.nojekyll` and an optional `CNAME`. The static
  pages set a Content Security Policy that blocks network connections and
  dynamic code evaluation. The default base `./` works
  on `<user>.github.io/<repository>/` and on a custom domain; routes are
  hashes, so no server routing is needed.
- The address picks the start: `?scene=<id>` jumps to a scene,
  `?speed=0.5|1|2|4` sets the pace, `?user=maya|leo|sam` the person, and
  `?bar=hidden` hides the demo notice for clean captures. The notice's
  **Restart demo** returns to the beginning; its menu jumps to a scene,
  changes the speed or the person.
- [The demo script](docs/demo-script.md) lists every scene with its URL,
  clicks and framing, for screenshots and recordings.

`bun run demo serve` still serves the design preview with the fictitious
extras Studio's API lacks (`src/demo/page.tsx`).

**Publish on GitHub Pages.** [`.github/workflows/pages.yml`](.github/workflows/pages.yml)
builds the site on every pull request and push to `main`, and deploys only when
the repository variable `DEMO_PAGES_DEPLOY` is `true`. To publish, set the
Pages source to GitHub Actions, then set that variable. `DEMO_BASE` and
`DEMO_CNAME` are optional repository variables for an absolute base path and
a custom domain.

## Checks and license

`bun run check` runs TypeScript, Biome, tests and the production/demo build;
the tests build the live demo's page too.
GitHub Actions runs the same command. Tests use synthetic data and need no AI
provider credentials.

See [the synthetic guide](synthetic/README.md#proof-in-studio) for the
disposable walkthrough from the first idea through the spec's two approvals.

Licensed under [Apache-2.0](LICENSE).

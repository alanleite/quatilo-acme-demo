# Try real Studio rounds without AI keys

The synthetic provider is a deterministic OpenAI-compatible endpoint inside the
Runner's session container. OpenCode runs the release's `write` tool with
`path` and `content` arguments to save Studio's round files. The provider
listens on container loopback and needs no host port, credentials, or external
AI service.

## Prepare a disposable workspace

From this repository, with Bun and Docker running:

```sh
docker pull ghcr.io/anomalyco/opencode@sha256:43f16071bfdb76c734c30d9b93d56cbfd6702846f821ac28ada5d2dc386ba15a
trial="$(mktemp -d "$HOME/acme-quatilo.XXXXXX")"
cp -R workspace "$trial/workspace"
mkdir "$trial/credentials"
bun simulators/seed.ts "$trial/workspace"
image="$(bun synthetic/image.ts)"
bun synthetic/prepare.ts "$trial/workspace" --image "$image"
```

The first pull fetches the release's OpenCode image. Bun may also fetch its
Linux compiler target on the first build for that architecture. The Docker
build itself uses the local base image with build networking disabled. The
`acme-synthetic-session:<hash>` tag identifies the image inputs; build it in
the Docker engine the Runner will use.

Preparation changes the copy's `models.yaml` and `opencode.json`. It selects
`synthetic/main` for the default, fallback and title models and replaces the
provider configuration. The original workspace is left intact. If a step selects
its own model, remove that override from the copy and retry. Leave
`"$trial/credentials"` empty and use the prepared workspace, empty credentials
folder, and a new data directory under `"$trial"` in the
[Quatilo setup instructions](../README.md#install-quatilo-for-this-app).

## Proof in Studio

Create accounts for Maya (`maya`, Product) and Leo (`leo`, Engineering and Product). For
the proof, use a returning shopper who leaves checkout after re-entering a
saved address. Record the idea, request a revision with the required answers,
approve it and review the bet card. In Bet, record observations and a build
verdict, request consolidation, then approve the evidence and decision using
the accounts required by the workspace. Start Change on the same hypothesis.

The spec should show a one-page checkout and a static preview. Its files must
include `spec.md` and `rollout.json`; with two approvals covering Product and
Engineering, Studio freezes that pair on the approved version. The rollout
targets `api` in `test` behind `checkout`, with product metric `orders`,
treatment guardrail `errors`, a 50/50 split and a 10-minute window checked
every five minutes. `api-errors` is the service guardrail, declared separately
in `services/api.yaml`.

The examples are fixed: the provider consolidates submitted answers but does
not reason over new evidence or follow arbitrary review comments. Code
implementation, validation, and merge sessions are outside this proof;
stop after spec approval if you are exercising only the review path. A
malformed or unsupported provider request returns HTTP 400 with a short
reason, logged in the session container. No prompts or keys are logged by the
provider.

## Check without installing Quatilo

```sh
bun test synthetic
bun synthetic/smoke.ts
```

The Docker smoke test runs the pinned OpenCode with networking disabled.
Using the workspace's actual `change/spec` field declarations, it checks
that OpenCode writes the fields, preview and approval pair, and checks the
rollout against the release's contract rules and the simulator metrics.

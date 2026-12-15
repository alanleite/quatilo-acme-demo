# Acme's Quatilo workspace

Acme is an imaginary online store. This workspace matches Acme Studio's playbook and targets Quatilo v0.1.0. Maya Chen represents product, Leo Park can review for product or engineering, and Sam Rivera represents engineering.

## Run a disposable copy

This uses `quatilo up`, which runs Quatilo in the foreground and registers no services; the [root guide](../README.md#install-quatilo-for-this-app) uses the managed `quatilo install` instead. From the app repository root, set `BUNDLE` to the absolute path of a folder where you extracted the whole release archive (`tar -xzf quatilo-<platform>.tar.gz -C "$BUNDLE"`). Use a working Docker engine and a temporary folder Docker can mount. The ports below are examples; use free ports.

```sh
trial="$(mktemp -d "$HOME/.acme-trial.XXXXXX")"
cp -R workspace "$trial/workspace"
mkdir -p "$trial/credentials/ai-providers"

docker pull ghcr.io/anomalyco/opencode@sha256:43f16071bfdb76c734c30d9b93d56cbfd6702846f821ac28ada5d2dc386ba15a
bun simulators/seed.ts "$trial/workspace"
bun synthetic/prepare.ts "$trial/workspace"

"$BUNDLE/quatilo" up --workspace "$trial/workspace" \
  --credentials "$trial/credentials/ai-providers" --data "$trial/data" \
  --port 14311 --database-port 15432 --web-port 14312
```

`synthetic/prepare.ts` builds a local scripted session image from the pinned default unless given `--image <tag>`. Leave `credentials/ai-providers` empty. `quatilo up` and `quatilo install` validate the workspace before starting anything and name the file and property that fail. See [the synthetic guide](../synthetic/README.md) for the image and review exercise.

Keep `quatilo up` running. From another terminal with the same `trial` and `BUNDLE` values:

```sh
"$BUNDLE/quatilo" user add maya --data "$trial/data"
"$BUNDLE/quatilo" user add leo --data "$trial/data"
"$BUNDLE/quatilo" user add sam --data "$trial/data"
bun run serve --studio http://127.0.0.1:14311 --port 14400
```

Sign in at `http://127.0.0.1:14400`. Try a returning shopper's checkout idea: enter the initial observation, ask for a revision to structure it, approve the framing, and record the evidence. Use two distinct reviewers spanning both roles for the evidence, decision and spec steps, and stop once the spec has its two approvals. Approving the plan finishes Change and starts the `implement` execution, so do that only after replacing the sample repositories with your own, configuring code-host credentials and a real AI provider. The simulators cover the five launch capabilities, not the code host. `seed.ts` records 30 minutes of readings from the time it runs; to exercise a launch window later, pass its start as the second argument (`bun simulators/seed.ts <copy> <ISO time>`).

### Clean up the disposable run

Stop the app and `quatilo up` with Ctrl-C. Quatilo stops its child processes and removes its PostgreSQL container. To discard the trial permanently, remove its named Docker volume with `docker volume rm <name>`, using the exact `quatilo-up-…` name printed after `Starting PostgreSQL`, and delete the disposable `$trial` directory. Keep both if you want to resume the trial later.

## Prepare a copy for a real provider

From the app repository root, choose a new directory that Docker can mount:

```sh
setup="$(mktemp -d "$HOME/acme-quatilo.XXXXXX")"
cp -R workspace "$setup/workspace"
mkdir -p "$setup/credentials/ai-providers"
bun simulators/seed.ts "$setup/workspace"
```

Save the OpenAI key in `$setup/credentials/ai-providers/openai` outside the workspace. Pass `--workspace "$setup/workspace"` and `--credentials "$setup/credentials/ai-providers"` to the [managed install command](../README.md#install-quatilo-for-this-app). The Runner mounts the directory passed to `--credentials` directly at `/run/secrets/ai-providers`, matching the file reference in `opencode.json`. Keep the copied `models.yaml` and `opencode.json` as shipped for this OpenAI setup.

Set your own service repositories and code-host credentials before trying a real implementation. This setup still uses simulated launch capabilities; connect real providers before using their readings for an actual rollout.

## Files

- `README.md`: setup and this inventory.
- `.gitignore`: excludes local plugin state, package installation and workspace environment values.
- `.opencode/.gitignore`: required Runner sentinel; excludes OpenCode's generated files.
- `catalog.yaml`: the fields Studio and the app agree on: `text`, `textarea` and a `mockup` attachment path.
- `studio.yaml`: round time and context limits and the instructions file to use.
- `round.md`: shared round procedure, including how to use reviewer snapshots and write `fields.json`.
- `models.yaml`: default and fallback model selection. Synthetic preparation replaces it in the copy.
- `opencode.json`: provider declaration and mounted credential reference; no credential value. Synthetic preparation replaces the provider in the copy.
- `teams/team.yaml`: the three accounts and their review roles.
- `services/api.yaml`: the store backend, also the service with an `api-errors` launch guardrail.
- `services/web.yaml`: the store frontend; its dependency on `api` sets the merge order when both change.
- `plugins/plugins.yaml`: five version 1 simulator declarations; `simulators/seed.ts` installs the packages and generates the private `.env` named in [the simulator guide](../simulators/README.md).
- `flows/idea.yaml`: observation and hypothesis framing; the registration output supplies the artifact title.
- `flows/bet.yaml`: assumption test, separate reviewer verdicts and a direction to ratify.
- `flows/change.yaml`: shopper-facing spec, rollout, optional static preview and engineering plan.
- `flows/learning.yaml`: people enter actual observations first; a revision produces a reading for product review.
- `flows/fix.yaml`: standalone fault report and engineering repair plan.
- `executions/implement.yaml`: implementation, validation with bounded rework, and a merge gate tied to the approved rollout.
- `listeners/implement-after-change.yaml`: starts `implement` on the same artifact when its `change` finishes.

Each skill is at `.opencode/skills/<name>/SKILL.md`:

- `structure-idea`: organizes submitted observations into a reviewable idea.
- `frame-bet`: drafts the first falsifiable bet.
- `revise-bet-card`: refines the bet on review.
- `plan-evidence`: chooses and describes an assumption test.
- `revise-evidence`: revises the test or summarizes the verdicts people submitted.
- `consolidate-decision`: drafts the verdict and rationale.
- `revise-decision`: incorporates feedback on that rationale.
- `write-spec`: produces the first spec, static mockup and rollout contract.
- `revise-spec`: updates the three spec files together.
- `write-plan`: prepares a plan grounded in the declared services.
- `revise-plan`: updates engineering sequencing and checks.
- `read-result`: compares observed results to the criteria agreed before launch.
- `structure-fix`: prepares a concise fault report.
- `plan-fix`: connects the repair, regression check and recovery signal.
- `revise-fix-plan`: updates the repair after engineering review.
- `implement-plan`: applies the approved plan inside prepared service repositories.
- `validate-change`: checks the prepared code against the approved spec.

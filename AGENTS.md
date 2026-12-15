# Agent guidance

This repository is an example of a company's own product app on top of Quatilo's Studio API, with an example workspace. Read `README.md` first.

- Bun only: `bun install`, `bun run <script>`, `bun x <tool>`. All code is TypeScript.
- `bun run check` is the gate: types, Biome, tests and build. CI runs the same command.
- The app talks to Quatilo only through the Studio API. It never reads PostgreSQL or Quatilo's internal facts, and it never decides permissions: it shows the actions the API returns and lets Studio refuse.
- Code layout: decisions in a pure domain (`src/domain/`, `src/executions/`), infrastructure behind ports (`src/ports.ts`, `src/adapters/`), fakes for tests (`src/testing/`). No classes.
- Keep the app's workspace mappings in `src/adapters/page/playbook.json` and `navigation.json`. A workspace with other flows gets other JSON files.
- AI-written HTML (mockups) is shown only in a sandboxed iframe, sanitized first.
- Demo data (`src/demo/`) is fictitious and never part of the production build; `test/build.test.ts` checks it.
- `workspace/` must stay valid for the Quatilo release named in `README.md`; `workspace/README.md` documents every file and must change with them.
- `synthetic/` and `simulators/` exist so the example runs without AI tokens or real providers. Never put credentials, real customer data or machine-specific paths in this repository.
- Interface, code, comments, tests and docs are in English.

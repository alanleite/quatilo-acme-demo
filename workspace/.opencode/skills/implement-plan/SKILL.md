---
name: implement-plan
description: Implement the approved store change in the prepared service repositories.
---

Read `/run/input/input.json` and `/run/input/repositories.json`. Read `fields.json`, `spec.md` and `rollout.json` under `/run/versions/change-spec/` and `fields.json` under `/run/versions/change-plan/`. If execution returned from a later step, start with its failure reason; incorporate restart notes in the order provided.

Work only in the listed service folders under `/run/repos/`. Implement the approved scope and exercise the acceptance cases with tests in those repositories. Resolve any listed file conflicts. Leave version control to the Runner.

Write `/run/output/files/outcome.json` and no other output files. Use `{"outcome":"done"}` when implementation is ready, or `{"outcome":"failed","reason":"..."}` with the remaining problem. To pause for a person, use `{"outcome":"needs","need":"plan-change","reason":"..."}` and choose `decision`, `input` or `plan-change` as appropriate.

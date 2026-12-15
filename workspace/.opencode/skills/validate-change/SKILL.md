---
name: validate-change
description: Run acceptance checks on the prepared store change.
---

Read `/run/input/input.json`, `/run/input/repositories.json`, the approved files under `/run/versions/change-spec/`, and `/run/versions/change-plan/fields.json`. From the listed checkout folders under `/run/repos/`, run the service checks documented by each repository. Trace the spec's acceptance cases to passing checks. Leave source files untouched.

Write only `/run/output/files/outcome.json`. Use `{"outcome":"done"}` when the checks pass and cover the acceptance cases or `{"outcome":"failed","reason":"..."}` with the failing command or case. For a blockage requiring a person, write `{"outcome":"needs","need":"input","reason":"..."}`; `decision` and `plan-change` are also valid needs.

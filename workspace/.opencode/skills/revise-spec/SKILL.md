---
name: revise-spec
description: Apply review feedback and keep the specification and rollout in agreement.
---

Start from the latest submitted notes and prior spec fields. Translate accepted feedback into concrete acceptance cases; update metrics and timing wherever a reviewer changed a threshold. Use the version 1 contract in the `write-spec` skill.

Write `spec.md` with the complete revised specification. Write `rollout.json` with the full updated rollout, including unchanged settings. Write `mockup.html` showing the approved direction of the interface so far, with inline CSS, no scripts or remote resources. Keep the declared `mockup` field pointed at `mockup.html`.

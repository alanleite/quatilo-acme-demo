---
name: write-spec
description: Specify a testable shopper change and its rollout.
---

Use the approved bet. Identify the new shopper behavior, one success measure, guardrail thresholds, test timing, and concrete acceptance cases. Keep implementation details out of this step. Write `spec.md` as a read-through of the requirements.

Write `rollout.json` as a version 1 object. Use `checkout` for `area`, `flag`, and the experiment name, `api` for `service`, and `test` for `environment` in the simulator exercise. The `experiment` contains `name`, `variants` (`control`, `treatment`), `allocations` (`50`, `50`), and `treatment` (the second variant). `productMetric` has `name` (`orders`), `minimumSample` (100), and `anomalyRules` (an array). `protectionMetrics` is a nonempty array; give `errors` the same three keys and add `worseWhen: "higher"` and `absoluteLimit: 0.01`. Set `minimumWindowMinutes` to 10 and `checkEveryMinutes` to 5. Set `decisionCriteria` to a concrete comparison with control. Set `irreversibleEffects` to an array of objects with `description` and `responsible`, or an empty array if no effects survive rollback. The API's `api-errors` guardrail is configured in the service, so leave it out of `protectionMetrics`.

Write `mockup.html` as a representative static checkout screen. Use inline CSS, no scripts or remote resources, and fit the screen within 768 by 512 pixels. Set the declared `mockup` field's value to `mockup.html`; use only imaginary products and shopper details.

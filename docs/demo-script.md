# Demo script

How to capture screenshots and recordings of the [live demo](../README.md#live-demo):
one hypothesis, **Delivery date on product pages**, goes from an idea to a
learning while Maya (product), Leo (engineering and product) and Sam
(engineering) work on it. Every number, person and pull request is fictitious.

> **Nota em português.** Este roteiro serve para gravar as cenas da
> apresentação do Quatilo. Cada cena abre direto pelo endereço
> (`?scene=<id>`), sempre no mesmo estado. Grave em 1440x900 (desktop) ou
> 390x844 (celular); use `&bar=hidden` para esconder o aviso de demonstração
> nas capturas e **Restart demo** (ou recarregue com `?scene=start`) para
> regravar do zero.

## Before you record

- Start the demo with `bun run demo`, or open the published site. Add
  `--host <address> --port <n>` to reach it from another machine on the
  network.
- Each scene opens in a known state from its address, for example
  `http://localhost:4401/?scene=approval`. The page opens the scene's screen,
  signed in as the scene's person, and the story plays on from there.
- `&speed=2` or `&speed=4` shortens waits; `&speed=0.5` slows a recording.
  The times below are at speed 1.
- `&user=maya|leo|sam` overrides the person. Approval panels read differently
  for each person: Leo sees "Approve" while Maya sees "You approved".
- `&bar=hidden` hides the demo strip above the page. Keep it on
  anything shown to the public as a live product.
- To record again from the start, press **Restart demo** or load
  `?scene=start`. A reload without `scene` continues where the tab was.
- The hero's id is `d0000000-0000-4000-8000-000000000004` in every fresh tab,
  so its screens also open directly, such as
  `#/hypothesis/d0000000-0000-4000-8000-000000000004`.

## Framing

| Device | Viewport | Notes |
| --- | --- | --- |
| Desktop | 1440x900 at 1x or 2x | Sidebar, content and the approval panel fit side by side. Crop below the top bar when the breadcrumbs are not needed. |
| Mobile | 390x844 at 2x or 3x, touch | One column: the top navigation, then the step, then the approval panel further down. Scroll to the panel or the mockup before capturing. |

## Scenes

Each scene lists its address, who to watch as, what happens and when, the
clicks for a recording and the best frame. Seconds count from the scene's
start at speed 1.

### 1. Home — `?scene=start` (Maya)

The home page with what needs Maya, stopped executions and the hypotheses by
state. Nothing moves yet; the hero appears 3 seconds later.

- Click **Hypotheses** for the board of every hypothesis, **Learnings** for
  what the team learned.
- Frame: desktop, whole viewport.

### 2. Idea — `?scene=idea` (Maya)

Maya records the idea on **Record an idea**: its title as she creates it,
what she saw at 2 s, who is affected and the evidence at 4 s. She approves at 7 s, and the
step finishes; AI starts framing the bet.

- Frame: desktop, the form's first three answers.

### 3. AI frames the bet — `?scene=framing` (Maya)

**Frame a bet** shows AI writing, then version 1 arrives at about 5 s with the
problem, the proposed change, the signal of success and the riskiest
assumption. Maya approves at 11 s and the Idea flow finishes.

- Frame: desktop; the "AI is writing" state for 4 seconds, then the version.

### 4. Evidence and decision — `?scene=bet` (Leo)

AI proposes the five-second test; at 10 s Maya records what she observed and
her verdict, at 13 s Leo does. Maya approves at 15 s and Leo at 17 s; AI then
writes the decision, and both approve it by 29 s. Meanwhile, at 21 s, Sam
records a stopped execution of **Export order history as CSV** as resolved.

- Frame: desktop, the approval panel at 1 of 2 after Maya's approval
  (about 16 s).

### 5. Spec — `?scene=spec` (Leo)

The **Change** flow starts and AI writes **Define the change** for 6 s:
what shoppers will see, the product signal, guardrails, when to revert, the
observation schedule, acceptance examples and the product page preview, with
`spec.md` and `rollout.json` among its files. At 10 s Maya comments on the
product signal.

- Frame: desktop, the step's header with "Written by" and the first fields.

### 6. Two approvals, one so far — `?scene=approval` (Leo)

Maya has approved version 1; the panel shows **1 of 2**, "Waiting for
approval from engineering", with Leo's **Approve** and **Request changes**.

- Frame: desktop, the whole viewport: the spec on the left and the approval
  panel on the right. Mobile: scroll to the approval panel.

### 7. Commented mockup — `?scene=mockup` (Maya)

Scroll to **Product page preview**. Leo pins a comment on the delivery date at
1 s ("Put the cut-off on the same line…") and on Add to cart at 7 s; Sam
comments on the experiment at 12 s. At 17 s Leo requests changes and AI writes
version 2 for 6 s: the date and the cut-off now share one line. Maya approves
version 2 at 28 s and Leo at 31 s; the spec finishes and AI starts the plan.

- Clicks for a recording: scroll to the preview before 1 s; after 23 s click
  **Version 2** in the history if the page stayed on version 1.
- Frame: desktop, the preview with both numbered pins and the comments below
  it (about 14 s). The preview is a desktop-sized page: on a phone it is
  clipped and the pins fall outside it, so record this scene on desktop.

### 8. Plan — `?scene=plan` (Sam)

**Plan the implementation** arrives at about 2 s: the endpoint in `api`, the
date line in `web`, the tests and the engineering risk. Sam comments at 5 s
and approves at 9 s; the Change flow finishes and the execution starts.

- Frame: desktop, the plan's sequence and Sam's comment.

### 9. Execution — `?scene=execution` (Sam)

**Is it good enough?** follows the execution **Deliver the approved change**:
implement (0–14 s), the pull requests `api #42` and `web #57` at 15 s,
validate (16–26 s), then merge, waiting for a code review from 28 s to 35 s;
both pull requests merge at 36 s and 38 s and the run finishes at 40 s.

- Frame: desktop, the steps with their states; capture at 30 s for the
  review wait and at 42 s for the merged run.

### 10. Launch — `?scene=launch` (Sam)

The launch screen: the title with **Refresh launch** beside it, then
**Queued** in the Product page area, **Starting** at 4 s while the experiment
setup and the exposure through the flag are requested and confirmed (5–10 s),
and **Observing** at 12 s with the exposure start, the next check and the end
of the two-hour minimum window.

- Frame: desktop, the stage line and the facts below the title.

### 11. Metrics and guardrails — `?scene=metrics` (Sam)

**Guardrail evidence** draws one chart per protection metric from the
launch's protection checks: page errors for A (control) and B (treatment),
and the api's service-wide error rate, each with its limit as a red dashed
line and the exposure shaded. A check arrives every 10 seconds of demo time,
each covering the next quarter of an hour of the two-hour exposure: the
lines grow point by point, and the treatment edges up around the fourth
check while staying well under its limit. The window ends at 72 s; a
**Window ends** marker closes the shaded exposure. **Latest check** below the
charts lists the last readings with their samples, minimums and rules.

- Record from 0 to 75 s to show the lines growing; `&speed=2` halves it.
- Frame: desktop, the page-errors chart with its legend. Mobile: scroll to the
  first chart; it scales to the width.

### 12. A/B decision — `?scene=comparison` (Sam)

**A/B comparison** shows add-to-cart for both groups as bars on one axis:
A (control) 0.081 and B (treatment) 0.094, about 19,000 samples each, with the
part of B beyond A highlighted. Below them, the group cards and **Difference
B − A: +0.013 (+16% relative to A)**, then the approved criterion. Sam can
promote, turn the exposure off or ask for a new check. The script promotes at
14 s with a note; the treatment reaches 100% and the experiment ends by 20 s
(**Treatment promoted**, and a **Promoted** marker on the charts).

Studio records the comparison once the window ends; it carries values, samples
and the difference, not an interval, so the page draws none. With several
comparisons, such as after a recheck, a chart of the product metric over
time appears above the bars; this story records one.

- To decide yourself, open the scene with `&speed=0.5` and click **Promote
  treatment to 100%** before the script does; write a note and confirm.
- Frame: desktop, the A/B comparison block. Mobile: the bars keep the width;
  the cards stack.

### 13. Result and learning — `?scene=result` (Maya)

**Interpret the outcome** opens empty. Maya writes the measured result at 4 s
and her own reading at 7 s, then sends it for review at 11 s; AI writes the
reading for 6 s: outcome **confirmed**, what the evidence supports, what to do
now and the follow-up questions. Maya approves at 30 s.

- Frame: desktop, the reading's four answers (about 20 s).

### 14. Learned — `?scene=end` (Maya)

The hypothesis page: **Learned** on the state line, the playbook's nine
questions with seven answered by people, AI and the Orchestrator, and the
decision. **Learnings**
lists it next to the team's earlier learnings.

- Mobile: the state line and the playbook squares stack in one column.

- Frame: desktop, the header and the Define row; scroll for Build and Launch.

## Other states worth a capture

| Address | Person | What it shows |
| --- | --- | --- |
| `?scene=bet&user=sam#/hypothesis/a0000019-0000-4000-8000-000000000000/good-enough` | Sam | **Export order history as CSV**: a merge stopped with one of two pull requests merged, shown as **Resolved** once Sam records it, about 21 s in. |
| `?scene=start#/queue` | Maya | The queue of what waits for the signed-in person. |
| `?scene=start#/settings` | Maya | Settings: the workspace's flows with their steps and approval rules, and where each playbook answer comes from. |
| `?scene=start#/hypothesis/a0000011-0000-4000-8000-000000000000` | Sam | **One-page checkout**: launches on hold, queued behind another and waiting for a decision. |
| `?scene=end#/learnings` | Maya | Learnings: the learned hypotheses by month, the hero first. |

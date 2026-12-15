// Performs a reaction plan (src/domain/step-page.ts): each save in order,
// waiting for Studio's answer; then reads the step again and reacts only when
// Studio still offers that reaction on that version (its actions can change
// once inputs are saved), else answers why not without reacting.
import {
  type ApiRefusal,
  apiRefusal,
  isApiRefusal,
  type StepState,
} from "../../domain/api.ts";
import type { ReactionPlan } from "../../domain/step-page.ts";
import type { StudioApi } from "../../ports.ts";

export async function performReaction(
  api: StudioApi,
  token: string,
  flowRun: string,
  step: string,
  plan: ReactionPlan,
  shownSelectionRevision?: number,
  beforeWrite: () => ApiRefusal | null = () => null,
): Promise<ApiRefusal | Readonly<{ state: StepState }>> {
  for (const save of plan.saves) {
    const blocked = beforeWrite();
    if (blocked !== null) return blocked;
    const saved = await api.saveInput(
      token,
      flowRun,
      step,
      save.field,
      plan.version,
      save.value,
    );
    if (isApiRefusal(saved)) return saved;
  }
  if (plan.saves.length > 0) {
    const read = await api.step(token, flowRun, step);
    if (isApiRefusal(read)) return read;
    if (read.selectionRevision !== shownSelectionRevision)
      return apiRefusal(
        409,
        "stale-selection",
        "the considered files have changed",
      );
    if (
      read.current?.number !== plan.version ||
      !read.actions.includes(plan.react)
    )
      return {
        kind: "api-refusal",
        status: 409,
        code: "reaction-not-offered",
        message:
          "Your answers were saved, but this action is no longer available. The page was refreshed.",
        problems: [],
      };
  }
  const blocked = beforeWrite();
  if (blocked !== null) return blocked;
  return api.react(
    token,
    flowRun,
    step,
    plan.version,
    plan.react,
    shownSelectionRevision,
  );
}

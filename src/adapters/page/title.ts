// A person's title for a hypothesis (Quatilo PR #59). The page sends what was
// typed as it is: Studio, not the page, refuses an empty title.
import { isApiRefusal } from "../../domain/api.ts";
import { refusalText } from "../../domain/refusal.ts";
import type { StudioApi } from "../../ports.ts";

/** Sends the title; null once Studio took it, else what the page says. */
export async function submitTitle(
  api: Pick<StudioApi, "renameArtifact">,
  token: string,
  artifact: string,
  title: string,
): Promise<string | null> {
  const answer = await api.renameArtifact(token, artifact, title);
  if (!isApiRefusal(answer)) return null;
  return answer.code === "invalid-request"
    ? "Studio refused: the title cannot be empty."
    : refusalText(answer);
}

import type { ApiRefusal } from "./api.ts";

const sentences: Readonly<Record<string, string>> = {
  unreachable: "Studio is not responding.",
  "invalid-request": "Invalid request.",
  unauthenticated: "Your session ended. Sign in again.",
  "not-found": "Not found.",
  "stale-version": "A newer version arrived; the screen already shows it.",
  "stale-selection":
    "The file selection changed. Check the current files before reacting again.",
  "artifact-archived": "The hypothesis is archived and is read-only.",
  "artifact-not-archived": "The hypothesis is not archived.",
  "artifact-busy":
    "There is still work in progress or a result being processed on this hypothesis.",
  "file-too-large": "The file exceeds the 10 MB limit.",
  "library-full": "The library reached its limit of considered files or space.",
  "invalid-file-name": "Choose a valid file name, without paths.",
  "unsupported-file": "File type not accepted or invalid content.",
  "operation-conflict":
    "This identifier was already used for another operation.",
  "round-writing": "AI is writing a new version.",
  "round-failed": "AI failed on this version. Ask again before continuing.",
  "step-finished": "Step finished; it no longer changes.",
  "step-waiting": "Waiting for the previous step.",
  "not-an-input": "This field belongs to AI.",
  "required-input": "Fill in the required answers before reacting.",
  "no-revision-skill":
    "This step does not take revisions: adjust your answers and approve.",
  "round-not-failed": "There is no failure to retry.",
  "flow-run-going": "A flow is already in progress on this initiative.",
  "flow-already-ran": "This flow already ran on this initiative.",
  "requirements-unmet": "Depends on other flows:",
  "invalid-value": "Invalid value for the field.",
  "workspace-invalid": "Invalid catalog or flow in the workspace.",
  "not-allowed": "You do not have permission for that.",
  "executions-unavailable": "Studio's API does not show executions yet.",
  "execution-running": "An execution is already in progress.",
  "execution-not-running": "This execution already finished.",
  "execution-run-going":
    "An execution is already in progress or stopped on this hypothesis.",
  "restart-mode-unavailable": "For now, it can only run from scratch.",
  "role-required": "You do not have permission to run it again.",
};

/** What the page says when Studio refused something. */
export function refusalText(refusal: ApiRefusal): string {
  const sentence = sentences[refusal.code];
  const base =
    sentence ??
    (refusal.message === ""
      ? `Refused by Studio (${refusal.code}).`
      : refusal.message);
  return refusal.problems.length > 0
    ? `${base} ${refusal.problems.join("; ")}`
    : base;
}

/** The sign-in form's words: a wrong password is not Studio being away. */
export function signInRefusalText(refusal: ApiRefusal): string {
  return refusal.code === "unauthenticated"
    ? "Wrong username or password."
    : refusalText(refusal);
}

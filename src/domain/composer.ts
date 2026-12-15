// A comment being written: it stays, with its text, until Studio accepts it,
// so a refused comment is never lost.

import type { CommentAnchor } from "./api.ts";

export const maxCommentLength = 10_000;

export type Composer = Readonly<{
  open: boolean;
  text: string;
  sending: boolean;
  scope?: string;
  target?: string;
  anchor?: CommentAnchor;
}>;

export const closedComposer: Composer = {
  open: false,
  text: "",
  sending: false,
};

/** The composer once Studio answered: closed and empty when accepted, as it was otherwise. */
export const composerAfter = (
  accepted: boolean,
  composer: Composer,
): Composer => (accepted ? closedComposer : { ...composer, sending: false });

/** Why the text cannot be sent yet, or null. */
export function commentProblem(text: string): string | null {
  if (text.trim() === "") return "Write the comment.";
  return text.trim().length > maxCommentLength
    ? `At most ${maxCommentLength} characters.`
    : null;
}

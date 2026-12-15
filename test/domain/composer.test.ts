import { expect, test } from "bun:test";
import {
  closedComposer,
  commentProblem,
  composerAfter,
  maxCommentLength,
} from "../../src/domain/composer.ts";

test("a refused comment keeps its text and its composer open; an accepted one closes it", () => {
  const sending = {
    open: true,
    text: "Which partner?",
    sending: true,
    scope: '["run","step",1,"mockup","screen.html"]',
    anchor: { file: "screen.html", data: { x: 0.35, y: 0.65 } },
  };
  expect(composerAfter(false, sending)).toEqual({
    ...sending,
    sending: false,
  });
  expect(composerAfter(true, sending)).toEqual(closedComposer);
});

test("an empty or too long comment is not sent", () => {
  expect(commentProblem("  ")).toBe("Write the comment.");
  expect(commentProblem("x".repeat(maxCommentLength))).toBeNull();
  expect(commentProblem("x".repeat(maxCommentLength + 1))).toBe(
    "At most 10000 characters.",
  );
});

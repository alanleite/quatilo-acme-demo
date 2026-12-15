import { expect, test } from "bun:test";
import { apiRefusal, refusalOf, unreachable } from "../../src/domain/api.ts";
import { refusalText, signInRefusalText } from "../../src/domain/refusal.ts";

const codes = [
  "invalid-request",
  "unauthenticated",
  "not-found",
  "stale-version",
  "round-writing",
  "round-failed",
  "step-finished",
  "step-waiting",
  "not-an-input",
  "required-input",
  "no-revision-skill",
  "round-not-failed",
  "flow-run-going",
  "invalid-value",
  "workspace-invalid",
];

test("every refusal code of the API contract has its own sentence", () => {
  const sentences = codes.map((code) =>
    refusalText(apiRefusal(409, code, "raw")),
  );
  expect(new Set(sentences).size).toBe(codes.length);
  for (const sentence of sentences) expect(sentence).not.toBe("raw");
});

test("an unknown code shows Studio's message, and problems follow the sentence", () => {
  expect(refusalText(apiRefusal(500, "defect", "Studio failed"))).toBe(
    "Studio failed",
  );
  expect(refusalText(apiRefusal(500, "defect", ""))).toBe(
    "Refused by Studio (defect).",
  );
  expect(
    refusalText(
      apiRefusal(422, "workspace-invalid", "x", ["flows/a.yaml: bad"]),
    ),
  ).toBe("Invalid catalog or flow in the workspace. flows/a.yaml: bad");
});

test("sign-in tells a wrong password from Studio not answering", () => {
  expect(signInRefusalText(apiRefusal(401, "unauthenticated", "x"))).toBe(
    "Wrong username or password.",
  );
  expect(signInRefusalText(unreachable())).toBe("Studio is not responding.");
});

test("a refusal is read from any body", () => {
  expect(
    refusalOf(409, {
      error: { code: "stale-version", message: "m", problems: ["p", 1] },
    }),
  ).toEqual(apiRefusal(409, "stale-version", "m", ["p"]));
  expect(refusalOf(502, null)).toEqual(apiRefusal(502, "http-502", "HTTP 502"));
});

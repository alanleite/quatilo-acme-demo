import { describe, expect, test } from "bun:test";
import { isApiRefusal } from "../src/domain/api.ts";
import { studioApiContract } from "../src/testing/studio-api.contract.ts";
import { createFakeStudioApi } from "../src/testing/studio-api.fake.ts";
import { password } from "../src/testing/workspace.ts";

describe("StudioApi on the fake", () => {
  studioApiContract(async () => createFakeStudioApi());
});

test("an archive that happens after a read allows downloading but refuses new writes", async () => {
  const api = createFakeStudioApi();
  const session = await api.signIn("maya", password);
  if (isApiRefusal(session)) throw new Error(session.code);
  const { token } = session;
  const run = await api.startFlowRun(token, "form", null);
  if (isApiRefusal(run)) throw new Error(run.code);
  const { artifact } = run;
  const file = new File(["sample"], "evidence.txt", { type: "text/plain" });
  const attachment = await api.attachFile(
    token,
    artifact,
    file,
    "before-archive",
  );
  if (isApiRefusal(attachment)) throw new Error(attachment.code);
  expect(await api.archiveArtifact(token, artifact)).toBeNull();
  const library = await api.library(token, artifact);
  const download = await api.downloadFile(token, artifact, attachment.id);
  expect(library).toMatchObject({
    selectionRevision: 1,
    files: [{ id: attachment.id, considered: true }],
  });
  expect(isApiRefusal(download) ? download.code : await download.text()).toBe(
    "sample",
  );
  expect(
    await api.attachFile(token, artifact, file, "after-archive"),
  ).toMatchObject({ code: "artifact-archived" });
  expect(
    await api.considerFile(token, artifact, attachment.id, false, "exclude"),
  ).toMatchObject({ code: "artifact-archived" });
  expect(await api.library(token, artifact)).toEqual(library);
});

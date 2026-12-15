import type { Flow } from "../domain/api.ts";
import {
  type DemoArtifact,
  type DemoVersion,
  declared,
  demoVersionFiles,
  type Writer,
} from "./world.ts";

export const mockupRun = "demo-mockup-run";
export const mockupPath = "screens/card #1.html";

const reportName = "Fictitious summary.md";
const reportPath = `documents/${reportName}`;
const reportText =
  "# Fictitious summary\n\nOrder confirmation preview, revised.\n";
const attachmentBytes = new TextEncoder().encode("Fictitious research");
const attachment = {
  id: "demo-mockup-research",
  name: "Fictitious research.txt",
  mediaType: "text/plain",
  size: attachmentBytes.byteLength,
};

const field = declared("mockup", "mockup", "Review card", true, true);

export const mockupFlow: Flow = {
  id: "demo-mockup",
  name: "Mockup review",
  version: 1,
  requires: [],
  steps: [
    {
      id: "review",
      name: "Review the card",
      skills: { start: "demo-mockup", revision: "demo-mockup" },
      fields: [field],
      rule: { minPeople: 1, roles: ["product"] },
    },
  ],
};

export const mockupComponent = {
  description: "A static HTML preview of a version file.",
  value: "value",
  props: {
    label: { type: "string", required: true },
    value: { schema: { type: "string" } },
  },
};

const filesOf = (number: number) => ({
  [mockupPath]: `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<style>
  @import "/mockup-proof-style.css";
  body { margin: 0; background: #f4f4f5; color: #18181b; font: 18px system-ui, sans-serif; }
  main { margin: 48px; padding: 36px; background: #ffffff; border: 1px solid #e4e4e7; }
  h1 { margin-top: 0; }
</style>
</head>
<body>
<main>
  <h1>Fictitious card · version ${number}</h1>
  <p>Preview of an order confirmation: 2 items, delivery on Friday.</p>
  <button type="button">Confirm order</button>
  <img src="/mockup-proof-image.png" alt="" width="1" height="1">
</main>
<script>document.body.dataset.mockupProofRan = "true";</script>
</body>
</html>`,
  [reportPath]: `${reportText}\nVersion ${number}.\n`,
});

export const writeMockup: Writer = ({ number }) => ({
  values: { [field.name]: mockupPath },
  fileContents: filesOf(number),
});

export function mockupArtifact(now: number): DemoArtifact {
  const at = new Date(now - 60_000).toISOString();
  const reportBytes = new TextEncoder().encode(filesOf(2)[reportPath]);
  const report = {
    id: "demo-mockup-report",
    name: reportName,
    mediaType: "text/markdown",
    size: reportBytes.byteLength,
    considered: true,
    bytes: reportBytes,
  };
  const context = { flowRun: mockupRun, stepIndex: 0 };
  const version = (number: number): DemoVersion => ({
    number,
    ran: null,
    fields: [{ ...field, value: mockupPath }],
    ...demoVersionFiles(filesOf(number)),
    generationFiles: number === 1 ? [attachment] : [],
    inputs: [],
    comments:
      number === 1
        ? [
            {
              id: "demo-mockup-history-pin",
              field: field.name,
              person: "maya",
              text: "Pin on the first version only.",
              at,
              anchor: { file: mockupPath, data: { x: 0.32, y: 0.25 } },
            },
          ]
        : [
            {
              id: "demo-mockup-current-comment",
              field: field.name,
              person: "maya",
              text: "Comment without a pin.",
              at,
            },
            {
              id: "demo-mockup-current-unknown",
              field: field.name,
              person: "maya",
              text: "Comment with an anchor in another format.",
              at,
              anchor: { file: mockupPath, data: { section: "summary" } },
            },
          ],
    reactions: [],
  });
  return {
    id: "demo-mockup-artifact",
    title: "Fictitious card review proof",
    createdAt: at,
    createdBy: "leo",
    library: {
      selectionRevision: 3,
      files: [
        { ...attachment, considered: false, bytes: attachmentBytes },
        report,
      ],
      history: [
        {
          ...context,
          file: attachment.id,
          person: "leo",
          action: "attached",
          at: new Date(now - 40_000).toISOString(),
        },
        {
          ...context,
          file: attachment.id,
          person: "maya",
          action: "disregarded",
          version: 1,
          at: new Date(now - 20_000).toISOString(),
        },
        {
          ...context,
          file: report.id,
          person: null,
          round: "demo-mockup-round-2",
          action: "added",
          version: 2,
          at: new Date(now - 10_000).toISOString(),
        },
      ],
    },
    runs: [
      {
        id: mockupRun,
        ordinal: 1,
        flow: mockupFlow,
        state: "running",
        startedBy: "leo",
        startedAt: at,
        finishedAt: null,
        steps: [
          {
            id: "review",
            state: "open",
            versions: [version(1), version(2)],
            round: null,
          },
        ],
      },
    ],
  };
}

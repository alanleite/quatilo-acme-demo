// The demo's ports, built together on one clock: the in-memory Studio, its
// execution runs, and the extras Studio's API lacks. In high-volume mode,
// the world also carries the generated hypotheses of volume.ts.
import type { ExtrasSource, VolumeSwitch } from "../domain/extras.ts";
import { artifactIds, briefs, demoArtifacts, writer } from "./data.ts";
import { executionEvents } from "./executions.ts";
import { demoExtrasTable, extrasSource } from "./extras.ts";
import { catalog, flows, members } from "./flows.ts";
import { demoLaunches, demoLaunchProgress } from "./launches.ts";
import {
  mockupArtifact,
  mockupComponent,
  mockupFlow,
  writeMockup,
} from "./mockup.ts";
import { volumeBriefs, volumeWorld } from "./volume.ts";
import { createWorld, type World } from "./world.ts";

export type Demo = Readonly<{ world: World; extras: ExtrasSource }>;

export function createDemo(
  options: {
    now?: () => number;
    roundMs?: number;
    mockup?: boolean;
    /** The high-volume switch; off when absent. */
    volume?: VolumeSwitch | null;
  } = {},
): Demo {
  const now = options.now ?? (() => Date.now());
  const baseMs = now();
  const activity = executionEvents(baseMs);
  const volume = options.volume?.on ? volumeWorld(baseMs) : null;
  const write = writer((a) => briefs[a] ?? volumeBriefs[a]);
  const launches = demoLaunches(baseMs);
  const launchArtifact = artifactIds.onePageCheckout;
  const world = createWorld(
    {
      flows: options.mockup ? [...flows, mockupFlow] : flows,
      catalog: options.mockup
        ? { components: { ...catalog.components, mockup: mockupComponent } }
        : catalog,
      members,
      artifacts: [
        ...demoArtifacts(baseMs).map((artifact) =>
          artifact.id === launchArtifact ? { ...artifact, launches } : artifact,
        ),
        ...(options.mockup ? [mockupArtifact(baseMs)] : []),
        ...(volume?.artifacts ?? []),
      ].toSorted((x, y) => y.createdAt.localeCompare(x.createdAt)),
      write: (context) =>
        context.run.flow.id === mockupFlow.id
          ? writeMockup(context)
          : write(context),
      events: [
        ...activity.events,
        ...(volume?.events ?? []),
        ...launches.flatMap((launch) => {
          const time = new Date(baseMs - 180_000).toISOString();
          const progress = demoLaunchProgress(launchArtifact, time, launch);
          return launch.comparison
            ? [
                progress,
                {
                  artifact: launchArtifact,
                  time,
                  type: "launch.comparison-recorded",
                  fields: {
                    launch: launch.launch,
                    comparison: launch.comparison,
                  },
                },
              ]
            : [progress];
        }),
      ],
      later: [...activity.later, ...(volume?.later ?? [])],
      ...(options.roundMs === undefined ? {} : { roundMs: options.roundMs }),
    },
    { now },
  );
  const extras = extrasSource(
    { ...demoExtrasTable, ...(volume?.extras ?? {}) },
    options.volume ?? null,
  );
  return { world, extras };
}

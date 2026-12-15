// The live demo: the in-memory Studio (world.ts) with Acme's hypotheses, the
// hero's timeline playing on it, and nothing Studio's API lacks. Each browser
// tab builds its own; nothing is shared or stored outside the tab.
import { artifactIds, briefs, demoArtifacts, writer } from "./data.ts";
import { executionEvents } from "./executions.ts";
import { catalog, flows, members } from "./flows.ts";
import { demoLaunches, demoLaunchProgress } from "./launches.ts";
import { heroWriter, mockupComponent } from "./story.ts";
import {
  createDirector,
  type DemoClock,
  type Director,
  demoClock,
  type HeroIds,
  type Scene,
  scenes,
} from "./timeline.ts";
import { createWorld, type World } from "./world.ts";

export type LiveDemo = Readonly<{
  world: World;
  director: Director;
  clock: DemoClock;
  originMs: number;
  speed: number;
}>;

/** How long AI takes to write a version at speed 1, in ms. */
export const roundMs = 6000;

/** A new world whose script started at `originMs`, before any beat played. */
export function createLiveDemo(
  input: Readonly<{
    originMs: number;
    speed?: number;
    real?: () => number;
  }>,
): LiveDemo {
  const speed = input.speed ?? 1;
  const clock = demoClock(input.real);
  clock.pin(input.originMs);
  const baseMs = clock.now();
  const activity = executionEvents(baseMs);
  const launches = demoLaunches(baseMs);
  const launchArtifact = artifactIds.onePageCheckout;
  const ids: HeroIds = {};
  const world = createWorld(
    {
      flows,
      catalog: {
        components: { ...catalog.components, mockup: mockupComponent },
      },
      members,
      artifacts: demoArtifacts(baseMs)
        .map((artifact) =>
          artifact.id === launchArtifact ? { ...artifact, launches } : artifact,
        )
        .toSorted((x, y) => y.createdAt.localeCompare(x.createdAt)),
      write: heroWriter(
        writer((a) => briefs[a]),
        () => ids.artifact,
      ),
      events: [
        ...activity.events,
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
      later: activity.later,
      roundMs: roundMs / speed,
      acceptResolutions: true,
    },
    { now: clock.now },
  );
  clock.pin(null);
  const director = createDirector({
    world,
    clock,
    originMs: input.originMs,
    speed,
    ids,
  });
  return { world, director, clock, originMs: input.originMs, speed };
}

/** The real time at which the script reaches `scene`, for a timeline playing since `originMs`. */
export const originFor = (scene: Scene, nowMs: number, speed: number) =>
  nowMs - (scene.at * 1000) / speed;

export const firstScene = scenes[0] as Scene;

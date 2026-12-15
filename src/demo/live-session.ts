// Where a visitor's timeline stands, from the address and the tab's own
// storage: a scene in the address starts it there; otherwise the tab goes on
// from where it was, or starts at the beginning. Nothing leaves the tab.
import { type Person, people, type Scene, sceneById } from "./timeline.ts";

export const timelineKey = "acme-demo.timeline";
export const speeds = [0.5, 1, 2, 4] as const;

export type Timeline = Readonly<{
  originMs: number;
  speed: number;
  person: Person;
}>;

export type Start = Timeline &
  Readonly<{
    /** The scene the address asked for: the page opens its screen. */
    scene: Scene | null;
    /** Show the demo bar; `?bar=hidden` hides it for clean captures. */
    bar: boolean;
  }>;

const isPerson = (value: unknown): value is Person =>
  typeof value === "string" && (people as readonly string[]).includes(value);

const speedOf = (value: unknown): number | null => {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && (speeds as readonly number[]).includes(n)
    ? n
    : null;
};

function storedTimeline(text: string | null): Timeline | null {
  try {
    const value = JSON.parse(text ?? "null") as Partial<Timeline> | null;
    const speed = speedOf(value?.speed);
    return value &&
      typeof value.originMs === "number" &&
      Number.isFinite(value.originMs) &&
      speed !== null &&
      isPerson(value.person)
      ? { originMs: value.originMs, speed, person: value.person }
      : null;
  } catch {
    return null;
  }
}

export function startOf(
  search: string,
  stored: string | null,
  nowMs: number,
): Start {
  const params = new URLSearchParams(search);
  const bar = params.get("bar") !== "hidden";
  const kept = storedTimeline(stored);
  const speed = speedOf(params.get("speed")) ?? kept?.speed ?? 1;
  const asked = params.get("user");
  const scene = sceneById(params.get("scene") ?? "") ?? null;
  if (scene !== null)
    return {
      originMs: nowMs - (scene.at * 1000) / speed,
      speed,
      person: isPerson(asked) ? asked : scene.person,
      scene,
      bar,
    };
  const person = isPerson(asked) ? asked : (kept?.person ?? "maya");
  if (kept !== null) {
    const position = ((nowMs - kept.originMs) * kept.speed) / 1000;
    return {
      originMs: nowMs - (position * 1000) / speed,
      speed,
      person,
      scene: null,
      bar,
    };
  }
  return { originMs: nowMs, speed, person, scene: null, bar };
}

/** The address without the parameters that only start a timeline, so a reload goes on. */
export function settledSearch(search: string): string {
  const params = new URLSearchParams(search);
  for (const name of ["scene", "speed", "user"]) params.delete(name);
  const rest = params.toString();
  return rest === "" ? "" : `?${rest}`;
}

// The app's words for what Studio answers by id: roles, lists, counts and
// times. Flow, step and field names come from the workspace itself.

const roles: Readonly<Record<string, string>> = {
  product: "product",
  engineering: "engineering",
  design: "design",
  analyst: "analysis",
};

/** A role as people read it; an unknown role shows as Studio names it. */
export const roleLabel = (role: string): string => roles[role] ?? role;

/** A list of names: `A`, `A and B`, `A, B and C`. */
export const names = (items: readonly string[]): string =>
  items.length <= 1
    ? (items[0] ?? "")
    : `${items.slice(0, -1).join(", ")} and ${items.at(-1)}`;

/** `1 person`, `2 people`. */
export const count = (n: number, one: string, many: string): string =>
  `${n} ${n === 1 ? one : many}`;

const fileUnits = new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 });

export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${fileUnits.format(bytes / 1024)} KB`;
  return `${fileUnits.format(bytes / 1024 ** 2)} MB`;
}

const months = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** `2:32 PM` in the viewer's own time zone. */
const clock = (d: Date): string => {
  const h = d.getHours() % 12 === 0 ? 12 : d.getHours() % 12;
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${h}:${mm} ${d.getHours() < 12 ? "AM" : "PM"}`;
};

/** A time in the viewer's time zone: `Dec 8, 2026, 2:32 PM`; the text as given when it is not a time. */
export function moment(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const d = new Date(ms);
  return `${months[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}, ${clock(d)}`;
}

/** A short time in the viewer's time zone: `Dec 8, 2:32 PM`. */
export function shortMoment(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return iso;
  const d = new Date(ms);
  return `${months[d.getMonth()]} ${d.getDate()}, ${clock(d)}`;
}

/** A duration: `45 s`, `3 min`, `1 h 20 min`. */
export function duration(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  return m % 60 === 0 ? `${h} h` : `${h} h ${m % 60} min`;
}

// Activity types, repeat cadences and validation. Shared by the page and the API (no server-only imports).

export type Rep = { mode: "daily" | "weekdays" | "days" | "monthly"; days?: number[]; every?: number };
/** Where an activity or idea came from. Slack ones keep the post's link, author and channel. */
export type Source = { kind: "slack" | "manual"; author?: string; channel?: string; url?: string; eventId?: string; thread?: boolean };
export type Activity = {
  id: string;
  title: string;
  desc: string;
  type: string;
  start: string; // YYYY-MM-DD
  end: string; // YYYY-MM-DD
  rep: Rep | null;
  url?: string; // optional link to the source doc (brief, deck, landing page…)
  source?: Source;
  created?: string;
  createdBy?: string;
  updated?: string;
  updatedBy?: string;
};

// Alphabetical, with Other always last. Each type keeps its color everywhere on the calendar.
export const TYPES: { name: string; color: string }[] = [
  { name: "Content", color: "#0f8a7e" },
  { name: "Email", color: "#2563eb" },
  { name: "Event", color: "#d9730d" },
  { name: "Paid Program", color: "#7c3aed" },
  { name: "Social Post", color: "#d6336c" },
  { name: "Webinar", color: "#15803d" },
  { name: "Other", color: "#6b665f" },
];

export const typeColor = (t: string) => (TYPES.find((x) => x.name === t) ?? TYPES[TYPES.length - 1]).color;

export const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const pad = (n: number) => String(n).padStart(2, "0");
/** Local date as YYYY-MM-DD (never toISOString, which shifts to UTC). */
export const dateKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseDate = (s: string) => {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
};
export const fmtDate = (s: string) =>
  parseDate(s).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" });

/** Does activity e run on date d? Non-repeating activities run on every day of their range. */
export function occurs(e: Pick<Activity, "start" | "rep">, d: Date): boolean {
  const r = e.rep;
  if (!r) return true;
  const w = d.getDay();
  if (r.mode === "daily") return true;
  if (r.mode === "weekdays") return w > 0 && w < 6;
  if (r.mode === "days") {
    if (!(r.days ?? []).includes(w)) return false;
    const s = parseDate(e.start);
    const startWeek = new Date(s.getFullYear(), s.getMonth(), s.getDate() - s.getDay());
    const thisWeek = new Date(d.getFullYear(), d.getMonth(), d.getDate() - w);
    const weeks = Math.round((thisWeek.getTime() - startWeek.getTime()) / 6048e5);
    return weeks % (r.every || 1) === 0;
  }
  if (r.mode === "monthly") {
    const sd = parseDate(e.start).getDate();
    const last = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
    return d.getDate() === Math.min(sd, last);
  }
  return true;
}

const ord = (n: number) => {
  const s = ["th", "st", "nd", "rd"], v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
};

export function cadText(r: Rep | null, start: string): string {
  if (!r) return "Runs continuously";
  if (r.mode === "daily") return "Every day";
  if (r.mode === "weekdays") return "Weekdays (Mon–Fri)";
  if (r.mode === "monthly") return "Monthly on the " + ord(parseDate(start).getDate());
  const ds = [...(r.days ?? [])].sort().map((i) => DAYS[i]).join(", ") || "no days picked";
  const every = r.every || 1;
  return (every === 1 ? "Every week on " : `Every ${every} weeks on `) + ds;
}

export function countRuns(e: Pick<Activity, "start" | "end" | "rep">): number {
  if (!e.start || !e.end || e.end < e.start) return 0;
  let n = 0;
  const end = parseDate(e.end);
  for (const d = parseDate(e.start); d <= end && n < 5000; d.setDate(d.getDate() + 1)) if (occurs(e, d)) n++;
  return n;
}

/** Longest description. New Slack cards stop at 4,000 characters, which leaves room to add context later. */
export const MAX_DESC = 12000;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A link someone typed: adds https:// when they left it off, and only allows web addresses.
 *  Returns "" for an empty box and null for something that isn't a web address. */
export function normalizeUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s) return "";
  if (/\s/.test(s)) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(s) ? s : "https://" + s;
  try {
    const u = new URL(withScheme);
    if ((u.protocol !== "https:" && u.protocol !== "http:") || !u.hostname.includes(".")) return null;
    return u.href.length > 2000 ? null : u.href;
  } catch {
    return null;
  }
}
/** A shorter version of a link to show on screen: no https://, no trailing slash. */
export const shortUrl = (u: string) => u.replace(/^https?:\/\//, "").replace(/\/$/, "");

/** Clean an activity from the browser. Returns an error message instead when it can't be saved. */
export function clean(raw: unknown): Activity | string {
  if (!raw || typeof raw !== "object") return "Missing activity.";
  const o = raw as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
  const id = str(o.id, 40);
  const title = str(o.title, 140);
  const desc = str(o.desc, MAX_DESC);
  const type = str(o.type, 40);
  const start = str(o.start, 10);
  const end = str(o.end, 10);
  if (!/^[a-z0-9]{6,40}$/i.test(id)) return "Bad activity id.";
  if (!title) return "Add an activity title.";
  if (!TYPES.some((t) => t.name === type)) return "Pick a type.";
  if (!DATE.test(start) || !DATE.test(end)) return "Pick a start and end date.";
  if (end < start) return "End date can't be before the start date.";
  const url = normalizeUrl(typeof o.url === "string" ? o.url : "");
  if (url === null) return "That link doesn't look like a web address.";
  let rep: Rep | null = null;
  if (o.rep && typeof o.rep === "object") {
    const r = o.rep as Record<string, unknown>;
    const mode = r.mode;
    if (mode !== "daily" && mode !== "weekdays" && mode !== "days" && mode !== "monthly") return "Pick a cadence.";
    rep = { mode };
    if (mode === "days") {
      const days = Array.isArray(r.days) ? [...new Set(r.days.filter((x): x is number => Number.isInteger(x) && x >= 0 && x <= 6))].sort() : [];
      if (!days.length) return "Pick at least one day of the week.";
      const every = Number(r.every);
      rep.days = days;
      rep.every = [1, 2, 3, 4].includes(every) ? every : 1;
    }
    if (!countRuns({ start, end, rep })) return "That cadence doesn't land on any day between the start and end dates.";
  }
  return { id, title, desc, type, start, end, rep, ...(url ? { url } : {}) };
}

// ----- Ideas board -----

export const TIERS = [
  { key: "high", name: "High priority", color: "#c8371e" },
  { key: "medium", name: "Medium priority", color: "#d9a20d" },
  { key: "low", name: "Low priority", color: "#8a847c" },
  { key: "sort", name: "To be sorted", color: "transparent" },
] as const;
export type Tier = (typeof TIERS)[number]["key"];
export const isTier = (t: unknown): t is Tier => TIERS.some((x) => x.key === t);

/** An idea is an activity that may not have dates yet, sitting in a priority tier until it's scheduled. */
export type Idea = Omit<Activity, "start" | "end"> & { start: string; end: string; tier: Tier; order: number };

/** Clean an idea from the browser. Dates are optional; a start date means "put it on the calendar". */
export function cleanIdea(raw: unknown): Idea | string {
  if (!raw || typeof raw !== "object") return "Missing idea.";
  const o = raw as Record<string, unknown>;
  const start = typeof o.start === "string" ? o.start.trim() : "";
  let end = typeof o.end === "string" ? o.end.trim() : "";
  if (!start && end) return "Add a start date, or clear the end date.";
  if (start && !end) end = start;
  const tier = isTier(o.tier) ? o.tier : "sort";
  const order = Number.isFinite(Number(o.order)) ? Number(o.order) : 0;
  if (start) {
    const a = clean({ ...o, start, end });
    return typeof a === "string" ? a : { ...a, tier, order };
  }
  // No dates: check everything else with a placeholder date and no repeat, then check the repeat on its own
  // (it can't be matched against dates until the idea has some).
  const a = clean({ ...o, start: "2000-01-01", end: "2000-01-01", rep: null });
  if (typeof a === "string") return a.replace("Add an activity title.", "Add a title for the idea.");
  let rep: Rep | null = null;
  if (o.rep && typeof o.rep === "object") {
    const probe = clean({ ...o, start: "2000-01-02", end: "2000-01-29", rep: o.rep }); // 4 full weeks: every cadence lands
    if (typeof probe === "string") return probe;
    rep = probe.rep;
  }
  return { ...a, rep, start: "", end: "", tier, order };
}

// ----- calendar bars -----

const addDays = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const runsOn = (e: Pick<Activity, "start" | "end" | "rep">, d: Date) => {
  const k = dateKey(d);
  return e.start <= k && k <= e.end && (!e.rep || occurs(e, d));
};

/** One bar on one week row: `start` is the column (0 = Sunday), `span` the days it covers, `lane` its line.
 *  `fromPrev` / `toNext`: the run carries on from last week / into next week. */
export type Bar<T> = { item: T; start: number; span: number; lane: number; fromPrev: boolean; toNext: boolean };

/** Each run of back-to-back days an activity runs on becomes one bar; a gap ends the bar. Bars take the lowest
 *  lane free across their days, so a long bar keeps one line and shorter ones fill in around it. */
export function weekBars<T extends Pick<Activity, "start" | "end" | "rep">>(sunday: Date, items: T[]): Bar<T>[] {
  const bars: Bar<T>[] = [];
  for (const item of items) {
    for (let i = 0; i < 7; i++) {
      if (!runsOn(item, addDays(sunday, i))) continue;
      let j = i;
      while (j < 6 && runsOn(item, addDays(sunday, j + 1))) j++;
      bars.push({ item, start: i, span: j - i + 1, lane: 0, fromPrev: i === 0 && runsOn(item, addDays(sunday, -1)), toNext: j === 6 && runsOn(item, addDays(sunday, 7)) });
      i = j;
    }
  }
  bars.sort((a, b) => a.start - b.start || b.span - a.span);
  const lanes: Bar<T>[][] = [];
  for (const b of bars) {
    let L = 0;
    while ((lanes[L] ?? []).some((o) => o.start < b.start + b.span && b.start < o.start + o.span)) L++;
    (lanes[L] ??= []).push(b);
    b.lane = L;
  }
  return bars;
}

// ----- moving an activity -----

/** Days from date a to date b (YYYY-MM-DD), counted on the calendar (daylight saving doesn't matter). */
export function daysBetween(a: string, b: string): number {
  const [ya, ma, da] = a.split("-").map(Number);
  const [yb, mb, db] = b.split("-").map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 864e5);
}
export const addDaysKey = (k: string, n: number) => {
  const d = parseDate(k);
  return dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + n));
};

/** Move an activity so that the day that was grabbed lands on the day it was dropped on. Start and end move
 *  together, so a multi-day activity keeps its length and a repeating one keeps its cadence. */
export function moveActivity<T extends Pick<Activity, "start" | "end">>(a: T, grabbedDay: string, droppedDay: string): T {
  const n = daysBetween(grabbedDay, droppedDay);
  return n ? { ...a, start: addDaysKey(a.start, n), end: addDaysKey(a.end, n) } : a;
}

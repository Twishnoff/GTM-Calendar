import { test } from "node:test";
import assert from "node:assert/strict";
import { clean, countRuns, TYPES, type Rep } from "./events.ts";

const span = (rep: Rep | null) => ({ start: "2026-12-15", end: "2026-12-31", rep });

test("cadences count the right send days for Dec 15-31, 2026", () => {
  assert.equal(countRuns(span(null)), 17);
  assert.equal(countRuns(span({ mode: "daily" })), 17);
  assert.equal(countRuns(span({ mode: "weekdays" })), 13);
  assert.equal(countRuns(span({ mode: "days", days: [1, 3, 5], every: 1 })), 7);
  assert.equal(countRuns(span({ mode: "days", days: [2], every: 2 })), 2); // Dec 15, 29
  assert.equal(countRuns({ start: "2026-12-15", end: "2026-12-30", rep: { mode: "days", days: [2, 4], every: 1 } }), 5);
});

test("monthly falls back to the last day of shorter months", () => {
  assert.equal(countRuns({ start: "2027-01-31", end: "2027-04-30", rep: { mode: "monthly" } }), 4); // Jan 31, Feb 28, Mar 31, Apr 30
});

test("types are alphabetical with Other last", () => {
  const names = TYPES.map((t) => t.name);
  assert.equal(names.at(-1), "Other");
  assert.deepEqual(names.slice(0, -1), [...names.slice(0, -1)].sort());
});

test("links: https is added when left off, and only web addresses are kept", () => {
  const ok = { id: "abc123", title: "Launch", desc: "", type: "Email", start: "2026-12-15", end: "2026-12-31", rep: null };
  assert.equal((clean({ ...ok, url: "docs.google.com/document/d/abc" }) as { url: string }).url, "https://docs.google.com/document/d/abc");
  assert.equal((clean({ ...ok, url: " https://example.com/webinar " }) as { url: string }).url, "https://example.com/webinar");
  assert.equal("url" in (clean({ ...ok, url: "" }) as object), false);
  assert.equal(clean({ ...ok, url: "javascript:alert(1)" }), "That link doesn't look like a web address.");
  assert.equal(clean({ ...ok, url: "not a link" }), "That link doesn't look like a web address.");
  assert.equal(clean({ ...ok, url: "localhost" }), "That link doesn't look like a web address.");
});

test("clean rejects bad input and keeps good input", () => {
  const ok = { id: "abc123", title: " Launch ", desc: "", type: "Email", start: "2026-12-15", end: "2026-12-31", rep: null };
  const c = clean(ok);
  assert.equal(typeof c, "object");
  assert.equal((c as { title: string }).title, "Launch");
  assert.equal(clean({ ...ok, title: "" }), "Add an activity title.");
  assert.equal(clean({ ...ok, type: "Nope" }), "Pick a type.");
  assert.equal(clean({ ...ok, end: "2026-12-01" }), "End date can't be before the start date.");
  assert.equal(clean({ ...ok, rep: { mode: "days", days: [] } }), "Pick at least one day of the week.");
  assert.equal(clean({ ...ok, start: "2026-12-16", end: "2026-12-16", rep: { mode: "days", days: [2] } }), "That cadence doesn't land on any day between the start and end dates.");
});

import { cleanIdea } from "./events.ts";

test("cleanIdea keeps undated ideas and fills an end date", () => {
  const base = { id: "idea123", title: "Webinar w/ Acme", desc: "", type: "Webinar", tier: "high", order: 2 };
  const u = cleanIdea(base) as { start: string; tier: string };
  assert.equal(u.start, "");
  assert.equal(u.tier, "high");
  const d = cleanIdea({ ...base, start: "2027-01-22" }) as { start: string; end: string };
  assert.equal(d.end, "2027-01-22");
  assert.equal(cleanIdea({ ...base, end: "2027-01-22" }), "Add a start date, or clear the end date.");
  assert.equal(cleanIdea({ ...base, title: "" }), "Add a title for the idea.");
  assert.equal((cleanIdea({ ...base, tier: "nope" }) as { tier: string }).tier, "sort");
});

import { weekBars } from "./events.ts";

test("weekBars joins back-to-back days and splits at gaps and week edges", () => {
  const sun = new Date(2026, 11, 13); // week of Dec 13-19, 2026
  const tueWed = { start: "2026-12-15", end: "2026-12-16", rep: null };
  const mwf = { start: "2026-12-01", end: "2026-12-31", rep: { mode: "days" as const, days: [1, 3, 5], every: 1 } };
  const long = { start: "2026-12-17", end: "2027-01-06", rep: null };
  const bars = weekBars(sun, [tueWed, mwf, long]);
  const of = (x: object) => bars.filter((b) => b.item === x).map((b) => [b.start, b.span, b.fromPrev, b.toNext]);
  assert.deepEqual(of(tueWed), [[2, 2, false, false]]);
  assert.deepEqual(of(mwf), [[1, 1, false, false], [3, 1, false, false], [5, 1, false, false]]);
  assert.deepEqual(of(long), [[4, 3, false, true]]);
  // lanes never overlap on the same day
  for (const a of bars) for (const b of bars) if (a !== b && a.lane === b.lane) assert.ok(a.start + a.span <= b.start || b.start + b.span <= a.start);
  const next = weekBars(new Date(2026, 11, 20), [long]);
  assert.deepEqual(next.map((b) => [b.start, b.span, b.fromPrev, b.toNext]), [[0, 7, true, true]]);
});

import { daysBetween, moveActivity } from "./events.ts";

test("moving keeps the length and shifts start and end together", () => {
  const a = { start: "2026-12-21", end: "2026-12-22", rep: null };
  assert.deepEqual(moveActivity(a, "2026-12-21", "2026-12-28"), { ...a, start: "2026-12-28", end: "2026-12-29" });
  // grabbed by its second day and dropped on the 28th: that day lands on the 28th
  assert.deepEqual(moveActivity(a, "2026-12-22", "2026-12-28"), { ...a, start: "2026-12-27", end: "2026-12-28" });
  // across a month and a year, and backwards
  assert.deepEqual(moveActivity(a, "2026-12-21", "2027-01-04"), { ...a, start: "2027-01-04", end: "2027-01-05" });
  assert.deepEqual(moveActivity(a, "2026-12-21", "2026-12-14"), { ...a, start: "2026-12-14", end: "2026-12-15" });
  // daylight saving (Mar 14, 2027 in the US) doesn't shift anything by a day
  assert.equal(daysBetween("2027-03-13", "2027-03-15"), 2);
  assert.equal(moveActivity(a, "2026-12-21", "2026-12-21"), a);
});

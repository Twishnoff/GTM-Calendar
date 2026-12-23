import { test } from "node:test";
import assert from "node:assert/strict";
import { findDate, parseAiGuess, ruleGuess, slackToText } from "./guess.ts";

const today = new Date(2026, 11, 18); // Dec 18, 2026

test("slackToText strips the bot mention and Slack markup", () => {
  const t = slackToText("<@UBOT> we should do a webinar w/ <@U123> in <#C1|marketing> see <https://acmecloud.com|Acme> &amp; more", "UBOT", { U123: "Jordan" });
  assert.equal(t, "we should do a webinar w/ @Jordan in #marketing see Acme (https://acmecloud.com) & more");
});

test("findDate reads exact dates and rolls past dates into next year", () => {
  assert.equal(findDate("DevConf meetup on Jan 22", today), "2027-01-22");
  assert.equal(findDate("on December 20th", today), "2026-12-20");
  assert.equal(findDate("back on Dec 1", today), "2027-12-01");
  assert.equal(findDate("on 2/14", today), "2027-02-14");
  assert.equal(findDate("2027-03-05 works", today), "2027-03-05");
  assert.equal(findDate("maybe late Jan", today), "");
  assert.equal(findDate("Feb 30", today), "");
});

test("ruleGuess picks a type and a short title", () => {
  const g = ruleGuess("We should pitch Acme on a joint webinar about governed AI analytics, maybe late Jan", today);
  assert.equal(g.type, "Webinar");
  assert.equal(g.title, "Pitch Acme on a joint webinar about governed…");
  assert.equal(g.start, "");
  assert.equal(ruleGuess("LinkedIn carousel on query fixes", today).type, "Social Post");
  assert.equal(ruleGuess("random thought", today).type, "Other");
});

test("parseAiGuess validates the model's JSON and falls back field by field", () => {
  const fb = { title: "Fallback", type: "Other", start: "", end: "" };
  assert.deepEqual(parseAiGuess('Sure! {"title":"Acme Joint Webinar","type":"Webinar","start":"","end":""}', fb),
    { title: "Acme Joint Webinar", type: "Webinar", start: "", end: "" });
  assert.deepEqual(parseAiGuess('{"title":"X","type":"Podcast","start":"2027-01-22","end":""}', fb),
    { title: "X", type: "Other", start: "2027-01-22", end: "2027-01-22" });
  assert.deepEqual(parseAiGuess("no json here", fb), fb);
});

import { parseThreadIdeas, threadDescription, threadFallback, threadPrompt } from "./guess.ts";

const thread = [
  { author: "Sam", text: "What if we did a joint webinar with Acme on governed AI analytics?", isMention: false },
  { author: "Jordan", text: "Love it. Also we should get a booth at DevConf SF on Mar 24", isMention: false },
  { author: "Sam", text: "+1, and let's do the webinar in late Jan", isMention: false },
  { author: "Alex", text: "capture these", isMention: true },
];

test("thread prompt numbers messages and marks the tagger", () => {
  const p = threadPrompt(thread, today);
  assert.match(p, /\[1\] Sam: What if/);
  assert.match(p, /\[4\] Alex \(tagged the bot\): capture these/);
});

test("parseThreadIdeas splits ideas and keeps the suggesting messages", () => {
  const fb = threadFallback(thread, today);
  const reply = JSON.stringify({ ideas: [
    { title: "Acme Joint Webinar", type: "Webinar", start: "", end: "", from: [1, 3] },
    { title: "DevConf SF Booth", type: "Event", start: "2027-03-24", end: "2027-03-24", from: [2, 2, 9] },
  ] });
  const ideas = parseThreadIdeas(reply, thread, fb);
  assert.equal(ideas.length, 2);
  assert.deepEqual(ideas[0].from, [0, 2]);
  assert.deepEqual(ideas[1].from, [1]); // duplicate and out-of-range numbers dropped
  assert.equal(ideas[1].start, "2027-03-24");
  assert.equal(threadDescription(thread, ideas[0].from),
    "Sam: What if we did a joint webinar with Acme on governed AI analytics?\n\nSam: +1, and let's do the webinar in late Jan");
});

test("thread fallback uses the first real suggestion, not the bot tag", () => {
  const fb = threadFallback(thread, today);
  assert.equal(fb.length, 1);
  assert.deepEqual(fb[0].from, [0]);
  assert.equal(fb[0].type, "Webinar");
  assert.deepEqual(parseThreadIdeas("not json", thread, fb), fb);
  assert.deepEqual(parseThreadIdeas('{"ideas": []}', thread, fb), []); // the model found nothing in scope
  assert.equal(threadDescription([{ author: "Alex", text: "webinar idea w/ Acme", isMention: true }], [0]), "Alex: webinar idea w/ Acme");
});

test("off-topic threads make no card, even without the model", () => {
  const eng = [
    { author: "Jordan", text: "The query planner is slow on big joins, can we add an index?", isMention: false },
    { author: "Riley", text: "Yes, and let's hire another backend engineer", isMention: false },
    { author: "Alex", text: "", isMention: true },
  ];
  assert.deepEqual(threadFallback(eng, today), []);
  assert.match(threadPrompt(eng, today), /NOT an idea here/);
  assert.match(threadPrompt(eng, today), /\{"ideas": \[\]\}/);
});

import { appendNotes, dropRequest, parsePlan, planFallback, planPrompt, type Card } from "./guess.ts";

const card = (id: string, title: string, sameThread = true, desc = ""): Card => ({ kind: "idea", id, title, type: "Other", desc, sameThread });
const podcast = card("c1", "Podcast guest tour", true, "jordan: get our founders booked as guests on industry podcasts");
const ctx = [
  { author: "jordan", text: "get our founders booked as guests on industry podcasts", isMention: false },
  { author: "Sam", text: "the top three shows are booked until spring.\n\ncan you add this as context for the podcast guest tour", isMention: true },
];
const none = { ideas: [], updates: [] };

test("plan prompt lists existing cards and marks messages already on them", () => {
  const p = planPrompt(ctx, [podcast], today);
  assert.match(p, /\(C1\) Podcast guest tour \[Other\] - made from this same thread/);
  assert.match(p, /\[1\] jordan \{on C1\}: get our founders/);
  assert.match(p, /\[2\] Sam \(tagged the bot\): the top three/);
  assert.equal(planPrompt(ctx, [], today), threadPrompt(ctx, today));
});

test("a request to add context updates the card and makes no idea", () => {
  const p = parsePlan('{"ideas": [], "updates": [{"card": "C1", "from": [2, 9]}, {"card": 7, "from": [1]}]}', ctx, [podcast], none);
  assert.deepEqual(p, { ideas: [], updates: [{ card: podcast, from: [1] }] });
});

test("a repeated title becomes an update, not a duplicate card", () => {
  const p = parsePlan('{"ideas": [{"title": "Podcast Guest Tour", "type": "Other", "from": [1]}]}', ctx, [podcast], none);
  assert.deepEqual(p, { ideas: [], updates: [{ card: podcast, from: [0, 1] }] });
  assert.equal(parsePlan('{"ideas": [{"title": "Partner Webinar", "type": "Webinar", "from": [1]}], "updates": []}', ctx, [podcast], none).ideas.length, 1);
});

test("without the model, a thread's only card gets the context; an unclear one gets nothing", () => {
  assert.deepEqual(planFallback(ctx, [podcast], today)?.updates, [{ card: podcast, from: [1] }]);
  assert.deepEqual(planFallback(ctx, [card("c2", "Acme Webinar"), podcast], today)?.updates, [{ card: podcast, from: [1] }]);
  assert.equal(planFallback(ctx, [card("c2", "Acme Webinar"), card("c3", "Booth")], today), null);
  assert.deepEqual(planFallback(ctx, [card("c4", "Elsewhere", false)], today)?.updates, []);
});

test("dropRequest removes the ask but keeps the content", () => {
  assert.equal(dropRequest("top shows are booked until spring\n\n<@UBOT> can you add this as context for X", "UBOT").trim(), "top shows are booked until spring");
  assert.equal(dropRequest("<@UBOT> add to X: top shows are booked until spring", "UBOT"), "<@UBOT> add to X: top shows are booked until spring");
  assert.equal(dropRequest("<@UBOT> top shows are booked until spring\nsmall ones?", "UBOT"), "<@UBOT> top shows are booked until spring\nsmall ones?");
});

test("appendNotes adds once and never cuts text off", () => {
  const n = [{ author: "Sam", text: "top shows are booked until spring" }];
  const a = appendNotes("original", n, "Dec 21");
  assert.equal(a.desc, "original\n\nContext from Sam (Dec 21): top shows are booked until spring");
  assert.equal(appendNotes(a.desc, n, "Dec 22").added, 0);
  assert.deepEqual(appendNotes("x".repeat(11990), n, "Dec 21"), { desc: "x".repeat(11990), added: 0, full: true });
});

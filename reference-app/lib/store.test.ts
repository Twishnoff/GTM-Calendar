import { test } from "node:test";
import assert from "node:assert/strict";
import { Conflict, makeGithub } from "./github-core.ts";
import { makeStore } from "./store-core.ts";
import type { Activity, Idea } from "./events.ts";

// A stand-in for GitHub's contents API: files in memory, a new sha on every write, 409 on a stale sha.
function fakeGitHub() {
  const files = new Map<string, { content: string; sha: number }>();
  const commits: string[] = [];
  let failNextWrite = false;
  const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64").replace(/(.{60})/g, "$1\n"); // GitHub wraps lines
  const fetchFn = async (url: string | URL | Request, init: RequestInit = {}) => {
    const path = decodeURIComponent(new URL(String(url)).pathname.replace("/repos/acme/data/contents/", ""));
    assert.equal(new Headers(init.headers).get("authorization"), "Bearer t0ken");
    if (init.method === "PUT") {
      const body = JSON.parse(String(init.body));
      const cur = files.get(path);
      if (failNextWrite || (cur ? String(cur.sha) !== body.sha : body.sha)) { failNextWrite = false; return new Response("{}", { status: 409 }); }
      files.set(path, { content: Buffer.from(body.content, "base64").toString("utf8"), sha: (cur?.sha ?? 0) + 1 });
      commits.push(body.message);
      return new Response("{}", { status: 200 });
    }
    const f = files.get(path);
    return f ? new Response(JSON.stringify({ content: b64(f.content), sha: String(f.sha) })) : new Response("{}", { status: 404 });
  };
  return { files, commits, fetchFn, failOnce: () => { failNextWrite = true; } };
}

function setup() {
  const gh = fakeGitHub();
  globalThis.fetch = gh.fetchFn as typeof fetch;
  const store = makeStore(makeGithub(() => ({ token: "t0ken", repo: "acme/data", branch: "main" })));
  return { gh, store };
}
const act = (over: Partial<Activity> = {}): Activity => ({ id: "abc123", title: "Launch webinar", desc: "", type: "Webinar", start: "2027-01-12", end: "2027-01-12", rep: null, ...over });

test("a save is a commit naming who made it, and returns the saved list", async () => {
  const { gh, store } = setup();
  const saved = await store.saveActivity(act({ title: "Café tour — 東京" }), "Sam");
  assert.equal(saved.length, 1);
  assert.equal(saved[0].createdBy, "Sam");
  assert.deepEqual(gh.commits, ['Calendar: add "Café tour — 東京" (Sam) [skip ci]']);
  assert.equal((await store.loadActivities())[0].title, "Café tour — 東京"); // non-English text survives the round trip
});

test("editing keeps who created it; deleting removes it", async () => {
  const { gh, store } = setup();
  await store.saveActivity(act(), "Sam");
  const [edited] = await store.saveActivity(act({ title: "Launch webinar v2" }), "Riley");
  assert.equal(edited.createdBy, "Sam");
  assert.equal(edited.updatedBy, "Riley");
  assert.deepEqual(await store.deleteActivity("abc123", "Riley"), []);
  assert.match(gh.commits.at(-1)!, /^Calendar: delete "Launch webinar v2" \(Riley\)/);
});

test("a write that collides with a teammate's is retried on top of theirs", async () => {
  const { gh, store } = setup();
  await store.saveActivity(act(), "Sam");
  gh.failOnce();
  const saved = await store.saveActivity(act({ id: "def456", title: "Booth" }), "Riley");
  assert.deepEqual(saved.map((x) => x.id).sort(), ["abc123", "def456"]);
  assert.ok(new Conflict("x") instanceof Error);
});

test("an idea given a start date moves onto the calendar; clearing the date sends it back to To be sorted", async () => {
  const { store } = setup();
  const idea: Idea = { ...act({ start: "", end: "" }), tier: "high", order: 1 };
  assert.equal((await store.submitIdea(idea, "Sam")).ideas?.length, 1);

  const scheduled = await store.submitIdea({ ...idea, start: "2027-02-01", end: "2027-02-02" }, "Sam");
  assert.equal(scheduled.scheduled, true);
  assert.deepEqual(scheduled.ideas, []);
  assert.equal(scheduled.activities?.[0].start, "2027-02-01");
  assert.equal(scheduled.activities?.[0].source?.author, "Sam");
  assert.equal("tier" in scheduled.activities![0], false);

  const back = await store.submitIdea({ ...idea, tier: "high" }, "Riley");
  assert.equal(back.unscheduled, true);
  assert.deepEqual(back.activities, []);
  assert.equal(back.ideas?.[0].tier, "sort");
});

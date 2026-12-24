import type { Github } from "./github-core";
import type { Activity, Idea, Source } from "./events";
import { appendNotes, type Note } from "./guess.ts";
import { DATA_DIR } from "./config.ts";

// Activities and ideas each live in one JSON file in the data repo; every save is a commit naming who made it.
// The same code runs on the server (lib/store.ts) and in the browser on GitHub Pages (lib/backend-pages.ts);
// only the GitHub client it's given differs.
export const EVENTS_PATH = `${DATA_DIR}/events.json`;
export const IDEAS_PATH = `${DATA_DIR}/ideas.json`;

type FileKey = "activities" | "ideas";
const PATHS: Record<FileKey, string> = { activities: EVENTS_PATH, ideas: IDEAS_PATH };

export function parse<T>(key: FileKey, text: string | null): T[] {
  if (!text) return [];
  try {
    const j = JSON.parse(text);
    return Array.isArray(j[key]) ? j[key] : [];
  } catch {
    return [];
  }
}
const serialize = <T extends { id: string; start?: string }>(key: FileKey, list: T[]) =>
  JSON.stringify({ [key]: [...list].sort((a, b) => (a.start ?? "").localeCompare(b.start ?? "") || a.id.localeCompare(b.id)) }, null, 2) + "\n";

export function makeStore({ readFile, updateFile }: Pick<Github, "readFile" | "updateFile">) {
  const load = async <T,>(key: FileKey) => parse<T>(key, (await readFile(PATHS[key]))?.text ?? null);
  const loadActivities = () => load<Activity>("activities");
  const loadIdeas = () => load<Idea>("ideas");

  // Each write returns the list it just saved. GitHub's API can serve the old file for a few seconds after a
  // write, so the page uses this list rather than reading the file back.

  /** Add or replace one item, keeping who created it. */
  async function upsert<T extends { id: string; title: string; start?: string; created?: string; createdBy?: string; source?: Source }>(
    key: FileKey, item: T, who: string, message: (verb: string) => string,
  ): Promise<T[]> {
    const now = new Date().toISOString();
    const verb = (await load<T>(key)).some((x) => x.id === item.id) ? "edit" : "add";
    let saved: T[] = [];
    await updateFile(
      PATHS[key],
      (text) => {
        const list = parse<T>(key, text);
        const i = list.findIndex((x) => x.id === item.id);
        if (i >= 0) list[i] = { ...item, source: list[i].source ?? item.source, created: list[i].created, createdBy: list[i].createdBy, updated: now, updatedBy: who };
        else list.push({ ...item, created: now, createdBy: who, updated: now, updatedBy: who });
        saved = list;
        return serialize(key, list);
      },
      message(verb),
    );
    return saved;
  }

  async function remove<T extends { id: string; title: string; start?: string }>(key: FileKey, id: string, message: (title: string) => string): Promise<T[]> {
    const title = (await load<T>(key)).find((x) => x.id === id)?.title ?? id;
    let saved: T[] = [];
    await updateFile(PATHS[key], (text) => serialize(key, (saved = parse<T>(key, text).filter((x) => x.id !== id))), message(title));
    return saved;
  }

  const saveActivity = (a: Activity, who: string) =>
    upsert<Activity>("activities", a, who, (verb) => `Calendar: ${verb} "${a.title}" (${who}) [skip ci]`);
  const deleteActivity = (id: string, who: string) =>
    remove<Activity>("activities", id, (title) => `Calendar: delete "${title}" (${who}) [skip ci]`);

  const saveIdea = (i: Idea, who: string) =>
    upsert<Idea>("ideas", i, who, (verb) => `Ideas: ${verb} "${i.title}" (${who}) [skip ci]`);
  const deleteIdea = (id: string, who: string) =>
    remove<Idea>("ideas", id, (title) => `Ideas: delete "${title}" (${who}) [skip ci]`);

  /** A dated idea goes onto the calendar (keeping where it came from) and leaves the Ideas board. */
  async function scheduleIdea(a: Activity, ideaId: string | null, who: string): Promise<{ activities: Activity[]; ideas: Idea[] }> {
    const allIdeas = await loadIdeas();
    const stored = ideaId ? allIdeas.find((x) => x.id === ideaId) : undefined;
    const activities = await saveActivity({ ...a, source: stored?.source ?? a.source ?? { kind: "manual", author: who } }, who);
    const ideas = stored ? await deleteIdea(stored.id, who) : allIdeas;
    return { activities, ideas };
  }

  /** An activity whose start date was cleared goes back to the Ideas board (To be sorted), keeping where it came from. */
  async function unscheduleActivity(i: Idea, who: string): Promise<{ activities: Activity[]; ideas: Idea[] }> {
    const all = await loadActivities();
    const stored = all.find((x) => x.id === i.id);
    const ideas = await saveIdea({ ...i, tier: "sort", source: stored?.source ?? { kind: "manual", author: who } }, who);
    const activities = stored ? await deleteActivity(stored.id, who) : all;
    return { activities, ideas };
  }

  /** Ideas from one Slack mention (one, or several from a thread), saved in one commit. Slack can deliver the same
   *  mention twice, so a mention whose ideas are already on the board is skipped. Returns how many were added. */
  async function addSlackIdeas(list: Idea[], who: string): Promise<number> {
    const eventId = list[0]?.source?.eventId;
    if (!list.length || (eventId && (await loadIdeas()).some((x) => x.source?.eventId === eventId))) return 0;
    const now = new Date().toISOString();
    const by = `${who} via Slack`;
    let added = 0;
    await updateFile(
      IDEAS_PATH,
      (text) => {
        const cur = parse<Idea>("ideas", text);
        if (eventId && cur.some((x) => x.source?.eventId === eventId)) return serialize("ideas", cur);
        added = list.length;
        return serialize("ideas", [...cur, ...list.map((i) => ({ ...i, created: now, createdBy: by, updated: now, updatedBy: by }))]);
      },
      list.length === 1 ? `Ideas: add "${list[0].title}" (${by}) [skip ci]` : `Ideas: add ${list.length} ideas from a Slack thread (${by}) [skip ci]`,
    );
    return added;
  }

  /** Add context from Slack to the end of a card's description; nothing else on the card changes. If the card moved
   *  between the board and the calendar meanwhile, this reports it as missing rather than guessing. */
  async function addContext(kind: "idea" | "activity", id: string, title: string, notes: Note[], day: string, who: string): Promise<"added" | "nothing" | "full" | "missing"> {
    const key: FileKey = kind === "idea" ? "ideas" : "activities";
    const by = `${who} via Slack`;
    let result: "added" | "nothing" | "full" | "missing" = "missing";
    await updateFile(
      PATHS[key],
      (text) => {
        const list = parse<Idea | Activity>(key, text);
        const i = list.findIndex((x) => x.id === id);
        if (i < 0) { result = "missing"; return text ?? serialize(key, list); }
        const r = appendNotes(list[i].desc ?? "", notes, day);
        result = r.full ? "full" : r.added ? "added" : "nothing";
        if (result !== "added") return text!; // all of it or none of it
        list[i] = { ...list[i], desc: r.desc, updated: new Date().toISOString(), updatedBy: by };
        return serialize(key, list);
      },
      `GTM ${kind === "idea" ? "ideas" : "calendar"}: add context to "${title}" (${by}) [skip ci]`,
    );
    return result;
  }

  /** Save what the idea form sent. With a start date it goes onto the calendar instead and leaves the board;
   *  a calendar activity whose start date was cleared comes back to To be sorted. */
  async function submitIdea(idea: Idea, who: string): Promise<{ activities?: Activity[]; ideas?: Idea[]; scheduled?: true; unscheduled?: true }> {
    if (idea.start) {
      const { tier: _t, order: _o, ...activity } = idea;
      const existing = (await loadIdeas()).some((x) => x.id === idea.id) ? idea.id : null;
      return { ...(await scheduleIdea(activity as Activity, existing, who)), scheduled: true };
    }
    if ((await loadActivities()).some((x) => x.id === idea.id)) return { ...(await unscheduleActivity(idea, who)), unscheduled: true };
    // The browser never sets where an idea came from; the stored source is kept (see upsert).
    return { ideas: await saveIdea({ ...idea, source: { kind: "manual", author: who } }, who) };
  }

  return { loadActivities, loadIdeas, saveActivity, deleteActivity, saveIdea, deleteIdea, scheduleIdea, unscheduleActivity, submitIdea, addSlackIdeas, addContext };
}
export type Store = ReturnType<typeof makeStore>;

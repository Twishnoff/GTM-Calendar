// GitHub Pages has no server, so the browser talks to GitHub directly:
//  - anyone with the link can look (the data repo is public, read without signing in);
//  - to change anything, a teammate signs in once with their own GitHub token. It stays in this browser and is
//    sent only to GitHub. GitHub decides who may write: the token must be allowed to push to the data repo.
import { Conflict, GhError, makeGithub } from "./github-core";
import { EVENTS_PATH, IDEAS_PATH, makeStore, parse } from "./store-core";
import { clean, cleanIdea, type Activity, type Idea } from "./events";
import { SignedOut, type Backend } from "./backend";

/** owner/name of the repo that holds the data, and its branch. Set when the site is built (see the Pages workflow). */
export const DATA_REPO = process.env.NEXT_PUBLIC_DATA_REPO || "";
export const DATA_BRANCH = process.env.NEXT_PUBLIC_DATA_BRANCH || "main";
// These two are only for local testing against a stand-in server.
const API = process.env.NEXT_PUBLIC_GITHUB_API_URL || "https://api.github.com";
const RAW = process.env.NEXT_PUBLIC_GITHUB_RAW_URL || "https://raw.githubusercontent.com";

export type Session = { token: string; name: string };
const KEY = "team-calendar-session:" + DATA_REPO;

export function getSession(): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || "null");
    return s && typeof s.token === "string" && typeof s.name === "string" ? s : null;
  } catch {
    return null;
  }
}
export function signOut() {
  try { localStorage.removeItem(KEY); } catch { /* private mode: nothing was stored */ }
}

const headers = (token: string) => ({ Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28" });

/** Check a token with GitHub and remember it. The person's GitHub name labels the changes they make. */
export async function signIn(rawToken: string): Promise<Session> {
  const token = rawToken.trim();
  if (!token) throw new Error("Paste your GitHub token.");
  let me: Response, repo: Response;
  try {
    [me, repo] = await Promise.all([
      fetch(`${API}/user`, { headers: headers(token), cache: "no-store" }),
      fetch(`${API}/repos/${DATA_REPO}`, { headers: headers(token), cache: "no-store" }),
    ]);
  } catch {
    throw new Error("Couldn't reach GitHub. Check your connection and try again.");
  }
  if (me.status === 401) throw new Error("GitHub didn't accept that token. Check that you copied all of it and that it hasn't expired.");
  if (!me.ok) throw new Error(`GitHub answered HTTP ${me.status}. Try again in a minute.`);
  if (!repo.ok) throw new Error(`That token can't open ${DATA_REPO}. A fine-grained token needs that repository selected, with Contents: Read and write.`);
  const u = await me.json();
  const r = await repo.json().catch(() => ({}));
  if (r?.permissions?.push === false) throw new Error(`Your GitHub account can't write to ${DATA_REPO}. Ask the repo's owner to add you as a collaborator.`);
  const name = String((typeof u.name === "string" && u.name.trim()) || u.login || "").slice(0, 60);
  if (!name) throw new Error("GitHub didn't say whose token that is. Try another token.");
  const session = { token, name };
  try { localStorage.setItem(KEY, JSON.stringify(session)); } catch { /* private mode: signed in until the tab closes */ }
  memory = session;
  return session;
}

let memory: Session | null = null; // covers browsers that block localStorage
const current = () => getSession() ?? memory;

const store = makeStore(makeGithub(() => {
  const s = current();
  if (!s) throw new SignedOut();
  return { token: s.token, repo: DATA_REPO, branch: DATA_BRANCH, api: API };
}));

/** Run a GitHub call; turn GitHub's answers into messages a teammate can act on. */
async function run<T>(what: () => Promise<T>): Promise<T> {
  try {
    return await what();
  } catch (e) {
    if (e instanceof GhError && e.status === 401) { signOut(); memory = null; throw new SignedOut(); }
    if (e instanceof GhError && (e.status === 403 || e.status === 404)) {
      throw new Error(`your token can't write to ${DATA_REPO}. A fine-grained token needs Contents: Read and write on that repository (and an owner's approval, if your organization asks for one); a collaborator on someone else's repo needs a classic token with the public_repo scope.`);
    }
    if (e instanceof Conflict) throw new Error("someone else saved at the same moment. Try again.");
    throw e;
  }
}

/** Read one data file without signing in. A missing file is an empty list. */
async function readPublic<T>(key: "activities" | "ideas", path: string): Promise<T[]> {
  const res = await fetch(`${RAW}/${DATA_REPO}/${DATA_BRANCH}/${path}`, { cache: "no-store" });
  if (res.status === 404) return [];
  if (!res.ok) throw new Error(`GitHub read ${path}: HTTP ${res.status}`);
  return parse<T>(key, await res.text());
}

export const pagesBackend: Backend = {
  async load() {
    // Signed in: GitHub's API, which is fresh. Not signed in: the public file, which GitHub caches for about 5 minutes.
    if (current()) {
      const [activities, ideas] = await run(() => Promise.all([store.loadActivities(), store.loadIdeas()]));
      return { activities, ideas };
    }
    const [activities, ideas] = await Promise.all([readPublic<Activity>("activities", EVENTS_PATH), readPublic<Idea>("ideas", IDEAS_PATH)]);
    return { activities, ideas };
  },
  async saveActivity(raw) {
    const s = current(), a = clean(raw);
    if (!s) throw new SignedOut();
    if (typeof a === "string") throw new Error(a);
    return { activities: await run(() => store.saveActivity(a, s.name)) };
  },
  async deleteActivity(id) {
    const s = current();
    if (!s) throw new SignedOut();
    return { activities: await run(() => store.deleteActivity(id, s.name)) };
  },
  async saveIdea(raw) {
    const s = current(), i = cleanIdea(raw);
    if (!s) throw new SignedOut();
    if (typeof i === "string") throw new Error(i);
    return run(() => store.submitIdea(i, s.name));
  },
  async deleteIdea(id) {
    const s = current();
    if (!s) throw new SignedOut();
    return { ideas: await run(() => store.deleteIdea(id, s.name)) };
  },
};

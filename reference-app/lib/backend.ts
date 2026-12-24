// How the page talks to storage. Two versions, same shape:
//  - apiBackend (below): the app's own /api routes, for hosts that run a server.
//  - pagesBackend (lib/backend-pages.ts): straight from the browser to GitHub, for GitHub Pages.
import type { Activity, Idea } from "./events";

export type Saved = { activities?: Activity[]; ideas?: Idea[]; scheduled?: boolean; unscheduled?: boolean };

/** The person has to sign in (again) before this can work. */
export class SignedOut extends Error {}

export type Backend = {
  load(): Promise<{ activities: Activity[]; ideas: Idea[] }>;
  saveActivity(raw: unknown): Promise<Saved>;
  deleteActivity(id: string): Promise<Saved>;
  saveIdea(raw: unknown): Promise<Saved>;
  deleteIdea(id: string): Promise<Saved>;
};

async function api(url: string, method: "GET" | "POST" | "DELETE", body?: unknown) {
  const r = await fetch(url, { method, cache: "no-store", headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined });
  if (r.status === 401) throw new SignedOut();
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error || "try again.");
  return j;
}

export const apiBackend: Backend = {
  async load() {
    const [a, b] = await Promise.all([api("/api/events", "GET"), api("/api/ideas", "GET")]);
    return { activities: a.activities, ideas: b.ideas };
  },
  saveActivity: (raw) => api("/api/events", "POST", raw),
  deleteActivity: (id) => api("/api/events?id=" + encodeURIComponent(id), "DELETE"),
  saveIdea: (raw) => api("/api/ideas", "POST", raw),
  deleteIdea: (id) => api("/api/ideas?id=" + encodeURIComponent(id), "DELETE"),
};

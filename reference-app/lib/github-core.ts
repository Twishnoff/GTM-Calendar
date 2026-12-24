// GitHub is the database: every save is a commit on a branch of the data repo.
// This file runs on the server (lib/github.ts, token from the host's environment variables) and in the browser
// (lib/backend-pages.ts on GitHub Pages, token from the signed-in editor), so it uses no Node-only APIs.

export type GhConfig = { token: string; repo: string; branch: string; api?: string };
export type GhFile = { text: string; sha: string };
export class Conflict extends Error {}
/** GitHub said no: the HTTP status says why (401 bad token, 403/404 no access to the repo). */
export class GhError extends Error {
  status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

// Base64 that keeps non-English text intact, in Node and in browsers.
const toB64 = (text: string) => {
  let bin = "";
  for (const b of new TextEncoder().encode(text)) bin += String.fromCharCode(b);
  return btoa(bin);
};
const fromB64 = (b64: string) => new TextDecoder().decode(Uint8Array.from(atob(b64.replace(/\s/g, "")), (c) => c.charCodeAt(0)));

export function makeGithub(cfg: () => GhConfig) {
  async function gh(path: string, init: RequestInit = {}) {
    const { token, api } = cfg();
    const res = await fetch((api || "https://api.github.com") + path, {
      ...init,
      cache: "no-store",
      headers: {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(init.headers || {}),
      },
    });
    return res;
  }

  async function readFile(path: string): Promise<GhFile | null> {
    const { repo, branch } = cfg();
    const res = await gh(`/repos/${repo}/contents/${encodeURIComponent(path).replace(/%2F/g, "/")}?ref=${branch}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new GhError(`GitHub read ${path}: HTTP ${res.status}`, res.status);
    const j = await res.json();
    return { text: fromB64(j.content), sha: j.sha };
  }

  async function listDir(path: string): Promise<string[]> {
    const { repo, branch } = cfg();
    const res = await gh(`/repos/${repo}/contents/${path}?ref=${branch}`);
    if (!res.ok) throw new GhError(`GitHub list ${path}: HTTP ${res.status}`, res.status);
    return (await res.json()).filter((e: { type: string }) => e.type === "file").map((e: { name: string }) => e.name);
  }

  async function writeFile(path: string, text: string, sha: string | null, message: string) {
    const { repo, branch } = cfg();
    const res = await gh(`/repos/${repo}/contents/${path}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message, branch, content: toB64(text), ...(sha ? { sha } : {}) }),
    });
    if (res.status === 409 || res.status === 422) throw new Conflict(`${path} changed on GitHub`);
    if (!res.ok) throw new GhError(`GitHub write ${path}: HTTP ${res.status}`, res.status);
  }

  /** Read, transform, write; on a conflict re-read and re-apply (up to 4 tries). */
  async function updateFile(path: string, transform: (text: string | null) => string, message: string) {
    for (let attempt = 0; attempt < 4; attempt++) {
      const cur = await readFile(path);
      const next = transform(cur?.text ?? null);
      if (cur && next === cur.text) return;
      try {
        await writeFile(path, next, cur?.sha ?? null, message);
        return;
      } catch (e) {
        if (!(e instanceof Conflict) || attempt === 3) throw e;
      }
    }
  }

  return { readFile, listDir, writeFile, updateFile };
}
export type Github = ReturnType<typeof makeGithub>;

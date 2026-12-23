import "server-only";

// GitHub is the database: every save is a commit on GITHUB_BRANCH of GITHUB_REPO.

// GITHUB_API_URL is only for local testing against a stand-in server.
const API = process.env.GITHUB_API_URL || "https://api.github.com";

function cfg() {
  // CAL_GITHUB_TOKEN first; GITHUB_TOKEN works as a fallback.
  const token = process.env.CAL_GITHUB_TOKEN || process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPO;
  const branch = process.env.GITHUB_BRANCH || "main";
  if (!token) throw new Error("CAL_GITHUB_TOKEN is not set");
  if (!repo) throw new Error("GITHUB_REPO is not set (owner/name of the repo that stores the calendar data)");
  return { token, repo, branch };
}

async function gh(path: string, init: RequestInit = {}) {
  const { token } = cfg();
  const res = await fetch(API + path, {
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

export type GhFile = { text: string; sha: string };

export async function readFile(path: string): Promise<GhFile | null> {
  const { repo, branch } = cfg();
  const res = await gh(`/repos/${repo}/contents/${encodeURIComponent(path).replace(/%2F/g, "/")}?ref=${branch}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`GitHub read ${path}: HTTP ${res.status}`);
  const j = await res.json();
  return { text: Buffer.from(j.content, "base64").toString("utf8"), sha: j.sha };
}

export async function listDir(path: string): Promise<string[]> {
  const { repo, branch } = cfg();
  const res = await gh(`/repos/${repo}/contents/${path}?ref=${branch}`);
  if (!res.ok) throw new Error(`GitHub list ${path}: HTTP ${res.status}`);
  return (await res.json()).filter((e: { type: string }) => e.type === "file").map((e: { name: string }) => e.name);
}

export class Conflict extends Error {}

export async function writeFile(path: string, text: string, sha: string | null, message: string) {
  const { repo, branch } = cfg();
  const res = await gh(`/repos/${repo}/contents/${path}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message, branch, content: Buffer.from(text, "utf8").toString("base64"), ...(sha ? { sha } : {}) }),
  });
  if (res.status === 409 || res.status === 422) throw new Conflict(`${path} changed on GitHub`);
  if (!res.ok) throw new Error(`GitHub write ${path}: HTTP ${res.status}`);
}

/** Read, transform, write; on a conflict re-read and re-apply (up to 4 tries). */
export async function updateFile(path: string, transform: (text: string | null) => string, message: string) {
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

import "server-only";
import { makeGithub } from "./github-core";

// Server side: one token for the whole team, kept in the host's environment variables.
// GITHUB_API_URL is only for local testing against a stand-in server.
export const { readFile, listDir, writeFile, updateFile } = makeGithub(() => {
  // CAL_GITHUB_TOKEN first; GITHUB_TOKEN works as a fallback.
  const token = process.env.CAL_GITHUB_TOKEN || process.env.GITHUB_TOKEN;
  const repo = process.env.GITHUB_REPO;
  if (!token) throw new Error("CAL_GITHUB_TOKEN is not set");
  if (!repo) throw new Error("GITHUB_REPO is not set (owner/name of the repo that stores the calendar data)");
  return { token, repo, branch: process.env.GITHUB_BRANCH || "main", api: process.env.GITHUB_API_URL };
});
export { Conflict } from "./github-core";
export type { GhFile } from "./github-core";

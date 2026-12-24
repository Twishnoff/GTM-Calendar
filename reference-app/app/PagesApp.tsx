"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Calendar, { type Auth } from "./Calendar";
import { APP_NAME, BRAND_LINE } from "@/lib/config";
import type { Activity, Idea } from "@/lib/events";
import { DATA_REPO, getSession, pagesBackend, signIn, signOut } from "@/lib/backend-pages";

const [OWNER] = DATA_REPO.split("/");
const FINE_GRAINED_URL = "https://github.com/settings/personal-access-tokens/new";
const CLASSIC_URL = "https://github.com/settings/tokens/new?scopes=public_repo&description=" + encodeURIComponent(APP_NAME);

/** The whole app on GitHub Pages: anyone can look; signing in with a GitHub token lets a teammate make changes. */
export default function PagesApp() {
  const [who, setWho] = useState("");
  const [data, setData] = useState<{ activities: Activity[]; ideas: Idea[]; failed: boolean } | null>(null);
  const [asking, setAsking] = useState<"" | "edit" | "expired">("");
  const [token, setToken] = useState("");
  const [err, setErr] = useState("");
  const [checking, setChecking] = useState(false);
  const dlg = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!DATA_REPO) return;
    setWho(getSession()?.name ?? "");
    const fail = () => setData({ activities: [], ideas: [], failed: true });
    pagesBackend.load()
      .then((d) => setData({ ...d, failed: false }))
      .catch(() => {
        // A saved token GitHub no longer accepts has just been dropped: show the public copy instead.
        if (getSession()) return fail();
        setWho("");
        pagesBackend.load().then((d) => setData({ ...d, failed: false })).catch(fail);
      });
  }, []);

  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    if (asking && !d.open) { d.showModal(); input.current?.focus(); }
    if (!asking && d.open) d.close();
  }, [asking]);

  const ask = useCallback((why: "edit" | "expired") => { setErr(""); setToken(""); setAsking(why); }, []);
  const auth = useMemo<Auth>(() => ({
    signIn: () => ask("edit"),
    signOut: () => { signOut(); setWho(""); },
    expired: () => { signOut(); setWho(""); ask("expired"); },
  }), [ask]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setChecking(true); setErr("");
    try {
      setWho((await signIn(token)).name);
      setToken("");
      setAsking("");
    } catch (x) {
      setErr(x instanceof Error ? x.message : "Sign-in didn't finish. Please try again.");
    } finally {
      setChecking(false);
    }
  }

  if (!DATA_REPO) {
    return (
      <main className="login">
        <div className="card">
          <p className="brand">{BRAND_LINE}</p>
          <h1>{APP_NAME}</h1>
          <p className="err" role="alert">This site was built without a data repo. Set NEXT_PUBLIC_DATA_REPO (owner/name) when building; the GitHub Pages workflow in this repo does that for you.</p>
        </div>
      </main>
    );
  }
  if (!data) return <main className="login"><p className="hint" role="status">Loading the calendar…</p></main>;

  return (
    <>
      <Calendar who={who} initial={data.activities} initialIdeas={data.ideas} loadFailed={data.failed} backend={pagesBackend} auth={auth} />
      <dialog ref={dlg} onClose={() => setAsking("")} onClick={(e) => { if (e.target === dlg.current) setAsking(""); }}>
        <div className="mhead">
          <h2>Sign in to edit</h2>
          <button type="button" className="x" aria-label="Close" onClick={() => setAsking("")}>×</button>
        </div>
        <form className="form" onSubmit={submit}>
          {asking === "expired" && <p className="err" role="alert">GitHub stopped accepting your token (it may have expired). Sign in again with a new one.</p>}
          <p className="hint">
            Anyone can view this calendar. To change it, sign in with a GitHub token that can write to <b>{DATA_REPO}</b>. Your GitHub name goes on the changes you make.
          </p>
          <ul className="steps">
            <li>
              <b>If the repo is yours</b> (you are {OWNER}, or a member of the {OWNER} organization): <a href={FINE_GRAINED_URL} target="_blank" rel="noopener noreferrer">create a fine-grained token ↗</a> with
              Repository access → <b>Only select repositories</b> → <b>{DATA_REPO}</b>, and Permissions → <b>Contents: Read and write</b>.
            </li>
            <li>
              <b>If you were added as a collaborator:</b> <a href={CLASSIC_URL} target="_blank" rel="noopener noreferrer">create a classic token ↗</a> with the <b>public_repo</b> scope
              (GitHub&apos;s fine-grained tokens can&apos;t reach another person&apos;s repo).
            </li>
            <li>Give it an expiry date, generate it and paste it below.</li>
          </ul>
          <label>GitHub token
            <input ref={input} type="password" value={token} autoComplete="off" spellCheck={false} placeholder="github_pat_…" onChange={(e) => setToken(e.target.value)} />
          </label>
          <p className="hint">The token is kept in this browser only and is sent only to GitHub. Sign out to remove it.</p>
          {err && <p className="err" role="alert">{err}</p>}
          <div className="acts">
            <button type="button" onClick={() => setAsking("")}>Cancel</button>
            <button type="submit" className="pri" disabled={checking}>{checking ? "Checking…" : "Sign in"}</button>
          </div>
        </form>
      </dialog>
    </>
  );
}

"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MAX_DESC, type Activity, type Idea, type Rep, type Source, type Tier, DAYS, TIERS, TYPES, cadText, countRuns, dateKey, fmtDate, moveActivity, normalizeUrl, parseDate, shortUrl, typeColor, weekBars } from "@/lib/events";
import IdeasBoard from "./IdeasBoard";
import { BRAND_LINE } from "@/lib/config";
import { apiBackend, SignedOut, type Backend, type Saved } from "@/lib/backend";

type Kind = "event" | "idea";
type Form = {
  kind: Kind; id: string; isNew: boolean; title: string; desc: string; type: string; start: string; end: string; url: string;
  repOn: boolean; cad: Rep["mode"]; days: number[]; every: number; tier: Tier; order: number; source?: Source;
};

const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const POLL_MS = 60_000;

function formRep(f: Form): Rep | null {
  if (!f.repOn) return null;
  return f.cad === "days" ? { mode: "days", days: [...f.days].sort(), every: f.every } : { mode: f.cad };
}

function SourceLine({ s }: { s?: Source }) {
  if (s?.kind !== "slack") return null;
  return (
    <p className="srcline">
      From Slack: {s.author || "someone"}{s.channel ? " in " + s.channel : ""}
      {s.url?.startsWith("https://") && <> · <a href={s.url} target="_blank" rel="noopener noreferrer">{s.thread ? "View thread ↗" : "View post ↗"}</a></>}
    </p>
  );
}

/** How signing in and out works on this host. The default is the server's Google sign-in. */
export type Auth = {
  /** Set where people can look without signing in (GitHub Pages): called when someone not signed in tries to change something. */
  signIn?: () => void;
  signOut: () => void;
  /** The sign-in stopped working in the middle of something (expired session, revoked token). */
  expired: () => void;
};
const serverAuth: Auth = {
  signOut: async () => { await fetch("/api/login", { method: "DELETE" }); location.href = "/login"; },
  expired: () => { location.href = "/login"; },
};

export default function Calendar({ who, initial, initialIdeas, loadFailed, backend = apiBackend, auth = serverAuth }: {
  who: string; initial: Activity[]; initialIdeas: Idea[]; loadFailed: boolean; backend?: Backend; auth?: Auth;
}) {
  const today = new Date();
  const [view, setView] = useState<"calendar" | "ideas">("calendar");
  const [ym, setYm] = useState({ y: today.getFullYear(), m: today.getMonth() });
  const [items, setItems] = useState<Activity[]>(initial);
  const [ideas, setIdeas] = useState<Idea[]>(initialIdeas);
  const [note, setNote] = useState<{ text: string; bad?: boolean }>(
    loadFailed ? { text: "Couldn't load from GitHub. Reload to try again.", bad: true } : { text: "" },
  );
  const [mode, setMode] = useState<"none" | "det" | "form">("none");
  const [viewId, setViewId] = useState<string | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [err, setErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [armedDelete, setArmedDelete] = useState(false);
  const [typeOpen, setTypeOpen] = useState(false);
  const [tAct, setTAct] = useState(0);
  const dlg = useRef<HTMLDialogElement>(null);
  const titleInput = useRef<HTMLInputElement>(null);
  const typeBtn = useRef<HTMLButtonElement>(null);
  const typeList = useRef<HTMLUListElement>(null);
  const busy = useRef(false); // skip polling while a save is in flight, so it can't overwrite it
  // Dragging a bar: which activity, and which of its days was grabbed (that day lands where it's dropped).
  const drag = useRef<{ id: string; grabbed: string } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);
  const [dropRange, setDropRange] = useState<{ start: string; end: string } | null>(null);
  const monthTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // ----- #calendar / #ideas -----
  useEffect(() => {
    const sync = () => setView(location.hash === "#ideas" ? "ideas" : "calendar");
    sync();
    addEventListener("hashchange", sync);
    return () => removeEventListener("hashchange", sync);
  }, []);

  // ----- data -----
  const refresh = useCallback(async () => {
    if (busy.current) return;
    try {
      const d = await backend.load();
      if (busy.current) return;
      setItems(d.activities); setIdeas(d.ideas); setNote({ text: "" });
    } catch (e) {
      if (e instanceof SignedOut) return auth.expired();
      setNote({ text: "Couldn't reach GitHub just now. Showing what was loaded last.", bad: true });
    }
  }, [backend, auth]);
  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) refresh(); }, POLL_MS);
    const onVis = () => { if (!document.hidden) refresh(); };
    document.addEventListener("visibilitychange", onVis);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", onVis); };
  }, [refresh]);
  // Signing in or out switches between the public copy and the live one, so load again.
  const firstWho = useRef(who);
  useEffect(() => { if (firstWho.current !== who) { firstWho.current = who; refresh(); } }, [who, refresh]);

  /** Save through the backend; on success apply whatever lists it returns. */
  async function call(what: () => Promise<Saved>): Promise<Saved | null> {
    setSaving(true); setErr(""); busy.current = true;
    try {
      const j = await what();
      if (j.activities) setItems(j.activities);
      if (j.ideas) setIdeas(j.ideas);
      return j;
    } catch (e) {
      if (e instanceof SignedOut) { auth.expired(); return null; }
      setErr("Couldn't save: " + (e instanceof TypeError || !(e instanceof Error) ? "check your connection and try again." : e.message || "try again."));
      return null;
    } finally {
      setSaving(false); busy.current = false;
    }
  }

  // ----- dialog -----
  useEffect(() => {
    const d = dlg.current;
    if (!d) return;
    if (mode !== "none" && !d.open) d.showModal();
    if (mode === "none" && d.open) d.close();
  }, [mode]);
  useEffect(() => { if (mode === "form") titleInput.current?.focus(); }, [mode, form?.id]);

  const close = () => { setMode("none"); setViewId(null); setForm(null); setTypeOpen(false); setArmedDelete(false); };
  const canEdit = !!who;
  const startForm = (f: Form) => { if (!canEdit) return auth.signIn?.(); setForm(f); setErr(""); setArmedDelete(false); setTypeOpen(false); setViewId(null); setMode("form"); };

  const blank = (kind: Kind, date: string): Form => ({
    kind, id: uid(), isNew: true, title: "", desc: "", type: TYPES[0].name, start: date, end: date, url: "",
    repOn: false, cad: "daily", days: date ? [parseDate(date).getDay()] : [], every: 1, tier: "sort", order: Date.now(),
  });
  const fromDoc = (kind: Kind, a: Activity | Idea): Form => ({
    kind, id: a.id, isNew: false, title: a.title, desc: a.desc || "", type: a.type, start: a.start, end: a.end, url: a.url ?? "",
    repOn: !!a.rep, cad: a.rep?.mode ?? "daily", days: a.rep?.days ?? (a.start ? [parseDate(a.start).getDay()] : []), every: a.rep?.every ?? 1,
    tier: "tier" in a ? a.tier : "sort", order: "order" in a ? a.order : Date.now(), source: a.source,
  });
  function openDetails(id: string) { setViewId(id); setForm(null); setErr(""); setArmedDelete(false); setTypeOpen(false); setMode("det"); }
  const openIdea = (id: string) => { const i = ideas.find((x) => x.id === id); if (i) startForm(fromDoc("idea", i)); };
  const cancel = () => {
    if (form?.kind === "event" && !form.isNew && items.some((x) => x.id === form.id)) openDetails(form.id);
    else close();
  };
  const upd = (p: Partial<Form>) => setForm((f) => (f ? { ...f, ...p } : f));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    const title = form.title.trim();
    const isIdea = form.kind === "idea";
    if (!title) return setErr(!form.start ? "Add a title first, so the idea makes sense on the Ideas board." : isIdea ? "Add a title for the idea." : "Add an activity title.");
    if (!form.start && form.end) return setErr("Add a start date, or clear the end date.");
    const end = form.start && !form.end ? form.start : form.end;
    if (form.start && end < form.start) return setErr("End date can't be before the start date.");
    const rep = formRep(form);
    if (rep?.mode === "days" && !rep.days?.length) return setErr("Pick at least one day of the week.");
    if (form.start && rep && !countRuns({ start: form.start, end, rep })) return setErr("That cadence doesn't land on any day between the start and end dates.");
    const url = normalizeUrl(form.url);
    if (url === null) return setErr("That link doesn't look like a web address. Paste the full link, like https://docs.google.com/…");
    const base = { id: form.id, title, desc: form.desc.trim(), type: form.type, start: form.start, end, rep, url };

    if (!isIdea && !form.start) {
      // No start date: the activity goes back to Ideas → To be sorted (Delete removes it for good).
      if (await call(() => backend.saveIdea({ ...base, tier: "sort", order: Date.now() }))) {
        close();
        setNote({ text: `“${title}” moved to Ideas, in To be sorted.` });
      }
      return;
    }
    if (!isIdea) {
      if (await call(() => backend.saveActivity(base))) { if (form.isNew) close(); else openDetails(form.id); }
      return;
    }
    const j = await call(() => backend.saveIdea({ ...base, tier: form.tier, order: form.order }));
    if (!j) return;
    close();
    if (j.scheduled) {
      const d = parseDate(form.start);
      setYm({ y: d.getFullYear(), m: d.getMonth() });
      setNote({ text: `“${title}” is on the calendar for ${fmtDate(form.start)}.` });
    }
  }
  async function del() {
    if (!form) return;
    if (!armedDelete) { setArmedDelete(true); setTimeout(() => setArmedDelete(false), 4000); return; }
    const { kind, id } = form;
    if (await call(() => (kind === "idea" ? backend.deleteIdea(id) : backend.deleteActivity(id)))) close();
  }
  async function moveIdea(id: string, tier: Tier, order: number) {
    const i = ideas.find((x) => x.id === id);
    if (!i) return;
    if (!canEdit) return auth.signIn?.();
    setIdeas((list) => list.map((x) => (x.id === id ? { ...x, tier, order } : x))); // show the move right away
    if (!(await call(() => backend.saveIdea({ ...i, tier, order })))) {
      setNote({ text: "Couldn't move that idea. Reload and try again.", bad: true });
    }
  }

  // ----- type picker -----
  const openTypes = () => { setTAct(Math.max(0, TYPES.findIndex((t) => t.name === form?.type))); setTypeOpen(true); };
  useEffect(() => { if (typeOpen) typeList.current?.focus(); }, [typeOpen]);
  const pickType = (name: string) => { upd({ type: name }); setTypeOpen(false); typeBtn.current?.focus(); };
  function typeKeys(e: React.KeyboardEvent) {
    if (e.key === "ArrowDown") { e.preventDefault(); setTAct((i) => (i + 1) % TYPES.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setTAct((i) => (i - 1 + TYPES.length) % TYPES.length); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pickType(TYPES[tAct].name); }
    else if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setTypeOpen(false); typeBtn.current?.focus(); }
    else if (e.key === "Tab") setTypeOpen(false);
  }

  // ----- drag a bar to another day -----
  /** The day under the pointer in a week row (its 7 columns are equal width). */
  const dayAt = (e: React.DragEvent, days: { k: string }[]) => {
    const r = e.currentTarget.getBoundingClientRect();
    const col = Math.min(6, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * 7)));
    return days[col].k;
  };
  function startDrag(e: React.DragEvent, id: string, firstDay: string, span: number) {
    const r = e.currentTarget.getBoundingClientRect();
    const col = Math.min(span - 1, Math.max(0, Math.floor(((e.clientX - r.left) / r.width) * span)));
    const d = parseDate(firstDay);
    drag.current = { id, grabbed: dateKey(new Date(d.getFullYear(), d.getMonth(), d.getDate() + col)) };
    setDragId(id);
    e.dataTransfer.effectAllowed = "move";
    e.dataTransfer.setData("text/plain", id);
  }
  function endDrag() {
    drag.current = null;
    setDragId(null);
    setDropRange(null);
    if (monthTimer.current) clearTimeout(monthTimer.current);
  }
  function overWeek(e: React.DragEvent, days: { k: string }[]) {
    const d = drag.current;
    if (!d) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = "move";
    const a = items.find((x) => x.id === d.id);
    if (!a) return;
    const m = moveActivity(a, d.grabbed, dayAt(e, days));
    setDropRange((r) => (r && r.start === m.start && r.end === m.end ? r : { start: m.start, end: m.end }));
  }
  async function dropOnWeek(e: React.DragEvent, days: { k: string }[]) {
    const d = drag.current;
    if (!d) return;
    e.preventDefault();
    const target = dayAt(e, days);
    endDrag();
    const a = items.find((x) => x.id === d.id);
    if (!a) return;
    const m = moveActivity(a, d.grabbed, target);
    if (m === a) return;
    setItems((list) => list.map((x) => (x.id === a.id ? m : x))); // show the move right away
    const saved = await call(() => backend.saveActivity({ id: m.id, title: m.title, desc: m.desc, type: m.type, start: m.start, end: m.end, rep: m.rep, url: m.url }));
    if (saved) setNote({ text: `Moved “${a.title}” to ${fmtDate(m.start)}${m.end !== m.start ? " – " + fmtDate(m.end) : ""}.` });
    else {
      setItems((list) => list.map((x) => (x.id === a.id ? a : x)));
      setNote({ text: `Couldn't move “${a.title}”. It's back where it was; try again.`, bad: true });
    }
  }
  /** Hold a dragged bar over ‹ or › to flip the month. */
  const hoverMonth = (n: number) => (e: React.DragEvent) => {
    if (!drag.current) return;
    e.preventDefault();
    if (monthTimer.current) return;
    monthTimer.current = setTimeout(() => { monthTimer.current = null; if (drag.current) shift(n); }, 600);
  };
  const leaveMonth = () => { if (monthTimer.current) { clearTimeout(monthTimer.current); monthTimer.current = null; } };

  // ----- month nav -----
  const shift = (n: number) => setYm(({ y, m }) => { const d = new Date(y, m + n, 1); return { y: d.getFullYear(), m: d.getMonth() }; });
  const goToday = () => setYm({ y: today.getFullYear(), m: today.getMonth() });
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (view !== "calendar" || mode !== "none" || /INPUT|TEXTAREA|SELECT/.test((e.target as HTMLElement).tagName)) return;
      if (e.key === "ArrowLeft") shift(-1);
      if (e.key === "ArrowRight") shift(1);
    };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, [mode, view]);

  // ----- grid -----
  // One row per week: seven day boxes behind, activity bars on top that span back-to-back days.
  const weeks = useMemo(() => {
    const first = new Date(ym.y, ym.m, 1);
    const last = new Date(ym.y, ym.m + 1, 0);
    const n = Math.ceil((first.getDay() + last.getDate()) / 7);
    const sorted = [...items].sort((a, b) => a.start.localeCompare(b.start) || b.end.localeCompare(a.end) || a.title.localeCompare(b.title));
    return Array.from({ length: n }, (_, w) => {
      const sun = new Date(ym.y, ym.m, 1 - first.getDay() + w * 7);
      const days = Array.from({ length: 7 }, (_, i) => {
        const d = new Date(sun.getFullYear(), sun.getMonth(), sun.getDate() + i);
        return { d, k: dateKey(d), out: d.getMonth() !== ym.m };
      });
      const bars = weekBars(sun, sorted);
      const lanes = Math.max(0, ...bars.map((b) => b.lane + 1));
      return { key: dateKey(sun), days, bars, lanes };
    });
  }, [items, ym]);
  const todayKey = dateKey(today);
  const monthTitle = new Date(ym.y, ym.m, 1).toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const viewing = viewId ? items.find((x) => x.id === viewId) : undefined;

  const addFromButton = () => startForm(blank("event", today.getFullYear() === ym.y && today.getMonth() === ym.m ? todayKey : dateKey(new Date(ym.y, ym.m, 1))));

  const isIdea = form?.kind === "idea";
  const runs = form ? countRuns({ start: form.start, end: form.end || form.start, rep: formRep(form) }) : 0;
  const cal = view === "calendar";

  return (
    <>
      <header>
        <div className="top">
          <div className="left">
            <p className="brand">{BRAND_LINE}</p>
            <nav className="tabs" aria-label="Views">
              <a href="#calendar" aria-current={cal ? "page" : undefined}>Calendar</a>
              <a href="#ideas" aria-current={!cal ? "page" : undefined}>Ideas {ideas.length > 0 && <span className="cnt">{ideas.length}</span>}</a>
            </nav>
          </div>
          <div className="nav">
            {canEdit
              ? <span className="who">{who} <button type="button" className="linkbtn" onClick={auth.signOut}>Sign out</button></span>
              : auth.signIn && <span className="who">View only <button type="button" className="linkbtn" onClick={auth.signIn}>Sign in to edit</button></span>}
            {cal ? (
              <>
                <button type="button" onClick={goToday}>Today</button>
                <button type="button" className="add" onClick={addFromButton}>+ Add activity</button>
              </>
            ) : (
              <button type="button" className="add" onClick={() => startForm(blank("idea", ""))}>+ Add idea</button>
            )}
          </div>
        </div>
        {cal ? (
          <div className="month nav">
            <button type="button" className="icon" aria-label="Previous month" onClick={() => shift(-1)} onDragOver={hoverMonth(-1)} onDragLeave={leaveMonth}>‹</button>
            <h1>{monthTitle}</h1>
            <button type="button" className="icon" aria-label="Next month" onClick={() => shift(1)} onDragOver={hoverMonth(1)} onDragLeave={leaveMonth}>›</button>
          </div>
        ) : (
          <div>
            <h1>Ideas</h1>
            <p className="sub">Drag cards between tiers. Give an idea a start date and it moves onto the calendar.</p>
          </div>
        )}
      </header>

      {cal ? (
        <main>
          <div className="cal">
            <div className="dow">{DAYS.map((d) => <div key={d}>{d}</div>)}</div>
            <div className="grid">
              {weeks.map((w) => (
                <div key={w.key} className="week" style={{ gridTemplateRows: `30px repeat(${w.lanes}, 24px) minmax(6px, 1fr)` }}
                  onDragOver={(e) => overWeek(e, w.days)} onDrop={(e) => dropOnWeek(e, w.days)}>
                  {w.days.map(({ d, k, out }, i) => (
                    <div key={k} className={"day" + (out ? " out" : "") + (k === todayKey ? " now" : "") + (dropRange && dropRange.start <= k && k <= dropRange.end ? " drop" : "")} style={{ gridColumn: i + 1 }}
                      role="button" tabIndex={0} aria-label={(canEdit ? "Add activity on " : "Sign in to add an activity on ") + fmtDate(k)}
                      onClick={() => startForm(blank("event", k))}
                      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); startForm(blank("event", k)); } }}>
                      <span className="num">{d.getDate()}</span>
                    </div>
                  ))}
                  {w.bars.map((b) => {
                    const e = b.item;
                    const allOut = w.days.slice(b.start, b.start + b.span).every((x) => x.out);
                    return (
                      <button key={e.id + "-" + b.start} type="button" draggable={canEdit}
                        onDragStart={(ev) => startDrag(ev, e.id, w.days[b.start].k, b.span)} onDragEnd={endDrag}
                        className={"ev" + (e.rep ? " on" : "") + (b.fromPrev ? " l" : "") + (b.toNext ? " r" : "") + (allOut ? " out" : "") + (dragId === e.id ? " dragging" : "")}
                        style={{ background: typeColor(e.type), gridColumn: `${b.start + 1} / span ${b.span}`, gridRow: b.lane + 2 }}
                        title={e.type + ": " + e.title + (e.rep ? " — " + cadText(e.rep, e.start) : "")}
                        onClick={() => openDetails(e.id)}>{e.title}</button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          <div className="key">{TYPES.map((t) => <span key={t.name}><i style={{ background: t.color }} />{t.name}</span>)}</div>
          <p className={"note" + (note.bad ? " bad" : "")}>
            {note.text || (!canEdit ? (items.length ? "You're viewing the team's calendar. Sign in to add or change activities." : "No activities yet. Sign in to add the first one.")
              : items.length ? "Shared with the team. Every change is saved to GitHub with your name." : "No activities yet. Click any day to add the first one.")}
          </p>
        </main>
      ) : (
        <main>
          <IdeasBoard ideas={ideas} onOpen={openIdea} onMove={moveIdea} canEdit={canEdit} />
          {note.bad && <p className="note bad">{note.text}</p>}
        </main>
      )}

      <dialog ref={dlg} onClose={close} onClick={(e) => { if (e.target === dlg.current) close(); }}>
        <div className="mhead">
          <div className="mt">
            {mode === "det" && viewing && <span className="tag" style={{ background: typeColor(viewing.type) }}>{viewing.type}</span>}
            <h2>{mode === "det" ? viewing?.title : isIdea ? (form?.isNew ? "Add idea" : "Edit idea") : form?.isNew ? "Add activity" : "Edit activity"}</h2>
          </div>
          <button type="button" className="x" aria-label="Close" onClick={close}>×</button>
        </div>

        {mode === "det" && viewing && (
          <div className="det">
            <p className={"ddesc" + (viewing.desc ? "" : " empty")}>{viewing.desc || "No description."}</p>
            {viewing.url && /^https?:\/\//.test(viewing.url) && (
              <p className="dlink"><span>Link</span><a href={viewing.url} target="_blank" rel="noopener noreferrer">{shortUrl(viewing.url)} ↗</a></p>
            )}
            <SourceLine s={viewing.source} />
            <div className="acts"><button type="button" className="pri" onClick={() => startForm(fromDoc("event", viewing))}>Edit</button></div>
          </div>
        )}

        {mode === "form" && form && (
          <form className="form" onSubmit={save} noValidate>
            <label>Activity title<input ref={titleInput} value={form.title} maxLength={140} autoComplete="off" onChange={(e) => upd({ title: e.target.value })} /></label>
            <label>Description<textarea value={form.desc} maxLength={MAX_DESC} onChange={(e) => upd({ desc: e.target.value })} /></label>
            <label><span>Link <span className="opt">(optional)</span></span>
              <input type="url" inputMode="url" value={form.url} maxLength={2000} autoComplete="off" placeholder="https://docs.google.com/…"
                onChange={(e) => upd({ url: e.target.value })} />
            </label>

            <div className="tsel">
              <span className="lbl" id="typeLbl">Type</span>
              <button ref={typeBtn} type="button" className="tbtn" aria-haspopup="listbox" aria-expanded={typeOpen} aria-labelledby="typeLbl typeTxt"
                onClick={() => (typeOpen ? setTypeOpen(false) : openTypes())}
                onKeyDown={(e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); openTypes(); } }}>
                <i style={{ background: typeColor(form.type) }} /><span id="typeTxt">{form.type}</span><b aria-hidden="true">▾</b>
              </button>
              {typeOpen && (
                <ul ref={typeList} className="tlist" role="listbox" aria-labelledby="typeLbl" tabIndex={-1} aria-activedescendant={"topt" + tAct} onKeyDown={typeKeys}
                  onBlur={(e) => { const to = e.relatedTarget as Node | null; if (to !== typeBtn.current && !e.currentTarget.contains(to)) setTypeOpen(false); }}>
                  {TYPES.map((t, i) => (
                    <li key={t.name} id={"topt" + i} role="option" aria-selected={t.name === form.type} className={i === tAct ? "act" : undefined}
                      style={{ background: t.color }} onClick={() => pickType(t.name)}>{t.name}</li>
                  ))}
                </ul>
              )}
            </div>

            {isIdea && (
              <label>Priority
                <select value={form.tier} onChange={(e) => upd({ tier: e.target.value as Tier, order: Date.now() })}>
                  {TIERS.map((t) => <option key={t.key} value={t.key}>{t.name}</option>)}
                </select>
              </label>
            )}

            <div className="row">
              <label>Start date<input type="date" value={form.start} onChange={(e) => {
                const s = e.target.value;
                upd({ start: s, end: !s ? "" : !form.end || form.end < s ? s : form.end, days: form.days.length || !s ? form.days : [parseDate(s).getDay()] });
              }} /></label>
              <label>End date<input type="date" value={form.end} onChange={(e) => upd({ end: e.target.value })} /></label>
            </div>
            {isIdea && <p className="hint">Leave the dates empty to keep this in Ideas. Add a start date and it moves to the calendar when you save.</p>}
            {!isIdea && !form.start && <p className="hint">No start date: saving moves this off the calendar and back to Ideas, in To be sorted. Use Delete to remove it completely.</p>}

            <label className="chk"><input type="checkbox" checked={form.repOn} onChange={(e) => upd({ repOn: e.target.checked })} /> This is a repeating activity</label>
            {form.repOn && (
              <div className="rep">
                <label>Cadence
                  <select value={form.cad} onChange={(e) => upd({ cad: e.target.value as Rep["mode"] })}>
                    <option value="daily">Every day</option>
                    <option value="weekdays">Weekdays only (Mon–Fri)</option>
                    <option value="days">Specific days of the week</option>
                    <option value="monthly">Monthly, on the same date</option>
                  </select>
                </label>
                {form.cad === "days" && (
                  <>
                    <div className="dpick" role="group" aria-label="Days of the week">
                      {DAYS.map((n, i) => (
                        <button key={n} type="button" aria-label={n} aria-pressed={form.days.includes(i)}
                          onClick={() => upd({ days: form.days.includes(i) ? form.days.filter((x) => x !== i) : [...form.days, i] })}>{n.slice(0, 2)}</button>
                      ))}
                    </div>
                    <label>Repeat every
                      <select value={form.every} onChange={(e) => upd({ every: Number(e.target.value) })}>
                        <option value={1}>week</option><option value={2}>2 weeks</option><option value={3}>3 weeks</option><option value={4}>4 weeks</option>
                      </select>
                    </label>
                  </>
                )}
                <p className="hint">
                  {!form.start || (form.end && form.end < form.start)
                    ? "Pick start and end dates to see the schedule."
                    : `${cadText(formRep(form), form.start)} — runs on ${runs} day${runs === 1 ? "" : "s"} between ${fmtDate(form.start)} and ${fmtDate(form.end || form.start)}.`}
                </p>
              </div>
            )}

            <SourceLine s={form.source} />
            {err && <p className="err">{err}</p>}
            <div className="acts">
              {!form.isNew && <button type="button" className="del" disabled={saving} onClick={del}>{armedDelete ? "Click again to delete" : "Delete"}</button>}
              <button type="button" onClick={cancel}>Cancel</button>
              <button type="submit" className="pri" disabled={saving}>{saving ? "Saving…" : isIdea && form.start ? "Add to calendar" : !isIdea && !form.start ? "Move to Ideas" : "Save"}</button>
            </div>
          </form>
        )}
      </dialog>
    </>
  );
}

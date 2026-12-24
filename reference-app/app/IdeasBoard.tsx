"use client";
import { useState } from "react";
import { BOT_NAME, STATIC_SITE } from "@/lib/config";
import { type Idea, type Tier, TIERS, isTier, parseDate, typeColor } from "@/lib/events";

const byOrder = (a: Idea, b: Idea) => (a.order ?? 0) - (b.order ?? 0) || String(a.created ?? "").localeCompare(String(b.created ?? ""));
const short = (s: string) => parseDate(s).toLocaleDateString("en-US", { month: "short", day: "numeric" });

/** High / Medium / Low priority and To be sorted, top to bottom. Cards drag between them; a click opens the idea. */
export default function IdeasBoard({ ideas, onOpen, onMove, canEdit = true }: {
  ideas: Idea[];
  onOpen: (id: string) => void;
  onMove: (id: string, tier: Tier, order: number) => void;
  /** False for someone who's only looking (GitHub Pages, not signed in): cards open but don't drag. */
  canEdit?: boolean;
}) {
  const [dragId, setDragId] = useState<string | null>(null);
  const [over, setOver] = useState<Tier | null>(null);
  const tierOf = (i: Idea): Tier => (isTier(i.tier) ? i.tier : "sort");

  function drop(e: React.DragEvent, tier: Tier) {
    e.preventDefault();
    setOver(null);
    const id = dragId || e.dataTransfer.getData("text/plain");
    setDragId(null);
    if (!id) return;
    // Dropped on a card: go just before it. Anywhere else in the tier: go to the end.
    const others = ideas.filter((i) => i.id !== id && tierOf(i) === tier).sort(byOrder);
    const target = (e.target as HTMLElement).closest<HTMLElement>("[data-id]")?.dataset.id;
    const idx = target ? others.findIndex((o) => o.id === target) : -1;
    const order = idx < 0 ? (others.at(-1)?.order ?? 0) + 1
      : idx === 0 ? (others[0].order ?? 0) - 1
      : ((others[idx - 1].order ?? 0) + (others[idx].order ?? 0)) / 2;
    const cur = ideas.find((i) => i.id === id);
    if (cur && (tierOf(cur) !== tier || cur.order !== order)) onMove(id, tier, order);
  }

  return (
    <>
      <div className="tiers">
        {TIERS.map((t) => {
          const list = ideas.filter((i) => tierOf(i) === t.key).sort(byOrder);
          return (
            <section key={t.key} aria-label={t.name}
              className={"tier" + (t.key === "sort" ? " sort" : "") + (over === t.key ? " over" : "")}
              onDragOver={(e) => { if (!dragId) return; e.preventDefault(); e.dataTransfer.dropEffect = "move"; setOver(t.key); }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver((o) => (o === t.key ? null : o)); }}
              onDrop={(e) => drop(e, t.key)}>
              <div className="thead">
                {t.key !== "sort" && <i style={{ background: t.color }} />}
                <h2>{t.name}</h2>
                <span className="n">{list.length || ""}</span>
              </div>
              <div className="cards">
                {list.length ? list.map((i) => (
                  <article key={i.id} data-id={i.id} className={"card" + (dragId === i.id ? " dragging" : "")} draggable={canEdit} tabIndex={0} role="button"
                    aria-label={`${i.title}, ${i.type}. Open to edit.`}
                    onDragStart={(e) => { setDragId(i.id); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", i.id); }}
                    onDragEnd={() => { setDragId(null); setOver(null); }}
                    onClick={() => onOpen(i.id)}
                    onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); onOpen(i.id); } }}>
                    <div className="row1">
                      <span className="tag" style={{ background: typeColor(i.type) }}>{i.type}</span>
                      {i.source?.kind === "slack" ? <span className="badge slack">Slack</span> : <span className="badge">Added here</span>}
                    </div>
                    <h3>{i.title}</h3>
                    {i.desc && <p>{i.desc}</p>}
                    <div className="src">
                      {i.source?.author && <span><b>{i.source.author}</b>{i.source.channel ? " in " + i.source.channel : ""}</span>}
                      {i.start && <span className="when">Suggested {short(i.start)}</span>}
                    </div>
                  </article>
                )) : <p className="empty">{t.key === "sort" ? "New ideas land here" : "Drag ideas here"}</p>}
              </div>
            </section>
          );
        })}
      </div>
      {/* The chat bot needs a server, so a static site (GitHub Pages) doesn't have one. */}
      {!STATIC_SITE && <p className="note">Ideas from Slack: mention @{BOT_NAME} in a channel the bot is in and the message lands in To be sorted. Say "add this as context for…" to add to a card that's already here.</p>}
    </>
  );
}

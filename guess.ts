// Turning a Slack @-mention into an idea: tidy the message text, ask a model for a title / type / date,
// and fall back to simple rules if the model can't be reached. No server-only imports, so it's testable.
import { MAX_DESC, TYPES, dateKey } from "./events.ts";
import { BOT_NAME, COMPANY_DESCRIPTION, SCOPE } from "./config.ts";

export type Guess = { title: string; type: string; start: string; end: string };

export { SCOPE } from "./config.ts";

/** Slack's markup to plain text. `names` maps user ids to display names. */
export function slackToText(text: string, botUserId: string, names: Record<string, string> = {}): string {
  return text
    .replace(new RegExp(`<@${botUserId}>`, "g"), "")
    .replace(/<@([A-Z0-9]+)(?:\|([^>]+))?>/g, (_, id, label) => "@" + (names[id] || label || "someone"))
    .replace(/<#[A-Z0-9]+\|([^>]*)>/g, (_, name) => "#" + name)
    .replace(/<!(here|channel|everyone)>/g, "@$1")
    .replace(/<(https?:[^|>]+)\|([^>]+)>/g, "$2 ($1)")
    .replace(/<(https?:[^>]+)>/g, "$1")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
    .replace(/[ \t]+/g, " ")
    .trim();
}

const KEYWORDS: [RegExp, string][] = [
  [/\bwebinars?\b|\blive ?stream|\bfireside\b/i, "Webinar"],
  [/\be-?mails?\b|\bnewsletters?\b|\bdrip\b|\bnurture\b/i, "Email"],
  [/\b(paid|ads?|sponsor(ed|ship)?|ppc|retarget\w*|budget)\b/i, "Paid Program"],
  [/\b(events?|meetups?|conference|summit|booth|dinner|happy hour|workshop|offsite)\b/i, "Event"],
  [/\b(linkedin|tweets?|twitter|x post|social|posts?|carousel)\b/i, "Social Post"],
  [/\b(blog|case stud(y|ies)|white ?paper|guide|ebook|video|demo video|content|article|one-pager)\b/i, "Content"],
];

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

/** A specific calendar date named in the text (not "late Jan" or "next week"), as YYYY-MM-DD. */
export function findDate(text: string, today: Date): string {
  const iso = text.match(/\b(20\d\d)-(\d\d)-(\d\d)\b/);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const pick = (m: number, d: number, y?: number) => {
    if (m < 0 || m > 11 || d < 1 || d > 31) return "";
    let year = y ?? today.getFullYear();
    let dt = new Date(year, m, d);
    // No year given and the date already passed this year: it means next year.
    if (y === undefined && dt < new Date(today.getFullYear(), today.getMonth(), today.getDate())) dt = new Date(++year, m, d);
    return dt.getMonth() === m ? dateKey(dt) : "";
  };
  const named = text.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b(?:,?\s+(20\d\d))?/i);
  if (named) return pick(MONTHS.indexOf(named[1].slice(0, 3).toLowerCase()), +named[2], named[3] ? +named[3] : undefined);
  const slash = text.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (slash) {
    const y = slash[3] ? (slash[3].length === 2 ? 2000 + +slash[3] : +slash[3]) : undefined;
    return pick(+slash[1] - 1, +slash[2], y);
  }
  return "";
}

/** The no-model guess: first phrase as the title, a keyword for the type, any exact date. */
export function ruleGuess(text: string, today: Date): Guess {
  const type = KEYWORDS.find(([re]) => re.test(text))?.[1] ?? "Other";
  const first = text.split(/(?<=[.!?])\s|\n/)[0].replace(/^(hey|hi|fyi|idea:?|what if|we should|let'?s|maybe|could we)\s+/i, "").replace(/\s*\(https?:[^)]*\)/g, "");
  const words = first.split(/\s+/).filter(Boolean);
  let title = words.slice(0, 8).join(" ").replace(/[,;:.!?]+$/, "");
  if (words.length > 8) title += "…";
  title = title ? title[0].toUpperCase() + title.slice(1) : "New idea from Slack";
  const start = findDate(text, today);
  return { title, type, start, end: start };
}

export function aiPrompt(text: string, today: Date): string {
  return [
    `A teammate at ${COMPANY_DESCRIPTION} tagged the calendar bot on a Slack post to capture a marketing, GTM or biz-dev idea. Turn it into a calendar activity.`,
    SCOPE,
    `Today is ${dateKey(today)} (${today.toLocaleDateString("en-US", { weekday: "long" })}).`,
    `Pick "type" from exactly: ${TYPES.map((t) => t.name).join(", ")}. Use Other if none fits.`,
    "Write a short, specific \"title\" (3 to 8 words, no trailing period, Title-ish case) naming the activity, not the person.",
    "Set \"start\" and \"end\" (YYYY-MM-DD) only if the message names a specific day or date range; for vague timing like \"late Jan\" or \"next quarter\" leave both as \"\". A one-day item has end = start.",
    'Reply with only JSON: {"title": "...", "type": "...", "start": "", "end": ""}',
    "",
    "Message:",
    text,
  ].join("\n");
}

/** Read the model's reply; anything off falls back to the rule guess for that field. */
export function parseAiGuess(reply: string, fallback: Guess): Guess {
  const m = reply.match(/\{[\s\S]*\}/);
  if (!m) return fallback;
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(m[0]);
  } catch {
    return fallback;
  }
  const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");
  const date = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(str(v)) ? str(v) : "");
  const title = str(j.title).slice(0, 140) || fallback.title;
  const type = TYPES.some((t) => t.name === str(j.type)) ? str(j.type) : fallback.type;
  const start = date(j.start);
  let end = date(j.end) || start;
  if (end < start) end = start;
  return { title, type, start, end };
}

// ----- ideas from a whole thread (an @-mention in a thread reply) -----

export type ThreadMsg = { author: string; text: string; isMention: boolean };
export type ThreadIdea = Guess & { from: number[] }; // `from`: indexes of the messages that suggest it

export const MAX_THREAD_IDEAS = 5;

export function threadPrompt(msgs: ThreadMsg[], today: Date): string {
  return [
    `Teammates at ${COMPANY_DESCRIPTION} discussed marketing or GTM ideas in a Slack thread, then someone tagged the calendar bot to capture them.`,
    `Today is ${dateKey(today)} (${today.toLocaleDateString("en-US", { weekday: "long" })}).`,
    SCOPE,
    "Find each distinct activity of that kind that the thread suggests. Leave out everything else the thread discusses: only Marketing, GTM and Biz-Dev ideas.",
    "Replies that refine, agree with or add detail to an idea belong to that same idea: don't make duplicates. Ignore chit-chat and messages that only tag the bot.",
    `If the thread has such ideas but you can't separate them, return one idea for the main one. At most ${MAX_THREAD_IDEAS} ideas.`,
    'If the thread has no Marketing, GTM or Biz-Dev idea at all, return {"ideas": []}.',
    `For each: "title" (3 to 8 words naming the activity, not a person), "type" from exactly: ${TYPES.map((t) => t.name).join(", ")} (Other if none fits),`,
    '"start" and "end" (YYYY-MM-DD) only if a specific day or date range is named for it, else "", and "from": the numbers of the messages that suggest or shape it (the original suggestion first).',
    'Reply with only JSON: {"ideas": [{"title": "...", "type": "...", "start": "", "end": "", "from": [1]}]}',
    "",
    "Thread:",
    ...msgs.map((m, i) => `[${i + 1}] ${m.author}${m.isMention ? " (tagged the bot)" : ""}: ${m.text || "(no text)"}`),
  ].join("\n");
}

/** The no-model guess for a thread: one idea from the first message that clearly names a marketing activity
 *  (one of the keyword types), or none, so an off-topic thread doesn't make a card. */
export function threadFallback(msgs: ThreadMsg[], today: Date): ThreadIdea[] {
  const i = msgs.findIndex((m) => m.text && KEYWORDS.some(([re]) => re.test(m.text)));
  return i < 0 ? [] : [{ ...ruleGuess(msgs[i].text, today), from: [i] }];
}

export function parseThreadIdeas(reply: string, msgs: ThreadMsg[], fallback: ThreadIdea[]): ThreadIdea[] {
  const m = reply.match(/\{[\s\S]*\}/);
  if (!m) return fallback;
  let list: unknown;
  try {
    list = JSON.parse(m[0]).ideas;
  } catch {
    return fallback;
  }
  if (!Array.isArray(list)) return fallback;
  if (!list.length) return []; // the model found no Marketing/GTM/Biz-Dev idea in the thread
  const out: ThreadIdea[] = [];
  for (const raw of list.slice(0, MAX_THREAD_IDEAS)) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const from = (Array.isArray(r.from) ? r.from : [])
      .map((n) => Number(n) - 1)
      .filter((n, i, a) => Number.isInteger(n) && n >= 0 && n < msgs.length && a.indexOf(n) === i);
    const g = parseAiGuess(JSON.stringify(r), { title: "", type: "Other", start: "", end: "" });
    if (!g.title || !from.length) continue;
    out.push({ ...g, from });
  }
  return out.length ? out : fallback;
}

/** The card's description: the comment(s) that suggested the idea, with who wrote them. Bot-tagging messages are
 *  left out unless they're all there is (then the tagger wrote the idea themselves). */
export function threadDescription(msgs: ThreadMsg[], from: number[]): string {
  const picked = from.map((i) => msgs[i]).filter(Boolean);
  const real = picked.filter((m) => !m.isMention && m.text);
  return (real.length ? real : picked).map((m) => `${m.author}: ${m.text}`).join("\n\n").slice(0, 4000);
}

// ----- adding context to a card that already exists -----

/** A card already on the Ideas board or the calendar. `sameThread`: it was made from the thread being read. */
export type Card = { kind: "idea" | "activity"; id: string; title: string; type: string; desc: string; sameThread: boolean };
export type CardUpdate = { card: Card; from: number[] }; // `from`: indexes of the messages to add to it
export type Plan = { ideas: ThreadIdea[]; updates: CardUpdate[] };

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

/** The message without the line that asks the bot to do something ("@Team Calendar can you add this as context
 *  for…"), so only the content goes on the card. If that line is all there is, it stays. Takes Slack's raw text. */
export function dropRequest(raw: string, botUserId: string): string {
  const asks = /\b(add|save|capture|put|log|attach|include|update|note|append)\b/i;
  const rest = raw.split("\n").filter((l) => !(l.includes(`<@${botUserId}>`) && (asks.test(l) || !l.replace(`<@${botUserId}>`, "").trim())));
  return rest.join("\n").trim() ? rest.join("\n") : raw;
}

/** Is this message already in the card's description? The start is enough: long descriptions get cut off. */
export const onCard = (card: Pick<Card, "desc">, text: string) => !!text && card.desc.includes(text.slice(0, 200));

export function planPrompt(msgs: ThreadMsg[], cards: Card[], today: Date): string {
  const base = threadPrompt(msgs, today);
  if (!cards.length) return base;
  const cut = base.indexOf("\nThread:\n");
  return [
    base.slice(0, cut),
    "These cards ALREADY EXIST on the board:",
    ...cards.map((c, i) => `(C${i + 1}) ${c.title} [${c.type}]${c.sameThread ? " - made from this same thread" : ""}`),
    "",
    "Never return an existing card as a new idea. When the thread has something to add to an existing card, put it in \"updates\" instead:",
    '{"card": 1, "from": [4]} means "add message 4 to card C1 as context".',
    "- The LAST message is the one that tagged the bot just now, and it says what the tagger wants; follow it. Earlier tags were already handled. If it asks to add context, notes or details to a card or idea (named exactly or loosely), return only that update and no new ideas.",
    "- If that message contains the context itself, \"from\" is just that message. If it points at other messages (\"add Sam's point above\"), \"from\" is those messages and not the request.",
    "- If it only tags the bot, return new ideas that have no card yet, and update a card made from this same thread with later messages that add substance to it.",
    "- Messages marked {on C1} are already on that card: don't add them to it again.",
    "- Match a card only when it is clearly the same activity, not just the same topic or type. If the tagger asks for a new or separate idea, make one.",
    'Reply with only JSON: {"ideas": [as described above], "updates": [{"card": 1, "from": [4]}]}. Either list can be empty.',
    "",
    "Thread:",
    ...msgs.map((m, i) => {
      const on = cards.flatMap((c, n) => (onCard(c, m.text) ? [`C${n + 1}`] : []));
      return `[${i + 1}] ${m.author}${m.isMention ? " (tagged the bot)" : ""}${on.length ? ` {on ${on.join(", ")}}` : ""}: ${m.text || "(no text)"}`;
    }),
  ].join("\n");
}

/** Read the model's reply. An "idea" that repeats a card from this thread, or any card's exact title, becomes an
 *  update to that card, so a mix-up by the model still can't make a duplicate. */
export function parsePlan(reply: string, msgs: ThreadMsg[], cards: Card[], fallback: Plan): Plan {
  let j: { ideas?: unknown; updates?: unknown };
  try {
    j = JSON.parse(reply.match(/\{[\s\S]*\}/)?.[0] ?? "");
  } catch {
    return fallback;
  }
  if (!Array.isArray(j.ideas) && !Array.isArray(j.updates)) return fallback;
  const updates = new Map<string, CardUpdate>();
  const add = (card: Card, from: number[]) => {
    const u = updates.get(card.id) ?? { card, from: [] };
    u.from = [...new Set([...u.from, ...from])].sort((a, b) => a - b);
    updates.set(card.id, u);
  };
  for (const raw of Array.isArray(j.updates) ? j.updates : []) {
    const card = cards[Number(String(raw?.card).replace(/^C/i, "")) - 1];
    const from = (Array.isArray(raw?.from) ? raw.from : []).map((n: unknown) => Number(n) - 1).filter((n: number) => Number.isInteger(n) && n >= 0 && n < msgs.length);
    if (card && from.length) add(card, from);
  }
  const ideas: ThreadIdea[] = [];
  for (const idea of Array.isArray(j.ideas) ? parseThreadIdeas(JSON.stringify({ ideas: j.ideas }), msgs, []) : []) {
    const twin = cards.find((c) => norm(c.title) === norm(idea.title));
    if (!twin) ideas.push(idea);
    else if (!updates.has(twin.id)) add(twin, [...idea.from, ...msgs.flatMap((m, i) => (m.isMention && m.text && i === msgs.length - 1 ? [i] : []))]);
  }
  return { ideas, updates: [...updates.values()] };
}

/** Without the model: a thread that has no card yet uses the keyword rules. If it has cards, add the tagger's own
 *  message to the only one, or to the one it names. Null means it isn't clear, so nothing should be saved. */
export function planFallback(msgs: ThreadMsg[], cards: Card[], today: Date): Plan | null {
  const here = cards.filter((c) => c.sameThread);
  if (!here.length) return { ideas: threadFallback(msgs, today), updates: [] };
  const last = msgs.length - 1;
  if (!msgs[last].isMention || !msgs[last].text) return null;
  const words = new Set(norm(msgs[last].text).split(" "));
  const named = here.filter((c) => norm(c.title).split(" ").filter((w) => w.length > 3 && words.has(w)).length >= 2);
  const card = here.length === 1 ? here[0] : named.length === 1 ? named[0] : null;
  return card ? { ideas: [], updates: [{ card, from: [last] }] } : null;
}

export type Note = { author: string; text: string };
/** A description with the notes added at the end, skipping any it already has. `full`: some didn't fit. */
export function appendNotes(desc: string, notes: Note[], day: string): { desc: string; added: number; full: boolean } {
  let out = desc, added = 0, full = false;
  for (const n of notes) {
    if (!n.text || onCard({ desc: out }, n.text)) continue;
    const next = `${out ? out + "\n\n" : ""}Context from ${n.author} (${day}): ${n.text}`;
    if (next.length > MAX_DESC) { full = true; continue; }
    out = next;
    added++;
  }
  return { desc: out, added, full };
}

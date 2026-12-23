import "server-only";
import { aiPrompt, dropRequest, parseAiGuess, parsePlan, planFallback, planPrompt, ruleGuess, slackToText, threadDescription, type Card, type Note, type ThreadMsg } from "./guess";
import { addContext, addSlackIdeas, loadActivities, loadIdeas } from "./store";
import { IDEA_KIND } from "./config";
import type { Activity, Idea } from "./events";

// Slack sends each @-mention of the bot here (see app/api/slack/route.ts and slack-app-manifest.yml).
// A mention in a top-level post makes one idea from that post. A mention in a thread reply reads the whole
// thread and makes one idea per distinct suggestion in it. Either kind can instead add context to a card that
// already exists ("add this as context for the podcast idea"), which never makes a second card.

const enc = new TextEncoder();

/** Check Slack's signature on the raw request body (https://api.slack.com/authentication/verifying-requests-from-slack). */
export async function verifySlack(body: string, timestamp: string | null, signature: string | null): Promise<boolean> {
  const secret = process.env.SLACK_SIGNING_SECRET;
  if (!secret || !timestamp || !signature) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 60 * 5) return false; // replayed or stale
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const mac = new Uint8Array(await crypto.subtle.sign("HMAC", key, enc.encode(`v0:${timestamp}:${body}`)));
  const expected = "v0=" + [...mac].map((b) => b.toString(16).padStart(2, "0")).join("");
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

async function slack(method: string, params: Record<string, string>): Promise<Record<string, unknown>> {
  const token = process.env.SLACK_BOT_TOKEN;
  if (!token) throw new Error("SLACK_BOT_TOKEN is not set");
  const res = await fetch(`${process.env.SLACK_API_URL || "https://slack.com/api"}/${method}`, { // SLACK_API_URL: local testing only
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(params),
  });
  const j = await res.json();
  if (!j.ok) throw new Error(`Slack ${method}: ${j.error}`);
  return j;
}

/** Display names for user ids, looked up once each. */
async function namesFor(ids: Iterable<string>): Promise<Record<string, string>> {
  const unique = [...new Set(ids)];
  const pairs = await Promise.all(unique.map(async (user) => {
    try {
      const u = (await slack("users.info", { user })).user as { real_name?: string; profile?: { display_name?: string; real_name?: string } };
      return [user, u.profile?.display_name || u.profile?.real_name || u.real_name || "someone"];
    } catch {
      return [user, "someone"];
    }
  }));
  return Object.fromEntries(pairs);
}
const mentionedIds = (text: string, botUserId: string) => [...text.matchAll(/<@([A-Z0-9]+)>/g)].map((m) => m[1]).filter((id) => id !== botUserId);

async function askModel(prompt: string, oidcToken: string | null, maxTokens = 300): Promise<string> {
  const key = process.env.AI_GATEWAY_API_KEY || oidcToken || process.env.VERCEL_OIDC_TOKEN;
  if (!key) throw new Error("No AI Gateway credentials");
  const res = await fetch(`${process.env.AI_GATEWAY_URL || "https://ai-gateway.vercel.sh/v1"}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model: process.env.IDEA_MODEL || "anthropic/claude-haiku-5.5", max_tokens: maxTokens, messages: [{ role: "user", content: prompt }] }),
    signal: AbortSignal.timeout(25_000),
  });
  if (!res.ok) throw new Error(`AI Gateway: HTTP ${res.status}`);
  const j = await res.json();
  return j.choices?.[0]?.message?.content ?? "";
}

const todayPT = () => new Date(new Date().toLocaleString("en-US", { timeZone: "America/Los_Angeles" }));
const newId = (ts: string, n: number) => "s" + ts.replace(".", "") + n + Math.random().toString(36).slice(2, 6);

export type Mention = { text: string; user: string; channel: string; ts: string; thread_ts?: string };
type SlackMsg = {
  text?: string; user?: string; ts: string; bot_id?: string; subtype?: string; username?: string;
  bot_profile?: { name?: string; user_id?: string };
  attachments?: { text?: string; fallback?: string; pretext?: string; author_name?: string; is_share?: boolean }[];
};

/** A message's text plus anything forwarded or shared into it (Slack keeps those in attachments). */
function fullText(m: SlackMsg): string {
  const shared = (m.attachments ?? [])
    .map((a) => a.text || a.fallback || "")
    .filter(Boolean)
    .map((t, i) => `[shared message${m.attachments?.[i]?.author_name ? " from " + m.attachments[i].author_name : ""}] ${t}`);
  return [m.text ?? "", ...shared].filter(Boolean).join("\n");
}

/** Make idea card(s) from one mention and reply in the thread. Runs after Slack has been answered. */
export async function handleMention(ev: Mention, eventId: string, botUserId: string, siteUrl: string, oidcToken: string | null) {
  const replyTs = ev.thread_ts || ev.ts;
  const reply = (text: string) => slack("chat.postMessage", { channel: ev.channel, thread_ts: replyTs, text }).catch(() => {});
  try {
    const channel = await slack("conversations.info", { channel: ev.channel }).then((j) => "#" + (j.channel as { name: string }).name).catch(() => "");
    const inThread = !!ev.thread_ts && ev.thread_ts !== ev.ts;
    const got = inThread
      ? await fromThread(ev, eventId, botUserId, channel, oidcToken)
      : await fromPost(ev, eventId, botUserId, channel, oidcToken);
    if (!got) return reply("Add your idea after the @mention and I'll put it on the Ideas board.");
    const { ideas, updates } = got;
    if (!ideas.length && !updates.length) return reply(`I didn't find a ${IDEA_KIND} idea in this thread, so nothing was added. If I missed one, tag me with the idea itself, or add it on the site.`);
    const who = (await namesFor([ev.user]))[ev.user] ?? "someone";
    const lines: string[] = [];
    let onBoard = false;
    if (ideas.length && (await addSlackIdeas(ideas, who))) {
      onBoard = true;
      const list = ideas.map((i) => `*${i.title}* (${i.type})${i.start ? ` · suggested date ${i.start}` : ""}`);
      lines.push(ideas.length === 1 ? `Added to Ideas: ${list[0]}` : `Added ${ideas.length} ideas from this thread:\n• ${list.join("\n• ")}`);
    }
    const day = todayPT().toLocaleDateString("en-US", { month: "short", day: "numeric" });
    for (const { card, notes } of updates) {
      const res = await addContext(card.kind, card.id, card.title, notes, day, who);
      if (card.kind === "idea") onBoard = true;
      lines.push({
        added: `Added context to the existing ${card.kind === "idea" ? "idea" : "calendar activity"}: *${card.title}*`,
        nothing: `*${card.title}* already has this, so nothing changed.`,
        full: `*${card.title}* has no room left in its description, so I didn't add this. Trim it on the site and tag me again.`,
        missing: `I couldn't find *${card.title}* any more, so nothing was added. It may have just been moved or deleted.`,
      }[res]);
    }
    if (!lines.length) return; // Slack delivered this mention twice; the first one already replied
    await reply(`${lines.join("\n")}\n<${siteUrl}/${onBoard ? "#ideas|Open the Ideas board" : "|Open the calendar"}>`);
  } catch (e) {
    console.error("Slack idea failed:", e);
    await reply("Sorry, I couldn't add that to the Ideas board just now. Try again in a minute, or add it on the site.");
  }
}

type Found = { ideas: Idea[]; updates: { card: Card; notes: Note[] }[] };

/** The part of a Slack link that identifies the post, without the thread_ts and cid that Slack sometimes adds. */
const postKey = (url: string) => url.split("?")[0];

/** Cards a mention could be about: every idea, plus calendar activities (ideas move there once they have a date).
 *  This thread's own cards come first. */
async function existingCards(url: string): Promise<Card[]> {
  const [ideas, activities] = await Promise.all([loadIdeas(), loadActivities()]);
  const card = (kind: Card["kind"]) => (x: Idea | Activity): Card => ({
    kind, id: x.id, title: x.title, type: x.type, desc: x.desc ?? "",
    sameThread: !!url && !!x.source?.url && postKey(x.source.url) === postKey(url),
  });
  const recent = [...activities].sort((a, b) => b.start.localeCompare(a.start));
  return [...ideas.map(card("idea")), ...recent.map(card("activity"))].sort((a, b) => Number(b.sameThread) - Number(a.sameThread)).slice(0, 150);
}

const permalink = (channel: string, ts: string) =>
  slack("chat.getPermalink", { channel, message_ts: ts }).then((j) => String(j.permalink)).then((u) => (u.startsWith("https://") ? u : "")).catch(() => "");

/** A mention in a top-level post: one idea from the post's own text, or context for a card it names. */
async function fromPost(ev: Mention, eventId: string, botUserId: string, channel: string, oidcToken: string | null): Promise<Found | null> {
  const names = await namesFor([ev.user, ...mentionedIds(ev.text, botUserId)]);
  const text = slackToText(ev.text, botUserId, names);
  if (!text) return null;
  const url = await permalink(ev.channel, ev.ts);
  const today = todayPT();
  const asksToAdd = /\b(add|append|attach|include|update|note|context)\b/i.test(text);
  if (asksToAdd) {
    const cards = await existingCards(url);
    const msg: ThreadMsg = { author: names[ev.user], text, isMention: true };
    try {
      const { updates } = parsePlan(await askModel(planPrompt([msg], cards, today), oidcToken, 2000), [msg], cards, { ideas: [], updates: [] });
      if (updates.length) {
        const body = slackToText(dropRequest(ev.text, botUserId), botUserId, names);
        return { ideas: [], updates: updates.map((u) => ({ card: u.card, notes: [{ author: msg.author, text: body }] })) };
      }
    } catch (e) {
      console.warn("Card match skipped:", e);
    }
  }
  const fallback = ruleGuess(text, today);
  let g = fallback;
  try {
    g = parseAiGuess(await askModel(aiPrompt(text, today), oidcToken), fallback);
  } catch (e) {
    console.warn("Idea guess fell back to rules:", e);
  }
  return { updates: [], ideas: [{
    id: newId(ev.ts, 0), title: g.title, desc: text, type: g.type, start: g.start, end: g.end, rep: null, tier: "sort", order: Date.now(),
    source: { kind: "slack", author: names[ev.user], channel, url, eventId },
  }] };
}

/** A mention in a thread reply: read the whole thread, make one idea per distinct suggestion that has no card yet,
 *  and add context to the cards that do. */
async function fromThread(ev: Mention, eventId: string, botUserId: string, channel: string, oidcToken: string | null): Promise<Found | null> {
  const rootTs = ev.thread_ts!;
  const raw = ((await slack("conversations.replies", { channel: ev.channel, ts: rootTs, limit: "200" })).messages ?? []) as SlackMsg[];
  // Everything up to and including the mention, except this bot's own replies. Messages other apps posted for
  // someone (Claude, Zapier…) count as that person's: a proposal written by an assistant is still an idea.
  const ownBot = (m: SlackMsg) => m.user === botUserId || m.bot_profile?.user_id === botUserId;
  const msgs = raw.filter((m) => !ownBot(m) && Number(m.ts) <= Number(ev.ts) && fullText(m).trim());
  if (!msgs.length) return null;
  const names = await namesFor(msgs.flatMap((m) => [...(m.user ? [m.user] : []), ...mentionedIds(fullText(m), botUserId)]));
  const thread: ThreadMsg[] = msgs.map((m) => ({
    author: (m.user && names[m.user]) || m.username || m.bot_profile?.name || "someone",
    text: slackToText(fullText(m), botUserId, names),
    isMention: (m.text ?? "").includes(`<@${botUserId}>`),
  }));
  if (!thread.some((m) => m.text)) return null;
  const url = await permalink(ev.channel, rootTs);
  const cards = await existingCards(url);

  const today = todayPT();
  let plan;
  let via = "model";
  try {
    const reply = await askModel(planPrompt(thread, cards, today), oidcToken, 2000);
    plan = parsePlan(reply, thread, cards, planFallback(thread, cards, today) ?? { ideas: [], updates: [] });
  } catch (e) {
    via = "rules";
    console.warn("Thread ideas fell back to rules:", e);
    plan = planFallback(thread, cards, today);
    if (!plan) throw new Error("No model, and the rules can't tell which card this belongs to");
  }
  // A short trace (counts only, no message text) so a miss can be diagnosed from Vercel's logs.
  console.info(`Slack thread ${ev.channel}/${rootTs}: ${raw.length} messages, ${msgs.length} read, ${thread.reduce((n, m) => n + m.text.length, 0)} chars, ${plan.ideas.length} idea(s), ${plan.updates.length} update(s) via ${via}`);
  const noteText = (i: number) => (thread[i].isMention ? slackToText(dropRequest(fullText(msgs[i]), botUserId), botUserId, names) : thread[i].text);
  const updates = plan.updates.map((u) => ({ card: u.card, notes: u.from.map((i) => ({ author: thread[i].author, text: noteText(i) })) }));
  const ideas = plan.ideas.map((g, n) => {
    const by = thread[g.from.find((i) => !thread[i].isMention) ?? g.from[0]];
    return {
      id: newId(ev.ts, n), title: g.title, desc: threadDescription(thread, g.from), type: g.type, start: g.start, end: g.end,
      rep: null, tier: "sort" as const, order: Date.now() + n,
      source: { kind: "slack" as const, author: by?.author, channel, url, eventId, thread: true },
    };
  });
  return { ideas, updates };
}

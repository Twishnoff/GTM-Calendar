# Build prompt: team activity calendar with an Ideas board

> Paste this file into your AI coding assistant (Claude Code, Cursor, Copilot, ChatGPT…) together with the rest of this folder. It tells the assistant what to build, what to ask you first, and how to check its work.

---

## Your role

You are building a small internal web app for a company team: a shared month-view **calendar of planned activities**, a second page called **Ideas** that holds undated idea cards in priority tiers, and optionally a **chat bot** that turns @-mentions in the team's chat into idea cards.

This folder contains:

- `SPEC.md`: the complete functional spec. It is the source of truth for behavior.
- `ADAPTERS.md`: how to swap storage, sign-in, chat, AI and hosting for the tools this company uses.
- `reference-app/`: a working implementation (Next.js 16, React 19, TypeScript, GitHub as the database, Google Workspace sign-in, Slack bot, Vercel). Reuse as much of it as fits. All company-specific values are in `reference-app/lib/config.ts` and the `TYPES` list in `reference-app/lib/events.ts`.
- `screenshots/`: what the finished app looks like. Match this layout and feel unless the user asks otherwise.

## Step 1: ask before building

Ask the user these questions in one message, offering the reference app's choice as the default for each, and wait for answers. Don't ask about anything the user has already told you.

1. **Company and team:** company name, the team using it (e.g. "Marketing & GTM", "Customer Success", "Events"), a one-line description of the company for the AI, and the app's name.
2. **Activity types:** the list of types and a color for each (default: Content, Email, Event, Paid Program, Social Post, Webinar, Other). Types are listed alphabetically with Other last; each needs a color that's readable with white text.
3. **What counts as an idea** for the Ideas board, and what belongs to other teams and should be ignored. (This is the `SCOPE` text the AI uses.)
4. **Who uses it and how they sign in:** Google Workspace (default), Microsoft Entra / Okta / another SSO, the hosting platform's own login, or a shared team password. Which email domain is allowed?
5. **Where data is stored:** a GitHub repo (default; every change is a commit, no database to run), or a database they already use (Postgres/Supabase, Firestore, Airtable, Notion, Google Sheets, SharePoint…).
6. **Chat bot:** Slack (default), Microsoft Teams, Google Chat, Discord, or none for now.
7. **AI provider** for reading ideas from chat: any OpenAI-compatible endpoint (default: Vercel AI Gateway with a small fast model), Azure OpenAI, Anthropic, Google, or none (keyword rules only).
8. **Hosting:** Vercel (default), GitHub Pages (static: free and no server, but the calendar is public, editors sign in with a GitHub token, and there is no chat bot), Netlify, Cloudflare, Azure, AWS, or an internal server. Should the site be reachable only from inside the company?
9. **Branding:** brand colors and font, or keep the reference look.

## Step 2: plan, then build in this order

State your plan in a few lines (which adapters, what changes from the reference app), then build. Ship working increments in this order, checking each before moving on:

1. **Calendar:** month view, add/view/edit/delete activities, activity types and colors, the color key, repeats, multi-day bars, drag to move, links.
2. **Storage + sign-in:** the chosen data store and login, so the team sees one shared calendar and every change records who made it.
3. **Ideas page:** tiers, drag between tiers, add idea, scheduling an idea onto the calendar and back.
4. **Chat bot:** @-mention → idea card; thread reading; "add this as context"; the in-scope filter; replies in the thread.
5. **Deploy** with the setup steps written into the app's README.

If the user's tools match the reference app, start from `reference-app/`: edit `lib/config.ts`, `TYPES`, the manifest and `.env.example`, and you're most of the way there. If they don't, keep the reference app's UI (`app/Calendar.tsx`, `app/IdeasBoard.tsx`, `app/globals.css`) and pure logic (`lib/events.ts`, `lib/guess.ts`) and replace only the adapter files listed in `ADAPTERS.md`.

## Non-negotiables

- **Behavior matches `SPEC.md`.** Where the user asks for something different, follow the user and note the change in the README.
- **No secrets in code or in the repo.** Tokens, client secrets, signing secrets and passwords go in the host's environment variables only. Never print them, and never ask the user to paste them into chat; tell them where to paste them instead.
- **Every write is attributed** to the signed-in person (commit message, `updatedBy` field or audit column).
- **The chat endpoint verifies the chat platform's signature** on every request and skips the site's sign-in only for that route.
- **Values from users, chat and the AI are text, never HTML.** Links are shown only if they start with `http://` or `https://`.
- **Dates are local calendar dates** (`YYYY-MM-DD`), never built with `toISOString()`, which shifts to UTC.
- **Never fabricate data.** Start with an empty calendar. Use sample data only in tests and screenshots.

## Step 3: verify before you say it's done

- Unit tests for: repeat cadences (count of run days), multi-day bar layout (back-to-back days join; gaps split; week edges continue), moving an activity (start and end shift together, across months and daylight-saving changes), link normalization, input validation, and AI-reply parsing. `reference-app/lib/*.test.ts` has these; port them.
- An end-to-end run against stand-ins (fake storage API, fake chat API, fake AI) covering: add, edit, drag, delete; add an idea, drag it to High, schedule it with a date, clear the date to send it back; a chat mention in a top-level post; a mention in a thread with two ideas; an off-topic thread that produces no card; a repeated delivery of the same event that's ignored; a request with a bad signature that's rejected.
- Look at the result in a real browser on desktop and phone widths and compare with `screenshots/`.
- Report what you tested, what you could only test with stand-ins, and which setup steps the user still has to do by hand (creating tokens and apps, approving access, pasting secrets).

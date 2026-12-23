# Team calendar (reference app)

A shared month-view calendar for a team's planned activities, with an Ideas board and an optional Slack bot that turns @-mentions into idea cards. Next.js 16 (App Router), React 19, TypeScript, no UI library and no database server.

Company and team specifics live in **`lib/config.ts`** (app name, brand line, bot name, company description for the AI, what counts as an idea) and **`TYPES` in `lib/events.ts`** (activity types and colors). Everything else is configured with environment variables (`.env.example`).

## What it does

- **Calendar:** one month at a time. Click an empty spot in a day to add an activity (title, description, link, type, start and end date, optional repeat). Click an activity to see its type, name, description and link; **Edit** opens every field and only **Save** stores changes. Drag a bar to another day (start and end move together; hold it over ‹ › to change month). Back-to-back days show as one bar; repeating activities show only on the days they run (↻).
- **Repeats:** every day, weekdays, chosen days of the week every 1–4 weeks, or monthly on the same date, inside the activity's date range.
- **Ideas board** (`/#ideas`): undated cards in High / Medium / Low priority and To be sorted, top to bottom. Drag between tiers (or set Priority in the form on a phone). An idea with a start date moves onto the calendar; clearing an activity's start date moves it back to To be sorted. A title is always required.
- **Slack bot** (optional): `@Team Calendar <idea>` in a channel makes a card in To be sorted (AI guesses title, type and any exact date; the message is the description, with a link to the post). Tagged in a thread reply, it reads the whole thread and makes one card per distinct in-scope idea, or says it found none. "Add this as context for the X idea" appends to an existing card. Without the AI it falls back to keyword rules.

## Storage

A GitHub repo is the database: `DATA_DIR/events.json` and `DATA_DIR/ideas.json` on `GITHUB_BRANCH` of `GITHUB_REPO`. Every save is a commit naming who made it, so history and undo come free. Data commits carry `[skip ci]`. The page polls every minute for teammates' changes. To use a real database instead, replace `lib/github.ts` + `lib/store.ts` (see ../ADAPTERS.md); nothing else touches storage.

## Deploy on Vercel

1. **Data repo + token.** Create (or pick) a repo for the data. github.com → Settings → Developer settings → Fine-grained tokens → Generate: only that repo, **Contents: Read and write**. If your GitHub organization requires approval for fine-grained tokens, an org owner must approve it before saves work (until then GitHub answers 404).
2. **Vercel project.** Import the repo that holds this code; set **Root Directory** to this folder.
3. **Environment variables** (Production): `CAL_GITHUB_TOKEN`, `GITHUB_REPO`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_HOSTED_DOMAIN`, `SESSION_SECRET` (`openssl rand -hex 32`). Optional: `GITHUB_BRANCH`, `DATA_DIR`, Slack and AI variables below.
4. Deploy, then redeploy after any variable change (Vercel reads them at deploy time). `vercel.json` skips builds for commits that don't touch this folder, but always builds a redeploy of the same commit.

Note: on Vercel, adding Production variables and Deployment Protection bypass secrets needs a team role above Developer (Member or Owner).

## Google sign-in

Only accounts in `GOOGLE_HOSTED_DOMAIN`'s Google Workspace get in; their Google name labels each change. A login lasts 7 days. To sign everyone out, change `SESSION_SECRET` and redeploy.

1. console.cloud.google.com → a project in your organization → **Google Auth Platform** → **Audience: Internal**.
2. **Clients → Create client → Web application**. Authorized redirect URI: `https://YOUR-SITE/api/login/callback`.
3. Put the client ID and secret in the host's environment variables only.

## Slack bot (optional, after the site is deployed)

Slack posts to `/api/slack`, which skips sign-in and checks Slack's signature instead.

1. api.slack.com/apps → **Create New App → From an app manifest** → your workspace → paste `slack-app-manifest.yml` (with YOUR-SITE replaced) → Create → **Install to Workspace**.
2. Copy the **Bot User OAuth Token** (`xoxb-…`) and the **Signing Secret** (Basic Information) into `SLACK_BOT_TOKEN` and `SLACK_SIGNING_SECRET`; redeploy.
3. If the host has a login in front of the site (Vercel Deployment Protection), create a bypass secret for automation and set Slack's Request URL to `https://YOUR-SITE/api/slack?x-vercel-protection-bypass=<secret>` in Slack's Event Subscriptions. It must show **Verified**.
4. `/invite @Team Calendar` in each channel it should listen to.

The AI call is an OpenAI-compatible chat completion: Vercel AI Gateway by default (no key needed on Vercel), or any endpoint via `AI_GATEWAY_URL` + `AI_GATEWAY_API_KEY`, with `IDEA_MODEL` choosing the model. A guess costs a fraction of a cent.

## Run and test locally

```
cp .env.example .env.local   # fill in; for a dry run point GITHUB_BRANCH at a scratch branch
npm install
npm run dev                  # no sign-in on localhost; SESSION_SECRET is still needed
npm test                     # cadence, layout, moving, links, AI parsing and sign-in tests
```

`GITHUB_API_URL`, `SLACK_API_URL` and `AI_GATEWAY_URL` can point at local stand-in servers for end-to-end tests without touching real services.

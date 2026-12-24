# Team calendar (reference app)

A shared month-view calendar for a team's planned activities, with an Ideas board and an optional Slack bot that turns @-mentions into idea cards. Next.js 16 (App Router), React 19, TypeScript, no UI library and no database server.

It can be hosted two ways from the same code: as a **static site on GitHub Pages** (free, no server, no secrets; teammates sign in with a GitHub token) or on a **server host such as Vercel** (Google sign-in and the Slack bot). Pick one below.

Company and team specifics live in **`lib/config.ts`** (app name, brand line, bot name, company description for the AI, what counts as an idea) and **`TYPES` in `lib/events.ts`** (activity types and colors). Everything else is configured with environment variables (`.env.example`).

## What it does

- **Calendar:** one month at a time. Click an empty spot in a day to add an activity (title, description, link, type, start and end date, optional repeat). Click an activity to see its type, name, description and link; **Edit** opens every field and only **Save** stores changes. Drag a bar to another day (start and end move together; hold it over ‹ › to change month). Back-to-back days show as one bar; repeating activities show only on the days they run (↻).
- **Repeats:** every day, weekdays, chosen days of the week every 1–4 weeks, or monthly on the same date, inside the activity's date range.
- **Ideas board** (`/#ideas`): undated cards in High / Medium / Low priority and To be sorted, top to bottom. Drag between tiers (or set Priority in the form on a phone). An idea with a start date moves onto the calendar; clearing an activity's start date moves it back to To be sorted. A title is always required.
- **Slack bot** (optional): `@Team Calendar <idea>` in a channel makes a card in To be sorted (AI guesses title, type and any exact date; the message is the description, with a link to the post). Tagged in a thread reply, it reads the whole thread and makes one card per distinct in-scope idea, or says it found none. "Add this as context for the X idea" appends to an existing card. Without the AI it falls back to keyword rules.

## Storage

A GitHub repo is the database: `DATA_DIR/events.json` and `DATA_DIR/ideas.json` on `GITHUB_BRANCH` of `GITHUB_REPO`. Every save is a commit naming who made it, so history and undo come free. Data commits carry `[skip ci]`. The page polls every minute for teammates' changes. To use a real database instead, replace `lib/github.ts` + `lib/store.ts` (see ../ADAPTERS.md); nothing else touches storage.

The storage logic itself is in `lib/github-core.ts` and `lib/store-core.ts`, which run both on the server and in the browser. On a server host the token comes from an environment variable (`lib/github.ts`); on GitHub Pages it comes from the signed-in editor (`lib/backend-pages.ts`).

## Deploy on GitHub Pages

No server and no secrets to store. Anyone with the link can view the calendar; teammates who can write to the data repo sign in with their own GitHub token to change it, and their GitHub name goes on each change.

1. **Turn Pages on.** In the repo that holds this code: Settings → Pages → Build and deployment → Source: **GitHub Actions**. (On free plans the repo must be public.)
2. **Deploy.** Push to `main`, or run **Actions → Deploy to GitHub Pages → Run workflow**. The workflow (`.github/workflows/pages.yml`) runs the tests, builds the static site and publishes it at `https://OWNER.github.io/REPO/`.
3. **Let teammates edit.** Add each editor to the repo as a collaborator with **Write** access (Settings → Collaborators). Each editor then opens the site, clicks **Sign in to edit**, creates a GitHub token as shown there and pastes it in. Which kind of token depends on who owns the repo:
   - **The repo's owner, or members of the organization that owns it:** a fine-grained token limited to this repo with **Contents: Read and write**. If the organization requires approval for fine-grained tokens, an owner must approve each one before saves work.
   - **Collaborators on a repo in someone else's personal account:** a classic token with the **public_repo** scope. GitHub's fine-grained tokens only reach repos owned by yourself or your organization. A classic token can write to every public repo that person can, so give it an expiry date. Putting the repo in an organization avoids this.

Where the data goes: by default `calendar-data/events.json` and `calendar-data/ideas.json` on `main` of the same repo. To keep data in a different public repo, branch or folder, set the repo variables `DATA_REPO` (owner/name), `DATA_BRANCH` and `DATA_DIR` (Settings → Secrets and variables → Actions → Variables) and run the workflow again.

What's different from a server host:

- **Sign-in is GitHub, not Google.** GitHub decides who can edit (repo write access). The token is kept in that person's browser (`localStorage`) and sent only to GitHub; **Sign out** removes it. Use a token with an expiry date, limited to the one repo where GitHub allows it.
- **The calendar is public.** The site and the data repo can be read by anyone with the link. For a team-only calendar, use a server host.
- **Viewers who aren't signed in see changes within about 5 minutes** (GitHub caches public files); signed-in editors see them within a minute.
- **No Slack bot.** It needs a server to receive Slack's messages. The Ideas board works on its own.
- If `main` has branch protection that blocks direct pushes, point `DATA_BRANCH` at an unprotected branch.

To try the static build on your own machine: `NEXT_PUBLIC_DATA_REPO=owner/name npm run build:pages`, then serve the `out/` folder with any static file server.

## Deploy on Vercel (or another server host)

1. **Data repo + token.** Create (or pick) a repo for the data. github.com → Settings → Developer settings → Fine-grained tokens → Generate: only that repo, **Contents: Read and write**. If your GitHub organization requires approval for fine-grained tokens, an org owner must approve it before saves work (until then GitHub answers 404).
2. **Vercel project.** Import the repo that holds this code; set **Root Directory** to this folder.
3. **Environment variables** (Production): `CAL_GITHUB_TOKEN`, `GITHUB_REPO`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_HOSTED_DOMAIN`, `SESSION_SECRET` (`openssl rand -hex 32`). Optional: `GITHUB_BRANCH`, `DATA_DIR`, Slack and AI variables below.
4. Deploy, then redeploy after any variable change (Vercel reads them at deploy time). `vercel.json` skips builds for commits that don't touch this folder, but always builds a redeploy of the same commit.

Note: on Vercel, adding Production variables and Deployment Protection bypass secrets needs a team role above Developer (Member or Owner).

## Google sign-in (server hosts)

Only accounts in `GOOGLE_HOSTED_DOMAIN`'s Google Workspace get in; their Google name labels each change. A login lasts 7 days. To sign everyone out, change `SESSION_SECRET` and redeploy.

1. console.cloud.google.com → a project in your organization → **Google Auth Platform** → **Audience: Internal**.
2. **Clients → Create client → Web application**. Authorized redirect URI: `https://YOUR-SITE/api/login/callback`.
3. Put the client ID and secret in the host's environment variables only.

## Slack bot (optional, server hosts only, after the site is deployed)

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
npm test                     # cadence, layout, moving, links, storage, AI parsing and sign-in tests
npm run dev:pages            # the GitHub Pages version; set NEXT_PUBLIC_DATA_REPO=owner/name first
```

`GITHUB_API_URL`, `SLACK_API_URL` and `AI_GATEWAY_URL` can point at local stand-in servers for end-to-end tests without touching real services (for the Pages build: `NEXT_PUBLIC_GITHUB_API_URL` and `NEXT_PUBLIC_GITHUB_RAW_URL`).

## How one codebase makes two builds

`next.config.mjs` checks `NEXT_PUBLIC_HOSTING`. Files named `*.server.ts(x)` (the API routes, the Google sign-in page, `proxy.server.ts`) are only part of the server build; `app/page.static.tsx` is only part of the Pages build, which is a static export. The calendar UI (`app/Calendar.tsx`, `app/IdeasBoard.tsx`) is shared and talks to storage through `lib/backend.ts`.

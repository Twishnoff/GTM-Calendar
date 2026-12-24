# Team calendar starter kit

A template for building a shared **activity calendar** with an **Ideas board** and an optional **chat bot** that turns @-mentions into idea cards, for any company and its own tools.

![Calendar](screenshots/1-calendar-month.png)

## What's in the folder

| | |
|---|---|
| `BUILD_PROMPT.md` | **Start here.** The instructions to give your AI coding assistant. It asks you about your company and tools, then builds and tests the app. |
| `SPEC.md` | Exactly how every screen and feature behaves: the source of truth for the build. |
| `ADAPTERS.md` | How to swap the default tools (GitHub storage, Google sign-in, Slack, Vercel) for others (Postgres, Microsoft Entra, Teams, Netlify…). |
| `reference-app/` | A complete working version (Next.js + TypeScript) with sample branding ("Acme"). Company specifics are all in `reference-app/lib/config.ts` and `TYPES` in `reference-app/lib/events.ts`. It has 32 unit tests (`npm test`). |
| `.github/workflows/pages.yml` | Publishes `reference-app/` on GitHub Pages. |
| `screenshots/` | What the finished app looks like: month view, activity details, edit form, type picker, Ideas board, phone. |

## Host it on GitHub Pages today

The reference app runs as a static site on GitHub Pages: no server, no secrets, no other accounts.

1. Repo **Settings → Pages → Source: GitHub Actions**.
2. Push to `main` (or run the **Deploy to GitHub Pages** workflow from the Actions tab). The site appears at `https://OWNER.github.io/REPO/`.
3. Anyone with the link can view. To edit, click **Sign in to edit** and paste a GitHub token that can write to this repo.

Details, and what differs from a server host (public calendar, GitHub sign-in instead of Google, no Slack bot): `reference-app/README.md`. The same code still deploys to Vercel or any other Next.js host when you want Google sign-in and the bot.

## How to use it

1. Open your AI coding assistant (Claude Code, Cursor, ChatGPT with code, …) in an empty project folder and add this whole folder to it.
2. Tell it: **"Follow BUILD_PROMPT.md."** It will ask about your company name, activity types and colors, who signs in and how, where data is stored, which chat tool you use, your AI provider and your hosting.
3. Answer, let it build, and follow the setup steps it writes into the README (creating tokens and apps, and pasting secrets into your host's settings). Those steps need a person with the right access, so the assistant can't do them for you.

If your tools match the defaults (GitHub storage, then either GitHub Pages, or Google Workspace + Slack + Vercel), the quickest path is to copy `reference-app/`, edit `lib/config.ts` and `TYPES`, and deploy using the steps in `reference-app/README.md`.

## Features

- Month calendar: add, view, edit and delete activities; colored types; optional link per activity; back-to-back days shown as one bar; drag to move.
- Repeats: every day, weekdays, chosen weekdays every 1–4 weeks, or monthly.
- Ideas board: High / Medium / Low / To be sorted tiers with drag and drop; give an idea a date to put it on the calendar; clear an activity's date to send it back.
- Chat bot: @-mention an idea, or tag the bot in a thread to capture every in-scope idea in the discussion; "add this as context for X" updates an existing card; it ignores other teams' topics.
- Every change is attributed to the person who made it; the team sees each other's changes within a minute.

No company data, credentials or internal details are included: names, dates and ideas in tests and screenshots are made up.

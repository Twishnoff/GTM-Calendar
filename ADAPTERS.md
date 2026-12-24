# Adapting the reference app to another company's tools

The reference app is built in layers. The UI and the logic don't know which tools sit underneath, so changing a tool means replacing one or two files and keeping their function signatures. Everything else stays as it is.

| Layer | Reference choice | Files to replace | Keep unchanged |
|---|---|---|---|
| Storage | GitHub repo (JSON files, one commit per change) | `lib/github.ts`, `lib/store.ts` (and their shared logic in `lib/github-core.ts`, `lib/store-core.ts`) | API routes, UI |
| Sign-in | Google Workspace (OpenID Connect) | `lib/google.ts`, `app/api/login/*`, `app/login/page.server.tsx` | `lib/session.ts`, `proxy.server.ts` |
| Chat bot | Slack Events API | `lib/slack.ts`, `app/api/slack/route.server.ts`, `slack-app-manifest.yml` | `lib/guess.ts` (except `slackToText`) |
| AI | OpenAI-compatible chat completions via Vercel AI Gateway | `askModel` in `lib/slack.ts` | prompts and parsers in `lib/guess.ts` |
| Hosting | Vercel (server) or GitHub Pages (static) | `vercel.json` or `.github/workflows/pages.yml`, deployment steps in README | everything |

Server-only files are named `*.server.ts(x)`; the static build leaves them out (see `next.config.mjs`). The UI reaches storage through `lib/backend.ts`: `apiBackend` calls the API routes, `pagesBackend` (`lib/backend-pages.ts`) calls GitHub from the browser.
| Branding | Acme sample | `lib/config.ts`, `TYPES` in `lib/events.ts`, colors and font in `app/globals.css` | everything |

---

## Storage

**The contract** (`lib/store.ts`), which the API routes call:

```ts
loadActivities(): Promise<Activity[]>
loadIdeas(): Promise<Idea[]>
saveActivity(a, who): Promise<Activity[]>      // upsert; keeps created/createdBy/source; returns the full saved list
deleteActivity(id, who): Promise<Activity[]>
saveIdea(i, who): Promise<Idea[]>
deleteIdea(id, who): Promise<Idea[]>
scheduleIdea(a, ideaId, who): Promise<{ activities; ideas }>      // idea → calendar, keeps its source
unscheduleActivity(i, who): Promise<{ activities; ideas }>        // calendar → To be sorted
addSlackIdeas(list, who): Promise<number>                         // skip if a card already has list[0].source.eventId
addContext(kind, id, title, notes, day, who): Promise<"added" | "nothing" | "full" | "missing">
```

Rules for any store: writes are attributed to `who`; concurrent writes don't overwrite each other (compare-and-swap with retry, or a transaction); writes return what was written (some stores, GitHub included, can serve stale reads for a few seconds after a write).

**Options:**
- **GitHub or GitLab repo (reference):** no database to run, full history and blame, works on free plans. Best for a few hundred items and small teams. It needs a token scoped to one repo. Organizations may require an owner to approve fine-grained tokens; until then GitHub answers **404** to both reads and writes, and an empty file reads as an empty calendar, so test a save early.
- **Postgres / Supabase / Neon:** two tables (`activities`, `ideas`) whose columns match the types in `lib/events.ts`, with `rep` and `source` as `jsonb`, plus `updated_by` and `updated_at`. Use row-level updates instead of rewriting a whole file. Best when the team is large or wants reporting.
- **Firestore / DynamoDB:** one document per item, with the same fields.
- **Airtable / Google Sheets / SharePoint Lists / Notion database:** good when non-technical people want to see or edit the raw data. One row per item, a column per field, JSON in text columns for `rep` and `source`. Expect API rate limits and slower writes; keep the 60-second polling.

## Sign-in

The rest of the app only needs `whoami()` (`lib/whoami.ts`), which returns the signed-in person's name or "", and `proxy.server.ts`, which sends signed-out people to `/login` and returns 401 from `/api/*`, except for the login and chat routes.

- **Google Workspace (reference):** an OAuth client of type "Internal" in Google Cloud; redirect URI `https://SITE/api/login/callback`. Check the token's `hd` claim against your domain (an email that merely ends in your domain proves nothing).
- **Microsoft Entra ID:** an app registration that's single-tenant, using the OpenID Connect code flow at `login.microsoftonline.com/<tenant>/oauth2/v2.0/authorize`. Check `tid` (your tenant ID) instead of `hd`, and use the `name` claim.
- **Okta / Auth0 / any OIDC provider:** the same flow with the issuer's endpoints. Check `iss`, `aud`, `nonce`, `exp`, and a group or domain claim.
- **The host's own login** (Vercel Authentication, Cloudflare Access, an internal VPN): the app can trust a header the platform sets, for example Cloudflare's `Cf-Access-Authenticated-User-Email`, but only if every route sits behind that login.
- **A GitHub token per editor (static hosting, used by the GitHub Pages build):** no server at all. Each editor pastes a GitHub token (fine-grained and limited to the data repo, or classic with `public_repo` for collaborators on a personal repo); GitHub's own permissions decide who can write, and the GitHub name labels changes. The token lives in that browser's `localStorage`, so use short-lived tokens. Viewing is open to anyone, because a static site can't hide a public repo's data.
- **Shared team password + name field:** the simplest option. One `APP_PASSWORD` variable and a signed cookie holding the name. Fine for a small trusted team; anyone with the password can edit.

Whatever you use, keep: a signed, http-only cookie; a session length you choose (the reference uses 7 days); and the chat route excluded from sign-in.

## Chat bot

The platform-neutral parts are in `lib/guess.ts`: prompts, the scope filter, parsing the AI's JSON, rule fallbacks, and descriptions built from thread messages. A new chat platform needs:

1. An endpoint that **verifies the platform's signature**, answers within its deadline, ignores retries, and processes in the background (`after()` in Next.js, `waitUntil` on Cloudflare and Vercel, or a queue).
2. Functions to: get a person's display name, get a channel's name, get a message's permalink, read a thread's messages (with author, text, forwarded content, and whether a bot posted it), and post a reply in the thread.
3. A markup converter like `slackToText` (mentions, channel links and links become plain text).

- **Slack (reference):** Events API with the `app_mention` event. Scopes: `app_mentions:read chat:write users:read channels:read groups:read channels:history groups:history`. Signature: HMAC-SHA256 of `v0:timestamp:body` with the signing secret.
- **Microsoft Teams:** a bot registered with Azure Bot Service, messaging endpoint `/api/teams`. Validate the Bot Framework JWT. Mentions arrive as `message` activities containing an `<at>` entity. Read replies through Microsoft Graph (`ChannelMessage.Read.All`, which needs admin consent) and reply with the Bot Connector API.
- **Google Chat:** a Chat app with an HTTP endpoint. Verify the bearer token Google sends (audience = your project number). The `MESSAGE` event includes `message.thread`; read the thread with the Chat API (`spaces.messages.list` with a thread filter).
- **Discord:** an interactions endpoint, or a bot with the Message Content intent. Verify Ed25519 signatures on interactions.
- **None:** skip the endpoint; the Ideas page works on its own.

If the host puts a login in front of the whole site, the chat platform can't pass it. Use the host's machine bypass (Vercel: Protection Bypass for Automation, sent as `?x-vercel-protection-bypass=SECRET` in the URL you give the platform) or exclude only the bot route from the login.

## AI

`askModel(prompt)` sends one user message and expects text back that contains a JSON object. Any provider works:
- **OpenAI-compatible** (OpenAI, Azure OpenAI, Vercel AI Gateway, OpenRouter, Together, a local server): set `AI_GATEWAY_URL` and `AI_GATEWAY_API_KEY`; `IDEA_MODEL` picks the model.
- **Anthropic Messages API, Google Gemini:** change only the request and response shape in `askModel`.
- A small, fast model is enough (each call is one short prompt). Keep a 20–25 second timeout, and keep the rule fallback so the bot still works when the AI is down.
- Send only what's needed: message text, author display names, today's date and the scope. Don't send email addresses or tokens.

## Hosting

- **GitHub Pages (static, in the reference app):** `npm run build:pages` makes a static export; `.github/workflows/pages.yml` publishes it. There is no server, so sign-in is a GitHub token per editor, the data repo must be public, and there is no chat bot. Any other static host (Cloudflare Pages, Netlify static, S3) can serve the same `out/` folder; set `NEXT_PUBLIC_BASE_PATH` if the site isn't at the domain root. To keep the bot with a static site, host only `app/api/slack` on a small server or function.
- **Vercel (reference for server hosting):** set Root Directory to the app's folder; `vercel.json` skips builds for commits that don't touch it, but always builds a redeploy of the same commit. Environment variables only take effect after a redeploy. Production variables and protection bypass secrets need a team role above Developer.
- **Netlify / Cloudflare (OpenNext) / Azure Static Web Apps / AWS Amplify:** Next.js runs on all of them. Replace `after()` with the platform's background helper if it isn't supported, and move the `ignoreCommand` logic to the platform's build-skip setting.
- **An internal server or container:** `next build && next start` behind the company proxy. The chat bot's endpoint must still be reachable from the chat platform's servers.

## Branding and team

- `lib/config.ts`: `APP_NAME`, `BRAND_LINE`, `BOT_NAME` (keep it equal to the chat app's display name), `COMPANY_DESCRIPTION`, `IDEA_KIND`, `SCOPE`, `DATA_DIR`.
- `lib/events.ts` → `TYPES`: names and colors. Alphabetical with Other last; white text must stay readable on each color.
- `app/globals.css`: the color variables at the top (`--bg --panel --ink --mute --line --soft --acc`) and the font in `app/layout.tsx`.
- Tier names and colors: `TIERS` in `lib/events.ts`.

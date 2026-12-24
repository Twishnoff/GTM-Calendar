// Everything that names your company or team lives here (plus the activity types in lib/events.ts).
// Change these, set the environment variables in .env.example, and the app is yours.

/** Shown in the browser tab and as the big title on the sign-in page. */
export const APP_NAME = "Team calendar";
/** The small line above the title: company · team. */
export const BRAND_LINE = "Acme · Marketing & GTM";
/** What the chat bot is called. Must match display_information.name in slack-app-manifest.yml. */
export const BOT_NAME = "Team Calendar";
/** One line the AI reads to understand who's posting ideas. */
export const COMPANY_DESCRIPTION = "Acme (a B2B software company)";
/** Folder in the data repo that holds events.json and ideas.json. */
// NEXT_PUBLIC_DATA_DIR is the same setting for the GitHub Pages build, where the browser reads it.
export const DATA_DIR = process.env.NEXT_PUBLIC_DATA_DIR || process.env.DATA_DIR || "calendar-data";

/** True in the GitHub Pages build (`npm run build:pages`): a static site with no server, so no Google sign-in and no chat bot. */
export const STATIC_SITE = process.env.NEXT_PUBLIC_HOSTING === "pages";

/** How the bot names the ideas it looks for, in "I didn't find a ___ idea in this thread". */
export const IDEA_KIND = "marketing, GTM or biz-dev";

/** What counts as an idea for the Ideas board. The AI keeps ideas inside this and leaves other teams' work out. */
export const SCOPE = [
  "An idea here is an activity the Marketing, GTM or Biz-Dev team would run: emails and email campaigns or newsletters, events, meetups, conferences and booths,",
  "webinars, social posts, content (blogs, case studies, videos, guides), paid programs and sponsorships, partnerships and co-marketing, outbound and SDR campaigns,",
  "launches and announcements, customer marketing, outreach to partners or prospects, and partner, channel, referral or reseller programs.",
  "Work for other teams is NOT an idea here, even if it's a good one: product features, bugs, engineering or infrastructure, pricing changes, hiring,",
  "finance, legal, ops, customer support tickets, internal tooling or process, and scheduling meetings.",
].join(" ");

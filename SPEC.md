# Functional spec: team activity calendar + Ideas board + chat bot

This is the source of truth for behavior. "Activity" = something on the calendar. "Idea" = an undated (or not-yet-scheduled) card on the Ideas page. The reference implementation in `reference-app/` follows this spec; file pointers are given in brackets.

---

## 1. Data model

### Activity [`lib/events.ts` → `Activity`]
| field | type | notes |
|---|---|---|
| `id` | string | 6–40 letters/digits, made by the browser (time + random) |
| `title` | string | required, ≤140 chars, trimmed |
| `desc` | string | optional, ≤12,000 chars |
| `type` | string | one of the configured types |
| `start`, `end` | `YYYY-MM-DD` | local calendar dates; `end ≥ start`; one-day items have `end = start` |
| `rep` | object or null | repeat rule, see §3 |
| `url` | string, optional | `http(s)` only; `https://` added if the user left the scheme off |
| `source` | object, optional | where it came from: `{kind: "manual" \| "slack", author, channel, url, eventId, thread}` |
| `created`, `createdBy`, `updated`, `updatedBy` | strings | set by the server, never by the browser |

### Idea [`Idea`]
Same as Activity, except `start`/`end` may be empty, plus:
- `tier`: `"high" | "medium" | "low" | "sort"` (sort = "To be sorted")
- `order`: number for ordering inside a tier (fractional values allowed so a card can be placed between two others)

### Types [`TYPES`]
A list of `{name, color}`. Shown alphabetically with **Other always last**. Every place a type appears (calendar bars, the key, the type tag, the type picker) uses its color. Unknown types fall back to Other's color.

### Storage
Two collections, `activities` and `ideas`. Every write records who made it. In the reference app each collection is one JSON file in a Git repo, and every save is a commit whose message names the person (`Calendar: edit "Webinar" (Sam)`). A write returns the saved list, and the page uses that instead of re-reading, because some stores serve stale reads for a few seconds after a write.

---

## 2. Calendar page (`/` or `#calendar`)

### Layout [screenshot 1]
- **Top bar:** brand line ("Company · Team") and a **Calendar | Ideas** tab switch (Ideas shows a count badge when there are ideas) on the left; the signed-in name, **Sign out**, **Today** and **+ Add activity** on the right.
- **Month header:** the centered month and year with **‹** on its left and **›** on its right. The title has a fixed minimum width so the arrows don't move between months. ← and → keys also change the month when no dialog is open.
- **Grid:** Sunday–Saturday, 5 or 6 week rows. Days outside the month are dimmed. Today's date number sits in an accent circle.
- **Color key** centered under the grid, then a status line ("Shared with the team…", or confirmations and errors).

### Activity bars [`weekBars` in `lib/events.ts`]
- An activity shows as a colored bar on each day it runs, labeled with its title (truncated with an ellipsis).
- **Back-to-back days are one bar** spanning those days. A gap ends the bar: a 2-day activity every other week shows a 2-day bar, nothing in between, then the next 2-day bar.
- A bar that runs past Saturday continues on the next week row with a squared-off left edge and a "↳" prefix; the Saturday end is squared off too.
- Each bar keeps one lane across its days; shorter bars fill free lanes around it. Rows grow to fit their lanes.
- Repeating activities show **only on the days they run**, with a "↻" prefix. Nothing is drawn on non-run days inside the range.
- Hover text: "Type: Title" (plus the cadence for repeats).

### Clicking
- **An empty part of a day** opens the **Add activity** form with that day as start and end.
- **A bar** opens the **details view** [screenshot 2]: a small colored type tag above the title, the description ("No description." in grey if empty), a **Link** line with the clickable link if there is one (opens in a new tab), the source line for Slack items ("From Slack: Sam in #marketing · View post ↗" or "View thread ↗"), and one **Edit** button. No dates or delete button here: the view is for quickly seeing what something is.
- **Edit** switches to the form with every field filled in. Only **Save** stores changes. **Cancel** returns to the details view without saving. × or clicking outside closes without saving.

### Add / edit form [screenshot 3]
Fields in order: **Activity title**, **Description**, **Link (optional)**, **Type** (colored picker), **Start date** and **End date** side by side, the **This is a repeating activity** checkbox and its cadence panel, then **Delete** (left; only when editing, and it needs a second click within 4 seconds: "Click again to delete"), **Cancel** and **Save** (right).
- Changing the start date pushes the end date forward if the end would be earlier. Clearing the start clears the end.
- **Type picker** [screenshot 4]: a custom dropdown, because native `<option>` colors don't render in most browsers. The closed state shows a color swatch and the name. Open, each option is filled with its color and the current one is checked. Keyboard: ↑ ↓ to move, Enter or Space to pick, Esc to close.
- Validation messages (shown above the buttons, nothing saved):
  - no title → "Add an activity title." (or "Add a title first, so the idea makes sense on the Ideas board." when there's no start date)
  - end without start → "Add a start date, or clear the end date."
  - end before start → "End date can't be before the start date."
  - specific-days cadence with no days → "Pick at least one day of the week."
  - a cadence that lands on no day in the range → "That cadence doesn't land on any day between the start and end dates."
  - a bad link → "That link doesn't look like a web address. Paste the full link, like https://docs.google.com/…"
- **Saving with no start date moves the activity off the calendar into Ideas → To be sorted**, keeping its fields and source. The Save button reads **Move to Ideas** in that state, with a hint under the dates explaining it and that Delete removes it completely.
- After saving an existing activity you return to its details view; after adding a new one the dialog closes.

### Drag to move
- Drag a bar onto another day: **the day you grabbed lands on the day you drop on**, and start and end shift by the same number of days, so the length is kept (Dec 21–22 grabbed by the 21st and dropped on the 28th becomes Dec 28–29). Repeating activities shift as a whole series, keeping their cadence.
- While dragging, the days the activity would cover are highlighted. Holding the bar over ‹ or › for about 0.6 s flips the month.
- The move shows immediately, saves in the background, and rolls back with a message if saving fails. A plain click still opens details. Phones can't drag (browsers don't support it), so they change dates in the form.

### Sharing and refresh
- The page re-loads data every 60 seconds and when the tab becomes visible, except while a save is in progress.
- On a session expiry, any API call sends the person to the sign-in page.

---

## 3. Repeats [`occurs`, `countRuns`, `cadText`]

A repeating activity runs on some days between its start and end dates:
- **Every day**
- **Weekdays only (Mon–Fri)**
- **Specific days of the week** (any of Su Mo Tu We Th Fr Sa) **every 1, 2, 3 or 4 weeks**, counted in weeks from the start date's week
- **Monthly, on the same date** as the start. In shorter months it falls on the last day (a monthly item that starts on Jan 31 runs Feb 28, Mar 31, Apr 30…).

The cadence panel shows a live summary, for example "Every week on Tue, Thu — runs on 5 days between Tue, Dec 15, 2026 and Wed, Dec 30, 2026." A non-repeating activity runs on every day of its range.

---

## 4. Ideas page (`#ideas`) [screenshot 5]

- Title "Ideas" with a subtitle: "Drag cards between tiers. Give an idea a start date and it moves onto the calendar." The top bar shows **+ Add idea** instead of Today and Add activity.
- Four sections stacked top to bottom: **High priority** (red dot), **Medium priority** (amber dot), **Low priority** (grey dot), **To be sorted** (dashed outline). Each shows its count. Empty tiers show "Drag ideas here" ("New ideas land here" for To be sorted).
- **Cards** in a responsive grid: type tag (colored) and a source badge ("Slack" or "Added here") on top, the title, up to 3 lines of description, then "Name in #channel" and, if a date was suggested, "Suggested Jan 22" in the accent color.
- **Drag a card** to another tier, or between two cards to order it. Dropping on a card places it before that card; dropping elsewhere puts it at the end. The tier highlights while dragging over it. The change saves immediately.
- **Click a card** to open the same form as activities, plus a **Priority** select (useful on phones). Dates are optional; the hint reads "Leave the dates empty to keep this in Ideas. Add a start date and it moves to the calendar when you save."
- **Scheduling:** saving an idea with a start date shows **Add to calendar** on the button; it creates the activity (keeping source, link and description), removes the card, jumps the calendar to that month and confirms "“Title” is on the calendar for Mon, Jan 4, 2027."
- **+ Add idea** creates a card in To be sorted; if it's given a date at creation, it goes straight onto the calendar.
- **Delete** in the form removes the idea (with the two-click confirm).

---

## 5. Chat bot (optional) [`lib/slack.ts`, `lib/guess.ts`, `app/api/slack/route.server.ts`]

### Hearing mentions
- The bot hears only @-mentions in channels it has been invited to. The endpoint must verify the platform's request signature (and reject requests older than 5 minutes), answer the platform within its deadline (Slack: 3 s), and do the work in the background.
- Platforms retry slow deliveries. Ignore retries, and also skip an event whose id is already stored on a card, so a mention never makes two cards.
- When done, the bot replies **in the thread**: "Added to Ideas: *Title* (Type) · suggested date 2027-01-22. Open the Ideas board" (a list when there are several), "Added context to *Title*", or a short apology if something failed.

### Mention in a top-level post → one idea
- The message text (with the bot mention removed and chat markup turned into plain text: @names, #channels, links) becomes the card's description.
- The AI guesses a short **title** (3–8 words naming the activity, not a person), a **type** from the configured list, and a **start/end date only if the message names a specific day** ("Jan 22", "2/14", "2027-03-05"; not "late Jan" or "next quarter"). Dates without a year that have already passed this year mean next year. Today's date is given to the AI in the team's time zone.
- Source: author, channel and a link to the post. The card lands in **To be sorted**.

### Mention in a thread reply → read the whole thread
- Read every message up to and including the mention, **except the bot's own messages**. Include messages other apps posted for people (an assistant or automation posting on someone's behalf counts as that person) and the text of forwarded or shared messages.
- The AI finds each **distinct, in-scope idea** (up to 5). Replies that refine the same idea merge into one card. If the thread has in-scope ideas it can't separate, it makes one card. **If the thread has none, it makes nothing** and the bot says: "I didn't find a [team] idea in this thread, so nothing was added. If I missed one, tag me with the idea itself, or add it on the site."
- Each card's description is the **comment(s) that suggested it, each prefixed with its author** ("Sam: …"), not the tagging message (unless that's where the idea is). The card links to the thread ("View thread ↗") and is credited to the original suggester.

### "Add this as context" → update an existing card
- The AI also sees the existing cards (Ideas board and calendar). If the newest message asks to add context or details to an existing idea ("@bot add this as context for the podcast idea"), the bot appends that content to the card's description as "Context from Sam (Dec 21): …" and replies with which card it updated. The asking line itself isn't copied, and the same message is never appended twice.
- Tagging the bot again in a thread that already produced a card updates that card instead of making a duplicate, unless the person asks for a separate idea.

### Scope [`SCOPE` in `lib/config.ts`]
One paragraph, given to the AI, that defines what counts as an idea for this team and lists other teams' work to ignore (product, bugs, engineering, hiring, finance, legal, ops, support, internal process, scheduling meetings). A mention in a top-level post always makes a card (someone deliberately tagged it); threads are filtered by scope.

### Without the AI
If the AI can't be reached, fall back to rules: title = first phrase of the message (≤8 words), type = first keyword match (webinar → Webinar; email/newsletter → Email; paid/ads/sponsor → Paid Program; event/meetup/conference/booth → Event; LinkedIn/post/social → Social Post; blog/case study/video/content → Content; else Other), and an exact date if written. For threads, make a card only if some message clearly names such an activity.

### Logging
Log one count-only line per run (messages read, characters, ideas found, model or rules), never message text, so a miss can be diagnosed from the host's logs.

---

## 6. Sign-in and access

- Every page and API route requires sign-in, except the sign-in routes and the chat endpoint (which checks signatures instead).
- Reference app: "Sign in with Google", limited to one Google Workspace (checked with the token's `hd` claim, not the email suffix). The person's Google name labels their changes. Sessions last 7 days in a signed, http-only cookie; changing the signing secret signs everyone out. The local dev server skips sign-in; a built app never does.
- On a static host with no server (GitHub Pages), viewing needs no sign-in and the page is read-only until someone signs in with a GitHub token that can write to the data repo. Their GitHub name labels their changes. Signed-out visitors see **View only · Sign in to edit**; clicking a day, **+ Add**, **Edit** or dragging asks them to sign in. The chat bot isn't available there.
- A simpler option for small teams is a shared team password plus a name field ("Not an account: it just labels the changes you make"), with a long-lived cookie renewed on each visit (browsers cap cookies at 400 days).

---

## 7. Look and feel [`app/globals.css`, screenshots]

- **Background** warm stone `#e7e4df` (dark mode `#171513`), **panels** white, **ink** near-black `#141210`, **accent** brick red `#c8371e`, muted text `#6d6862`, lines `#d6d2cb`. Dark mode uses `light-dark()` equivalents.
- **Font:** Schibsted Grotesk (Google Fonts), 16 px body; the month title is 28–48 px, weight 700, tight letter-spacing.
- Panels and the calendar have 1 px ink borders and 10–12 px radii; buttons are at least 44 px tall; inputs are 16 px (no zoom on phones); focus outlines use the accent.
- **Phone** [screenshot 6]: same layout, smaller day cells (min 88 px) and 12 px bars.
- Respect `prefers-reduced-motion`. Keep the dialog a native `<dialog>` with a dimmed backdrop.

---

## 8. Edge cases that must work

- Daylight-saving changes never shift a date (compute day differences on calendar dates, not milliseconds).
- An activity spanning months or years shows correctly in each month and moves correctly across them.
- Editing while a teammate edits: the store's write is a compare-and-swap (retry on conflict), and the page shows the list returned by the write.
- An HTML-looking title or description shows as text. A link that isn't `http(s)` is refused.
- An expired session during a save sends the person to sign in, and the unsaved change is lost only for that one action.

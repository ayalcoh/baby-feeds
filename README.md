# Feeding Clock

You are on `on-demand`: where new work happens. Finished work goes to `main` after the owner approves it. See [Branches](#branches).

A shared breastfeeding log for two parents: one server and one iPhone Home Screen widget, which both phones run from this repo.

- **`api/feeds.js`**: the server, a Vercel Function that stores the log in a private Vercel Blob store. Pushing to `main` deploys it.
- **`widget/`**: the Claude Home Screen widget both phones run (`widget.js` + `widget.json`), in English (the message to send is in Hebrew). It reads and writes through the Feeding Clock connector, so no key is in the code, and it reloads in the background. Tap the ring to load the other phone's changes at once. The ring has 12 parts and fills one for each regular feed today (Israel time), the first 8 stand out, and inside are the count and the time since the last feed. See [Day and night](#day-and-night). The main view has only the side buttons, a message icon and a pencil; time fixes, undo and reset are in the pencil's fix view.

## Branches

| Branch | What it is | Status |
|---|---|---|
| `main` | What both phones run now. Pushing to it deploys the server to production. | Live. Changes only after the owner has tested and approved them |
| `feeding-newborn` | The first phase: a feed every 3 hours from the start of the last regular feed, day and night. Kept so its widget can be installed again at any time. | Frozen, no new features |
| `on-demand` | The next phase. From 08:00 to 22:00, feeding is on demand, with a gentle reminder once 4 hours have passed since the last feed. From 22:00 to 08:00, a feed is mandatory every 4 hours. | New work happens here. Live in `main` since 2026-12-31, as a second widget, `Feeding On Demand`, on the same log |
| `web-push-alert` | Our own web push instead of ntfy, with a setup page. It cannot sound on silent. Never tried on an iPhone. | Fallback, not in `main` |
| `claude/zen-edison-fbbesh` | Side, start and end for each feed, and the widget in Hebrew. | Old, all in `main` |
| `feature/top-ups-milestones` | Top-ups that keep the earlier reminder, and celebrations by feed count. | Old, all in `main` |
| `fix/small-widget-controls` | Compact layout, with separate Undo and Reset in the small widget. | Old, all in `main` |
| `feature/mcp-connector` | The connector (`api/mcp.js`) and the widget that uses it, separate preview storage, and counts from midnight in Israel. | Old, all in `main` |
| `delete-feed` | Drops feeds started by mistake, and deletes a single feed. | Old, all in `main` (squashed, #1) |

`feeding-newborn` and `on-demand` were both created from `main` at `de4bac0`. They share one production server and one feed log, so a change under `api/` or `lib/` must keep the `feeding-newborn` widget working.

To install the first-phase widget again, name the `feeding-newborn` branch in the message to the Claude app (see [Making a change](#making-a-change)).

## Day and night

All times are Israel time, and the 4 hours run from the start of the last regular feed.

- **Day, 08:00 to 22:00:** on demand. The card shows the next side and no target time. After 4 hours it turns amber and says "Maybe offer a feed".
- **Night, 22:00 to 08:00:** a feed every 4 hours is a must. The dark card shows the time of the next feed, and turns dim red with "Wake to feed" when it comes.
- **In between:** 4 hours that end after 22:00 already show as "Tonight by 23:30" in the evening. A day reminder with no feed turns into a must at 22:00. A night feed whose 4 hours end after 08:00 is on demand again.

## How a feed is logged

Each session records side, start and end.

1. Tap the side (**Left** / **Right**) when the feed starts. The start time is stamped.
2. While feeding, the widget shows **Done**. Tap it when the feed ends. The end time is stamped.
3. A break in the middle? **Pause** stops the feeding timer and **Resume** continues it, on both phones (in every size but small, which only shows the pause). Paused time does not count as feeding time, also for the top-up rule. The 4 hours still count from the start. **Done** during a pause ends the feed at the moment the pause began.
4. Tapped late? The pencil opens the fix view: **−5** moves the time 5 minutes earlier, **+1** moves it 1 minute later. Medium and larger show the start and the end together, with −5, −1, +1 and +5. Undo and the trash are in the same view, and the trash is nowhere else. The trash asks first: **Last** deletes the last feed, **All** goes on to clearing the whole log and asks once more, **Keep** changes nothing.
5. Started by mistake? Tap **Done** within 30 seconds and the feed is not saved (feeding time, without pauses). Noticed later? Pencil, trash, **Last**. Undo brings either back for 15 minutes.

A feed that was never ended stops counting as "in progress" 3 hours after its start. Undo takes back the last change for 15 minutes.

## Top-ups and celebrations

A session under 5 minutes is saved as a top-up automatically, however long after the previous feed. Use the pencil to change it to regular.

Tap **Done** 5 to 10 minutes after starting and the widget asks. It saves the end time and offers two choices, each showing the resulting reminder time.

- **Top-up** keeps the earlier reminder and ring. The next side still alternates from the latest session.
- **Regular** starts the three-hour interval from this session’s start.

Correcting the start or end with the pencil checks the length again, so the type can change or the widget can ask. A type that a parent chose stays.

Either parent can choose. Until then, the earlier reminder stands and the widget asks you to choose before logging another session. Use the pencil to reclassify the latest completed session. The first feed needs to establish a reminder, so it stays regular.

The card counts completed sessions started since midnight in Israel. Top-ups are not in that count: the large sizes name them over the list and mark them in it. Regular feeds 8 through 12 each get a celebratory icon and message until the next session starts, 4 hours pass, or midnight in Israel. Milestones reset at midnight in Israel, even when the phone is in another time zone. Celebrations never change the reminder. These counts describe the log and cannot establish milk intake.

## Install Feeding Clock with a Claude connector

The widget requires Claude for iOS with custom widgets and custom connectors enabled. Each parent connects their own Claude account. The server keeps the same private Blob log, clock, classification and undo rules. No feed migration is needed.

### Configure Vercel

1. Keep the existing `HOUSEHOLD_ID` and private Blob store. In a local terminal run `openssl rand -hex 32` twice. Save the two distinct values in a password manager. Never put credentials in chat, source files, or a URL.
2. Set sensitive Vercel environment variables `FEED_KEY_A` and `FEED_KEY_B`, one value per parent. Scope them to the intended deployment environment and redeploy. One key can be omitted. With neither key, duplicate keys or invalid configuration, the MCP route returns 503. Keys must be 43–128 URL-safe letters, digits, hyphens or underscores.
3. Test a preview only with a separate household ID, private test store and disposable keys. The endpoint must be reachable by Claude. Keep deployment protection on any preview that has production credentials.
4. To revoke one parent's connector, remove or replace just their key and redeploy. Previously deployed URLs may retain old environment variables. Protect or remove old deployments as part of revocation. This does not disable legacy access through the household ID.

### On each phone

1. In Claude settings, add a custom remote MCP connector named **Baby-feeds-opal MCP** (the widget finds it by this exact name) using the deployed URL `https://baby-feeds-opal.vercel.app/api/mcp` (or the isolated test deployment's URL). Choose **API key** and **Authorization: Bearer**. Enter only that parent's key in the credential field.
2. Enable the eleven tools listed in `widget/widget.json`. The two read tools are read-only. Only `delete_feed` and `reset_log` are marked destructive. If Claude blocks this connector or requires interactive approval for every call, keep the old widget installed.
3. Ask Claude to check the widget files from the intended Git branch against the connected tools. Use a separate test widget first. Confirm that both accounts can read the same test data, updates appear after refresh, and the trash asks before it deletes. Keep both existing widgets until the test succeeds. Older widgets count top-ups as regular feeds, so update both phones together.

Tap the ring to refresh (medium and larger); in small, the pencil and the side buttons load the log too. When background reads are unavailable, tap **Load** or the last update age. iOS controls refresh timing. If an action needs confirmation, tap **Tap again** within 20 seconds or cancel. A write that returns no snapshot triggers a fresh read. If a request fails, refresh before repeating the action.

### History

Use the pencil and clock button to browse sessions with the older and newer arrows: one at a time in small, three in medium, eight in large. The connector requests 20 sessions at a time, including archived feeds. No browser credential is needed. Existing authenticated Safari history bookmarks continue to work. Keep these links private.

### Local checks

Use Node 22 or later, `npm ci`, then `node --test`. The tests use an in-memory store, disposable keys, local MCP clients and simulated widget components. Claude's on-device checker is a separate step.

## Making a change

1. **Write it in Claude Code** (or any editor) and push to `on-demand`. It goes to `main` only after the owner has tested and approved it.
   - Server changes (`api/`) deploy to production when they reach `main`. Both phones get them right away.
   - Widget changes (`widget/`) reach a phone only after step 2.
2. **Update each phone from the Claude app:**
   > Update my Feeding On Demand widget from https://github.com/ayalcoh/baby-feeds, branch main. Use the repo's `widget/` files as they are, and connect to the Baby-feeds-opal MCP connector. Keep all credentials outside the widget.
3. **If the app's Claude changed the code** to pass its widget checks (it says so), copy the published `widget.js` back into the repo. Otherwise the repo and the phones drift apart.

If you change the server's reply format, change `widget/widget.js` in the same commit. See `CLAUDE.md` for the rules.

**Preview setup** — Scope `PREVIEW_BLOB_READ_WRITE_TOKEN` (the private test store token) and `PREVIEW_HOUSEHOLD_ID` (a random test ID) to Preview → `feature/mcp-connector`. Use disposable connector keys. Redeploy the branch after saving. Missing settings disable storage, including local runs. Only `VERCEL_ENV=production` uses `HOUSEHOLD_ID` and automatic Blob authentication. Older deployments retain their original settings.

## Legacy HTTP API

Calls to the two legacy endpoints need `?h=<household ID>`. A wrong ID returns 404.

| Call | Does |
|---|---|
| `GET /api/feeds?h=…` | `{ feeds: [{ at, side, end?, t? }], clearedAt, undoUntil }` (the last 200 feeds) |
| `GET /api/history?h=…` | an HTML page with every feed, including history, by day |
| `POST /api/feeds?h=…&op=feed&side=L\|R` | starts a feed now (server clock); a second tap within 60 s, on a feed still in progress, is ignored |
| `POST /api/feeds?h=…&op=end[&ago=M]` | ends the last feed now, or M minutes ago; a second plain `end` changes nothing, and a plain `end` under 30 s of feeding drops the feed |
| `POST /api/feeds?h=…&op=delete&id=T` | deletes the feed logged at T (`t`, or `at` if it has no `t`); it does not go to history, and undo works for 15 min |
| `POST /api/feeds?h=…&op=end&suggest=1` | ends a session and enables the short-session prompt |
| `POST /api/feeds?h=…&op=pause` / `op=resume` | pauses or resumes the feed in progress; a repeat changes nothing |
| `POST /api/feeds?h=…&op=classify&id=T&from=K&kind=regular\|topup` | changes the latest completed session if its logging timestamp and previous kind still match |
| `POST /api/feeds?h=…&op=start&ago=M` | the last feed started M minutes ago |
| `POST /api/feeds?h=…&op=nudge&field=at\|end&by=N` | moves the last feed's start or end by N minutes |
| `POST /api/feeds?h=…&op=side&side=L\|R` | sets the side of the last feed |
| `POST /api/feeds?h=…&op=undo` | takes back the last change, within 15 min |
| `POST /api/feeds?h=…&op=reset` | clears the log (undo brings it back within 15 min) |
| `POST /api/feeds?h=…&op=restore` | brings feeds from history back into the log, keeping any logged since (up to 200; undo works). Also the connector's `restore_log`; the widget has no button for it |

A feed: `at` = start, `end` = end (missing while feeding or if never set), `t` = when it was logged. Optional `kind` is `pending`, `regular` (default), or `topup`. Optional `chosen` marks a type that a parent picked. Optional `pauses` lists `[from, to]` pairs, and `pausedAt` is the start of a pause that still runs: feeding time leaves both out. Optional `celebration` records the count and server time. Times are always the server's clock: the widget sends "M minutes ago", never a time of its own. `clearedAt` is kept for widgets from before `undoUntil`.

Every POST returns the full updated log.

## Alert with sound

Widgets cannot ring, so the server schedules a push through [ntfy](https://docs.ntfy.sh/publish/#scheduled-delivery) for 4 hours after the start of the last regular feed. Every new feed moves it; undo, delete and time fixes move or cancel it. From 22:00 to 08:00 (Israel time) it says "Wake to feed", by day "Maybe offer a feed". It holds no name, side or feed times.

**At night it keeps ringing.** After the first alert it rings every minute, 10 rings in all, and then 3 more, 7 minutes apart, until a feed starts or a parent taps the alert. The tap opens a page (`/stop`) that stops this alert only and logs no feed. A day alert with no feed after it starts to ring at 22:00.

The repeats wait on a free [Vercel queue](https://vercel.com/docs/queues/pricing), one at a time. Before each ring `api/ring.js` reads the log, so a new, edited or deleted feed ends them. They are not faster because ntfy can [limit what it passes on to phones](https://docs.ntfy.sh/config/#firebase-fcm) without a paid plan: 10 messages at once for a topic, then one every 6 minutes, and also per sender address, which our server shares with other Vercel projects. It drops the rest without an error, so a ring can go missing: keep a normal alarm for a feed that must not be missed.

1. Make a secret topic name in a local terminal: `openssl rand -hex 24`. Anyone who has it can read and send alerts, so keep it out of chat and code.
2. Save it in Vercel as the sensitive variable `ALERT_TOPIC` (Production), or a different one as `PREVIEW_ALERT_TOPIC` (Preview), and redeploy. With no topic, no alert is sent.
3. On each phone install the ntfy app, subscribe to that topic, and allow notifications with sound. Allow ntfy in the Sleep focus too, or the night alert stays silent.
4. One parent wants no sound? On that phone turn off **Sounds** for ntfy in iOS Settings, Notifications, or skip the ntfy app there. The other phone still rings.

## Server setup (Vercel)

- Environment variable `HOUSEHOLD_ID`: the secret household ID.
- A **private** Blob store connected to the project. This gives `BLOB_READ_WRITE_TOKEN`.
- Reads use `get(..., { useCache: false })`. Public blobs are served through a CDN cache and gave stale reads after overwrites.

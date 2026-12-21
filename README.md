# Feeding Clock

A shared breastfeeding log for two parents: one server and one iPhone Home Screen widget, which both phones run from this repo.

- **`api/feeds.js`**: the server, a Vercel Function that stores the log in a private Vercel Blob store. Pushing to `main` deploys it.
- **`widget/`**: the Claude Home Screen widget (`widget.js` + `widget.json`), in English (the message to send is in Hebrew). It shows which side is next and when the next feed is due (3 hours from the start of the last regular feed), a live timer, and today's totals (midnight to midnight, Israel time). The main view has only the side buttons, a message icon and a pencil; time fixes, undo and reset are in the pencil's fix view.

## How a feed is logged

Each session records side, start and end.

1. Tap the side (**Left** / **Right**) when the feed starts. The start time is stamped.
2. While feeding, the widget shows **Done**. Tap it when the feed ends. The end time is stamped.
3. Tapped late? The pencil opens the fix view: **−5** moves the time 5 minutes earlier, **+1** moves it 1 minute later. Medium fixes the start while feeding and the end afterwards; the large sizes show both, with −5, −1, +1 and +5. Undo and reset log are in the same view.

A feed that was never ended stops counting as "in progress" 3 hours after its start. Undo takes back the last change for 15 minutes.

## Top-ups and celebrations

Tap **Done** within 10 minutes of starting a session that began within 60 minutes of the previous regular feed ending. The widget saves the end time and offers two choices, each showing the resulting reminder time.

- **Top-up** keeps the earlier reminder and ring. The next side still alternates from the latest session.
- **Regular** starts the three-hour interval from this session’s start.

Either parent can choose. Until then, the earlier reminder stands and the widget asks you to choose before logging another session. Use the pencil to reclassify the latest completed session. The first feed needs to establish a reminder, so it stays regular.

The card counts completed sessions started today, from midnight in Israel (`TZ = "Asia/Jerusalem"`, the same in `api/feeds.js` and `widget/widget.js`; the server runs in UTC, so the zone is fixed rather than taken from a phone). Top-ups are counted separately. Regular feeds 8 through 12 each get a celebratory icon for up to five minutes. Each milestone is celebrated once a day; the count, and the milestones, start again at midnight. Celebrations never change the reminder. These counts describe the log and cannot establish milk intake.

Deploy the server first, then update both phones together. Older widgets treat all sessions as regular. On each phone ask Claude to update Feeding Clock from this repository while keeping the household ID. Run `npm ci` and `node --test` for local tests with simulated widget components.

## Feed history

Every feed is kept. The widget's log holds the last 200; older feeds, and feeds cleared by reset, move to a separate history on the server, and nothing is deleted.

Open `https://baby-feeds-opal.vercel.app/api/history?h=<household ID>` in Safari to see every feed by day: start and end, side, length, and the time since the feed before. Share → Add to Home Screen keeps it one tap away. In the widget, the clock button in the pencil's fix view opens the same page.

## Install the widget on your iPhone

Requirements: the Claude app on iOS 26.4 or later. You also need the household ID, which you get from whoever runs the server. Don't post it anywhere, because it's the only key to your log.

The repository contains only a placeholder. Keep the working installation until you have a verified way to supply credentials. Never paste the household ID into chat, commit it, or share a history link containing it.

[Anthropic’s iOS widget guide](https://support.claude.com/en/articles/18999074-make-your-own-home-screen-widgets-with-claude-for-ios) describes local widget data and website permissions. It does not document a secure credential field for arbitrary websites. The empty `settings` array in `widget.json` does not establish secret storage support. Website permission alone cannot authenticate a household.

If Claude refuses an update, leave the live widget intact. Ask it to inspect the current widget authoring instructions for a supported credential entry flow using a dummy value only. Keep the server’s household check enabled.

## Making a change

1. **Write it in Claude Code** (or any editor) and push to `main`.
   - Server changes (`api/`) deploy to production when you push. Both phones get them right away.
   - Widget changes (`widget/`) reach a phone only after step 2.
2. **Update each phone from the Claude app:**
   > Update my Feeding Clock widget from https://github.com/ayalcoh/baby-feeds. Use the repo's `widget/` files as they are, and keep my household ID.
3. **If the app's Claude changed the code** to pass its widget checks (it says so), copy the published `widget.js` back into the repo. Otherwise the repo and the phones drift apart.

If you change the server's reply format, change `widget/widget.js` in the same commit. See `CLAUDE.md` for the rules.

> **Preview deployments use the real log.** Branch previews share production's storage and household ID, so a feed logged while testing a preview is a real entry on both phones. Test server changes with GET, or set up a separate store and household ID for the Preview environment first.

## API

All calls need `?h=<household ID>`. A wrong ID returns 404.

| Call | Does |
|---|---|
| `GET /api/feeds?h=…` | `{ feeds: [{ at, side, end?, t? }], clearedAt, undoUntil }` (the last 200 feeds) |
| `GET /api/history?h=…` | an HTML page with every feed, including history, by day |
| `POST /api/feeds?h=…&op=feed&side=L\|R` | starts a feed now (server clock); a second tap within 60 s, on a feed still in progress, is ignored |
| `POST /api/feeds?h=…&op=end[&ago=M]` | ends the last feed now, or M minutes ago; a second plain `end` changes nothing |
| `POST /api/feeds?h=…&op=end&suggest=1` | ends a session and enables the short-session prompt |
| `POST /api/feeds?h=…&op=classify&id=T&from=K&kind=regular\|topup` | changes the latest completed session if its logging timestamp and previous kind still match |
| `POST /api/feeds?h=…&op=start&ago=M` | the last feed started M minutes ago |
| `POST /api/feeds?h=…&op=nudge&field=at\|end&by=N` | moves the last feed's start or end by N minutes |
| `POST /api/feeds?h=…&op=side&side=L\|R` | sets the side of the last feed |
| `POST /api/feeds?h=…&op=undo` | takes back the last change, within 15 min |
| `POST /api/feeds?h=…&op=reset` | clears the log (undo brings it back within 15 min) |

A feed: `at` = start, `end` = end (missing while feeding or if never set), `t` = when it was logged. Optional `kind` is `pending`, `regular` (default), or `topup`. Optional `celebration` records the count and server time. Times are always the server's clock: the widget sends "M minutes ago", never a time of its own. `clearedAt` is kept for widgets from before `undoUntil`.

Every POST returns the full updated log.

## Server setup (Vercel)

- Environment variable `HOUSEHOLD_ID`: the secret household ID.
- A **private** Blob store connected to the project. This gives `BLOB_READ_WRITE_TOKEN`.
- Reads use `get(..., { useCache: false })`. Public blobs are served through a CDN cache and gave stale reads after overwrites.

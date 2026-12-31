# CLAUDE.md

Feeding Clock is a shared breastfeeding log for two parents. There are two parts, and they have different rules.

## Branches

- Do new work on `on-demand`. Its feeding rules are in the README. Its widget is a second one, `Feeding On Demand`; the first, `Feeding Clock`, comes from `feeding-newborn`.
- `feeding-newborn` is frozen: no new features.
- `main` deploys to production. Don't push or merge to it without the owner's test and approval.
- Both branches share one production server and one feed log. A change under `api/` or `lib/` must keep the `feeding-newborn` widget working.
- Keep the line at the top of the README that names the branch correct on each branch.

## Keep credentials out of the widget

The server uses `HOUSEHOLD_ID` for storage and legacy access. `api/mcp.js` accepts separate Bearer credentials from Claude connector settings. Never include any of these values in code, logs, test fixtures or prompts. See README for rollout and revocation.

## `api/feeds.js`: the server (Vercel Function, Node, ESM)

- Pushing to `main` deploys to production at `https://baby-feeds-opal.vercel.app`. Both phones use it, so a broken deploy breaks both widgets at once. Test before pushing.
- Storage is one JSON file per household in a **private** Vercel Blob store (`BLOB_READ_WRITE_TOKEN`).
  - Read with `get(PATH, { access: "private", useCache: false })`. Don't switch to a public store or cached reads: overwrites then read back stale data for minutes (this happened).
  - Write with `put(..., { access: "private", allowOverwrite: true, addRandomSuffix: false })`.
- The server stamps feeds with its own clock (`Date.now()`), never the client's, because the two phones' clocks differ. Corrections are relative (`ago=M`, `by=N` minutes), so they keep using the server's clock.
- The API contract is in README.md. The widget depends on it: every POST returns the whole log `{ feeds, clearedAt }`. If you change the shape, change `widget/widget.js` in the same commit, and keep old fields until both phones are updated.
- Writes are read-modify-write with no locking. That's fine for two people tapping minutes apart. Don't add features that write often.
- Never let a GET change data. The iPhone sends a widget's GETs on its own, at install and on every update.

## `widget/`: the iPhone widget (Claude Home Screen widget)

`widget/` is the widget both phones run. It uses only the connector named `Baby-feeds-opal MCP` (the name in `widget.json` must match the name in each phone's Claude settings exactly), so no key is ever in its code: each parent's key lives in their own Claude connector settings. Claude will not write the household ID (or any key) into a widget, so don't go back to `fetch` with `?h=`.

- Background sync works because `read_feeds` and `read_history` are marked `readOnlyHint` in `lib/connector.js`. Keep that mark: without it the iPhone runs reads only after a tap, and the widget falls back to its "Load" button.
- Widgets get no push. Each phone sees the other's change at its next reload (iOS picks the time; `refreshMinutes: 5` asks for the shortest), or at once when the ring is tapped (`refresh`). The pencil (`fix`) also loads before it opens.

`widget.js` runs in Claude's widget runtime, not Node or a browser:
- JavaScriptCore (ES2022). No imports, no DOM, no Node APIs, no `eval` or `new Function`. It can't download and run code.
- The file defines a global `widget = { layout, initialState, refreshMinutes, load, render, actions, timeline, lockScreen, control, ... }`. `render(ctx)` is synchronous and returns a SwiftUI-like tree (`VStack`, `Text`, `Button`, `List`, ...).
- Use only the Baby-feeds-opal MCP connector for data. Do not add fetch or credentials. Keep tools in sync with the manifest and the server. Links may open only listed hosts.
- Writes run after taps. Preserve the log until acknowledged. Respect confirmation, expiry and manual refresh fallback.
- Run `node --test` before pushing. Verify the result in the Claude app on a separate test widget before switching phones. Bring any checker fixes back to the repository without including secrets.

## `lib/alert.js`: the push alert

- 4 hours after the start of the last regular feed, day and night, as our own web push from a delayed Vercel queue message (`api/ring.js`, trigger in `vercel.json`). Queued messages are never cancelled: `ring` reads the log and drops old ones. It runs after the log is saved and must never fail a write.
- The page is `/alerts` (`api/alerts.js`, `lib/alert-page.js`). A phone joins with a signed 48-hour link from the connector's `alert_link`. After that its push address is its key, so never log or show it. A GET changes nothing.
- All keys are derived from `HOUSEHOLD_ID`. The owner wants no paid service and no keys to copy.
- Only `*.push.apple.com` addresses are accepted, so that nobody can make the server call another host.
- Keep names, sides and other details out of the alert text: it shows on the locked phone.

## Constants worth knowing

- `INTERVAL = 4h` (start to start), in `widget.js` and as `ALERT_AFTER` in `lib/alert.js`. An open feed stops counting after `OPEN = 3h`, as in `api/history.js`.
- Night is 22:00 to 08:00 in `TZ`: `skyOf`/`isNight` in `widget.js`, `isNight` in `lib/alert.js`. A test keeps them equal. By day 4 hours is a gentle reminder, at night a must.
- Undo lasts 15 minutes and the server returns undoUntil.
- The server ignores repeat starts within 60 seconds while a feed is in progress.
- The server ignores a start on the same side within 10 seconds of Done (a double tap on Done). The other side still starts.
- `end` drops a feed with under 30 seconds of feeding time (`MISTAKE_MS`), as a start by mistake. Undo brings it back.
- `delete_feed` takes a feed's id, never "the last one", so a tap on an old screen cannot delete a feed that the parent did not see.
- Feeding time (`activeMs`) leaves pauses out: the top-up rule, durations and the feeding timer use it. The reminder does not: it stays start to start. Keep `pausedMs` and `activeMs` identical in `widget.js` and `api/feeds.js`.
- Day boundary for counts and celebrations: midnight in `TZ = "Asia/Jerusalem"`, in both `widget.js` and `api/feeds.js` (`midnightOf`, `sinceMidnight`). Keep them identical.

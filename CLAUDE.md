# CLAUDE.md

Feeding Clock is a shared breastfeeding log for two parents. There are two parts, and they have different rules.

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

`widget/` is the widget both phones run. It reads and writes the legacy HTTP API with `fetch` and `?h=<household ID>`, so it can reload in the background. The connector version lives in `widget-connector/`: a custom connector can only read after a tap, so that widget never syncs in the background. Don't move the phones to it unless that changes.

- `HOUSEHOLD` in `widget/widget.js` stays the placeholder `YOUR_HOUSEHOLD_ID` in the repo. Each phone's Claude puts the real ID in when it builds the widget. Never commit it.
- Widgets get no push. Each phone sees the other's change at its next reload (iOS picks the time, `refreshMinutes: 5` asks for the shortest), or at once when the ring is tapped (`refresh` action). The pencil (`fix`) also loads before it opens.

`widget.js` runs in Claude's widget runtime, not Node or a browser:
- JavaScriptCore (ES2022). No imports, no DOM, no Node APIs, no `eval` or `new Function`. It can't download and run code.
- The file defines a global `widget = { layout, initialState, refreshMinutes, load, render, actions, timeline, lockScreen, control, ... }`. `render(ctx)` is synchronous and returns a SwiftUI-like tree (`VStack`, `Text`, `Button`, `List`, ...).
- `widget/` talks only to `baby-feeds-opal.vercel.app` (listed in `hosts`). `widget-connector/` uses only the Feeding Clock connector, with no fetch or credentials; keep its tools in sync with its manifest and the server. Links may open only listed hosts.
- Writes run after taps. Each action updates the screen at once, then the server's reply replaces it.
- Run `node --test` before pushing. Verify the result in the Claude app on a separate test widget before switching phones. Bring any checker fixes back to the repository without including secrets.

## Constants worth knowing

- Feed interval: `INTERVAL = 3h` (start to start), in `widget.js`.
- Undo lasts 15 minutes and the server returns undoUntil.
- The server ignores repeat starts within 60 seconds while a feed is in progress.
- Day boundary for counts and celebrations: midnight in `TZ = "Asia/Jerusalem"`, in both `widget.js` and `api/feeds.js` (`midnightOf`, `sinceMidnight`). Keep them identical.

# CLAUDE.md

Feeding Clock is a shared breastfeeding log for two parents. There are two parts, and they have different rules.

## Never commit the household ID

`HOUSEHOLD_ID` is the only key to the log: anyone who has it can read and write the feeds. It lives in the Vercel env var `HOUSEHOLD_ID` and in each parent's installed widget, never in this repo. In the repo, `widget/widget.js` keeps the placeholder `PASTE_HOUSEHOLD_ID`. Check `git diff` for a 24-character hex string before every commit.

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

`widget.js` runs in Claude's widget runtime, not Node or a browser:
- JavaScriptCore (ES2022). No imports, no DOM, no Node APIs, no `eval` or `new Function`. It can't download and run code.
- The file defines a global `widget = { layout, initialState, refreshMinutes, load, render, actions, timeline, lockScreen, control, ... }`. `render(ctx)` is synchronous and returns a SwiftUI-like tree (`VStack`, `Text`, `Button`, `List`, ...).
- Network: `fetch()` to hosts listed in `widget.json` → `hosts` only. Every call that changes data is a POST, inside an action.
- Each action updates `ctx.state` first, so the screen changes at once, then calls the server and adopts its answer.

These files can't be tested here. Claude's widget checker runs only in the Claude app, when a parent installs or updates the widget, and it can change the code to make it pass. So:
1. Change `widget/` here, keep it small, and push.
2. On each phone, in the Claude app: *"Update my Feeding Clock widget from https://github.com/ayalcoh/baby-feeds, keep my household ID."*
3. If the app's Claude had to change the code to pass its checks, copy the published `widget.js` back into the repo, so both phones run the same code.

## Constants worth knowing

- Feed interval: `INTERVAL = 3h` (start to start), in `widget.js`.
- Day boundary for counts and celebrations: midnight in `TZ = "Asia/Jerusalem"`, in both `widget.js` and `api/feeds.js` (`midnightOf`, `sinceMidnight`). Keep them identical.
- Undo window: 15 min, in both `widget.js` (`UNDO`) and `api/feeds.js` (`UNDO_MS`). Keep them equal.
- Double-tap guard: 60 s, only while that feed is still in progress, in both `widget.js` (`local`) and `api/feeds.js`.

# Feeding Clock

A shared breastfeeding log for two parents: one server and one iPhone Home Screen widget, which both phones run from this repo.

- **`api/feeds.js`**: the server, a Vercel Function that stores the log in a private Vercel Blob store. Pushing to `main` deploys it.
- **`widget/`**: the Claude Home Screen widget (`widget.js` + `widget.json`). The widget shows the next feed time (every 3 hours), a live timer since the last feed, Left/Right buttons, undo, reset, and today's feeds.

## Install the widget on your iPhone

Requirements: the Claude app on iOS 26.4 or later. You also need the household ID, which you get from whoever runs the server. Don't post it anywhere, because it's the only key to your log.

Open a new chat in the Claude app and paste:

> Install the Feeding Clock widget from https://github.com/ayalcoh/baby-feeds. Use `widget/widget.js` and `widget/widget.json` from the repo as they are, don't redesign it. Replace `PASTE_HOUSEHOLD_ID` with `<your household ID>`.

When the widget asks to reach `baby-feeds-opal.vercel.app`, tap **Allow**.

## Update the widget after a change

Tell Claude, in the same chat or a new one:

> Update my Feeding Clock widget from https://github.com/ayalcoh/baby-feeds. Use the repo's `widget/` files as they are, and keep my household ID.

A Claude widget can't download its code by itself, so each phone has to do this step.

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
| `GET /api/feeds?h=…` | `{ feeds: [{ at, side }], clearedAt }` |
| `POST /api/feeds?h=…&op=feed&side=L\|R` | logs a feed now (server clock); a second tap within 60 s is ignored |
| `POST /api/feeds?h=…&op=undo` | undoes a reset, or removes the last feed, within 15 min |
| `POST /api/feeds?h=…&op=reset` | clears the log (undo brings it back within 15 min) |

Every POST returns the full updated log.

## Server setup (Vercel)

- Environment variable `HOUSEHOLD_ID`: the secret household ID.
- A **private** Blob store connected to the project. This gives `BLOB_READ_WRITE_TOKEN`.
- Reads use `get(..., { useCache: false })`. Public blobs are served through a CDN cache and gave stale reads after overwrites.

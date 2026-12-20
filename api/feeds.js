// Shared feed log for the Feeding Clock widget.
// GET  /api/feeds?h=<id>                 -> { feeds: [{ at, side }], clearedAt }
// POST /api/feeds?h=<id>&op=feed&side=L  -> logs a feed now (server clock)
// POST /api/feeds?h=<id>&op=undo         -> brings back a reset log, or removes the last feed (15 min window)
// POST /api/feeds?h=<id>&op=reset        -> clears the log (undo restores it for 15 min)
import { put, get } from "@vercel/blob";

const ID = process.env.HOUSEHOLD_ID;
const PATH = `feeds/${ID}.json`;
const KEEP = 200;
const UNDO_MS = 15 * 60 * 1000;
const DOUBLE_TAP_MS = 60 * 1000;
const TEST = false; // true only while testing writes with GET

// Private store, read with useCache: false so a read always sees the latest write.
async function read() {
  const r = await get(PATH, { access: "private", useCache: false });
  if (!r || r.statusCode !== 200) return { feeds: [], cleared: null, clearedAt: 0 };
  const d = JSON.parse(await new Response(r.stream).text());
  return { feeds: Array.isArray(d?.feeds) ? d.feeds : [], cleared: Array.isArray(d?.cleared) ? d.cleared : null, clearedAt: d?.clearedAt || 0 };
}

async function write(d) {
  await put(PATH, JSON.stringify(d), {
    access: "private", addRandomSuffix: false, allowOverwrite: true, contentType: "application/json",
  });
}

// What the widget gets: no copy of a cleared log, only whether undo can bring it back.
const view = (d, now) => ({ feeds: d.feeds, clearedAt: d.cleared?.length && now - d.clearedAt < UNDO_MS ? d.clearedAt : 0 });

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!ID || req.query.h !== ID) return res.status(404).json({ error: "not found" });
  try {
    const d = await read();
    const now = Date.now();
    const method = TEST && req.query.test === "1" ? "POST" : req.method;
    if (method === "GET") return res.status(200).json(view(d, now));
    if (method !== "POST") return res.status(405).json({ error: "method" });

    const last = d.feeds.at(-1);
    const undoReset = d.cleared?.length && now - d.clearedAt < UNDO_MS;
    switch (req.query.op) {
      case "feed": {
        const side = req.query.side === "R" ? "R" : "L";
        if (!(last && now - last.at < DOUBLE_TAP_MS)) d.feeds = [...d.feeds, { at: now, side }].slice(-KEEP);
        d.cleared = null; d.clearedAt = 0;
        break;
      }
      case "undo":
        if (undoReset) { d.feeds = d.cleared; }
        else if (last && now - last.at < UNDO_MS) d.feeds = d.feeds.slice(0, -1);
        d.cleared = null; d.clearedAt = 0;
        break;
      case "reset":
        if (d.feeds.length) { d.cleared = d.feeds; d.clearedAt = now; d.feeds = []; }
        break;
      default:
        return res.status(400).json({ error: "op" });
    }
    await write(d);
    return res.status(200).json(view(d, now));
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "server" });
  }
}

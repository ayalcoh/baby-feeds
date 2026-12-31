// Shared feed log for the Feeding Clock widget. Every POST returns the whole log, like GET.
// GET  /api/feeds?h=<id>                            -> { feeds: [{ at, side, end?, t? }], clearedAt, undoUntil }
// POST /api/feeds?h=<id>&op=feed&side=L|R           -> starts a feed now (server clock); a second tap within 60 s, on a feed still in progress, is ignored
// POST /api/feeds?h=<id>&op=end[&ago=M]             -> ends the last feed now, or M minutes ago; a feed under 30 s was a mistake and is dropped (undo brings it back)
// POST /api/feeds?h=<id>&op=delete&id=T             -> deletes one feed from the log, not into history (undo brings it back for 15 min)
// POST /api/feeds?h=<id>&op=pause | op=resume       -> pauses or resumes the feed in progress
// POST /api/feeds?h=<id>&op=classify&id=T&kind=regular|topup -> classify the latest completed session
// POST /api/feeds?h=<id>&op=start&ago=M             -> the last feed started M minutes ago
// POST /api/feeds?h=<id>&op=nudge&field=at|end&by=N -> moves the last feed's start or end by N minutes
// POST /api/feeds?h=<id>&op=side&side=L|R           -> sets the side of the last feed
// POST /api/feeds?h=<id>&op=undo                    -> takes back the last change (15 min window)
// POST /api/feeds?h=<id>&op=reset                   -> clears the log (undo brings it back for 15 min); the feeds stay in history
// POST /api/feeds?h=<id>&op=restore                 -> brings feeds from history back into the log, next to any logged since (last KEEP; undo works)
// Feeds past the last KEEP and feeds cleared by reset move to `history`, shown by /api/history. Only op=delete and the 30 s rule remove a feed for good.
// A feed: at = start, end = end (missing while feeding or if never set), t = when it was logged.
// pauses = [[from, to], ...] and pausedAt = start of the running pause, both optional.
import { createStorage } from "../lib/storage.js";
import { createAlert } from "../lib/alert.js";

const storage = createStorage(process.env);
export const householdId = storage.id;
export const alert = createAlert(process.env);
const KEEP = 200;
const MIN = 60 * 1000;
const UNDO_MS = 15 * MIN;
const DOUBLE_TAP_MS = 60 * 1000;
const AFTER_DONE_MS = 10 * 1000; // "Done" turns into the side buttons, so a double tap on it can land on one
const MISTAKE_MS = 30 * 1000; // Done this soon means that the start was a mistake
const TEST = false; // true only while testing writes with GET

// Private store, read with useCache: false so a read always sees the latest write.
export async function read() {
  const r = await storage.read();
  if (!r || r.statusCode !== 200) return parse(null);
  return parse(JSON.parse(await new Response(r.stream).text()));
}

// prev: the log before the last change, for undo. Older files kept only a cleared log, in `cleared`.
// history: feeds that left `feeds` (past KEEP, or by reset). Never sent to the widget; the history page reads it.
export function parse(d) {
  const out = { feeds: Array.isArray(d?.feeds) ? d.feeds : [], history: Array.isArray(d?.history) ? d.history : [], prev: Array.isArray(d?.prev) ? d.prev : null, prevAt: d?.prevAt || 0, prevOp: d?.prevOp || null };
  if (!out.prev && Array.isArray(d?.cleared) && d.cleared.length) Object.assign(out, { prev: d.cleared, prevAt: d.clearedAt || 0, prevOp: "reset" });
  return out;
}

export async function write(d) {
  await storage.write(d);
}

// What the widget gets: no copy of the previous log, only until when undo can bring it back.
// clearedAt stays for widgets from before this change.
export const view = (d, now) => {
  const open = !!d.prev && now - d.prevAt < UNDO_MS;
  return { feeds: d.feeds, clearedAt: open && d.prevOp === "reset" ? d.prevAt : 0, undoUntil: open ? d.prevAt + UNDO_MS : 0 };
};

const num = (v, lo, hi) => { const n = Math.round(Number(v)); return v != null && v !== "" && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : null; };

// Keep these rules identical on the server and in the standalone widget.
const regular = f => f.kind !== "topup" && f.kind !== "pending";
// Feeding time leaves the pauses out. `pauses`: [from, to] pairs; `pausedAt`: a pause that still runs.
const pausedMs = (f, until) => [...(f.pauses ?? []), ...(f.pausedAt ? [[f.pausedAt, until]] : [])]
  .reduce((sum, [from, to]) => sum + Math.max(0, Math.min(to, until) - Math.max(from, f.at)), 0);
export const activeMs = (f, until = f.end) => Math.max(0, until - f.at - pausedMs(f, until));
const anchorOf = feeds => [...feeds].reverse().find(regular);
// "Today" runs midnight to midnight in the family's time zone. The server runs in UTC, so the zone is fixed here, not taken from a phone.
const TZ = "Asia/Jerusalem";
const PARTS = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
const offsetAt = ms => { const p = Object.fromEntries(PARTS.formatToParts(new Date(ms)).map(x => [x.type, +x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000; };
const midnightOf = ms => { const local = ms + offsetAt(ms), m = local - (((local % 86400000) + 86400000) % 86400000); return m - offsetAt(m - offsetAt(ms)); };
const sinceMidnight = (feeds, now) => { const from = midnightOf(now); return feeds.filter(f => f.end != null && f.at >= from && f.at <= now); };
function finish(feeds, f, now, suggest) {
  const previous = anchorOf(feeds.slice(0, -1));
  // However long after the previous feed, by feeding time without pauses: under 5 minutes is a top-up, 5 to 10 minutes asks the parents.
  if (suggest && previous && activeMs(f) <= 10 * MIN)
    f.kind = activeMs(f) < 5 * MIN ? "topup" : "pending";
  if (regular(f)) {
    const count = sinceMidnight([...feeds.slice(0, -1), f], now).filter(regular).length;
    const alreadyCelebrated = feeds.some(row => row.celebration?.count === count && row.celebration.at >= midnightOf(now));
    if (count >= 8 && count <= 12 && !alreadyCelebrated) f.celebration = { count, at: now };
  }
}

// A corrected time decides the type again, unless a parent chose it. Only a new type touches the celebration.
function recheck(feeds, f, now) {
  if (f.end == null || f.chosen) return;
  const { kind, celebration, ...fresh } = f;
  finish(feeds, fresh, now, true);
  if ((fresh.kind ?? "regular") === (kind ?? "regular")) return;
  f.kind = fresh.kind;
  f.celebration = fresh.celebration;
}

// Applies one change to d. Returns "bad" for an unknown op, else whether d changed.
export function apply(d, q, now) {
  const feeds = d.feeds, last = feeds.at(-1), before = feeds;
  // Changes to the last feed. Its start stays after the previous feed's start and not in the future;
  // its end stays between its start and now.
  const edit = (ch, again = false) => {
    if (!last) return;
    const prev = feeds.at(-2), f = { ...last, ...ch };
    f.at = Math.min(now, Math.max(prev ? prev.at + MIN : 0, f.at));
    if (f.end != null) f.end = Math.min(now, Math.max(f.at, f.end));
    if (again && (f.at !== last.at || f.end !== last.end)) recheck(feeds, f, now);
    if (f.at !== last.at || f.end !== last.end || f.side !== last.side || f.kind !== last.kind) d.feeds = [...feeds.slice(0, -1), f];
  };
  switch (q.op) {
    case "feed": {
      if (last?.kind === "pending") break;
      if (last && last.end == null && now - (last.t ?? last.at) < DOUBLE_TAP_MS) break; // a double tap on the same feed
      // Done during a pause ends the feed at the pause, so the tap itself can be later than the end.
      const doneAt = Math.max(last?.end ?? 0, d.prevOp === "end" ? d.prevAt : 0);
      // Same side only: a quick switch to the other side is a real feed.
      const side = q.side === "R" ? "R" : "L";
      if (last?.end != null && last.side === side && now >= last.end && now - doneAt < AFTER_DONE_MS) break;
      // Done can also drop the feed (see "end"). Then the feed that it ended is only in `prev`.
      if (d.prevOp === "end" && d.prev?.at(-1)?.side === side && now >= d.prevAt && now - d.prevAt < AFTER_DONE_MS) break;
      const all = [...feeds, { at: now, side, t: now }];
      if (all.length > KEEP) d.history = [...d.history, ...all.slice(0, all.length - KEEP)];
      d.feeds = all.slice(-KEEP);
      break;
    }
    case "end": {
      const ago = q.ago == null ? 0 : num(q.ago, 0, 180);
      if (ago == null || !last || (last.end != null && q.ago == null)) break; // a second "done" tap changes nothing
      // Done during a pause: the feeding stopped when the pause began.
      const f = { ...last, end: Math.max(last.at, Math.min(last.pausedAt ?? now, now - ago * MIN)), pausedAt: undefined };
      // By feeding time, so a start that was moved earlier with the pencil stays. "Ago" is a correction, never a mistake.
      if (last.end == null && q.ago == null && activeMs(f) < MISTAKE_MS) { d.feeds = feeds.slice(0, -1); break; }
      if (last.end == null) finish(feeds, f, now, q.suggest === "1");
      edit(f);
      break;
    }
    case "delete": {
      // By id, so a tap on an old screen never deletes a feed that the parent did not see.
      const rest = feeds.filter(f => String(f.t ?? f.at) !== q.id);
      if (rest.length === feeds.length - 1) d.feeds = rest;
      break;
    }
    case "pause":
      if (last && last.end == null && !last.pausedAt) d.feeds = [...feeds.slice(0, -1), { ...last, pausedAt: now }];
      break;
    case "resume":
      if (last && last.end == null && last.pausedAt)
        d.feeds = [...feeds.slice(0, -1), { ...last, pausedAt: undefined, pauses: [...(last.pauses ?? []), [last.pausedAt, now]] }];
      break;
    case "classify": {
      // A delayed choice from the other phone must never edit a different feed.
      if (!last || last.end == null || String(last.t ?? last.at) !== q.id ||
          (q.from && q.from !== (last.kind ?? "regular")) ||
          (q.kind !== "regular" && q.kind !== "topup") || q.kind === (last.kind ?? "regular")) break;
      if (q.kind === "topup" && !anchorOf(feeds.slice(0, -1))) break;
      const f = { ...last, kind: q.kind, celebration: null, chosen: true };
      finish(feeds, f, now, false);
      d.feeds = [...feeds.slice(0, -1), f];
      break;
    }
    case "start": {
      const ago = num(q.ago, 0, 180);
      if (ago != null) edit({ at: now - ago * MIN });
      break;
    }
    case "nudge": {
      const by = num(q.by, -60, 60), field = q.field === "end" ? "end" : "at";
      if (by && last && last[field] != null) edit({ [field]: last[field] + by * MIN }, q.suggest === "1");
      break;
    }
    case "side":
      if (q.side === "L" || q.side === "R") edit({ side: q.side });
      break;
    case "undo": {
      const had = !!d.prev;
      if (d.prev && now - d.prevAt < UNDO_MS) {
        // Undoing a restore puts the feeds it brought back into history again, so they are never lost.
        const kept = new Set(d.prev.map(f => f.at));
        if (d.prevOp === "restore") d.history = [...d.history, ...feeds.filter(f => !kept.has(f.at))];
        d.feeds = d.prev;
        const back = new Set(d.feeds.map(f => f.at)); // feeds the undone change had moved to history come back out of it
        d.history = d.history.filter(f => !back.has(f.at));
      }
      else if (!d.prev && last && last.t == null && now - last.at < UNDO_MS) d.feeds = feeds.slice(0, -1); // a feed logged before undo kept prev
      d.prev = null; d.prevAt = 0; d.prevOp = null;
      return had || d.feeds !== before;
    }
    case "reset":
      if (feeds.length) { d.history = [...d.history, ...feeds]; d.feeds = []; }
      break;
    case "restore": {
      const byAt = new Map([...d.history, ...feeds].map(f => [f.at, f])); // the live copy of a feed wins
      const all = [...byAt.values()].sort((a, b) => a.at - b.at);
      if (Math.min(all.length, KEEP) <= feeds.length) break; // nothing to bring back
      d.history = all.slice(0, -KEEP);
      d.feeds = all.slice(-KEEP);
      break;
    }
    default:
      return "bad";
  }
  if (d.feeds === before) return false;
  d.prev = before; d.prevAt = now; d.prevOp = q.op;
  return true;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!householdId || req.query.h !== householdId) return res.status(404).json({ error: "not found" });
  try {
    const d = await read();
    const now = Date.now();
    const method = TEST && req.query.test === "1" ? "POST" : req.method;
    if (method === "GET") return res.status(200).json(view(d, now));
    if (method !== "POST") return res.status(405).json({ error: "method" });
    const before = d.feeds, changed = apply(d, req.query, now);
    if (changed === "bad") return res.status(400).json({ error: "op" });
    if (changed) { await write(d); await alert(before, d.feeds, now); }
    return res.status(200).json(view(d, now));
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "server" });
  }
}

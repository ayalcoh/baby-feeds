// Feed history page: GET /api/history?h=<id> -> an HTML page with every feed, by day, newest first.
// Read only. It shows `feeds` and `history` (feeds that left the widget's log), in Israel time.
import { read, householdId, activeMs } from "./feeds.js";

const ZONE = "Asia/Jerusalem";
const MIN = 60 * 1000;
const OPEN_MS = 3 * 60 * MIN; // a feed never ended stops counting as in progress after 3 h, like the widget

const fmt = o => new Intl.DateTimeFormat("en-GB", { timeZone: ZONE, ...o });
const dayKey = fmt({ year: "numeric", month: "2-digit", day: "2-digit" });
const dayName = fmt({ weekday: "long", day: "numeric", month: "long" });
const clock = fmt({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
const mins = ms => Math.max(0, Math.round(ms / MIN));
const span = m => (m >= 60 ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m` : `${m} min`);

// All feeds, oldest first, one per start time (a later copy wins: it has any later edits).
export function allFeeds(d) {
  const byAt = new Map();
  for (const f of [...d.history, ...d.feeds]) if (f && Number.isFinite(f.at)) byAt.set(f.at, f);
  return [...byAt.values()].sort((a, b) => a.at - b.at);
}

export function page(feeds, now) {
  const days = new Map();
  feeds.forEach((f, i) => {
    const k = dayKey.format(f.at);
    if (!days.has(k)) days.set(k, []);
    days.get(k).push({ ...f, gap: i ? f.at - feeds[i - 1].at : null });
  });
  const today = dayKey.format(now), yesterday = dayKey.format(now - 24 * 60 * MIN);
  const sections = [...days.entries()].reverse().map(([k, list]) => {
    const total = list.reduce((s, f) => s + (f.end != null ? mins(activeMs(f)) : 0), 0);
    const title = k === today ? "Today" : k === yesterday ? "Yesterday" : dayName.format(list[0].at);
    const rows = [...list].reverse().map(f => {
      const live = f.end == null && now - f.at < OPEN_MS;
      const len = f.end != null ? span(mins(activeMs(f))) : live ? f.pausedAt ? "paused" : "feeding now" : "no end time";
      return `<li><span class="t">${clock.format(f.at)}${f.end != null ? `–${clock.format(f.end)}` : ""}</span>` +
        `<span class="s ${f.side === "R" ? "r" : "l"}">${f.side === "R" ? "Right" : "Left"}</span>` +
        `<span class="d${live ? " live" : ""}">${len}</span>` +
        `<span class="g">${f.kind === "topup" ? "Top-up · " : f.kind === "pending" ? "Unclassified · " : ""}${f.gap != null ? `${span(mins(f.gap))} since the feed before` : ""}</span></li>`;
    }).join("");
    return `<section><h2>${title}<small>${list.length} session${list.length === 1 ? "" : "s"}${total ? ` · ${span(total)} feeding` : ""}</small></h2><ul>${rows}</ul></section>`;
  }).join("");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<meta name="robots" content="noindex"><meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Feeds"><meta name="theme-color" content="#0B1640">
<title>Feed history</title><style>
:root{--ink:#fff;--muted:#A9B6E0;--gold:#F2C14E;--line:rgba(255,255,255,.08)}
*{box-sizing:border-box}body{margin:0;font:16px/1.4 ui-rounded,-apple-system,system-ui,sans-serif;color:var(--ink);
background:linear-gradient(#0B1640,#172867) fixed;padding:max(16px,env(safe-area-inset-top)) 16px 40px}
h1{font-size:28px;margin:8px 0 4px}p.sub{color:var(--muted);margin:0 0 20px;font-size:14px}
section{background:rgba(255,255,255,.06);border-radius:18px;padding:14px 16px;margin-bottom:14px}
h2{font-size:18px;margin:0 0 8px;display:flex;justify-content:space-between;align-items:baseline;gap:8px}
h2 small{color:var(--muted);font-weight:500;font-size:13px}ul{list-style:none;margin:0;padding:0}
li{display:grid;grid-template-columns:1fr auto auto;grid-template-rows:auto auto;column-gap:12px;padding:9px 0;border-top:1px solid var(--line)}
li:first-child{border-top:0}.t{font-variant-numeric:tabular-nums;font-weight:600}
.s{font-size:13px;font-weight:600;padding:2px 9px;border-radius:99px;align-self:center}.l{background:rgba(242,193,78,.18);color:var(--gold)}
.r{background:rgba(255,255,255,.14)}.d{color:var(--muted);font-size:14px;align-self:center;text-align:right;min-width:62px}
.live{color:var(--gold)}.g{grid-column:1/-1;color:var(--muted);font-size:12px}.empty{color:var(--muted);text-align:center;margin-top:40px}
</style></head><body><h1>Feed history</h1><p class="sub">${feeds.length} sessions logged, Israel time</p>
${sections || `<p class="empty">No feeds yet.</p>`}</body></html>`;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!householdId || req.query.h !== householdId) return res.status(404).json({ error: "not found" });
  if (req.method !== "GET") return res.status(405).json({ error: "method" });
  try {
    const d = await read();
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    return res.status(200).send(page(allFeeds(d), Date.now()));
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "server" });
  }
}

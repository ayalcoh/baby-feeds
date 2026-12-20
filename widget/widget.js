// Baby feeding clock: when the baby last fed, which side, and when the next feed is due.
const INTERVAL = 3 * 3600000;   // time from the start of one feed to the start of the next
const UNDO = 15 * 60000;
// Your household ID goes here. It is the only key to your log, so it is kept out of the repo.
const HOUSEHOLD = "PASTE_HOUSEHOLD_ID";
const API = "https://baby-feeds-opal.vercel.app/api/feeds?h=" + HOUSEHOLD;
const undoEnd = s => Math.max((s.feeds ?? []).at(-1)?.at ?? 0, s.clearedAt ?? 0) + UNDO;        // a logged feed can be undone for 15 minutes
const KEEP = 120;               // feeds kept in the log
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const DAY = 86400000;
const dayAt = (year, month, day) => Date.UTC(year, month - 1, day) / DAY;
const FORMATS = new Map(), formatOf = (locale, options) => { const key = locale + JSON.stringify(options); if (!FORMATS.has(key)) FORMATS.set(key, new Intl.DateTimeFormat(locale, options)); return FORMATS.get(key); };
const dayOf = (when, zone) => {
  if (typeof when === "string" && /^\d{4}-\d{2}-\d{2}([T ][\d:.]+)?$/.test(when)) return dayAt(+when.slice(0, 4), +when.slice(5, 7), +when.slice(8, 10));
  if (typeof when === "number" && Math.abs(when) < 1e7) return when;
  const date = new Date(typeof when === "number" && when >= 1e9 && when < 4e9 ? when * 1000 : when ?? NaN), p = {};
  if (isNaN(date)) return NaN;
  for (const { type, value } of formatOf("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(date)) p[type] = +value;
  return dayAt(p.year, p.month, p.day);
};
const sayDay = (day, locale, options = { weekday: "short", month: "short", day: "numeric" }) => formatOf(locale, { ...options, timeZone: "UTC" }).format(new Date(day * DAY));
const midnights = (now, n = 3) => Array.from({ length: n }, (_, i) => { const d = new Date(now); return { at: new Date(d.getFullYear(), d.getMonth(), d.getDate() + i + 1).getTime() + 1000, state: {} }; });
const system = ({ ground = { light: "#FFFFFF", dark: "#1F1F1F" }, well = { light: "#F4F4F4", dark: "#2C2C2C" }, ink = { light: "#1A1A1A", dark: "#EFEFEF" }, gray = { light: "#1A1A1AB3", dark: "#EFEFEFB3" }, accent = ink, muted = { light: "#1A1A1A9E", dark: "#EFEFEF8C" } } = {}) => {
  const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: ink, lineLimit: 1, ...o }), pill = (label, color, { icon, font = 15, ...o }) => HStack({ spacing: 6, clip: "capsule", ...o }, icon ? Icon(icon, { font: 17, weight: "semibold", color }) : null, t(label, font, "semibold", { color, padding: { trailing: icon ? 4 : 0 } }));
  return { ground, well, ink, gray, accent, muted, t, pill, second: (s, font = 15, o = {}) => t(s, font, "regular", { color: gray, ...o }),
    main: (label, action, args, o = {}) => Button({ action, args }, pill(label, ground, { height: 40, padding: { horizontal: 16 }, background: ink, ...o })),
    quiet: (label, action, args, o = {}) => Button({ action, args }, pill(label, ink, { height: 32, padding: { horizontal: 12 }, border: { color: { color: ink, opacity: 0.2 }, width: 1 }, ...o })),
    root: { containerBackground: { linear: [ground, ground] }, tint: accent, color: ink, lineGap: 3, padding: 4, ...FULL } }; };
const S = system({ ground: { light: "#2046B4", dark: "#132D77" }, well: { light: "#173796", dark: "#0B1F5B" }, ink: { light: "#FFFFFF", dark: "#FFFFFF" }, gray: { light: "#FFFFFFC7", dark: "#FFFFFFB8" }, accent: { light: "#F6DA6F", dark: "#F6DA6F" }, muted: { light: "#FFFFFFBF", dark: "#FFFFFF9E" } });
const { t, second, main, quiet, pill, root, ink: INK, accent: GOLD } = S;
const LEFT = { maxWidth: "infinity", frameAlign: "leading", textAlign: "leading" };
const SIDE = { L: "Left", R: "Right" };

const info = ctx => {
  const feeds = ctx.state.feeds ?? [], last = feeds.at(-1) ?? null, now = ctx.now;
  const clock = ms => formatOf(ctx.locale, { hour: "numeric", minute: "2-digit", hour12: ctx.units.hours === 12, timeZone: ctx.timeZone }).format(new Date(ms));
  const nextAt = last ? last.at + INTERVAL : null, due = last && now >= nextAt;
  const nextSide = last ? (last.side === "L" ? "R" : "L") : "L";
  const today = dayOf(now, ctx.timeZone), todayCount = feeds.filter(f => dayOf(f.at, ctx.timeZone) === today).length;
  const canUndo = undoEnd(ctx.state) > now;
  const frac = last ? Math.min(1, Math.max(0, (now - last.at) / INTERVAL)) : 0;
  const hero = !last ? "—" : due ? "Now" : clock(nextAt);
  const lastLine = last ? SIDE[last.side] + " at " + clock(last.at) : "No feeds yet";
  const msg = last ? "Baby feed " + (due ? "is due now" : "due at " + clock(nextAt)) + ". Last fed " + clock(last.at) + " (" + SIDE[last.side] + "). Next side: " + SIDE[nextSide] + "." : "Time to feed the baby.";
  const wa = "https://wa.me/?text=" + encodeURIComponent(msg);
  return { now, feeds, last, nextAt, due, nextSide, todayCount, canUndo, frac, hero, lastLine, clock, wa, today };
};
const dur = ms => { const m = Math.round(ms / 60000), h = Math.floor(m / 60); return h ? h + "h " + String(m % 60).padStart(2, "0") + "m" : m + "m"; };

// The moon ring: fills in gold as the time to the next feed runs out.
const ring = (d, lw, i, font) => ZStack({ width: d, height: d },
  Circle({ stroke: { color: INK, opacity: 0.18 }, lineWidth: lw }),
  Circle({ trim: [0, Math.max(0.01, i.frac)], stroke: GOLD, lineWidth: lw, lineCap: "round", rotation: -90, hidden: !i.last }),
  VStack({ spacing: 4 },
    Icon("moon", { font: 28, style: "fill", color: GOLD, label: i.due ? "Feed due" : "Since last feed" }),
    !i.last ? t("—", font, "bold") : i.now - i.last.at >= 10 * 3600000 ? t("10h+", font, "bold")
      : Text({ date: i.last.at, style: "timer" }, { font, weight: "bold", monospacedDigit: true, color: INK, textAlign: "center", lineLimit: 1, minScale: 0.8, width: d - 2 * lw - 4 })));

const wifeLink = (i, wide) => Link(i.wa, wide
  ? pill("Message", INK, { icon: "chat", height: 40, fixedSize: true, padding: { horizontal: 14 }, border: { color: { color: INK, opacity: 0.2 }, width: 1 } })
  : Icon("chat", { label: "Message wife", font: 17, color: INK, width: 36, height: 32, border: { color: { color: INK, opacity: 0.2 }, width: 1 }, cornerRadius: 16 }));

// Clears the log. Undo brings it back for 15 minutes.
const resetBtn = (i, size) => Button({ action: "reset", hidden: !i.feeds.length },
  Icon("arrow-counter-clockwise", { label: "Reset log", font: 17, color: INK, width: size, height: size, border: { color: { color: INK, opacity: 0.2 }, width: 1 }, cornerRadius: size / 2 }));

const buttons = (i, h, wide) => i.canUndo
  ? HStack({ spacing: 8, maxWidth: "infinity" }, quiet("Undo", "undo", {}, { icon: "arrow-bend-up-left", height: h, maxWidth: "infinity" }), wifeLink(i, wide))
  : HStack({ spacing: 8, maxWidth: "infinity" }, ["L", "R"].map(s => (s === i.nextSide ? main : quiet)(SIDE[s], "feed", { side: s }, { height: h, maxWidth: "infinity", padding: { horizontal: wide ? 12 : 8 } })), wide ? wifeLink(i, wide) : resetBtn(i, h));

const head = (i, heroFont, line2) => VStack({ align: "leading", spacing: 2, ...LEFT },
  second(i.due ? "Feed due" : "Next feed", 15),
  t(i.hero, heroFont, "bold", { color: i.due ? GOLD : INK, accentable: true, contentTransition: "numericText", minScale: 0.8 }),
  VStack({ align: "leading", spacing: 8, padding: { top: 4 } }, second(i.last ? "Fed " + SIDE[i.last.side].toLowerCase() + " " + i.clock(i.last.at) : "No feeds yet", line2), heroFont > 28 ? second(i.last ? SIDE[i.nextSide] + " side next" : "Sides alternate", line2) : null));

const rowsList = (ctx, i, avail) => {
  if (!i.feeds.length) return VStack({ spacing: 8, ...FULL }, Icon("moon-stars", { font: 28, style: "duotone", color: INK, fill: GOLD }), second("Every 3 hours, sides alternate", 15, { textAlign: "center" }));
  const n = Math.max(1, Math.min(12, Math.floor((avail - 32) / 32))), h = (avail - 32) / n;
  const list = [...i.feeds].reverse().slice(0, 40);
  const row = (f, k) => { const prev = list[k + 1]; return HStack({ spacing: 8, height: h, maxWidth: "infinity" },
    t(i.clock(f.at), 15, "semibold", { width: 86, frameAlign: "leading" }),
    second(SIDE[f.side], 15, LEFT),
    t(prev ? dur(f.at - prev.at) + " gap" : "", 13, "regular", { color: S.muted, fixedSize: true })); };
  return List({ id: "feeds", spacing: 0 },
    Header({ height: 32, spacing: 8 }, t(i.todayCount ? "Today: " + i.todayCount + (i.todayCount === 1 ? " feed" : " feeds") : "No feeds today yet", 17, "semibold", { ...LEFT, minScale: 0.8 }), resetBtn(i, 32)),
    list.map(row));
};

const week = (ctx, i, w) => {
  const days = Array.from({ length: 7 }, (_, k) => i.today - 6 + k), counts = days.map(d => i.feeds.filter(f => dayOf(f.at, ctx.timeZone) === d).length);
  const max = Math.max(8, ...counts), bw = 14, bh = 52;
  return VStack({ align: "leading", spacing: 8, maxWidth: "infinity" }, second("Feeds per day", 15),
    HStack({ spacing: 0, maxWidth: "infinity" }, days.map((d, k) => VStack({ spacing: 4, maxWidth: "infinity" },
      t(String(counts[k]), 13, "semibold", { color: counts[k] ? INK : S.muted }),
      ZStack({ align: "bottom", width: bw, height: bh }, Capsule({ fill: counts[k] ? GOLD : { color: INK, opacity: 0.25 }, width: bw, height: Math.max(bw, counts[k] / max * bh) })),
      t(sayDay(d, ctx.locale, { weekday: "narrow" }), 13, "regular", { color: k === 6 ? INK : S.muted })))));
};

// The shared log on our own server: both phones read and write the same feeds.
// The server stamps each feed with its own clock and keeps the 15-minute undo window.
async function sync(ctx, op, args = "") {
  const r = await fetch(API + (op ? "&op=" + op + args : ""), op ? { method: "POST" } : {});
  if (!r.ok) throw new Error("HTTP " + r.status + " for feeds: " + (await r.text()).slice(0, 200));
  const d = await r.json();
  if (!Array.isArray(d?.feeds)) { if (op) return; throw new Error("bad reply for feeds"); }
  ctx.state.feeds = d.feeds.slice(-KEEP);
  ctx.state.clearedAt = d.clearedAt || 0;
  if (!ctx.state.clearedAt) ctx.state.cleared = null;
}

widget = {
  layout: 2,
  initialState: { feeds: [], clearedAt: 0, cleared: null },
  refreshMinutes: 15,
  async load(ctx) { await sync(ctx); },
  actions: {
    // Each action changes the screen at once, then the server's answer (the shared truth) replaces it.
    async feed(ctx, a) {
      const s = ctx.state, last = (s.feeds ?? []).at(-1);
      const side = a?.side === "R" || a?.side === "L" ? a.side : last ? (last.side === "L" ? "R" : "L") : "L";
      if (!(last && ctx.now - last.at < 60000)) s.feeds = [...(s.feeds ?? []), { at: ctx.now, side }].slice(-KEEP);
      s.clearedAt = 0;
      await sync(ctx, "feed", "&side=" + side);
    },
    async reset(ctx) {
      const s = ctx.state;
      if (s.feeds?.length) { s.cleared = s.feeds; s.feeds = []; s.clearedAt = ctx.now; }
      await sync(ctx, "reset");
    },
    async undo(ctx) {
      const s = ctx.state, last = (s.feeds ?? []).at(-1);
      if (s.clearedAt && ctx.now - s.clearedAt < UNDO && s.cleared?.length) s.feeds = s.cleared;
      else if (last && ctx.now - last.at < UNDO) s.feeds = s.feeds.slice(0, -1);
      s.cleared = null; s.clearedAt = 0;
      await sync(ctx, "undo");
    },
    async refresh(ctx) { await sync(ctx); },
  },
  timeline(ctx) {
    const last = (ctx.state.feeds ?? []).at(-1), out = [];
    if (last) for (let at = ctx.now + 15 * 60000; at <= last.at + INTERVAL + 15 * 60000 && out.length < 24; at += 15 * 60000) out.push({ at, state: {} });
    if (last && last.at + INTERVAL > ctx.now) out.push({ at: last.at + INTERVAL + 1000, state: {} });
    if (undoEnd(ctx.state) > ctx.now) out.push({ at: undoEnd(ctx.state) + 1000, state: {} });
    return [...out, ...midnights(ctx.now, 2)].sort((a, b) => a.at - b.at);
  },
  relevantNow(ctx) { const last = (ctx.state.feeds ?? []).at(-1); return !!last && ctx.now >= last.at + INTERVAL - 15 * 60000 && ctx.now <= last.at + INTERVAL + 3600000; },
  render(ctx) {
    const i = info(ctx), f = ctx.family, W = ctx.width, H = ctx.height, base = { ...root, design: "rounded", align: "leading", spacing: 0 };
    if (f === "small") return VStack(base,
      second(i.due || !i.last ? (i.due ? "Feed due" : "Next feed") : "Next feed" + (/[AP]M$/i.test(i.hero) ? " · " + i.hero.slice(-2) : ""), 15), t(i.hero.replace(/\s?[AP]M$/i, ""), 28, "bold", { color: i.due ? GOLD : INK, accentable: true, contentTransition: "numericText" }),
      second(i.last ? "Fed " + i.clock(i.last.at) : "No feeds yet", 15, { minScale: 0.85 }), Spacer({ minLength: 0 }),
      i.canUndo ? quiet("Undo", "undo", {}, { icon: "arrow-bend-up-left", height: 36, maxWidth: "infinity", margin: { horizontal: -4 } })
        : HStack({ spacing: 8, maxWidth: "infinity", margin: { horizontal: -4 } }, main(SIDE[i.nextSide], "feed", { side: i.nextSide }, { height: 36, maxWidth: "infinity", padding: { horizontal: 8 } }), resetBtn(i, 36)));
    if (f === "medium") return HStack({ ...base, spacing: 16 }, ring(120, 10, i, 17),
      ZStack({ align: "topTrailing", ...FULL }, VStack({ align: "leading", spacing: 0, ...FULL }, head(i, 28, 15), Spacer({ minLength: 4 }), buttons(i, 32, false)), i.canUndo ? null : wifeLink(i, false)));
    const top = (d, heroFont) => HStack({ spacing: 16, height: d, maxWidth: "infinity" }, ring(d, d < 110 ? 8 : 10, i, d < 110 ? 17 : 20), head(i, heroFont, 15));
    if (f === "extraWide") { const cw = (W - 40 - 32) / 2; return HStack({ ...base, spacing: 32, align: "top" },
      VStack({ spacing: 0, width: cw, maxHeight: "infinity" }, top(124, 34), Spacer({ minLength: 12 }), week(ctx, i, cw), Spacer({ minLength: 12 }), buttons(i, 40, true)),
      VStack({ spacing: 0, width: cw, maxHeight: "infinity" }, rowsList(ctx, i, H - 40))); }
    const xl = f === "extraLarge", T = xl ? 124 : 96, gap = xl ? 16 : 8, used = T + gap + 40 + gap + (xl ? 104 + 16 : 0);
    return VStack({ ...base, spacing: 0 }, top(T, xl ? 34 : 28), Spacer({ minLength: gap }), buttons(i, 40, true), Spacer({ minLength: gap }),
      xl ? week(ctx, i, W - 40) : null, xl ? Spacer({ minLength: 16 }) : null, rowsList(ctx, i, H - 40 - used));
  },
  extraWide: ctx => widget.render(ctx),
  lockScreen: {
    circular: ctx => { const i = info(ctx); return i.last && !i.due
      ? Gauge({ value: i.frac, min: 0, max: 1, valueLabel: i.clock(i.nextAt).replace(/\s?[AP]M$/i, ""), label: Icon("baby", { label: "Next feed" }), style: "circularCapacity" })
      : VStack({ spacing: 0 }, Icon("baby", { font: 20, label: "Feed" }), Text(i.last ? "Now" : "—", { font: 15, weight: "semibold", lineLimit: 1, minScale: 0.6 })); },
    rectangular: ctx => { const i = info(ctx); return VStack({ align: "leading", spacing: 0, maxWidth: "infinity", frameAlign: "leading" },
      Text(i.due ? "Feed due now" : "Next feed", { font: 15, weight: "semibold", lineLimit: 1 }),
      Text(i.last ? (i.due ? "" : i.clock(i.nextAt) + " · ") + SIDE[i.nextSide] + " side" : "No feeds yet", { font: 15, lineLimit: 1, minScale: 0.6 }),
      i.last ? Progress({ timerInterval: [i.last.at, i.nextAt] }) : null); },
    inline: ctx => { const i = info(ctx); return Text(!i.last ? "No feeds yet" : i.due ? "Feed due now" : "Feed at " + i.clock(i.nextAt)); },
  },
  control: ctx => { const i = info(ctx); return { title: "Log a feed", value: i.last ? "Next " + i.clock(i.nextAt) : "No feeds yet", icon: "baby", action: "feed", args: { side: i.nextSide } }; },
};

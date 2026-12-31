// Baby feeding clock, on demand: how many feeds today, how long since the last one, and which side is next.
// By day a feed is on demand, with a gentle reminder after 4 hours. At night a feed is a must every 4 hours.
// Each feed has a side, a start and an end. A tap stamps the time; the fix view (the pencil) moves a time that was tapped late.
const INTERVAL = 4 * 3600000;   // from the start of one feed: a reminder by day, a must at night
const OPEN = 3 * 3600000;       // a feed that was never ended stops counting as in progress
const GOAL = 8, FULL_DAY = 12;  // feeds in a day: the ring has 12 parts, the first 8 stand out
const MIN = 60000;
const FIX_OPEN = 3 * MIN;       // the fix view closes by itself 3 minutes after the last tap in it
const KEEP = 120;               // feeds kept in the log
const FULL = { maxWidth: "infinity", maxHeight: "infinity" };
const DAY = 86400000;
const EN = "en-US";
const dayAt = (year, month, day) => Date.UTC(year, month - 1, day) / DAY;
const FORMATS = new Map(), formatOf = (locale, options) => { const key = locale + JSON.stringify(options); if (!FORMATS.has(key)) FORMATS.set(key, new Intl.DateTimeFormat(locale, options)); return FORMATS.get(key); };
const dayOf = (when, zone) => {
  const date = new Date(when ?? NaN), p = {};
  if (isNaN(date)) return NaN;
  for (const { type, value } of formatOf("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(date)) p[type] = +value;
  return dayAt(p.year, p.month, p.day);
};
const sayDay = (day, options) => formatOf(EN, { ...options, timeZone: "UTC" }).format(new Date(day * DAY));
const system = ({ ground, ink, gray, accent = ink, muted }) => {
  const t = (s, font, weight, o = {}) => Text(String(s), { font, weight, color: ink, lineLimit: 1, ...o }), pill = (label, color, { icon, font = 15, ...o }) => HStack({ spacing: 6, clip: "capsule", ...o }, icon ? Icon(icon, { font: 17, weight: "semibold", color }) : null, t(label, font, "semibold", { color, padding: { trailing: icon ? 4 : 0 } }));
  return { ground, ink, gray, accent, muted, t, pill, second: (s, font = 15, o = {}) => t(s, font, "regular", { color: gray, ...o }),
    main: (label, action, args, o = {}) => Button({ action, args }, pill(label, ground, { height: 40, padding: { horizontal: 16 }, background: ink, ...o })),
    quiet: (label, action, args, o = {}) => Button({ action, args }, pill(label, ink, { height: 32, padding: { horizontal: 12 }, background: { color: ink, opacity: 0.14 }, ...o })),
    root: { containerBackground: { linear: [ground, ground] }, tint: accent, color: ink, lineGap: 3, padding: 4, ...FULL } }; };
// The look follows the state: blue by day, near-black with dim amber at night, amber when 4 hours have passed by day, dim red when a night feed is due.
const both = c => ({ light: c, dark: c });
const lookOf = (ground, ink, accent) => system({ ground: both(ground), ink: both(ink), gray: both(ink + "D0"), accent: both(accent), muted: both(ink + "C4") });
const LOOKS = { day: lookOf("#1F45B0", "#FFFFFF", "#F6DA6F"), offer: lookOf("#7A4A0C", "#FFFFFF", "#FFD27A"),
  night: lookOf("#14110F", "#D8B48C", "#D98E4A"), dueNight: lookOf("#2C100C", "#E0B08C", "#EE9A62") };
let S, t, second, main, quiet, pill, root, INK, GOLD, SOFT; // SOFT: quiet controls are a soft chip with no outline
const wear = name => { S = LOOKS[name]; ({ t, second, main, quiet, pill, root, ink: INK, accent: GOLD } = S); SOFT = { color: INK, opacity: 0.14 }; };
wear("day");
const LEFT = { maxWidth: "infinity", frameAlign: "leading", textAlign: "leading" };

// The ground follows the rules: night is 22:00 to 8:00 in the family's time zone, as in lib/alert.js. The evening is a darker blue.
const SKIES = { offer: ["#6E420A", "#7F4E10"], dueNight: ["#240C0A", "#36130E"], night: ["#05070F", "#0B1020"], day: ["#1F45B0", "#2852C2"], dusk: ["#192E85", "#1E3478"] };
const hourOf = (ms, zone) => +formatOf("en-US", { hour: "numeric", hourCycle: "h23", timeZone: zone }).format(new Date(ms));
const skyOf = h => h < 8 || h >= 22 ? "night" : h < 17 ? "day" : "dusk";
const isNight = ms => skyOf(hourOf(ms, TZ)) === "night";
// Puts the look on and gives the ground.
const dress = (i, ctx) => { const hour = skyOf(hourOf(ctx.now, TZ)), night = hour === "night", due = i.due && !i.feeding;
  wear(due ? night ? "dueNight" : "offer" : night ? "night" : "day");
  const [a, b] = SKIES[due ? night ? "dueNight" : "offer" : hour]; return { linear: [a, b], from: "top", to: "bottom" }; };
// The times in the next day when the sky changes, for the timeline.
const skyChanges = ctx => { const out = [], start = Math.ceil(ctx.now / 3600000) * 3600000;
  for (let k = 0; k <= 24; k++) { const at = start + k * 3600000 + 1000; if (skyOf(hourOf(at, TZ)) !== skyOf(hourOf(at - 3600000, TZ))) out.push({ at, state: {} }); }
  return out; };
// Changes whenever a feed starts, ends or is undone, so the icon bounces once.
const beat = i => i.feeds.length + ":" + (i.last?.end ?? 0) + ":" + (i.paused ? 1 : 0) + ":" + (i.due ? 1 : 0);
const SIDE = { L: "Left", R: "Right" };
// The message to send stays in Hebrew.
const SIDE_HE = { L: "שמאל", R: "ימין" };
const other = side => side === "L" ? "R" : "L";
const dur = ms => { const m = Math.max(0, Math.round(ms / MIN)), h = Math.floor(m / 60); return h ? h + ":" + String(m % 60).padStart(2, "0") + " h" : m + " min"; };
const durHe = ms => { const m = Math.max(0, Math.round(ms / MIN)), h = Math.floor(m / 60); return h ? h + ":" + String(m % 60).padStart(2, "0") + " ש׳" : m + " דק׳"; };

// Keep these rules identical on the server and in the standalone widget.
const regular = f => f.kind !== "topup" && f.kind !== "pending";
// Feeding time leaves the pauses out. `pauses`: [from, to] pairs; `pausedAt`: a pause that still runs.
const pausedMs = (f, until) => [...(f.pauses ?? []), ...(f.pausedAt ? [[f.pausedAt, until]] : [])]
  .reduce((sum, [from, to]) => sum + Math.max(0, Math.min(to, until) - Math.max(from, f.at)), 0);
const activeMs = (f, until = f.end) => Math.max(0, until - f.at - pausedMs(f, until));
const anchorOf = feeds => [...feeds].reverse().find(regular);
// "Today" runs midnight to midnight in the family's time zone. The server runs in UTC, so the zone is fixed here, not taken from a phone.
const TZ = "Asia/Jerusalem";
const PARTS = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", second: "numeric" });
const offsetAt = ms => { const p = Object.fromEntries(PARTS.formatToParts(new Date(ms)).map(x => [x.type, +x.value]));
  return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute, p.second) - Math.floor(ms / 1000) * 1000; };
const midnightOf = ms => { const local = ms + offsetAt(ms), m = local - (((local % 86400000) + 86400000) % 86400000); return m - offsetAt(m - offsetAt(ms)); };
const sinceMidnight = (feeds, now) => { const from = midnightOf(now); return feeds.filter(f => f.end != null && f.at >= from && f.at <= now); };
const cheers = ["Great job, team!", "Amazing work!", "Double digits!", "So much love!", "Super parents!"];
const icons = ["confetti", "heart", "star", "heart", "trophy"];
const info = ctx => {
  const s = ctx.state, feeds = s.feeds ?? [], last = feeds.at(-1) ?? null, now = ctx.now;
  // Times without AM/PM: the log only spans a few hours, and rows stay short.
  const clock = ms => formatOf(EN, { hour: ctx.units?.hours === 12 ? "numeric" : "2-digit", minute: "2-digit", hourCycle: ctx.units?.hours === 12 ? "h12" : "h23", timeZone: ctx.timeZone }).formatToParts(new Date(ms)).filter(p => p.type !== "dayPeriod").map(p => p.value).join("").trim();
  const span = f => clock(f.at) + (f.end != null ? "–" + clock(f.end) : "");
  const feeding = !!last && last.end == null && now - last.at < OPEN;
  const paused = feeding && !!last.pausedAt;
  const anchor = anchorOf(feeds) ?? last;
  // While feeding the timer shows feeding time: it starts later by the length of the pauses, and stands still in one.
  const timerFrom = feeding ? last.at + pausedMs(last, now) : anchor?.at;
  const nextAt = anchor ? anchor.at + INTERVAL : null, due = !!anchor && now >= nextAt;
  // `night`: the night rule holds now. `must`: the 4 hours end at night, so that time is a target, also when it is still evening.
  const night = isNight(now), must = !!anchor && isNight(due ? now : nextAt);
  const sessions = sinceMidnight(feeds, now), count = sessions.filter(regular).length;
  const topups = sessions.filter(f => f.kind === "topup").length;
  const event = last?.celebration;
  // Stays until the next session starts, the next feed is due or the day ends, so both phones get to show it.
  const cheering = event && event.count === count && !due;
  const feedsToday = count + (count === 1 ? " feed" : " feeds") + " today";
  // From medium up the count line names today's top-ups, and then drops "today" to stay short.
  const withTopups = topups ? count + (count === 1 ? " feed" : " feeds") + " · " + topups + (topups === 1 ? " top-up" : " top-ups") : feedsToday;
  const nextSide = last ? other(last.side) : "L";
  const today = dayOf(now, TZ);
  const canUndo = (s.undoUntil ?? 0) > now;
  const hero = !last ? "—" : due ? "Now" : clock(nextAt);
  const next = (due ? must ? "הבאה: עכשיו" : "עברו 4 שעות, אולי כדאי להציע" : "הבאה: " + (must ? "עד " + clock(nextAt) : "לפי דרישה")) + ", צד " + SIDE_HE[nextSide];
  const msg = !last ? "🍼 עוד לא נרשמו הנקות"
    : feeding ? (paused ? "🍼 הפסקה בהנקה: צד " : "🍼 מניקה עכשיו: צד ") + SIDE_HE[last.side] + ", מ-" + clock(last.at) + "\n" + next
    : "🍼 עדכון הנקה\nאחרונה: " + (last.kind === "topup" ? "השלמה, " : "") + "צד " + SIDE_HE[last.side] + ", " + span(last) + (last.end != null ? " (" + durHe(activeMs(last)) + ")" : "") + "\n" + next;
  const age = s.loadedAt ? "↻ " + Math.max(0, Math.floor((now - s.loadedAt) / MIN)) + "m ago" : "Load";
  return { age, byTap: s.byTap, retry: s.tapUntil > now, zone: ctx.timeZone, now, feeds, last, nextAt, due, nextSide, feeding, paused, timerFrom, anchor, count, feedsToday, withTopups, cheering, canUndo, canFix: true, night, must, hero, clock, span, today, wa: "https://wa.me/?text=" + encodeURIComponent(msg) };
};

// A live timer cannot stand still, so a pause shows the same time as plain text.
const still = ms => { const s = Math.floor(ms / 1000), h = Math.floor(s / 3600), two = n => String(n).padStart(2, "0"); return (h ? h + ":" + two(Math.floor(s / 60) % 60) : Math.floor(s / 60)) + ":" + two(s % 60); };
const timer = (i, o) => { const look = { weight: "bold", monospacedDigit: true, color: INK, lineLimit: 1, minScale: 0.8, ...o };
  return i.paused ? Text(still(activeMs(i.last, i.now)), { ...look, opacity: 0.7 }) : Text({ date: i.timerFrom, style: "timer" }, look); };

// The ring: one part for each feed today. The first 8 stand out, since a day needs 8 to 12.
// Inside: how many, and the time since the last feed started. While feeding: the feeding time.
// A tap on the ring loads the shared log at once, so a change from the other phone shows without waiting for iOS.
const part = (k, lw, i) => Circle({ trim: [(k * 30 + 7) / 360, (k * 30 + 23) / 360], lineWidth: lw, lineCap: "round", rotation: -90,
  stroke: k < i.count ? GOLD : { color: INK, opacity: k < GOAL ? 0.42 : 0.16 } });
const since = (i, o) => !i.last ? t("—", o.font, "bold") : i.now - i.anchor.at >= 10 * 3600000 ? t("10+ h", o.font, "bold") : timer(i, o);
const ring = (d, lw, i, font) => { const time = { font, textAlign: "center", width: d - 2 * lw - 4 };
  return Button({ action: "refresh", label: "Refresh feeding log" }, ZStack({ width: d, height: d },
    Array.from({ length: FULL_DAY }, (_, k) => part(k, lw, i)),
    i.feeding ? VStack({ spacing: 4 },
      Icon(i.paused ? "pause" : "drop", { font: 26, style: "fill", color: GOLD, label: i.paused ? "Paused" : "Feeding", effect: { value: beat(i) }, contentTransition: "interpolate" }), timer(i, time))
      : VStack({ spacing: 0 }, t(i.count, d < 110 ? 28 : 40, "bold", { color: GOLD, accentable: true, monospacedDigit: true, contentTransition: "numericText" }), since(i, time)))); };

// Message: opens WhatsApp with the update, ready to send.
const wifeLink = (i, size, soft) => Link(i.wa, Icon("chat", { label: "Message my wife", font: 17, color: INK, width: size, height: size, ...(soft ? { background: SOFT, cornerRadius: size / 2 } : {}) }));

const round = (icon, label, action, size, hidden, args) => Button({ action, args, hidden },
  Icon(icon, { label, font: 17, color: INK, width: size, height: size, background: SOFT, cornerRadius: size / 2 }));
// Asks first (see askDelete and askReset in render): the last feed, or all. Undo brings either back for 15 minutes, until the next change.
const resetBtn = (i, size) => round("trash", "Delete", "reset", size, !i.feeds.length);
// Opens the fix view: time fixes, undo and reset live there, so the main view stays quiet.
const fixBtn = size => round("pencil-simple", "Fix times, undo or delete", "fix", size, false);
const closeBtn = size => Button({ action: "close" }, Icon("check", { label: "Close", font: 17, weight: "bold", color: S.ground, width: size, height: size, background: INK, cornerRadius: size / 2 }));
const undoBtn = (i, size) => round("arrow-bend-up-left", "Undo", "undo", size, !i.canUndo);
const historyBtn = size => round("clock-counter-clockwise", "Feed history", "history", size, false);
// Small's fix row: take back the last change, clear the log, close. Undo and Reset keep separate slots even when the undo window expires.
const tools = (i, size) => HStack({ spacing: 4, maxWidth: "infinity" }, HStack({ width: size }, undoBtn(i, size)), resetBtn(i, size), Spacer({ minLength: 0 }), closeBtn(size));

// Pause and Resume share one place. In a pause Resume is the strong button, and Done stays where it was.
const pauseBtn = (i, h, o = {}) => (i.paused ? main : quiet)(i.paused ? "Resume" : "Pause", i.paused ? "resume" : "pause", {}, { height: h, maxWidth: "infinity", padding: { horizontal: 8 }, ...o });
const doneBtn = (i, h, o = {}) => (i.paused ? quiet : main)("Done", "end", {}, { height: h, maxWidth: "infinity", padding: { horizontal: 8 }, ...o });

// Between feeds: a side starts a feed, the next side filled. While feeding: "Done" ends it, beside pause or resume.
const buttons = (i, h, wide, fixOn) => HStack({ spacing: 8, maxWidth: "infinity" },
  // Pause has a fixed width that also holds "Resume". Done takes all the rest, so it is always the larger one.
  i.feeding ? [doneBtn(i, h), pauseBtn(i, h, wide ? { width: 82, maxWidth: undefined } : { font: 13, width: 68, maxWidth: undefined, padding: { horizontal: 4 } })]
    : ["L", "R"].map(s => (s === i.nextSide ? main : quiet)(SIDE[s], "feed", { side: s }, { height: h, maxWidth: "infinity", padding: { horizontal: 8 } })),
  wide ? wifeLink(i, h, true) : null, i.canFix && !fixOn ? fixBtn(h) : null);

// One step of a time: -5 is 5 minutes earlier, +1 is 1 minute later.
const STEP_LABELS = { "at:-5": "Start 5 minutes earlier", "at:-1": "Start 1 minute earlier", "at:1": "Start 1 minute later", "at:5": "Start 5 minutes later",
  "end:-5": "End 5 minutes earlier", "end:-1": "End 1 minute earlier", "end:1": "End 1 minute later", "end:5": "End 5 minutes later" };
const step = (field, by) => Button({ action: "nudge", args: { field, by }, label: STEP_LABELS[field + ":" + by] },
  t((by < 0 ? "−" : "+") + Math.abs(by), 15, "semibold", { width: 40, height: 32, textAlign: "center", monospacedDigit: true, background: SOFT, clip: "capsule" }));
const stepper = (i, field) => { const by = [-5, -1, 1, 5]; return HStack({ spacing: 5, height: 32, maxWidth: "infinity" },
  by.filter(b => b < 0).map(b => step(field, b)),
  t(i.clock(i.last[field]), 20, "bold", { maxWidth: "infinity", textAlign: "center", monospacedDigit: true, contentTransition: "numericText" }),
  by.filter(b => b > 0).map(b => step(field, b))); };
const choice = (i, kind, label, primary = false) => (primary ? main : quiet)(label, "classify",
  { id: String(i.last.t ?? i.last.at), from: i.last.kind ?? "regular", kind }, { height: 32, font: 14, maxWidth: "infinity", padding: { horizontal: 4 } });
const changeKind = (i, short = false) => i.last?.end != null && anchorOf(i.feeds.slice(0, -1))
  ? regular(i.last) ? choice(i, "topup", short ? "Top-up" : "Mark top-up") : choice(i, "regular", short ? "Regular" : "Mark regular")
  : null;
const promptView = (base, i) => VStack({ ...base, spacing: 2 },
  t("Top-up?", 18, "bold", { color: GOLD }),
  i.byTap ? refreshBtn(i) : second(dur(activeMs(i.last)) + " · " + SIDE[i.last.side], 14),
  Spacer({ minLength: 0 }),
  choice(i, "topup", "Top-up · " + i.hero, true),
  choice(i, "regular", "Regular · " + i.clock(i.last.at + INTERVAL)));

// The fix view: move the start or the end of the last feed, or take back the last change. Reset stands apart from Undo and Close.
const fixView = i => { const f = i.last, fields = !f ? [] : f.end == null ? ["at"] : ["at", "end"];
  return VStack({ align: "leading", spacing: 0, ...FULL },
    fields.length ? VStack({ align: "leading", spacing: 4, maxWidth: "infinity" }, fields.map(k => VStack({ align: "leading", spacing: 4, maxWidth: "infinity" }, second(k === "at" ? "Started" : "Ended", 15), stepper(i, k))))
      : second("Last change", 15),
    Spacer({ minLength: 4 }),
    HStack({ spacing: 8, maxWidth: "infinity" }, resetBtn(i, 32), historyBtn(32), undoBtn(i, 32), changeKind(i, true) ?? Spacer({ minLength: 0 }),
      main("OK", "close", {}, { icon: "check", height: 32, padding: { horizontal: 14 } }))); };
// Medium gives the fix view its whole width: one line for each time, then the tools.
const mediumFix = i => { const f = i.last, fields = !f ? [] : f.end == null ? ["at"] : ["at", "end"], kind = changeKind(i, true);
  return VStack({ align: "leading", spacing: 8, ...FULL },
    fields.length ? fields.map(k => HStack({ spacing: 5, height: 32, maxWidth: "infinity" }, second(k === "at" ? "Start" : "End", 15, { width: 40, frameAlign: "leading" }), stepper(i, k)))
      : second("Last change", 15),
    Spacer({ minLength: 0 }),
    HStack({ spacing: 8, maxWidth: "infinity" }, resetBtn(i, 32), historyBtn(32), undoBtn(i, 32), kind ? HStack({ width: 104 }, kind) : null, Spacer({ minLength: 0 }), closeBtn(32))); };

const statusLine = (i, small) => HStack({ spacing: 3, ...LEFT },
  i.cheering ? Icon(icons[i.count - 8], { font: 14, color: GOLD, label: cheers[i.count - 8], effect: { value: i.count } }) : null,
  t(i.cheering && !small ? i.count + " · " + cheers[i.count - 8] : small ? i.feedsToday : i.withTopups, 14, "semibold",
    { color: i.cheering ? GOLD : S.gray, minScale: 0.7, padding: { trailing: i.feeding && !small ? 28 : 0 } }));
// By day the side leads, since no time is set. At night the time leads, with the side over it.
const nextLine = (i, font) => t(!i.last ? "No feeds yet" : (i.due ? i.night ? "Wake · " : "Offer · " : "Next · ") + SIDE[i.nextSide], font, "semibold", { color: GOLD, minScale: 0.85 });
const words = i => !i.last ? ["No feeds yet", SIDE[i.nextSide], "On demand"]
  : i.due ? i.night ? ["Wake to feed", "Now", SIDE[i.nextSide] + " side"] : ["4 hours passed", SIDE[i.nextSide], "Maybe offer a feed"]
  : i.night ? ["Next · " + SIDE[i.nextSide], i.hero, i.must ? "Night · every 4 h" : "Last feed " + i.clock(i.last.at)]
  : ["Next side", SIDE[i.nextSide], i.must ? "Tonight by " + i.hero : "Last feed " + i.clock(i.last.at)];
const heroTime = (i, font) => t(words(i)[1], font, "bold", { color: i.due && i.night ? GOLD : INK, accentable: true, contentTransition: "numericText", minScale: 0.8 });
const head = (i, wide) => VStack({ align: "leading", spacing: wide ? 2 : 0, ...LEFT },
  i.feeding ? [i.byTap ? refreshBtn(i) : wide ? second(i.paused ? "Paused" : "Feeding now", 15) : statusLine(i, false),
    t(SIDE[i.last.side] + (wide ? " side" : ""), 34, "bold", { color: INK, accentable: true, contentTransition: "numericText", minScale: 0.8 }),
    t(wide ? "From " + i.clock(i.last.at) + (i.must ? " · next " + i.clock(i.nextAt) : "") : i.paused ? "Paused · " + i.clock(i.last.pausedAt) : "Feeding · " + i.clock(i.last.at), 15, "semibold", { color: S.gray, minScale: 0.85, padding: { top: 4 } })]
    : i.byTap ? [refreshBtn(i), heroTime(i, 34), nextLine(i, 15)]
    : [t(words(i)[0], wide ? 17 : 15, "semibold", { color: GOLD, minScale: 0.85 }), heroTime(i, 34),
      i.cheering ? statusLine(i, false) : t(words(i)[2], 14, "semibold", { color: S.gray, minScale: 0.7 })]);

// Small has no ring: by day its large line is the time since the last feed, at night the time of the next one.
const smallHero = i => i.night || !i.last ? heroTime(i, 28) : since(i, { font: 28, accentable: true });

const rowsList = (ctx, i, avail) => {
  if (!i.feeds.length) return VStack({ spacing: 8, ...FULL }, Icon("moon-stars", { font: 28, style: "duotone", color: INK, fill: GOLD }), second("On demand, every 4 h at night", 15, { textAlign: "center" }));
  const n = Math.max(1, Math.min(12, Math.floor((avail - 32) / 32))), h = (avail - 32) / n;
  const list = [...i.feeds].reverse().slice(0, 20);
  // The header counts today, so feeds from before midnight step back.
  const old = f => dayOf(f.at, TZ) < i.today;
  const row = f => HStack({ spacing: 8, height: h, maxWidth: "infinity" },
    t(i.span(f), 15, old(f) ? "regular" : "semibold", { color: old(f) ? S.muted : INK, width: 118, frameAlign: "leading", monospacedDigit: true }),
    second(SIDE[f.side] + (f.kind === "topup" ? " · Top-up" : f.kind === "pending" ? " · ?" : ""), 14, { ...LEFT, minScale: 0.75 }),
    t(f.end != null ? dur(activeMs(f)) : "", 13, "regular", { color: S.muted, fixedSize: true }));
  return List({ id: "feeds", spacing: 0 },
    Header({ height: 32, spacing: 8 }, t(i.withTopups, 15, "semibold", { ...LEFT, minScale: 0.75 })),
    list.map(row));
};

const week = (ctx, i) => {
  const days = Array.from({ length: 7 }, (_, k) => i.today - 6 + k), counts = days.map(d => i.feeds.filter(f => regular(f) && f.end != null && dayOf(f.at, TZ) === d).length);
  const max = Math.max(8, ...counts), bw = 14, bh = 52;
  return VStack({ align: "leading", spacing: 8, maxWidth: "infinity" }, second("Feeds per day", 15),
    HStack({ spacing: 0, maxWidth: "infinity" }, days.map((d, k) => VStack({ spacing: 4, maxWidth: "infinity" },
      t(String(counts[k]), 13, "semibold", { color: counts[k] ? INK : S.muted }),
      ZStack({ align: "bottom", width: bw, height: bh, frameAlign: "bottom" }, Capsule({ fill: counts[k] ? GOLD : { color: INK, opacity: 0.25 }, width: bw, height: Math.max(bw, counts[k] / max * bh) })),
      t(sayDay(d, { weekday: "narrow" }), 13, "regular", { color: k === 6 ? INK : S.muted })))));
};

// Claude custom connector helpers (result unwrapping and tap-only fallback).
{ const call = connector.call, json = t => { try { const x = typeof t === "string" ? JSON.parse(t) : t; return typeof x === "object" ? x : null; } catch {} }, inner = d => (d && Object.keys(d).join() === "result" ? json(d.result) : null); connector.call = async (tool, input) => { const r = await call(tool, input), d = inner(r.data) ?? json(r.text) ?? (r.text[0] === "{" ? json("[" + r.text.replace(/\}\s*\n\{/g, "},{") + "]") : null) ?? r.data; return { text: r.text, data: d?.result === null && Object.keys(d).length === 1 ? null : inner(d) ?? d }; }; }
const read = async (ctx, tool, input) => { const s = ctx.state; if (s.byTap && !ctx.isTap) return null; if (s.tapUntil > ctx.now) input = s.tapInput; try { const r = await connector.call(tool, input); if (s.tapInput && !s.tapUntil) s.byTap = s.tapInput = null; s.tapUntil = 0; return s.byTap && !r.text && !r.data ? null : r; } catch (e) { if (e.confirm) { s.tapUntil = ctx.now + 20000; s.tapInput = input; } else if (!e.message.endsWith("only in an action, after a tap")) throw e; s.byTap = true; return null; } };

function adopt(ctx, data) {
  if (!Array.isArray(data?.feeds)) throw new Error("Refresh to check the shared log");
  ctx.state.feeds = data.feeds.slice(-KEEP);
  ctx.state.undoUntil = data.undoUntil || 0;
  ctx.state.loadedAt = ctx.now;
}

// Keep the displayed log intact until the server acknowledges a write.
const labels = { log_feed: "Start feed", end_feed: "End feed", pause_feed: "Pause feed", resume_feed: "Resume feed", classify_feed: "Classify feed",
  nudge_feed: "Adjust time", delete_feed: "Delete feed", undo_feed: "Undo change", reset_log: "Reset log", read_history: "History" };
async function run(ctx, tool, input = {}) {
  const s = ctx.state;
  let reply;
  try { reply = await connector.call(tool, input); }
  catch (e) {
    if (!e.confirm) throw e;
    s.armed = { tool, input, until: ctx.now + 20000 };
    return;
  }
  s.armed = null;
  if (tool === "read_history") {
    if (!Array.isArray(reply.data?.sessions)) throw new Error("History unavailable");
    // Going newer lands on the page that ends just before the one on screen.
    const rows = reply.data.sessions, ahead = rows.filter(f => f.at > input.after).length;
    s.archive = { ...reply.data, index: input.after ? Math.max(0, ahead - (PAGE[ctx.family] ?? 1)) : 0, until: ctx.now + FIX_OPEN, family: ctx.family };
    s.fix = null;
    return;
  }
  if (reply.data == null) {
    // Some connectors acknowledge writes without returning a snapshot. Never repeat a write.
    ctx.isTap = true;
    await widget.load(ctx);
  } else adopt(ctx, reply.data);
  if (tool === "nudge_feed" || tool === "undo_feed" || tool === "reset_log") {
    if (s.fix) s.fix = { ...s.fix, until: ctx.now + FIX_OPEN };
  } else s.fix = null;
}

const refreshBtn = i => Button({ action: "refresh", label: "Refresh feeding log" },
  t(i.retry ? "Tap again" : i.count + " · " + i.age, 13, "semibold", { color: GOLD, minScale: 0.75, lineLimit: 1, height: 32, minWidth: 32 }));
// Sessions on one page of the history. Small shows one in full, the others a list.
const PAGE = { small: 1, medium: 3, large: 8, extraLarge: 14, extraWide: 8 };
const pager = (i, a, n, spacing) => [round("caret-left", "Older", "older", 32, !a.sessions.length || (!a.more && a.index + n >= a.sessions.length)),
  round("caret-right", "Newer", "newer", 32, !a.index && !a.newer), spacing ? Spacer({ minLength: 0 }) : null, closeBtn(32)];
// The day stands at its first row only.
const historyList = (base, i, a, n) => {
  const rows = a.sessions.slice(a.index, a.index + n), day = f => sayDay(dayOf(f.at, i.zone), { month: "short", day: "numeric" });
  return VStack({ ...base, spacing: 0 },
    rows.length ? rows.map((f, k) => HStack({ spacing: 6, height: n > 3 ? 33 : 27, maxWidth: "infinity" },
      t(k && day(rows[k - 1]) === day(f) ? "" : day(f), 13, "regular", { color: S.muted, width: 46, frameAlign: "leading" }),
      t(i.span(f), 15, "semibold", { width: 102, frameAlign: "leading", monospacedDigit: true, minScale: 0.8 }),
      second(SIDE[f.side] + (f.kind === "topup" ? " · Top-up" : f.kind === "pending" ? " · ?" : ""), 14, { ...LEFT, minScale: 0.75 }),
      t(f.end != null ? dur(activeMs(f)) : "", 13, "regular", { color: S.muted, fixedSize: true }))) : second("No history", 15),
    Spacer({ minLength: 0 }),
    HStack({ spacing: 8, maxWidth: "infinity" }, pager(i, a, n, true)));
};
const archiveView = (base, i, a) => {
  const f = a.sessions[a.index];
  return VStack({ ...base, spacing: 2 },
    second(f ? sayDay(dayOf(f.at, i.zone), { month: "short", day: "numeric", year: "numeric" }) : "No history", 14),
    f ? t(i.span(f), 17, "bold", { minScale: 0.75 }) : null,
    f ? second(SIDE[f.side] + (f.end != null ? " · " + dur(activeMs(f)) : ""), 14) : null,
    f && !regular(f) ? second(f.kind === "topup" ? "Top-up" : "Unclassified", 13) : null,
    Spacer({ minLength: 0 }),
    HStack({ spacing: 5 },
      pager(i, a, 1)));
};

widget = {
  layout: 2,
  initialState: { feeds: [], undoUntil: 0, fix: null, armed: null, archive: null, askDelete: 0, askReset: 0 },
  // The shortest wait that iOS allows. iOS still picks the real moment, so the ring tap is the sure way.
  refreshMinutes: 5,
  async load(ctx) {
    if (ctx.state.armed?.until > ctx.now || ctx.state.askDelete > ctx.now || ctx.state.askReset > ctx.now) return;
    const r = await read(ctx, "read_feeds", {});
    if (r) adopt(ctx, r.data);
  },
  actions: {
    refresh(ctx) { ctx.isTap = true; return widget.load(ctx); },
    feed(ctx, a) {
      const last = ctx.state.feeds?.at(-1);
      if (last?.kind === "pending") return widget.actions.refresh(ctx);
      const side = a?.side === "R" || a?.side === "L" ? a.side : last ? other(last.side) : "L";
      return run(ctx, "log_feed", { side });
    },
    end(ctx) { return run(ctx, "end_feed"); },
    pause(ctx) { return run(ctx, "pause_feed"); },
    resume(ctx) { return run(ctx, "resume_feed"); },
    classify(ctx, a) {
      const from = a.from ?? ctx.state.feeds?.at(-1)?.kind ?? "regular";
      return run(ctx, "classify_feed", { id: a.id, kind: a.kind, from });
    },
    nudge(ctx, a) { return run(ctx, "nudge_feed", { field: a.field, by: a.by }); },
    // Opens the fix view with the newest log, so a fix never lands on an old feed.
    fix(ctx) { ctx.state.fix = { fam: ctx.family, until: ctx.now + FIX_OPEN }; ctx.isTap = true; return widget.load(ctx); },
    close(ctx) { ctx.state.fix = ctx.state.armed = ctx.state.archive = null; ctx.state.askDelete = ctx.state.askReset = 0; },
    // The first tap only asks, and changes nothing. The question goes away by itself after 20 seconds.
    reset(ctx) { ctx.state.askDelete = ctx.now + 20000; },
    // Deletes the feed that the question named, by its id, also if the other phone logged one since.
    remove(ctx, a) {
      const open = ctx.state.askDelete > ctx.now;
      ctx.state.askDelete = 0;
      if (open) return run(ctx, "delete_feed", { id: a.id });
    },
    // "All" asks once more.
    resetAll(ctx) { ctx.state.askDelete = 0; ctx.state.askReset = ctx.now + 20000; },
    clear(ctx) {
      const open = ctx.state.askReset > ctx.now;
      ctx.state.askReset = 0;
      if (open) return run(ctx, "reset_log");
    },
    undo(ctx) { return run(ctx, "undo_feed"); },
    confirm(ctx) {
      const a = ctx.state.armed;
      if (a && ctx.now < a.until && Object.hasOwn(labels, a.tool)) return run(ctx, a.tool, a.input);
      ctx.state.armed = null;
    },
    history(ctx) { return run(ctx, "read_history"); },
    older(ctx) {
      const a = ctx.state.archive, n = PAGE[ctx.family] ?? 1;
      if (!a) return;
      const next = a.index + n;
      // A page that this batch cannot fill starts the next batch, so no page is short but the last.
      if (a.more && next + n > a.sessions.length) return run(ctx, "read_history", { before: a.sessions[Math.min(next, a.sessions.length) - 1].at });
      if (next < a.sessions.length) { a.index = next; a.until = ctx.now + FIX_OPEN; }
    },
    newer(ctx) {
      const a = ctx.state.archive, n = PAGE[ctx.family] ?? 1;
      if (!a) return;
      if (a.newer && a.index < n) return run(ctx, "read_history", { after: a.sessions[a.index].at });
      if (a.index) { a.index = Math.max(0, a.index - n); a.until = ctx.now + FIX_OPEN; }
    },
  },
  leftOut: { small: ["nudge", "refresh", "pause", "resume"] },
  timeline(ctx) {
    const s = ctx.state, feeds = s.feeds ?? [], last = anchorOf(feeds) ?? feeds.at(-1), out = [];
    if (s.armed?.until > ctx.now) out.push({ at: s.armed.until, state: { armed: null } });
    if (s.askDelete > ctx.now) out.push({ at: s.askDelete, state: { askDelete: 0 } });
    if (s.askReset > ctx.now) out.push({ at: s.askReset, state: { askReset: 0 } });
    if (s.archive?.until > ctx.now) out.push({ at: s.archive.until, state: { archive: null } });
    if (s.tapUntil > ctx.now) out.push({ at: s.tapUntil, state: { tapUntil: 0 } });
    // Tomorrow noon-ish always falls on the next Israeli day, even across a 23/25-hour day.
    const tomorrow = midnightOf(midnightOf(ctx.now) + 36 * 3600000);
    out.push({ at: tomorrow + 1000, state: {} });
    if (s.byTap && s.loadedAt && (!last || ctx.now >= last.at + INTERVAL)) {
      for (let k = 1; k <= 6; k++) out.push({ at: ctx.now + k * 30 * MIN, state: {} });
    }
    // Only the age of a log that loads by tap changes with time. A feed left open stops counting after 3 hours.
    const open = feeds.at(-1);
    if (open && open.end == null && open.at + OPEN > ctx.now) out.push({ at: open.at + OPEN + 1000, state: {} });
    if (last && s.byTap) for (let at = ctx.now + 30 * MIN; at <= last.at + INTERVAL + 30 * MIN && out.length < 16; at += 30 * MIN) out.push({ at, state: {} });
    if (last && last.at + INTERVAL > ctx.now) out.push({ at: last.at + INTERVAL + 1000, state: {} });
    if ((s.fix?.until ?? 0) > ctx.now) out.push({ at: s.fix.until + 1000, state: {} });
    if ((s.undoUntil ?? 0) > ctx.now) out.push({ at: s.undoUntil + 1000, state: {} });
    // Combine only identical timestamps. A redraw must preserve simultaneous state changes.
    const timeline = [];
    for (const entry of [...out, ...skyChanges(ctx)].sort((a, b) => a.at - b.at)) {
      const previous = timeline.at(-1);
      if (previous?.at === entry.at) Object.assign(previous.state, entry.state);
      else timeline.push(entry);
    }
    return timeline;
  },
  relevantNow(ctx) { const i = info(ctx); return i.feeding || (!!i.last && ctx.now >= i.nextAt - 15 * MIN && ctx.now <= i.nextAt + 3600000); },
  render(ctx) {
    const i = info(ctx), f = ctx.family, W = ctx.width, H = ctx.height, ground = dress(i, ctx), base = { ...root, containerBackground: ground, design: "rounded", align: "leading", spacing: 0 };
    const { armed, archive, byTap, loadedAt, askDelete, askReset } = ctx.state;
    // "Keep" is the strong button and stands at the bottom, where the trash button was, so a double tap on the trash keeps the log.
    if (askDelete > ctx.now && i.last) return VStack({ ...base, spacing: 4 },
      t("Delete?", 16, "bold"), second("Last: " + i.clock(i.last.at) + " · " + SIDE[i.last.side], 14, { minScale: 0.8 }), Spacer({ minLength: 0 }),
      HStack({ spacing: 8, maxWidth: "infinity" }, quiet("Last", "remove", { id: String(i.last.t ?? i.last.at) }, { font: 14, maxWidth: "infinity", padding: { horizontal: 4 } }), quiet("All", "resetAll", {}, { font: 14, maxWidth: "infinity", padding: { horizontal: 4 } })),
      main("Keep", "close", {}, { height: 32, maxWidth: "infinity" }));
    // Here "Keep" stands where "All" was, for the same reason.
    if (askReset > ctx.now) return VStack({ ...base, spacing: 4 },
      t("Clear log?", 16, "bold"), second("On both phones", 14), Spacer({ minLength: 0 }),
      main("Keep", "close", {}, { height: 32, maxWidth: "infinity" }), quiet("Clear all", "clear", {}, { maxWidth: "infinity" }));
    if (armed?.until > ctx.now) return VStack({ ...base, spacing: 4 },
      t(labels[armed.tool] + "?", 16, "bold"), Spacer({ minLength: 0 }),
      main("Tap again", "confirm", {}, { height: 32 }), quiet("Cancel", "close", {}));
    if (archive?.family === f && archive.until > ctx.now) return f === "small" ? archiveView(base, i, archive) : historyList(base, i, archive, PAGE[f] ?? 3);
    if (byTap && !loadedAt) return VStack({ ...base, spacing: 8 }, second("Shared log", 15),
      main(i.retry ? "Tap again" : "Load", "refresh", {}, { height: 36 }));
    // Starting or ending a feed slides the new screen in.
    const scene = i.feeding ? "feeding" : "idle", slide = { id: scene, transition: i.feeding ? "push:bottom" : "push:top", animation: { curve: "snappy", value: scene } };
    const fix = ctx.state.fix, fixOn = fix?.fam === f && ctx.now < fix.until && i.canFix;
    // A correction can pass through 5 to 10 minutes on its way. The question waits until the fix view closes.
    if (i.last?.kind === "pending" && !(fixOn && f !== "small")) return promptView(base, i);
    if (f === "small") { const row = primary => HStack({ spacing: 8, maxWidth: "infinity", margin: { horizontal: -4 } }, primary, i.canFix ? fixBtn(36) : null);
      if (fixOn) return VStack(base,
        HStack({ spacing: 4, maxWidth: "infinity" }, second("Last feed", 15), Spacer({ minLength: 0 }), historyBtn(32)),
        t(i.last ? i.span(i.last) : "—", 17, "bold", { monospacedDigit: true, minScale: 0.8 }),
        changeKind(i) ?? second(i.last ? SIDE[i.last.side] + " side" : "The log is empty", 15, { minScale: 0.85 }), Spacer({ minLength: 0 }), tools(i, 36));
      return i.feeding
        ? VStack(base, second((i.paused ? "Paused · " : "Feeding · ") + SIDE[i.last.side], 15),
          timer(i, { font: 28, accentable: true }),
          i.byTap ? refreshBtn(i) : second(i.must ? "Next " + i.clock(i.nextAt) : "From " + i.clock(i.last.at), 15, { minScale: 0.85 }), Spacer({ minLength: 0 }),
          row(doneBtn(i, 36)))
        : VStack(base, i.byTap ? [refreshBtn(i), smallHero(i), nextLine(i, 15)] : [nextLine(i, 15), smallHero(i), statusLine(i, true)], Spacer({ minLength: 0 }),
          row(main(SIDE[i.nextSide], "feed", { side: i.nextSide }, { height: 36, maxWidth: "infinity", padding: { horizontal: 8 } }))); }
    // Medium: the ring is the picture. Beside it only the time, the side and one row of controls. The fix view takes the whole card.
    if (f === "medium") return VStack({ ...base, ...slide }, HStack({ spacing: 16, ...FULL, id: fixOn ? "fix" : "main", transition: "opacity", animation: { curve: "snappy", value: fixOn ? 1 : 0 } },
      fixOn ? mediumFix(i) : [ring(H - 40, 10, i, 20),
        ZStack({ align: "topTrailing", ...FULL }, VStack({ align: "leading", spacing: 0, ...FULL }, head(i, false), Spacer({ minLength: 4 }), buttons(i, 32, false, i.feeding)),
          // While feeding the pencil stands under the chat icon, so Done gets its room.
          i.feeding ? VStack({ spacing: 8, width: 32 }, wifeLink(i, 32, false), fixBtn(32)) : wifeLink(i, 32, false))]));
    const top = d => HStack({ spacing: 16, height: d, maxWidth: "infinity" }, ring(d, d < 110 ? 8 : 10, i, d < 110 ? 15 : 20), head(i, true));
    const body = avail => rowsList(ctx, i, avail);
    if (fixOn) return VStack(base, top(96), Spacer({ minLength: 4 }), fixView(i));
    if (f === "extraWide") { const cw = (W - 40 - 32) / 2; return HStack({ ...base, spacing: 32, align: "top" },
      VStack({ spacing: 0, width: cw, maxHeight: "infinity" }, top(124), Spacer({ minLength: 12 }), week(ctx, i), Spacer({ minLength: 12 }), buttons(i, 40, true, fixOn)),
      VStack({ spacing: 0, width: cw, maxHeight: "infinity" }, body(H - 40))); }
    const xl = f === "extraLarge", T = xl ? 124 : 96, gap = xl ? 16 : 8, used = T + gap + 44 + gap + (xl ? 104 + 16 : 0);
    return VStack({ ...base, spacing: 0 }, top(T), Spacer({ minLength: gap }), buttons(i, 44, true, fixOn), Spacer({ minLength: gap }),
      xl ? week(ctx, i) : null, xl ? Spacer({ minLength: 16 }) : null, body(H - 40 - used));
  },
  extraWide: ctx => widget.render(ctx),
  lockScreen: {
    circular: ctx => { const i = info(ctx); return !i.feeding && !(i.due && i.night)
      ? Gauge({ value: Math.min(i.count, FULL_DAY), min: 0, max: FULL_DAY, valueLabel: String(i.count), label: Icon("baby", { label: "Feeds today" }), style: "circularCapacity" })
      : VStack({ spacing: 0 }, Icon("baby", { font: 20, label: "Feed" }), Text(i.feeding ? SIDE[i.last.side] : "Now", { font: 15, weight: "semibold", lineLimit: 1, minScale: 0.6 })); },
    rectangular: ctx => { const i = info(ctx); return VStack({ align: "leading", spacing: 0, maxWidth: "infinity", frameAlign: "leading" },
      Text(i.feeding ? (i.paused ? "Paused · " : "Feeding · ") + SIDE[i.last.side] + " side" : i.due ? i.night ? "Wake to feed" : "Maybe offer a feed" : i.feedsToday, { font: 15, weight: "semibold", lineLimit: 1, minScale: 0.6 }),
      Text(!i.last ? "No feeds yet" : i.feeding ? "From " + i.clock(i.last.at) : i.due ? SIDE[i.nextSide] + " side" : (i.must ? "Next " + i.clock(i.nextAt) : "Last " + i.clock(i.last.at)) + " · " + SIDE[i.nextSide], { font: 15, lineLimit: 1, minScale: 0.6 }),
      i.last ? Progress({ timerInterval: [i.anchor.at, i.nextAt] }) : null); },
    inline: ctx => { const i = info(ctx); return Text(!i.last ? "No feeds yet" : i.feeding ? (i.paused ? "Paused · " : "Feeding · ") + SIDE[i.last.side] : i.due ? (i.night ? "Feed now · " : "Offer a feed · ") + SIDE[i.nextSide] : i.must ? "Feed " + i.clock(i.nextAt) + " · " + SIDE[i.nextSide] : i.feedsToday + " · " + SIDE[i.nextSide]); },
  },
  // The button starts a feed on the next side, or ends the one in progress.
  control: ctx => { const i = info(ctx); return i.last?.kind === "pending"
    ? { title: "Pick in widget", value: "Top-up?", icon: "baby", action: "feed" }
    : i.feeding ? { title: "End feed", value: i.paused ? "Paused" : "From " + i.clock(i.last.at), icon: "check", action: "end" }
    : { title: "Start feed", value: i.last ? SIDE[i.nextSide] + " side" : "No feeds yet", icon: "baby", action: "feed" }; },
};

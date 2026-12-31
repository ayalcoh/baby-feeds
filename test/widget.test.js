import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { parse, apply, view } from "../api/feeds.js";
import { execute } from "../lib/connector.js";
import { page } from "../api/history.js";
import { isNight } from "../lib/alert.js";

const MIN = 60000, now = Date.UTC(2026, 5, 1, 1); // 04:00 in Tel Aviv (summer time, UTC+3)
const evening = Date.UTC(2026, 5, 1, 19);           // 22:00 in Tel Aviv, so a day's feeds fit before it
const feed = (minutes, base = now) => ({ at: base + minutes * MIN, end: base + (minutes + 20) * MIN, side: "L" });
function phone(log, at = now) {
  const ctx = { now: at, family: "medium", timeZone: "UTC", width: 340, height: 160, state: {} };
  const runtime = {};
  for (const name of "HStack VStack ZStack Circle Capsule Text Button List Header Spacer Icon Progress Link Gauge".split(" "))
    runtime[name] = (...args) => ({ name, args });
  const store = { read: async () => structuredClone(log), write: async d => Object.assign(log, d), now: () => ctx.now };
  const call = async (tool, input) => ({ text: "", data: await execute(store, tool, input) });
  runtime.connector = { call: (...args) => runtime.handle(...args) };
  runtime.handle = call;
  vm.runInNewContext(readFileSync("widget/widget.js", "utf8") + "\nthis.info = info;", runtime);
  const w = runtime.widget;
  return { w, ctx, runtime, call, info: () => runtime.info(ctx), tap: (action, args) => w.actions[action](ctx, args) };
}

test("two phones share the suggestion, reminder, correction and undo", async () => {
  const log = parse({ feeds: [feed(-45)] });
  const a = phone(log), b = phone(log);
  await a.w.load(a.ctx);
  await a.tap("feed");
  a.ctx.now = b.ctx.now = now + 7 * MIN;
  await a.tap("end");
  await b.w.load(b.ctx);
  assert.equal(b.info().last.kind, "pending");
  assert.equal(b.info().nextAt, now + 195 * MIN);
  for (const family of ["small","medium","large","extraLarge","extraWide"]) {
    const render = () => JSON.stringify(b.w.render({ ...b.ctx, family }));
    assert.match(render(), /Top-up · 04:15/);
    assert.match(render(), /Regular · 05:00/);
  }
  const id = String(now);
  await b.tap("classify", { id, kind: "topup" });
  await a.w.load(a.ctx);
  assert.equal(a.info().withTopups, "1 feed · 1 top-up");
  assert.equal(a.info().nextAt, now + 195 * MIN);
  assert.match(page(log.feeds, a.ctx.now), /Top-up/);
  assert.ok(a.w.timeline(a.ctx).some(e => e.at === a.info().nextAt + 1000));
  await a.tap("classify", { id, kind: "regular" });
  assert.equal(a.info().nextAt, now + 240 * MIN);
  await a.tap("undo");
  assert.equal(a.info().last.kind, "topup");
  a.ctx.now += 15 * MIN;
  await a.tap("feed");
  a.ctx.now += 6 * MIN;
  await a.tap("end");
  await b.tap("classify", { id, kind: "regular" });
  assert.equal(log.feeds.at(-1).kind, "pending");
});

test("suggestion boundaries and legacy clients", () => {
  for (const [gap, duration, suggest, expected] of [[60,10,"1","pending"],[61,5,"1","pending"],[240,5,"1","pending"],[30,4.99,"1","topup"],[240,1,"1","topup"],[30,10.01,"1",undefined],[15,5,undefined,undefined],[15,1,undefined,undefined]]) {
    const log = parse({ feeds: [feed(-20-gap), { at: now }] });
    apply(log, { op: "end", suggest }, now + duration * MIN);
    assert.equal(log.feeds.at(-1).kind, expected);
  }
});

test("a short session after the reminder is due asks, and a top-up leaves the reminder due", async () => {
  const log = parse({ feeds: [feed(-250), { at: now, side: "R", t: now }] });
  const { w, ctx, info, tap } = phone(log, now);
  ctx.now = now + 5 * MIN;
  await w.load(ctx);
  await tap("end");
  assert.equal(info().last.kind, "pending");
  for (const family of ["small","medium","large","extraLarge","extraWide"])
    assert.match(JSON.stringify(w.render({ ...ctx, family })), /Top-up · Now/);
  await tap("classify", { id: String(now), from: "pending", kind: "topup" });
  assert.equal(info().due, true);
  await tap("classify", { id: String(now), from: "topup", kind: "regular" });
  assert.equal(info().nextAt, now + 240 * MIN);
});

test("the first session is never a top-up", () => {
  const log = parse({ feeds: [{ at: now }] });
  apply(log, { op: "end", suggest: "1" }, now + 2 * MIN);
  assert.equal(log.feeds.at(-1).kind, undefined);
});

test("an automatic top-up keeps the reminder, does not block the next feed, and can be changed or undone", async () => {
  const log = parse({ feeds: [feed(-60), { at: now, side: "R", t: now }] });
  const { w, ctx, info, tap } = phone(log, now);
  ctx.now = now + 3 * MIN;
  await w.load(ctx);
  await tap("end");
  assert.equal(info().last.kind, "topup");
  assert.equal(info().withTopups, "1 feed · 1 top-up");
  assert.equal(info().nextAt, now + 180 * MIN);
  await tap("classify", { id: String(now), from: "topup", kind: "regular" });
  assert.equal(info().nextAt, now + 240 * MIN);
  await tap("undo");
  assert.equal(info().last.kind, "topup");
  ctx.now += MIN;
  await tap("feed", { side: "L" });
  assert.equal(log.feeds.length, 3);
});

test("today runs midnight to midnight in Israel, with milestones in all layouts", async () => {
  for (let n = 7; n <= 13; n++) {
    // 23:00 yesterday counts for yesterday only; the rest run from 02:00 to 22:00 today.
    const log = parse({ feeds: [feed(-23 * 60, evening), ...Array.from({length:n-1}, (_, k) => feed((k-n+1)*100, evening)), {at:evening-15*MIN,side:"R"}] });
    const { w, ctx, info, tap } = phone(log, evening);
    await w.load(ctx);
    assert.equal(info().count, n-1);
    await tap("end");
    assert.equal(info().count, n);
    assert.equal(!!info().cheering, n >= 8 && n <= 12);
    for (const family of ["small","medium","large","extraLarge","extraWide"]) {
      ctx.family = family;
      w.render(ctx);
      tap("fix");
      w.render(ctx);
      tap("close");
    }
    for (const render of Object.values(w.lockScreen)) render(ctx);
    ctx.now += 5 * MIN;
    assert.equal(!!info().cheering, n >= 8 && n <= 12); // no short timer
    ctx.now = Date.UTC(2026, 5, 1, 20, 59);  // 23:59 in Tel Aviv: still today
    assert.equal(info().count, n);
    ctx.now = Date.UTC(2026, 5, 1, 21, 1);   // 00:01 in Tel Aviv: a new day
    assert.equal(info().count, 0);
    assert.ok(w.timeline(ctx).some(e => e.at === Date.UTC(2026, 5, 2, 21) + 1000)); // the next Israeli midnight
  }
});

test("midnight follows Israel's clock in winter too", () => {
  const winter = Date.UTC(2026, 11, 21, 22, 30); // 00:30 on 22 Dec in Tel Aviv (UTC+2)
  // 23:50 on 21 Dec is yesterday; 00:10 on 22 Dec is today.
  const log = parse({ feeds: [{ at: winter - 40 * MIN, end: winter - 30 * MIN, side: "L" }, { at: winter - 20 * MIN, end: winter - 10 * MIN, side: "R" }] });
  const { w, ctx, info } = phone(log, winter);
  return w.load(ctx).then(() => assert.equal(info().count, 1));
});

test("a stale choice cannot override the other parent; a milestone comes back the next day", async () => {
  const log = parse({ feeds: [...Array.from({length:7}, (_, k) => feed(-645+k*100, evening)),
    {at:evening, side:"L", end:evening+MIN, kind:"pending"}] });
  const {ctx, w, tap, info} = phone(log, evening);
  ctx.now += MIN;
  await w.load(ctx);
  const args = {id:String(evening), from:"pending"};
  await tap("classify", {...args, kind:"regular"});
  assert.ok(info().cheering);
  await tap("classify", {...args, kind:"topup"});
  assert.equal(info().last.kind, "regular");
  // The next day starts from 0, and its own 8th feed is celebrated again.
  const tomorrow = Date.UTC(2026, 5, 2, 0);  // 03:00 in Tel Aviv
  for (let k = 0; k < 8; k++) { apply(log, {op:"feed"}, tomorrow + k * 120 * MIN); apply(log, {op:"end"}, tomorrow + (k * 120 + 20) * MIN); }
  ctx.now = tomorrow + (7 * 120 + 20) * MIN;
  await w.load(ctx);
  assert.equal(info().count, 8);
  assert.ok(info().cheering);
});

test("small fix view keeps Undo and Reset separate across expiry and legacy state", async () => {
  const log = parse({ feeds: [feed(-60)] });
  const { ctx, w, tap } = phone(log);
  ctx.family = "small";
  ctx.width = ctx.height = 158;
  await w.load(ctx);
  await tap("fix");
  function controls() {
    const tree = w.render(ctx);
    const buttons = [];
    let history = 0;
    function visit(node) {
      if (Array.isArray(node)) return node.forEach(visit);
      if (!node?.args) return;
      if (node.name === "Button") {
        if (node.args[0].action === "history") {
          history++;
          const icon = node.args[1].args[1];
          assert.equal(icon.width, 32);
          assert.equal(icon.height, 32);
        }
        else buttons.push(node.args[0]);
      }
      visit(node.args);
    }
    visit(tree);
    assert.equal(history, 1);
    assert.deepEqual(buttons.map(b => b.action), ["undo", "reset", "close"]);
    return buttons;
  }
  assert.equal(controls()[0].hidden, true);
  ctx.state.undoUntil = now + MIN;
  ctx.state.fix.tool = "undo";
  assert.equal(controls()[0].hidden, false);
  ctx.now += MIN;
  const [undo, reset] = controls();
  assert.equal(undo.hidden, true);
  assert.equal(reset.hidden, false);
  await tap("reset");
  await tap("resetAll");
  await tap("clear");
  assert.equal(controls()[1].hidden, true);
  await tap("undo");
  assert.equal(ctx.state.feeds.length, 1);
});

test("manual refresh preserves the cached log across background runs on every size", async () => {
  const { w, ctx, runtime, call, tap } = phone(parse({ feeds: [feed(-60)] }));
  let calls = 0;
  runtime.handle = async (...args) => {
    if (++calls === 1) throw new Error("allowed only in an action, after a tap");
    const result = await call(...args);
    return { text: "", data: { result: JSON.stringify(result.data) } };
  };
  await w.load(ctx);
  assert.match(JSON.stringify(w.render(ctx)), /"Load"/);
  await tap("refresh");
  ctx.isTap = false;
  ctx.now += 8 * MIN;
  await w.load(ctx);
  assert.equal(calls, 2);
  assert.equal(ctx.state.feeds.length, 1);
  for (const family of ["small", "medium", "large", "extraLarge", "extraWide"]) {
    const tree = JSON.stringify(w.render({ ...ctx, family }));
    assert.match(tree, /8m ago/);
    assert.match(tree, /"action":"refresh"/);
  }
});

test("confirmation never clears the displayed log before a second tap and expires in 20 seconds", async () => {
  const log = parse({ feeds: [feed(-60)] });
  const { w, ctx, runtime, call, tap } = phone(log);
  await w.load(ctx);
  const calls = [];
  runtime.handle = (name, input) => {
    calls.push([name, JSON.stringify(input)]);
    if (calls.length < 3) throw Object.assign(new Error("confirm"), { confirm: true });
    return call(name, input);
  };
  await tap("reset");
  await tap("resetAll");
  await tap("clear");
  assert.match(JSON.stringify(w.render(ctx)), /Tap again/);
  assert.equal(ctx.state.feeds.length, 1);
  assert.ok(w.timeline(ctx).some(e => e.at === now + 20000 && e.state.armed === null));
  ctx.now += 20000;
  await tap("confirm");
  assert.equal(calls.length, 1);
  assert.equal(log.feeds.length, 1);
  await tap("reset");
  await tap("resetAll");
  await tap("clear");
  await tap("confirm");
  assert.deepEqual(calls[1], calls[2]);
  assert.equal(ctx.state.feeds.length, 0);
  assert.equal(log.history.length, 1);
});

test("history crosses page boundaries in both directions after reset", async () => {
  const log = parse({ history: Array.from({ length: 42 }, (_, k) => feed(-60 * (42-k))) });
  const { ctx, tap, w } = phone(log);
  ctx.family = "small";
  await w.load(ctx);
  await tap("history");
  for (let i = 41; i >= 0; i--) {
    const a = ctx.state.archive;
    assert.equal(a.sessions[a.index].at, log.history[i].at);
    w.render(ctx);
    if (i) await tap("older");
  }
  for (let i = 1; i <= 41; i++) {
    await tap("newer");
    const a = ctx.state.archive;
    assert.equal(a.sessions[a.index].at, log.history[i].at);
  }
  await tap("close");
  assert.equal(ctx.state.archive, null);
});

test("a write with no data reloads once and a failed action leaves the cached feed intact", async () => {
  const { ctx, tap, runtime, call } = phone(parse(null));
  const calls = [];
  runtime.handle = async (name, input) => {
    calls.push(name);
    const result = await call(name, input);
    return name === "log_feed" ? { data: null, text: "" } : result;
  };
  await tap("feed", { side: "L" });
  assert.deepEqual(calls, ["log_feed", "read_feeds"]);
  runtime.handle = async () => { throw new Error("offline"); };
  await assert.rejects(tap("end"), /offline/);
  assert.equal(ctx.state.feeds.length, 1);
  assert.equal(ctx.state.feeds[0].end, undefined);
});

test("Israel midnight resets totals without moving the reminder on both DST changes", async () => {
  for (const [start, hours] of [[Date.UTC(2026, 2, 26, 22), 23], [Date.UTC(2026, 9, 24, 21), 25]]) {
    const boundary = start + hours * 60 * MIN;
    const log = parse({ feeds: [feed(0, start), feed(-55, boundary),
      { ...feed(-30, boundary), kind: "topup" }] });
    const { ctx, w, info } = phone(log, start + MIN);
    ctx.timeZone = "America/Los_Angeles";
    await w.load(ctx);
    assert.ok(w.timeline(ctx).some(e => e.at === boundary + 1000));
    ctx.now = boundary - 1;
    assert.equal(info().withTopups, "2 feeds · 1 top-up");
    const reminder = info().nextAt;
    ctx.now = boundary;
    assert.equal(info().withTopups, "0 feeds today");
    assert.equal(info().nextAt, reminder);
    assert.equal(reminder, boundary + 185 * MIN);
  }
});

test("a feed spanning Israeli midnight belongs to its start day and keeps its reminder", async () => {
  const midnight = Date.UTC(2026, 5, 1, 21);
  const start = midnight - 8 * MIN;
  const log = parse({ feeds: [{ at: start, side: "L" }] });
  const { w, ctx, info, tap } = phone(log, midnight + 5 * MIN);
  await w.load(ctx);
  await tap("end");
  assert.equal(info().count, 0);
  assert.equal(info().nextAt, start + 240 * MIN);
  assert.ok(!info().cheering);
});

test("an eighth-feed celebration stops at midnight even before the next feed is due", async () => {
  const midnight = Date.UTC(2026, 5, 1, 21);
  const feeds = Array.from({ length: 7 }, (_, k) => feed((k - 7) * 120, midnight));
  feeds.push({ at: midnight - 20 * MIN, side: "R" });
  const { w, ctx, info, tap } = phone(parse({ feeds }), midnight - MIN);
  await w.load(ctx);
  await tap("end");
  assert.ok(info().cheering);
  ctx.now = midnight;
  assert.equal(info().count, 0);
  assert.ok(!info().cheering);
});

test("manual refresh schedules six age updates even when the ring is due right now", () => {
  const { w, ctx } = phone(parse(null));
  ctx.now += 17 * MIN; // stay clear of hourly sky updates
  for (const feeds of [[], [feed(-240, ctx.now)], [feed(-300, ctx.now)]]) {
    ctx.state = { feeds, byTap: true, loadedAt: ctx.now - MIN };
    const entries = w.timeline(ctx);
    const offsets = Array.from(entries, e => (e.at - ctx.now) / MIN);
    assert.deepEqual(offsets.filter(m => m <= 180), [30, 60, 90, 120, 150, 180]);
    assert.ok(offsets.every((m, k) => m > (offsets[k - 1] ?? 0)));
    assert.match(JSON.stringify(w.render({ ...ctx, now: ctx.now + 180 * MIN })), /181m ago/);
  }
});

test("a reminder sharing a ring tick keeps all state expirations and distinct neighboring times", () => {
  const { w, ctx, info } = phone(parse(null));
  const tick = now + 30 * MIN;
  // The reminder timeline entry is one second after the actual due time.
  const due = tick - 1000;
  ctx.state = { feeds: [feed(-240, due)], armed: { until: tick },
    archive: { until: tick }, tapUntil: tick, undoUntil: tick - 999 };
  const entries = w.timeline(ctx);
  const matched = entries.filter(e => e.at === tick);
  assert.equal(matched.length, 1);
  assert.deepEqual({ ...matched[0].state }, { armed: null, archive: null, tapUntil: 0 });
  assert.ok(entries.some(e => e.at === tick + 1));
  ctx.now = due - 1;
  assert.equal(info().due, false);
  ctx.now = due;
  assert.equal(info().due, true);
});

test("the ring has 12 parts and fills one for each regular feed today; the timer runs from the last one", async () => {
  const noon = Date.UTC(2026, 5, 1, 12);
  for (const n of [0, 1, 7, 12, 14]) {
    const feeds = Array.from({ length: n }, (_, k) => feed((k - n) * 60, noon));
    const { w, ctx, info } = phone(parse({ feeds: [...feeds, { ...feed(-25, noon), kind: "topup" }] }), noon);
    await w.load(ctx);
    const button = w.render(ctx).args[1].args[1][0], parts = button.args[1].args[1].map(c => c.args[0]);
    assert.equal(button.args[0].action, "refresh");
    assert.equal(parts.length, 12);
    assert.equal(parts.filter(p => p.stroke.light).length, Math.min(12, n));
    assert.equal(info().count, n);
    assert.match(JSON.stringify(button), new RegExp(`"args":\\["${n}"`));
    if (n) assert.equal(info().timerFrom, feeds.at(-1).at);
  }
});

test("day is on demand, night is a must every 4 hours, in every size and in the message", async () => {
  // Hours in Israel in winter: the start of the last feed, and now.
  const cases = [
    ["day", 11, 12.5, { must: false, due: false }, /Next side|Next · /, /לפי דרישה/, "#1F45B0"],
    ["day, 4 hours", 9, 13.1, { must: false, due: true }, /4 hours passed|Offer · /, /אולי כדאי להציע/, "#6E420A"],
    ["evening, due at night", 19.5, 20.5, { must: true, due: false }, /Tonight by 23:30|Next · /, /עד 23:30/, "#192E85"],
    ["night", 25, 27, { must: true, due: false }, /05:00/, /עד 05:00/, "#05070F"],
    ["night, 4 hours", 25, 29.1, { must: true, due: true }, /Wake/, /הבאה: עכשיו/, "#240C0A"],
    ["a day reminder with no answer turns into a must at 22:00", 17, 22, { must: true, due: true }, /Wake/, /הבאה: עכשיו/, "#240C0A"],
    ["night, due after 8:00", 29, 30, { must: false, due: false }, /09:00/, /לפי דרישה/, "#05070F"],
    ["8:00 is day again", 28, 32, { must: false, due: true }, /4 hours passed|Offer · /, /אולי כדאי להציע/, "#6E420A"],
  ];
  for (const [name, start, at, want, words, message, ground] of cases) {
    const hour = h => Date.UTC(2026, 11, 20, 22) + h * 60 * MIN, p = phone(parse({ feeds: [{ at: hour(start), end: hour(start) + 20 * MIN, side: "L" }] }), hour(at));
    p.ctx.timeZone = "Asia/Jerusalem";
    await p.w.load(p.ctx);
    const i = p.info();
    assert.deepEqual({ must: i.must, due: i.due }, want, name);
    assert.match(decodeURIComponent(i.wa), message, name);
    for (const family of ["small", "medium", "large", "extraLarge", "extraWide"]) {
      const tree = p.w.render({ ...p.ctx, family });
      assert.match(JSON.stringify(tree), words, name + " " + family);
      assert.equal(tree.args[0].containerBackground.linear[0], ground, name);
    }
    for (const draw of Object.values(p.w.lockScreen)) assert.doesNotMatch(JSON.stringify(draw(p.ctx)), /undefined|NaN/);
  }
});

test("the widget and the alert agree on when night is", async () => {
  const { runtime } = phone(parse(null));
  for (let h = 0; h < 48; h++) {
    const at = Date.UTC(2026, 9, 24, 12) + h * 60 * MIN; // across the change to winter time
    runtime.at = at;
    assert.equal(vm.runInContext("isNight(at)", runtime), isNight(at));
  }
});

test("a feed left open stops counting after 3 hours, and the widget redraws then", async () => {
  const { w, ctx, info } = phone(parse({ feeds: [{ at: now, side: "L", t: now }] }), now + MIN);
  await w.load(ctx);
  assert.ok(info().feeding);
  assert.ok(w.timeline(ctx).some(e => e.at === now + 180 * MIN + 1000));
  ctx.now = now + 180 * MIN;
  assert.ok(!info().feeding);
});

test("pending top-up control refreshes without starting a feed", async () => {
  const { w, ctx, runtime, tap } = phone(parse(null));
  ctx.state.feeds = [feed(-60), { ...feed(-25), kind: "pending" }];
  const control = w.control(ctx);
  assert.equal(control.title, "Pick in widget");
  assert.equal(control.value, "Top-up?");
  const calls = [];
  runtime.handle = async name => {
    calls.push(name);
    return { text: "", data: { feeds: ctx.state.feeds } };
  };
  await tap(control.action);
  assert.deepEqual(calls, ["read_feeds"]);
  assert.equal(ctx.state.feeds.length, 2);
  assert.match(JSON.stringify(w.render(ctx)), /Top-up\?/);
});

test("a celebration shows on a phone that loads late, until the next feed starts or is due", async () => {
  const noon = Date.UTC(2026, 5, 1, 12);
  const feeds = Array.from({ length: 7 }, (_, k) => feed((k - 7) * 90, noon));
  const log = parse({ feeds: [...feeds, { at: noon, side: "R" }] });
  apply(log, { op: "end" }, noon + 20 * MIN);
  assert.equal(log.feeds.at(-1).celebration.count, 8);
  const { w, ctx, info } = phone(log, noon + 100 * MIN);
  await w.load(ctx);
  assert.ok(info().cheering);
  assert.match(JSON.stringify(w.render(ctx)), /Great job, team!/);
  const due = noon + 240 * MIN;
  assert.ok(w.timeline(ctx).some(e => e.at === due + 1000)); // redraws to the bell without a load
  ctx.now = due - 1;
  assert.ok(info().cheering);
  ctx.now = due + 1000;
  assert.ok(!info().cheering);
  assert.doesNotMatch(JSON.stringify(w.render(ctx)), /Great job, team!/);
  ctx.now = noon + 120 * MIN;
  apply(log, { op: "feed", side: "L" }, ctx.now);
  await w.load(ctx);
  assert.ok(info().feeding);
  assert.ok(!info().cheering);
});

test("a corrected time decides the type again", async () => {
  const log = parse({ feeds: [feed(-120), { at: now, side: "R", t: now }] });
  const { w, ctx, info, tap } = phone(log, now);
  ctx.family = "large";
  ctx.now = now + 3 * MIN;
  await w.load(ctx);
  await tap("end");
  assert.equal(info().last.kind, "topup");
  await tap("fix");
  await tap("nudge", { field: "at", by: -5 });
  assert.equal(info().last.kind, "pending");
  // The question must not cover the steps in the middle of a correction.
  for (const family of ["medium", "large", "extraLarge", "extraWide"]) {
    ctx.state.fix.fam = family;
    const open = JSON.stringify(w.render({ ...ctx, family }));
    assert.doesNotMatch(open, /"Top-up\?"/);
    assert.match(open, /5 minutes earlier/);
  }
  ctx.state.fix.fam = "large";
  await tap("nudge", { field: "at", by: -5 });
  assert.equal(info().last.kind, undefined);
  assert.equal(info().nextAt, now + 230 * MIN);
  assert.equal(info().count, 2);
  await tap("undo");
  assert.equal(info().last.kind, "pending");
  await tap("close");
  assert.match(JSON.stringify(w.render(ctx)), /Top-up\?/);
});

test("a late Done corrected to a short session asks and drops its celebration", () => {
  const log = parse({ feeds: [...Array.from({ length: 7 }, (_, k) => feed(-645 + k * 90, evening)), { at: evening, side: "R", t: evening }] });
  const at = evening + 12 * MIN, go = q => apply(log, { suggest: "1", ...q }, at);
  go({ op: "end" });
  assert.equal(log.feeds.at(-1).celebration.count, 8);
  go({ op: "nudge", field: "end", by: -1 });
  assert.equal(log.feeds.at(-1).celebration.count, 8);
  go({ op: "nudge", field: "end", by: -5 });
  assert.equal(log.feeds.at(-1).kind, "pending");
  assert.equal(log.feeds.at(-1).celebration, undefined);
  go({ op: "nudge", field: "end", by: 5 });
  assert.equal(log.feeds.at(-1).kind, undefined);
  assert.equal(log.feeds.at(-1).celebration.count, 8);
});

test("a parent's choice survives corrections, and so do the first session and older clients", () => {
  for (const kind of ["regular", "topup"]) {
    const log = parse({ feeds: [feed(-120), { at: now, side: "R", t: now }] });
    const at = now + 7 * MIN, go = q => apply(log, { suggest: "1", ...q }, at);
    go({ op: "end" });
    go({ op: "classify", id: String(now), kind });
    for (const by of [-5, -5, 5, 5, 5]) go({ op: "nudge", field: "at", by });
    assert.equal(log.feeds.at(-1).kind, kind);
  }
  const first = parse({ feeds: [{ at: now, end: now + 12 * MIN, side: "L" }] });
  apply(first, { op: "nudge", field: "end", by: -10, suggest: "1" }, now + 12 * MIN);
  assert.equal(first.feeds[0].kind, undefined);
  const old = parse({ feeds: [feed(-120), { at: now, end: now + 12 * MIN, side: "R" }] });
  apply(old, { op: "nudge", field: "end", by: -5 }, now + 12 * MIN);
  assert.equal(old.feeds.at(-1).kind, undefined);
});

test("medium fixes the start and the end together", async () => {
  const log = parse({ feeds: [feed(-120), { at: now, side: "R", t: now }] });
  const { w, ctx, info, tap } = phone(log, now);
  ctx.now = now + 3 * MIN;
  await w.load(ctx);
  const shown = () => JSON.stringify(w.render(ctx));
  await tap("fix");
  assert.match(shown(), /Start 5 minutes earlier/);
  assert.doesNotMatch(shown(), /End 5 minutes earlier/); // no end to fix while feeding
  await tap("close");
  await tap("end");
  await tap("fix");
  for (const label of ["Start 5 minutes earlier", "Start 1 minute earlier", "End 1 minute later", "End 5 minutes later"]) assert.ok(shown().includes(label));
  for (let k = 0; k < 4; k++) await tap("nudge", { field: "at", by: -5 });
  assert.equal(info().last.kind, undefined);
  assert.equal(info().last.at, now - 20 * MIN);
});

test("reset is in the fix view only, never on the main view", async () => {
  const { w, ctx, tap } = phone(parse({ feeds: [feed(-60)] }));
  await w.load(ctx);
  for (const family of ["small", "medium", "large", "extraLarge", "extraWide"]) {
    ctx.family = family;
    assert.doesNotMatch(JSON.stringify(w.render(ctx)), /"action":"reset"/);
    await tap("fix");
    assert.match(JSON.stringify(w.render(ctx)), /"action":"reset"/);
    await tap("close");
  }
});

test("the lists name top-ups; small and medium count the feeds", async () => {
  const noon = Date.UTC(2026, 5, 1, 12), top = { ...feed(-200, noon), kind: "topup" };
  const { w, ctx } = phone(parse({ feeds: [feed(-260, noon), top, feed(-60, noon)] }), noon);
  await w.load(ctx);
  for (const family of ["small", "medium", "large", "extraLarge", "extraWide"]) {
    const tree = JSON.stringify(w.render({ ...ctx, family }));
    assert.match(tree, family === "small" ? /"2 feeds today"/ : family === "medium" ? /"2"/ : /"2 feeds · 1 top-up"/);
    assert.equal(/ · Top-up/.test(tree), !["small", "medium"].includes(family));
  }
});

test("the history list pages through every session with none skipped or repeated", async () => {
  for (const [family, n] of [["medium", 3], ["large", 8], ["extraLarge", 14], ["extraWide", 8]]) {
    const log = parse({ history: Array.from({ length: 47 }, (_, k) => feed(-60 * (47 - k))) });
    const { ctx, tap, w } = phone(log);
    ctx.family = family;
    await w.load(ctx);
    await tap("history");
    const page = () => { w.render(ctx); const a = ctx.state.archive; return a.sessions.slice(a.index, a.index + n).map(f => f.at); };
    const pages = [page()];
    for (let k = 1; k < Math.ceil(47 / n); k++) { await tap("older"); pages.push(page()); }
    assert.deepEqual(pages.flat(), log.history.map(f => f.at).reverse());
    const last = JSON.stringify(ctx.state.archive.index);
    await tap("older"); // nothing older
    assert.equal(JSON.stringify(ctx.state.archive.index), last);
    for (let k = pages.length - 2; k >= 0; k--) { await tap("newer"); assert.deepEqual(page(), pages[k]); }
    await tap("newer"); // nothing newer
    assert.deepEqual(page(), pages[0]);
  }
});

test("reset asks first on every size, keeps the log by default, and expires after 20 seconds", async () => {
  const log = parse({ feeds: [feed(-60)] });
  const { w, ctx, runtime, call, tap } = phone(log);
  await w.load(ctx);
  const calls = [];
  runtime.handle = (tool, input) => { calls.push(tool); return call(tool, input); };
  for (const family of ["small", "medium", "large", "extraLarge", "extraWide"]) {
    ctx.family = family;
    await tap("fix");
    calls.length = 0;
    await tap("reset");
    await tap("reset"); // a double tap on the trash
    let tree = JSON.stringify(w.render(ctx));
    assert.match(tree, /Delete\?/);
    assert.ok(tree.indexOf('"action":"resetAll"') < tree.indexOf('"action":"close"')); // Keep is at the bottom
    await tap("resetAll");
    tree = JSON.stringify(w.render(ctx));
    assert.match(tree, /Clear log\?/);
    assert.ok(tree.indexOf('"action":"close"') < tree.indexOf('"action":"clear"')); // Keep is where All was
    await w.load(ctx);
    assert.deepEqual(calls, []);
    await tap("close");
    assert.doesNotMatch(JSON.stringify(w.render(ctx)), /Clear all/);
  }
  await tap("reset");
  assert.ok(w.timeline(ctx).some(e => e.at === ctx.now + 20000 && e.state.askDelete === 0));
  await tap("resetAll");
  assert.ok(w.timeline(ctx).some(e => e.at === ctx.now + 20000 && e.state.askReset === 0));
  ctx.now += 20000;
  await tap("clear");
  assert.deepEqual(calls, []);
  assert.equal(log.feeds.length, 1);
  await tap("reset");
  await tap("resetAll");
  await tap("clear");
  assert.deepEqual(calls, ["reset_log"]);
  assert.equal(log.feeds.length, 0);
  assert.equal(log.history.length, 1);
});

import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { apply, parse, activeMs } from "../api/feeds.js";
import { page } from "../api/history.js";
import { execute } from "../lib/connector.js";

const MIN = 60000, T = Date.UTC(2026, 11, 21, 12);
const families = ["small", "medium", "large", "extraLarge", "extraWide"];
const old = { at: T - 120 * MIN, end: T - 100 * MIN, side: "L", t: T - 120 * MIN };
const log = () => parse({ feeds: [old, { at: T, side: "R", t: T }] });
const at = (d, m, op, q = {}) => apply(d, { op, suggest: "1", ...q }, T + m * MIN);
function phone(d) {
  const ctx = { now: T, family: "medium", timeZone: "UTC", width: 342, height: 162, state: {} }, rt = {};
  for (const name of "HStack VStack ZStack Circle Capsule Text Button List Header Spacer Icon Progress Link Gauge".split(" ")) rt[name] = (...args) => ({ name, args });
  // Like the real store: JSON, so undefined fields disappear.
  const store = { read: async () => JSON.parse(JSON.stringify(d)), write: async x => Object.assign(d, JSON.parse(JSON.stringify(x))), now: () => ctx.now };
  rt.connector = { call: async (tool, input) => ({ text: "", data: await execute(store, tool, input) }) };
  vm.runInNewContext(readFileSync("widget/widget.js", "utf8") + "\nthis.info = info;", rt);
  return { w: rt.widget, ctx, info: () => rt.info(ctx), tap: (a, x) => rt.widget.actions[a](ctx, x), shown: family => JSON.stringify(rt.widget.render({ ...ctx, family })) };
}

test("paused time does not count, over several pauses", () => {
  const d = log();
  at(d, 5, "pause"); at(d, 9, "resume"); at(d, 12, "pause"); at(d, 15, "resume"); at(d, 25, "end");
  const f = d.feeds.at(-1);
  assert.equal(activeMs(f), 18 * MIN);
  assert.equal(f.end, T + 25 * MIN);
  assert.equal(f.kind, undefined);
  assert.match(page(d.feeds, T + 30 * MIN), /18 min/);
});

test("the top-up rule uses feeding time, not clock time", () => {
  for (const [feeding, kind] of [[4, "topup"], [7, "pending"], [11, undefined]]) {
    const d = log();
    at(d, 2, "pause"); at(d, 22, "resume"); at(d, 20 + feeding, "end");
    assert.equal(d.feeds.at(-1).kind, kind);
  }
});

test("Done during a pause ends the feed when the pause began, and a double tap starts nothing", () => {
  const d = log();
  at(d, 12, "pause"); at(d, 40, "end");
  const f = d.feeds.at(-1);
  assert.equal(f.end, T + 12 * MIN);
  assert.equal(f.pausedAt, undefined);
  assert.equal(at(d, 40.05, "feed", { side: "R" }), false);
  assert.equal(at(d, 41, "feed", { side: "R" }), true);
});

test("repeats and pauses with no feed in progress change nothing", () => {
  const d = log();
  assert.equal(at(d, 1, "resume"), false);
  assert.equal(at(d, 2, "pause"), true);
  assert.equal(at(d, 3, "pause"), false);
  assert.equal(d.feeds.at(-1).pausedAt, T + 2 * MIN);
  at(d, 4, "resume"); at(d, 20, "end");
  assert.equal(at(d, 21, "pause"), false);
  assert.equal(at(parse(null), 0, "pause"), false);
});

test("undo takes back a pause and a resume", () => {
  const d = log();
  at(d, 2, "pause"); at(d, 3, "undo");
  assert.equal(d.feeds.at(-1).pausedAt, undefined);
  at(d, 4, "pause"); at(d, 6, "resume"); at(d, 7, "undo");
  assert.equal(d.feeds.at(-1).pausedAt, T + 4 * MIN);
});

test("moving the start past a pause never gives a negative time", () => {
  const d = log();
  at(d, 2, "pause"); at(d, 4, "resume");
  at(d, 10, "nudge", { field: "at", by: 3 });
  assert.equal(activeMs(d.feeds.at(-1), T + 10 * MIN), 6 * MIN);
  at(d, 11, "pause"); at(d, 20, "nudge", { field: "at", by: 15 });
  assert.equal(activeMs(d.feeds.at(-1), T + 20 * MIN), 0);
  at(d, 21, "end"); // no feeding time at all: dropped as a mistake
  assert.equal(d.feeds.length, 1);
});

test("both phones pause and resume in every size; the reminder stays start to start", async () => {
  const d = log(), a = phone(d), b = phone(d), go = m => { a.ctx.now = b.ctx.now = T + m * MIN; };
  go(6); await a.w.load(a.ctx);
  for (const f of families) assert.equal(/"action":"pause"/.test(a.shown(f)), f !== "small"); // small has no room for it
  await a.tap("pause");
  go(16); await b.tap("refresh");
  assert.ok(b.info().paused);
  for (const f of families) {
    const s = b.shown(f);
    assert.match(s, /"6:00"/); assert.doesNotMatch(s, /"style":"timer"/);
    assert.equal(/"action":"resume"/.test(s), f !== "small"); assert.match(s, /"action":"end"/); assert.doesNotMatch(s, /"action":"pause"/);
    assert.match(s, /Paused/);
  }
  assert.equal(b.w.lockScreen.inline(b.ctx).args[0], "Paused · Right");
  await b.tap("resume");
  assert.equal(b.info().timerFrom, T + 10 * MIN);
  assert.equal(b.info().nextAt, T + 180 * MIN);
  go(22); await b.tap("end");
  assert.equal(b.info().timerFrom, T); // back to the time since the start
  assert.match(b.shown("large"), /"12 min"/);
});

import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { apply, parse } from "../api/feeds.js";
import { allFeeds } from "../api/history.js";
import { execute } from "../lib/connector.js";

const SEC = 1000, MIN = 60 * SEC, T = Date.UTC(2026, 11, 21, 12);
const END = T + 18 * MIN;
const real = { at: T, side: "L", t: T, end: END };
const log = () => parse({ feeds: [{ at: T - 170 * MIN, side: "R", t: T - 170 * MIN, end: T - 157 * MIN }, real] });
const op = (d, ms, name, q = {}) => apply(d, { op: name, suggest: "1", ...q }, ms);
function phone(d, now) {
  const ctx = { now, family: "medium", timeZone: "UTC", width: 342, height: 162, state: {} }, rt = {};
  for (const name of "HStack VStack ZStack Circle Capsule Text Button List Header Spacer Icon Progress Link Gauge".split(" ")) rt[name] = (...args) => ({ name, args });
  const store = { read: async () => JSON.parse(JSON.stringify(d)), write: async x => Object.assign(d, JSON.parse(JSON.stringify(x))), now: () => ctx.now };
  rt.connector = { call: async (tool, input) => ({ text: "", data: await execute(store, tool, input) }) };
  vm.runInNewContext(readFileSync("widget/widget.js", "utf8"), rt);
  return { w: rt.widget, ctx, tap: (a, x) => rt.widget.actions[a](ctx, x), shown: family => JSON.stringify(rt.widget.render({ ...ctx, family })) };
}

test("a start by mistake, paused and then Done, leaves the log as it was", () => {
  const d = log(), s = END + 19 * SEC;
  op(d, s, "feed", { side: "L" }); op(d, s + 4 * SEC, "pause"); op(d, s + 28 * SEC, "end");
  assert.deepEqual(d.feeds, log().feeds);
  assert.equal(allFeeds(d).length, 2);
});

test("29 seconds is a mistake, 30 seconds is a feed", () => {
  for (const [sec, n] of [[0, 2], [29, 2], [30, 3], [90, 3]]) {
    const d = log(), s = END + 40 * MIN;
    op(d, s, "feed", { side: "R" }); op(d, s + sec * SEC, "end");
    assert.equal(d.feeds.length, n, sec + " s");
  }
});

test("a feed logged late, with its start moved before a quick Done, stays", () => {
  const d = log(), s = END + 60 * MIN;
  op(d, s, "feed", { side: "R" }); op(d, s + 5 * SEC, "nudge", { field: "at", by: -15 }); op(d, s + 10 * SEC, "end");
  assert.equal(d.feeds.length, 3);
});

test("undo brings a dropped feed back, still in progress", () => {
  const d = log(), s = END + 60 * MIN;
  op(d, s, "feed", { side: "R" }); op(d, s + 10 * SEC, "end"); op(d, s + 20 * SEC, "undo");
  assert.equal(d.feeds.length, 3);
  assert.equal(d.feeds.at(-1).end, undefined);
});

test("a double tap on the Done that drops a feed starts nothing, also on an empty log", () => {
  for (const d of [log(), parse(null)]) {
    const n = d.feeds.length, s = END + 60 * MIN;
    for (const side of ["R", "L"]) {
      op(d, s, "feed", { side }); op(d, s + 5 * SEC, "end");
      assert.equal(op(d, s + 6 * SEC, "feed", { side }), false);
      assert.equal(d.feeds.length, n);
      op(d, s + 7 * SEC, "undo"); op(d, s + 8 * SEC, "delete", { id: String(s) });
    }
  }
});

test("delete takes out only the feed with that id, and undo brings it back", () => {
  const d = log();
  assert.equal(op(d, END + MIN, "delete", { id: "123" }), false);
  assert.equal(op(d, END + MIN, "delete", {}), false);
  assert.equal(op(d, END + MIN, "delete", { id: String(T) }), true);
  assert.equal(d.feeds.length, 1);
  assert.equal(allFeeds(d).length, 1); // not in history either
  assert.equal(op(d, END + 2 * MIN, "delete", { id: String(T) }), false); // a repeat takes no other feed
  op(d, END + 3 * MIN, "undo");
  assert.deepEqual(d.feeds, log().feeds);
});

test("the trash deletes the feed on screen in every size, also if the other phone logged one since", async () => {
  for (const family of ["small", "medium", "large", "extraLarge", "extraWide"]) {
    const d = log(), p = phone(d, END + 20 * MIN);
    p.ctx.family = family;
    await p.w.load(p.ctx); await p.tap("fix"); await p.tap("reset");
    assert.equal(d.feeds.length, 2); // it only asks
    const tree = p.shown(family), id = String(T);
    assert.match(tree, /Last: 12:00 · Left/);
    assert.ok(tree.includes(`"action":"remove","args":{"id":"${id}"}`));
    op(d, p.ctx.now, "feed", { side: "R" });
    await p.tap("remove", { id });
    assert.deepEqual(d.feeds.map(f => f.side), ["R", "R"]);
    assert.doesNotMatch(p.shown(family), /Delete\?/);
    await p.tap("remove", { id: String(d.feeds[0].t) }); // the question is closed: nothing happens
    assert.equal(d.feeds.length, 2);
  }
});

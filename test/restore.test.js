import test from "node:test";
import assert from "node:assert/strict";
import { apply, parse } from "../api/feeds.js";
import { allFeeds } from "../api/history.js";

const MIN = 60000, T = 1798000000000;
const make = n => Array.from({ length: n }, (_, i) => ({ at: T + i * 60 * MIN, side: i % 2 ? "R" : "L", t: T + i * 60 * MIN, end: T + i * 60 * MIN + 12 * MIN }));

test("restore brings back a reset log and keeps a feed started since", () => {
  const feeds = make(30), d = parse({ feeds }), now = T + 31 * 60 * MIN;
  apply(d, { op: "reset" }, now);
  apply(d, { op: "feed", side: "L" }, now + MIN);
  const live = d.feeds[0];
  assert.equal(apply(d, { op: "restore" }, now + 2 * MIN), true);
  assert.deepEqual(d.feeds, [...feeds, live]);
  assert.deepEqual(d.history, []);
  assert.equal(apply(d, { op: "restore" }, now + 3 * MIN), false);
  apply(d, { op: "end" }, now + 15 * MIN);
  assert.equal(d.feeds.at(-1).end, now + 15 * MIN);
});

test("undoing a restore loses nothing, and it can be restored again", () => {
  const d = parse({ feeds: make(5) }), now = T + 6 * 60 * MIN;
  apply(d, { op: "reset" }, now);
  apply(d, { op: "feed", side: "R" }, now + MIN);
  apply(d, { op: "restore" }, now + 2 * MIN);
  apply(d, { op: "undo" }, now + 3 * MIN);
  assert.equal(d.feeds.length, 1);
  assert.equal(allFeeds(d).length, 6);
  apply(d, { op: "restore" }, now + 4 * MIN);
  assert.equal(d.feeds.length, 6);
});

test("restore respects the 200 limit, keeps the rest in history, and survives undo", () => {
  const all = make(250), d = parse({ feeds: all.slice(249), history: all.slice(0, 249) }), now = T + 251 * 60 * MIN;
  apply(d, { op: "restore" }, now);
  assert.deepEqual(d.feeds, all.slice(50));
  assert.deepEqual(d.history, all.slice(0, 50));
  assert.equal(apply(d, { op: "restore" }, now), false);
  apply(d, { op: "undo" }, now + MIN);
  assert.equal(d.feeds.length, 1);
  assert.deepEqual(allFeeds(d), all);
});

test("restore does nothing on an empty history", () => {
  assert.equal(apply(parse({ feeds: make(3) }), { op: "restore" }, T + 9e7), false);
  assert.equal(apply(parse(null), { op: "restore" }, T), false);
});

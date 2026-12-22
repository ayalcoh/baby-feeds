import test from "node:test";
import assert from "node:assert/strict";
import { apply, parse } from "../api/feeds.js";

const T = Date.UTC(2026, 11, 21, 16, 0), END = T + 18 * 60000;
const log = () => parse({ feeds: [{ at: T, side: "L", t: T, end: END }] });

test("a tap on the same side just after Done is ignored", () => {
  const d = log();
  assert.equal(apply(d, { op: "feed", side: "L" }, END + 3000), false);
  assert.equal(d.feeds.length, 1);
});
test("a quick switch to the other side still starts a feed", () => {
  const d = log();
  assert.equal(apply(d, { op: "feed", side: "R" }, END + 3000), true);
  assert.equal(d.feeds.length, 2);
});
test("the same side starts normally after 10 seconds", () => {
  const d = log();
  assert.equal(apply(d, { op: "feed", side: "L" }, END + 10000), true);
  assert.equal(d.feeds.length, 2);
});

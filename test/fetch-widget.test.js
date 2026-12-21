import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";

const source = readFileSync("widget/widget.js", "utf8");
const MIN = 60000, now = Date.UTC(2026, 5, 1, 1);

function phone(reply, id = "test-household") {
  const calls = [], runtime = {};
  for (const name of "HStack VStack ZStack Circle Capsule Text Button List Header Spacer Icon Progress Link Gauge".split(" "))
    runtime[name] = (...args) => ({ name, args });
  runtime.fetch = async (url, init) => { calls.push({ url, method: init?.method ?? "GET" }); return { ok: true, status: 200, json: async () => structuredClone(reply), text: async () => "" }; };
  vm.runInNewContext(source.replace('"YOUR_HOUSEHOLD_ID"', JSON.stringify(id)), runtime);
  const ctx = { now, family: "medium", timeZone: "UTC", width: 342, height: 162, state: structuredClone(runtime.widget.initialState) };
  return { w: runtime.widget, ctx, calls };
}

test("the repo holds no household ID, and the placeholder fails loudly", async () => {
  assert.match(source, /const HOUSEHOLD = "YOUR_HOUSEHOLD_ID";/);
  const { w, ctx } = phone({ feeds: [] }, "YOUR_HOUSEHOLD_ID");
  await assert.rejects(w.load(ctx), /Household ID missing/);
});

test("tapping the ring and opening the pencil load the shared log", async () => {
  const feeds = [{ at: now - 30 * MIN, end: now - 10 * MIN, side: "L", t: now - 30 * MIN }];
  const { w, ctx, calls } = phone({ feeds, undoUntil: 0 });
  await w.actions.refresh(ctx);
  assert.equal(ctx.state.feeds.length, 1);
  await w.actions.fix(ctx);
  assert.equal(calls.length, 2);
  assert.ok(calls.every(c => c.method === "GET" && c.url.includes("h=test-household")));
  assert.equal(ctx.state.fix.fam, "medium");
  assert.match(JSON.stringify(w.render(ctx)), /"action":"refresh"/);
});

test("background reloads ask for the shortest interval iOS allows", () => {
  const { w } = phone({ feeds: [] });
  assert.equal(w.refreshMinutes, 5);
});

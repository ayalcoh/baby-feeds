import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFileSync } from "node:fs";
import { parse, apply, view } from "../api/feeds.js";
import { page } from "../api/history.js";

const MIN = 60000, now = Date.UTC(2026, 5, 1, 1);
const feed = minutes => ({ at: now + minutes * MIN, end: now + (minutes + 20) * MIN, side: "L" });
function phone(log) {
  const ctx = { now, family: "medium", timeZone: "UTC", width: 340, height: 160, state: {} };
  const runtime = {};
  for (const name of "HStack VStack ZStack Circle Capsule Text Button List Header Spacer Icon Progress Link Gauge".split(" "))
    runtime[name] = (...args) => ({ name, args });
  runtime.fetch = async (url, options) => {
    if (options.method === "POST") apply(log, Object.fromEntries(new URL(url).searchParams), ctx.now);
    return { ok: true, json: () => structuredClone(view(log, ctx.now)) };
  };
  vm.runInNewContext(readFileSync("widget/widget.js", "utf8") + "\nthis.info = info;", runtime);
  const w = runtime.widget;
  return { w, ctx, info: () => runtime.info(ctx), tap: (action, args) => w.actions[action](ctx, args) };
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
  assert.equal(b.info().nextAt, now + 135 * MIN);
  for (const family of ["small","medium","large","extraLarge","extraWide"]) {
    const render = () => JSON.stringify(b.w.render({ ...b.ctx, family }));
    assert.match(render(), /Top-up · 03:15/);
    assert.match(render(), /Regular · 04:00/);
  }
  const id = String(now);
  await b.tap("classify", { id, kind: "topup" });
  await a.w.load(a.ctx);
  assert.equal(a.info().summary, "1 feed · 1 top-up · 24h");
  assert.equal(a.info().nextAt, now + 135 * MIN);
  assert.match(page(log.feeds, a.ctx.now), /Top-up/);
  assert.ok(a.w.timeline(a.ctx).some(e => e.at === a.info().nextAt + 1000));
  await a.tap("classify", { id, kind: "regular" });
  assert.equal(a.info().nextAt, now + 180 * MIN);
  await a.tap("undo");
  assert.equal(a.info().last.kind, "topup");
  a.ctx.now += 15 * MIN;
  await a.tap("feed");
  await a.tap("end");
  await b.tap("classify", { id, kind: "regular" });
  assert.equal(log.feeds.at(-1).kind, "pending");
});

test("suggestion boundaries and legacy clients", () => {
  for (const [gap, duration, suggest, expected] of [[60,10,"1",true],[61,5,"1",false],[30,10.01,"1",false],[15,5,undefined,false]]) {
    const log = parse({ feeds: [feed(-20-gap), { at: now }] });
    apply(log, { op: "end", suggest }, now + duration * MIN);
    assert.equal(log.feeds.at(-1).kind === "pending", expected);
  }
});

test("rolling window across midnight, milestones and expiry in all layouts", async () => {
  for (let n = 7; n <= 13; n++) {
    const log = parse({ feeds: [feed(-1440), ...Array.from({length:n-1}, (_, k) => feed((k-n+1)*100)), {at:now,side:"R"}] });
    const { w, ctx, info, tap } = phone(log);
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
    assert.ok(!info().cheering);
    ctx.now = log.feeds[1].at + 1440 * MIN;
    assert.equal(info().count, n-1);
  }
});

test("a stale choice cannot override the other parent or replay a milestone", async () => {
  const log = parse({ feeds: [...Array.from({length:7}, (_, k) => feed(-645+k*100)),
    {at:now, side:"L", end:now+MIN, kind:"pending"}] });
  const {ctx, w, tap, info} = phone(log);
  ctx.now += MIN;
  await w.load(ctx);
  const args = {id:String(now), from:"pending"};
  await tap("classify", {...args, kind:"regular"});
  assert.ok(info().cheering);
  await tap("classify", {...args, kind:"topup"});
  assert.equal(info().last.kind, "regular");
  const later = log.feeds[0].at + 1440 * MIN;
  apply(log, {op:"feed"}, later);
  apply(log, {op:"end"}, later + MIN);
  ctx.now = later + MIN;
  await w.load(ctx);
  assert.equal(info().count, 8);
  assert.ok(!info().cheering);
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
    let links = 0;
    function visit(node) {
      if (Array.isArray(node)) return node.forEach(visit);
      if (!node?.args) return;
      if (node.name === "Button") buttons.push(node.args[0]);
      if (node.name === "Link" && node.args[0].includes("/api/history")) links++;
      visit(node.args);
    }
    visit(tree);
    assert.equal(links, 1);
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
  assert.equal(controls()[1].hidden, true);
  await tap("undo");
  assert.equal(ctx.state.feeds.length, 1);
});

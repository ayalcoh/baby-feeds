import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as webpush from "web-push";
import { parse } from "../api/feeds.js";
import { execute } from "../lib/connector.js";
import { act, alertLink, createAlert, isNight, phoneId, REPEATS, ring, TOPIC, validLink, vapid } from "../lib/alert.js";

const MIN = 60000, HOUR = 60 * MIN, T = Date.UTC(2026, 11, 31, 10); // 12:00 in Israel
const env = { VERCEL_ENV: "production", HOUSEHOLD_ID: "test-household" };
const phone = n => ({ endpoint: "https://web.push.apple.com/" + n, keys: { p256dh: "p".repeat(87), auth: "a".repeat(22) } });
function setup(fail) {
  let d = parse(null), saved = { phones: [], ack: null }; const sent = [], pushed = [], s = { now: T };
  const queue = async (topic, message, o) => { if (fail) throw new Error("down"); if (!sent.some(m => m.key && m.key === o.idempotencyKey)) sent.push({ topic, message, key: o.idempotencyKey, o, at: s.now + o.delaySeconds * 1000 }); };
  const store = { read: async () => structuredClone(d), write: async x => { d = structuredClone(x); }, now: () => s.now, alert: createAlert(env, queue) };
  const alerts = { read: async () => structuredClone(saved), write: async x => { saved = structuredClone(x); } };
  const reply = { error: null };
  const send = async (_, p, body) => { if (reply.error) throw reply.error; pushed.push({ to: p.endpoint, ...JSON.parse(body).notification }); };
  return { sent, pushed, reply, log: () => d, saved: () => saved,
    run: (ms, tool, input = {}) => { s.now = ms; return execute(store, tool, input); },
    act: (ms, q) => { s.now = ms; return act(env, d.feeds, alerts, q, { now: ms, queue }); },
    ring: (ms, message) => { s.now = ms; return ring(env, d.feeds, alerts, message, { now: ms, queue, send }); } };
}
const quietly = async f => { const old = console.error, lines = []; console.error = x => lines.push(x); try { await f(); } finally { console.error = old; } return lines; };

test("each feed queues one alert 4 hours from its start; only the last feed's alert rings", async () => {
  const x = setup(); await x.act(T, { op: "on", k: alertLink(env, T).split("k=")[1], sub: phone(1) });
  await x.run(T, "log_feed", { side: "L" }); await x.run(T + 20 * MIN, "end_feed");
  await x.run(T + 2 * HOUR, "log_feed", { side: "R" });
  assert.deepEqual(x.sent.map(m => m.at), [T + 4 * HOUR, T + 6 * HOUR]);
  assert.ok(x.sent.every(m => m.topic === TOPIC && m.o.retentionSeconds > m.o.delaySeconds));
  assert.equal(await x.ring(T + 4 * HOUR, x.sent[0].message), "old"); assert.equal(x.pushed.length, 0);
  assert.equal(await x.ring(T + 6 * HOUR, x.sent[1].message), "day"); assert.equal(x.pushed.length, 1);
});

test("a top-up keeps the earlier alert, once; a time fix moves it; pause and reads queue nothing", async () => {
  const x = setup();
  await x.run(T, "log_feed", { side: "L" });
  await x.run(T + MIN, "pause_feed"); await x.run(T + 2 * MIN, "resume_feed"); await x.run(T + 3 * MIN, "read_feeds");
  await x.run(T + 20 * MIN, "end_feed"); assert.equal(x.sent.length, 1);
  await x.run(T + HOUR, "log_feed", { side: "R" }); await x.run(T + HOUR + 3 * MIN, "end_feed");
  assert.equal(x.sent.filter(m => m.at === T + 4 * HOUR).length, 1);
  assert.equal(await x.ring(T + 4 * HOUR, x.sent[0].message), "day");
  await x.run(T + 4.5 * HOUR, "log_feed", { side: "R" }); await x.run(T + 4.5 * HOUR + MIN, "nudge_feed", { field: "at", by: -5 });
  assert.equal(x.sent.at(-1).at, T + 8.5 * HOUR - 5 * MIN);
});

test("an emptied log rings nothing", async () => {
  const x = setup();
  await x.run(T, "log_feed", { side: "L" }); await x.run(T + 20 * MIN, "end_feed"); await x.run(T + 30 * MIN, "reset_log");
  assert.equal(await x.ring(T + 4 * HOUR, x.sent[0].message), "old");
});

test("night is 22:00 to 08:00 in Israel; a night alert repeats until confirmed or a new feed", async () => {
  assert.deepEqual([21.99, 22, 31.99, 32].map(h => isNight(T + (h - 12) * HOUR)), [false, true, true, false]);
  const k = alertLink(env, T).split("k=")[1], N = T + 12 * HOUR; // 00:00
  const x = setup(); await x.act(T, { op: "on", k, sub: phone(1) }); await x.run(N - 4 * HOUR, "log_feed", { side: "L" });
  assert.equal(await x.ring(N, x.sent[0].message), "night");
  assert.equal(x.sent[1].at, N + 2 * MIN);
  assert.equal(await x.ring(N + 2 * MIN, x.sent[1].message), "night"); assert.equal(x.pushed.length, 2);
  assert.match(x.pushed[1].navigate, new RegExp("ack=" + (N - 4 * HOUR) + "$"));
  assert.equal((await x.act(N + 3 * MIN, { op: "ack", start: N - 4 * HOUR, sub: phone(1) })).status, 200);
  assert.equal(await x.ring(N + 4 * MIN, x.sent[2].message), "confirmed"); assert.equal(x.sent.length, 3);
  assert.equal(await x.ring(N, { start: N - 4 * HOUR, n: REPEATS + 1 }), "done");
  await x.run(N + 5 * MIN, "log_feed", { side: "R" });
  assert.equal(await x.ring(N + 6 * MIN, x.sent[2].message), "old");
});

test("an unanswered day alert becomes a must at 22:00, also if it was confirmed by day", async () => {
  const x = setup(); await x.act(T, { op: "on", k: alertLink(env, T).split("k=")[1], sub: phone(1) });
  await x.run(T, "log_feed", { side: "L" }); await x.ring(T + 4 * HOUR, x.sent[0].message);
  assert.equal(x.sent[1].at, T + 10 * HOUR);
  await x.act(T + 5 * HOUR, { op: "ack", start: T, sub: phone(1) });
  assert.equal(await x.ring(T + 10 * HOUR, x.sent[1].message), "night");
});

test("a phone joins only with a valid link, can turn its own alert off and on, and test itself", async () => {
  const x = setup(), k = alertLink(env, T).split("k=")[1];
  for (const bad of ["", "x", k.slice(0, -1) + (k.endsWith("A") ? "B" : "A"), (T + 9e8) + k.slice(13)]) assert.equal((await x.act(T, { op: "on", k: bad, sub: phone(1) })).status, 403);
  assert.equal((await x.act(T + 49 * HOUR, { op: "on", k, sub: phone(1) })).status, 403);
  assert.equal((await x.act(T, { op: "state", k, sub: phone(1) })).status, 403);
  for (const endpoint of ["https://evil.example/1", "http://web.push.apple.com/1", "https://web.push.apple.com.evil.example/1"])
    assert.equal((await x.act(T, { op: "on", k, sub: { ...phone(1), endpoint } })).status, 400);
  await x.run(T, "log_feed", { side: "L" });
  assert.deepEqual((await x.act(T, { op: "on", k, sub: phone(1) })).body, { on: true, next: T + 4 * HOUR });
  await x.act(T, { op: "on", k, sub: phone(2) });
  assert.equal(x.sent.length, 1);
  assert.equal((await x.act(T + 90 * HOUR, { op: "off", sub: phone(1) })).body.on, false);
  await x.ring(T + 4 * HOUR, x.sent[0].message); assert.deepEqual(x.pushed.map(p => p.to), [phone(2).endpoint]);
  assert.equal((await x.act(T + 91 * HOUR, { op: "on", sub: phone(1) })).body.on, true);
  await x.act(T, { op: "test", sub: phone(1) });
  assert.deepEqual(x.sent.at(-1).message, { test: phoneId(phone(1).endpoint) });
  assert.equal(await x.ring(T, x.sent.at(-1).message), "test"); assert.equal(x.pushed.at(-1).to, phone(1).endpoint);
});

test("a failed queue never loses the feed; a failed push is tried again; a removed phone is dropped", async () => {
  const down = setup(true);
  await quietly(() => down.run(T, "log_feed", { side: "L" })); assert.equal(down.log().feeds.length, 1);
  const x = setup(); await x.act(T, { op: "on", k: alertLink(env, T).split("k=")[1], sub: phone(1) }); await x.run(T, "log_feed", { side: "L" });
  x.reply.error = Object.assign(new Error(phone(1).endpoint), { statusCode: 500 });
  const lines = await quietly(() => assert.rejects(x.ring(T + 4 * HOUR, x.sent[0].message)));
  assert.deepEqual(lines, ["ring: status 500"]);
  x.reply.error.statusCode = 410; await quietly(() => x.ring(T + 4 * HOUR, x.sent[0].message));
  assert.equal(x.saved().phones.length, 0);
});

test("the keys are stable, usable, and hide the household ID; a preview has none", async () => {
  const v = vapid(env); assert.deepEqual(v, vapid(env));
  const real = { endpoint: phone(1).endpoint, keys: { p256dh: vapid({ ...env, HOUSEHOLD_ID: "other" }).publicKey, auth: "a".repeat(22) } };
  const r = await webpush.generateRequestDetails(real, "x", { vapidDetails: v, TTL: 60, urgency: "high" });
  assert.ok(r.headers.Authorization && r.body.length);
  assert.ok(!JSON.stringify([v, alertLink(env)]).includes(env.HOUSEHOLD_ID));
  const preview = { ...env, VERCEL_ENV: "preview" };
  assert.equal(vapid(preview), null); assert.equal(alertLink(preview), null); assert.equal(validLink(preview, alertLink(env).split("k=")[1]), false);
  await createAlert(preview, () => assert.fail("queued"))([], [{ at: T }], T);
});

test("vercel.json sends the queue to api/ring.js", async () => {
  const { functions } = JSON.parse(readFileSync(new URL("../vercel.json", import.meta.url)));
  assert.equal(functions["api/ring.js"].experimentalTriggers[0].topic, TOPIC);
  assert.equal(typeof (await import("../api/ring.js")).POST, "function");
});

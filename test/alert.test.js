import test from "node:test";
import assert from "node:assert/strict";
import { parse } from "../api/feeds.js";
import { execute } from "../lib/connector.js";
import { alertFor, alertTopic, createAlert, isNight } from "../lib/alert.js";

const MIN = 60000, HOUR = 60 * MIN, T = Date.UTC(2026, 11, 31, 10); // 12:00 in Israel
const env = { VERCEL_ENV: "production", ALERT_TOPIC: "test-topic-0123456789abcdef" };
function setup(reply = { ok: true }) {
  let d = parse(null); const sent = [], s = { now: T };
  const alert = createAlert(env, async (url, o) => { sent.push({ url, ...o }); if (reply instanceof Error) throw reply; return reply; });
  const store = { read: async () => structuredClone(d), write: async x => { d = structuredClone(x); }, now: () => s.now, alert };
  return { sent, s, log: () => d, run: (ms, tool, input = {}) => { s.now = ms; return execute(store, tool, input); } };
}
const at = m => +m.headers.At * 1000;

test("a feed schedules one alert 4 hours from its start, and the next feed replaces it", async () => {
  const { sent, run } = setup();
  await run(T, "log_feed", { side: "L" });
  await run(T + 20 * MIN, "end_feed");
  await run(T + 2 * HOUR, "log_feed", { side: "R" });
  assert.deepEqual(sent.map(at), [T + 4 * HOUR, T + 6 * HOUR]);
  assert.equal(new Set(sent.map(m => m.headers["X-Sequence-ID"])).size, 1);
});

test("a top-up puts the earlier alert back; a time fix moves it; pause and reads send nothing", async () => {
  const { sent, run } = setup();
  await run(T, "log_feed", { side: "L" });
  await run(T + MIN, "pause_feed"); await run(T + 2 * MIN, "resume_feed"); await run(T + 3 * MIN, "read_feeds");
  assert.equal(sent.length, 1);
  await run(T + 20 * MIN, "end_feed");
  await run(T + HOUR, "log_feed", { side: "R" }); await run(T + HOUR + 3 * MIN, "end_feed");
  assert.equal(at(sent.at(-1)), T + 4 * HOUR);
  await run(T + 2 * HOUR, "log_feed", { side: "R" }); await run(T + 2 * HOUR + MIN, "nudge_feed", { field: "at", by: -5 });
  assert.equal(at(sent.at(-1)), T + 6 * HOUR - 5 * MIN);
});

test("an emptied log cancels the alert, and undo sets it again", async () => {
  const { sent, run } = setup();
  await run(T, "log_feed", { side: "L" }); await run(T + 20 * MIN, "end_feed");
  await run(T + 30 * MIN, "reset_log");
  assert.equal(sent.at(-1).method, "DELETE");
  await run(T + 31 * MIN, "undo_feed");
  assert.equal(at(sent.at(-1)), T + 4 * HOUR);
});

test("the due time decides day or night, 22:00 to 08:00 in Israel", () => {
  const due = h => T + (h - 12) * HOUR, say = h => alertFor([{ at: due(h) - 4 * HOUR }], due(h) - HOUR).title;
  assert.deepEqual([21.99, 22, 31.99, 32].map(h => isNight(due(h))), [false, true, true, false]);
  assert.equal(say(21), "Maybe offer a feed"); assert.equal(say(26), "Wake to feed");
  assert.equal(alertFor([{ at: T }], T + 5 * HOUR), null);
});

test("a failed alert never loses the feed", async () => {
  const quiet = console.error; console.error = () => {};
  try { for (const reply of [new Error("down"), { ok: false, status: 500 }]) {
    const { log, run } = setup(reply);
    await run(T, "log_feed", { side: "L" });
    assert.equal(log().feeds.length, 1);
  } } finally { console.error = quiet; }
});

test("no topic, a short one or a production topic in a preview sends nothing", async () => {
  assert.equal(alertTopic({ VERCEL_ENV: "production", ALERT_TOPIC: "short" }), null);
  assert.equal(alertTopic({ VERCEL_ENV: "preview", ALERT_TOPIC: env.ALERT_TOPIC }), null);
  await createAlert({}, () => assert.fail("sent"))([], [{ at: T }], T);
});

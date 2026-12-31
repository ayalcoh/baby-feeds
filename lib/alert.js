// A push alert with sound, 4 hours after the start of the last regular feed, day and night.
// ntfy holds one scheduled alert per topic: a new feed replaces it, and a log with no feed cancels it.
// At night it then rings again and again, like an alarm clock, until a parent stops it or a feed starts. Those repeats
// wait on a Vercel queue, not in ntfy: api/ring.js reads the log before each one, so there is nothing to cancel.
import { createHmac, timingSafeEqual } from "node:crypto";
import { storageConfig } from "./storage.js";

const MIN = 60000, HOUR = 60 * MIN;
export const ALERT_AFTER = 4 * HOUR;
const SOON = 15000; // ntfy refuses a delay under 10 seconds
const ID = "next-feed";
export const TOPIC = "night-repeat"; // the same name is in vercel.json
// Minutes from one ring to the next. ntfy passes on 10 messages at once for a topic and then one per 6 minutes, and
// drops the rest without a word, so more rings than this would not reach the phone.
export const GAPS = [1, 1, 1, 1, 1, 1, 1, 1, 1, 7, 7, 7];
const SITE = "https://baby-feeds-opal.vercel.app";
const TZ = "Asia/Jerusalem";
const HOURS = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" });
const hourAt = ms => +HOURS.format(new Date(ms));
export const isNight = ms => { const h = hourAt(ms); return h >= 22 || h < 8; };

// The last regular feed sets the alert, as it sets the reminder in the widget: a top-up does not move it.
export const startOf = feeds => feeds.findLast(f => f.kind !== "topup" && f.kind !== "pending")?.at ?? null;
export function alertFor(feeds, now) {
  const start = startOf(feeds), at = start == null ? 0 : start + ALERT_AFTER;
  if (at < now + SOON) return null;
  return isNight(at) ? { at, title: "Wake to feed", body: "4 hours since the last feed", priority: 5 }
    : { at, title: "Maybe offer a feed", body: "4 hours since the last feed", priority: 4 };
}

// The topic is the only key to the alerts, so it is long, random and never in the code. Previews need their own.
export function alertTopic(env) {
  const topic = env.VERCEL_ENV === "production" ? env.ALERT_TOPIC : env.PREVIEW_ALERT_TOPIC;
  return /^[A-Za-z0-9_-]{24,64}$/.test(topic ?? "") ? topic : null;
}

// The link that a tap on a night alert opens. It can only stop the repeats of that one alert.
const sign = (env, start) => createHmac("sha256", storageConfig(env).id).update("stop:" + start).digest("base64url");
export const stopLink = (env, start) => SITE + "/stop?a=" + start + "." + sign(env, start);
export function stopStart(env, a) {
  const [, start, mac] = /^(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(a ?? "") ?? [];
  return mac && storageConfig(env) && timingSafeEqual(Buffer.from(mac), Buffer.from(sign(env, start))) ? +start : null;
}

const post = (send, topic, alert, headers) => send("https://ntfy.sh/" + topic, { method: "POST", signal: AbortSignal.timeout(3000), body: alert.body,
  headers: { Title: alert.title, Priority: String(alert.priority), ...headers } });
const enqueue = async (...args) => (await import("@vercel/queue")).send(...args);
const within = (ms, p) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error("timeout")), ms); })]).finally(() => clearTimeout(t)); };
// The key drops a second message for the same start, for example when a top-up ends and the earlier feed counts again.
const later = (queue, start, n, seconds) => within(3000, queue(TOPIC, { start, n }, { delaySeconds: seconds, retentionSeconds: seconds + 3600, idempotencyKey: start + "-" + n }));
// The first repeat: a minute after a night alert, or at 22:00 after a day alert, when a feed becomes a must.
const firstRepeat = at => { if (isNight(at)) return at + MIN; let t = Math.ceil(at / MIN) * MIN; while (!isNight(t)) t += MIN; return t; };

// Call after the log is saved. A failure here never fails the feed: it is only logged, without the topic.
export function createAlert(env, send = fetch, queue = enqueue) {
  const topic = alertTopic(env);
  return async (before, after, now) => {
    if (!topic || !storageConfig(env) || startOf(before) === startOf(after)) return;
    const next = alertFor(after, now), start = startOf(after);
    const quiet = p => p.then(r => { if (r?.ok === false) console.error("alert: status " + r.status); }, e => console.error("alert: " + (e?.name ?? "failed")));
    await Promise.all([
      quiet(next
        ? post(send, topic, next, { "X-Sequence-ID": ID, At: String(Math.round(next.at / 1000)), ...(isNight(next.at) ? { Click: stopLink(env, start) } : {}) })
        : send("https://ntfy.sh/" + topic + "/" + ID, { method: "DELETE", signal: AbortSignal.timeout(3000) })),
      next && quiet(later(queue, start, 1, Math.ceil((firstRepeat(next.at) - now) / 1000))),
    ]);
  };
}

// Runs when a queued repeat arrives. store: read() and write() of { stopped }, the start whose alert a parent stopped.
export async function ring(env, feeds, store, { start, n }, { now = Date.now(), send = fetch, queue = enqueue } = {}) {
  const topic = alertTopic(env);
  if (!topic || start == null || start !== startOf(feeds) || !isNight(now)) return "old";
  if ((await store.read()).stopped === start) return "stopped";
  if (n <= GAPS.length - 1) await later(queue, start, n + 1, GAPS[n] * 60);
  const r = await post(send, topic, { title: "Wake to feed", body: "Time for the night feed. Tap to stop the ringing.", priority: 5 }, { Click: stopLink(env, start) });
  if (!r.ok) console.error("ring: status " + r.status); // the next repeat is the retry
  return "rang";
}

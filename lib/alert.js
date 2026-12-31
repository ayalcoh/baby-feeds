// Our own push alert with sound, 4 hours after the start of the last regular feed, day and night.
// Each new start puts one delayed message on a Vercel queue. When it arrives (api/ring.js), the log is read again
// and the phones ring only if that feed is still the last one, so nothing has to be cancelled.
// By day it rings once. At night it repeats until a parent confirms it or a feed starts.
import { createECDH, createHash, createHmac, timingSafeEqual } from "node:crypto";
import { storageConfig } from "./storage.js";

const MIN = 60000, HOUR = 60 * MIN;
export const ALERT_AFTER = 4 * HOUR;
export const TOPIC = "next-feed"; // the same name is in vercel.json
export const REPEAT_S = 120, REPEATS = 15;
const SOON = 15000;
const LINK_MS = 48 * HOUR;
const SITE = "https://baby-feeds-opal.vercel.app";
const TZ = "Asia/Jerusalem";
const HOURS = new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" });
export const isNight = ms => { const h = +HOURS.format(new Date(ms)); return h >= 22 || h < 8; };
const nextNight = ms => { let t = Math.ceil(ms / MIN) * MIN; while (!isNight(t)) t += MIN; return t; };

// The last regular feed sets the alert, as it sets the reminder in the widget: a top-up does not move it.
export const startOf = feeds => feeds.findLast(f => f.kind !== "topup" && f.kind !== "pending")?.at ?? null;

// Every key comes from the household ID, so there is nothing to set up or copy, and the ID itself never leaves the server.
const derive = (env, use) => { const id = storageConfig(env)?.id; return id ? createHmac("sha256", id).update("alerts:" + use).digest() : null; };
export function vapid(env) {
  const secret = derive(env, "vapid"); if (!secret) return null;
  const ec = createECDH("prime256v1"); ec.setPrivateKey(secret);
  return { subject: SITE, publicKey: ec.getPublicKey("base64url"), privateKey: secret.toString("base64url") };
}
const sign = (env, until) => createHmac("sha256", derive(env, "link")).update(String(until)).digest("base64url");
export function alertLink(env, now = Date.now()) {
  if (!storageConfig(env)) return null;
  const until = now + LINK_MS;
  return SITE + "/alerts?k=" + until + "." + sign(env, until);
}
export function validLink(env, k, now = Date.now()) {
  const [, until, mac] = /^(\d{13})\.([A-Za-z0-9_-]{43})$/.exec(k ?? "") ?? [];
  return !!mac && !!storageConfig(env) && +until > now && timingSafeEqual(Buffer.from(mac), Buffer.from(sign(env, until)));
}

const enqueue = async (...args) => (await import("@vercel/queue")).send(...args);
const within = (ms, p) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error("timeout")), ms); })]).finally(() => clearTimeout(t)); };
// The key drops a second message for the same start, for example when a top-up ends and the earlier feed counts again.
const later = (queue, start, n, seconds) => within(3000, queue(TOPIC, { start, n }, { delaySeconds: seconds, retentionSeconds: seconds + 3600, idempotencyKey: `${start}-${n}` }));

export function schedule(queue, feeds, now) {
  const start = startOf(feeds), wait = start == null ? 0 : start + ALERT_AFTER - now;
  return wait < SOON ? null : later(queue, start, 0, Math.ceil(wait / 1000));
}

// Call after the log is saved. A failure here never fails the feed: it is only logged.
export function createAlert(env, queue = enqueue) {
  return async (before, after, now) => {
    if (!storageConfig(env) || startOf(before) === startOf(after)) return;
    try { await schedule(queue, after, now); } catch (e) { console.error("alert: " + (e?.name ?? "failed")); }
  };
}

const TEXT = {
  night: ["הגיע הזמן להאכיל", "עברו 4 שעות מההנקה האחרונה. נגיעה כאן עוצרת את הצלצול."],
  day: ["אולי להציע הנקה?", "עברו 4 שעות מההנקה האחרונה."],
  test: ["ההתראה עובדת", "כך תישמע התזכורת להנקה."],
};
// The format of Declarative Web Push: the iPhone can show it even if the service worker is gone.
const payload = (kind, start) => JSON.stringify({ web_push: 8030, notification: { title: TEXT[kind][0], body: TEXT[kind][1], lang: "he", dir: "rtl", silent: false,
  navigate: SITE + "/alerts" + (kind === "night" ? "?ack=" + start : "") } });
// No push topic: with one, the iPhone may swap the old message for the new one without a sound.
const push = async (env, phone, body, night) => (await import("web-push")).sendNotification({ endpoint: phone.endpoint, keys: phone.keys }, body,
  { vapidDetails: vapid(env), TTL: night ? 300 : 3600, urgency: "high", timeout: 5000 });

// store: read() and write() of { phones: [{ endpoint, keys, on }], ack: { start, at } | null }
async function sendAll(store, phones, send) {
  const results = await Promise.allSettled(phones.map(send)), gone = new Set();
  results.forEach((r, i) => { if (r.status === "rejected") {
    const status = r.reason?.statusCode;
    if (status === 404 || status === 410) gone.add(phones[i].endpoint);
    console.error("ring: " + (status ? "status " + status : r.reason?.name ?? "failed"));
  } });
  if (gone.size) { const d = await store.read(); d.phones = d.phones.filter(p => !gone.has(p.endpoint)); await store.write(d); }
  return { sent: results.filter(r => r.status === "fulfilled").length, failed: results.length - gone.size > 0 && results.every(r => r.status === "rejected") };
}

// Runs when a queued message arrives. By day it throws when no phone could be reached, so that the queue tries again.
export async function ring(env, feeds, store, message, { now = Date.now(), queue = enqueue, send = push } = {}) {
  const d = await store.read();
  if (message.test) {
    const phone = d.phones.find(p => phoneId(p.endpoint) === message.test);
    if (phone) await sendAll(store, [phone], p => send(env, p, payload("test")));
    return "test";
  }
  const { start, n = 0 } = message, night = isNight(now);
  if (start == null || start !== startOf(feeds)) return "old";
  if (n > REPEATS) return "done";
  if (night && d.ack?.start === start && isNight(d.ack.at)) return "confirmed";
  const { failed } = await sendAll(store, d.phones.filter(p => p.on), p => send(env, p, payload(night ? "night" : "day", start), night));
  // By day once, and again from 22:00, when a feed becomes a must.
  await later(queue, start, n + 1, night ? REPEAT_S : Math.max(1, Math.ceil((nextNight(now) - now) / 1000)));
  if (failed && !night) throw new Error("no phone reached"); // at night the next repeat is the retry
  return night ? "night" : "day";
}

export const phoneId = endpoint => createHash("sha256").update(endpoint).digest("base64url").slice(0, 16);
const isPhone = s => { try {
  const u = new URL(s.endpoint);
  return u.protocol === "https:" && !u.port && u.hostname.endsWith(".push.apple.com") && s.endpoint.length < 1000 &&
    /^[A-Za-z0-9_-]{80,100}$/.test(s.keys.p256dh) && /^[A-Za-z0-9_-]{20,30}$/.test(s.keys.auth);
} catch { return false; } };

// The page's actions. A phone joins with a valid link; after that its own push address is its key.
export async function act(env, feeds, store, q, { now = Date.now(), queue = enqueue } = {}) {
  const s = q?.sub;
  if (!isPhone(s)) return { status: 400 };
  const d = await store.read(), known = d.phones.find(p => p.endpoint === s.endpoint);
  if (!known && !(q.op === "on" && validLink(env, q.k, now))) return { status: 403 };
  let on = known?.on ?? false;
  if (q.op === "on" || q.op === "off") {
    on = q.op === "on";
    const phone = { endpoint: s.endpoint, keys: { p256dh: s.keys.p256dh, auth: s.keys.auth }, on };
    d.phones = [...d.phones.filter(p => p !== known), phone].slice(-6);
    await store.write(d);
    if (on) await schedule(queue, feeds, now); // the feed that is already in the log
  } else if (q.op === "test") {
    await within(3000, queue(TOPIC, { test: phoneId(s.endpoint) }, { delaySeconds: 10, retentionSeconds: 600 }));
  } else if (q.op === "ack") {
    if (q.start === startOf(feeds)) { d.ack = { start: q.start, at: now }; await store.write(d); }
  } else if (q.op !== "state") return { status: 400 };
  const start = startOf(feeds);
  return { status: 200, body: { on, next: start == null ? null : start + ALERT_AFTER } };
}

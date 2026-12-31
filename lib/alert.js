// A push alert with sound, 4 hours after the start of the last regular feed, day and night.
// ntfy holds one scheduled alert per topic: a new feed replaces it, and a log with no feed cancels it.
const HOUR = 3600000;
export const ALERT_AFTER = 4 * HOUR;
const SOON = 15000; // ntfy refuses a delay under 10 seconds
const ID = "next-feed";
const TZ = "Asia/Jerusalem";
const hourAt = ms => +new Intl.DateTimeFormat("en-US", { timeZone: TZ, hour: "numeric", hourCycle: "h23" }).format(new Date(ms));
export const isNight = ms => { const h = hourAt(ms); return h >= 22 || h < 8; };

// The last regular feed sets the alert, as it sets the reminder in the widget: a top-up does not move it.
const startOf = feeds => feeds.findLast(f => f.kind !== "topup" && f.kind !== "pending")?.at ?? null;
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

// Call after the log is saved. A failure here never fails the feed: it is only logged, without the topic.
export function createAlert(env, send = fetch) {
  const topic = alertTopic(env);
  return async (before, after, now) => {
    if (!topic || startOf(before) === startOf(after)) return;
    const next = alertFor(after, now), signal = AbortSignal.timeout(3000);
    try {
      const r = next
        ? await send("https://ntfy.sh/" + topic, { method: "POST", signal, body: next.body,
          headers: { "X-Sequence-ID": ID, At: String(Math.round(next.at / 1000)), Title: next.title, Priority: String(next.priority) } })
        : await send("https://ntfy.sh/" + topic + "/" + ID, { method: "DELETE", signal });
      if (!r.ok) console.error("alert: status " + r.status);
    } catch (e) { console.error("alert: " + (e?.name ?? "failed")); }
  };
}

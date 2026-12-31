// The alert page, /alerts: one phone turns its feeding alert on, off, or tests it. See lib/alert.js.
// GET serves the page, its service worker (sw), manifest (app) and icon, and changes nothing. POST { op: on|off|test|ack|state, sub, k?, start? }.
import { randomBytes } from "node:crypto";
import { act, vapid } from "../lib/alert.js";
import { createAlertStore } from "../lib/alert-store.js";
import { ICON, SW, manifest, page } from "../lib/alert-page.js";
import { read, householdId } from "./feeds.js";

const store = createAlertStore(process.env);

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (!householdId) return res.status(503).end();
  const k = typeof req.query.k === "string" && /^[\w.-]{1,80}$/.test(req.query.k) ? req.query.k : "";
  if (req.method === "GET") {
    const file = req.query.file, type = t => res.setHeader("Content-Type", t);
    if (file === "sw") { type("text/javascript; charset=utf-8"); res.setHeader("Service-Worker-Allowed", "/alerts"); return res.status(200).send(SW); }
    if (file === "app") { type("application/manifest+json; charset=utf-8"); return res.status(200).send(JSON.stringify(manifest(k))); }
    if (file === "icon") { type("image/png"); return res.status(200).send(ICON); }
    const nonce = randomBytes(16).toString("base64");
    type("text/html; charset=utf-8");
    res.setHeader("Content-Security-Policy", `default-src 'self'; script-src 'self' 'nonce-${nonce}'; style-src 'nonce-${nonce}'; frame-ancestors 'none'; base-uri 'none'`);
    return res.status(200).send(page({ k, key: vapid(process.env).publicKey, nonce }));
  }
  if (req.method !== "POST") return res.status(405).end();
  if (!/^application\/json/.test(req.headers["content-type"] ?? "")) return res.status(415).end();
  try {
    const { status, body } = await act(process.env, (await read()).feeds, store, req.body);
    return res.status(status).json(body ?? {});
  } catch (e) {
    console.error("alerts: " + (e?.name ?? "failed"));
    return res.status(500).json({});
  }
}

// /stop?a=...: a tap on a night alert opens this page, and it stops the repeats of that alert. The feed log does not change.
// GET only serves the page (a GET never changes data). The page then sends the POST.
import { randomBytes } from "node:crypto";
import { stopStart } from "../lib/alert.js";
import { createAlertStore } from "../lib/alert-store.js";

const store = createAlertStore(process.env);

const page = nonce => `<!doctype html><html lang="he" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>עצירת הצלצול</title><style nonce="${nonce}">body{margin:0;min-height:100dvh;display:grid;place-content:center;gap:12px;text-align:center;padding:24px;background:#0B0A12;color:#E8B45A;font:20px/1.5 -apple-system,system-ui,sans-serif}
h1{font-size:30px;margin:0}p{margin:0;color:#B9A98C}button{min-height:56px;border:0;border-radius:16px;background:#E8B45A;color:#1A1405;font:inherit;font-weight:700}[hidden]{display:none}</style></head>
<body><h1 id="h">עוצר...</h1><p id="p"></p><button id="b" hidden>ניסיון נוסף</button><script nonce="${nonce}">
const $=i=>document.getElementById(i);
async function go(){$("b").hidden=true;$("h").textContent="עוצר...";$("p").textContent="";
try{const r=await fetch(location.href,{method:"POST"});if(!r.ok)throw 0;$("h").textContent="הצלצול נעצר";$("p").textContent="ההנקה עוד לא נרשמה. מתחילים אותה בווידג'ט."}
catch{$("h").textContent="הצלצול לא נעצר";$("p").textContent="בודקים את החיבור לאינטרנט. גם התחלת הנקה בווידג'ט עוצרת אותו.";$("b").hidden=false}}
$("b").onclick=go;go();</script></body></html>`;

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  const start = stopStart(process.env, req.query.a);
  if (!start) return res.status(404).end();
  if (req.method === "POST") {
    try { await store.write({ stopped: start }); return res.status(200).json({ ok: true }); }
    catch (e) { console.error("stop: " + (e?.name ?? "failed")); return res.status(500).json({}); }
  }
  if (req.method !== "GET") return res.status(405).end();
  const nonce = randomBytes(16).toString("base64");
  res.setHeader("Content-Type", "text/html; charset=utf-8");
  res.setHeader("Content-Security-Policy", `default-src 'none'; connect-src 'self'; script-src 'nonce-${nonce}'; style-src 'nonce-${nonce}'; frame-ancestors 'none'; base-uri 'none'`);
  return res.status(200).send(page(nonce));
}

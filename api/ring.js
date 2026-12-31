// Rings a night alert again. Only the Vercel queue can call this function (see vercel.json).
import { handleCallback } from "@vercel/queue";
import { ring } from "../lib/alert.js";
import { createAlertStore } from "../lib/alert-store.js";
import { read } from "./feeds.js";

const store = createAlertStore(process.env);
export const POST = handleCallback(async message => {
  try { await ring(process.env, (await read()).feeds, store, message); }
  catch (e) { console.error("ring: " + (e?.name ?? "failed")); throw e; }
});

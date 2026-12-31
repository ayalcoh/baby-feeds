// Rings the phones. Only the Vercel queue can call this function (see vercel.json).
import { handleCallback } from "@vercel/queue";
import { ring } from "../lib/alert.js";
import { createAlertStore } from "../lib/alert-store.js";
import { read } from "./feeds.js";

const store = createAlertStore(process.env);
export const POST = handleCallback(async message => { await ring(process.env, (await read()).feeds, store, message); },
  { retry: (_, { deliveryCount }) => deliveryCount >= 10 ? { acknowledge: true } : { afterSeconds: 30 } });

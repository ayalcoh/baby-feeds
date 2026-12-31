import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { apply, view } from "../api/feeds.js";
import { allFeeds } from "../api/history.js";

const kind = z.enum(["regular", "topup"]);
const operations = [
  ["read_feeds", "Read the current shared feeding log and undo window.", {}, null],
  ["read_history", "Read a page of sessions including archived feeds, newest first.",
    { before: z.number().int().positive().optional(), after: z.number().int().positive().optional() }, null],
  ["alert_link", "Get a private link that sets up the feeding alert on a phone. It works for 48 hours. Give it only to the parents.", {}, null],
  ["log_feed", "Start breastfeeding on the specified side now.", { side: z.enum(["L", "R"]) }, "feed"],
  ["end_feed", "End the latest feeding session now (or at the start of a running pause) and check for a possible top-up. A session under 30 seconds is dropped as a mistake; undo brings it back.", {}, "end"],
  ["pause_feed", "Pause the feeding session in progress. The time until it resumes does not count as feeding.", {}, "pause"],
  ["resume_feed", "Resume the paused feeding session.", {}, "resume"],
  ["nudge_feed", "Adjust the latest session's start or end by minutes.",
    { field: z.enum(["at", "end"]), by: z.number().int().refine(n => [-5,-1,1,5].includes(n)) }, "nudge"],
  ["classify_feed", "Choose regular or top-up for the identified latest session.",
    { id: z.string().regex(/^[0-9]{1,16}$/), from: z.enum(["pending", "regular", "topup"]), kind }, "classify"],
  ["delete_feed", "Delete one feed that was logged by mistake. id is its `t` in the log (or `at` if it has no `t`). Undo works for 15 minutes; after that it is gone. Confirm before running.",
    { id: z.string().regex(/^[0-9]{1,16}$/) }, "delete"],
  ["undo_feed", "Undo the last change within the shared 15-minute window.", {}, "undo"],
  ["reset_log", "Archive all current feeds and clear the shared clock. Confirm before running.", {}, "reset"],
  ["restore_log", "Bring archived feeds back into the shared log after a reset, keeping feeds logged since.", {}, "restore"],
];

export async function execute(store, name, input) {
  if (name === "alert_link") return { url: store.alertLink?.() ?? null };
  const op = operations.find(row => row[0] === name)?.[3];
  if (op === undefined) throw new Error("Unknown operation");
  const d = await store.read();
  const now = store.now?.() ?? Date.now();
  if (name === "read_history") {
    const rows = allFeeds(d).reverse();
    const start = input.after ? Math.max(0, rows.filter(f => f.at > input.after).length - 20)
      : input.before ? rows.filter(f => f.at >= input.before).length : 0;
    return { sessions: rows.slice(start, start + 20), more: start + 20 < rows.length, newer: start > 0 };
  }
  const before = d.feeds;
  if (op && apply(d, { ...input, op, suggest: "1" }, now)) { await store.write(d); await store.alert?.(before, d.feeds, now); }
  return view(d, now);
}

export function createServer(store) {
  const server = new McpServer({ name: "feeding-clock", version: "1.0.0" });
  for (const [name, description, fields, op] of operations) {
    server.registerTool(name, {
      description, inputSchema: z.strictObject(fields),
      annotations: { readOnlyHint: !op, destructiveHint: op === "reset" || op === "delete", openWorldHint: false },
    }, async input => {
      try {
        const data = await execute(store, name, input);
        return { structuredContent: data, content: [{ type: "text", text: JSON.stringify(data) }] };
      } catch {
        return { isError: true, content: [{ type: "text", text: "Could not sync. Refresh before retrying." }] };
      }
    });
  }
  return server;
}

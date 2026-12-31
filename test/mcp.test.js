import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { makeHandler } from "../api/mcp.js";
import { parse } from "../api/feeds.js";

const key = () => randomBytes(32).toString("base64url");
async function fixture(t) {
  const env = { VERCEL_ENV: "production", HOUSEHOLD_ID: key(), FEED_KEY_A: key(), FEED_KEY_B: key() };
  const state = { log: parse(null), reads: 0, writes: 0 };
  const handler = makeHandler({
    read() { state.reads++; return structuredClone(state.log); },
    write(data) { state.writes++; state.log = data; },
  }, env);
  const server = createServer(async (req, res) => {
    // Vercel Functions parse JSON before invoking the handler.
    if (req.method === "POST") {
      let text = "";
      for await (const chunk of req) text += chunk;
      if (text) req.body = JSON.parse(text);
    }
    await handler(req, res);
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  const url = new URL("http://127.0.0.1:" + server.address().port + "/api/mcp");
  t.after(() => { server.close(); server.closeAllConnections(); });
  async function connect(token) {
    const client = new Client({ name: "test", version: "1" });
    await client.connect(new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { Authorization: "Bearer " + token } },
    }));
    t.after(() => client.close());
    return (name, args = {}) => name ? client.callTool({ name, arguments: args }) : client.listTools();
  }
  return { state, env, url, connect };
}

test("MCP refuses missing or misconfigured credentials before any data access", async t => {
  const { url, env, state } = await fixture(t);
  const send = async (token, extra = {}) => (await fetch(url, {
    method: "POST", headers: { ...(token ? { Authorization: "Bearer " + token } : {}), ...extra },
  })).status;
  for (const token of [null, key(), env.HOUSEHOLD_ID]) assert.equal(await send(token), 401);
  assert.equal(await send(env.FEED_KEY_A, { origin: "https://example.org" }), 403);
  env.FEED_KEY_B = env.FEED_KEY_A;
  assert.equal(await send(env.FEED_KEY_A), 503);
  delete env.FEED_KEY_A;
  delete env.FEED_KEY_B;
  assert.equal(await send(key()), 503);
  assert.equal(state.reads, 0);
});

test("two authenticated MCP clients share the log, annotations, history and independent revocation", async t => {
  const { state, env, connect } = await fixture(t);
  const a = await connect(env.FEED_KEY_A), b = await connect(env.FEED_KEY_B);
  const { tools } = await a();
  const manifest = JSON.parse(readFileSync("widget/widget.json", "utf8"));
  assert.deepEqual(tools.map(t => t.name).sort(), [...manifest.connector.tools, "alert_link", "restore_log"].sort()); // these two are for Claude chats, not the widget
  assert.deepEqual(tools.filter(t => t.annotations.readOnlyHint).map(t => t.name), ["read_feeds", "read_history", "alert_link"]);
  assert.deepEqual(tools.filter(t => t.annotations.destructiveHint).map(t => t.name).sort(), ["delete_feed", "reset_log"]);
  assert.equal((await a("log_feed", { side: "Z" })).isError, true);
  assert.equal((await b("read_feeds", { op: "reset" })).isError, true);
  assert.equal(state.writes, 0);
  const started = await a("log_feed", { side: "R" });
  assert.equal(started.structuredContent.feeds[0].side, "R");
  state.log.feeds[0].at = state.log.feeds[0].t -= 20 * 60000; // under 30 seconds counts as a mistake
  const ended = await b("end_feed");
  assert.ok(ended.structuredContent.feeds[0].end);
  assert.deepEqual((await a("read_feeds")).structuredContent, ended.structuredContent);
  assert.equal(state.writes, 2);
  for (const secret of Object.values(env)) assert.ok(!JSON.stringify(ended).includes(secret));
  delete env.FEED_KEY_A;
  await assert.rejects(a("read_feeds"), { code: 401 });
  assert.equal((await b("reset_log")).structuredContent.feeds.length, 0);
  assert.equal((await b("read_history")).structuredContent.sessions.length, 1);
  assert.equal((await b("undo_feed")).structuredContent.feeds.length, 1);
});

test("widget actions reach MCP through the SDK without direct web requests or embedded keys", async t => {
  const { env, state, connect } = await fixture(t);
  const js = readFileSync("widget/widget.js", "utf8");
  assert.doesNotMatch(js, /HOUSEHOLD|FEED_KEY|\?h=|\bfetch\s*\(/);
  const vm = await import("node:vm");
  async function install(token) {
    const call = await connect(token);
    const sandbox = { connector: { call: async (tool, input) => {
      const reply = await call(tool, input);
      assert.ok(!reply.isError);
      return { data: reply.structuredContent, text: reply.content[0].text };
    } } };
    vm.runInNewContext(js, sandbox);
    const w = sandbox.widget;
    const ctx = { state: structuredClone(w.initialState), now: Date.now(), family: "medium" };
    await w.load(ctx);
    return { ctx, tap: (name, args) => w.actions[name](ctx, args) };
  }
  const a = await install(env.FEED_KEY_A), b = await install(env.FEED_KEY_B);
  await a.tap("feed", { side: "L" });
  for (let k = 0; k < 3; k++) await a.tap("nudge", { field: "at", by: -5 });
  await a.tap("end");
  await b.tap("refresh");
  assert.equal(b.ctx.state.feeds[0].side, "L");
  await b.tap("feed", { side: "R" });
  await b.tap("nudge", { field: "at", by: -5 });
  await b.tap("end");
  const last = b.ctx.state.feeds.at(-1);
  assert.equal(last.kind, "pending");
  await b.tap("classify", { id: String(last.t), from: "pending", kind: "topup" });
  await a.tap("history");
  assert.equal(a.ctx.state.archive.sessions[0].kind, "topup");
  assert.equal(state.log.feeds.length, 2);
});

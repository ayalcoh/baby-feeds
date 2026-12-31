import { storageConfig } from "../lib/storage.js";
import { timingSafeEqual } from "node:crypto";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { createServer } from "../lib/connector.js";
import { alertLink } from "../lib/alert.js";
import { read, write, alert } from "./feeds.js";

const validKey = key => typeof key === "string" && /^[A-Za-z0-9_-]{43,128}$/.test(key);

export function makeHandler(store, env) {
  return async (req, res) => {
    res.setHeader("Cache-Control", "private, no-store");
    const config = storageConfig(env);
    const keys = [env.FEED_KEY_A, env.FEED_KEY_B].filter(Boolean);
    if (!config || !keys.length || !keys.every(validKey) ||
        new Set(keys).size !== keys.length || keys.includes(config.id) || keys.includes(env.HOUSEHOLD_ID)) {
      return res.writeHead(503).end();
    }
    // Claude calls from its server. No browser origins are supported.
    if (req.headers.origin) return res.writeHead(403).end();
    const token = /^Bearer ([A-Za-z0-9_-]+)$/i.exec(req.headers.authorization ?? "")?.[1];
    if (!validKey(token) || !keys.some(key => key.length === token.length &&
        timingSafeEqual(Buffer.from(token), Buffer.from(key)))) {
      return res.writeHead(401, { "WWW-Authenticate": "Bearer" }).end();
    }
    if (req.method !== "POST") return res.writeHead(405, { Allow: "POST" }).end();
    const server = createServer(store);
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined, enableJsonResponse: true,
    });
    res.once("close", () => { void server.close(); });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  };
}

export default makeHandler({ read, write, alert, alertLink: () => alertLink(process.env) }, process.env);

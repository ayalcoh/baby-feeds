// Which alert a parent stopped, in a private file of its own beside the feed log: { stopped: <the feed's start> }.
import { createStorage } from "./storage.js";

export function createAlertStore(env, sdk) {
  const storage = createStorage(env, sdk, "alerts");
  return {
    async read() {
      const r = await storage.read();
      return { stopped: r?.statusCode === 200 ? JSON.parse(await new Response(r.stream).text()).stopped ?? null : null };
    },
    write: d => storage.write(d),
  };
}

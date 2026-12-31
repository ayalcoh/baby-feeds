// The phones that ring, in a private file of their own beside the feed log.
import { createStorage } from "./storage.js";

export function createAlertStore(env, sdk) {
  const storage = createStorage(env, sdk, "alerts");
  return {
    async read() {
      const r = await storage.read();
      const d = r?.statusCode === 200 ? JSON.parse(await new Response(r.stream).text()) : null;
      return { phones: Array.isArray(d?.phones) ? d.phones : [], ack: d?.ack ?? null };
    },
    write: d => storage.write(d),
  };
}

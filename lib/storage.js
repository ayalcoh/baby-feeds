import { get, put } from "@vercel/blob";

// Only a positively identified production deployment may use automatic SDK auth.
// In previews an explicit token takes precedence over OIDC and inherited defaults.
export function storageConfig(env) {
  if (env.VERCEL_ENV === "production") {
    return env.HOUSEHOLD_ID ? { id: env.HOUSEHOLD_ID, options: {} } : null;
  }
  const id = env.PREVIEW_HOUSEHOLD_ID;
  const token = env.PREVIEW_BLOB_READ_WRITE_TOKEN;
  if (!id || !/^[A-Za-z0-9_-]+$/.test(id) || !token || /\s/.test(token)) return null;
  return { id, options: { token } };
}

export function createStorage(env, sdk = { get, put }, dir = "feeds") {
  const config = storageConfig(env);
  function path() {
    if (!config) throw new Error("Storage is not configured");
    return `${dir}/${config.id}.json`;
  }
  return {
    id: config?.id,
    read() {
      return sdk.get(path(), { ...config.options, access: "private", useCache: false });
    },
    write(data) {
      return sdk.put(path(), JSON.stringify(data), {
        ...config.options, access: "private", addRandomSuffix: false,
        allowOverwrite: true, contentType: "application/json",
      });
    },
  };
}

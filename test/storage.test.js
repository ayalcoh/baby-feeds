import test from "node:test";
import assert from "node:assert/strict";
import { createStorage } from "../lib/storage.js";

const env = {
  VERCEL_ENV: "preview", HOUSEHOLD_ID: "live", BLOB_READ_WRITE_TOKEN: "default",
  BLOB_STORE_ID: "shared", VERCEL_OIDC_TOKEN: "automatic",
  PREVIEW_HOUSEHOLD_ID: "sandbox", PREVIEW_BLOB_READ_WRITE_TOKEN: "test-token",
};

test("preview reads and writes explicitly select the test token and path", () => {
  const store = createStorage(env, { get: (...args) => args, put: (...args) => args });
  assert.equal(store.id, "sandbox");
  const [path, options] = store.read();
  assert.equal(path, "feeds/sandbox.json");
  assert.deepEqual(options, { token: "test-token", access: "private", useCache: false });
  const [dest, , write] = store.write({});
  assert.equal(dest, path);
  assert.equal(write.token, options.token);
  assert.equal(write.access, "private");
});

test("missing preview settings cannot fall through to shared storage", () => {
  for (const mode of ["preview", undefined, "development"]) {
    for (const key of ["PREVIEW_HOUSEHOLD_ID", "PREVIEW_BLOB_READ_WRITE_TOKEN"]) {
      const store = createStorage({ ...env, VERCEL_ENV: mode, [key]: "" }, {});
      assert.equal(store.id, undefined);
      assert.throws(() => store.read(), /not configured/);
      assert.throws(() => store.write({}), /not configured/);
    }
  }
});

test("production retains the original path and SDK defaults", () => {
  const store = createStorage({ ...env, VERCEL_ENV: "production" }, { get: (...args) => args });
  assert.deepEqual(store.read(), ["feeds/live.json", { access: "private", useCache: false }]);
});

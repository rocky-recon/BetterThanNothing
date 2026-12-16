import { test } from "node:test";
import assert from "node:assert/strict";
import * as st from "../src/lib/settings.js";

const memory = (entries) => {
  const map = new Map(entries);
  return { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v) };
};

test("sanitize: defaults for garbage", () => {
  for (const bad of [null, undefined, 42, "x", [], [1]]) {
    assert.deepEqual(st.sanitizeSettings(bad), st.DEFAULTS);
  }
});

test("sanitize: keeps valid values, drops invalid and unknown keys", () => {
  const s = st.sanitizeSettings({ theme: "<script>", textSize: "large", readable: "true", evil: 1 });
  assert.deepEqual(s, { ...st.DEFAULTS, textSize: "large" });
  assert.equal("evil" in s, false);
});

test("sanitize: __proto__ in saved JSON does not pollute", () => {
  const s = st.sanitizeSettings(JSON.parse('{"__proto__":{"theme":"light","polluted":true},"theme":"contrast"}'));
  assert.equal(s.theme, "contrast");
  assert.equal({}.polluted, undefined);
  assert.equal(Object.getPrototypeOf(s), Object.prototype);
});

test("load: bad JSON, oversize data and blocked storage all give defaults", () => {
  assert.deepEqual(st.loadSettings(memory([[st.STORAGE_KEY, "{not json"]])), st.DEFAULTS);
  const big = JSON.stringify({ theme: "light", pad: "x".repeat(3000) });
  assert.deepEqual(st.loadSettings(memory([[st.STORAGE_KEY, big]])), st.DEFAULTS);
  assert.deepEqual(st.loadSettings({ getItem() { throw new Error("blocked"); } }), st.DEFAULTS);
  assert.deepEqual(st.loadSettings(undefined), st.DEFAULTS);
});

test("save then load round trip; save never throws", () => {
  const storage = memory();
  st.saveSettings({ ...st.DEFAULTS, theme: "light" }, storage);
  assert.equal(st.loadSettings(storage).theme, "light");
  st.saveSettings(st.DEFAULTS, { setItem() { throw new Error("quota"); } });
});

test("applySettings writes only allow-listed data attributes", () => {
  const root = { dataset: { theme: "dark" } };
  st.applySettings({ theme: "system", textSize: "xlarge", readable: true, reduceMotion: true }, root);
  assert.deepEqual(root.dataset, { text: "xlarge", readable: "true", motion: "reduce" });
  st.applySettings({ theme: "javascript:alert(1)" }, root);
  assert.equal(root.dataset.theme, undefined);
});

test("blocked browser storage falls back to defaults instead of crashing the page", () => {
  // Reading window.localStorage itself throws when storage is blocked (all cookies blocked, or
  // the app inside another site's frame). That used to blank the whole page.
  const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      throw new DOMException("The operation is insecure.", "SecurityError");
    },
  });
  try {
    assert.deepEqual(st.loadSettings(), { ...st.DEFAULTS });
    assert.doesNotThrow(() => st.saveSettings({ ...st.DEFAULTS }));
  } finally {
    if (before) Object.defineProperty(globalThis, "localStorage", before);
    else delete globalThis.localStorage;
  }
});

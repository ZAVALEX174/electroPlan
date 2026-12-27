"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const EPStorageHealth = require("../js/storageHealth.js");

function makeStoreEnv(opts = {}) {
  const values = new Map();
  const records = new Map();
  const listeners = new Map();
  const warnings = [];
  const localStorage = {
    getItem(k) {
      if (opts.denyStorage) throw Object.assign(new Error("SecurityError"), { name: "SecurityError" });
      return values.has(k) ? values.get(k) : null;
    },
    setItem(k, v) {
      if (opts.denyStorage) throw Object.assign(new Error("SecurityError"), { name: "SecurityError" });
      values.set(k, String(v));
    },
    removeItem(k) {
      if (opts.denyStorage) throw Object.assign(new Error("SecurityError"), { name: "SecurityError" });
      values.delete(k);
    }
  };
  const window = {
    indexedDB: undefined,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    }
  };
  const ctx = { window, localStorage, console };
  vm.runInNewContext(fs.readFileSync(require.resolve("../js/store.js"), "utf8"), ctx);
  window.ProjectStore.onWarning = (mode, unsaved) => warnings.push({ mode, unsaved });
  return {
    store: window.ProjectStore,
    values,
    records,
    warnings,
    fireStorage(key) {
      for (const fn of (listeners.get("storage") || [])) fn({ key });
    }
  };
}

function makeDataServiceEnv(initialTemplatesRaw, opts = {}) {
  const values = new Map();
  if (initialTemplatesRaw !== undefined) values.set("ep_post_templates", initialTemplatesRaw);
  const localStorage = {
    getItem(k) {
      if (opts.denyStorage) throw Object.assign(new Error("Storage access denied"), { name: "SecurityError" });
      return values.has(k) ? values.get(k) : null;
    },
    setItem(k, v) {
      if (opts.denyStorage || opts.failWrite) throw Object.assign(new Error("QuotaExceededError"), { name: "QuotaExceededError" });
      values.set(k, String(v));
    },
    removeItem(k) {
      if (opts.denyStorage) throw Object.assign(new Error("Storage access denied"), { name: "SecurityError" });
      values.delete(k);
    }
  };
  const window = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "js", "data.js"), "utf8"), { window, localStorage, console });
  return { DataService: window.DataService, values };
}

test("SEC-023: битый JSON в ep_post_templates не роняет getSavedPosts, защищает от перезаписи и допускает сброс", async () => {
  const { DataService, values } = makeDataServiceEnv("{broken_json");
  const list = await DataService.getSavedPosts();
  assert.deepEqual(Array.from(list), []);
  assert.equal(DataService.templateWarning, "corrupt");
  assert.equal(values.get("ep_post_templates"), "{broken_json", "сырые данные не затираются молча");

  await assert.rejects(() => DataService.savePost({ id: "t1", name: "Пост" }), /повреждена/);
  assert.equal(values.get("ep_post_templates"), "{broken_json");

  assert.equal(DataService.resetDamagedTemplates(), true);
  assert.equal(DataService.templateWarning, null);
  assert.equal(values.has("ep_post_templates"), false);

  await DataService.savePost({ id: "t1", name: "Пост" });
  const after = await DataService.getSavedPosts();
  assert.equal(after.length, 1);
  assert.equal(after[0].id, "t1");
});

test("SEC-023: SecurityError на localStorage не роняет getSavedPosts", async () => {
  const { DataService } = makeDataServiceEnv(undefined, { denyStorage: true });
  const list = await DataService.getSavedPosts();
  assert.deepEqual(Array.from(list), []);
  assert.equal(DataService.templateWarning, "unavailable");
});

test("SEC-027: битый JSON в ProjectStore.load() ставит warning=corrupt и блокирует обычное автосохранение", () => {
  const { store, values, warnings } = makeStoreEnv();
  values.set(store.key, "{truncated");
  assert.equal(store.load(), null);
  assert.equal(store.warning, "corrupt");
  assert.equal(store.recoveryRaw, "{truncated");
  assert.equal(warnings[warnings.length - 1].mode, "corrupt");

  assert.throws(() => store.save({ name: "empty" }), /защищено от перезаписи/);
  assert.equal(values.get(store.key), "{truncated", "битое сохранение не затёрто пустым стартом");

  // Явная замена пользователем (открытие файла / сброс) разрешена
  store.save({ name: "restored" }, { replaceCorrupt: true });
  assert.equal(store.warning, null);
  assert.equal(store.load().name, "restored");
});

test("SEC-027: массив posts с null-элементом распознаётся как corrupt", () => {
  const { store, values } = makeStoreEnv();
  values.set(store.key, JSON.stringify({ posts: [null] }));
  assert.equal(store.load(), null);
  assert.equal(store.warning, "corrupt");
});

test("SEC-024: фоновая запись в другой вкладке переводит первую вкладку в conflict и не даёт перетереть данные", () => {
  const { store, values, fireStorage } = makeStoreEnv();
  store.save({ name: "Tab1" });
  assert.equal(store.warning, null);

  // Вторая вкладка перезаписала ключ
  values.set(store.key, JSON.stringify({ name: "Tab2" }));
  fireStorage(store.key);
  assert.equal(store.warning, "conflict");

  assert.throws(() => store.save({ name: "Tab1-overwrite" }), /защищено от перезаписи/);
  assert.equal(JSON.parse(values.get(store.key)).name, "Tab2", "данные второй вкладки сохранены");

  // Явное действие с force разрешает перезапись (например, «Открыть проект из файла»)
  store.save({ name: "OpenedFile" }, { force: true });
  assert.equal(store.warning, null);
  assert.equal(JSON.parse(values.get(store.key)).name, "OpenedFile");
});

test("SEC-024/027: EPStorageHealth рендерит conflict, corrupt и unavailable с действиями", () => {
  for (const mode of ["conflict", "corrupt", "unavailable", "failed", "noplan"]) {
    const st = EPStorageHealth.statusFor(mode);
    assert.equal(st.visible, true);
    assert.ok(st.text.length > 10);
  }
  const makeNode = () => ({
    hidden: true,
    innerHTML: "",
    classes: new Set(),
    classList: {
      toggle(c, f) { if (f) this._s.add(c); else this._s.delete(c); },
      remove(...cs) { cs.forEach(c => this._s.delete(c)); }
    },
    querySelector() { return null; }
  });
  const node = makeNode();
  node.classList._s = node.classes;
  EPStorageHealth.render(node, "corrupt", { onDownloadRaw: () => {}, onResetCorrupt: () => {} });
  assert.equal(node.hidden, false);
  assert.match(node.innerHTML, /Скачать сырую копию/);
  assert.match(node.innerHTML, /Начать заново/);
});

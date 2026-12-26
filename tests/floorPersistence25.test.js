"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const stand = require("./helpers/appStand.js");
const EPProjectFile = require("../js/projectFile.js");
const EPEstimate = require("../js/estimate.js");
const EPPosts = require("../js/posts.js");
const EPOfferOptions = require("../js/offerOptions.js");
const EPPlanRotate = require("../js/planRotate.js");
const EPPlanUnderlay = require("../js/planUnderlay.js");
const EPFloorGeometry = require("../js/floorGeometry.js");
const EPFloorLighting = require("../js/floorLighting.js");
const EPHistory = require("../js/history.js");

const PLAN_1 = "data:image/png;base64," + "A".repeat(120);
const PLAN_2 = "data:image/png;base64," + "B".repeat(120);
const BIG_PLAN = "data:image/png;base64," + "C".repeat(1000);

/* Асинхронная фикстура localStorage + IndexedDB поверх реального js/store.js. */
function makeStoreFixture(opts = {}) {
  const values = new Map();
  const records = new Map();
  const control = {
    limit: opts.limit ?? 300,
    failWrite: false,
    failMarker: false,
    delay: opts.delay ?? 15,
    hangOpen: Boolean(opts.hangOpen)
  };
  const quota = () => Object.assign(new Error("quota"), { name: "QuotaExceededError" });
  const localStorage = {
    getItem: k => values.get(k) || null,
    setItem(k, v) {
      if (v.length > control.limit || (control.failMarker && v.includes("electroplan-indexeddb-v1"))) {
        throw quota();
      }
      values.set(k, v);
    },
    removeItem: k => values.delete(k)
  };
  const database = {
    objectStoreNames: { contains: () => true },
    close() {},
    transaction(table, mode) {
      const tx = { error: null };
      const operations = [];
      const store = {
        put(v, k) { operations.push(() => records.set(k, v)); return {}; },
        delete(k) { operations.push(() => records.delete(k)); return {}; },
        get(k) {
          const request = {};
          operations.push(() => { request.result = records.get(k); request.onsuccess?.(); });
          return request;
        }
      };
      tx.objectStore = () => store;
      setTimeout(() => {
        if (mode === "readwrite" && control.failWrite) {
          tx.error = new Error("disk full");
          tx.onabort?.();
          return;
        }
        operations.forEach(run => run());
        tx.oncomplete?.();
      }, control.delay);
      return tx;
    }
  };
  const window = {
    indexedDB: {
      open() {
        const req = { result: database };
        if (!control.hangOpen) setTimeout(() => req.onsuccess?.(), 0);
        return req;
      }
    },
    addEventListener() {}
  };
  const ctx = { window, localStorage, console };
  vm.runInNewContext(fs.readFileSync(require.resolve("../js/store.js"), "utf8"), ctx);
  return { store: window.ProjectStore, values, records, control, localStorage, window };
}

function loadEPFloors() {
  const ctx = {
    window: {},
    module: { exports: {} },
    EPPlanUnderlay,
    EPFloorGeometry
  };
  ctx.window = ctx;
  vm.runInNewContext(fs.readFileSync(require.resolve("../js/floorSettings.js"), "utf8"), ctx);
  vm.runInNewContext(fs.readFileSync(require.resolve("../js/floors.js"), "utf8"), ctx);
  return ctx.EPFloors;
}

function freshDefaults() {
  const win = {};
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "..", "js", "data.js"), "utf8"), { window: win });
  return JSON.parse(JSON.stringify(win.EP_DATA.settings));
}

function makePlanImage() {
  const node = { _src: "", naturalWidth: 0, onload: null, onerror: null, removeAttribute(a) { if (a === "src") { node._src = ""; node.naturalWidth = 0; } } };
  Object.defineProperty(node, "src", {
    get() { return node._src; },
    set(v) { node._src = v; node.naturalWidth = v ? 24 : 0; if (node.onload) node.onload(); }
  });
  return node;
}

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

/* =========================================================================
   1. ProjectStore.clear() + startNew(): reload() ждёт удаления из IndexedDB
   ========================================================================= */
test("1. startNew ждёт удаления записи из IndexedDB перед location.reload() (и чистый, и onProceed)", async () => {
  const { store, records, localStorage, control } = makeStoreFixture({ delay: 20 });

  // Синхронная обратная совместимость: при малом проекте в localStorage clear() возвращает undefined.
  store.save({ name: "small" });
  assert.equal(store.clear(), undefined);
  assert.equal(store.load(), null);

  // Большой многоэтажный проект уходит в IndexedDB.
  const bigProject = {
    name: "Multi",
    floors: [
      { id: "floor-1", name: "Этаж 1", box: { x: 0, y: 0, width: 800, height: 600 }, plan: null },
      { id: "floor-2", name: "Этаж 2", box: { x: 900, y: 0, width: 800, height: 600 }, plan: BIG_PLAN }
    ]
  };
  await store.save(bigProject);
  assert.equal(records.size, 1, "предусловие: запись лежит в IndexedDB");

  function mountProjectFile({ store: st, localStorage: ls, records: recs, beforeOpen, clearTimeoutMs }) {
    const dom = stand.makeDom();
    const state = { reloadCalls: 0, recordsAtReload: null };
    const location = {
      reload() {
        state.reloadCalls++;
        state.recordsAtReload = recs.size;
      }
    };
    const pfCtx = {
      window: {},
      module: { exports: {} },
      localStorage: ls,
      ProjectStore: st,
      EPPrefs: { get: () => null, set() {} },
      location,
      Blob,
      URL: { createObjectURL: () => "blob:test", revokeObjectURL() {} },
      document: stand.makeDocument(),
      setTimeout,
      clearTimeout
    };
    vm.runInNewContext(fs.readFileSync(require.resolve("../js/projectFile.js"), "utf8"), pfCtx);
    const pf = pfCtx.module.exports;
    const attached = pf.attach({
      $: dom.$,
      projectSnapshot: () => bigProject,
      loadProject: async () => {},
      docHeader: () => ({}),
      toast: () => {},
      readTemplates: () => [],
      writeTemplates: () => {},
      beforeOpen,
      clearTimeoutMs
    });
    return { dom, state, attached };
  }

  // 1a. Чистый проект: beforeOpen() вызывается до ProjectStore.clear() (гасит отложенный _saveTimer),
  //     а двойной клик по #newProjectBtn во время удаления из IDB не вызывает ранний reload().
  const events = [];
  const origClear = store.clear.bind(store);
  const wrappedStore = Object.assign(Object.create(store), {
    clear() { events.push("clear"); return origClear(); }
  });
  let pendingSaveTimer = setTimeout(() => store.save(bigProject), 5);
  const cleanSession = mountProjectFile({
    store: wrappedStore,
    localStorage,
    records,
    beforeOpen: () => {
      events.push("beforeOpen");
      if (pendingSaveTimer !== null) { clearTimeout(pendingSaveTimer); pendingSaveTimer = null; }
    }
  });
  cleanSession.attached.setCleanBaseline(bigProject);

  // Первый и сразу второй клик по «Новый проект» во время удаления из IDB.
  cleanSession.dom.els.newProjectBtn.onclick();
  cleanSession.dom.els.newProjectBtn.onclick();

  assert.deepEqual(events, ["beforeOpen", "clear"], "beforeOpen() должен вызваться до ProjectStore.clear() и ровно 1 раз");
  assert.equal(pendingSaveTimer, null, "beforeOpen() погасил отложенный _saveTimer");
  assert.equal(localStorage.getItem(store.key), null, "маркер localStorage удаляется синхронно");
  assert.equal(cleanSession.state.reloadCalls, 0, "двойной клик не должен вызывать ранний reload() до завершения IDB");
  assert.equal(records.size, 1, "удаление в IndexedDB ещё не завершилось");

  await wait(control.delay + 25);
  assert.equal(cleanSession.state.reloadCalls, 1, "после удаления из IndexedDB вызывается ровно один reload()");
  assert.equal(cleanSession.state.recordsAtReload, 0, "к моменту reload() запись в IndexedDB уже удалена");
  assert.equal(records.size, 0, "отложенный _saveTimer не воскресил старый проект");
  assert.equal(localStorage.getItem(store.key), null, "маркер в localStorage остался пустым");

  // 1b. Ветка onProceed («Начать без скачивания» на нескачанном проекте).
  await store.save(bigProject);
  assert.equal(records.size, 1);
  const dirtySession = mountProjectFile({ store, localStorage, records });
  dirtySession.attached.setCleanBaseline({ name: "other" }); // делаем проект «грязным»
  dirtySession.dom.els.newProjectBtn.onclick();
  assert.equal(dirtySession.state.reloadCalls, 0);
  dirtySession.dom.els.projectConfirmProceed.onclick();
  assert.equal(dirtySession.state.reloadCalls, 0, "onProceed тоже ждёт удаления из IndexedDB");
  await wait(control.delay + 25);
  assert.equal(dirtySession.state.reloadCalls, 1);
  assert.equal(dirtySession.state.recordsAtReload, 0);
  assert.equal(records.size, 0);

  // 1c. Зависший indexedDB.open() (никогда не резолвится): startNew() всё равно вызывает reload() по таймауту.
  const stuck = makeStoreFixture({ hangOpen: true });
  stuck.records.set("stuck-token", JSON.stringify(bigProject));
  stuck.localStorage.setItem(
    stuck.store.key,
    JSON.stringify({ storage: "electroplan-indexeddb-v1", token: "stuck-token" })
  );
  const stuckSession = mountProjectFile({
    store: stuck.store,
    localStorage: stuck.localStorage,
    records: stuck.records,
    clearTimeoutMs: 30
  });
  stuckSession.attached.setCleanBaseline(bigProject);
  stuckSession.dom.els.newProjectBtn.onclick();
  assert.equal(stuckSession.state.reloadCalls, 0, "сразу после клика reload() ещё ждёт IDB/таймаут");
  await wait(60);
  assert.equal(stuckSession.state.reloadCalls, 1, "при зависшем indexedDB.open() срабатывает таймаут и reload()");

  // Очистка отклонена: остаёмся на проекте и разрешаем повторную попытку.
  let attempts=0,resumed=0;
  const denied=mountProjectFile({
    store:{clear:()=>++attempts>1?undefined:false},localStorage,records,
    beforeOpen:()=>()=>{resumed++}
  });
  denied.attached.setCleanBaseline(bigProject);
  denied.dom.els.newProjectBtn.onclick();
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(denied.state.reloadCalls,0);
  assert.equal(resumed,1);
  denied.dom.els.newProjectBtn.onclick();
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(denied.state.reloadCalls,1);

  // 1d. Приватный режим: localStorage.getItem / removeItem бросают SecurityError — ProjectStore.clear() не падает.
  const secErr = () => Object.assign(new Error("Access denied"), { name: "SecurityError" });
  const secCtx1 = {
    window: { addEventListener() {} },
    localStorage: { getItem() { throw secErr(); }, setItem() {}, removeItem() { throw secErr(); } },
    console
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("../js/store.js"), "utf8"), secCtx1);
  assert.doesNotThrow(() => secCtx1.window.ProjectStore.clear(), "SecurityError в getItem не роняет ProjectStore.clear()");

  const secCtx2 = {
    window: { addEventListener() {} },
    localStorage: {
      getItem: () => JSON.stringify({ storage: "electroplan-indexeddb-v1", token: "t1" }),
      setItem() {},
      removeItem() { throw secErr(); }
    },
    console
  };
  vm.runInNewContext(fs.readFileSync(require.resolve("../js/store.js"), "utf8"), secCtx2);
  let pendingSec2;
  assert.doesNotThrow(() => { pendingSec2 = secCtx2.window.ProjectStore.clear(); }, "SecurityError в removeItem не роняет ProjectStore.clear()");
  if (pendingSec2 && typeof pendingSec2.then === "function") await pendingSec2;
});

/* =========================================================================
   2. Круговой путь многоэтажного файла + межэтажные проходные EPFloorLighting
   ========================================================================= */
test("2. круговой путь многоэтажного файла: 1-й и 2-й этажи, подложки, floorId и межэтажные проходные", async () => {
  const EPFloors = loadEPFloors();

  function makeSession() {
    const dom = stand.makeDom();
    dom.els.planImage = makePlanImage();
    const state = {};
    const store = { value: null };
    const ctx = {
      $: dom.$, esc: String, state,
      EP_DATA: { settings: freshDefaults() },
      EPEstimate, EPPosts, EPOfferOptions,
      EPConfig: { gridSteps: [10], gridDefault: 10, viewMinScale: 0.1, viewMaxScale: 10 },
      EPViewport: { clampScale: s => Math.max(0.1, Math.min(10, s)) },
      EPPlanRotate, EPPlanUnderlay, EPFloorGeometry, EPFloors,
      floorUI: { reset() {} },
      canvas: { clientWidth: 920, clientHeight: 640 },
      ProjectStore: { load: () => store.value },
      dropOrphanKeyGroups: () => {}, relabelContourRooms: () => {},
      renderLightingSchemeSelect: () => {}, renderProjectWallTypeSelect: () => {},
      renderProjectBacklight: () => {}, fillDocHeaderInputs: () => {},
      syncOfferOptions: () => {}, syncPackMultiple: () => {},
      markCanvasUsed: () => {}, updatePlanUi: () => {}, clearAnnotations: () => {}
    };
    const src = stand.functionSource("restoreProject")
      + "\n" + stand.functionSource("projectSnapshot")
      + "\n;({ restore: restoreProject, snapshot: projectSnapshot });";
    vm.createContext(ctx);
    const api = vm.runInContext(src, ctx);
    return { ctx, store, state, restore: api.restore, snapshot: api.snapshot };
  }

  const sourceProject = {
    name: "Коттедж 2 этажа",
    savedAt: "2026-12-15T10:00:00.000Z",
    devices: [],
    floors: [
      {
        id: "floor-1", name: "Этаж 1",
        box: { x: 0, y: 0, width: 920, height: 640 },
        locked: true, plan: null, label: "План 1 этажа"
      },
      {
        id: "floor-2", name: "Этаж 2",
        box: { x: 1100, y: 50, width: 850, height: 550 },
        locked: false, plan: PLAN_2, label: "План 2 этажа",
        planBox: { x: 1120, y: 70, width: 800, height: 500 },
        pxPerMeter: 42,
        scaleSegment: { a: { x: 1150, y: 100 }, b: { x: 1234, y: 100 }, meters: 2 },
        rotation: 180,
        visibility: "dim"
      }
    ],
    rooms: [
      { id: "r1", name: "Холл 1 эт", polygon: [{ x: 40, y: 40 }, { x: 300, y: 40 }, { x: 300, y: 240 }, { x: 40, y: 240 }] },
      { id: "r2", name: "Холл 2 эт", polygon: [{ x: 1160, y: 100 }, { x: 1460, y: 100 }, { x: 1460, y: 320 }, { x: 1160, y: 320 }] }
    ],
    posts: [
      { id: "p1", number: 1, x: 100, y: 100, roomId: "r1", wall: "solid", mechanismIds: ["m1"], keyCrossNumbers: ["7"] },
      { id: "p2", number: 2, x: 1220, y: 160, roomId: "r2", wall: "solid", mechanismIds: ["m1"], keyCrossNumbers: ["7"] }
    ],
    walls: [], autoWalls: [], roomLines: [], roomFieldMemory: [],
    plan: PLAN_1,
    planLabel: "План 1 этажа",
    planBox: { x: 10, y: 20, width: 900, height: 600 },
    pxPerMeter: 55,
    scaleSegment: { a: { x: 10, y: 10 }, b: { x: 120, y: 10 }, meters: 2 },
    planRotation: 90,
    planVisibility: "dim",
    worldAngle: 0, rotateTarget: "image",
    view: { panX: 0, panY: 0, scale: 1 },
    orthoMode: true, snapGrid: true, gridStep: 10,
    docHeader: { project: "Коттедж", number: "EPG-2026-0025", date: "2026-12-15" }
  };

  // Сессия 1: загрузка → снимок → файл → parse → EPFloors.restore
  const s1 = makeSession();
  s1.store.value = sourceProject;
  await s1.restore();
  const snap1 = s1.snapshot();

  const wrapper = EPProjectFile.build(snap1, {}, []);
  const parsed = EPProjectFile.parse(JSON.stringify(wrapper));
  assert.equal(parsed.ok, true);
  parsed.project.floors = EPFloors.restore(parsed.project.floors);

  // Сессия 2: восстановление из разобранного файла
  const s2 = makeSession();
  s2.store.value = parsed.project;
  await s2.restore();
  const snap2 = s2.snapshot();

  // 1-й этаж: подложка и параметры
  assert.equal(snap2.plan, PLAN_1);
  assert.deepEqual(snap2.planBox, { x: 10, y: 20, width: 900, height: 600 });
  assert.equal(snap2.pxPerMeter, 55);
  assert.deepEqual(snap2.scaleSegment, { a: { x: 10, y: 10 }, b: { x: 120, y: 10 }, meters: 2 });
  assert.equal(snap2.planRotation, 90);
  assert.equal(snap2.planVisibility, "dim");

  // 2-й этаж: все поля записи этажа
  assert.equal(snap2.floors.length, 2);
  const f2 = snap2.floors[1];
  assert.equal(f2.id, "floor-2");
  assert.equal(f2.name, "Этаж 2");
  assert.deepEqual(f2.box, { x: 1100, y: 50, width: 850, height: 550 });
  assert.equal(f2.locked, false);
  assert.equal(f2.plan, PLAN_2);
  assert.equal(f2.label, "План 2 этажа");
  assert.deepEqual(f2.planBox, { x: 1120, y: 70, width: 800, height: 500 });
  assert.equal(f2.pxPerMeter, 42);
  assert.deepEqual(f2.scaleSegment, { a: { x: 1150, y: 100 }, b: { x: 1234, y: 100 }, meters: 2 });
  assert.equal(f2.rotation, 180);
  assert.equal(f2.visibility, "dim");

  // Привязки floorId
  assert.equal(s2.state.rooms.find(r => r.id === "r1").floorId, "floor-1");
  assert.equal(s2.state.rooms.find(r => r.id === "r2").floorId, "floor-2");
  assert.equal(s2.state.posts.find(p => p.id === "p1").floorId, "floor-1");
  assert.equal(s2.state.posts.find(p => p.id === "p2").floorId, "floor-2");

  // Межэтажные проходные через EPFloorLighting
  const places = EPFloorLighting.locations(s2.state);
  const entries = s2.state.posts.flatMap(p =>
    (p.keyCrossNumbers || []).map(cross => ({ ...places.get(p.id), cross }))
  );
  const routes = EPFloorLighting.routes(entries);
  assert.equal(routes.get("p1").length, 1);
  assert.equal(routes.get("p1")[0].cross, "7");
  assert.equal(routes.get("p1")[0].peers[0].id, "p2");
  assert.equal(routes.get("p1")[0].peers[0].floor, "Этаж 2");
  assert.equal(routes.get("p2")[0].peers[0].id, "p1");
  assert.equal(routes.get("p2")[0].peers[0].floor, "Этаж 1");
});

/* =========================================================================
   3. Интеграция persistProject (app.js) + ProjectStore при переполнении
   ========================================================================= */
test("3. persistProject + ProjectStore: переполнение уходит в IndexedDB; ошибка IDB даёт тост без отката на plan:null", async () => {
  const { store, records, control } = makeStoreFixture({ limit: 300, delay: 10 });
  const toasts = [];
  let currentSnap = {
    name: "Этажи v1",
    plan: PLAN_1,
    floors: [
      { id: "floor-1", name: "Этаж 1", box: { x: 0, y: 0, width: 800, height: 600 }, plan: null },
      { id: "floor-2", name: "Этаж 2", box: { x: 900, y: 0, width: 800, height: 600 }, plan: BIG_PLAN }
    ]
  };

  const persistProject = stand.run("persistProject", {
    projectSnapshot: () => currentSnap,
    captureHistory: () => {},
    ProjectStore: store,
    toast: msg => toasts.push(msg),
    console
  });

  // 3а: большой многоэтажный проект уходит в IndexedDB и сохраняет все floors[].plan
  const firstPending = persistProject();
  assert.equal(typeof firstPending?.then, "function", "persistProject должен вернуть Promise для IndexedDB");
  const firstResult = await firstPending;
  assert.equal(firstResult, "full");
  assert.equal(toasts.length, 0);
  assert.equal(records.size, 1);

  const savedV1 = await store.load();
  assert.equal(savedV1.name, "Этажи v1");
  assert.equal(savedV1.plan, PLAN_1);
  assert.equal(savedV1.floors[1].plan, BIG_PLAN);

  // 3б: при ошибке записи в IndexedDB — тост, возврат null и предыдущее сохранение не затирается (нет отката на plan:null)
  control.failWrite = true;
  currentSnap = {
    name: "Этажи v2 (не запишется)",
    plan: PLAN_1,
    floors: [
      { id: "floor-1", name: "Этаж 1", box: { x: 0, y: 0, width: 800, height: 600 }, plan: null },
      { id: "floor-2", name: "Этаж 2", box: { x: 900, y: 0, width: 800, height: 600 }, plan: BIG_PLAN + "Z" }
    ]
  };
  const failedResult = await persistProject();
  assert.equal(failedResult, null);
  assert.equal(toasts.length, 1);
  assert.equal(toasts[0], "Не удалось сохранить в браузере. Скачайте проект в файл.");

  // Предыдущий сохранённый проект остался цел, plan не обнулился.
  control.failWrite = false;
  const stillV1 = await store.load();
  assert.equal(stillV1.name, "Этажи v1");
  assert.equal(stillV1.plan, PLAN_1);
  assert.equal(stillV1.planTooBig, undefined);
  assert.equal(stillV1.floors[1].plan, BIG_PLAN);
});

/* =========================================================================
   4. Поведенческий Undo/Redo через applyPlanSnapshot (app.js)
   ========================================================================= */
test("4. undoPlan / redoPlan через applyPlanSnapshot восстанавливают и снова убирают 2-й этаж с подложками и пересчётом", () => {
  const history = EPHistory.create();
  const snapTwoFloors = {
    devices: [],
    posts: [
      { id: "p1", number: 1, x: 50, y: 50, floorId: "floor-1" },
      { id: "p2", number: 2, x: 1200, y: 50, floorId: "floor-2" }
    ],
    rooms: [], walls: [], autoWalls: [], roomLines: [], roomFieldMemory: [],
    plan: PLAN_1, planVisibility: "show", planRotation: 0, worldAngle: 0,
    pxPerMeter: 50, scaleSegment: null,
    floors: [
      { id: "floor-1", name: "Этаж 1", box: { x: 0, y: 0, width: 800, height: 600 }, plan: null, locked: false },
      { id: "floor-2", name: "Этаж 2", box: { x: 1000, y: 0, width: 800, height: 600 }, plan: PLAN_2, locked: false }
    ]
  };
  const snapOneFloor = {
    ...snapTwoFloors,
    posts: [{ id: "p1", number: 1, x: 50, y: 50, floorId: "floor-1" }],
    floors: [snapTwoFloors.floors[0]]
  };

  history.reset(snapTwoFloors);
  history.push(snapOneFloor);

  const state = {
    devices: [],
    posts: [{ id: "p1", number: 1, x: 50, y: 50, floorId: "floor-1" }],
    rooms: [], walls: [], autoWalls: [], roomLines: [], roomFieldMemory: [],
    floors: [JSON.parse(JSON.stringify(snapTwoFloors.floors[0]))],
    pxPerMeter: 50, scaleSegment: null, planRotation: 0,
    selected: null, pending: null, wallPoints: [], scalePoints: []
  };

  const calls = { floorRender: 0, summary: 0, renderAll: 0, persist: 0, underlays: [] };
  const ctx = {
    state,
    _history: history,
    _histBusy: false,
    _applyingSnapshot: false,
    _lastIconPlacement: null,
    _placeOnPostIcon: null,
    mountedRoomId: null,
    EPHistory,
    EPPlanRotate,
    canvas: { classList: stand.makeClassList() },
    floorUI: { render() { calls.floorRender++; } },
    notices: { prune() {} },
    flushPendingRoomBuild: () => {},
    finishRoomLineChain: () => {},
    setWorldAngle: () => {},
    applyPlanUnderlay: plan => { calls.underlays.push(plan.plan); },
    renderAll: () => { calls.renderAll++; },
    renderProperties: () => {},
    renderSummary: () => { calls.summary++; },
    updateScaleUi: () => {},
    applyPlanRotation: () => {},
    renderScaleRuler: () => {},
    persistProject: () => { calls.persist++; },
    syncHistoryUi: () => {}
  };

  const src = stand.functionSource("applyPlanSnapshot")
    + "\n" + stand.functionSource("undoPlan")
    + "\n" + stand.functionSource("redoPlan")
    + "\n;({ undoPlan, redoPlan });";
  vm.createContext(ctx);
  const { undoPlan, redoPlan } = vm.runInContext(src, ctx);

  // Undo: возвращаем оба этажа, подложки и запускаем пересчёт
  undoPlan();
  assert.equal(state.floors.length, 2);
  assert.equal(state.floors[1].id, "floor-2");
  assert.equal(state.floors[1].plan, PLAN_2);
  assert.equal(state.posts.length, 2);
  assert.equal(calls.underlays.at(-1), PLAN_1);
  assert.equal(calls.floorRender, 1);
  assert.equal(calls.summary, 1);
  assert.equal(calls.persist, 1);

  // Redo: снова убираем 2-й этаж и пересчитываем
  redoPlan();
  assert.equal(state.floors.length, 1);
  assert.equal(state.floors[0].id, "floor-1");
  assert.equal(state.posts.length, 1);
  assert.equal(calls.floorRender, 2);
  assert.equal(calls.summary, 2);
  assert.equal(calls.persist, 2);
});

/* =========================================================================
   5. Большая одиночная подложка (floors: []) уходит в IndexedDB;
      постоянный статус хранения (EPStorageHealth) и SecurityError
   ========================================================================= */
test("5. Одиночный проект с большой подложкой (> лимита localStorage) сохраняется в IndexedDB без потери чертежа", async () => {
  const { store, records, values } = makeStoreFixture({ limit: 300, delay: 10 });
  const statuses = [];
  const toasts = [];
  const snap = {
    name: "Один большой план",
    plan: BIG_PLAN,
    floors: [],
    posts: [{ id: "p1", number: 1, x: 50, y: 50 }]
  };
  const persistProject = stand.run("persistProject", {
    projectSnapshot: () => snap,
    captureHistory: () => {},
    ProjectStore: store,
    toast: msg => toasts.push(msg),
    setStorageStatus: mode => statuses.push(mode),
    console
  });
  const res = await persistProject();
  assert.equal(res, "full");
  assert.equal(records.size, 1, "большой одноэтажный проект обязан уйти в IndexedDB");
  assert.match(values.get(store.key), /electroplan-indexeddb-v1/);
  assert.deepEqual(statuses, ["ok"]);
  assert.equal(toasts.length, 0);
  const loaded = await store.load();
  assert.equal(loaded.plan, BIG_PLAN);
  assert.equal(loaded.planTooBig, undefined);
});

test("6. Полный отказ хранилища (SecurityError / без IndexedDB) показывает постоянный статус и тост, успех снимает баннер", async () => {
  const EPStorageHealth = require("../js/storageHealth.js");
  assert.equal(EPStorageHealth.statusFor("ok").visible, false);
  assert.equal(EPStorageHealth.statusFor("noplan").severity, "warn");
  assert.equal(EPStorageHealth.statusFor("failed").severity, "error");

  // 6а: SecurityError в localStorage не падает молча — ставит failed и показывает тост
  const secErr = Object.assign(new Error("blocked"), { name: "SecurityError" });
  const secLocal = {
    getItem() { throw secErr; },
    setItem() { throw secErr; },
    removeItem() { throw secErr; }
  };
  const secWin = { indexedDB: undefined, addEventListener() {} };
  vm.runInNewContext(fs.readFileSync(require.resolve("../js/store.js"), "utf8"), { window: secWin, localStorage: secLocal, console });
  const statuses = [];
  const toasts = [];
  const persistSec = stand.run("persistProject", {
    projectSnapshot: () => ({ name: "Приватный режим", plan: PLAN_1, floors: [] }),
    captureHistory: () => {},
    ProjectStore: secWin.ProjectStore,
    toast: msg => toasts.push(msg),
    setStorageStatus: mode => statuses.push(mode),
    console: { error() {} }
  });
  assert.equal(persistSec(), null);
  assert.deepEqual(statuses, ["failed"]);
  assert.ok(toasts.length >= 1 && /Скачайте проект в файл/.test(toasts[0]));

  // 6б: без IndexedDB и при переполнении localStorage — сохранение без плана (noplan) + предупреждение
  const quotaErr = Object.assign(new Error("quota"), { name: "QuotaExceededError" });
  const vals = new Map();
  const noIdbLocal = {
    getItem: k => vals.get(k) || null,
    setItem(k, v) { if (v.length > 300) throw quotaErr; vals.set(k, v); },
    removeItem: k => vals.delete(k)
  };
  const noIdbWin = { indexedDB: undefined, addEventListener() {} };
  vm.runInNewContext(fs.readFileSync(require.resolve("../js/store.js"), "utf8"), { window: noIdbWin, localStorage: noIdbLocal, console });
  const statuses2 = [];
  const toasts2 = [];
  const persistNoIdb = stand.run("persistProject", {
    projectSnapshot: () => ({ name: "Без IDB", plan: BIG_PLAN, floors: [] }),
    captureHistory: () => {},
    ProjectStore: noIdbWin.ProjectStore,
    toast: msg => toasts2.push(msg),
    setStorageStatus: mode => statuses2.push(mode),
    console
  });
  assert.equal(persistNoIdb(), "noplan");
  assert.deepEqual(statuses2, ["noplan"]);
  assert.ok(toasts2.length === 1 && /Чертёж не поместился/.test(toasts2[0]));
  const savedNoPlan = noIdbWin.ProjectStore.load();
  assert.equal(savedNoPlan.plan, null);
  assert.equal(savedNoPlan.planTooBig, true);
});

test("7. flushPendingSave немедленно сбрасывает висящий дебаунс автосейва и молчит, если таймера нет", () => {
  let persisted = 0;
  let cleared = 0;
  const ctx = {
    _autosaveOn: true,
    _applyingSnapshot: false,
    _saveTimer: 123,
    EPHistory,
    EPConfig: { historyLimit: 50 },
    clearTimeout: id => { if (id === 123) cleared++; },
    persistProject: () => { persisted++; }
  };
  vm.createContext(ctx);
  const flush = vm.runInContext(stand.functionSource("flushPendingSave") + ";flushPendingSave;", ctx);
  flush();
  assert.equal(cleared, 1);
  assert.equal(persisted, 1);
  assert.equal(ctx._saveTimer, null);
  // Повторный вызов без таймера — no-op (важно для pagehide после «Новый проект»)
  flush();
  assert.equal(persisted, 1);
});

test("8. Д1 (аудит 2.5): ProjectStore.isPending() истинно во время асинхронной записи в IDB и сбрасывается по завершении и clear()", async () => {
  const { store } = makeStoreFixture({ limit: 300, delay: 25 });
  assert.equal(typeof store.isPending, "function", "ProjectStore обязан экспортировать isPending()");
  assert.equal(store.isPending(), false, "до старта записи pending === false");

  // Малый проект (синхронный localStorage) — pending не поднимается
  store.save({ name: "small" });
  assert.equal(store.isPending(), false);

  // Большой проект (асинхронный IndexedDB) — pending === true до завершения
  const p = store.save({ name: "big", plan: BIG_PLAN });
  assert.equal(store.isPending(), true, "во время идущей транзакции IDB isPending() обязан быть true");
  await p;
  assert.equal(store.isPending(), false, "после завершения записи isPending() возвращается в false");

  // При clear() («Новый проект») pending сбрасывается, чтобы beforeunload не мешал reload()
  const p2 = store.save({ name: "big2", plan: BIG_PLAN + "X" });
  assert.equal(store.isPending(), true);
  store.clear();
  assert.equal(store.isPending(), false, "после clear() pending обязан сброситься в false");
  await p2.catch(() => {});
  assert.equal(store.isPending(), false);
});

test("9. Д2 (аудит 2.5): устаревшая упавшая запись в IDB не реджектит промис и не перетирает статус успешной новой записи", async () => {
  const { store, control } = makeStoreFixture({ limit: 300, delay: 30 });
  const statuses = [];
  const toasts = [];
  let snap = { name: "BigFailOld", plan: BIG_PLAN, floors: [] };
  const persistProject = stand.run("persistProject", {
    projectSnapshot: () => snap,
    captureHistory: () => {},
    ProjectStore: store,
    toast: msg => toasts.push(msg),
    setStorageStatus: mode => statuses.push(mode),
    console
  });

  // Запись 1 уходит в IDB с failWrite=true (должна упасть через 30мс)
  control.failWrite = true;
  const oldSave = persistProject();

  // Пока запись 1 ещё не упала (control.failWrite остаётся true!), запись 2 (малая) успешно сохраняется синхронно в localStorage
  snap = { name: "SmallFreshOk", plan: null, floors: [] };
  const freshRes = persistProject();
  assert.equal(freshRes, "full");
  assert.deepEqual(statuses, ["ok"]);

  // Ждём завершения упавшей устаревшей записи 1: она НЕ должна перетереть статус на "failed" и шуметь тостом
  const oldRes = await oldSave;
  control.failWrite = false;
  assert.equal(oldRes, null);
  assert.deepEqual(statuses, ["ok"], "устаревший отказ IDB не должен затирать статус ok новой записи");
  assert.equal(toasts.length, 0, "устаревший отказ IDB не должен показывать ложный тост ошибки");
});

test("10. Д3 (аудит 2.5): SecurityError при наличии floors/catalogSnapshot выдаёт ошибку доступа (не квоту прайса), а load() защищён от SecurityError", async () => {
  const secErr = Object.assign(new Error("Access denied"), { name: "SecurityError" });
  const secLocal = {
    getItem() { throw secErr; },
    setItem() { throw secErr; },
    removeItem() { throw secErr; }
  };
  const secWin = { indexedDB: undefined, addEventListener() {} };
  vm.runInNewContext(fs.readFileSync(require.resolve("../js/store.js"), "utf8"), { window: secWin, localStorage: secLocal, console });

  const statuses = [];
  const toasts = [];
  const persistProject = stand.run("persistProject", {
    projectSnapshot: () => ({
      name: "FloorsInPrivateMode",
      plan: PLAN_1,
      catalogSnapshot: { v: 1 },
      floors: [{ id: "floor-1", name: "Этаж 1" }]
    }),
    captureHistory: () => {},
    ProjectStore: secWin.ProjectStore,
    toast: msg => toasts.push(msg),
    setStorageStatus: mode => statuses.push(mode),
    console: { error() {} }
  });
  assert.equal(persistProject(), null);
  assert.deepEqual(statuses, ["failed"]);
  assert.equal(toasts.length, 1);
  assert.doesNotMatch(toasts[0], /Не хватает места/, "при SecurityError не должно быть ложного сообщения о нехватке места");
  assert.match(toasts[0], /Не удалось сохранить в браузере/);

  // В ProjectStore.load() повторный getItem после IDB-чтения защищён от SecurityError
  const { store, records, localStorage: ls, values } = makeStoreFixture({ limit: 300, delay: 10 });
  await store.save({ name: "big", plan: BIG_PLAN });
  assert.equal(records.size, 1);
  let calls = 0;
  const origGet = ls.getItem.bind(ls);
  ls.getItem = k => {
    calls++;
    if (calls >= 2) throw secErr;
    return origGet(k);
  };
  const loaded = await store.load();
  assert.equal(loaded, null, "SecurityError во втором getItem внутри load() не должен ронять загрузку");
  assert.ok(values.size >= 1);
});

test("11. Выход защищён при незавершённой записи, отказе и неполном сохранении", () => {
  const src=fs.readFileSync(require.resolve("../js/app.js"),"utf8");
  const handler=src.slice(src.indexOf('window.addEventListener("beforeunload"'),src.indexOf('window.addEventListener("pagehide"'));
  let leave,pending=false,flush=()=>{};
  const ctx={window:{addEventListener:(_,fn)=>{leave=fn}},ProjectStore:{isPending:()=>pending},
    flushPendingSave:()=>flush(),incompleteSave:false};
  const mark=vm.runInNewContext(stand.functionSource("setStorageStatus")+"\n"+handler+"\nsetStorageStatus",ctx);
  function blocked(){
    const event={preventDefault(){this.cancelled=true}};
    leave(event);
    return !!event.cancelled;
  }
  assert.equal(blocked(),false);
  pending=true;
  assert.equal(blocked(),true);
  pending=false;
  flush=()=>mark("failed");
  assert.equal(blocked(),true,"синхронный отказ при закрытии");
  flush=()=>{};
  assert.equal(blocked(),true,"защита переживает завершение транзакции");
  mark("ok");
  assert.equal(blocked(),false);
  mark("noplan");
  assert.equal(blocked(),true);
  mark("noplan",true);
  assert.equal(blocked(),false,"при загрузке старого файла нет новой несохранённой подложки");
});

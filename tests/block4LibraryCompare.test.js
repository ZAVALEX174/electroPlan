/* Блок 4.1: серийная расстановка (Shift+клик / обычный клик / Esc),
   группировка и сворачивание библиотеки «Готовые посты» (EPPostLibrary),
   закрепление карточек постов для сравнения (EPPostCompare + Shift+клик). */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");

const EPPostLibrary = require("../js/postLibrary.js");
const EPPostCompare = require("../js/postCompare.js");
const EPCatalog = require("../js/catalog.js");
const EPPosts = require("../js/posts.js");
const EPRoomAssign = require("../js/roomAssign.js");
const LG = require("../js/lightingGroups.js");
const stand = require("./helpers/appStand.js");

/* ---------- 1. EPPostLibrary: группировка по «Серия · Цвет» и сворачивание ---------- */

test("EPPostLibrary.groupTemplates: группирует по «Серия · Цвет», «Без накладки» идёт последней", () => {
  const frames = new Map([
    [1, { id: 1, series: ["Linea"], frameColor: "Белый" }],
    [2, { id: 2, series: ["Eikon Evo"], frameColor: "Антрацит" }],
    [3, { id: 3, series: ["Linea"], frameColor: "Белый" }]
  ]);
  const deps = {
    frameProduct: id => frames.get(id) || null,
    productSeries: EPCatalog.productSeries,
    productFacingValues: EPCatalog.productFacingValues
  };
  const templates = [
    { id: "t1", name: "Розетка", frameId: 1 },
    { id: "t2", name: "Без рамки", frameId: 999 },
    { id: "t3", name: "Выключатель", frameId: 2 },
    { id: "t4", name: "Двойная розетка", frameId: 3 }
  ];

  const groups = EPPostLibrary.groupTemplates(templates, deps);
  assert.deepEqual(groups.map(g => g.label), ["Eikon Evo · Антрацит", "Linea · Белый", "Без накладки"]);
  assert.deepEqual(groups[1].items.map(t => t.id), ["t1", "t4"], "порядок внутри группы сохраняется");
  assert.deepEqual(groups[2].items.map(t => t.id), ["t2"]);
});

test("EPPostLibrary: сворачивание группы сохраняется в prefs и скрывает сетку карточек", () => {
  const store = {};
  const prefs = {
    get: (k, def) => (k in store ? store[k] : def),
    set: (k, v) => { store[k] = v; }
  };
  const groups = [{ key: "linea|белый", label: "Linea · Белый", items: [{ id: "t1", name: "Пост 1" }] }];

  assert.equal(EPPostLibrary.readCollapsed(prefs).size, 0);
  EPPostLibrary.toggleCollapsed(prefs, "linea|белый");
  assert.equal(EPPostLibrary.readCollapsed(prefs).has("linea|белый"), true);

  const htmlCollapsed = EPPostLibrary.renderGroupsHtml(groups, {
    collapsed: EPPostLibrary.readCollapsed(prefs),
    renderCard: t => `<card>${t.name}</card>`
  });
  assert.match(htmlCollapsed, /is-collapsed/);
  assert.match(htmlCollapsed, /aria-expanded="false"/);
  assert.match(htmlCollapsed, /class="lib-group-grid" hidden>/);

  EPPostLibrary.toggleCollapsed(prefs, "linea|белый");
  assert.equal(EPPostLibrary.readCollapsed(prefs).has("linea|белый"), false);
  const htmlOpen = EPPostLibrary.renderGroupsHtml(groups, {
    collapsed: EPPostLibrary.readCollapsed(prefs),
    renderCard: t => `<card>${t.name}</card>`
  });
  assert.match(htmlOpen, /aria-expanded="true"/);
  assert.doesNotMatch(htmlOpen, /class="lib-group-grid" hidden>/);
});

/* ---------- 2. EPPostCompare: закрепление, связанные проходные и синхронизация ---------- */

test("EPPostCompare: toggle, pinMany, unpin, syncWithPosts и relatedPostIds", () => {
  let list = [];
  list = EPPostCompare.toggle(list, "p1");
  list = EPPostCompare.toggle(list, "p2");
  assert.deepEqual(list, ["p1", "p2"]);
  list = EPPostCompare.toggle(list, "p1");
  assert.deepEqual(list, ["p2"], "повторный toggle снимает пост");

  list = EPPostCompare.pinMany(list, ["p2", "p3", "p1"]);
  assert.deepEqual(list, ["p2", "p3", "p1"], "pinMany не дублирует уже закреплённые");

  list = EPPostCompare.syncWithPosts(list, [{ id: "p1" }, { id: "p3" }]);
  assert.deepEqual(list, ["p3", "p1"], "удалённый пост p2 вычищен при синхронизации");

  const posts = [
    { id: "p3", number: 3, keyCrossNumbers: ["Л1"] },
    { id: "p1", number: 1, keyCrossNumbers: ["Л1"] },
    { id: "p2", number: 2, keyCrossNumbers: ["Л2"] },
    { id: "p4", number: 4, keyCrossNumbers: ["", "Л1"] }
  ];
  const rel = EPPostCompare.relatedPostIds(posts[0], posts, { crossKeyOf: LG.crossGroupKey });
  assert.deepEqual(rel, ["p1", "p3", "p4"], "связанные по № Л1 отсортированы по номеру поста");
});

/* ---------- 3. Серийная расстановка: placePendingAtEvent и addPending ---------- */

test("Серийная расстановка: Shift+клик держит state.pending, обычный клик выходит в select", () => {
  let toolCalls = 0;
  let lastStatus = "";
  const classes = new Set(["placing"]);
  const state = {
    pending: { type: "post", templateId: "tpl1" },
    templates: [{ id: "tpl1", name: "Розетка", frameId: 10, mechanismIds: [20] }],
    posts: [],
    rooms: []
  };
  const ctx = {
    state,
    _placeOnPostIcon: null,
    _lastIconPlacement: null,
    canvas: { classList: { add: c => classes.add(c), remove: c => classes.delete(c) } },
    markCanvasUsed() {},
    uid: p => p + (state.posts.length + 1),
    EPPosts,
    EPRoomAssign,
    getRoomForPoint: () => null,
    frameForRoomPlacement: () => ({ blocked: false, frameId: 10 }),
    updateObjectRoom() {},
    setTool: () => { toolCalls++; state.pending = null; classes.delete("placing"); },
    renderAll() {},
    renderSummary() {},
    updateStatus: s => { lastStatus = s; },
    toast() {},
    clientToWorld: (x, y) => ({ x, y })
  };

  const placePendingAtEvent = stand.run(["canvasEventPoint", "addPending", "placePendingAtEvent"], ctx);
  /* Shift+клик: ставит 1-й пост и сохраняет режим размещения */
  placePendingAtEvent({ clientX: 100, clientY: 120, shiftKey: true });
  assert.equal(state.posts.length, 1);
  assert.equal(toolCalls, 0, "при Shift+клик setTool('select') не вызывается");
  assert.ok(state.pending && state.pending.templateId === "tpl1", "state.pending сохранён для серии");
  assert.ok(classes.has("placing"), "класс placing сохранён");
  assert.match(lastStatus, /Серия/);

  /* Второй Shift+клик: ставит 2-й пост и всё ещё держит режим */
  placePendingAtEvent({ clientX: 200, clientY: 120, shiftKey: true });
  assert.equal(state.posts.length, 2);
  assert.ok(state.pending, "после второго Shift+клик серия продолжается");

  /* Обычный клик без Shift: ставит 3-й пост и выходит в select */
  placePendingAtEvent({ clientX: 300, clientY: 120, shiftKey: false });
  assert.equal(state.posts.length, 3);
  assert.equal(toolCalls, 1, "обычный клик выходит в select");
  assert.equal(state.pending, null, "после обычного клика state.pending сброшен");
  assert.equal(classes.has("placing"), false);
});

/* ---------- 4. Shift+клик по посту в makeDraggable закрепляет карточку без переноса ---------- */

test("makeDraggable: Shift+клик по посту вызывает onPostShiftClick и не запускает выделение/перенос", () => {
  const listeners = {};
  const el = {
    dataset: {},
    style: {},
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener(type, fn) { listeners[type] = fn; }
  };
  const shifted = [];
  let selectedCalls = 0;
  const ctx = {
    HAS_POINTER: true,
    state: { pending: null, tool: "select", selected: null, posts: [{ id: "p7", x: 10, y: 10 }] },
    spaceDown: false,
    onPostShiftClick: id => shifted.push(id),
    selectEntity: () => { selectedCalls++; },
    ensureSelectTool: () => false,
    applySelectionClasses() {},
    renderProperties() {},
    renderRooms() {},
    removeEntity() {}
  };
  const makeDraggable = stand.run(["trackDrag", "makeDraggable"], ctx);
  const fn = typeof makeDraggable === "function" ? makeDraggable : makeDraggable.makeDraggable;
  fn(el, { id: "p7", x: 10, y: 10 }, "post");

  listeners.pointerdown({
    isPrimary: true, button: 0, clientX: 15, clientY: 15, pointerId: 1,
    ctrlKey: false, metaKey: false, shiftKey: true,
    preventDefault() {}, stopPropagation() {}
  });
  assert.deepEqual(shifted, ["p7"], "Shift+клик вызвал закрепление поста p7");
  assert.equal(selectedCalls, 0, "обычное выделение/перенос не запускались");
});

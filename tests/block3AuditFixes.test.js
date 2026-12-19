/* Воспроизведение и регрессионная защита трёх дефектов аудита Блока 3 (docs/ошибки-блока-3-для-Gemini.md):
   1. Пустой «№ проходной» не должен связывать клавиши (ни без комнат, ни внутри комнаты, ни диммер+клавиша).
   2. Eikon Vintage (.89 / .90) при отсутствии своей кнопки в каталоге не подменяется чужой отделкой.
   3. Конфликт нескольких ведущих диммеров (DIMMER_MULTIPLE) сохраняется в документах при выборе этажа с кнопкой. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const LG = require("../js/lightingGroups.js");
const LP = require("../js/lightingPlan.js");
const LBR = require("../js/lightingByRoom.js");
const EPFloorDocs = require("../js/floorDocs.js");
const EPEstimate = require("../js/estimate.js");
const EPPosts = require("../js/posts.js");
const EPPostFit = require("../js/postfit.js");
const EPCatalog = require("../js/catalog.js");
const EPMechColor = require("../js/mechColor.js");
const EPPlanLabels = require("../js/planLabels.js");
const stand = require("./helpers/appStand.js");

const ROOT = path.join(__dirname, "..");

function loadCatalog() {
  const win = {};
  const ctx = vm.createContext({ window: win, structuredClone });
  for (const name of ["catalog-vimar.js", "catalog-vimar-attrs.js", "data.js"]) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, "js", name), "utf8"), ctx);
  }
  const srcApp = fs.readFileSync(path.join(ROOT, "js/app.js"), "utf8");
  const controlKind = vm.runInNewContext(srcApp.match(/^const controlPlaceKind=.*$/m)[0] + ";controlPlaceKind");
  const products = win.EP_DATA.products;
  return { products, settings: JSON.parse(JSON.stringify(win.EP_DATA.settings)), controlKind };
}

const CAT = loadCatalog();
const byCode = (list, c) => list.find(p => String(p.code || "").trim().toUpperCase() === String(c).toUpperCase());

function runLighting(posts, { scheme = "classic", products = CAT.products, rooms = [] } = {}) {
  const product = id => products.find(p => p.id === Number(id));
  const seriesOf = p => (p && p.series) || [];
  const mechanisms = products.filter(p => p.kind === "mechanism");
  const boxes = products.filter(p => p.kind === "socket_box");
  const supports = products.filter(p => p.kind === "support");
  const colorKeyOf = p => EPMechColor.colorKey(p, { keyOf: EPCatalog.facingColorKey });
  const resolve = q => q.kind === "integrated"
    ? LP.resolveReplacement({ role: q.role, source: q.source }, mechanisms, { seriesOf, spanOf: EPCatalog.mechanismSpan, colorKeyOf }).product
    : LP.resolveMechanism({ role: q.role, series: q.series, key: q.source }, mechanisms, { seriesOf, spanOf: EPCatalog.mechanismSpan }).product;
  const roomName = new Map(rooms.map(r => [r.id, r.name]));
  const places = LP.collect(posts, { product, seriesOf, controlKind: CAT.controlKind });
  const plan = LBR.planByRooms({
    places,
    projectScheme: scheme,
    partitionKeyOf: p => (posts.find(po => po.id === p.postId) || {}).roomId || null,
    schemeForPartition: () => scheme,
    labelForPartition: key => roomName.get(key) || "",
    crossKeyOf: p => LG.crossGroupKey(p.crossNo),
    plan: LG.plan,
    planDeps: { seriesOf, findMechanism: resolve, probeMechanism: resolve }
  });
  const rows = LP.rowsByPost(plan, places, LG.GAP_TEXTS);
  const boxOpts = q => ({ ...q, boxes, frameModules: q.frame.slotCount, wantedWall: q.wallType });
  const pdeps = {
    product, frameProduct: product, mechanismSpan: EPCatalog.mechanismSpan,
    findBox: q => EPPostFit.findBox(boxOpts(q)),
    fallbackBox: q => EPPostFit.fallbackBox(boxOpts(q)),
    supportRequired: EPPostFit.supportRequired,
    resolveSupport: q => EPPostFit.resolveSupport({ ...q, supports, frameModules: q.frame.slotCount, seriesOf })
  };
  const est = EPEstimate.build({
    posts, devices: [], settings: { ...CAT.settings, lightingScheme: scheme, displayCurrency: "EUR" },
    product, frameProduct: product,
    postComposition: p => EPPosts.postComposition(p, pdeps),
    postCost: p => EPPosts.postCost(p, pdeps),
    lightingOf: p => rows.get(LP.postKey(p)) || []
  });
  return { plan, places, rows, est };
}

/* ---------- ДЕФЕКТ 1: пустой № проходной не связывает клавиши ---------- */

test("Дефект 1а: два поста БЕЗ комнат на разных этажах с одним названием и пустым № проходной → 2 выключателя и 0 линий", () => {
  const key = byCode(CAT.products, "31000.B");
  const frame = CAT.products.find(p => p.kind === "frame" && (p.series || []).includes("Linea") && p.slotCount === 2);
  const posts = [
    { id: "p1", floorId: "f1", roomId: null, number: 1, x: 100, y: 100, frameId: frame.id, wallType: "solid",
      mechanismIds: [key.id], keyGroups: ["Лестница"], keyCrossNumbers: [""], keyMechanisms: [] },
    { id: "p2", floorId: "f2", roomId: null, number: 2, x: 700, y: 100, frameId: frame.id, wallType: "solid",
      mechanismIds: [key.id], keyGroups: ["Лестница"], keyCrossNumbers: [""], keyMechanisms: [] }
  ];
  const { plan } = runLighting(posts);
  assert.deepEqual(plan.places.map(p => p.role), [LG.ROLES.SWITCH, LG.ROLES.SWITCH]);
  assert.deepEqual(plan.places.map(p => p.code), ["30000", "30000"]);
  assert.equal(EPEstimate.lightingPlanSumShown(plan, 1, "EUR"), 23.36);
  assert.deepEqual(plan.places.map(p => p.groupLabel), ["Лестница", "Лестница"], "название сохранено для подписи");

  const linked = stand.run(["postsForGroupLinks"], {
    state: { posts },
    EPLightingByRoom: LBR,
    EPLightingGroups: LG,
    POST_ICON_HALF: 12
  })();
  assert.equal(EPPlanLabels.groupChains(linked).length, 0, "пунктирной линии связи без номера нет");
  assert.deepEqual(JSON.parse(JSON.stringify(linked.map(p => (p.groups || []).map(g => g.label)))), [["Лестница"], ["Лестница"]], "подпись без линии сохранена");
});

test("Дефект 1б: два поста ВНУТРИ ОДНОЙ КОМНАТЫ с одним названием и пустым № проходной → 2 выключателя и 0 линий", () => {
  const key = byCode(CAT.products, "31000.B");
  const frame = CAT.products.find(p => p.kind === "frame" && (p.series || []).includes("Linea") && p.slotCount === 2);
  const rooms = [{ id: "r1", floorId: "f1", name: "Холл" }];
  const posts = [
    { id: "p1", floorId: "f1", roomId: "r1", number: 1, x: 100, y: 100, frameId: frame.id, wallType: "solid",
      mechanismIds: [key.id], keyGroups: ["Лестница"], keyCrossNumbers: [""], keyMechanisms: [] },
    { id: "p2", floorId: "f1", roomId: "r1", number: 2, x: 300, y: 100, frameId: frame.id, wallType: "solid",
      mechanismIds: [key.id], keyGroups: ["Лестница"], keyCrossNumbers: [""], keyMechanisms: [] }
  ];
  const { plan } = runLighting(posts, { rooms });
  assert.deepEqual(plan.places.map(p => p.role), [LG.ROLES.SWITCH, LG.ROLES.SWITCH]);
  assert.deepEqual(plan.places.map(p => p.code), ["30000", "30000"]);
  assert.equal(EPEstimate.lightingPlanSumShown(plan, 1, "EUR"), 23.36);

  const linked = stand.run(["postsForGroupLinks"], {
    state: { posts },
    EPLightingByRoom: LBR,
    EPLightingGroups: LG,
    POST_ICON_HALF: 12
  })();
  assert.equal(EPPlanLabels.groupChains(linked).length, 0, "внутри комнаты без номера пунктира нет");
});

test("Дефект 1в: диммер 30135.B + клавиша 31000.B с одним названием без номера → клавиша НЕ становится кнопкой", () => {
  const dimmer = byCode(CAT.products, "30135.B");
  const key = byCode(CAT.products, "31000.B");
  const frame = CAT.products.find(p => p.kind === "frame" && (p.series || []).includes("Linea") && p.slotCount === 2);
  const rooms = [{ id: "r1", floorId: "f1", name: "Зал" }];
  const posts = [
    { id: "p1", floorId: "f1", roomId: "r1", number: 1, frameId: frame.id, wallType: "solid",
      mechanismIds: [dimmer.id], keyGroups: ["Свет"], keyCrossNumbers: [""], keyMechanisms: [] },
    { id: "p2", floorId: "f1", roomId: "r1", number: 2, frameId: frame.id, wallType: "solid",
      mechanismIds: [key.id], keyGroups: ["Свет"], keyCrossNumbers: [""], keyMechanisms: [] }
  ];
  const { plan } = runLighting(posts, { rooms });
  assert.equal(plan.places[0].kind, "dimmer");
  assert.equal(plan.places[1].role, LG.ROLES.SWITCH, "без номера клавиша остаётся обычным выключателем");
  assert.equal(plan.places[1].code, "30000");
});

/* ---------- ДЕФЕКТ 2: Vintage при неполном прайсе не подменяет отделку ---------- */

test("Дефект 2: при отсутствии 22008.89 в каталоге 22004.89 НЕ подменяется на 22008.90 (и обратно)", () => {
  const frame = byCode(CAT.products, "22672.1.01");
  const v89 = byCode(CAT.products, "22004.89");
  const v90 = byCode(CAT.products, "22004.90");
  const makePosts = src => [1, 2, 3].map(i => ({
    id: "v" + i, number: i, frameId: frame.id, wallType: "solid",
    mechanismIds: [src.id], keyGroups: ["Свет"], keyCrossNumbers: ["Л1"], keyMechanisms: []
  }));

  /* 1) Исключаем 22008.89 → для 22004.89 должен быть пробел, а не 22008.90 */
  const without89 = CAT.products.filter(p => p.code !== "22008.89");
  const r89 = runLighting(makePosts(v89), { scheme: "relay", products: without89 });
  assert.equal(r89.plan.missingTotal, 3);
  assert.ok(r89.plan.places.every(p => p.missing && p.missingReason === LG.GAPS.NOT_IN_SERIES && p.code === null));
  const estCodes89 = r89.est.groups.flatMap(g => g.items.map(it => it.code));
  assert.ok(!estCodes89.includes("22008.90"), "в смете не должно быть чужой отделки 22008.90");

  /* 2) Обратный случай: исключаем 22008.90 → для 22004.90 должен быть пробел, а не 22008.89 */
  const without90 = CAT.products.filter(p => p.code !== "22008.90");
  const r90 = runLighting(makePosts(v90), { scheme: "relay", products: without90 });
  assert.equal(r90.plan.missingTotal, 3);
  assert.ok(r90.plan.places.every(p => p.missing && p.missingReason === LG.GAPS.NOT_IN_SERIES && p.code === null));
  const estCodes90 = r90.est.groups.flatMap(g => g.items.map(it => it.code));
  assert.ok(!estCodes90.includes("22008.89"), "в смете не должно быть чужой отделки 22008.89");

  /* 3) Исключаем обе кнопки 22008.89 и 22008.90 → пробел */
  const withoutBoth = CAT.products.filter(p => p.code !== "22008.89" && p.code !== "22008.90");
  const rBoth = runLighting(makePosts(v89), { scheme: "relay", products: withoutBoth });
  assert.equal(rBoth.plan.missingTotal, 3);
  assert.ok(rBoth.plan.places.every(p => p.missing && p.code === null));
});

/* ---------- ДЕФЕКТ 3: конфликт нескольких диммеров при выборе этажа с кнопкой ---------- */

test("Дефект 3: при выборе Этажа 3 (только кнопка) предупреждение DIMMER_MULTIPLE сохраняется, а на постороннем этаже отсутствует", () => {
  const dimmer = byCode(CAT.products, "30135.B");
  const key = byCode(CAT.products, "31000.B");
  const frame = CAT.products.find(p => p.kind === "frame" && (p.series || []).includes("Linea") && p.slotCount === 2);
  const rooms = [
    { id: "r1", floorId: "f1", name: "Холл 1" },
    { id: "r2", floorId: "f2", name: "Холл 2" },
    { id: "r3", floorId: "f3", name: "Холл 3" },
    { id: "r4", floorId: "f4", name: "Подвал" }
  ];
  const posts = [
    { id: "p1", floorId: "f1", roomId: "r1", number: 1, frameId: frame.id, wallType: "solid",
      mechanismIds: [dimmer.id], keyGroups: ["Лестница"], keyCrossNumbers: ["x"], keyMechanisms: [] },
    { id: "p2", floorId: "f2", roomId: "r2", number: 2, frameId: frame.id, wallType: "solid",
      mechanismIds: [dimmer.id], keyGroups: ["Лестница"], keyCrossNumbers: ["x"], keyMechanisms: [] },
    { id: "p3", floorId: "f3", roomId: "r3", number: 3, frameId: frame.id, wallType: "solid",
      mechanismIds: [key.id], keyGroups: ["Лестница"], keyCrossNumbers: ["x"], keyMechanisms: [] },
    { id: "p4", floorId: "f4", roomId: "r4", number: 4, frameId: frame.id, wallType: "solid",
      mechanismIds: [key.id], keyGroups: ["Лестница"], keyCrossNumbers: [""], keyMechanisms: [] }
  ];
  const full = runLighting(posts, { rooms });
  const lightObj = { plan: full.plan, places: full.places, rows: full.rows };

  /* Все этажи: одно предупреждение, 2 ведущих */
  const allGaps = full.plan.gaps.filter(g => g.kind === LG.GAPS.DIMMER_MULTIPLE);
  assert.equal(allGaps.length, 1);
  assert.equal(allGaps[0].places.length, 2);

  /* Только Этаж 3 (кнопка 30008): предупреждение СОХРАНЯЕТСЯ, places=[], в HTML есть текст, кнопки не выдаются за ведущих */
  const f3 = EPFloorDocs.filterLighting(lightObj, [posts[2]], [rooms[2]]);
  assert.equal(f3.plan.places.length, 1);
  assert.equal(f3.plan.places[0].code, "30008");
  const g3 = f3.plan.gaps.filter(g => g.kind === LG.GAPS.DIMMER_MULTIPLE);
  assert.equal(g3.length, 1, "на Этаже 3 с кнопкой предупреждение DIMMER_MULTIPLE обязано сохраниться");
  assert.deepEqual(g3[0].places, [], "places пуст — кнопка не выдаётся за ведущий диммер");
  assert.match(g3[0].text, /полном проекте|всей группе/i);
  const html3 = LP.buildHtml(f3.plan, { moneyShown: n => `${Number(n).toFixed(2)} €` });
  assert.match(html3, /несколько диммеров/i);
  assert.doesNotMatch(html3, /мест:\s*1/, "не печатает ложное 'мест: 1' за кнопку");

  /* Только Этаж 1 (1 ведущий из 2): предупреждение сохраняется, places=[0], текст поясняет конфликт всей группы */
  const f1 = EPFloorDocs.filterLighting(lightObj, [posts[0]], [rooms[0]]);
  const g1 = f1.plan.gaps.filter(g => g.kind === LG.GAPS.DIMMER_MULTIPLE);
  assert.equal(g1.length, 1);
  assert.equal(g1[0].places.length, 1);
  assert.match(g1[0].text, /полном проекте|всей группе/i);

  /* Только посторонний Этаж 4 (одноимённая группа «Лестница» без номера): предупреждения НЕТ */
  const f4 = EPFloorDocs.filterLighting(lightObj, [posts[3]], [rooms[3]]);
  assert.equal(f4.plan.gaps.filter(g => g.kind === LG.GAPS.DIMMER_MULTIPLE).length, 0,
    "посторонний этаж с одноимённой группой не должен получать чужой конфликт диммеров");
});

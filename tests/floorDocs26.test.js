/* Пункт 2.6: многоэтажные документы (КП и лист монтажника).
   Проверяем:
   1. Обратную совместимость (0 или 1 этаж) — байт-в-байт прежний вывод.
   2. Частичный выбор этажей в КП (3 этажа с межэтажной проходной Л1 → выбраны Этаж 1 и Этаж 3):
      - роли проходных считаются по всему проекту (Этаж 3 остаётся инвертором 30012);
      - сумма оборудования по этажам равна оборудованию общего расчёта (и в EUR, и в RUB);
      - единый итог КП и шапка выбранных этажей.
   3. Лист монтажника по этажам:
      - заголовки планов/фрагментов (count = 0, 2, 4) с названием этажа;
      - одноимённые комнаты («Холл») на разных этажах не сливаются;
      - таблица межэтажных связей (только ≥2 этажей, без одноэтажных проходных, showArticles, XSS-экранирование);
      - окно листа монтажника (выбор этажей, блокировка при 0 выбранных). */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const EPFloorDocs = require("../js/floorDocs.js");
const EPEstimate = require("../js/estimate.js");
const EPOfferPdf = require("../js/offerPdf.js");
const EPInstallPlan = require("../js/installPlan.js");
const EPPlanLabels = require("../js/planLabels.js");
const EPInstallSheet = require("../js/installSheet.js");
const EPInstallSheetOptions = require("../js/installSheetOptions.js");
const EPInstallSheetWindow = require("../js/installSheetWindow.js");
const EPPosts = require("../js/posts.js");
const EPPostFit = require("../js/postfit.js");
const EPCatalog = require("../js/catalog.js");
const LP = require("../js/lightingPlan.js");
const LG = require("../js/lightingGroups.js");
const LBR = require("../js/lightingByRoom.js");

const esc = s => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/'/g, "&#39;");

/* Загружаем настоящий каталог VIMAR один раз для всех расчётных тестов. */
function loadCatalog() {
  const win = {};
  const ctx = vm.createContext({ window: win, structuredClone });
  for (const name of ["catalog-vimar.js", "catalog-vimar-attrs.js", "data.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "../js", name), "utf8"), ctx);
  }
  const products = win.EP_DATA.products;
  const mechanisms = products.filter(p => p.kind === "mechanism");
  const product = id => products.find(p => p.id === Number(id));
  const frameProduct = p => p && p.frameId ? product(p.frameId) : null;
  const seriesOf = p => (p && p.series) || [];
  const mechanismSpan = item => EPCatalog.mechanismSpan(item);
  const findBox = (q) => EPPostFit.findBox(q, products);
  const fallbackBox = (q) => EPPostFit.fallbackBox(q, products);
  const resolveSupport = (frame, mods, postCount) => EPPostFit.resolveSupport(frame, mods, postCount, products);
  const postDeps = () => ({ product, frameProduct, mechanismSpan, findBox, fallbackBox, resolveSupport });
  const postComposition = p => EPPosts.postComposition(p, postDeps());
  const postCost = p => EPPosts.postCost(p, postDeps());
  const resolveMech = query => LP.resolveMechanism({ role: query.role, series: query.series, key: query.source }, mechanisms).product;

  function calcLighting(posts) {
    const roomOf = new Map(posts.map(p => [p.id, p.roomId]));
    const sources = LP.collect(posts, { product, seriesOf, isKey: p => p?.partRole === "key" });
    const plan = LBR.planByRooms({
      places: sources,
      projectScheme: "classic",
      partitionKeyOf: p => roomOf.get(p.postId),
      schemeForPartition: () => "classic",
      crossKeyOf: p => LG.crossGroupKey(p.crossNo),
      plan: LG.plan,
      planDeps: { seriesOf, findMechanism: resolveMech, probeMechanism: resolveMech }
    });
    const byPost = LP.rowsByPost(plan, sources, LG.GAP_TEXTS);
    return { plan, byPost };
  }
  const lightingOf = light => post => {
    const key = post && post.id != null ? "p:" + String(post.id) : "";
    return (light && light.byPost && light.byPost.get(key)) || [];
  };

  return {
    settings: JSON.parse(JSON.stringify(win.EP_DATA.settings)),
    products, product, frameProduct, postComposition, postCost, calcLighting, lightingOf
  };
}

const cat = loadCatalog();

function threeFloorProject() {
  const floors = [
    { id: "floor-1", name: "Этаж 1", box: { x: 0, y: 0, width: 600, height: 400 } },
    { id: "floor-2", name: "Этаж 2", box: { x: 700, y: 0, width: 600, height: 400 } },
    { id: "floor-3", name: "Этаж 3", box: { x: 1400, y: 0, width: 600, height: 400 } }
  ];
  const rooms = [
    { id: "hall-1", floorId: "floor-1", name: "Холл", x: 100, y: 100 },
    { id: "hall-2", floorId: "floor-2", name: "Холл", x: 800, y: 100 },
    { id: "hall-3", floorId: "floor-3", name: "Холл", x: 1500, y: 100 }
  ];
  const posts = [
    { id: "stair-1", floorId: "floor-1", roomId: "hall-1", number: 1, name: "Лестница", x: 180, y: 160,
      frameId: 203100, wallType: "solid", mechanismIds: [203245], keyGroups: ["Лестница"], keyCrossNumbers: ["Л1"], keyMechanisms: [] },
    { id: "stair-2", floorId: "floor-2", roomId: "hall-2", number: 2, name: "Лестница", x: 860, y: 160,
      frameId: 203100, wallType: "solid", mechanismIds: [203245], keyGroups: ["Лестница"], keyCrossNumbers: ["Л1"], keyMechanisms: [] },
    { id: "stair-3", floorId: "floor-3", roomId: "hall-3", number: 3, name: "Лестница", x: 1540, y: 160,
      frameId: 203100, wallType: "solid", mechanismIds: [203245], keyGroups: ["Лестница"], keyCrossNumbers: ["Л1"], keyMechanisms: [] }
  ];
  return { floors, rooms, posts, devices: [] };
}

/* ---------- 1. Обратная совместимость (0 или 1 этаж) ---------- */

test("1. Обратная совместимость: floors=[] и floors.length===1 дают прозрачный режим и прежний HTML", () => {
  const post1 = { id: "p1", roomId: "r1", number: 1, frameId: 203100, wallType: "solid", mechanismIds: [203245], keyGroups: ["Свет"], keyCrossNumbers: [] };
  const room1 = { id: "r1", name: "Гостиная", x: 100, y: 100 };

  const scope0 = EPFloorDocs.filterScope({ floors: [], posts: [post1], rooms: [room1], devices: [] }, ["floor-1"]);
  assert.equal(scope0.allSelected, true);
  assert.equal(scope0.posts.length, 1);

  const scope1 = EPFloorDocs.filterScope({ floors: [{ id: "floor-1", name: "Этаж 1" }], posts: [post1], rooms: [room1], devices: [] }, []);
  assert.equal(scope1.allSelected, true);
  assert.equal(scope1.posts.length, 1);

  /* EPOfferPdf.buildHtml без новых полей даёт байт-в-байт одинаковый результат */
  const est = EPEstimate.build({
    devices: [], posts: [post1],
    product: cat.product, frameProduct: cat.frameProduct,
    postCost: cat.postCost, postComposition: cat.postComposition,
    settings: cat.settings
  });
  const baseDeps = {
    money: n => `${Number(n).toFixed(2)} €`,
    moneyShown: n => `${Number(n).toFixed(2)} €`,
    displayRate: () => 1,
    displayCurrency: () => "EUR",
    esc,
    settings: cat.settings,
    header: { project: "Тест", date: "2026-12-15" }
  };
  const htmlA = EPOfferPdf.buildHtml(est, baseDeps);
  const htmlB = EPOfferPdf.buildHtml(est, Object.assign({}, baseDeps, { floorSummaryHtml: "", floorScopeLabel: "" }));
  assert.equal(htmlA, htmlB, "пустые поля этажности не меняют вывод КП ни на байт");
  assert.ok(!htmlA.includes("Итого по этажам"));
  assert.ok(!htmlA.includes("<b>Этажи:</b>"));

  /* EPInstallPlan без floorName не добавляет префикс этажа */
  const planSpec = { posts: [{ number: 1, x: 50, y: 50 }], rooms: [{ name: "Гостиная", x: 60, y: 60 }] };
  const planHtml = EPInstallPlan.buildHtml(planSpec, 2, EPPlanLabels, { esc });
  assert.ok(planHtml.includes(">Общий план<"), "заголовок общего плана без префикса этажа");
  assert.ok(!planHtml.includes("— Общий план"), "нет тире этажа в одноэтажном режиме");

  /* EPInstallSheet без floorName и interFloorLinksHtml */
  const sheetHtml = EPInstallSheet.buildHtml({
    posts: [
      { number: 1, room: "Холл", modules: [], fittings: [] },
      { number: 2, room: "Холл", modules: [], fittings: [] }
    ]
  }, { esc });
  assert.ok(sheetHtml.includes('<h2 class="room-heading">Холл</h2>'));
  assert.ok(!sheetHtml.includes("Межэтажные связи"));
});

/* ---------- 2. Частичный выбор этажей в КП + сохранение ролей проходных ---------- */

test("2. КП на Этаж 1 и Этаж 3 сохраняет инвертор 30012 на Этаж 3 и сходится в деньгах", () => {
  const proj = threeFloorProject();
  /* Обязательно считаем освещение по ВСЕМУ проекту (3 этажа) */
  const fullLight = cat.calcLighting(proj.posts);
  const scope = EPFloorDocs.filterScope(proj, ["floor-1", "floor-3"]);

  assert.equal(scope.allSelected, false);
  assert.deepEqual(scope.floors.map(f => f.id), ["floor-1", "floor-3"]);
  assert.deepEqual(scope.posts.map(p => p.id), ["stair-1", "stair-3"]);
  assert.deepEqual(scope.rooms.map(r => r.id), ["hall-1", "hall-3"]);

  /* Проверяем роли в выбранных постах при расчёте по всему проекту */
  const rows1 = cat.lightingOf(fullLight)(scope.posts[0]);
  const rows3 = cat.lightingOf(fullLight)(scope.posts[1]);
  assert.equal(rows1[0].code, "30004", "Этаж 1 остаётся переключателем 30004");
  assert.equal(rows3[0].code, "30012", "Этаж 3 остаётся инвертором 30012 (не деградирует в переключатель!)");

  /* Контрпример (контроль мутации): если бы освещение посчитали только по scope.posts,
     Этаж 3 стал бы переключателем 30004 и цена упала бы! */
  const wrongLight = cat.calcLighting(scope.posts);
  assert.equal(cat.lightingOf(wrongLight)(scope.posts[1])[0].code, "30004",
    "при ошибочном расчёте только по выбранным этажам 30012 превратился бы в 30004");

  /* Единая смета по выбранным этажам */
  const settings = Object.assign({}, cat.settings, { discountPercent: 10, materialsPercent: 7, workPercent: 18, vatMode: "surcharge", vatPercent: 20 });
  const est = EPEstimate.build({
    devices: scope.devices,
    posts: scope.posts,
    product: cat.product,
    frameProduct: cat.frameProduct,
    postCost: cat.postCost,
    postComposition: cat.postComposition,
    lightingOf: cat.lightingOf(fullLight),
    settings,
    packMultiple: false
  });
  const wrongEst = EPEstimate.build({
    devices: scope.devices,
    posts: scope.posts,
    product: cat.product,
    frameProduct: cat.frameProduct,
    postCost: cat.postCost,
    postComposition: cat.postComposition,
    lightingOf: cat.lightingOf(wrongLight),
    settings,
    packMultiple: false
  });
  assert.ok(est.equipment > wrongEst.equipment,
    "оборудование с инвертором 30012 строго дороже ошибочного расчёта с двумя переключателями");

  /* Строки «Итого по этажам» в рублях при дробном курсе 92.5 */
  const rate = 92.5, currency = "RUB";
  const floorRows = EPFloorDocs.floorSummaryRows(scope.floors, scope.posts, scope.devices, scope.rooms, {
    allFloors: proj.floors,
    product: cat.product,
    frameProduct: cat.frameProduct,
    postCost: cat.postCost,
    postComposition: cat.postComposition,
    lightingOf: cat.lightingOf(fullLight),
    settings,
    rate,
    currency
  });
  assert.equal(floorRows.length, 2);
  assert.equal(floorRows[0].name, "Этаж 1");
  assert.equal(floorRows[1].name, "Этаж 3");
  assert.equal(floorRows[0].postCount, 1);
  assert.equal(floorRows[1].postCount, 1);
  assert.ok(floorRows[1].equipment > floorRows[0].equipment, "Этаж 3 с инвертором дороже Этажа 1 с переключателем");

  /* Сумма по этажам == оборудованию общего расчёта в базовой валюте и в рублях */
  const sumBase = Math.round((floorRows[0].equipment + floorRows[1].equipment) * 100) / 100;
  assert.equal(sumBase, Math.round(est.equipment * 100) / 100, "сумма оборудования этажей в EUR равна общему est.equipment");
  const specShown = EPEstimate.specShown(est, rate, currency);
  const sumShown = floorRows[0].equipmentShown + floorRows[1].equipmentShown;
  assert.equal(sumShown, specShown.equipment, "сумма оборудования этажей в RUB равна общему specShown.equipment");

  /* Единый блок итогов + таблица «Итого по этажам» + подпись выбранных этажей в HTML КП */
  const moneyShown = n => `${Math.round(n)} ₽`;
  const floorSummaryHtml = EPFloorDocs.floorSummaryHtml(floorRows, { esc, moneyShown, prices: true });
  const offerHtml = EPOfferPdf.buildHtml(est, {
    money: n => `${Math.round(n * rate)} ₽`,
    moneyShown,
    displayRate: () => rate,
    displayCurrency: () => currency,
    esc,
    settings,
    header: { project: "Коттедж", date: "2026-12-15" },
    floorSummaryHtml,
    floorScopeLabel: "Этаж 1, Этаж 3"
  });
  assert.ok(offerHtml.includes("<b>Этажи:</b> Этаж 1, Этаж 3"), "в шапке КП указаны выбранные этажи");
  assert.ok(offerHtml.includes("Итого по этажам"), "в КП есть таблица Итого по этажам");
  assert.ok(offerHtml.indexOf("Итого по этажам") < offerHtml.indexOf('class="totals"'),
    "таблица Итого по этажам стоит перед общим блоком итогов");
  assert.ok(!offerHtml.includes("Этаж 2"), "невыбранный Этаж 2 не попал в КП");

  /* При выключенных ценах таблица «Итого по этажам» скрывается */
  assert.equal(EPFloorDocs.floorSummaryHtml(floorRows, { esc, moneyShown, prices: false }), "");
});

/* ---------- 3. Лист монтажника по этажам ---------- */

test("3a. EPInstallPlan с floorName добавляет название этажа при count = 0, 2, 4", () => {
  const spec = {
    floorName: "Этаж 2",
    posts: [{ number: 2, x: 100, y: 100 }],
    rooms: [{ name: "Холл", x: 120, y: 120 }]
  };
  const html0 = EPInstallPlan.buildHtml(spec, 0, EPPlanLabels, { esc });
  assert.ok(html0.includes("Этаж 2 — Расположение постов на плане"), "count=0 включает название этажа");

  const html2 = EPInstallPlan.buildHtml(spec, 2, EPPlanLabels, { esc });
  assert.ok(html2.includes("Этаж 2 — Общий план"), "count=2: общий план с названием этажа");
  assert.ok(html2.includes("Этаж 2 — Фрагмент 1 из 2"), "count=2: фрагмент 1 с названием этажа");
  assert.ok(html2.includes("Этаж 2 — Фрагмент 2 из 2"), "count=2: фрагмент 2 с названием этажа");

  const html4 = EPInstallPlan.buildHtml(spec, 4, EPPlanLabels, { esc });
  assert.ok(html4.includes("Этаж 2 — Общий план"), "count=4: общий план с названием этажа");
  assert.ok(html4.includes("Этаж 2 — Фрагмент 1 из 4 · Сверху слева"), "count=4: фрагмент 1 с названием этажа");
  assert.ok(html4.includes("Этаж 2 — Фрагмент 4 из 4 · Снизу справа"), "count=4: фрагмент 4 с названием этажа");
});

test("3b. EPInstallSheet не сливает одноимённые комнаты «Холл» разных этажей", () => {
  const html = EPInstallSheet.buildHtml({
    posts: [
      { number: 1, room: "Холл", floorName: "Этаж 1", modules: [], fittings: [] },
      { number: 2, room: "Холл", floorName: "Этаж 2", modules: [], fittings: [] }
    ]
  }, { esc });
  assert.ok(html.includes('<h2 class="room-heading">Этаж 1 · Холл</h2>'));
  assert.ok(html.includes('<h2 class="room-heading">Этаж 2 · Холл</h2>'));
  assert.equal((html.match(/class="room-heading"/g) || []).length, 2, "два отдельных раздела комнат");
});

test("3c. interFloorLinks и interFloorLinksHtml: только межэтажные, showArticles и экранирование XSS", () => {
  const proj = threeFloorProject();
  /* Добавим одноэтажную проходную П1 на Этаж 1 (два поста на одном этаже — НЕ межэтажная!) */
  proj.posts.push(
    { id: "same-1", floorId: "floor-1", roomId: "hall-1", number: 4, name: "Коридор А", x: 100, y: 200,
      frameId: 203100, wallType: "solid", mechanismIds: [203245], keyGroups: ["Коридор"], keyCrossNumbers: ["П1"], keyMechanisms: [] },
    { id: "same-2", floorId: "floor-1", roomId: "hall-1", number: 5, name: "Коридор Б", x: 200, y: 200,
      frameId: 203100, wallType: "solid", mechanismIds: [203245], keyGroups: ["Коридор"], keyCrossNumbers: ["П1"], keyMechanisms: [] }
  );
  const fullLight = cat.calcLighting(proj.posts);
  const links = EPFloorDocs.interFloorLinks(proj.posts, proj.rooms, proj.floors, cat.lightingOf(fullLight));

  assert.equal(links.length, 1, "в таблицу попала только межэтажная Л1, одноэтажная П1 исключена");
  assert.equal(links[0].cross, "Л1");
  assert.equal(links[0].groupLabel, "Лестница");
  assert.equal(links[0].places.length, 3);
  assert.deepEqual(links[0].places.map(p => p.code), ["30004", "30004", "30012"]);

  const htmlWithArt = EPFloorDocs.interFloorLinksHtml(links, { esc, showArticles: true });
  assert.ok(htmlWithArt.includes("Межэтажные связи (проходные)"));
  assert.ok(htmlWithArt.includes("30004"));
  assert.ok(htmlWithArt.includes("30012"));
  assert.ok(htmlWithArt.includes("Инвертор"));

  const htmlNoArt = EPFloorDocs.interFloorLinksHtml(links, { esc, showArticles: false });
  assert.ok(htmlNoArt.includes("Инвертор"), "роль остаётся при скрытых артикулах");
  assert.ok(!htmlNoArt.includes("30004"), "артикул 30004 скрыт при showArticles:false");
  assert.ok(!htmlNoArt.includes("30012"), "артикул 30012 скрыт при showArticles:false");

  /* Вставка таблицы в EPInstallSheet.buildHtml */
  const sheetHtml = EPInstallSheet.buildHtml({
    posts: [{ number: 1, room: "Холл", floorName: "Этаж 1", modules: [], fittings: [] }],
    interFloorLinksHtml: htmlWithArt
  }, { esc });
  assert.ok(sheetHtml.includes("Межэтажные связи (проходные)"));

  /* Экранирование HTML-символов (XSS-защита) */
  const xssRows = [{
    cross: '<script>alert(1)</script>',
    groupLabel: '<img src=x onerror=1>',
    places: [{ floorName: 'Этаж <b>1</b>', roomName: '"Холл"', postNumber: 1, roleLabel: 'Переключатель', code: '<30004>' }]
  }];
  const xssHtml = EPFloorDocs.interFloorLinksHtml(xssRows, { esc, showArticles: true });
  assert.ok(!xssHtml.includes("<script>"), "тег <script> экранирован");
  assert.ok(xssHtml.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
  assert.ok(!xssHtml.includes("<img src=x"), "тег <img> экранирован");
  assert.ok(xssHtml.includes("Этаж &lt;b&gt;1&lt;/b&gt;"));
});

test("3d. EPInstallSheetWindow: выбор этажей показывается при floors.length > 1 и передаёт floorIds", () => {
  const classList = () => {
    const s = new Set();
    return { add: c => s.add(c), remove: c => s.delete(c), contains: c => s.has(c),
      toggle: (c, f) => { if (f === undefined) f = !s.has(c); f ? s.add(c) : s.delete(c); return f; } };
  };
  const mkNode = extra => Object.assign({
    innerHTML: "", hidden: false, disabled: false, checked: false,
    dataset: {}, classList: classList(), onclick: null, onchange: null, focus() {}
  }, extra);

  const floorCheckboxes = [
    { dataset: { sheetFloorId: "floor-1" }, checked: true },
    { dataset: { sheetFloorId: "floor-2" }, checked: true }
  ];
  const inputs = {};
  EPInstallSheetOptions.fields.forEach(([k]) => { inputs[k] = mkNode({ dataset: { sheetKey: k } }); });
  const nodes = {
    installSheetOptionsFields: mkNode({ querySelector: sel => {
      const m = sel.match(/data-sheet-key="([^"]+)"/); return m ? inputs[m[1]] : null; } }),
    installSheetCustomPresets: mkNode({}),
    installSheetWindowModal: mkNode({}),
    installSheetWindowClose: mkNode({}),
    installSheetWindowOpen: mkNode({}),
    installSheetPlanLayoutField: mkNode({}),
    installSheetSymbols: mkNode({ value: "numbers" }),
    installSheetPlanLayout: mkNode({ value: "2" }),
    installSheetPlanHint: mkNode({ hidden: true }),
    installSheetFloorsSection: mkNode({ hidden: true }),
    installSheetFloorsList: mkNode({
      querySelectorAll: () => floorCheckboxes.filter(c => c.checked)
    })
  };
  global.document = { querySelectorAll: () => [] };
  let opts = EPInstallSheetOptions.preset("builder");
  const win = EPInstallSheetWindow.create({
    $: id => nodes[id], esc,
    EPPrefs: { get: (_, d) => d, set: () => {} },
    EPInstallSheetOptions,
    readOptions: () => EPInstallSheetOptions.normalize(opts),
    writeOptions: o => { opts = EPInstallSheetOptions.normalize(o); }
  });

  /* 1 этаж → секция скрыта */
  win.open({ target: "project", floors: [{ id: "floor-1", name: "Этаж 1" }], print: () => {} });
  assert.equal(nodes.installSheetFloorsSection.hidden, true);

  /* 2 этажа → секция показана */
  let gotArgs = null;
  win.open({
    target: "project",
    floors: [{ id: "floor-1", name: "Этаж 1" }, { id: "floor-2", name: "Этаж 2" }],
    print: (...args) => { gotArgs = args; }
  });
  assert.equal(nodes.installSheetFloorsSection.hidden, false);
  assert.equal(nodes.installSheetWindowOpen.disabled, false);

  /* Сняли все этажи → кнопка заблокирована */
  floorCheckboxes[0].checked = false;
  floorCheckboxes[1].checked = false;
  nodes.installSheetFloorsList.onchange();
  assert.equal(nodes.installSheetWindowOpen.disabled, true);

  /* Выбрали только Этаж 2 → кнопка разблокирована, print получил ["floor-2"] */
  floorCheckboxes[1].checked = true;
  nodes.installSheetFloorsList.onchange();
  assert.equal(nodes.installSheetWindowOpen.disabled, false);
  nodes.installSheetWindowOpen.onclick();
  assert.deepEqual(gotArgs, [2, "numbers", ["floor-2"]]);
});

/* ---------- 4. filterLighting + связка docs.js (supplierSpecData, lightingHtml) ---------- */

test("4. filterLighting: Этаж 1 (classic, 20 €) + Этаж 2 (relay, 25 € + реле) → выбор Этажа 1 отсекает реле и группу Этажа 2", () => {
  const stand = require("./helpers/appStand.js");
  const EPSupplierSpec = require("../js/supplierSpec.js");

  const products = [
    { id: 101, code: "K1", name: "Клавиша 1М", kind: "mechanism", partRole: "key", series: ["TestSeries"], price: 5, unit: "шт" },
    { id: 102, code: "S1", name: "Розетка 2М", kind: "mechanism", series: ["TestSeries"], price: 10, unit: "шт" },
    { id: 201, code: "M-SW", name: "Выключатель 1М", kind: "mechanism", partRole: "bare_mechanism", controlRole: "switch", series: ["TestSeries"], price: 20, unit: "шт" },
    { id: 202, code: "M-BTN", name: "Кнопка 1М", kind: "mechanism", partRole: "bare_mechanism", controlRole: "button", series: ["TestSeries"], price: 25, unit: "шт" }
  ];
  const product = id => products.find(p => p.id === Number(id)) || null;
  const seriesOf = p => (p && p.series) || [];
  const resolveMech = q => LP.resolveMechanism({ role: q.role, series: q.series, key: q.source }, products).product;

  const floors = [
    { id: "f1", name: "Этаж 1" },
    { id: "f2", name: "Этаж 2" }
  ];
  const rooms = [
    { id: "r1", floorId: "f1", name: "Гостиная", lightingScheme: "classic" },
    { id: "r2", floorId: "f2", name: "Спальня", lightingScheme: "relay" }
  ];
  const posts = [
    { id: "p1", floorId: "f1", roomId: "r1", number: 1, mechanismIds: [101], keyGroups: ["Свет 1"], keyCrossNumbers: [], keyMechanisms: [] },
    { id: "p2", floorId: "f2", roomId: "r2", number: 2, mechanismIds: [101], keyGroups: ["Люстра 2"], keyCrossNumbers: [], keyMechanisms: [] }
  ];

  function buildLight(postList, roomList) {
    const roomById = new Map(roomList.map(r => [r.id, r]));
    const roomOfPost = new Map(postList.map(p => [p.id, p.roomId]));
    const sources = LP.collect(postList, { product, seriesOf, isKey: p => p?.partRole === "key" });
    const plan = LBR.planByRooms({
      places: sources,
      projectScheme: "classic",
      partitionKeyOf: pl => roomOfPost.get(pl.postId),
      schemeForPartition: rid => (roomById.get(rid)?.lightingScheme) || "classic",
      labelForPartition: rid => (roomById.get(rid)?.name) || "",
      crossKeyOf: pl => LG.crossGroupKey(pl.crossNo),
      plan: LG.plan,
      planDeps: { seriesOf, findMechanism: resolveMech, probeMechanism: resolveMech }
    });
    const rows = LP.rowsByPost(plan, sources, LG.GAP_TEXTS);
    return { plan, places: sources, rows, ambiguous: [] };
  }

  /* Полный 2-этажный расчёт: 20 + 25 = 45 € и 1 импульсное реле */
  const fullLight = buildLight(posts, rooms);
  assert.equal(fullLight.plan.groups.length, 2);
  assert.equal(fullLight.plan.relayTotal, 1);
  assert.equal(EPEstimate.lightingPlanSumShown(fullLight.plan, 1, "EUR"), 45);

  /* Фильтруем под Этаж 1 */
  const scope1 = EPFloorDocs.filterScope({ floors, rooms, posts, devices: [] }, ["f1"]);
  const docLight = EPFloorDocs.filterLighting(fullLight, scope1.posts, scope1.rooms);

  assert.equal(docLight.plan.groups.length, 1);
  assert.equal(docLight.plan.groups[0].label, "Свет 1");
  assert.equal(docLight.plan.relayTotal, 0);
  assert.equal(docLight.plan.relays.length, 0);
  assert.equal(EPEstimate.lightingPlanSumShown(docLight.plan, 1, "EUR"), 20,
    "сумма блока «Группы света» для Этажа 1 равна 20 €, а не 45 €");

  const lightHtml = LP.buildHtml(docLight.plan, {
    esc,
    moneyShown: n => `${Number(n).toFixed(2)} €`,
    title: "Группы света",
    total: EPEstimate.lightingPlanSumShown(docLight.plan, 1, "EUR")
  });
  assert.ok(lightHtml.includes("Свет 1"), "в блоке присутствует «Свет 1»");
  assert.ok(!lightHtml.includes("Люстра 2"), "«Люстра 2» Этажа 2 не попала в блок");
  assert.ok(!lightHtml.includes("Импульсное реле"), "реле Этажа 2 не попало в блок");
  assert.ok(lightHtml.includes("20.00 €"), "показана сумма 20.00 €");
  assert.ok(!lightHtml.includes("45.00 €"), "общая сумма 45.00 € не попала в блок");

  /* Реальный supplierSpecData из js/docs.js через appStand */
  const supplierSpecData = stand.run(["supplierSpecData"], {
    state: { posts, devices: [] },
    EPSupplierSpec,
    EPEstimate,
    EPLightingGroups: LG,
    product,
    postComposition: () => ({
      frameAvailability: { unset: true },
      support: null, supportCount: 0, supportAssumed: false, supportNotRequired: true,
      box: null, boxFallback: null, boxCount: 0,
      backlight: { items: [], gaps: [] },
      sensors: { items: [], gaps: [] }
    }),
    lightingRowsFor: (po, l) => (l && l.rows && l.rows.get(LP.postKey(po))) || []
  });

  const specFiltered = supplierSpecData(docLight, scope1.posts, scope1.devices);
  assert.equal(specFiltered.extras.length, 0, "в extras свода нет импульсного реле Этажа 2");
  const specUnfiltered = supplierSpecData(fullLight, scope1.posts, scope1.devices);
  assert.equal(specUnfiltered.extras.length, 1, "контроль: без filterLighting реле Этажа 2 протекало бы в extras");

  /* Кейс без групп света на Этаже 1 (только розетка) */
  const postsSocketOnly = [
    { id: "p1", floorId: "f1", roomId: "r1", number: 1, mechanismIds: [102], keyGroups: [], keyCrossNumbers: [], keyMechanisms: [] },
    { id: "p2", floorId: "f2", roomId: "r2", number: 2, mechanismIds: [101], keyGroups: ["Люстра 2"], keyCrossNumbers: [], keyMechanisms: [] }
  ];
  const fullSocketLight = buildLight(postsSocketOnly, rooms);
  assert.equal(fullSocketLight.plan.groups.length, 1);
  assert.equal(fullSocketLight.plan.relayTotal, 1);

  const scopeSocket1 = EPFloorDocs.filterScope({ floors, rooms, posts: postsSocketOnly, devices: [] }, ["f1"]);
  const docSocketLight = EPFloorDocs.filterLighting(fullSocketLight, scopeSocket1.posts, scopeSocket1.rooms);
  assert.equal(docSocketLight.plan.groups.length, 0, "на Этаже 1 с розеткой 0 групп света");
  assert.equal(docSocketLight.plan.relayTotal, 0, "на Этаже 1 с розеткой 0 реле");
  assert.equal(docSocketLight.plan.places.length, 0);
  assert.equal(docSocketLight.plan.gaps.length, 0);
  assert.equal(LP.buildHtml(docSocketLight.plan, { esc, moneyShown: n => `${n} €` }), "",
    "buildHtml возвращает пустую строку при 0 групп света на выбранных этажах");
});

test("10. EPFloorDocs.filterLighting: при выборе части этажей placeCount проходной с двумя клавишами в одном посту равен 2", () => {
  const floors = [
    { id: "f1", name: "Этаж 1" },
    { id: "f2", name: "Этаж 2" }
  ];
  const rooms = [
    { id: "r1", floorId: "f1", name: "Холл 1" },
    { id: "r2", floorId: "f2", name: "Холл 2" }
  ];
  const key = { id: 101, kind: "mechanism", partRole: "key", code: "31000.B", name: "Клавиша", series: ["Linea"], price: 5, moduleSpan: 1 };
  const sw = { id: 201, kind: "mechanism", partRole: "bare_mechanism", controlRole: "changeover", code: "30004", name: "Переключатель", series: ["Linea"], price: 15, moduleSpan: 1 };
  const inv = { id: 202, kind: "mechanism", partRole: "bare_mechanism", controlRole: "inverter", code: "30012", name: "Инвертор", series: ["Linea"], price: 25, moduleSpan: 1 };
  const prods = new Map([[101, key], [201, sw], [202, inv]]);
  const product = id => prods.get(id) || null;
  const posts = [
    { id: "p1", floorId: "f1", roomId: "r1", number: 1, mechanismIds: [101, 101], keyGroups: ["Лестница", "Лестница"], keyCrossNumbers: ["Л1", "Л1"], keyMechanisms: [] },
    { id: "p2", floorId: "f2", roomId: "r2", number: 2, mechanismIds: [101], keyGroups: ["Лестница"], keyCrossNumbers: ["Л1"], keyMechanisms: [] }
  ];
  const sources = LP.collect(posts, { product, seriesOf: p => p.series || [], controlKind: p => (p && p.partRole === "key" ? "key" : null) });
  const plan = LBR.planByRooms({
    places: sources,
    projectScheme: "classic",
    partitionKeyOf: p => (posts.find(po => po.id === p.postId) || {}).roomId || null,
    schemeForPartition: () => "classic",
    crossKeyOf: p => LG.crossGroupKey(p.crossNo),
    plan: LG.plan,
    planDeps: {
      seriesOf: p => p.series || [],
      findMechanism: ({ role }) => (role === "changeover" ? sw : role === "inverter" ? inv : null)
    }
  });
  assert.equal(plan.groups[0].placeCount, 3, "в полном проекте 3 места (2 клавиши в p1 + 1 в p2)");

  const filtered = EPFloorDocs.filterLighting({ plan, places: sources }, [posts[0]], [rooms[0]]);
  assert.equal(filtered.plan.groups.length, 1);
  assert.equal(filtered.plan.groups[0].placeCount, 2, "на Этаже 1 остались 2 клавиши в посту p1 → placeCount === 2");
  assert.equal(filtered.plan.groups[0].places.length, 2);
});

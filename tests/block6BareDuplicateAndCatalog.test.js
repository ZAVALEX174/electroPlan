"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const EPBareDuplicate = require("../js/bareDuplicate.js");
const LP = require("../js/lightingPlan.js");
const LG = require("../js/lightingGroups.js");
const LBR = require("../js/lightingByRoom.js");
const EPFloorDocs = require("../js/floorDocs.js");
const cat = require("../js/catalog.js");
const color = require("../js/mechColor.js");
const fit = require("../js/postfit.js");
const postMod = require("../js/posts.js");

const context = vm.createContext({ window: {}, structuredClone });
const source = name => fs.readFileSync(path.join(__dirname, "../js", name + ".js"), "utf8");
for (const name of ["catalog-vimar", "catalog-vimar-attrs", "catalog-vimar-openings", "data"]) {
  vm.runInContext(source(name), context);
}
const { products, settings } = context.window.EP_DATA;
const controlKind = vm.runInNewContext(source("app").match(/^const controlPlaceKind=.*$/m)[0] + ";controlPlaceKind");
const product = id => products.find(p => p.id === Number(id));
const byCode = c => products.find(p => p.code === c);
const seriesOf = p => p.series || [];
const mechanisms = products.filter(p => p.kind === "mechanism" && p.active);

function resolveMech({ role, series, source: src }) {
  if (src && src.partRole === "key") return LP.resolveMechanism({ role, series, key: src }, mechanisms, { seriesOf }).product;
  return LP.resolveReplacement({ role, source: src }, mechanisms, {
    seriesOf, spanOf: cat.mechanismSpan, colorKeyOf: p => color.colorKey(p, { keyOf: cat.facingColorKey })
  }).product;
}

function runLighting(posts, scheme = "classic") {
  const places = LP.collect(posts, { product, seriesOf, controlKind });
  const plan = LBR.planByRooms({
    places, projectScheme: scheme,
    partitionKeyOf: p => p.postId, schemeForPartition: () => scheme,
    crossKeyOf: p => LG.crossGroupKey(p.crossNo),
    plan: LG.plan, planDeps: { seriesOf, findMechanism: resolveMech, probeMechanism: resolveMech }
  });
  const rows = LP.rowsByPost(plan, places, LG.GAP_TEXTS);
  return { plan, places, rows };
}

function postPriceEur(p, rowsMap) {
  const boxes = products.filter(x => x.kind === "socket_box");
  const supports = products.filter(x => x.kind === "support");
  const deps = {
    product, frameProduct: product, mechanismSpan: cat.mechanismSpan,
    findBox: q => fit.findBox({ ...q, boxes, frameModules: q.frame.slotCount, wantedWall: q.wallType }),
    fallbackBox: q => fit.fallbackBox({ ...q, boxes, frameModules: q.frame.slotCount, wantedWall: q.wallType }),
    supportRequired: fit.supportRequired,
    resolveSupport: q => fit.resolveSupport({ ...q, supports, frameModules: q.frame.slotCount, seriesOf })
  };
  const base = postMod.postCost(p, deps);
  const lightSum = (rowsMap.get(LP.postKey(p)) || []).reduce((a, r) => a + (Number(r.price) || 0), 0);
  return Math.round((base + lightSum) * 100) / 100;
}

test("Блок 6 · старый пост Flat (22751.11 + ручной 22104): выявляет двойную оплату +52.26 € и чисто снимает её", () => {
  const flatFrame = byCode("22684.4.11");
  const flatKey = byCode("22751.11");
  const flatMech = byCode("22104");
  const oldPost = {
    id: "old_flat", number: 7, name: "Пост Flat", frameId: flatFrame.id, wallType: "solid",
    mechanismIds: [flatKey.id, flatMech.id],
    keyGroups: ["Кухня свет", ""],
    keyCrossNumbers: ["1.2", ""],
    keyMechanisms: ["changeover", ""],
    flatHalves: ["bottom", ""]
  };

  const lightBefore = runLighting([oldPost], "classic");
  const rowsBefore = lightBefore.rows.get(LP.postKey(oldPost)) || [];
  const priceBefore = postPriceEur(oldPost, lightBefore.rows);

  const dup = EPBareDuplicate.analyzePost(oldPost, { product, lightingRows: rowsBefore });
  assert.equal(dup.hasDuplicate, true, "должен обнаружить ручной 22104 рядом с клавишей 22751.11");
  assert.equal(dup.duplicates.length, 1);
  assert.equal(dup.duplicates[0].code, "22104");
  assert.equal(dup.duplicates[0].index, 1);
  assert.equal(dup.duplicates[0].exact, true);
  assert.equal(dup.extraEur, 52.26);

  // Снятие дубля сохраняет клавишу и все её параллельные поля (группа, проходная, ручной выбор, половина Flat)
  const stripped = EPBareDuplicate.stripDuplicates(oldPost, dup);
  assert.equal(stripped.removedCount, 1);
  assert.deepEqual(stripped.mechanismIds, [flatKey.id]);
  assert.deepEqual(stripped.keyGroups, ["Кухня свет"]);
  assert.deepEqual(stripped.keyCrossNumbers, ["1.2"]);
  assert.deepEqual(stripped.keyMechanisms, ["changeover"]);
  assert.deepEqual(stripped.flatHalves, ["bottom"]);
  assert.equal(oldPost.mechanismIds.length, 2, "исходный объект поста не мутирован");

  const fixedPost = Object.assign({}, oldPost, stripped);
  const lightAfter = runLighting([fixedPost], "classic");
  const priceAfter = postPriceEur(fixedPost, lightAfter.rows);
  assert.equal(Math.round((priceBefore - priceAfter) * 100) / 100, 52.26, "цена снижается ровно на 52.26 € (один лишний 22104)");
  assert.equal(EPBareDuplicate.analyzePost(fixedPost, { product, lightingRows: lightAfter.rows.get(LP.postKey(fixedPost)) }).hasDuplicate, false);
});

test("Блок 6 · проект LUNAR (4 × 22104 вручную БЕЗ клавиш): дубля нет, цена не трогается", () => {
  const flatFrame = byCode("22684.4.11");
  const flatMech = byCode("22104");
  const lunarPost = {
    id: "lunar_1", number: 1, frameId: flatFrame.id, wallType: "solid",
    mechanismIds: [flatMech.id, flatMech.id, flatMech.id, flatMech.id]
  };
  const light = runLighting([lunarPost], "classic");
  const dup = EPBareDuplicate.analyzePost(lunarPost, { product, lightingRows: light.rows.get(LP.postKey(lunarPost)) || [] });
  assert.equal(dup.hasDuplicate, false, "пост только из голых механизмов без клавиш не должен считаться дублем");
  assert.equal(dup.extraEur, 0);
  assert.equal(postPriceEur(lunarPost, light.rows), 375.50);
});

test("Блок 6 · схема «Реле» (22751.11 → авто 22108 + старый ручной 22104) и серия LINEA (31000.B + 30000)", () => {
  const flatFrame = byCode("22684.4.11");
  const flatPostRelay = {
    id: "flat_relay", number: 2, frameId: flatFrame.id, wallType: "solid",
    mechanismIds: [byCode("22751.11").id, byCode("22104").id],
    keyGroups: ["Свет", ""]
  };
  const lightRelay = runLighting([flatPostRelay], "relay");
  const dupRelay = EPBareDuplicate.analyzePost(flatPostRelay, { product, lightingRows: lightRelay.rows.get(LP.postKey(flatPostRelay)) || [] });
  assert.equal(dupRelay.hasDuplicate, true, "ручной 22104 в схеме Реле (авто 22108) ловится по совместимости серии");
  assert.equal(dupRelay.duplicates[0].exact, false);
  assert.equal(dupRelay.extraEur, 52.26);

  const lineaFrame = byCode("30642.00");
  const lineaPost = {
    id: "linea_dup", number: 3, frameId: lineaFrame.id, wallType: "solid",
    mechanismIds: [byCode("31000.B").id, byCode("30000").id],
    keyGroups: ["Свет", ""]
  };
  const lightLinea = runLighting([lineaPost], "classic");
  const dupLinea = EPBareDuplicate.analyzePost(lineaPost, { product, lightingRows: lightLinea.rows.get(LP.postKey(lineaPost)) || [] });
  assert.equal(dupLinea.hasDuplicate, true, "в LINEA ручной 30000 рядом с клавишей 31000.B тоже ловится");
  assert.equal(dupLinea.duplicates[0].code, "30000");
  assert.equal(dupLinea.duplicates[0].exact, true);
});

test("Блок 6 · buildHtml уважает showPrices/showArticles/esc, а floorDocs.filterLighting фильтрует bareDuplicates по этажам", () => {
  const flatFrame = byCode("22684.4.11");
  const p1 = { id: "p_f1", number: 1, floorId: "f1", name: "Пост <1>", frameId: flatFrame.id, wallType: "solid", mechanismIds: [byCode("22751.11").id, byCode("22104").id], keyGroups: ["Свет 1", ""] };
  const p2 = { id: "p_f2", number: 2, floorId: "f2", name: "Пост 2", frameId: flatFrame.id, wallType: "solid", mechanismIds: [byCode("22751.11").id], keyGroups: ["Свет 2"] };
  const light = runLighting([p1, p2], "classic");
  const proj = EPBareDuplicate.analyzeProject([p1, p2], {
    product, lightingRowsOf: p => light.rows.get(LP.postKey(p)) || [], postKey: LP.postKey
  });
  assert.equal(proj.posts.length, 1);
  assert.equal(proj.totalExtraEur, 52.26);

  const esc = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const htmlFull = EPBareDuplicate.buildHtml(proj, { esc, money: n => `${n.toFixed(2)} €`, showPrices: true, showArticles: true });
  assert.match(htmlFull, /22104/);
  assert.match(htmlFull, /52\.26 €/);

  const htmlNoPricesNoArt = EPBareDuplicate.buildHtml(proj, { esc, money: n => `${n.toFixed(2)} €`, showPrices: false, showArticles: false });
  assert.ok(!htmlNoPricesNoArt.includes("22104"), "при showArticles=false артикул скрыт");
  assert.ok(!htmlNoPricesNoArt.includes("52.26"), "при showPrices=false сумма скрыта");

  // Выбор только 2-го этажа не должен показывать предупреждение про пост с 1-го этажа
  const fullLight = Object.assign({}, light, { bareDuplicates: proj });
  const onlyFloor2 = EPFloorDocs.filterLighting(fullLight, [p2], { postKey: LP.postKey, lighting: LG });
  assert.equal(onlyFloor2.bareDuplicates.posts.length, 0, "на 2-м этаже нет предупреждения о посте с 1-го этажа");
  const onlyFloor1 = EPFloorDocs.filterLighting(fullLight, [p1], { postKey: LP.postKey, lighting: LG });
  assert.equal(onlyFloor1.bareDuplicates.posts.length, 1, "на 1-м этаже предупреждение сохранено");
});

test("Блок 6 · аудит каталога: 20060.N не участвует в авторасчёте света, Eikon Exe «Металлик» приходит только от 02970.M", () => {
  const m20060N = byCode("20060.N");
  assert.ok(m20060N, "20060.N присутствует в каталоге");
  assert.equal(m20060N.functionalGroup, "Шторные кнопки");
  assert.equal(m20060N.partRole, undefined);
  assert.equal(m20060N.controlRole, undefined, "20060.N не имеет роли света и не подставляется расчётом групп света");
  for (const role of ["switch", "changeover", "inverter", "button"]) {
    const picked = LP.resolveMechanism({ role, series: ["Eikon"] }, mechanisms, { seriesOf }).product;
    assert.notEqual(picked && picked.code, "20060.N", `20060.N не должен подбираться на роль ${role}`);
  }

  // Подтверждённый источник «Металлик» вне Arke — ровно 02970.M (1 шт.)
  const nonArkeMetallic = mechanisms.filter(m =>
    color.colorOf(m) === "Металлик" && !(m.series.length === 1 && m.series[0] === "Arke")
  );
  assert.deepEqual(Array.from(nonArkeMetallic, m => m.code), ["02970.M"]);
});

test("Блок 6 · Д4 (аудит): сумма переплаты в RUB считается поштучно (EPEstimate.shownSum) и совпадает со сметой при >=2 дублях", () => {
  const EPEstimate = require("../js/estimate.js");
  const rate = 90.8136 * 1.03; // курс Манхэттена + 3% наценка = 93.538008
  const flatMech = byCode("22104"); // 52.26 € -> ceil(52.26 * 93.538008) = 4889 ₽
  assert.equal(EPEstimate.roundShown(flatMech.price * rate, "RUB", "up"), 4889);
  // Два дубля 22104 в смете дают 2 × 4889 = 9778 ₽ (а не ceil(104.52 * 93.538008) = 9777 ₽!)
  const expectedTwoRub = EPEstimate.shownSum([
    { price: flatMech.price, count: 1 },
    { price: flatMech.price, count: 1 }
  ], rate, "RUB");
  assert.equal(expectedTwoRub, 9778);
  assert.notEqual(EPEstimate.roundShown(flatMech.price * 2 * rate, "RUB", "up"), expectedTwoRub,
    "контроль не-тавтологии: прямое умножение суммы евро даёт 9777 ≠ 9778 ₽");

  assert.equal(typeof EPBareDuplicate.extraShown, "function", "EPBareDuplicate обязан экспортировать extraShown()");
  const dups = [
    { index: 1, id: flatMech.id, code: flatMech.code, name: flatMech.name, price: flatMech.price, exact: true },
    { index: 2, id: flatMech.id, code: flatMech.code, name: flatMech.name, price: flatMech.price, exact: true }
  ];
  assert.equal(EPBareDuplicate.extraShown(dups, { rate, currency: "RUB", EPEstimate }), 9778);

  const projResult = {
    posts: [
      { postKey: "p:1", postId: "1", postNumber: 1, postName: "Пост 1", analysis: { hasDuplicate: true, duplicates: [dups[0]], extraEur: flatMech.price } },
      { postKey: "p:2", postId: "2", postNumber: 2, postName: "Пост 2", analysis: { hasDuplicate: true, duplicates: [dups[1]], extraEur: flatMech.price } }
    ],
    totalExtraEur: Math.round(flatMech.price * 2 * 100) / 100
  };
  const fmtRub = n => `${Math.round(n).toLocaleString("ru-RU")} ₽`;
  const html = EPBareDuplicate.buildHtml(projResult, {
    esc: s => String(s),
    moneyShown: fmtRub,
    shownSum: items => EPEstimate.shownSum(items, rate, "RUB"),
    showPrices: true,
    showArticles: true
  });
  assert.ok(html.includes(fmtRub(9778)), `итоговая переплата обязана быть ${fmtRub(9778)}, получено: ${html}`);
  assert.ok(!html.includes(fmtRub(9777)), "не должно быть заниженной на 1 ₽ суммы 9 777 ₽");
});

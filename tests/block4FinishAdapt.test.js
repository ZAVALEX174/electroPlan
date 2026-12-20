/* Блок 4.3: автотесты адаптации отделки (накладка + механизмы) при размещении, переносе,
   копировании и пересчёте комнаты + предупреждение «Требует внимания» на реальном каталоге VIMAR.
   Запуск: node --test tests/block4FinishAdapt.test.js */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const stand = require("./helpers/appStand.js");

const EPPostFinishAdapt = require("../js/postFinishAdapt.js");
const EPCatalog = require("../js/catalog.js");
const EPPosts = require("../js/posts.js");
const EPEstimate = require("../js/estimate.js");
const EPPostCopy = require("../js/postCopy.js");
const EPRoom = require("../js/room.js");
const EPRoomVariants = require("../js/roomVariants.js");
const EPLightingGroups = require("../js/lightingGroups.js");

/* Загрузка реального каталога VIMAR в том же порядке, что и в index.html. */
function loadRealCatalog() {
  const jsDir = path.join(__dirname, "..", "js");
  const win = {};
  const ctx = vm.createContext({ window: win, structuredClone });
  for (const file of [
    "catalog-vimar.js",
    "catalog-vimar-attrs.js",
    "catalog-vimar-openings.js",
    "catalog-vimar-faces.js",
    "catalog-vimar-discontinued.js",
    "data.js"
  ]) {
    vm.runInContext(fs.readFileSync(path.join(jsDir, file), "utf8"), ctx, { filename: file });
  }
  return win.EP_DATA.products;
}

const PRODUCTS = loadRealCatalog();
const product = id => PRODUCTS.find(p => Number(p.id) === Number(id));
const byCode = code => PRODUCTS.find(p => String(p.code) === String(code));
const byKind = kind => PRODUCTS.filter(p => p.kind === kind && p.active !== false);
const DEPS = {
  product,
  frameProduct: product,
  byKind,
  productSeries: EPCatalog.productSeries,
  frameSlotCount: EPCatalog.frameSlotCount,
  mechanismSpan: EPCatalog.mechanismSpan
};

/* ============ 1. Linea .B/.C/.G (сценарий Вадима 30.11) ============ */

test("1. Linea Чёрная (30642.02 + 30208.G) → комната Linea Белая: меняются И накладка, И механизм (.B), без предупреждения", () => {
  const fBlack = byCode("30642.02");
  const mBlack = byCode("30208.G");
  const fWhite = byCode("30642.00");
  const mWhite = byCode("30208.B");
  assert.ok(fBlack && mBlack && fWhite && mWhite, "контрольные артикулы Linea найдены в каталоге");

  const post = { id: "p1", number: 1, frameId: fBlack.id, mechanismIds: [mBlack.id] };
  const roomWhite = { id: "rW", name: "Спальня", collection: "Linea", frameColor: "Белая" };

  const res = EPPostFinishAdapt.adaptPostToRoom(post, roomWhite, DEPS);
  assert.equal(res.ok, true, "адаптация успешна");
  assert.equal(res.changed, true, "состав обновился");
  assert.equal(res.warning, null, "предупреждения нет");
  assert.equal(product(res.frameId).code, "30642.00", "накладка стала Linea Белая 2М (30642.00)");
  assert.equal(product(res.mechanismIds[0]).code, "30208.B", "механизм стал белым (30208.B), а не остался чёрным 30208.G");

  // Переход на Reflex белая → цена накладки растёт (9.61 € → 16.21 €), механизм становится .B
  const roomReflexWhite = { id: "rRW", name: "Холл", collection: "Linea", frameColor: "Reflex белая" };
  const resR = EPPostFinishAdapt.adaptPostToRoom(post, roomReflexWhite, DEPS);
  assert.equal(resR.ok, true);
  assert.equal(product(resR.frameId).code, "30642.40", "накладка стала Reflex белая 30642.40");
  assert.equal(product(resR.mechanismIds[0]).code, "30208.B", "для Reflex белая выведен белый цвет механизма .B");
  const costBefore = EPPosts.postCost(post, { product, frameProduct: product, mechanismSpan: EPCatalog.mechanismSpan });
  const costAfter = EPPosts.postCost(Object.assign({}, post, { frameId: resR.frameId, mechanismIds: resR.mechanismIds }), { product, frameProduct: product, mechanismSpan: EPCatalog.mechanismSpan });
  assert.notEqual(costAfter, costBefore, "цена поста пересчиталась после адаптации накладки и механизма");

  // Переход на Конопляная → .C
  const roomHemp = { id: "rC", name: "Гостиная", collection: "Linea", frameColor: "Конопляная" };
  const resC = EPPostFinishAdapt.adaptPostToRoom(post, roomHemp, DEPS);
  assert.equal(resC.ok, true);
  assert.equal(product(resC.frameId).code, "30642.01");
  assert.equal(product(resC.mechanismIds[0]).code, "30208.C");
});

/* ============ 2. Внутри серии + аномалии 14257.SL и 09015.CM ============ */

test("2. Внутри серии (Eikon/Arke/Plana/Neve Up): смена цвета механизмов 1-в-1 + аномалии 14257.SL и 09015.CM", () => {
  const allMechs = byKind("mechanism");

  // Eikon: Чёрный (20208) → Белый (20208.B) → Серебристый (20208.N)
  const fEikon = byCode("22642.01");
  const eBlack = byCode("20208");
  const rEWhite = EPPostFinishAdapt.findMechanismAnalog(eBlack, fEikon, EPCatalog.facingColorKey("Белый"), allMechs, DEPS);
  assert.equal(rEWhite.ok, true);
  assert.equal(rEWhite.product.code, "20208.B");
  const rESilver = EPPostFinishAdapt.findMechanismAnalog(rEWhite.product, fEikon, EPCatalog.facingColorKey("Серебристый"), allMechs, DEPS);
  assert.equal(rESilver.ok, true);
  assert.equal(rESilver.product.code, "20208.N");

  // Arke: Белый (19208.B) → Металлик (19208.M) → Чёрный (19208)
  const fArke = byCode("19642.01");
  const aWhite = byCode("19208.B");
  const rAMetal = EPPostFinishAdapt.findMechanismAnalog(aWhite, fArke, EPCatalog.facingColorKey("Металлик"), allMechs, DEPS);
  assert.equal(rAMetal.ok, true);
  assert.equal(rAMetal.product.code, "19208.M");
  const rABlack = EPPostFinishAdapt.findMechanismAnalog(rAMetal.product, fArke, EPCatalog.facingColorKey("Чёрный"), allMechs, DEPS);
  assert.equal(rABlack.ok, true);
  assert.equal(rABlack.product.code, "19208");

  // Plana: 14257 vs 14257.SL различаются (не падают с неоднозначностью)
  const fPlana = byCode("14642.01");
  const p14257 = byCode("14257");
  const p14257sl = byCode("14257.SL");
  assert.notEqual(EPPostFinishAdapt.mechColorKey(p14257, DEPS), EPPostFinishAdapt.mechColorKey(p14257sl, DEPS));
  const rPSilver = EPPostFinishAdapt.findMechanismAnalog(p14257, fPlana, EPCatalog.facingColorKey("Серебристый"), allMechs, DEPS);
  assert.equal(rPSilver.ok, true);
  assert.equal(rPSilver.product.code, "14257.SL");

  // Neve Up: 09015 vs 09015.CM различаются (Белый ↔ Чёрный)
  const fNeve = byCode("09673.01");
  const n09015 = byCode("09015");
  const n09015cm = byCode("09015.CM");
  const rNBlack = EPPostFinishAdapt.findMechanismAnalog(n09015, fNeve, EPCatalog.facingColorKey("Чёрный"), allMechs, DEPS);
  assert.equal(rNBlack.ok, true);
  assert.equal(rNBlack.product.code, "09015.CM");
  const rNWhite = EPPostFinishAdapt.findMechanismAnalog(n09015cm, fNeve, EPCatalog.facingColorKey("Белый"), allMechs, DEPS);
  assert.equal(rNWhite.ok, true);
  assert.equal(rNWhite.product.code, "09015");
});

/* ============ 3. Между сериями (Eikon ↔ Arke ↔ Linea) + сохранение групп света ============ */

test("3. Между сериями (Eikon ↔ Arke ↔ Linea): розетка 20208.B ↔ 19208.B ↔ 30208.B и клавиши 20021.B ↔ 19021.B ↔ 31000.B с сохранением групп света", () => {
  const fEikon = byCode("22642.01");
  const sockEikon = byCode("20208.B");
  const keyEikon = byCode("20021.B");
  const dimEikon = byCode("20135.1.B");
  assert.ok(fEikon && sockEikon && keyEikon && dimEikon);

  // Пост Eikon Exe 2М с двумя клавишами и заполненными группами/проходными/ручным механизмом
  const keyPost = {
    id: "pk1", number: 2, frameId: fEikon.id,
    mechanismIds: [keyEikon.id, dimEikon.id],
    keyGroups: ["Люстра", "Бра"],
    keyCrossNumbers: ["7", ""],
    keyMechanisms: ["changeover", ""]
  };

  // Eikon → Arke Белый
  const roomArke = { id: "rA", name: "Кухня", collection: "Arke", frameColor: "Белый", mechColor: "Белый" };
  const toArke = EPPostFinishAdapt.adaptPostToRoom(keyPost, roomArke, DEPS);
  assert.equal(toArke.ok, true);
  assert.equal(toArke.changed, true);
  assert.deepEqual(toArke.mechanismIds.map(id => product(id).code), ["19021.B", "19135.1.B"]);
  assert.ok(EPCatalog.productSeries(product(toArke.frameId)).includes("Arke"));

  // Arke → Linea Чёрная (смена и серии, и цвета)
  const arkePost = Object.assign({}, keyPost, { frameId: toArke.frameId, mechanismIds: toArke.mechanismIds });
  const roomLinea = { id: "rL", name: "Кабинет", collection: "Linea", frameColor: "Чёрная" };
  const toLinea = EPPostFinishAdapt.adaptPostToRoom(arkePost, roomLinea, DEPS);
  assert.equal(toLinea.ok, true);
  assert.equal(toLinea.changed, true);
  assert.deepEqual(toLinea.mechanismIds.map(id => product(id).code), ["31000.G", "30135.G"]);
  assert.equal(product(toLinea.frameId).code, "30642.02");
  // Группы света, номера проходных и ручные роли сохраняются 1-к-1 (индексы механизмов не сдвигаются)
  assert.deepEqual(arkePost.keyGroups, ["Люстра", "Бра"]);
  assert.deepEqual(arkePost.keyCrossNumbers, ["7", ""]);
  assert.deepEqual(arkePost.keyMechanisms, ["changeover", ""]);

  // Розетка Eikon → Arke → Linea
  const sockPost = { id: "ps1", frameId: fEikon.id, mechanismIds: [sockEikon.id] };
  const sArke = EPPostFinishAdapt.adaptPostToRoom(sockPost, roomArke, DEPS);
  assert.equal(sArke.ok, true);
  assert.equal(product(sArke.mechanismIds[0]).code, "19208.B");
  const sLinea = EPPostFinishAdapt.adaptPostToRoom(
    Object.assign({}, sockPost, { frameId: sArke.frameId, mechanismIds: sArke.mechanismIds }),
    { id: "rLW", name: "Ванная", collection: "Linea", frameColor: "Белая" },
    DEPS
  );
  assert.equal(sLinea.ok, true);
  assert.equal(product(sLinea.mechanismIds[0]).code, "30208.B");
});

/* ============ 4. Нет аналога (сценарий Вадима: розетки в Eikon Vintage, Flat 22751, спецрозетка, 30040, цвет) ============ */

test("4. Нет аналога: розетка в Eikon Vintage, Flat 22751 в Arke, спецрозетка .R, 30040.B, отсутствующий цвет → исходный состав цел + finishWarning", () => {
  // 4а. Розетка Schuko 20208.B в комнату Eikon Vintage
  const sockPost = { id: "pSock", frameId: byCode("22642.01").id, mechanismIds: [byCode("20208.B").id] };
  const roomVintage = { id: "rV", name: "Гостиная Vintage", collection: "Eikon Vintage", frameColor: "Белый матовый" };
  const resV = EPPostFinishAdapt.adaptPostToRoom(sockPost, roomVintage, DEPS);
  assert.equal(resV.ok, false, "розетка не должна подгоняться под Eikon Vintage");
  assert.equal(resV.changed, false);
  assert.ok(resV.warning && /20208\.B/.test(resV.warning.reasons.join(" ")), "предупреждение называет артикул 20208.B");
  assert.equal(sockPost.frameId, byCode("22642.01").id, "исходный пост не мутирован");
  assert.equal(sockPost.mechanismIds[0], byCode("20208.B").id);

  // 4б. Eikon Flat 22751.01 в комнату Arke
  const flatPost = { id: "pFlat", frameId: byCode("22682.1.01").id, mechanismIds: [byCode("22751.01").id] };
  const roomArke = { id: "rA", name: "Коридор", collection: "Arke", frameColor: "Белый" };
  const resF = EPPostFinishAdapt.adaptPostToRoom(flatPost, roomArke, DEPS);
  assert.equal(resF.ok, false, "Flat 22751 не переводится в Arke");
  assert.ok(resF.warning && /22751\.01/.test(resF.warning.reasons.join(" ")));

  // 4в. Спецрозетка .R (20210.R) в комнату Arke
  const redPost = { id: "pRed", frameId: byCode("22642.01").id, mechanismIds: [byCode("20210.R").id] };
  const resR = EPPostFinishAdapt.adaptPostToRoom(redPost, roomArke, DEPS);
  assert.equal(resR.ok, false, "спецрозетка .R не переводится в чужую серию");
  assert.ok(resR.warning && /20210\.R/.test(resR.warning.reasons.join(" ")));

  // 4г. Полумодульная заглушка Linea 30040.B в Eikon
  const halfPost = { id: "pHalf", frameId: byCode("30642.00").id, mechanismIds: [byCode("30040.B").id, byCode("30040.B").id] };
  const roomEikon = { id: "rE", name: "Офис", collection: "Eikon Exe", frameColor: "Белая матовая" };
  const resH = EPPostFinishAdapt.adaptPostToRoom(halfPost, roomEikon, DEPS);
  assert.equal(resH.ok, false, "полумодульная 30040.B не переводится в Eikon");
  assert.ok(resH.warning && /30040\.B/.test(resH.warning.reasons.join(" ")));

  // 4д. Отсутствующий цвет в целевой серии: Eikon 2М белая клавиша 20022.B → Arke Белый (19022.B нет в каталоге)
  const key2Post = { id: "pK2", frameId: byCode("22642.01").id, mechanismIds: [byCode("20022.B").id] };
  const resC = EPPostFinishAdapt.adaptPostToRoom(key2Post, { id: "rAW", name: "Спальня", collection: "Arke", frameColor: "Белый", mechColor: "Белый" }, DEPS);
  assert.equal(resC.ok, false, "при отсутствии белого цвета 19022.B в Arke не угадываем чёрный 19022");
  assert.ok(resC.warning && /20022\.B/.test(resC.warning.reasons.join(" ")));
});

/* ============ 5. Вынос вне комнат (room == null) и возврат в подходящую комнату ============ */

test("5. Вынос вне комнат (room == null) и возврат в подходящую комнату снимают finishWarning", () => {
  const sockPost = {
    id: "pOut",
    frameId: byCode("22642.01").id,
    mechanismIds: [byCode("20208.B").id],
    finishWarning: { roomId: "rV", roomName: "Винтаж", summary: "Требует внимания", reasons: ["Нет аналога"] }
  };

  // Вынос вне комнат → warning: null
  const outRes = EPPostFinishAdapt.adaptPostToRoom(sockPost, null, DEPS);
  assert.equal(outRes.ok, true);
  assert.equal(outRes.warning, null);
  assert.equal(EPPostFinishAdapt.recheckPostWarning(sockPost, null, DEPS), null);

  // Возврат в подходящую комнату Eikon Exe Белая матовая → warning: null, состав не меняется
  const roomEikon = { id: "rE", name: "Зал", collection: "Eikon Exe", frameColor: "Белая матовая", mechColor: "Белый" };
  const backRes = EPPostFinishAdapt.adaptPostToRoom(sockPost, roomEikon, DEPS);
  assert.equal(backRes.ok, true);
  assert.equal(backRes.changed, false);
  assert.equal(backRes.warning, null);
  assert.equal(EPPostFinishAdapt.recheckPostWarning(sockPost, roomEikon, DEPS), null);
});

/* ============ 6. Многовариантная комната ============ */

test("6. Многовариантная комната: пост 2-го варианта не трогается; неподходящий адаптируется к первому собираемому варианту", () => {
  const roomMulti = {
    id: "rM",
    name: "Студия",
    collection: "Eikon Vintage",
    frameColor: "Белый матовый",
    moreVariants: [
      { collection: "Linea", frameColor: "Белая" }
    ]
  };

  // Пост уже подходит 2-му варианту (Linea Белая + 30208.B) → не трогается
  const pFit2 = { id: "pF2", frameId: byCode("30642.00").id, mechanismIds: [byCode("30208.B").id] };
  const resFit2 = EPPostFinishAdapt.adaptPostToRoom(pFit2, roomMulti, DEPS);
  assert.equal(resFit2.ok, true);
  assert.equal(resFit2.changed, false, "пост 2-го варианта (включая цвет механизмов) не пересобирается");
  assert.equal(resFit2.warning, null);

  // Пост Linea Чёрная (30642.02 + 30208.G) не подходит ни 1-му (Vintage), ни 2-му (Linea Белая) →
  // на 1-м (Vintage) розетка не собирается, адаптируется ко 2-му (Linea Белая + 30208.B)
  const pBlack = { id: "pBlk", frameId: byCode("30642.02").id, mechanismIds: [byCode("30208.G").id] };
  const resAdapt = EPPostFinishAdapt.adaptPostToRoom(pBlack, roomMulti, DEPS);
  assert.equal(resAdapt.ok, true, "пост адаптировался к первому собираемому варианту (№2 Linea Белая)");
  assert.equal(resAdapt.changed, true);
  assert.equal(product(resAdapt.frameId).code, "30642.00");
  assert.equal(product(resAdapt.mechanismIds[0]).code, "30208.B");
});

/* ============ 7. Массовый пересчёт комнаты + recheckPostWarning ============ */

test("7. Массовый пересчёт комнаты (recalculateRoomPostsFinish): 1-й пост адаптирован, 2-й получил finishWarning; recheckPostWarning снимает после правки", () => {
  const roomTarget = { id: "r1", name: "Гостиная", collection: "Linea", frameColor: "Белая" };
  const pOk = { id: "p1", number: 1, roomId: "r1", frameId: byCode("22642.01").id, mechanismIds: [byCode("20208.B").id] };
  const pFail = { id: "p2", number: 2, roomId: "r1", frameId: byCode("22682.1.01").id, mechanismIds: [byCode("22751.01").id] };
  const state = { rooms: [roomTarget], posts: [pOk, pFail] };
  const toasts = [];
  const noticeCalls = [];
  let renderAllCalls = 0;

  const ctx = {
    state,
    EPPostFinishAdapt,
    EPCatalog,
    EPRoom,
    EPRoomVariants,
    product,
    frameProduct: product,
    byKind,
    roomCatalogFilter: v => ({
      standard: v.standard || null,
      collection: v.collection || null,
      frameMaterial: v.frameMaterial || null,
      frameShape: v.frameShape || null,
      frameColor: v.frameColor || null
    }),
    preferOwnFrame: (pool, _own, pick) => pick(pool),
    spanForFrame: () => EPCatalog.mechanismSpan,
    notices: {
      show: (kind, text, pruneWhen, action) => noticeCalls.push({ kind, text, pruneWhen, action }),
      dismiss: () => {}
    },
    renderAll: () => { renderAllCalls++; },
    renderProperties: () => {},
    renderSummary: () => {},
    selectEntity: () => {},
    openPostBuilder: () => {},
    toast: m => toasts.push(m)
  };

  stand.run([
    "finishAdaptDeps",
    "applyFinishAdaptResult",
    "warnFinishMismatch",
    "recalculateRoomPostsFinish"
  ], ctx)("r1");

  assert.equal(renderAllCalls, 1, "пересчёт комнаты выполнен за один renderAll (один шаг истории Ctrl+Z)");
  assert.equal(product(pOk.frameId).code, "30642.00", "1-й пост адаптировал накладку в Linea Белая");
  assert.equal(product(pOk.mechanismIds[0]).code, "30208.B", "1-й пост адаптировал механизм в Linea Белая");
  assert.equal(pOk.finishWarning, undefined, "у 1-го поста предупреждения нет");

  assert.equal(product(pFail.frameId).code, "22682.1.01", "у 2-го поста исходная накладка НЕ сломана");
  assert.equal(product(pFail.mechanismIds[0]).code, "22751.01", "у 2-го поста исходный механизм НЕ сломан");
  assert.ok(pFail.finishWarning && /22751\.01/.test(pFail.finishWarning.reasons.join(" ")), "2-й пост получил finishWarning с артикулом 22751.01");
  assert.ok(noticeCalls.some(c => c.kind === "finishWarning"), "показано уведомление finishWarning");
  assert.ok(toasts.some(t => /Обновлено постов: 1/.test(t) && /Требует внимания: 1/.test(t)));

  // Ручная правка 2-го поста на состав Linea Белая → recheckPostWarning возвращает null (снимает предупреждение)
  pFail.frameId = byCode("30642.00").id;
  pFail.mechanismIds = [byCode("30208.B").id];
  assert.equal(EPPostFinishAdapt.recheckPostWarning(pFail, roomTarget, DEPS), null, "после ручной правки под комнату предупреждение снимается");
});

/* ============ 8. Копирование EPPostCopy: finishWarning в SERVING_FIELDS ============ */

test("8. EPPostCopy.buildCopies НЕ копирует finishWarning на новый пост (входит в SERVING_FIELDS)", () => {
  const src = {
    id: "p1", number: 1, x: 100, y: 100, roomId: "r1",
    frameId: byCode("22682.1.01").id,
    mechanismIds: [byCode("22751.01").id],
    keyGroups: [""], keyCrossNumbers: [""], keyMechanisms: [""],
    finishWarning: { roomId: "r1", roomName: "Комната", summary: "Требует внимания", reasons: ["Нет аналога"] }
  };
  const buf = EPPostCopy.snapshot([src]);
  const copies = EPPostCopy.buildCopies(buf, {
    existingPosts: [src],
    genId: () => "p2",
    nextPostNumber: () => 2,
    crossKey: EPLightingGroups.crossGroupKey
  });
  assert.equal(copies.length, 1);
  assert.equal("finishWarning" in copies[0], false, "finishWarning не переносится как статичный мусор на копию");
});

/* ============ 9. Поведенческий тест сметы: цена меняется при адаптации Arke ↔ Eikon Evo, группы света целы ============ */

test("9. ДЕНЬГИ И СМЕТА: адаптация Arke → Eikon Evo меняет цену в EPEstimate.build и сохраняет группы света", () => {
  const fArke = byCode("19642.01");
  const mArkeKey = byCode("19021.B");
  const mArkeSock = byCode("19208.B");
  assert.ok(fArke && mArkeKey && mArkeSock);

  const postArke = {
    id: "pMoney", number: 1, roomId: "rEvo",
    frameId: fArke.id,
    mechanismIds: [mArkeKey.id, mArkeKey.id],
    keyGroups: ["Основной свет", "Подсветка"],
    keyCrossNumbers: ["3", ""],
    keyMechanisms: ["changeover", ""]
  };
  const roomEvo = { id: "rEvo", name: "Зал Eikon Evo", collection: "Eikon Evo", frameColor: "Белая", mechColor: "Белый" };
  const fEvoTarget = byKind("frame").find(f =>
    EPCatalog.productSeries(f).includes("Eikon Evo") && EPCatalog.frameSlotCount(f) === 2
  );
  assert.ok(fEvoTarget, "в каталоге есть 2М накладка Eikon Evo");
  const roomEvoExact = {
    id: "rEvo", name: "Зал Eikon Evo",
    collection: "Eikon Evo",
    frameColor: fEvoTarget.frameColor,
    mechColor: "Белый"
  };

  const res = EPPostFinishAdapt.adaptPostToRoom(postArke, roomEvoExact, DEPS);
  assert.equal(res.ok, true);
  assert.equal(res.changed, true);
  assert.deepEqual(res.mechanismIds.map(id => product(id).code), ["20021.B", "20021.B"]);

  const postEvo = Object.assign({}, postArke, { frameId: res.frameId, mechanismIds: res.mechanismIds });
  const estDeps = { product, frameProduct: product, mechanismSpan: EPCatalog.mechanismSpan };
  const estBefore = EPEstimate.build({
    posts: [postArke], product, frameProduct: product,
    postComposition: p => EPPosts.postComposition(p, estDeps),
    postCost: p => EPPosts.postCost(p, estDeps),
    settings: {}
  });
  const estAfter = EPEstimate.build({
    posts: [postEvo], product, frameProduct: product,
    postComposition: p => EPPosts.postComposition(p, estDeps),
    postCost: p => EPPosts.postCost(p, estDeps),
    settings: {}
  });

  assert.ok(Number.isFinite(estBefore.equipment) && estBefore.equipment > 0, "смета до адаптации > 0");
  assert.ok(Number.isFinite(estAfter.equipment) && estAfter.equipment > 0, "смета после адаптации > 0");
  assert.notEqual(estAfter.equipment, estBefore.equipment, "итог оборудования реально пересчитался после адаптации Arke → Eikon Evo");
  assert.notEqual(estAfter.total, estBefore.total, "общий итог сметы реально пересчитался после адаптации Arke → Eikon Evo");
  const afterCodes = estAfter.groups.flatMap(g => g.items).map(i => i.code);
  assert.ok(afterCodes.includes("20021.B"), "в смете стоят механизмы новой серии Eikon (20021.B)");
  assert.ok(!afterCodes.includes("19021.B"), "старых механизмов Arke (19021.B) в смете нет");
  assert.deepEqual(postEvo.keyGroups, ["Основной свет", "Подсветка"], "группы света сохранились 1-в-1");
  assert.deepEqual(postEvo.keyCrossNumbers, ["3", ""], "номера проходных сохранились 1-в-1");
  assert.deepEqual(postEvo.keyMechanisms, ["changeover", ""], "ручные роли механизмов сохранились 1-в-1");
});

/* ============ 10. Фильтр конструктора «Только в цвет накладки» для Linea (.B/.C/.G) ============ */

test("10. filterMechsByFrameColor: в конструкторе при галочке «в цвет накладки» Linea Белая/Конопляная/Чёрная показывает .B/.C/.G (и Reflex)", () => {
  const lineaFrameWhite = byCode("30642.00");
  const allMechs = byKind("mechanism");
  const lineaMechs = EPCatalog.compatibleMechanisms(lineaFrameWhite, allMechs);

  const white = EPPostFinishAdapt.filterMechsByFrameColor(lineaMechs, "Белая");
  const reflexWhite = EPPostFinishAdapt.filterMechsByFrameColor(lineaMechs, "Reflex белая");
  const hemp = EPPostFinishAdapt.filterMechsByFrameColor(lineaMechs, "Конопляная");
  const black = EPPostFinishAdapt.filterMechsByFrameColor(lineaMechs, "Чёрная");

  assert.ok(white.length >= 60, "для Linea Белая найдены белые механизмы .B, получено: " + white.length);
  assert.ok(white.some(m => m.code === "30208.B"), "30208.B в списке для Белой");
  assert.ok(!white.some(m => m.code === "30208.G" || m.code === "30208.C"), "чёрные и конопляные отсеяны");
  assert.equal(reflexWhite.length, white.length, "Reflex белая даёт те же белые механизмы .B");

  assert.ok(hemp.length >= 60 && hemp.some(m => m.code === "30208.C") && !hemp.some(m => m.code === "30208.B"));
  assert.ok(black.length >= 60 && black.some(m => m.code === "30208.G") && !black.some(m => m.code === "30208.B"));
});

test("Vintage: при смене цвета механизма сохраняются артикул и размер подходящей накладки", () => {
  const room = { collection: "Eikon Vintage", frameColor: "Бронза", mechColor: "Антрацит" };
  for (const code of ["22672.1.91", "22673.1.91"]) {
    const post = { frameId: byCode(code).id, mechanismIds: [byCode("22004.91").id] };
    const plan = EPPostFinishAdapt.adaptPostToRoom(post, room, DEPS);
    assert.equal(plan.ok, true);
    assert.equal(product(plan.frameId).code, code);
    assert.equal(product(plan.mechanismIds[0]).code, "22004.03");
  }
});

test("Vintage: при смене отделки 3М остаётся 3М, без аналога нужна ручная проверка", () => {
  const post = { frameId: byCode("22673.1.91").id, mechanismIds: [byCode("22004.91").id] };
  const room = { collection: "Eikon Vintage", frameColor: "Сатинированная латунь" };
  const plan = EPPostFinishAdapt.adaptPostToRoom(post, room, DEPS);
  assert.equal(product(plan.frameId).code, "22673.1.89");
  const unavailable = EPPostFinishAdapt.adaptPostToRoom(post, room, {
    ...DEPS, byKind: kind => byKind(kind).filter(p => p.code !== "22673.1.89")
  });
  assert.equal(unavailable.ok, false);
  assert.equal(unavailable.changed, false);
  assert.ok(unavailable.warning);
});

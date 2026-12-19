/* Автотесты Блока 4.2 «Подбор рамки после механизмов» (js/frameMatch.js + js/postBuilder.js).
   Все проверки идут на РЕАЛЬНОМ обогащённом каталоге VIMAR (catalog-vimar.js → attrs →
   discontinued → data.js), без выдуманных подставных цен/серий там, где данные есть в прайсе.
   Поведенческий блок исполняет настоящий исходник postBuilder.js через общий стенд appStand.
   Запуск: node --test tests/block4FrameMatch.test.js */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const stand = require("./helpers/appStand.js");

const EPCatalog = require("../js/catalog.js");
const EPSeriesMatch = require("../js/seriesMatch.js");
const EPPosts = require("../js/posts.js");
const EPButtonFrame = require("../js/buttonFrame.js");
const EPFrameOrientation = require("../js/frameOrientation.js");
const EPPostStandard = require("../js/postStandard.js");
const EPBuilderSlots = require("../js/builderSlots.js");
const EPFrameMatch = require("../js/frameMatch.js");
const EPRoom = require("../js/room.js");
const EPRoomVariants = require("../js/roomVariants.js");
const EPRoomVariantsUi = require("../js/roomVariantsUi.js");
const EPPostVariant = require("../js/postVariant.js");
const EPThermoSensor = require("../js/thermoSensor.js");
const EPCatalogSections = require("../js/catalogSections.js");
const EPKeyKind = require("../js/keyKind.js");
const EPAxialCard = require("../js/axialCard.js");
const EPLightingPlan = require("../js/lightingPlan.js");
const EPMechColor = require("../js/mechColor.js");

function loadEnrichedCatalog() {
  const win = {};
  const ctx = vm.createContext({ window: win, structuredClone });
  for (const file of ["catalog-vimar.js", "catalog-vimar-attrs.js", "catalog-vimar-discontinued.js", "data.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "js", file), "utf8"), ctx, { filename: file });
  }
  return win.EP_DATA.products;
}

const PRODUCTS = loadEnrichedCatalog();
const product = id => PRODUCTS.find(p => Number(p.id) === Number(id));
const activeFrames = PRODUCTS.filter(p => p.kind === "frame" && p.active);
const discontinuedFrames = PRODUCTS.filter(p => p.kind === "frame" && p.active === false);
const allFramesWithOff = PRODUCTS.filter(p => p.kind === "frame");
const activeMechs = PRODUCTS.filter(p => p.kind === "mechanism" && p.active);

const spanForFrame = frame => item => EPButtonFrame.spanIn(item, frame, EPCatalog.mechanismSpan(item));
const matchDeps = {
  product,
  seriesOf: EPCatalog.productSeries,
  mechanismSpan: EPCatalog.mechanismSpan,
  spanForFrame,
  frameSlotCount: EPCatalog.frameSlotCount
};

/* Реальные механизмы каталога для проверок */
const LINEA_1M = activeMechs.find(m => EPCatalog.productSeries(m).includes("Linea") && EPCatalog.mechanismSpan(m) === 1);
const LINEA_2M = activeMechs.find(m => EPCatalog.productSeries(m).includes("Linea") && EPCatalog.mechanismSpan(m) === 2);
const LINEA_3M = activeMechs.find(m => EPCatalog.productSeries(m).includes("Linea") && EPCatalog.mechanismSpan(m) === 3);
const ARKE_1M = activeMechs.find(m => EPCatalog.productSeries(m).includes("Arke") && EPCatalog.mechanismSpan(m) === 1);
const FLAT_KEY = activeMechs.find(m => String(m.code || "").startsWith("22751."));

const LINEA_POOL = EPCatalog.productsForRoom(activeFrames, { collection: "Linea" });
const LINEA_DE_POOL = EPCatalog.productsForRoom(activeFrames, { collection: "Linea", standard: "DE" });
const LINEA_IT_POOL = EPCatalog.productsForRoom(activeFrames, { collection: "Linea", standard: "IT" });
const FLAT_POOL = EPCatalog.productsForRoom(activeFrames, { collection: "Eikon Flat" });

assert.ok(LINEA_1M && LINEA_2M && LINEA_3M && ARKE_1M && FLAT_KEY, "предпосылка: реальные механизмы Linea/Arke/Eikon Flat найдены в каталоге");
assert.ok(LINEA_POOL.length > 0 && LINEA_DE_POOL.length > 0 && LINEA_IT_POOL.length > 0 && FLAT_POOL.length > 0, "предпосылка: пулы рамок непусты");
assert.ok(discontinuedFrames.length > 0, "предпосылка: в каталоге есть снятые рамки для проверки фильтрации active");

/* ── 1. 0 механизмов ── */
test("1. 0 механизмов → exact=[], каталог открыт, maxCapacity соответствует пулу комнаты", () => {
  const mLinea = EPFrameMatch.matchingFrames(LINEA_POOL, [], matchDeps);
  assert.deepEqual(mLinea.exact, []);
  assert.equal(mLinea.occupied, 0);
  assert.equal(mLinea.maxCapacity, Math.max(...EPCatalog.frameSlotCounts(LINEA_POOL)));
  assert.equal(mLinea.compatibleFrames.length, LINEA_POOL.length);

  const pool = EPFrameMatch.catalogPoolForMechs(activeMechs, LINEA_POOL, [], matchDeps);
  assert.ok(pool.mechanisms.length > 0, "каталог механизмов открыт при 0 слотах");
  assert.equal(pool.maxCapacity, mLinea.maxCapacity);
  assert.equal(pool.maxAddSpan, 7, "maxAddSpan ограничен наибольшим гнездом в пуле Linea (7М IT; 8М DE состоит из 2+2+2+2)");

  const hint = EPFrameMatch.statusHint({ slots: [], occupied: 0, exact: [], availableSizes: mLinea.availableSizes });
  assert.equal(hint.kind, "empty");
  assert.match(hint.title, /Добавьте механизмы/);
});

/* ── 2. 1 розетка 2М (Linea) → только активные 2М Linea ── */
test("2. 1 механизм 2М (Linea) → точные рамки только активные 2М Linea (снятые не попадают)", () => {
  const lineaWithOff = EPCatalog.productsForRoom(allFramesWithOff, { collection: "Linea" });
  const m = EPFrameMatch.matchingFrames(lineaWithOff, [{ id: LINEA_2M.id }], matchDeps);
  assert.equal(m.occupied, 2);
  assert.ok(m.exact.length > 0, "есть активные 2М-рамки Linea");
  for (const f of m.exact) {
    assert.notEqual(f.active, false, `снятая рамка ${f.code} не должна попадать в подбор`);
    assert.equal(EPCatalog.frameSlotCount(f), 2, `рамка ${f.code} обязана быть 2М`);
    assert.ok(EPSeriesMatch.seriesCompatible(EPCatalog.productSeries(f), ["Linea"]), `рамка ${f.code} обязана быть совместима с Linea`);
  }
  // Убедимся, что снятая 2М-рамка действительно отбрасывается
  const fakeDiscontinued = Object.assign({}, m.exact[0], { id: 9999999, active: false });
  const m2 = EPFrameMatch.matchingFrames([fakeDiscontinued], [LINEA_2M], matchDeps);
  assert.equal(m2.exact.length, 0, "снятая рамка (active:false) отбрасывается matchingFrames");
});

/* ── 3. 2М + 2М = 4М (Linea) → и IT 4М, и DE 2+2 ── */
test("3. 2М + 2М = 4М (Linea) → точные 4М включают и IT 4М, и DE 2+2", () => {
  const m = EPFrameMatch.matchingFrames(LINEA_POOL, [LINEA_2M.id, LINEA_2M.id], matchDeps);
  assert.equal(m.occupied, 4);
  assert.ok(m.exact.length > 0);
  const hasIT = m.exact.some(f => f.standard === "IT" && EPCatalog.frameSlotCount(f) === 4);
  const hasDE = m.exact.some(f => f.standard === "DE" && EPCatalog.frameSlotCount(f) === 4);
  assert.ok(hasIT, "в exact есть итальянские 4М рамки Linea");
  assert.ok(hasDE, "в exact есть немецкие 2+2 рамки Linea");
  assert.ok(m.exact.every(f => EPCatalog.frameSlotCount(f) === 4), "все exact строго 4М");
});

/* ── 4. [3М, 1М] = 4М: в DE 2+2 exact=[], в IT точные 4М находятся ── */
test("4. [3М, 1М] = 4М в DE-комнате (2+2) → exact=[] (импост!), в IT-комнате → точные IT 4М находятся", () => {
  const deRes = EPFrameMatch.matchingFrames(LINEA_DE_POOL, [LINEA_3M, LINEA_1M], matchDeps);
  assert.equal(deRes.occupied, 4);
  assert.deepEqual(deRes.exact, [], "в DE 2+2 механизм 3М не помещается ни в одно 2М-гнездо");
  const deHint = EPFrameMatch.statusHint({ slots: [LINEA_3M, LINEA_1M], occupied: deRes.occupied, exact: deRes.exact, availableSizes: deRes.availableSizes });
  assert.equal(deHint.kind, "no-exact");
  assert.match(deHint.text, /импост/i, "подсказка честно объясняет разрыв через импост");

  const itRes = EPFrameMatch.matchingFrames(LINEA_IT_POOL, [LINEA_3M, LINEA_1M], matchDeps);
  assert.equal(itRes.occupied, 4);
  assert.ok(itRes.exact.length > 0, "в IT-комнате 3М+1М укладывается в сплошную 4М рамку");
  assert.ok(itRes.exact.every(f => EPCatalog.frameSlotCount(f) === 4));
});

/* ── 5. 5М (2+2+1) → exact=[], честная подсказка про 5М и (6, 7), добор до 6М/7М → exact непуст ── */
test("5. 5М (2М+2М+1М) → exact=[], честная подсказка про 5 модулей и 6М/7М; +1М (6М) или +2М (7М) → exact находятся", () => {
  const slots5 = [LINEA_2M.id, LINEA_2M.id, LINEA_1M.id];
  const m5 = EPFrameMatch.matchingFrames(LINEA_POOL, slots5, matchDeps);
  assert.equal(m5.occupied, 5);
  assert.deepEqual(m5.exact, [], "5М-рамок в VIMAR нет");
  const hint5 = EPFrameMatch.statusHint({
    slots: slots5, occupied: m5.occupied, exact: m5.exact, availableSizes: m5.availableSizes, moduleWord: EPCatalog.moduleWord
  });
  assert.equal(hint5.kind, "no-exact");
  assert.match(hint5.title, /5 модулей/);
  assert.match(hint5.text, /6М/);
  assert.match(hint5.text, /7М/);

  const m6 = EPFrameMatch.matchingFrames(LINEA_POOL, [...slots5, LINEA_1M.id], matchDeps);
  assert.equal(m6.occupied, 6);
  assert.ok(m6.exact.length > 0, "после добора 1М до 6М находятся точные 6М рамки");
  assert.ok(m6.exact.every(f => EPCatalog.frameSlotCount(f) === 6));

  const m7 = EPFrameMatch.matchingFrames(LINEA_POOL, [...slots5, LINEA_2M.id], matchDeps);
  assert.equal(m7.occupied, 7);
  assert.ok(m7.exact.length > 0, "после добора 2М до 7М находятся точные 7М рамки");
  assert.ok(m7.exact.every(f => EPCatalog.frameSlotCount(f) === 7));
});

/* ── 6. Ограничение серии и потолок Eikon Flat ── */
test("6. Серия: после добавления Linea в catalogPoolForMechs нет Arke; для Eikon Flat maxCapacity === 4", () => {
  const poolAfterLinea = EPFrameMatch.catalogPoolForMechs(activeMechs, activeFrames, [LINEA_1M.id], matchDeps);
  const hasArke = poolAfterLinea.mechanisms.some(m => {
    const s = EPCatalog.productSeries(m);
    return s.length > 0 && s.every(x => x === "Arke");
  });
  assert.equal(hasArke, false, "механизмы чисто Arke не предлагаются после выбора механизма Linea");
  assert.ok(poolAfterLinea.mechanisms.some(m => m.id === LINEA_2M.id), "механизмы Linea остаются в каталоге");

  const poolFlat = EPFrameMatch.catalogPoolForMechs(activeMechs, activeFrames, [FLAT_KEY.id], matchDeps);
  assert.equal(poolFlat.maxCapacity, 4, "для Eikon Flat потолок 4М (7М не предлагается)");
  assert.equal(poolFlat.maxAddSpan, 3, "после 1М в Eikon Flat можно добавить до 3М");
});

/* ── 7. Кнопочная накладка Eikon Flat + 22751.* ── */
test("7. Кнопочная накладка Eikon Flat + 22751.* → находятся точные кнопочные рамки Eikon Flat", () => {
  const m = EPFrameMatch.matchingFrames(FLAT_POOL, [FLAT_KEY.id, FLAT_KEY.id], matchDeps);
  assert.equal(m.occupied, 2);
  assert.ok(m.exact.length > 0, "найдены точные 2М рамки Eikon Flat под пару 22751.*");
  assert.ok(m.exact.some(f => EPButtonFrame.isButtonFrame(f)), "среди точных есть кнопочные рамки Eikon Flat");
  assert.ok(m.exact.every(f => EPCatalog.frameSlotCount(f) === 2 && EPCatalog.productSeries(f).includes("Eikon Flat")));
});

/* ── 8. pickBestExactFrame: удержание текущей, предпочтение обычных, verticalFrame ── */
test("8. pickBestExactFrame: удерживает текущую, предпочитает обычные (!principle), учитывает verticalFrame", () => {
  const exact4 = EPFrameMatch.matchingFrames(LINEA_POOL, [LINEA_2M.id, LINEA_2M.id], matchDeps).exact;
  assert.ok(exact4.length >= 2);

  // Удержание текущей рамки
  const second = exact4[exact4.length - 1];
  const kept = EPFrameMatch.pickBestExactFrame(exact4, { currentFrameId: second.id });
  assert.equal(kept.id, second.id, "если currentFrameId входит в exact — не прыгаем на другую рамку");

  // Предпочтение обычных рамок спец-изделиям (principle)
  const specialFirst = [
    Object.assign({}, exact4[0], { id: 900001, principle: "NO_SUPPORT, AQUAPLATE" }),
    Object.assign({}, exact4[1], { id: 900002, principle: "" })
  ];
  const ordPicked = EPFrameMatch.pickBestExactFrame(specialFirst, { ordinaryFrame: f => !f.principle });
  assert.equal(ordPicked.id, 900002, "обычная рамка (без principle) предпочтительнее спец-накладки");

  // Учёт verticalFrame: для 30643.* (гориз. DE 2+2) verticalFrame=true выбирает вертикальный двойник 30645.*
  const horiz = exact4.find(f => String(f.code || "").startsWith("30643.") && EPFrameOrientation.hasPair(f, exact4));
  assert.ok(horiz, "предпосылка: в Linea 4М есть горизонтальная 30643.* с вертикальной парой 30645.*");
  const vertPair = EPFrameOrientation.verticalOf(horiz, exact4);
  assert.ok(vertPair && vertPair.id !== horiz.id);
  const pickedVert = EPFrameMatch.pickBestExactFrame([horiz, vertPair], {
    verticalFrame: true,
    oriented: EPFrameOrientation.oriented
  });
  assert.equal(pickedVert.id, vertPair.id, "verticalFrame=true выбирает вертикального двойника из exact");
});

/* ── 9. Поведенческие проверки postBuilder.js через appStand ── */
const BUILDER_CUT = [
  "frameCollectionList", "frameFacingList", "frameStandardList",
  "builderFilterRoom", "roomCatalogFilter", "builderRoomFilter", "builderInnardsFilter",
  "collectionFramePool", "renderPostSlotCountSelect",
  "renderFrameOrientation", "toggleFrameOrientation", "standardUnavailableText", "renderPostStandard", "toggleStandard",
  "renderBuildMode", "matchChipFrames", "renderFrameMatchBox", "setBuildMode",
  "ordinaryFrame", "nearestToThreeFrame", "pickDefaultFrame",
  "ownFrameCriteria", "preferOwnFrame", "defaultFrameForRoom", "applyAutoDefaultFrame",
  "isAutoPostName", "syncAutoPostName", "newPostRoom", "renderBuilderRoomSelect",
  "resolveMissingFrame",
  "openPostBuilder", "builderSignature", "retargetBuilderSlot", "builderPostDraft",
  "projectPostsWithBuilder", "builderCapacity", "renderBuilderMechsMode", "renderBuilder",
  "renderBuilderCatalog", "productCardHtml", "emptyCatalogHtml",
  "pickBuilderProduct", "builderErrorHtml", "builderVariantSwitch", "changeBuilderRoom", "closePostBuilder"
];

function makeBuilderStand({ rooms = [], posts = [], templates = [], initialPrefs = {}, confirmAnswer = true } = {}) {
  const prefStore = Object.assign({}, initialPrefs);
  const EPPrefs = {
    get: (k, fb) => (Object.prototype.hasOwnProperty.call(prefStore, k) ? prefStore[k] : fb),
    set: (k, v) => { prefStore[k] = v; }
  };
  const dom = stand.makeDom({ selects: ["postSlotCount", "postFrameSelect", "builderRoomSelect"] });
  const btnFrame = stand.makeElement({ dataset: { buildMode: "frame" } });
  const btnMechs = stand.makeElement({ dataset: { buildMode: "mechs" } });
  const btnStdIT = stand.makeElement({ dataset: { standard: "IT" } });
  const btnStdDE = stand.makeElement({ dataset: { standard: "DE" } });
  const btnOriH = stand.makeElement({ dataset: { orient: "horizontal" } });
  const btnOriV = stand.makeElement({ dataset: { orient: "vertical" } });
  dom.$("builderFrameMatchBox").querySelectorAll = dom.$("builderFrameMatchBox").querySelectorAll || (() => []);
  dom.$("builderCatalog").querySelectorAll = dom.$("builderCatalog").querySelectorAll || (() => []);
  const mockDocument = {
    querySelectorAll: sel => {
      if (sel === "#postBuildMode .wall-type-option") return [btnFrame, btnMechs];
      if (sel === "#postStandardMode .wall-type-option") return [btnStdIT, btnStdDE];
      if (sel === "#postOrientMode .wall-type-option") return [btnOriH, btnOriV];
      return [];
    }
  };

  const state = {
    products: PRODUCTS, posts, templates, rooms,
    builder: {
      editingTemplateId: null, editingPlacedId: null, slots: [], target: { mode: "add" },
      query: "", openSections: new Set(), snapshot: null, escArmed: null, wallType: null,
      backlight: null, thermoSensor: "on", roomId: null, restrictInnardsColor: false,
      verticalFrame: false, standardChoice: null, buildMode: "frame",
      prevFrameId: null, prevFrameRawId: null, prevFrameSlotsSig: null
    },
    pending: null, selected: null
  };

  const toasts = [];
  const confirmCalls = [];
  const confirmBox = { answer: confirmAnswer };
  const pickerCapture = { opts: null };
  let vmApi = null;
  const ctx = {
    state, $: dom.$, document: mockDocument,
    confirm: msg => { confirmCalls.push(msg); return confirmBox.answer; },
    byKind: kind => state.products.filter(x => x.kind === kind && x.active),
    product, frameProduct: product,
    findByExactCode: (items, q) => {
      const n = String(q || "").trim().toLowerCase();
      return (items || []).find(i => String(i.code || "").trim().toLowerCase() === n) || null;
    },
    frameSlotCount: EPCatalog.frameSlotCount,
    frameSlotOptions: EPCatalog.frameSlotOptions,
    compatibleMechanisms: EPCatalog.compatibleMechanisms,
    mechanismSpan: EPCatalog.mechanismSpan,
    spanForFrame,
    moduleWord: EPCatalog.moduleWord,
    productSeries: EPCatalog.productSeries,
    defaultPostName: EPCatalog.defaultPostName,
    esc: s => String(s == null ? "" : s),
    productMoney: item => `${Number(item && item.price) || 0} €`,
    productPicture: () => "<img>",
    bindProductPictureFallbacks: () => {},
    isBareMechanism: item => !!(item && item.partRole === "mechanism"),
    innardsEmptyText: c => `Нет начинки цвета ${c}`,
    frameOptions: (items, sel) => (items || []).map(i =>
      `<option value="${i.id}" ${Number(i.id) === Number(sel) ? "selected" : ""}>${i.code || i.id}</option>`).join(""),
    keySlotKind: id => {
      const item = typeof id === "object" ? id : product(id);
      return !!(item && item.kind === "mechanism" && /клавиш|выключ|переключ/i.test(String(item.name || "")));
    },
    enhancePicker: (_sel, opts) => { pickerCapture.opts = opts; },
    mechanismModulesTotal: ids => (ids || []).reduce((s, id) => s + EPCatalog.mechanismSpan(product(id)), 0),
    assembledPostHtml: () => "<post-preview>",
    lightingFor: () => ({}),
    lightingRowsFor: () => [],
    renderBuilderSlots: (layout) => { dom.$("builderSlots").innerHTML = `slots:${layout.length}`; },
    renderBuilderComposition: (frame, errorHtml) => {
      if (vmApi && vmApi.renderPostStandard) vmApi.renderPostStandard(frame, state.products.filter(x => x.kind === "frame" && x.active));
      dom.$("builderComposition").innerHTML = frame ? `<comp:${frame.id}>` : (errorHtml || "");
    },
    renderLightingSchemeSelect: () => {},
    frameFacingHintText: () => "",
    frameFacingLabels: () => [],
    frameFacingSelectionLabels: f => Object.values(f || {}).filter(Boolean),
    frameFacingEmptyText: s => s,
    canvas: stand.makeElement({ classes: ["placing"] }),
    updateStatus: () => {},
    toast: msg => toasts.push(msg),
    setTimeout: () => {},
    EP_DATA: { settings: { wallType: "solid" } },
    EPCatalog, EPSeriesMatch, EPPosts, EPButtonFrame, EPFrameOrientation, EPPostStandard,
    EPBuilderSlots, EPFrameMatch, EPPrefs, EPRoom, EPRoomVariants, EPRoomVariantsUi,
    EPPostVariant, EPThermoSensor, EPCatalogSections, EPKeyKind, EPAxialCard, EPLightingPlan, EPMechColor
  };

  // Загружаем все функции и экспортируем нужные для прямого вызова
  const code = BUILDER_CUT.map(n => stand.functionSource(n)).join("\n")
    + "\n;({ openPostBuilder, renderBuilder, pickBuilderProduct, setBuildMode, builderSignature, closePostBuilder, renderPostStandard, toggleStandard, toggleFrameOrientation, builderVariantSwitch, changeBuilderRoom, renderBuilderCatalog, getBuilderCtx: () => builderCtx });";
  const fns = vm.runInNewContext(code, ctx);
  vmApi = fns;
  return { state, dom, ctx, fns, prefStore, btnFrame, btnMechs, btnStdIT, btnStdDE, btnOriH, btnOriV, toasts, confirmCalls, confirmBox, pickerCapture };
}

test("9a. Поведение postBuilder: по умолчанию новый пост открывается в «От рамки» (обратная совместимость)", () => {
  const { state, dom, fns, btnFrame, btnMechs } = makeBuilderStand({
    rooms: [{ id: "r1", name: "Гостиная", collection: "Linea" }]
  });
  fns.openPostBuilder();
  assert.equal(state.builder.buildMode, "frame");
  assert.equal(btnFrame.classList.contains("active"), true);
  assert.equal(btnMechs.classList.contains("active"), false);
  assert.equal(dom.$("postSlotCount").disabled, false);
  assert.equal(dom.$("builderFrameMatchBox").hidden, true);
  assert.ok(dom.$("postFrameSelect").value, "в режиме «От рамки» сразу выбрана дефолтная рамка комнаты");
});

test("9b. Поведение postBuilder: память EPPrefs (builderMode='mechs') для нового поста и 'frame' для редактируемого", () => {
  const linea3 = LINEA_POOL.find(f => EPCatalog.frameSlotCount(f) === 3);
  const { state, dom, fns } = makeBuilderStand({
    rooms: [{ id: "r1", name: "Гостиная", collection: "Linea" }],
    posts: [{ id: "p1", roomId: "r1", frameId: linea3.id, mechanismIds: [LINEA_2M.id, LINEA_1M.id] }],
    initialPrefs: { builderMode: "mechs" }
  });
  // Новый пост берёт запомненный режим "mechs"
  fns.openPostBuilder();
  assert.equal(state.builder.buildMode, "mechs");
  assert.equal(dom.$("postSlotCount").disabled, true);
  assert.equal(dom.$("postFrameSelect").value, "", "при 0 механизмах рамка ещё не выбрана");
  assert.equal(dom.$("savePost").disabled, true);
  assert.equal(dom.$("builderInstallSheet").disabled, true);
  assert.equal(fns.builderSignature(), state.builder.snapshot, "пустой новый пост в mechs не считается грязным при открытии");

  // Редактирование существующего поста открывается в "frame"
  fns.openPostBuilder({ placedId: "p1" });
  assert.equal(state.builder.buildMode, "frame");
  assert.equal(dom.$("postFrameSelect").value, String(linea3.id));
});

test("9c. Поведение postBuilder: переключение в 'mechs', набор 2М+2М (4М без упирания в 3М), 5М (слоты целы, save заблокирован), +1М (6М разблокирует save)", () => {
  const { state, dom, fns, prefStore } = makeBuilderStand({
    rooms: [{ id: "r1", name: "Гостиная", collection: "Linea" }]
  });
  fns.openPostBuilder();
  assert.equal(state.builder.buildMode, "frame");

  // Переключаем в "Сначала механизмы"
  fns.setBuildMode("mechs");
  assert.equal(state.builder.buildMode, "mechs");
  assert.equal(prefStore.builderMode, "mechs", "выбор запомнен в EPPrefs");
  assert.equal(dom.$("builderFrameMatchBox").hidden, false);
  assert.equal(dom.$("savePost").disabled, true);
  assert.ok(fns.getBuilderCtx().mechs.length > 0 && fns.getBuilderCtx().maxCapacity === 8 && fns.getBuilderCtx().addMax === 7,
    "каталог открыт, макс. ёмкость Linea 8М, макс. ширина одного гнезда 7М (IT 7М)");

  // Шаг 1: добавляем розетку 2М
  fns.pickBuilderProduct(LINEA_2M.id);
  assert.equal(state.builder.slots.length, 1);
  assert.equal(EPCatalog.frameSlotCount(product(dom.$("postFrameSelect").value)), 2);
  assert.equal(dom.$("savePost").disabled, false);
  assert.equal(dom.$("builderInstallSheet").disabled, false);
  assert.equal(fns.getBuilderCtx().addMax, 6, "можно добавлять ещё до 6М (не упираемся в 2М или 3М)");

  // Шаг 2: добавляем вторую розетку 2М → 4М (не упёрлись в стартовые 3М!)
  fns.pickBuilderProduct(LINEA_2M.id);
  assert.equal(state.builder.slots.length, 2);
  assert.equal(EPCatalog.frameSlotCount(product(dom.$("postFrameSelect").value)), 4);
  assert.equal(dom.$("savePost").disabled, false);
  assert.equal(dom.$("builderInstallSheet").disabled, false);

  // Шаг 3: добавляем 1М → 5М (рамок 5М нет!)
  fns.pickBuilderProduct(LINEA_1M.id);
  assert.equal(state.builder.slots.length, 3, "при 5М слоты НЕ сбрасываются");
  assert.equal(dom.$("postFrameSelect").value, "", "рамка сброшена, т.к. точной 5М нет");
  assert.equal(dom.$("savePost").disabled, true, "Сохранить заблокировано при 5М");
  assert.equal(dom.$("builderInstallSheet").disabled, true, "Лист монтажника заблокирован при 5М");
  assert.ok(fns.getBuilderCtx().mechs.length > 0 && fns.getBuilderCtx().addMax === 3, "каталог остаётся открытым для добора до 6М/7М/8М");
  assert.match(dom.$("builderFrameMatchBox").innerHTML, /5 модулей/);
  assert.match(dom.$("builderFrameMatchBox").innerHTML, /6М/);

  // Шаг 4: добавляем 1М → 6М (точная рамка найдена!)
  fns.pickBuilderProduct(LINEA_1M.id);
  assert.equal(state.builder.slots.length, 4);
  assert.equal(EPCatalog.frameSlotCount(product(dom.$("postFrameSelect").value)), 6);
  assert.equal(dom.$("savePost").disabled, false, "Сохранить разблокировано на точных 6М");
  assert.equal(dom.$("builderInstallSheet").disabled, false, "Лист монтажника разблокирован на точных 6М");
});

test("9d. Поведение postBuilder: возврат 'mechs' → 'frame' на 5М подбирает совместимую рамку >= 5М и сохраняет слоты", () => {
  const { state, dom, fns, prefStore } = makeBuilderStand({
    rooms: [{ id: "r1", name: "Гостиная", collection: "Linea" }],
    initialPrefs: { builderMode: "mechs" }
  });
  fns.openPostBuilder();
  fns.pickBuilderProduct(LINEA_2M.id);
  fns.pickBuilderProduct(LINEA_2M.id);
  fns.pickBuilderProduct(LINEA_1M.id);
  assert.equal(dom.$("postFrameSelect").value, "");

  fns.setBuildMode("frame");
  assert.equal(state.builder.buildMode, "frame");
  assert.equal(prefStore.builderMode, "frame");
  assert.equal(dom.$("postSlotCount").disabled, false);
  assert.equal(dom.$("builderFrameMatchBox").hidden, true);
  const chosen = product(dom.$("postFrameSelect").value);
  assert.ok(chosen && EPCatalog.frameSlotCount(chosen) >= 6, "подобрана ближайшая совместимая рамка >= 5М (6М)");
  assert.equal(state.builder.slots.length, 3, "слоты 5М сохранены при переходе в режим «От рамки»");
});

/* ── 10. Регрессионные проверки находок #1–#10 (состязательный ревью + независимая проверка) ── */

test("10a (#1, #6). Цикл 'frame' → 'mechs' → 'frame' на посте чужой серии сохраняет накладку, слоты и группы света; отмена confirm при несовместимых слотах остаётся в 'mechs'", () => {
  const arke2 = EPCatalog.productsForRoom(activeFrames, { collection: "Arke" }).find(f => EPCatalog.frameSlotCount(f) === 2);
  assert.ok(arke2, "предпосылка: 2М рамка Arke есть в каталоге");
  const { state, dom, fns, confirmCalls, confirmBox } = makeBuilderStand({
    rooms: [
      { id: "r1", name: "Гостиная", collection: "Linea" },
      { id: "r2", name: "Спальня", collection: "Eikon Tactil" }
    ],
    posts: [{
      id: "p1", roomId: "r1", frameId: arke2.id,
      mechanismIds: [ARKE_1M.id, ARKE_1M.id],
      keyGroups: ["Люстра", "Бра"],
      keyCrossNumbers: ["1", ""],
      keyMechanisms: ["", ""]
    }]
  });

  // Открываем размещённый пост Arke в комнате Linea
  fns.openPostBuilder({ placedId: "p1" });
  assert.equal(dom.$("postFrameSelect").value, String(arke2.id));
  assert.deepEqual(Array.from(state.builder.slots, s => s.group), ["Люстра", "Бра"]);

  // Переключаем в "mechs" → обратно в "frame"
  fns.setBuildMode("mechs");
  assert.equal(state.builder.buildMode, "mechs");
  assert.equal(dom.$("postFrameSelect").value, "", "в комнате Linea нет точной рамки для Arke");
  assert.deepEqual(Array.from(state.builder.slots, s => s.group), ["Люстра", "Бра"], "слоты и группы света целы в 'mechs'");

  fns.setBuildMode("frame");
  assert.equal(state.builder.buildMode, "frame");
  assert.equal(dom.$("postFrameSelect").value, String(arke2.id), "исходная накладка чужой серии восстановлена из prevFrameId без подмены");
  assert.equal(state.builder.slots.length, 2, "механизмы не потеряны");
  assert.deepEqual(Array.from(state.builder.slots, s => s.group), ["Люстра", "Бра"], "группы света сохранены");
  assert.equal(confirmCalls.length, 0, "confirm не нужен, когда исходная накладка восстановлена");

  // Проверяем также пост с пропавшим артикулом накладки (frameMissing): цикл frame → mechs → frame не подменяет накладку на дефолт комнаты
  state.posts.push({
    id: "p_missing", roomId: "r1", frameId: 99999999,
    mechanismIds: [ARKE_1M.id], keyGroups: ["Спальня"], keyCrossNumbers: [""], keyMechanisms: [""]
  });
  fns.openPostBuilder({ placedId: "p_missing" });
  assert.equal(dom.$("postFrameSelect").value, "99999999");
  fns.setBuildMode("mechs");
  fns.setBuildMode("frame");
  assert.equal(dom.$("postFrameSelect").value, "99999999", "пропавшая накладка восстановлена без молчаливой подмены на дефолт комнаты");
  assert.deepEqual(Array.from(state.builder.slots, s => s.group), ["Спальня"]);

  // Новый пост 5М Linea → смена комнаты на Eikon Tactil (макс. 4М, другая серия) → попытка возврата в "frame"
  fns.openPostBuilder();
  fns.setBuildMode("mechs");
  fns.pickBuilderProduct(LINEA_2M.id);
  fns.pickBuilderProduct(LINEA_2M.id);
  fns.pickBuilderProduct(LINEA_1M.id);
  fns.changeBuilderRoom("r2");
  assert.equal(state.builder.slots.length, 3);

  confirmBox.answer = false; // пользователь нажимает Отмена
  fns.setBuildMode("frame");
  assert.equal(confirmCalls.length, 1, "показан confirm о потере несовместимых механизмов");
  assert.equal(state.builder.buildMode, "mechs", "при Отмене остались в 'mechs'");
  assert.equal(state.builder.slots.length, 3, "при Отмене слоты 5М не тронуты");
});

test("10b (#2). Ручной standardChoice ('DE' / 'IT') НЕ теряется при проходе через 5М и через 2М BOTH", () => {
  const { state, dom, fns } = makeBuilderStand({
    rooms: [{ id: "r1", name: "Гостиная", collection: "Linea" }],
    initialPrefs: { builderMode: "mechs" }
  });
  fns.openPostBuilder();
  // Выбираем вручную DE ещё при 0 слотах
  fns.toggleStandard("DE");
  assert.equal(state.builder.standardChoice, "DE");

  // 2М (в Linea 2М — BOTH) не сбрасывает standardChoice
  fns.pickBuilderProduct(LINEA_2M.id);
  assert.equal(state.builder.standardChoice, "DE", "2М BOTH в 'mechs' не сбрасывает ручной standardChoice");

  // +2М → 4М: подбирается именно DE 4М
  fns.pickBuilderProduct(LINEA_2M.id);
  assert.equal(product(dom.$("postFrameSelect").value).standard, "DE");
  assert.equal(state.builder.standardChoice, "DE");

  // +1М → 5М (selectedFrame === null): standardChoice остаётся "DE"!
  fns.pickBuilderProduct(LINEA_1M.id);
  assert.equal(dom.$("postFrameSelect").value, "");
  assert.equal(state.builder.standardChoice, "DE", "проход через 5М не сбрасывает ручной standardChoice='DE'");

  // +1М → 6М: подбирается DE 6М
  fns.pickBuilderProduct(LINEA_1M.id);
  assert.equal(product(dom.$("postFrameSelect").value).standard, "DE");
  assert.equal(EPCatalog.frameSlotCount(product(dom.$("postFrameSelect").value)), 6);
});

test("10c (#3). [3М, 1М] в DE-комнате → кнопка «Итальянский» доступна, toggleStandard('IT') подбирает IT 4М", () => {
  const { state, dom, fns, btnStdIT, btnStdDE } = makeBuilderStand({
    rooms: [{ id: "r1", name: "Немецкая Linea", collection: "Linea", standard: "DE" }],
    initialPrefs: { builderMode: "mechs" }
  });
  fns.openPostBuilder();
  state.builder.slots = EPBuilderSlots.fromPost({ mechanismIds: [LINEA_3M.id, LINEA_1M.id] }, () => false);
  fns.renderBuilder();

  assert.equal(dom.$("postFrameSelect").value, "", "в DE 2+2 набор [3М, 1М] не укладывается");
  assert.equal(dom.$("savePost").disabled, true);
  assert.equal(btnStdIT.disabled, false, "кнопка «Итальянский» доступна для переключения");
  assert.equal(btnStdDE.classList.contains("active"), true, "активен текущий стандарт комнаты DE");

  fns.toggleStandard("IT");
  assert.equal(state.builder.standardChoice, "IT");
  const chosen = product(dom.$("postFrameSelect").value);
  assert.ok(chosen && chosen.standard === "IT" && EPCatalog.frameSlotCount(chosen) === 4,
    "после нажатия «Итальянский» мгновенно подобралась IT 4М рамка");
  assert.equal(dom.$("savePost").disabled, false, "Сохранить разблокировано");
});

test("10d (#4). «Вертикально» на [3М, 1М] в IT Linea 30654.00 сохраняет 30654.00, не переводит на DE и не ломает валидность", () => {
  const f30654 = activeFrames.find(f => f.code === "30654.00");
  assert.ok(f30654, "предпосылка: 30654.00 есть в каталоге");
  const { state, dom, fns } = makeBuilderStand({
    rooms: [{ id: "r1", name: "Гостиная", collection: "Linea", frameColor: "Белая" }],
    posts: [{ id: "p1", roomId: "r1", frameId: f30654.id, mechanismIds: [LINEA_3M.id, LINEA_1M.id] }]
  });
  fns.openPostBuilder({ placedId: "p1" });
  assert.equal(dom.$("postFrameSelect").value, String(f30654.id));
  assert.equal(dom.$("savePost").disabled, false);

  fns.toggleFrameOrientation(true);
  assert.equal(state.builder.verticalFrame, true, "флаг verticalFrame сохранён");
  assert.equal(dom.$("postFrameSelect").value, String(f30654.id), "30654.00 не заменена на 30645.00 (в DE 2+2 3М не влезет)");
  assert.equal(state.builder.standardChoice, null, "standardChoice не переключён на DE");
  assert.equal(dom.$("savePost").disabled, false, "пост остался валидным для сохранения");
});

test("10e (#5). Смена цвета комнаты Linea Белая → Linea Конопляная в 'mechs' сохраняет слоты без confirm и подбирает новую рамку", () => {
  const { state, dom, fns, confirmCalls } = makeBuilderStand({
    rooms: [
      { id: "r1", name: "Белая", collection: "Linea", frameColor: "Белая" },
      { id: "r2", name: "Конопляная", collection: "Linea", frameColor: "Конопляная" }
    ],
    initialPrefs: { builderMode: "mechs" }
  });
  fns.openPostBuilder();
  fns.pickBuilderProduct(LINEA_2M.id);
  const frameWhite = product(dom.$("postFrameSelect").value);
  assert.equal(frameWhite.frameColor, "Белая");

  // Имитируем обработчик смены комнаты (как в postBuilder.js: builderVariantSwitch → changeBuilderRoom)
  fns.builderVariantSwitch(state.rooms[1], 0, () => {
    state.builder.variantIndex = 0;
    fns.changeBuilderRoom("r2");
  }, () => {});

  assert.equal(confirmCalls.length, 0, "в 'mechs' смена цвета комнаты не вызывает confirm");
  assert.equal(state.builder.slots.length, 1, "набранный механизм 30000.2 не сброшен");
  const frameHemp = product(dom.$("postFrameSelect").value);
  assert.ok(frameHemp && frameHemp.frameColor === "Конопляная", "подобрана новая рамка цвета «Конопляная»");
});

test("10f (#7, #8, #9, #10). Замена единственного слота Arke показывает Linea; DE ограничивает 3М; честный пустой каталог и resolveMissing без кнопки", () => {
  // #8: замена единственного слота Arke позволяет выбрать Linea
  const poolReplace = EPFrameMatch.catalogPoolForMechs(activeMechs, activeFrames, [{ id: ARKE_1M.id }],
    Object.assign({}, matchDeps, { replaceIndex: 0 }));
  assert.ok(poolReplace.mechanisms.some(m => m.id === LINEA_2M.id),
    "#8: при замене единственного слота Arke каталог снова содержит Linea");

  // #9: в DE-комнате (2+2+2+2, maxCapacity=8) гнездо <= 2М → maxAddSpan === 2 (3М не предлагается)
  const poolDE = EPFrameMatch.catalogPoolForMechs(activeMechs, LINEA_DE_POOL, [], matchDeps);
  assert.equal(poolDE.maxCapacity, 8);
  assert.equal(poolDE.maxAddSpan, 2, "#9: в DE-комнате maxAddSpan ограничен шириной одного поста (2М), 3М недоступен");

  // #7: при 0 совместимых механизмах в 'mechs' не врёт про незагруженный каталог и не пишет (0М)
  const { state, dom, fns, pickerCapture } = makeBuilderStand({
    rooms: [
      { id: "r1", name: "Linea", collection: "Linea" },
      { id: "r2", name: "Arke", collection: "Arke" }
    ],
    initialPrefs: { builderMode: "mechs" }
  });
  fns.openPostBuilder();
  fns.pickBuilderProduct(LINEA_2M.id);
  fns.changeBuilderRoom("r2");
  assert.doesNotMatch(dom.$("builderCatalog").innerHTML, /не загружен/, "#7: не врёт «Каталог механизмов не загружен»");
  assert.match(dom.$("builderCatalog").innerHTML, /нет совместимых позиций/, "#7: честный текст про несовместимость");
  assert.doesNotMatch(dom.$("builderTarget").innerHTML, /\(0М\)/, "#7: не пишет «(0М)»");

  // #10: resolveMissing в 'mechs' не отдаёт кнопку «Переключить на N модулей»
  fns.changeBuilderRoom("r1");
  const linea4 = LINEA_POOL.find(f => EPCatalog.frameSlotCount(f) === 4);
  assert.ok(linea4 && pickerCapture.opts && typeof pickerCapture.opts.resolveMissing === "function");
  const miss = pickerCapture.opts.resolveMissing(linea4.code);
  assert.ok(miss, "#10: артикул 4М при набранных 2М найден с объяснением причины");
  assert.equal(miss.actionLabel, undefined, "#10: в 'mechs' нет кнопки «Переключить на N модулей»");
  assert.equal(miss.onAction, undefined, "#10: в 'mechs' нет onAction переключения postSlotCount");
  assert.match(miss.reason, /точное заполнение|не укладываются/i);
});

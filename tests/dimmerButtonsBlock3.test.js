/* Блок 3: связка «ведущий диммер + звонковые кнопки» и ручной выбор «Звонковая кнопка» в классической схеме.
   Все проверки идут на настоящем каталоге VIMAR (js/catalog-vimar.js + catalog-vimar-attrs.js + data.js)
   и реальной функции controlPlaceKind, вырезанной из js/app.js. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const EPFloorDocs = require("../js/floorDocs.js");
const EPEstimate = require("../js/estimate.js");
const EPPosts = require("../js/posts.js");
const EPPostFit = require("../js/postfit.js");
const EPCatalog = require("../js/catalog.js");
const LP = require("../js/lightingPlan.js");
const LG = require("../js/lightingGroups.js");
const LBR = require("../js/lightingByRoom.js");

const ROOT = path.join(__dirname, "..");

/* Вырезаем настоящую controlPlaceKind из js/app.js и запускаем в пустом контексте (как в appStand). */
function loadControlPlaceKind() {
  const src = fs.readFileSync(path.join(ROOT, "js/app.js"), "utf8");
  const m = src.match(/^const controlPlaceKind=.*$/m);
  assert.ok(m, "в js/app.js должна быть однострочная const controlPlaceKind=...");
  return vm.runInNewContext(`${m[0]}; controlPlaceKind`, {});
}

const controlPlaceKind = loadControlPlaceKind();

/* Загружаем настоящий каталог VIMAR. */
function loadCatalog() {
  const win = {};
  const ctx = vm.createContext({ window: win, structuredClone });
  for (const name of ["catalog-vimar.js", "catalog-vimar-attrs.js", "data.js"]) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, "js", name), "utf8"), ctx);
  }
  const products = win.EP_DATA.products;
  const mechanisms = products.filter(p => p.kind === "mechanism");
  const product = id => products.find(p => p.id === Number(id));
  const byCode = code => products.find(p => String(p.code || "").trim().toUpperCase() === String(code).trim().toUpperCase());
  const frameProduct = id => product(id);
  const seriesOf = p => (p && p.series) || [];
  const mechanismSpan = item => EPCatalog.mechanismSpan(item);
  const findBox = q => EPPostFit.findBox(q, products);
  const fallbackBox = q => EPPostFit.fallbackBox(q, products);
  const resolveSupport = (frame, mods, postCount) => EPPostFit.resolveSupport(frame, mods, postCount, products);
  const postDeps = () => ({ product, frameProduct, mechanismSpan, findBox, fallbackBox, resolveSupport });
  const postComposition = p => EPPosts.postComposition(p, postDeps());
  const postCost = p => EPPosts.postCost(p, postDeps());
  const resolveMech = query => {
    if (query.kind === "integrated") {
      return LP.resolveReplacement({ role: query.role, series: query.series, source: query.source }, mechanisms).product;
    }
    return LP.resolveMechanism({ role: query.role, series: query.series, key: query.source }, mechanisms).product;
  };

  function calcLighting(posts, scheme = "classic", rooms = null) {
    const roomOf = new Map(posts.map(p => [p.id, p.roomId]));
    const roomNameOf = new Map((rooms || []).map(r => [r.id, r.name]));
    const sources = LP.collect(posts, { product, seriesOf, controlKind: controlPlaceKind });
    const plan = LBR.planByRooms({
      places: sources,
      projectScheme: scheme,
      partitionKeyOf: p => roomOf.get(p.postId),
      schemeForPartition: () => scheme,
      labelForPartition: key => roomNameOf.get(key) || "",
      crossKeyOf: p => LG.crossGroupKey(p.crossNo),
      plan: LG.plan,
      planDeps: { seriesOf, findMechanism: resolveMech, probeMechanism: resolveMech }
    });
    const byPost = LP.rowsByPost(plan, sources, LG.GAP_TEXTS);
    return { plan, byPost, sources };
  }

  const lightingOf = light => post => {
    const key = LP.postKey(post);
    return (light && light.byPost && light.byPost.get(key)) || [];
  };

  return {
    settings: JSON.parse(JSON.stringify(win.EP_DATA.settings)),
    products, mechanisms, product, byCode, frameProduct,
    postComposition, postCost, calcLighting, lightingOf
  };
}

const cat = loadCatalog();

const EXPECTED_DIMMERS = [
  "09135.1", "09135.1.CM",
  "14135.1", "14135.1.SL",
  "14136.1", "14136.1.SL", "14136.AB.1",
  "19135.1", "19135.1.B", "19135.1.M",
  "19136.1", "19136.1.B", "19136.1.M",
  "20135.1", "20135.1.B", "20135.1.N",
  "20136.1", "20136.1.B", "20136.1.N",
  "21134",
  "30135.B", "30135.C", "30135.G"
];

/* ---------- 1. Опознание диммеров ---------- */

test("1. Опознание ведущих диммеров: все 22 + 21134 дают 'dimmer', датчик 14181.SL и розетка дают null, клавиша 31000.B даёт 'key'", () => {
  EXPECTED_DIMMERS.forEach(code => {
    const item = cat.byCode(code);
    assert.ok(item, `артикул ${code} должен быть в каталоге VIMAR`);
    assert.equal(controlPlaceKind(item), "dimmer", `${code} должен опознаваться как 'dimmer'`);
  });

  const allDimmersInCatalog = Array.from(cat.products.filter(p => controlPlaceKind(p) === "dimmer"), p => String(p.code)).sort();
  assert.deepEqual(allDimmersInCatalog, EXPECTED_DIMMERS.slice().sort(), "в каталоге должны опознаваться ровно 23 ведущих диммера без лишних");

  const sensor = cat.byCode("14181.SL");
  assert.ok(sensor, "датчик движения 14181.SL должен быть в каталоге");
  assert.equal(controlPlaceKind(sensor), null, "датчик движения 14181.SL НЕ является местом управления/диммером");

  const socket = cat.products.find(p => p.kind === "mechanism" && !p.partRole && /розетк/i.test(p.name));
  assert.ok(socket, "в каталоге должна быть розетка");
  assert.equal(controlPlaceKind(socket), null, "розетка даёт null");

  const key = cat.byCode("31000.B");
  assert.ok(key, "клавиша 31000.B должна быть в каталоге");
  assert.equal(controlPlaceKind(key), "key", "клавиша 31000.B даёт 'key'");
});

/* ---------- 2. Связка «1 ведущий диммер + 2 клавиши» на 3 этажах (классическая схема) ---------- */

test("2. Связка «1 ведущий диммер 30135.B + 2 клавиши 31000.B» по № проходной Л1 на 3 этажах", () => {
  const dimmer = cat.byCode("30135.B");
  const key = cat.byCode("31000.B");
  const frame = cat.products.find(p => p.kind === "frame" && (p.series || []).includes("Linea") && p.modules === 2)
    || cat.product(203100);
  assert.ok(dimmer && key && frame, "30135.B, 31000.B и накладка Linea должны существовать в каталоге");

  const floors = [
    { id: "floor-1", name: "Этаж 1", box: { x: 0, y: 0, width: 600, height: 400 } },
    { id: "floor-2", name: "Этаж 2", box: { x: 700, y: 0, width: 600, height: 400 } },
    { id: "floor-3", name: "Этаж 3", box: { x: 1400, y: 0, width: 600, height: 400 } }
  ];
  const rooms = [
    { id: "hall-1", floorId: "floor-1", name: "Холл 1", x: 100, y: 100 },
    { id: "hall-2", floorId: "floor-2", name: "Холл 2", x: 800, y: 100 },
    { id: "hall-3", floorId: "floor-3", name: "Холл 3", x: 1500, y: 100 }
  ];
  const posts = [
    { id: "p-1", floorId: "floor-1", roomId: "hall-1", number: 1, name: "Лестница 1", x: 150, y: 150,
      frameId: frame.id, wallType: "solid", mechanismIds: [dimmer.id],
      keyGroups: ["Лестница"], keyCrossNumbers: ["Л1"], keyMechanisms: [] },
    { id: "p-2", floorId: "floor-2", roomId: "hall-2", number: 2, name: "Лестница 2", x: 850, y: 150,
      frameId: frame.id, wallType: "solid", mechanismIds: [key.id],
      keyGroups: ["Лестница"], keyCrossNumbers: ["Л1"], keyMechanisms: [] },
    { id: "p-3", floorId: "floor-3", roomId: "hall-3", number: 3, name: "Лестница 3", x: 1550, y: 150,
      frameId: frame.id, wallType: "solid", mechanismIds: [key.id],
      keyGroups: ["Лестница"], keyCrossNumbers: ["Л1"], keyMechanisms: [] }
  ];

  const light = cat.calcLighting(posts, "classic");
  const lightingOf = cat.lightingOf(light);

  const rows1 = lightingOf(posts[0]);
  const rows2 = lightingOf(posts[1]);
  const rows3 = lightingOf(posts[2]);

  assert.equal(rows1.length, 1);
  assert.equal(rows1[0].kind, "dimmer");
  assert.equal(rows1[0].missing, false);
  assert.equal(rows1[0].keyCode, "30135.B");
  assert.equal(EPEstimate.separateLighting(rows1).length, 0, "под ведущий диммер дополнительный механизм НЕ подбирается");
  assert.equal(EPEstimate.lightingCounts(rows1).need, 0, "lightingCounts.need у поста с диммером = 0");
  assert.equal(EPEstimate.postPrice(cat.postCost(posts[0]), rows1), cat.postCost(posts[0]), "цена поста 1 не раздута дублем");

  /* Пост 2 и Пост 3 автоматически получают звонковую кнопку 30008, а НЕ переключатель 30004 и НЕ инвертор 30012. */
  assert.equal(rows2.length, 1);
  assert.equal(rows2[0].missing, false);
  assert.equal(rows2[0].roleLabel, "Кнопка");
  assert.equal(rows2[0].code, "30008", "Пост 2 должен получить звонковую кнопку 30008");

  assert.equal(rows3.length, 1);
  assert.equal(rows3[0].missing, false);
  assert.equal(rows3[0].roleLabel, "Кнопка");
  assert.equal(rows3[0].code, "30008", "Пост 3 должен получить звонковую кнопку 30008");

  assert.equal(light.plan.missingTotal, 0, "в плане нет пробелов");
  assert.equal(light.plan.totals.button, 2);
  assert.equal(light.plan.totals.changeover, 0);
  assert.equal(light.plan.totals.inverter, 0);

  /* Проверяем смету EPEstimate.build: ровно 1 диммер 30135.B, 2 клавиши 31000.B, 2 кнопки 30008. */
  const est = EPEstimate.build({
    posts, devices: [], settings: cat.settings,
    product: cat.product,
    frameProduct: cat.frameProduct,
    postComposition: cat.postComposition,
    postCost: cat.postCost,
    lightingOf
  });
  const qtyByCode = code => est.groups.reduce((sum, g) => {
    const inGroup = (g.items || [])
      .filter(it => String(it.code || "").trim().toUpperCase() === code.toUpperCase())
      .reduce((s, it) => s + (Number(it.count) || 1), 0);
    return sum + inGroup * (Number(g.count) || 1);
  }, 0);

  assert.equal(qtyByCode(frame.code), 3, `в смете должно быть ровно 3 реальные накладки ${frame.code}`);
  assert.equal(est.groups.some(g => /Накладка не найдена/i.test(String(g.title || ""))), false,
    "в смете не должно быть заглушек «Накладка не найдена»");
  assert.equal(qtyByCode("30135.B"), 1, "в смете ровно 1 ведущий диммер 30135.B (не задублирован)");
  assert.equal(qtyByCode("31000.B"), 2, "в смете ровно 2 клавиши 31000.B");
  assert.equal(qtyByCode("30008"), 2, "в смете ровно 2 звонковые кнопки 30008");
  assert.equal(qtyByCode("30004"), 0, "переключатели 30004 НЕ попадают в смету");
  assert.equal(qtyByCode("30012"), 0, "инвертор 30012 НЕ попадает в смету");

  /* Проверяем печатный блок EPLightingPlan.buildHtml: правая колонка показывает диммер и 2 кнопки. */
  const blockHtml = LP.buildHtml(light.plan);
  assert.match(blockHtml, /Диммер — 1, Кнопка — 2/, "в блоке групп света должно быть «Диммер — 1, Кнопка — 2»");

  /* Проверяем межэтажные связи EPFloorDocs.interFloorLinks + interFloorLinksHtml. */
  const links = EPFloorDocs.interFloorLinks(posts, rooms, floors, lightingOf, { lighting: LG });
  assert.equal(links.length, 1);
  assert.equal(links[0].cross, "Л1");
  assert.equal(links[0].places.length, 3);
  assert.equal(links[0].places[0].roleLabel, "Диммер");
  assert.equal(links[0].places[0].code, "30135.B");
  assert.equal(links[0].places[1].roleLabel, "Кнопка");
  assert.equal(links[0].places[1].code, "30008");
  assert.equal(links[0].places[2].roleLabel, "Кнопка");
  assert.equal(links[0].places[2].code, "30008");

  const html = EPFloorDocs.interFloorLinksHtml(links, { showArticles: true });
  assert.match(html, /Пост № 1: Диммер \[30135\.B\]/);
  assert.match(html, /Пост № 2: Кнопка \[30008\]/);
  assert.match(html, /Пост № 3: Кнопка \[30008\]/);
});

/* ---------- 3. Диммер в схеме «Реле» (relay) ---------- */

test("3. Диммер в схеме «Реле»: импульсное реле на группу с диммером НЕ начисляется (relayTotal === 0)", () => {
  const dimmer = cat.byCode("30135.B");
  const key = cat.byCode("31000.B");
  const frame = cat.product(203100);
  const posts = [
    { id: "p-1", roomId: "r-1", number: 1, frameId: frame.id, wallType: "solid",
      mechanismIds: [dimmer.id], keyGroups: ["Гостиная"], keyCrossNumbers: ["Д1"], keyMechanisms: [] },
    { id: "p-2", roomId: "r-1", number: 2, frameId: frame.id, wallType: "solid",
      mechanismIds: [key.id], keyGroups: ["Гостиная"], keyCrossNumbers: ["Д1"], keyMechanisms: [] }
  ];

  const light = cat.calcLighting(posts, "relay");
  assert.equal(light.plan.relayTotal, 0, "на группу с ведущим диммером импульсное реле НЕ начисляется");
  assert.equal(light.plan.relays.length, 0);
  assert.equal(light.plan.missingTotal, 0);
  assert.equal(light.plan.totals.button, 1, "второе место получает звонковую кнопку");
});

/* ---------- 4. Одиночный диммер без группы/проходной и с одиночной проходной ---------- */

test("4. Одиночный диммер (без проходной и с одиночной проходной): нет пробелов и нет доп. механизма", () => {
  const dimmer = cat.byCode("30135.B");
  const frame = cat.product(203100);
  const posts = [
    { id: "p-solo", roomId: "r-1", number: 1, frameId: frame.id, wallType: "solid",
      mechanismIds: [dimmer.id], keyGroups: [""], keyCrossNumbers: [""], keyMechanisms: [] },
    { id: "p-solo-cross", roomId: "r-1", number: 2, frameId: frame.id, wallType: "solid",
      mechanismIds: [dimmer.id], keyGroups: ["Свет"], keyCrossNumbers: ["99"], keyMechanisms: [] }
  ];

  const light = cat.calcLighting(posts, "classic");
  const lightingOf = cat.lightingOf(light);

  assert.equal(light.plan.missingTotal, 0, "одиночный диммер не даёт пробелов и CROSS_LONELY");
  assert.equal(light.plan.gaps.length, 0);
  assert.equal(EPEstimate.separateLighting(lightingOf(posts[0])).length, 0);
  assert.equal(EPEstimate.separateLighting(lightingOf(posts[1])).length, 0);

  const soloHtml = LP.buildHtml(light.plan);
  assert.match(soloHtml, /Диммер — 1/, "для одиночного диммера в блоке групп света выводится «Диммер — 1»");
  assert.doesNotMatch(soloHtml, />—</, "для одиночного диммера не должно выводиться пустое тире «—»");
});

/* ---------- 5. Ручной выбор «Звонковая кнопка» (button) в классической схеме ---------- */

test("5. Ручной выбор «Звонковая кнопка» (button) в классической схеме работает без диммера и главнее расчёта", () => {
  assert.equal(LG.roleOverrideOf({ roleOverride: "button" }), LG.ROLES.BUTTON);
  assert.equal(LG.roleOverrideOf({ roleOverride: "BUTTON" }), LG.ROLES.BUTTON);

  const key = cat.byCode("31000.B");
  const frame = cat.product(203100);
  /* 3 места в классической схеме без диммера: по расчёту были бы 2 переключателя + инвертор.
     На 2-м месте человек руками выбрал «Звонковая кнопка» ("button") — ручной выбор главнее расчёта! */
  const posts = [
    { id: "p-1", roomId: "r-1", number: 1, frameId: frame.id, wallType: "solid",
      mechanismIds: [key.id], keyGroups: ["Коридор"], keyCrossNumbers: ["К1"], keyMechanisms: [""] },
    { id: "p-2", roomId: "r-1", number: 2, frameId: frame.id, wallType: "solid",
      mechanismIds: [key.id], keyGroups: ["Коридор"], keyCrossNumbers: ["К1"], keyMechanisms: ["button"] },
    { id: "p-3", roomId: "r-1", number: 3, frameId: frame.id, wallType: "solid",
      mechanismIds: [key.id], keyGroups: ["Коридор"], keyCrossNumbers: ["К1"], keyMechanisms: [""] }
  ];

  const light = cat.calcLighting(posts, "classic");
  const lightingOf = cat.lightingOf(light);
  const row2 = lightingOf(posts[1])[0];

  assert.equal(row2.missing, false);
  assert.equal(row2.roleLabel, "Кнопка");
  assert.equal(row2.code, "30008", "ручной выбор 'button' в классической схеме даёт звонковую кнопку 30008");

  /* И при 1 месте (одиночная клавиша) ручной выбор 'button' тоже даёт 30008 вместо выключателя 30000. */
  const soloPost = [
    { id: "p-solo", roomId: "r-1", number: 1, frameId: frame.id, wallType: "solid",
      mechanismIds: [key.id], keyGroups: ["Звонок"], keyCrossNumbers: [""], keyMechanisms: ["button"] }
  ];
  const soloLight = cat.calcLighting(soloPost, "classic");
  const soloRow = cat.lightingOf(soloLight)(soloPost[0])[0];
  assert.equal(soloRow.missing, false);
  assert.equal(soloRow.roleLabel, "Кнопка");
  assert.equal(soloRow.code, "30008");
});

/* ---------- 6. Поэтажная фильтрация реле в схеме «Реле» с одноимёнными комнатами ---------- */

test("6. EPFloorDocs.filterLighting в схеме relay с одноимёнными комнатами: реле обычной группы не привязывается к диммеру", () => {
  const dimmer = cat.byCode("30135.B");
  const key = cat.byCode("31000.B");
  const frame = cat.products.find(p => p.kind === "frame" && (p.series || []).includes("Linea") && p.modules === 2)
    || cat.product(203100);
  const rooms = [
    { id: "r-f1", floorId: "floor-1", name: "Спальня" },
    { id: "r-f2", floorId: "floor-2", name: "Спальня" }
  ];
  const posts = [
    { id: "p-f1", floorId: "floor-1", roomId: "r-f1", number: 1, frameId: frame.id, wallType: "solid",
      mechanismIds: [dimmer.id], keyGroups: ["Свет"], keyCrossNumbers: [""], keyMechanisms: [] },
    { id: "p-f2", floorId: "floor-2", roomId: "r-f2", number: 2, frameId: frame.id, wallType: "solid",
      mechanismIds: [key.id], keyGroups: ["Свет"], keyCrossNumbers: [""], keyMechanisms: [] }
  ];

  const light = cat.calcLighting(posts, "relay", rooms);
  assert.equal(light.plan.relayTotal, 1, "в общем плане ровно 1 реле (только на обычную группу Этажа 2)");

  const floor1Light = EPFloorDocs.filterLighting(light, [posts[0]], [rooms[0]]);
  const floor2Light = EPFloorDocs.filterLighting(light, [posts[1]], [rooms[1]]);

  assert.equal(floor1Light.plan.relayTotal, 0, "Этаж 1 с диммером должен получить relayTotal === 0");
  assert.equal(floor1Light.plan.relays.length, 0);
  assert.equal(floor2Light.plan.relayTotal, 1, "Этаж 2 с обычной клавишей должен получить relayTotal === 1");
  assert.equal(floor2Light.plan.relays.length, 1);
});

/* ---------- 7. Конфликт нескольких ведущих диммеров в одной группе света ---------- */

test("7. Два ведущих 30135.B + клавиша 31000.B с общим № x: изделия и цена сохраняются, есть предупреждение DIMMER_MULTIPLE", () => {
  const dimmer = cat.byCode("30135.B");
  const key = cat.byCode("31000.B");
  const btn = cat.byCode("30008");
  const frame = cat.products.find(p => p.kind === "frame" && (p.series || []).includes("Linea") && p.modules === 2)
    || cat.product(203100);
  assert.ok(dimmer && key && btn && frame);

  const posts = [
    { id: "p-1", roomId: "r-1", number: 1, frameId: frame.id, wallType: "solid",
      mechanismIds: [dimmer.id], keyGroups: ["Зал"], keyCrossNumbers: ["x"], keyMechanisms: [] },
    { id: "p-2", roomId: "r-1", number: 2, frameId: frame.id, wallType: "solid",
      mechanismIds: [dimmer.id], keyGroups: ["Зал"], keyCrossNumbers: ["x"], keyMechanisms: [] },
    { id: "p-3", roomId: "r-1", number: 3, frameId: frame.id, wallType: "solid",
      mechanismIds: [key.id], keyGroups: ["Зал"], keyCrossNumbers: ["x"], keyMechanisms: [] }
  ];

  const light = cat.calcLighting(posts, "classic");
  const lightingOf = cat.lightingOf(light);

  /* Явно размещённые изделия и кнопка сохраняются, реле не начисляется. */
  assert.equal(lightingOf(posts[0])[0].kind, "dimmer");
  assert.equal(lightingOf(posts[0])[0].missing, false);
  assert.equal(lightingOf(posts[1])[0].kind, "dimmer");
  assert.equal(lightingOf(posts[1])[0].missing, false);
  assert.equal(lightingOf(posts[2])[0].code, "30008");
  assert.equal(lightingOf(posts[2])[0].missing, false);
  assert.equal(light.plan.relayTotal, 0, "импульсное реле не начисляется");

  /* В gaps есть предупреждение конфликта нескольких ведущих диммеров. */
  const multiGap = light.plan.gaps.find(g => g.kind === LG.GAPS.DIMMER_MULTIPLE);
  assert.ok(multiGap, "должно быть предупреждение DIMMER_MULTIPLE");
  assert.equal(multiGap.places.length, 2, "в предупреждении отмечены оба ведущих диммера");
  assert.equal(LG.isProjectGap(LG.GAPS.DIMMER_MULTIPLE), true, "это конфликт проекта, а не пробел поставки");

  /* Смета: оба диммера + клавиша + кнопка 30008, без удвоения механизмов за диммерами. */
  const est = EPEstimate.build({
    posts, devices: [], settings: cat.settings,
    product: cat.product, frameProduct: cat.frameProduct,
    postComposition: cat.postComposition, postCost: cat.postCost,
    lightingOf
  });
  const countCode = c => est.groups.reduce((s, g) => s + g.items.filter(it => it.code === c).reduce((a, it) => a + it.count * g.count, 0), 0);
  assert.equal(countCode("30135.B"), 2, "в смете ровно два явно размещённых диммера");
  assert.equal(countCode("30008"), 1, "в смете ровно одна кнопка 30008 за клавишей");

  /* Блок «Группы света» (КП / лист монтажника / экран) печатает предупреждение. */
  const html = LP.buildHtml(light.plan, { moneyShown: n => `${Number(n).toFixed(2)} €` });
  assert.match(html, /несколько диммеров/i, "в документе напечатано предупреждение о нескольких диммерах");

  /* Контроль: для ОДНОГО ведущего диммера предупреждения DIMMER_MULTIPLE нет. */
  const singleLight = cat.calcLighting([posts[0], posts[2]], "classic");
  assert.ok(!singleLight.plan.gaps.some(g => g.kind === LG.GAPS.DIMMER_MULTIPLE), "для одного ведущего конфликта нет");
});

test("8. Поэтажный отбор при DIMMER_MULTIPLE: 1 ведущий+кнопка, только кнопка, посторонний этаж с тем же именем, снятие конфликта", () => {
  const dimmer = cat.byCode("30135.B");
  const key = cat.byCode("31000.B");
  const frame = cat.products.find(p => p.kind === "frame" && (p.series || []).includes("Linea") && p.modules === 2)
    || cat.product(203100);
  const rooms = [
    { id: "r1", floorId: "f1", name: "Этаж 1" },
    { id: "r2", floorId: "f2", name: "Этаж 2" },
    { id: "r3", floorId: "f3", name: "Этаж 3" },
    { id: "r4", floorId: "f4", name: "Этаж 4" }
  ];
  const posts = [
    { id: "p1", floorId: "f1", roomId: "r1", number: 1, frameId: frame.id, wallType: "solid",
      mechanismIds: [dimmer.id], keyGroups: ["Зал"], keyCrossNumbers: ["x"], keyMechanisms: [] },
    { id: "p2", floorId: "f2", roomId: "r2", number: 2, frameId: frame.id, wallType: "solid",
      mechanismIds: [dimmer.id], keyGroups: ["Зал"], keyCrossNumbers: ["x"], keyMechanisms: [] },
    { id: "p3", floorId: "f3", roomId: "r3", number: 3, frameId: frame.id, wallType: "solid",
      mechanismIds: [key.id], keyGroups: ["Зал"], keyCrossNumbers: ["x"], keyMechanisms: [] },
    { id: "p4", floorId: "f4", roomId: "r4", number: 4, frameId: frame.id, wallType: "solid",
      mechanismIds: [key.id], keyGroups: ["Зал"], keyCrossNumbers: ["y"], keyMechanisms: [] }
  ];

  const full = cat.calcLighting(posts, "classic", rooms);
  assert.ok(full.plan.gaps.some(g => g.kind === LG.GAPS.DIMMER_MULTIPLE));

  /* 8а. Один ведущий + кнопка (Этажи 1 и 3) */
  const f13 = EPFloorDocs.filterLighting(full, [posts[0], posts[2]], [rooms[0], rooms[2]]);
  const g13 = f13.plan.gaps.find(g => g.kind === LG.GAPS.DIMMER_MULTIPLE);
  assert.ok(g13, "на Этажах 1 и 3 предупреждение DIMMER_MULTIPLE сохраняется");
  assert.equal(g13.places.length, 1, "в выборке ровно 1 ведущий диммер (кнопка не считается ведущим)");
  assert.equal(f13.plan.places.find(p => p.postNumber === 3).code, "30008");

  /* 8б. Только кнопка (Этаж 3) */
  const f3 = EPFloorDocs.filterLighting(full, [posts[2]], [rooms[2]]);
  const g3 = f3.plan.gaps.find(g => g.kind === LG.GAPS.DIMMER_MULTIPLE);
  assert.ok(g3, "на Этаже 3 (только кнопка) предупреждение DIMMER_MULTIPLE сохраняется");
  assert.deepEqual(g3.places, [], "на этаже без диммеров список ведущих пуст, кнопка не подставлена как ведущий");
  assert.match(g3.text, /ведущих диммеров — 2/i);
  assert.equal(f3.plan.places[0].code, "30008");
  const html3 = LP.buildHtml(f3.plan);
  assert.match(html3, /несколько диммеров/i, "в блоке «Группы света» Этажа 3 предупреждение видно");

  /* 8в. Оба ведущих без кнопки (Этажи 1 и 2) */
  const f12 = EPFloorDocs.filterLighting(full, [posts[0], posts[1]], [rooms[0], rooms[1]]);
  const g12 = f12.plan.gaps.find(g => g.kind === LG.GAPS.DIMMER_MULTIPLE);
  assert.ok(g12 && g12.places.length === 2, "на Этажах 1 и 2 отмечены оба ведущих диммера");

  /* 8г. Посторонний этаж с тем же именем «Зал», но другим № проходной (Этаж 4) */
  const f4 = EPFloorDocs.filterLighting(full, [posts[3]], [rooms[3]]);
  assert.ok(!f4.plan.gaps.some(g => g.kind === LG.GAPS.DIMMER_MULTIPLE), "на постороннем этаже чужого предупреждения нет");

  /* 8д. Снятие конфликта: убрали второй ведущий диммер → предупреждение исчезло и в полном плане, и на Этаже 3 */
  const resolved = cat.calcLighting([posts[0], posts[2], posts[3]], "classic", rooms);
  assert.ok(!resolved.plan.gaps.some(g => g.kind === LG.GAPS.DIMMER_MULTIPLE));
  const f3Resolved = EPFloorDocs.filterLighting(resolved, [posts[2]], [rooms[2]]);
  assert.ok(!f3Resolved.plan.gaps.some(g => g.kind === LG.GAPS.DIMMER_MULTIPLE));
});

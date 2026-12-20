/* Блок 5.2: Сводная спецификация по коллекциям — проверка на реальном каталоге VIMAR,
   инвариантов наименований/единиц/упаковок/денег и проводки через docs.js. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const stand = require("./helpers/appStand.js");

const EPCatalog = require("../js/catalog.js");
const EPSupplierByCollection = require("../js/supplierByCollection.js");
const EPSupplierSpec = require("../js/supplierSpec.js");
const EPPackRound = require("../js/packRound.js");
const EPPackTopUp = require("../js/packTopUp.js");
const EPOfferOptions = require("../js/offerOptions.js");

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));

const PRODUCTS = (() => {
  const box = {};
  ["../js/catalog-vimar.js", "../js/catalog-vimar-attrs.js"].forEach(f =>
    new Function("window", "\"use strict\";" + fs.readFileSync(path.join(__dirname, f), "utf8"))(box));
  const packs = (box.EP_VIMAR_ATTRS && box.EP_VIMAR_ATTRS.packs) || {};
  return (box.EP_VIMAR_CATALOG.products || []).map(p =>
    packs[p.code] != null ? Object.assign({}, p, { packQty: packs[p.code] }) : p);
})();
const byCode = new Map(PRODUCTS.map(p => [String(p.code).toUpperCase(), p]));
const prod = code => {
  const p = byCode.get(String(code).toUpperCase());
  assert.ok(p, `В реальном каталоге должен быть артикул ${code}`);
  return p;
};

test("5.2: классификация серий реального каталога VIMAR — Eikon подсерии сворачиваются в Eikon, универсальные — в общие", () => {
  assert.equal(EPSupplierByCollection.collectionOf(["Eikon"]).label, "Eikon");
  assert.equal(EPSupplierByCollection.collectionOf(["Eikon Evo"]).label, "Eikon");
  assert.equal(EPSupplierByCollection.collectionOf(["Eikon Exe"]).label, "Eikon");
  assert.equal(EPSupplierByCollection.collectionOf(["Eikon Vintage"]).label, "Eikon");
  assert.equal(EPSupplierByCollection.collectionOf(["Eikon Flat"]).label, "Eikon");
  assert.equal(EPSupplierByCollection.collectionOf(["Flat"]).label, "Eikon");
  assert.equal(EPSupplierByCollection.collectionOf(["Tondo"]).label, "Eikon");
  assert.equal(EPSupplierByCollection.collectionOf(["Eikon", "Eikon Evo"]).label, "Eikon");

  assert.equal(EPSupplierByCollection.collectionOf(["Linea"]).label, "Linea");
  assert.equal(EPSupplierByCollection.collectionOf(["Arke"]).label, "Arke");
  assert.equal(EPSupplierByCollection.collectionOf(["Plana"]).label, "Plana");

  assert.equal(EPSupplierByCollection.collectionOf([]).universal, true);
  assert.equal(EPSupplierByCollection.collectionOf(null).universal, true);
  assert.equal(EPSupplierByCollection.collectionOf(["Linea", "Eikon"]).universal, true);

  // Проверим на ВСЕХ товарах каталога: ни один товар не падает и получает ровно 1 корзину
  for (const p of PRODUCTS) {
    const col = EPSupplierByCollection.collectionOf(EPCatalog.productSeries(p));
    assert.ok(col && col.key && col.label);
  }
  // Реальные примеры из каталога
  assert.equal(EPSupplierByCollection.collectionOf(EPCatalog.productSeries(prod("30642.00"))).label, "Linea");
  assert.equal(EPSupplierByCollection.collectionOf(EPCatalog.productSeries(prod("31000.B"))).label, "Linea");
  assert.equal(EPSupplierByCollection.collectionOf(EPCatalog.productSeries(prod("22004.01"))).label, "Eikon");
  assert.equal(EPSupplierByCollection.collectionOf(EPCatalog.productSeries(prod("V71303"))).universal, true);
});

test("5.2: инварианты наименований, количеств, packMultiple и денежной суммы при группировке по коллекциям", () => {
  const pLineaFrame = prod("30642.00");
  const pLineaKey = prod("31000.B");
  const pLineaMech = prod("30000");
  const pEikonVintage = prod("22004.01");
  const pEikonEvo = PRODUCTS.find(p => EPCatalog.productSeries(p).includes("Eikon Evo") && p.kind === "frame");
  const pArkeFrame = PRODUCTS.find(p => EPCatalog.productSeries(p).includes("Arke") && p.kind === "frame");
  const pBox = prod("V71303");
  assert.ok(pEikonEvo && pArkeFrame);

  const toItem = p => ({
    code: p.code, name: p.name, unit: p.unit,
    kind: EPSupplierSpec.kindFromCatalog(p.kind),
    series: EPCatalog.productSeries(p)
  });

  const spec = {
    posts: [
      {
        frame: toItem(pLineaFrame),
        mechanisms: [toItem(pLineaKey), toItem(pLineaKey), toItem(pLineaMech)],
        support: null, supportCount: 0, supportNotRequired: true,
        box: toItem(pBox), boxCount: 1
      },
      {
        frame: toItem(pLineaFrame), // повтор той же накладки — должен свернуться в 1 строку!
        mechanisms: [toItem(pLineaKey)],
        support: null, supportCount: 0, supportNotRequired: true,
        box: toItem(pBox), boxCount: 2
      },
      {
        frame: toItem(pEikonEvo),
        mechanisms: [toItem(pEikonVintage)],
        support: null, supportCount: 0, supportNotRequired: true,
        box: toItem(pBox), boxCount: 1
      },
      {
        frame: toItem(pArkeFrame),
        mechanisms: [{ code: "", name: "Механизм группы «Холл» не подобран", kind: "mechanism", series: [] }],
        support: null, supportCount: 0, supportNotRequired: true,
        box: toItem(pBox), boxCount: 1
      }
    ],
    extras: [{ code: "", name: "Импульсное реле — артикул не определён", count: 2, kind: "other", series: [] }]
  };

  const flat = EPSupplierSpec.collect(spec);
  const packs = EPPackTopUp.buildPackMap(PRODUCTS);
  const priceOf = r => {
    if (!r.code) return 0;
    const p = byCode.get(String(r.code).toUpperCase());
    return p && isFinite(p.price) ? p.price : 0;
  };

  // 1) Фактические количества (без округления)
  const groupsFact = EPSupplierByCollection.groupRows(flat.rows);
  const invFact = EPSupplierByCollection.verifyInvariants(flat, groupsFact);
  assert.equal(invFact.ok, true, "инварианты наименований и штук (факт) совпадают");
  assert.deepEqual(
    groupsFact.map(g => g.label),
    ["Arke", "Eikon", "Linea", EPSupplierByCollection.UNIVERSAL_LABEL],
    "коллекции по алфавиту, универсальные — в конце"
  );
  // Проверка денежной суммы факт
  const flatMoney = flat.rows.reduce((s, r) => s + priceOf(r) * r.count, 0);
  const grpMoney = groupsFact.reduce((s, g) => s + g.rows.reduce((gs, r) => gs + priceOf(r) * r.count, 0), 0);
  assert.ok(Math.abs(flatMoney - grpMoney) < 1e-6 && flatMoney > 0, "денежная сумма по коллекциям равна плоской");

  // 2) Округление до упаковок (packMultiple)
  const shownPack = r => {
    if (!r.code) return r.count;
    const pack = packs[String(r.code).replace(/\s+/g, "").toUpperCase()];
    return EPPackRound.packRound(r.count, pack);
  };
  const groupsPack = EPSupplierByCollection.groupRows(flat.rows, shownPack);
  const invPack = EPSupplierByCollection.verifyInvariants(flat, groupsPack, shownPack);
  assert.equal(invPack.ok, true, "инварианты наименований и штук (packMultiple) совпадают");
  const flatPackMoney = flat.rows.reduce((s, r) => s + priceOf(r) * shownPack(r), 0);
  const grpPackMoney = groupsPack.reduce((s, g) => s + g.rows.reduce((gs, r) => gs + priceOf(r) * shownPack(r), 0), 0);
  assert.ok(Math.abs(flatPackMoney - grpPackMoney) < 1e-6 && flatPackMoney >= flatMoney,
    "денежная сумма с packMultiple идентична плоскому своду");

  // 3) HTML с groupByCollection=true против false
  const htmlFlat = EPSupplierSpec.buildHtml(spec, { esc, packs, packMultiple: true, groupByCollection: false });
  const htmlCol = EPSupplierSpec.buildHtml(spec, { esc, packs, packMultiple: true, groupByCollection: true });

  assert.ok(!htmlFlat.includes("supplier-collection-row"), "плоский свод без заголовков коллекций");
  assert.ok(htmlCol.includes("Коллекция: Arke"), "есть заголовок Arke");
  assert.ok(htmlCol.includes("Коллекция: Eikon"), "есть заголовок Eikon");
  assert.ok(htmlCol.includes("Коллекция: Linea"), "есть заголовок Linea");
  assert.ok(htmlCol.includes(EPSupplierByCollection.UNIVERSAL_LABEL), "есть блок универсальных в конце");

  // Порядок заголовков в HTML: Arke < Eikon < Linea < Универсальные
  const iArke = htmlCol.indexOf("Коллекция: Arke");
  const iEikon = htmlCol.indexOf("Коллекция: Eikon");
  const iLinea = htmlCol.indexOf("Коллекция: Linea");
  const iUniv = htmlCol.indexOf(EPSupplierByCollection.UNIVERSAL_LABEL);
  assert.ok(iArke < iEikon && iEikon < iLinea && iLinea < iUniv, "порядок коллекций в HTML соблюдён");

  // Итоговая строка «Всего наименований» и «Общее количество» совпадают до цифры!
  const totalsRe = /Всего наименований:<\/b> (\d+)[\s\S]*?Общее количество:<\/b> (\d+) шт\./;
  const mFlat = htmlFlat.match(totalsRe);
  const mCol = htmlCol.match(totalsRe);
  assert.ok(mFlat && mCol);
  assert.deepEqual([mCol[1], mCol[2]], [mFlat[1], mFlat[2]], "итоги в подвале идентичны (наименования и штуки)");

  // Подытоги в заголовках коллекций «(N наим. · M шт.)» при packMultiple=true обязаны складываться
  // в округлённое «Общее количество» из подвала (а не в неокруглённый факт)!
  const colMetaRe = /supplier-collection-row[\s\S]*?\((\d+) наим\. · (\d+) шт\.\)/g;
  let sumColNames = 0, sumColUnits = 0, cm;
  while ((cm = colMetaRe.exec(htmlCol))) {
    sumColNames += Number(cm[1]);
    sumColUnits += Number(cm[2]);
  }
  assert.equal(sumColNames, Number(mCol[1]), "сумма наименований в шапках коллекций == итогу в подвале");
  assert.equal(sumColUnits, Number(mCol[2]), "сумма штук в шапках коллекций (с packMultiple) == итогу в подвале");
  assert.ok(sumColUnits > flat.totalUnits, "в тестовом наборе округление packMultiple реально увеличило штуки");

  // Количество строк артикулов по каждому коду в HTML совпадает (каждый артикул ровно 1 раз)
  const extractCounts = html => {
    const out = {};
    const re = /monospace">([^<]+)<\/span>[\s\S]*?width:64px">(\d+)</g;
    let m;
    while ((m = re.exec(html))) {
      assert.equal(out[m[1]], undefined, `артикул ${m[1]} не должен дублироваться между коллекциями`);
      out[m[1]] = Number(m[2]);
    }
    return out;
  };
  assert.deepEqual(extractCounts(htmlCol), extractCounts(htmlFlat),
    "каждый артикул в HTML с коллекциями имеет ровно то же количество, что в плоском своде");
});

test("5.2: экранирование XSS в имени коллекции и корректный colspan при showArticles=false", () => {
  const spec = {
    posts: [],
    extras: [
      { code: "A1", name: "Рамка", kind: "frame", count: 2, series: ["<img src=x onerror=alert(1)>"] }
    ]
  };
  const html = EPSupplierSpec.buildHtml(spec, { esc, showArticles: false, groupByCollection: true });
  assert.ok(!html.includes("<img src=x"), "XSS в названии коллекции экранирован");
  assert.ok(html.includes("&lt;img src=x"), "экранированное имя присутствует");
  assert.match(html, /supplier-collection-row[^>]*><td colspan="4"/, "colspan=4 при скрытых артикулах без packMultiple");
});

test("5.2: проводка supplierSpecData + supplierSpecHtml в js/docs.js пробрасывает series и уважает EPPrefs", () => {
  const pFrame = prod("30642.00");
  const pKey = prod("31000.B");
  const pBox = prod("V71303");
  const prefStore = { supplierSpecByCollection: true };
  const run = stand.run(["supplierSpecData", "supplierSpecHtml"], {
    Object, Array, Number, String, Map, Set,
    state: {
      products: [pFrame, pKey, pBox],
      posts: [{ id: "p1", mechanismIds: [pKey.id], frameId: pFrame.id }],
      devices: []
    },
    product: id => [pFrame, pKey, pBox].find(x => x.id === id) || null,
    postComposition: () => ({
      frameAvailability: { unset: false, frame: pFrame, displayName: pFrame.name },
      support: null, supportCount: 0, supportAssumed: false, supportNotRequired: true,
      box: pBox, boxFallback: null, boxCount: 1,
      backlight: { items: [], gaps: [] },
      sensors: { items: [], gaps: [] }
    }),
    lightingRowsFor: () => [],
    EPEstimate: { effectiveMechanismIds: ids => ids, separateLighting: () => [] },
    EPLightingGroups: { isSupplyGap: () => false },
    EPCatalog,
    EPSupplierSpec,
    EPOfferOptions,
    EPPackTopUp,
    EPPrefs: { get: (k, d) => (k in prefStore ? prefStore[k] : d) },
    esc
  });

  const htmlOn = run({}, null, { articles: true }, false, null);
  assert.ok(htmlOn.includes("Коллекция: Linea"), "при EPPrefs=true свод сгруппирован по Linea");
  assert.ok(htmlOn.includes(EPSupplierByCollection.UNIVERSAL_LABEL), "коробка V71303 попала в универсальные");

  prefStore.supplierSpecByCollection = false;
  const htmlOff = run({}, null, { articles: true }, false, null);
  assert.ok(!htmlOff.includes("supplier-collection-row"), "при EPPrefs=false свод плоский");
});

test("Проверка свода замечает замену строки и устаревшие итоги", () => {
  const rows=[{code:"V71303",count:3,series:[]},{code:"31000.B",count:4,series:["Linea"]}];
  const groups=EPSupplierByCollection.groupRows(rows);
  const check=()=>EPSupplierByCollection.verifyInvariants({rows},groups);
  const item=groups[0].rows[0];
  groups[0].rows[0]={...item,code:"WRONG"};
  assert.equal(check().ok,false);
  groups[0].rows[0]={...item,count:40};
  assert.equal(check().grpUnits,43);
  groups[0].rows[0]=item;
  groups[0].totalUnits++;
  groups[1].totalUnits--;
  assert.equal(check().ok,false);
});

test("Настройка группировки остаётся доступной при переполнении хранилища", () => {
  const ctx={window:{},localStorage:{getItem:()=> '{"supplierSpecByCollection":true}',setItem(){throw Error("QuotaExceededError")}}};
  require("node:vm").runInNewContext(fs.readFileSync(path.join(__dirname,"../js/prefs.js"),"utf8"),ctx);
  const prefs=ctx.window.EPPrefs;
  prefs.set("supplierSpecByCollection",false);
  assert.equal(prefs.get("supplierSpecByCollection",true),false);
  prefs.set("supplierSpecByCollection",true);
  assert.equal(prefs.get("supplierSpecByCollection",false),true);
});

test("КП: отказ чтения не затирает счётчики, выбор доходит до печати и сохраняется после восстановления", () => {
  let stored = JSON.stringify({offerCounters:{2026:42},supplierSpecByCollection:true});
  let blocked = true;
  const ctx = {window:{},localStorage:{
    getItem(){ if(blocked) throw Error("SecurityError"); return stored; },
    setItem(k,v){ stored=v; }
  }};
  require("node:vm").runInNewContext(fs.readFileSync(path.join(__dirname,"../js/prefs.js"),"utf8"),ctx);
  const EPPrefs=ctx.window.EPPrefs;
  const sheet={checked:true}, p=prod("31000.B");
  const set=stand.run("applyOfferOption",{ EPPrefs, $:()=>sheet });
  const print=stand.run(["supplierSpecData","supplierSpecHtml"],{
    state:{posts:[],devices:[{productId:p.id}],products:[p]}, product:()=>p,
    EPEstimate:{separateLighting:()=>[]}, EPCatalog, EPSupplierSpec, EPOfferOptions, EPPackTopUp, EPPrefs, esc
  });
  const grouped=()=>print({},null,{articles:true},false,null).includes("supplier-collection-row");
  assert.equal(grouped(),true);
  set({id:"offer-supplier-by-collection",checked:false});
  assert.equal(sheet.checked,false);
  assert.equal(grouped(),false);
  blocked=false;
  assert.equal(grouped(),false);
  set({id:"offer-supplier-by-collection",checked:true});
  assert.equal(grouped(),true);
  assert.equal(JSON.parse(stored).offerCounters[2026],42);
  set({id:"offer-supplier-by-collection",checked:false});
  assert.equal(JSON.parse(stored).supplierSpecByCollection,false);
});

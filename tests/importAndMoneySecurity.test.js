"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const XLSX = require("xlsx");
const EPAmountLimits = require("../js/amountLimits.js");
const EPEstimate = require("../js/estimate.js");
const EPRates = require("../js/rates.js");
const EPProjectCatalog = require("../js/projectCatalog.js");
const EPProjectValidate = require("../js/projectValidate.js");
const EPProjectFile = require("../js/projectFile.js");
const EPSupplierSpec = require("../js/supplierSpec.js");
const EPPriceSheet = require("../js/priceSheet.js");
const EPPriceTemplate = require("../js/priceTemplate.js");
const EPPriceCatalog = require("../js/priceCatalog.js");
const EPCatalogDiff = require("../js/catalogDiff.js");

test("SEC-018: EPEstimate и EPAmountLimits зажимают отрицательные и запредельные проценты", () => {
  assert.equal(EPAmountLimits.clamp("materialsPercent", -60), 0);
  assert.equal(EPAmountLimits.clamp("workPercent", 500), 200);
  assert.equal(EPAmountLimits.clamp("vatPercent", 500), 30);
  assert.equal(EPAmountLimits.clamp("rateSurchargePercent", -100), 0);

  const products = [{ id: 1, code: "M-1", name: "Механизм", kind: "mechanism", price: 100 }];
  const estNeg = EPEstimate.build({
    devices: [{ id: "d1", productId: 1 }],
    posts: [],
    product: id => products.find(p => p.id === id),
    settings: { materialsPercent: -60, workPercent: -60, discountPercent: 0, vatMode: "surcharge", vatPercent: 500 }
  });
  assert.equal(estNeg.materials, 0, "отрицательные материалы не уменьшают итог");
  assert.equal(estNeg.work, 0, "отрицательные работы не уменьшают итог");
  assert.equal(estNeg.vatPercent, 30, "ставка НДС зажата на 30%");
  assert.equal(estNeg.total, 130);

  const shown = EPEstimate.totalsShown(
    { ...estNeg, materialsPercent: -60, workPercent: -60, vatPercent: 500 },
    1,
    "EUR"
  );
  assert.equal(shown.materials, 0);
  assert.equal(shown.work, 0);
  assert.equal(shown.amount, 30);
  assert.equal(shown.total, 130);
});

test("SEC-018: EPRates.effectiveRate зажимает rateSurchargePercent в [0..100] и не обнуляет курс", () => {
  assert.equal(EPRates.effectiveRate({ eurRate: 90, rateSource: "ЦБ РФ", rateSurchargePercent: -100 }), 90);
  assert.equal(EPRates.effectiveRate({ eurRate: 90, rateSource: "ЦБ РФ", rateSurchargePercent: 150 }), 180);
  assert.equal(EPRates.effectiveRate({ eurRate: 92.5, rateSource: "вручную", rateSurchargePercent: 50 }), 92.5);
  assert.equal(EPRates.effectiveRate({ eurRate: -10, rateSource: "ЦБ РФ", rateSurchargePercent: 3 }), 0);
});

test("SEC-018: EPProjectCatalog.unpack отклоняет отрицательную цену, дубли id/code и дробный packQty", () => {
  const negPrice = EPProjectCatalog.pack([{ id: 1, code: "A1", name: "X", price: -50 }]);
  assert.throws(() => EPProjectCatalog.unpack(negPrice), /цена/);

  const dupId = EPProjectCatalog.pack([
    { id: 1, code: "A1", name: "X", price: 10 },
    { id: 1, code: "A2", name: "Y", price: 12 }
  ]);
  assert.throws(() => EPProjectCatalog.unpack(dupId), /Повтор/);

  const dupCode = EPProjectCatalog.pack([
    { id: 1, code: "a1", name: "X", price: 10 },
    { id: 2, code: "A1", name: "Y", price: 12 }
  ]);
  assert.throws(() => EPProjectCatalog.unpack(dupCode), /Повтор/);

  const badPack = EPProjectCatalog.pack([{ id: 1, code: "A1", name: "X", price: 10, packQty: 2.5 }]);
  assert.throws(() => EPProjectCatalog.unpack(badPack), /упаковк/);
});

test("SEC-018: EPSupplierSpec.collect отбрасывает extras с count <= 0, но сохраняет count == null как 1", () => {
  const spec = EPSupplierSpec.collect({
    posts: [],
    extras: [
      { kind: "mechanism", code: "A1", name: "Ноль", count: 0, price: 10 },
      { kind: "mechanism", code: "A2", name: "Минус", count: -3, price: 10 },
      { kind: "mechanism", code: "A3", name: "Старое одиночное", price: 8.21 }
    ]
  });
  assert.equal(spec.rows.length, 1);
  assert.equal(spec.rows[0].code, "A3");
  assert.equal(spec.rows[0].count, 1);
});

test("SEC-012: EPProjectValidate и EPProjectFile.parse отклоняют null-элементы, дубли этажей и битый catalogSnapshot до замены проекта", () => {
  const wrap = proj => JSON.stringify(EPProjectFile.build(proj, {}, []));

  assert.equal(EPProjectFile.parse(wrap({ posts: [null] })).ok, false);
  assert.equal(EPProjectFile.parse(wrap({ rooms: [{ id: "r1" }, { id: "r1" }] })).ok, false);
  assert.equal(EPProjectFile.parse(wrap({ floors: [{ id: "f1", box: { x: 0, y: 0, width: 0, height: 100 } }] })).ok, false);
  assert.equal(EPProjectFile.parse(wrap({
    catalogSnapshot: EPProjectCatalog.pack([{ id: 1, code: "A1", price: -1 }])
  })).ok, false);

  const valid = EPProjectFile.parse(wrap({
    posts: [{ id: "p1", x: 10, y: 20, mechanismIds: [1] }],
    rooms: [{ id: "r1", polygon: [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }] }],
    catalogSnapshot: EPProjectCatalog.pack([{ id: 1, code: "A1", price: 10, packQty: 2 }])
  }));
  assert.equal(valid.ok, true);
  assert.equal(EPProjectValidate.validateProject({ posts: [] }).ok, true);
});

test("SEC-013: формулы в числовых столбцах прайса отклоняются с указанием столбца, листа и строки Excel (даже с кэшем)", () => {
  const cols = EPPriceTemplate.COLUMNS.map(c => c.name);
  const rowOk = cols.map(name => {
    if (name === "Артикул") return "30004";
    if (name === "Наименование") return "Переключатель 1M";
    if (name === "Прайс розница РФ, Евро") return 12;
    if (name === "Кол-во в упаковке") return 10;
    if (name === "Количество модулей") return 1;
    if (name === "Коллекция") return "Linea";
    if (name === "Функциональная группа") return "Механизм";
    if (name === "Монтажный стандарт") return "Итальянский";
    if (name === "Цвет накладки") return "Белый";
    if (name === "Материал накладки") return "Технополимер";
    if (name === "Форма накладки") return "Классика";
    return "";
  });
  const ws = XLSX.utils.aoa_to_sheet([cols, rowOk]);
  const priceColIdx = cols.indexOf("Прайс розница РФ, Евро");
  const addr = XLSX.utils.encode_cell({ r: 1, c: priceColIdx });
  // Проставляем формулу 6+6 с сохранённым кэшем 12
  ws[addr] = { t: "n", v: 12, f: "6+6" };
  const wb = { SheetNames: ["VIMAR"], Sheets: { VIMAR: ws } };
  const chosen = EPPriceSheet.chooseSheet({
    names: wb.SheetNames,
    grid: nm => XLSX.utils.sheet_to_json(wb.Sheets[nm], { header: 1 }),
    ref: nm => wb.Sheets[nm]["!ref"],
    sheet: nm => wb.Sheets[nm]
  });
  assert.equal(chosen.formulas.has("1:" + priceColIdx), true);

  const res = EPPriceTemplate.check(chosen.grid, { startRow: chosen.startRow, formulas: chosen.formulas, sheetName: chosen.name });
  assert.equal(res.ok, false);
  const formulaErr = res.errors.find(e => e.key === "formula:Прайс розница РФ, Евро");
  assert.ok(formulaErr, "ошибка формулы цены присутствует");
  assert.deepEqual(formulaErr.rows, [2]);
  assert.match(formulaErr.message, /VIMAR/);
  assert.match(formulaErr.message, /формула/);

  const converted = EPPriceCatalog.convert(chosen.grid, { startRow: chosen.startRow, formulas: chosen.formulas, sheetName: chosen.name });
  assert.equal(converted.ok, false);

  // Без формулы (чистое число 12) тот же лист проходит без ошибок
  delete ws[addr].f;
  const chosenClean = EPPriceSheet.chooseSheet({
    names: wb.SheetNames,
    grid: nm => XLSX.utils.sheet_to_json(wb.Sheets[nm], { header: 1 }),
    ref: nm => wb.Sheets[nm]["!ref"],
    sheet: nm => wb.Sheets[nm]
  });
  const resClean = EPPriceTemplate.check(chosenClean.grid, { startRow: chosenClean.startRow, formulas: chosenClean.formulas, sheetName: chosenClean.name });
  assert.equal(resClean.ok, true);
});

test("SEC-020: EPCatalogDiff выявляет отличие исторического снимка цен от актуального каталога", () => {
  const snap = [
    { id: 1, code: "30642.40", price: 116.21, active: true },
    { id: 2, code: "30004", price: 10.0, active: true }
  ];
  const cur = [
    { id: 1, code: "30642.40", price: 16.21, active: true },
    { id: 2, code: "30004", price: 10.0, active: true }
  ];
  const diff = EPCatalogDiff.compare({ snapshotProducts: snap, currentProducts: cur, usedIds: new Set([1, 2]) });
  assert.equal(diff.active, true);
  assert.equal(diff.hasDiff, true);
  assert.equal(diff.usedChanged, 1);
  assert.match(diff.text, /отличаются у 1 поз/);

  const same = EPCatalogDiff.compare({ snapshotProducts: cur, currentProducts: cur.map(x => ({ ...x })), usedIds: new Set([1]) });
  assert.equal(same.hasDiff, false);
  assert.equal(same.text, "");
});

test("SEC-020 (край): projectLighting сбрасывает _lightCache при замене state.products той же длины, а collectUsedCatalogIds видит механизмы групп света", () => {
  const stand = require("./helpers/appStand.js");
  const vm = require("node:vm");
  const EPLightingByRoom = require("../js/lightingByRoom.js");
  const EPRoom = require("../js/room.js");
  const EPLightingGroups = require("../js/lightingGroups.js");
  const oldProducts = [{ id: 1, price: 10 }, { id: 2, price: 20 }];
  const newProducts = [{ id: 1, price: 10 }, { id: 2, price: 120 }];
  const state = {
    products: oldProducts,
    devices: [],
    posts: [{ id: "p1", frameId: 1, mechanismIds: [1] }],
    rooms: []
  };
  let calls = 0;
  const ctx = {
    state,
    EPLightingByRoom,
    EPRoom,
    EPLightingGroups,
    lightingScheme: () => "classic",
    lightingFor: () => {
      calls++;
      return { byPost: { p1: [{ missing: false, product: state.products[1], price: state.products[1].price }] } };
    },
    lightingRowsFor: (p, l) => (l && l.byPost && l.byPost[p.id]) || [],
    postComposition: () => ({})
  };
  vm.createContext(ctx);
  const api = vm.runInContext(
    "let _lightCache={sig:null,products:null,value:null};\n"
    + stand.functionSource("projectLighting") + "\n"
    + stand.functionSource("collectUsedCatalogIds")
    + "\n;({ projectLighting, collectUsedCatalogIds })",
    ctx
  );
  const first = api.projectLighting();
  assert.equal(calls, 1);
  assert.equal(first.byPost.p1[0].price, 20);
  // Повторный вызов на том же массиве берёт кэш
  api.projectLighting();
  assert.equal(calls, 1);
  // Замена каталога на массив ТОЙ ЖЕ длины обязана сбросить кэш
  state.products = newProducts;
  const second = api.projectLighting();
  assert.equal(calls, 2);
  assert.equal(second.byPost.p1[0].price, 120);
  // collectUsedCatalogIds включает механизм группы света (id=2)
  const used = api.collectUsedCatalogIds(second);
  assert.equal(used.has(2), true);
});

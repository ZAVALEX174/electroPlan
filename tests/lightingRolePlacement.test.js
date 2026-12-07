/* Распределение перекрёстной роли по просьбе Вадима, встреча 30.11,
   часть 1 04:19–06:09 и часть 2 23:01–23:34. Проверяем место, артикул
   и цену: одно только количество инверторов не обнаружит ошибочную перестановку. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const LG = require("../js/lightingGroups.js");

/* Артикулы и цены взяты из текущего каталога. У Flat инвертора нет. */
const mechanisms = [
  { id: 202973, code: "30004", price: 15.38, series: "Linea", width: 1, role: "changeover" },
  { id: 202974, code: "30004.2", price: 16.05, series: "Linea", width: 2, role: "changeover" },
  { id: 202977, code: "30012", price: 28.99, series: "Linea", width: 1, role: "inverter" },
  { id: 202978, code: "30012.2", price: 33.85, series: "Linea", width: 2, role: "inverter" },
  { id: 202044, code: "22104", price: 52.26, series: "Eikon Flat", width: 1, role: "changeover" }
];

function at(number, width = 1, extra = {}) {
  const series = extra.series || "Linea";
  return {
    postId: "post-" + number, postNumber: number, keyIndex: 0,
    keyId: series === "Linea" ? (width === 2 ? 203230 : 203245) : 90000 + number,
    key: { id: number, moduleSpan: width, series: [series] },
    keyVariant: "-" + width, crossNo: "Лестница", group: "",
    ...extra,
    series: [series]
  };
}

function run(places, options = {}) {
  const resolve = ({ role, series, source }) => {
    if (options.unavailable?.includes(source.id + ":" + role)) return null;
    return mechanisms.find(item => item.role === role && item.width === source.moduleSpan
      && series.includes(item.series)) || null;
  };
  return LG.plan({ scheme: options.scheme || "classic", places }, {
    findMechanism: resolve, probeMechanism: resolve
  });
}
const byPost = (plan, number) => plan.places.find(place => place.postNumber === number);
const codes = plan => plan.places.slice().sort((a, b) => a.postNumber - b.postNumber).map(place => place.code);
const sumCents = plan => plan.places.reduce((sum, place) => sum + Math.round((place.product?.price || 0) * 100), 0);

for (const wideAt of [1, 2]) {
  test("три места: широкая клавиша в посте " + wideAt + " получает 30012.2 и сохраняет номер места", () => {
    const places = [1, 2, 3].map(number => at(number, number === wideAt ? 2 : 1));
    const plan = run(places);
    const expected = wideAt === 1 ? ["30012.2", "30004", "30004"] : ["30004", "30012.2", "30004"];
    assert.deepEqual(codes(plan), expected);
    assert.equal(sumCents(plan), 6461, "33,85 + 15,38 + 15,38 = 64,61 евро");
    assert.equal(plan.groups[0].placeCount, 3);
    assert.equal(byPost(plan, wideAt).placeNo, wideAt, "адрес места не меняется вместе с ролью");
    assert.equal(plan.missingTotal, 0);
  });
}

test("четыре места: два широких поста получают два инвертора, порядок ввода состава не меняет", () => {
  const places = [at(1, 2), at(2, 1), at(3, 2), at(4, 1)];
  const permutations = [places, places.slice().reverse(), [places[2], places[0], places[3], places[1]]];
  for (const permutation of permutations) {
    const plan = run(permutation);
    assert.deepEqual(codes(plan), ["30012.2", "30004", "30012.2", "30004"]);
    assert.equal(sumCents(plan), 9846, "2 × 33,85 + 2 × 15,38 = 98,46 евро");
    assert.equal(plan.totals.inverter, 2);
    assert.equal(plan.totals.changeover, 2);
  }
});

test("равные клавиши сохраняют прежнее распределение по номерам постов", () => {
  const plan = run([at(3), at(1), at(2)]);
  assert.deepEqual(codes(plan), ["30004", "30004", "30012"]);
  assert.equal(sumCents(plan), 5975);
});

test("Flat без инвертора получает переключатель, подходящее место Linea получает инвертор", () => {
  const plan = run([at(1), at(2, 2), at(3, 1, { series: "Eikon Flat" })]);
  assert.deepEqual(codes(plan), ["30004", "30012.2", "22104"]);
  assert.equal(sumCents(plan), 10149, "15,38 + 33,85 + 52,26 = 101,49 евро");
  assert.equal(plan.missingTotal, 0);
});

test("совместимый узкий инвертор имеет приоритет перед широкой клавишей без подходящего инвертора", () => {
  const plan = run([at(1, 2), at(2), at(3)], { unavailable: ["1:inverter"] });
  assert.deepEqual(codes(plan), ["30004.2", "30004", "30012"]);
  assert.equal(sumCents(plan), 6042);
  assert.equal(plan.missingTotal, 0);
});

test("ручной переключатель на широкой клавише сохраняется, инвертор остаётся на автоматическом месте", () => {
  const plan = run([at(1, 2, { roleOverride: "changeover" }), at(2), at(3)]);
  assert.deepEqual(codes(plan), ["30004.2", "30004", "30012"]);
  assert.equal(byPost(plan, 1).role, "changeover");
  assert.equal(sumCents(plan), 6042);
});

test("если подходящего инвертора в группе нет, сохраняется конкретный пробел на его месте", () => {
  const places = [at(1), at(2), at(3)];
  const plan = run(places, { unavailable: ["1:inverter", "2:inverter", "3:inverter"] });
  assert.deepEqual(codes(plan), ["30004", "30004", null]);
  assert.equal(byPost(plan, 3).role, "inverter");
  assert.equal(byPost(plan, 3).missingReason, LG.GAPS.NOT_IN_SERIES);
  assert.equal(plan.missingTotal, 1);
  assert.equal(plan.totalsRequired.inverter, 1);
});

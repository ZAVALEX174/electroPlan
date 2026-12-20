/* Блок 7: фокус при редактировании личных скидок (З4) и связка onSpecDiscountChange. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const stand = require("./helpers/appStand.js");
const EPSpecFocus = require("../js/specFocus.js");

test("Блок 7 (З4): при слиянии строк 0 и 1 и Tab со строки 1 на строку 2 фокус попадает на новый индекс 1 (а не на несуществующий 2)", () => {
  const p1 = { id: "p1" }, p2 = { id: "p2" }, p3 = { id: "p3" };
  const oldGroups = [
    { members: [p1], discount: 10 },
    { members: [p2], discount: 5 },
    { members: [p3] }
  ];
  // После ввода 10% в строку 1: p1 и p2 слились в строку 0, а p3 переехал с индекса 2 на индекс 1
  const newGroups = [
    { members: [p1, p2], discount: 10 },
    { members: [p3] }
  ];
  assert.equal(EPSpecFocus.resolveNextRow(oldGroups, newGroups, 1, 2), 1,
    "фокус находит строку p3 по members на новом индексе 1");
});

test("Блок 7 (З4): при слиянии строк 0 и 1 и Tab вперёд со строки 0 на строку 1 фокус двигается на следующую строку после объединённой", () => {
  const p1 = { id: "p1" }, p2 = { id: "p2" }, p3 = { id: "p3" };
  const oldGroups = [
    { members: [p1], discount: 10 },
    { members: [p2], discount: 5 },
    { members: [p3] }
  ];
  // Ввели 5% в строку 0 и нажали Tab (переход к строке 1): 0 и 1 слились в строку 0, следующая — p3 (индекс 1)
  const newGroups = [
    { members: [p1, p2], discount: 5 },
    { members: [p3] }
  ];
  assert.equal(EPSpecFocus.resolveNextRow(oldGroups, newGroups, 0, 1), 1,
    "Tab вперёд переводит на p3 (индекс 1), а не застревает на объединённой строке 0");
});

test("Блок 7 (З4): если слились последние две строки (дальше строк нет), фокус остаётся на объединённой строке", () => {
  const p1 = { id: "p1" }, p2 = { id: "p2" };
  const oldGroups = [{ members: [p1], discount: 10 }, { members: [p2], discount: 5 }];
  const newGroups = [{ members: [p1, p2], discount: 5 }];
  assert.equal(EPSpecFocus.resolveNextRow(oldGroups, newGroups, 0, 1), 0);
});

test("Блок 7 (З4): Enter на той же строке сохраняет фокус на ней же, даже если индекс сдвинулся, и пропускает topUp", () => {
  const p1 = { id: "p1" }, p2 = { id: "p2" }, p3 = { id: "p3" };
  const oldGroups = [
    { members: [p1], discount: 10 },
    { members: [p2], discount: 5 },
    { members: [p3] }
  ];
  const newGroups = [
    { members: [p3] },
    { members: [p1, p2], discount: 10 },
    { members: [], topUp: true }
  ];
  assert.equal(EPSpecFocus.resolveNextRow(oldGroups, newGroups, 1, 1), 1);
  assert.equal(EPSpecFocus.resolveNextRow(oldGroups, newGroups, 2, 2), 0);
});

test("Блок 7 (З4): уход фокуса наружу из #specList (targetRow === null) не возвращает фокус насильно", () => {
  const p1 = { id: "p1" };
  assert.equal(EPSpecFocus.resolveNextRow([{ members: [p1] }], [{ members: [p1] }], 0, null), null);
});

test("Блок 7 (З4): проводка onSpecDiscountChange использует _pendingDiscTargetRow и EPSpecFocus", () => {
  const p1 = { id: "p1", discount: 10 }, p2 = { id: "p2", discount: 5 }, p3 = { id: "p3" };
  const focused = [];
  const ctx = {
    Number, String, Array, Set, isFinite,
    EPSpecFocus,
    _specGroups: [
      { members: [p1], discount: 10 },
      { members: [p2], discount: 5 },
      { members: [p3] }
    ],
    _pendingDiscTargetRow: "2", // имитация Chrome, где activeElement уже body, а focusout поймал target=2
    document: { activeElement: { tagName: "BODY" } },
    $: id => id === "specList" ? {
      querySelector: sel => ({ focus: () => focused.push(sel) })
    } : null,
    applyProjectSettings: () => {
      // Перерисовка слила p1 и p2 в строку 0; p3 стал строкой 1
      ctx._specGroups = [
        { members: [p1, p2], discount: 10 },
        { members: [p3] }
      ];
    }
  };
  const fn = stand.run(["applyItemDiscount", "onSpecDiscountChange"], ctx);
  fn({ validity: { badInput: false }, dataset: { discRow: "1" }, value: "10" });
  assert.equal(p2.discount, 10, "скидка записана");
  assert.deepEqual(focused, ['input[data-disc-row="1"]'], "фокус переведён на новый индекс 1 (строка p3)");
  assert.equal(ctx._pendingDiscTargetRow, null, "ожидающий фокус очищен после срабатывания");
});

test("Клик по сливающейся скидке не переносит фокус на чужую позицию", () => {
  const a={}, b={}, c={};
  const old=[a,b,c].map(m=>({members:[m]}));
  const next=[{members:[a,b]},{members:[c]}];
  assert.equal(EPSpecFocus.resolveNextRow(old,next,0,1,{viaTab:false}),0);
  assert.equal(EPSpecFocus.resolveNextRow(old,next,0,1,{viaTab:true}),1);
});

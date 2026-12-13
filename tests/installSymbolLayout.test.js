const test = require("node:test");
const assert = require("node:assert/strict");
const {create} = require("../js/installSymbolLayout.js");

const card = number => ({number, room:"<зал>", symbols:[{svg:"<svg/>",width:44}]});
const badge = (number,left=50) => ({number:String(number),left,top:50,groups:[]});
const layout = badges => ({widthMm:180,aspectPct:75,rooms:[],badges});
const esc = value => String(value).replaceAll("<","&lt;").replaceAll(">","&gt;");

test("Таблица покрывает все посты и экранирует пользовательское название", () => {
  const view = create([card(1),card(2)],"table",esc);
  assert.equal(view.draw(layout([badge(1),badge(2)])), "");
  assert.equal(view.table().match(/<svg\/>/g).length,2);
  assert.match(view.table(), /&lt;зал&gt;/);
  assert.doesNotMatch(view.table(), /<зал>/);
});

test("У края тесного кадра сохраняем номер, значок доступен в таблице или соседнем фрагменте", () => {
  const view = create([card(1)],"plan",esc);
  const tiny = {...layout([badge(1)]),widthMm:8};
  assert.equal(view.draw(tiny), "");
  assert.match(view.table(), /№ 1/);
  assert.match(view.draw(layout([badge(1)])), /<svg\/>/);
  assert.doesNotMatch(view.table(), /№ 1/);
});

test("При повторе старого номера выводим обе сборки в таблице", () => {
  const view = create([card(3),card(3)],"plan",esc);
  assert.equal(view.draw(layout([badge(3),badge(3,80)])), "");
  assert.equal(view.table().match(/№ 3/g).length,2);
});

"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const vm = require("node:vm");
const fs = require("node:fs");
const path = require("node:path");
const symbols = require("../js/installSymbols.js");
const render = (name, span = 1, role) => symbols.render({ name, moduleSpan: span }, role);
const kind = svg => svg.match(/data-symbol="([^"]+)"/)[1];

test("расчётная роль различает выключатель, проходной и широкий инвертор", () => {
  assert.equal(kind(render("Клавиша", 1, "switch")), "switch");
  assert.equal(kind(render("Клавиша", 1, "changeover")), "changeover");
  const inverter = render("Клавиша", 2, "inverter");
  assert.equal(kind(inverter), "inverter");
  assert.match(inverter, /viewBox="0 0 44 24"/);
  assert.match(inverter, />И<\/text>/);
  assert.match(render("Клавиша", 1, "button"), /viewBox="0 0 24 24"/);
  assert.equal(symbols.width({ moduleSpan: 2 }), 44);
  assert.equal(kind(render("Клавиша")), "unknown");
});

test("К11 различает силовую розетку, крышку, слаботочку и USB", () => {
  const examples = [
    ["Розетка SICURY 2P+T 16A немецкий стандарт белая", "socket"],
    ["Розетка 2П 16A с крышкой евро-американский стандарт", "socket-cover"],
    ["Розетка RJ45 Netsafe Cat6 UTP", "rj45"],
    ["Розетка TV-RD-SAT концевая", "tv"],
    ["Розетка HDMI", "hdmi"],
    ["Фальшблок белый", "blank"],
    ["Термостат", "thermostat"],
    ["Кнопка звонка", "bell"],
    ["Датчик движения", "motion"],
    ["Управление жалюзи без фиксации", "shutters-momentary"],
    ["Управление жалюзи с фиксацией", "shutters-fixed"]
  ];
  for (const [name, expected] of examples) assert.equal(kind(render(name)), expected, name);
  for (const [name, label] of [
    ["Зарядное устройство A+C-USB power unit", "USB A+C"],
    ["Зарядное устройство C-USB power unit", "USB C"],
    ["Зарядное устройство USB C+C 5V", "USB C+C"],
    ["Зарядное устройство USB A+A", "USB A+A"]
  ]) assert.ok(render(name).includes(label), name);
  assert.equal(kind(render("Розетка немецкий стандарт 2P+T 16A + USB C")), "socket-usb");
});

test("телефон, кабель и неизвестная позиция имеют явную текстовую замену", () => {
  assert.match(render("Розетка телефонная RJ11"), />ТЕЛ<\/text>/);
  assert.match(render("Вывод кабеля"), />КАБ<\/text>/);
  assert.match(render("Отсутствие подписи"), />\?<\/text>/);
  assert.equal(kind(symbols.render(null)), "unknown");
});

test("сохранённые названия и некорректная ширина не внедряют HTML и SVG", () => {
  const product = { name: '\"><script>alert(1)</script><img onerror="x">', moduleSpan: Infinity };
  const before = JSON.stringify(product);
  const html = symbols.render(product, "__proto__");
  assert.equal(JSON.stringify(product), before);
  assert.ok(!html.includes("<script"));
  assert.ok(!html.includes("<img"));
  assert.ok(!html.includes(product.name));
  assert.match(html, /viewBox="0 0 24 24"/);
});

test("реальные артикулы LINEA и Plana получают предусмотренные обозначения", () => {
  const context = { window: {} };
  vm.runInNewContext(fs.readFileSync(path.join(__dirname, "../js/catalog-vimar.js"), "utf8"), context);
  const products = Object.values(context.window.EP_VIMAR_CATALOG).filter(Array.isArray).flat();
  for (const [code, role, expected] of [
    ["31000.2B", "inverter", "inverter"],
    ["31000.B", "changeover", "changeover"],
    ["30208.B", undefined, "socket"],
    ["30234.B", undefined, "socket"],
    ["09234", undefined, "socket"],
    ["30041.B", undefined, "blank"],
    ["09041", undefined, "blank"],
    ["30339.13B", undefined, "rj45"],
    ["30300.01B", undefined, "tv"]
  ]) {
    const product = products.find(item => item.code === code);
    assert.ok(product, code);
    assert.equal(kind(symbols.render(product, role)), expected, code);
  }
});

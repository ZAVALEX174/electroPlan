const test = require("node:test");
const assert = require("node:assert/strict");
const { fit, normalize } = require("../js/workspacePanels.js");

const desktop = { left: true, right: true };

test("две закрытые панели занимают одну полосу, открытая получает сохранённую ширину", () => {
  const prefs = normalize({left: {width: 440, collapsed: true}, right: {width: 340, collapsed: true}});
  assert.deepEqual(fit(1540, prefs, desktop, false).widths, {left: 44, right: 0});
  prefs.right.collapsed = false;
  assert.deepEqual(fit(1540, prefs, desktop, false).widths, {left: 44, right: 340});
  prefs.left.collapsed = false;
  assert.deepEqual(fit(1540, prefs, desktop, false).widths, {left: 440, right: 340});
});

test("при узком центре ширины ограничены, предпочтения сохраняются для широкого окна", () => {
  const prefs = normalize({priority: "left", left: {width: 600}, right: {width: 500}});
  assert.deepEqual(fit(1110, prefs, desktop, true).widths, {left: 382, right: 240});
  assert.deepEqual(fit(1800, prefs, desktop, false).widths, {left: 600, right: 500});
  assert.deepEqual(fit(900, prefs, {left: true, right: false}, true).widths, {left: 524, right: 0});
  assert.deepEqual(fit(700, prefs, {left: false, right: false}, true).widths, {left: 0, right: 0});
});

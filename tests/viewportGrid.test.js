const test = require("node:test");
const assert = require("node:assert/strict");
const { cover } = require("../js/viewportGrid.js");

test("сетка покрывает прежнее серое поле при масштабе 63% и смещении вправо и вниз", () => {
  assert.deepEqual(cover({ panX: 377, panY: 116, scale: 0.63 }, 1290, 746, 10),
    { x: -610, y: -200, width: 2070, height: 1210, step: 10 });
});

test("при повороте 90° границы сетки пересчитываются, узлы остаются кратны шагу", () => {
  assert.deepEqual(cover({ panX: 110, panY: -120, scale: 2, angle: 90 }, 160, 300, 20),
    { x: 40, y: -60, width: 200, height: 140, step: 20 });
});

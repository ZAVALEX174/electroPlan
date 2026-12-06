"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const EPPlanUnderlay = require("../js/planUnderlay.js");

test("геометрия подложки сохраняется при смене размеров окна и учитывает сдвиг", () => {
  const box = { x: -40, y: 80, width: 986, height: 834 };
  assert.deepEqual(EPPlanUnderlay.resolve(box, 640, 724), box);
  assert.notStrictEqual(EPPlanUnderlay.resolve(box, 640, 724), box);
  assert.deepEqual(EPPlanUnderlay.contain(box, 1000, 500), {
    x: -40, y: 250.5, width: 986, height: 493
  });
  assert.equal(EPPlanUnderlay.normalize({ ...box, x: Infinity }), null);
  assert.equal(EPPlanUnderlay.normalize({ ...box, height: 0 }), null);
  assert.deepEqual(EPPlanUnderlay.resolve(null, 640, 724), {
    x: 0, y: 0, width: 640, height: 724
  });
});

test("подгонка принимает дробный сдвиг, масштабирует пропорционально и отклоняет пустой ввод", () => {
  const fields = {};
  const applied = [];
  let submit;
  const { sync } = EPPlanUnderlay.attach({
    $: id => fields[id] ||= { addEventListener(type, handler) {
      assert.equal(type, "submit");
      submit = () => handler({ preventDefault() {} });
    } },
    apply: box => applied.push(box)
  });

  const box = { x: 0, y: 0, width: 986, height: 834 };
  sync(box);
  assert.equal(fields.planUnderlayControls.hidden, false);
  fields.planUnderlayX.value = "-12,5";
  fields.planUnderlayY.value = "7.5";
  fields.planUnderlayWidth.value = "493";
  sync(box);
  submit();
  assert.deepEqual(applied, [{ x: -12.5, y: 7.5, width: 493, height: 417 }]);
  assert.deepEqual(box, { x: 0, y: 0, width: 986, height: 834 });

  fields.planUnderlayX.value = " ";
  submit();
  assert.equal(fields.planUnderlayError.hidden, false);
  assert.equal(applied.length, 1);

  sync(null);
  submit();
  assert.equal(applied.length, 1);
  assert.equal(fields.planUnderlayControls.hidden, true);
});

"use strict";
/* Тесты чистой геометрии лица механизма (tools/lib/faces.mjs): разбиение содержимого на связные
   компоненты (в т.ч. разрыв тонкой перемычки-косички), выбор компонента-модуля и решение
   «фото или фолбэк». Модуль — ESM (.mjs), подключаем динамическим import в before() (как для
   tools/lib/nomenclature.mjs); функции чистые, фото/сеть в тест не тащим. */
const { test, before } = require("node:test");
const assert = require("node:assert/strict");
const { pathToFileURL } = require("node:url");
const path = require("node:path");

let F;
before(async () => {
  F = await import(pathToFileURL(path.join(__dirname, "../tools/lib/faces.mjs")).href);
});

/* Простая маска w×h с прямоугольниками-предметами. */
function makeMask(w, h) {
  const data = new Uint8Array(w * h);
  return {
    w, h, data,
    rect(x0, y0, x1, y1) { for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) data[y * w + x] = 1; return this; },
  };
}
/* Компонент из габарита (right/bottom включительно), площадь = площадь bbox. */
function comp(left, top, right, bottom) {
  return { left, top, right, bottom, area: (right - left + 1) * (bottom - top + 1) };
}

test("labelComponents: два раздельных блока → два компонента, шум отброшен", () => {
  const m = makeMask(100, 100);
  m.rect(10, 20, 30, 80);   // блок A
  m.rect(60, 20, 80, 80);   // блок B
  m.rect(95, 0, 96, 1);     // точечный шум (< 0.5% площади) — должен уйти
  const comps = F.labelComponents(m.data, m.w, m.h, { dilate: 0, vopen: 0 });
  assert.equal(comps.length, 2);
  const byLeft = comps.slice().sort((a, b) => a.left - b.left);
  assert.deepEqual([byLeft[0].left, byLeft[0].right], [10, 30]);
  assert.deepEqual([byLeft[1].left, byLeft[1].right], [60, 80]);
});

test("labelComponents: тонкая горизонтальная перемычка рвётся вертикальным размыканием", () => {
  const m = makeMask(100, 100);
  m.rect(10, 20, 30, 80);   // блок-модуль
  m.rect(60, 20, 80, 80);   // блок-аксессуар
  m.rect(31, 48, 59, 52);   // косичка: тонкая (высота 5) перемычка между ними
  // без размыкания перемычка соединяет всё в один компонент
  assert.equal(F.labelComponents(m.data, m.w, m.h, { dilate: 0, vopen: 0 }).length, 1);
  // вертикальное размыкание радиуса 6 (> половины высоты перемычки) её обрывает
  const comps = F.labelComponents(m.data, m.w, m.h, { dilate: 0, vopen: 6 });
  assert.equal(comps.length, 2);
  // bbox блоков считается по ИСХОДНОЙ маске — восстанавливается точно
  const byLeft = comps.slice().sort((a, b) => a.left - b.left);
  assert.deepEqual([byLeft[0].left, byLeft[0].top, byLeft[0].right, byLeft[0].bottom], [10, 20, 30, 80]);
});

test("chooseFace: одиночный 1М в пропорции → лицо, не подозрительный", () => {
  const module = comp(10, 10, 49, 89);         // 40×80, аспект 0.5 = ожидаемому для span 1
  const dec = F.chooseFace([module], 1, 100, 100);
  assert.equal(dec.decision, "face");
  assert.equal(dec.fit, true);
  assert.equal(dec.comp, module);
});

test("chooseFace: модуль + аксессуар другой пропорции → выбран модуль", () => {
  const module = comp(5, 10, 44, 89);          // 40×80, аспект 0.5 (в допуске)
  const accessory = comp(60, 30, 109, 89);     // 50×60, аспект 0.83 (вне допуска)
  const dec = F.chooseFace([accessory, module], 1, 200, 100);
  assert.equal(dec.decision, "face");
  assert.equal(dec.fit, true);
  assert.equal(dec.comp, module);
});

test("chooseFace: крупный модуль бьёт мелкий осколок с той же пропорцией", () => {
  const module = comp(5, 10, 44, 89);          // 40×80, аспект 0.5, площадь большая
  const fragment = comp(0, 40, 9, 59);         // 10×20, аспект 0.5, но крошечный и левее
  const dec = F.chooseFace([fragment, module], 1, 100, 100);
  assert.equal(dec.decision, "face");
  assert.equal(dec.comp, module, "выбираем крупный модуль, а не осколок");
});

test("chooseFace: пара клавиш при span>1 → составная, уходит в фолбэк", () => {
  const key1 = comp(8, 10, 47, 89);            // 40×80, аспект 0.5 (похож на 1М)
  const key2 = comp(60, 10, 99, 89);           // 40×80, аспект 0.5 (похож на 1М)
  const dec = F.chooseFace([key1, key2], 2, 120, 100);  // ожидаем 2М (аспект 1.0)
  assert.equal(dec.decision, "fallback");
  assert.equal(dec.reason, "compound");
  assert.equal(dec.like1mCount, 2);
});

test("chooseFace: нет компонентов → empty", () => {
  const dec = F.chooseFace([], 1, 100, 100);
  assert.equal(dec.decision, "empty");
});

test("chooseFace: ничего не попало в пропорцию и не составная → лицо с fit=false", () => {
  const wide = comp(10, 30, 89, 69);           // 80×40, аспект 2.0 — далеко от 0.5
  const dec = F.chooseFace([wide], 1, 100, 100);
  assert.equal(dec.decision, "face");
  assert.equal(dec.fit, false);
});

test("faceRectFromComponent: высота из ширины по пропорции, центрирование, поджатие TRIM", () => {
  const c = comp(0, 0, 39, 79);                // 40×80 в кадре 100×100, span 1
  const { face, ratio, clamped } = F.faceRectFromComponent(c, 1, 100, 100);
  assert.equal(clamped, false);
  assert.equal(ratio, 1);                       // (40/80)/0.5
  // faceH = 40/0.5 = 80 = высоте bbox; TRIM 2%: [0.8, 1.6, 38.4, 76.8]
  assert.deepEqual(face, [0.8, 1.6, 38.4, 76.8]);
});

test("faceRectFromComponent: высокий компонент (розетка с откинутой крышкой) → лицо прижато к НИЗУ", () => {
  // 40×100 в кадре 100×100, span 1: ratio = (40/100)/0.5 = 0.8 < 1−ASPECT_TOL (0.85) — компонент
  // заметно выше ожидаемого (крышка торчит вверх, модуль сидит внизу) → лицо к нижней границе
  const c = comp(0, 0, 39, 99);
  const { face, clamped } = F.faceRectFromComponent(c, 1, 100, 100);
  assert.equal(clamped, false);
  // faceH = 40/0.5 = 80; прижатие к низу: faceTop = 0 + (100−80) = 20; TRIM 2%: [0.8, 21.6, 38.4, 76.8]
  assert.deepEqual(face, [0.8, 21.6, 38.4, 76.8]);
  assert.ok(face[1] > 11.6, "top ниже центра (11.6) — берём низ модуля, а не крышку сверху");
});

test("faceRectFromComponent: компонент почти в пропорции (ratio в допуске) остаётся ЦЕНТРИРОВАННЫМ", () => {
  // 45×100 в кадре 100×100, span 1: ratio = (45/100)/0.5 = 0.9 ≥ 1−ASPECT_TOL (0.85) — не крышка
  const c = comp(0, 0, 44, 99);
  const { face, clamped } = F.faceRectFromComponent(c, 1, 100, 100);
  assert.equal(clamped, false);
  // faceH = 45/0.5 = 90; центр: faceTop = (100−90)/2 = 5; TRIM 2%: [0.9, 6.8, 43.2, 86.4]
  assert.deepEqual(face, [0.9, 6.8, 43.2, 86.4]);
});

test("expectedAspect/aspectDeviation: 1М → 0.5, 2М → 1.0", () => {
  assert.equal(F.expectedAspect(1), 0.5);
  assert.equal(F.expectedAspect(2), 1);
  assert.equal(F.aspectDeviation(comp(0, 0, 39, 79), 1), 0);   // 40/80=0.5 = ожидаемому
  assert.ok(Math.abs(F.aspectDeviation(comp(0, 0, 39, 79), 2) - 0.5) < 1e-9);
});

test("Linea (22,5×52,8 мм): 1М пропорции ~0.42 центрируется и не срезается сверху как крышка", () => {
  assert.equal(F.moduleRatioForSeries(["Linea"]), F.LINEA_MODULE_RATIO);
  assert.equal(F.moduleRatioForSeries(["Arke"]), F.MODULE_RATIO);
  assert.equal(F.moduleRatioForSeries([]), F.MODULE_RATIO);
  // Реальный габарит 1М Linea (например 30066.G / 30181.G): 84×200 (аспект 0.42) с полями 4% сверху и снизу
  const c = comp(8, 8, 91, 207); // 84×200 в кадре 100×216
  const dec = F.chooseFace([c], 1, 100, 216, F.moduleRatioForSeries(["Linea"]));
  assert.equal(dec.decision, "face");
  assert.equal(dec.fit, true, "1М Linea попадает в допуск своей серии");
  const [, top, , height] = dec.face;
  const bottomMargin = 100 - (top + height);
  assert.ok(top < 8, `верх не срезан (было ~20% при 0.50), получили top=${top}`);
  assert.ok(Math.abs(top - bottomMargin) <= 1.5, `лицо симметрично по вертикали: top=${top}, bottomMargin=${bottomMargin}`);
});

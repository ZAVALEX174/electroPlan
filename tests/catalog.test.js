/* Автотесты доменного каталога (EPCatalog, js/catalog.js). Модуль чистый — товары
   приходят объектами, браузер не нужен. Здесь проверяем ёмкость рамок: конструктор
   поддерживает обычные размеры 1..8 и реальные многорядные накладки 14=7+7,
   21=7+7+7; геометрия рядов приходит отдельно через layoutRows. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { mechanismSpan, frameSlotCount, frameSlotCounts, frameSlotOptions, frameOpening, frameOpenings, moduleFace, productImage, isPlaceholderImage, moduleWord, placeWord } = require("../js/catalog.js");

/* --- склонение счётных подписей (moduleWord/placeWord) --- */
test("placeWord склоняет «место» по-русски — карточка библиотеки писала «1 места»", () => {
  assert.equal(placeWord(1), "1 место");
  assert.equal(placeWord(2), "2 места");
  assert.equal(placeWord(4), "4 места");
  assert.equal(placeWord(5), "5 мест");
  assert.equal(placeWord(0), "0 мест");
});
test("склонение смотрит на последние ДВЕ цифры: 11–14 всегда «мест»", () => {
  /* Прежняя формула («1 → одна форма, 2–4 → вторая») врала на втором десятке. */
  assert.equal(placeWord(11), "11 мест");
  assert.equal(placeWord(12), "12 мест");
  assert.equal(placeWord(14), "14 мест");
  assert.equal(placeWord(21), "21 место");
  assert.equal(placeWord(22), "22 места");
  assert.equal(moduleWord(11), "11 модулей");
  assert.equal(moduleWord(21), "21 модуль");
});
test("moduleWord на рабочем диапазоне 1..8 остался прежним", () => {
  assert.deepEqual([1,2,3,4,5,6,7,8].map(moduleWord),
    ["1 модуль","2 модуля","3 модуля","4 модуля","5 модулей","6 модулей","7 модулей","8 модулей"]);
});
test("НЕЧИСЛОВОЙ счётчик даёт прочерк, а не «null мест» в интерфейсе и документах", () => {
  /* Счётчик подставлялся в строку сырым, а склонение при нечисловом входе честно давало
     множественную форму — вместе это печатало «null мест» и «undefined модулей» человеку. */
  [null, undefined, NaN, Infinity, "", "  ", "много", {}, []].forEach(bad => {
    assert.equal(placeWord(bad), "— мест", `placeWord(${String(bad)})`);
    assert.equal(moduleWord(bad), "— модулей", `moduleWord(${String(bad)})`);
  });
});
test("числовая строка считается числом — подпись не теряет счётчик из атрибута разметки", () => {
  assert.equal(placeWord("1"), "1 место");
  assert.equal(moduleWord(" 3 "), "3 модуля");
});

/* --- ёмкость механизма в модулях (mechanismSpan) --- */
test("mechanismSpan: явное поле moduleSpan авторитетно (1..8)", () => {
  assert.equal(mechanismSpan({ moduleSpan: 3, name: "что угодно" }), 3);
  assert.equal(mechanismSpan({ modules: 2 }), 2);
});
test("mechanismSpan: словесные формы названия — «модуль/module»", () => {
  assert.equal(mechanismSpan({ name: "Фальшблок на 2 модуля, серый" }), 2);
  assert.equal(mechanismSpan({ name: "Заглушка 1 модуль" }), 1);
  assert.equal(mechanismSpan({ name: "Диммер 2 modules" }), 2);
  assert.equal(mechanismSpan({ name: "Switch, 1 module" }), 1);
});
test("mechanismSpan: краткая форма «2М»/«2M» без слова «модуль» (цветовые варианты)", () => {
  assert.equal(mechanismSpan({ name: "Фальшблок на 2М, белый" }), 2);
  assert.equal(mechanismSpan({ name: "Фальшблок на 2M, белый" }), 2, "латинская M");
  assert.equal(mechanismSpan({ name: "Термостат 2М" }), 2);
  assert.equal(mechanismSpan({ name: "1M neutro" }), 1);
});
test("mechanismSpan: три цветовых варианта фальшблока дают ОДНУ ёмкость", () => {
  // Реальный дефект: 20042.B «на 2М» получал 1, а 20042/20042.N «на 2 модуля» — 2.
  assert.equal(mechanismSpan({ name: "Фальшблок на 2 модуля, серый" }), 2);
  assert.equal(mechanismSpan({ name: "Фальшблок на 2М, белый" }), 2);
  assert.equal(mechanismSpan({ name: "Фальшблок на 2 модуля, серебро" }), 2);
});
test("mechanismSpan: краткую М/M не путаем с единицами и размерами", () => {
  assert.equal(mechanismSpan({ name: "Реле 16A 250V" }), 1, "ток/напряжение — не модули");
  assert.equal(mechanismSpan({ name: "Светодиод 0,3W" }), 1, "мощность");
  assert.equal(mechanismSpan({ name: "Розетка 2P+T" }), 1, "полюса");
  assert.equal(mechanismSpan({ name: "Кабель cat5e" }), 1);
  assert.equal(mechanismSpan({ name: "Суппорт 60 мм" }), 1, "размер в мм");
  assert.equal(mechanismSpan({ name: "Провод 6 м" }), 1, "метры");
  assert.equal(mechanismSpan({ name: "Трансформатор 2МВт" }), 1, "мегаватты");
  assert.equal(mechanismSpan({ name: "Датчик 2mA" }), 1, "миллиамперы");
  assert.equal(mechanismSpan({ name: "Модуль 2MHz" }), 1, "мегагерцы");
});
test("mechanismSpan: нет распознаваемой ёмкости → 1, пустой item → 0", () => {
  assert.equal(mechanismSpan({ name: "Выключатель одноклавишный" }), 1);
  assert.equal(mechanismSpan({}), 1);
  assert.equal(mechanismSpan(null), 0);
});

/* --- ёмкость рамки: явная slotCount 1..21 авторитетна --- */
test("frameSlotCount: рамки 6/7/8 модулей теперь распознаются", () => {
  assert.equal(frameSlotCount({ slotCount: 6 }), 6);
  assert.equal(frameSlotCount({ slotCount: 7 }), 7);
  assert.equal(frameSlotCount({ slotCount: 8 }), 8);
});
test("frameSlotCount: прежние размеры 1..5 не сломаны", () => {
  for (const n of [1, 2, 3, 4, 5]) assert.equal(frameSlotCount({ slotCount: n }), n);
});
test("frameSlotCount: многорядные 14 (7+7) и 21 (7+7+7) доступны по общей ёмкости", () => {
  assert.equal(frameSlotCount({ slotCount: 14, name: "Накладка для 14 модулей (7+7)" }), 14);
  assert.equal(frameSlotCount({ slotCount: 21, name: "Накладка для 21 модуля (7+7+7)" }), 21);
});
test("frameSlotCount: явная ёмкость >21 не угадывается повторно по названию", () => {
  assert.equal(frameSlotCount({ slotCount: 24, name: "Рамка на 4 модуля" }), null);
});
test("frameSlotCount: без явного slotCount берём число из названия (1..21)", () => {
  assert.equal(frameSlotCount({ name: "Накладка на 7 модулей, белая" }), 7);
  assert.equal(frameSlotCount({ name: "Накладка на 8 модулей (2+2+2+2)" }), 8);
  assert.equal(frameSlotCount({ name: "Накладка для 14 модулей (7+7)" }), 14);
  assert.equal(frameSlotCount({ name: "Накладка для 21 модуля (7+7+7)" }), 21);
  assert.equal(frameSlotCount({ name: "Макет на 24 модуля" }), null, "24 не должна превратиться в 4");
  assert.equal(frameSlotCount({ name: "Панель на 121 module" }), null, "121 не должна превратиться в 21");
});

test("frameSlotCounts: список модульностей — ПРОИЗВОДНАЯ данных, а не константа", () => {
  // Модель бага владельца: в каталоге есть 1,2,3,4,6,7,8, но НЕТ 5-модульных накладок.
  // Список обязан отражать ровно это — восходящий, без дублей, без выдуманной пятёрки.
  const catalog = [
    { slotCount: 3 }, { slotCount: 1 }, { slotCount: 3 }, { slotCount: 8 },
    { slotCount: 4 }, { slotCount: 6 }, { slotCount: 7 }, { slotCount: 2 },
    { slotCount: 14, name: "Накладка для 14 модулей (7+7)" },
    { slotCount: 21, name: "Накладка для 21 модуля (7+7+7)" }
  ];
  assert.deepEqual(frameSlotCounts(catalog), [1, 2, 3, 4, 6, 7, 8, 14, 21]);
  // Если список зашьют константой [1..8] — тут появится 5 и тест покраснеет:
  assert.ok(!frameSlotCounts(catalog).includes(5), "пятёрки в данных нет — её не должно быть и в списке");
  // Если из данных пропадёт существующая модульность — она обязана исчезнуть и из списка:
  const без6 = catalog.filter(f => frameSlotCount(f) !== 6);
  assert.deepEqual(frameSlotCounts(без6), [1, 2, 3, 4, 7, 8, 14, 21]);
});

test("реальный каталог: все 18 многорядных накладок доступны и несут ряды по 7", () => {
  const win = {};
  const jsDir = path.join(__dirname, "..", "js");
  vm.runInNewContext(fs.readFileSync(path.join(jsDir, "catalog-vimar.js"), "utf8"), { window: win });
  vm.runInNewContext(fs.readFileSync(path.join(jsDir, "catalog-vimar-attrs.js"), "utf8"), { window: win });
  const multi = win.EP_VIMAR_CATALOG.products
    .filter(p => p.kind === "frame" && p.active && (p.slotCount === 14 || p.slotCount === 21));

  assert.equal(multi.length, 20, "предпосылка задачи: 18 активных многорядных накладок");
  assert.deepEqual(frameSlotCounts(multi), [14, 21]);
  assert.equal(multi.filter(p => p.slotCount === 14).length, 10);
  assert.equal(multi.filter(p => p.slotCount === 21).length, 10);
  multi.forEach(frame => {
    assert.equal(frameSlotCount(frame), frame.slotCount, `${frame.code} должна попасть в фильтр`);
    const rows = Array.from(win.EP_VIMAR_ATTRS.standards[frame.code].layoutRows, row => Array.from(row));
    assert.deepEqual(rows, Array.from({ length: frame.slotCount / 7 }, () => [7]),
      `${frame.code}: геометрия должна быть рядами по 7, а не плоской догадкой`);
  });
});

test("frameSlotOptions: фактическая ёмкость поста попадает в список, даже если её модульности в каталоге нет", () => {
  // Каталог без 5-модульных накладок; открыт сохранённый пост ёмкостью 5.
  const catalog = [{ slotCount: 1 }, { slotCount: 2 }, { slotCount: 3 }, { slotCount: 4 }];
  assert.deepEqual(frameSlotOptions(catalog, 5), [1, 2, 3, 4, 5]);
  // Существующую ёмкость не дублируем:
  assert.deepEqual(frameSlotOptions(catalog, 3), [1, 2, 3, 4]);
  // Без extra — ровно модульности каталога:
  assert.deepEqual(frameSlotOptions(catalog), [1, 2, 3, 4]);
});

/* --- превью: у 6/7/8 есть свои пропорции окна (не падение на дефолт 3 мод.) --- */
test("frameOpening: для 8 модулей своя геометрия окна, а не запасная под 3", () => {
  const wide = frameOpening({}, 8);
  const narrow = frameOpening({}, 3);
  assert.notEqual(wide.aspect, narrow.aspect);
  assert.ok(wide.aspect > narrow.aspect, "окно 8М шире окна 3М");
  assert.ok(wide.left + wide.width <= 100, "окно не выходит за пределы рамки");
});

/* --- измеренные монтажные окна накладки (frameOpenings) --- */
test("frameOpenings: немецкая накладка отдаёт ВСЕ окна (mountRects) слева направо", () => {
  const item = { mountRects: [
    { left: 13.5, top: 23.6, width: 28.5, height: 50.9 },
    { left: 58, top: 23.6, width: 28.5, height: 51.8 }
  ] };
  const rects = frameOpenings(item, 4);
  assert.equal(rects.length, 2, "два окна немецкой 2+2");
  assert.equal(rects[0].left, 13.5);
  assert.equal(rects[1].left, 58);
});
test("frameOpenings: итальянская — одно окно (mountRect) → массив из одного", () => {
  const rects = frameOpenings({ mountRect: { left: 22, top: 23.6, width: 56, height: 51.4 } }, 3);
  assert.equal(rects.length, 1, "одно окно → массив из одного");
  assert.equal(rects[0].width, 56);
});
test("frameOpenings: нет измерений → null (postImage падает на фолбэк, а не рисует по догадке)", () => {
  assert.equal(frameOpenings({}, 3), null);
  assert.equal(frameOpenings({ name: "Накладка на 3 модуля" }, 3), null);
});
test("frameOpenings: битые окна отбрасываются (нет валидных → null)", () => {
  assert.equal(frameOpenings({ mountRects: [{ left: 10, top: 20, width: 0, height: 50 }] }, 3), null);
  assert.equal(frameOpenings({ mountRect: { left: 10, top: 20 } }, 3), null, "нет width/height → null");
});
test("frameOpenings: JSON-строкой (как из атрибутов) тоже разбирается", () => {
  const rects = frameOpenings({ mountRect: JSON.stringify({ left: 22, top: 23.6, width: 56, height: 51.4 }) }, 3);
  assert.equal(rects.length, 1);
  assert.equal(rects[0].top, 23.6);
});

/* --- лицевой прямоугольник механизма (moduleFace) — реальные числа детектора --- */
test("moduleFace: faceRect объектом → прямоугольник (реальный 09001.2.CM, 2М)", () => {
  const item = { faceRect: { left: 6.5, top: 8, width: 87, height: 84 } };
  assert.deepEqual(moduleFace(item), { left: 6.5, top: 8, width: 87, height: 84 });
});
test("moduleFace: faceRect массивом [l,t,w,h] (форма файла) тоже разбирается", () => {
  // 09001.0.250 (1М): лицо у́же и выше — так его снял детектор
  assert.deepEqual(moduleFace({ faceRect: [10.2, 8.2, 79.5, 83.5] }), { left: 10.2, top: 8.2, width: 79.5, height: 83.5 });
});
test("moduleFace: нет лица → null (postImage рисует клавишу-фолбэк, а не тянет фото)", () => {
  assert.equal(moduleFace({}), null);
  assert.equal(moduleFace({ name: "Розетка" }), null);
  assert.equal(moduleFace(null), null);
});
test("moduleFace: битый прямоугольник → null (нулевая ширина, выход за кадр)", () => {
  assert.equal(moduleFace({ faceRect: { left: 5, top: 5, width: 0, height: 80 } }), null);
  assert.equal(moduleFace({ faceRect: { left: 60, top: 5, width: 60, height: 80 } }), null, "left+width>100 → null");
  assert.equal(moduleFace({ faceRect: [10, 10] }), null, "неполный массив → null");
});
test("moduleFace: старый кроп детальных JPG LINEA не срезает края лицевой панели", () => {
  for (const suffix of ["B", "C", "G"]) {
    for (const base of ["30208", "30234"]) {
      const code = `${base}.${suffix}`;
      const item = { code, imageUrl: `img/catalog/${code}.jpg`, faceRect: [6.6, 19.6, 86.9, 75] };
      const face = moduleFace(item);
      assert.ok(face.top <= 5 && face.top + face.height >= 93, code);
      assert.ok(face.left <= 8 && face.left + face.width >= 91, code);
    }
  }
});
test("moduleFace: замена фото в прайсе не наследует ручную разметку встроенного JPG", () => {
  const faceRect = { left: 20, top: 20, width: 60, height: 60 };
  const item = { code: "30208.B", imageUrl: "img/catalog/30208.B.jpg", faceRect };
  for (const url of ["https://example.test/30208.B.jpg", "img/catalog/30208.B.webp"]) {
    assert.deepEqual(moduleFace({ ...item, detailImageUrl: url }), faceRect);
  }
});
test("moduleFace: JSON-строкой (как из хранилища) разбирается", () => {
  assert.deepEqual(moduleFace({ faceRect: JSON.stringify({ left: 6.5, top: 8, width: 87, height: 84 }) }),
    { left: 6.5, top: 8, width: 87, height: 84 });
});

/* --- заглушка no_photo: успешно грузится, но фото по сути нет → отдаём пусто (фолбэк) --- */
test("productImage: заглушку no_photo не отдаём, берём настоящее фото приоритетнее", () => {
  assert.equal(isPlaceholderImage("https://vimar.ru/…/no_photo.png"), true);
  assert.equal(isPlaceholderImage("https://vimar.ru/…/abc.jpg"), false);
  // превью — заглушка, деталь — настоящая: берём настоящую, а не пустую
  const item = { previewImageUrl: "https://x/no_photo.png", imageUrl: "https://x/real.jpg" };
  assert.equal(productImage(item), "https://x/real.jpg", "заглушка-превью пропущена в пользу настоящей");
  // обе заглушки → пусто (рисуется иконка)
  assert.equal(productImage({ previewImageUrl: "https://x/no_photo.png", imageUrl: "https://y/no_photo.png" }), "");
  // нет картинок вовсе → пусто
  assert.equal(productImage({}), "");
});

/* --- КОЛЛЕКЦИИ КОМНАТЫ (E13): productCollections + productsForRoom ---------------------
   Коллекция = серия товара. Накладка живёт в НЕСКОЛЬКИХ коллекциях сразу (в каталоге таких
   мультиколлекционных накладок 12; напр. арт. 14931 — в пяти: Arke, Arke Fit, Eikon Evo,
   Eikon Exe, Plana), поэтому отбор по коллекции — ЧЛЕНСТВО В МНОЖЕСТВЕ серий, а не равенство строк.
   Здесь это и фиксируем: мутация «=== вместо includes» обязана уронить мультиколлекционную накладку.
   (Пример НАКЛАДКИ, а не механизма: productsForRoom фильтрует только накладки. Прежний пример
   арт. 02970 «Термостат поворотный 2M» — механизм, через productsForRoom он не проходит никогда;
   то же неверное обоснование уже убрано из js/catalog.js коммитом 3b80997.) */
const { productCollections, productsForRoom, productFacingValues } = require("../js/catalog.js");

const MULTI = { id: 1, series: ["Arke", "Arke Fit", "Eikon Evo", "Eikon Exe", "Plana"], name: "14931 мультиколлекционная накладка" };
const ARKE = { id: 2, series: ["Arke"], name: "рамка Arke" };
const PLANA = { id: 3, series: ["Plana"], name: "рамка Plana" };
const NOSER = { id: 4, series: [], name: "без серии" };
const CATALOG = [MULTI, ARKE, PLANA, NOSER];

test("productCollections: восходящий список различных серий каталога", () => {
  assert.deepEqual(productCollections(CATALOG), ["Arke", "Arke Fit", "Eikon Evo", "Eikon Exe", "Plana"]);
  assert.deepEqual(productCollections([]), []);
});

test("productsForRoom: пустой критерий (нет коллекции) → весь список копией, не мутируя исходный", () => {
  const out = productsForRoom(CATALOG, { collection: null });
  assert.deepEqual(out, CATALOG);
  assert.notEqual(out, CATALOG, "возвращается копия");
  assert.deepEqual(productsForRoom(CATALOG, {}), CATALOG);
  assert.deepEqual(productsForRoom(CATALOG, null), CATALOG);
});

test("productsForRoom: отбор по коллекции — членство в множестве серий, мультиколлекционный товар проходит", () => {
  const arke = productsForRoom(CATALOG, { collection: "Arke" });
  assert.ok(arke.includes(MULTI), "мультиколлекционный 02970 обязан попасть в свою коллекцию Arke");
  assert.ok(arke.includes(ARKE));
  assert.ok(!arke.includes(PLANA), "рамка чужой коллекции (Plana) отсеяна");
  assert.ok(!arke.includes(NOSER), "товар без серии в конкретную коллекцию не входит");
  // та же проверка для Plana — мультиколлекционный тоже в ней
  const plana = productsForRoom(CATALOG, { collection: "Plana" });
  assert.ok(plana.includes(MULTI) && plana.includes(PLANA) && !plana.includes(ARKE));
});

test("productsForRoom: РАВЕНСТВО строк было бы неверно — 14931 (массив из 5) не равен 'Arke'", () => {
  /* явный якорь против регресса «productSeries(item) === collection»: строковое сравнение
     массива серий с названием никогда не истинно, мультиколлекционная накладка выпала бы. */
  assert.notStrictEqual(MULTI.series, "Arke");
  assert.ok(productsForRoom([MULTI], { collection: "Arke" }).length === 1);
});

/* productCollections сортирует по локали ru — селектор «Коллекция накладок» должен идти по
   алфавиту, а не в порядке появления серий в прайсе. На синтетической фикстуре выше серии уже
   перечислены по алфавиту, поэтому мутация «убрать .sort» на ней НЕЗАМЕТНА (список тот же).
   Ловим её на НАСТОЯЩЕМ каталоге VIMAR, где порядок прайса ≠ алфавит:
     порядок появления в js/catalog-vimar.js:
       ["Neve Up","Plana","Arke","Arke Fit","Eikon Evo","Eikon Exe","Eikon Tactil","Eikon Vintage","Eikon Flat"]
     после сортировки:
       ["Arke","Arke Fit","Eikon Evo","Eikon Exe","Eikon Flat","Eikon Tactil","Eikon Vintage","Neve Up","Plana"]
   Эти два списка различимы посимвольно — мутация «убрать sort» обязана краснеть. */
test("productCollections: реальный каталог — коллекции по алфавиту, а не в порядке прайса", () => {
  const win = {};
  const jsDir = path.join(__dirname, "..", "js");
  vm.runInNewContext(fs.readFileSync(path.join(jsDir, "catalog-vimar.js"), "utf8"), { window: win });
  const frames = win.EP_VIMAR_CATALOG.products.filter(p => p.kind === "frame" && p.active);

  const got = productCollections(frames);
  const alpha = ["Arke", "Eikon Evo", "Eikon Exe", "Eikon Flat", "Eikon Tactil", "Eikon Tondo", "Eikon Vintage", "Linea", "Neve Up", "Plana"];
  assert.deepEqual(got, alpha, "селектор коллекций идёт по алфавиту (ru-RU)");
  // якорь: порядок прайса заведомо ДРУГОЙ — иначе тест не различал бы наличие sort
  const priceOrder = ["Neve Up", "Plana", "Arke", "Arke Fit", "Eikon Evo", "Eikon Exe", "Eikon Tactil", "Eikon Vintage", "Eikon Flat"];
  assert.notDeepEqual(got, priceOrder, "порядок прайса ≠ алфавит — на этой паре и держится проверка sort");
});

test("productsForRoom: сравнение коллекции РЕГИСТРОЗАВИСИМО — 'arke' не подменяет 'Arke'", () => {
  /* ЗАДУМАННОЕ поведение (js/catalog.js): collection всегда приходит из productCollections, регистр
     заведомо совпадает с series товара, поэтому нормализация регистра НЕ делается (в отличие от
     compatibleMechanisms). Иной регистр в room.collection (старый/правленый проект) до сюда НЕ
     доходит: EPRoom.roomCollection валидирует значение по списку каталога и отбраковывает мусор
     любого вида в null («коллекция не задана») ещё раньше — на null criteria.collection пуст,
     фильтра нет выше по строке. Поэтому пустого результата и деградации через фолбэк
     collectionFramePool на текущем коде НЕ возникает (ветка pool.length?pool:allFrames не
     исполняется). Регистрозависимость productsForRoom оставлена НАМЕРЕННО — но её роль иная:
     страховка от тихой подмены состава на случай, если источник списка когда-нибудь разойдётся с
     этим фильтром, а не «штатная деградация». Фиксируем контраст 'arke' vs 'Arke'. */
  assert.equal(productsForRoom(CATALOG, { collection: "arke" }).length, 0, "иной регистр не находит ничего");
  assert.ok(productsForRoom(CATALOG, { collection: "Arke" }).length > 0, "точный регистр находит коллекцию");
});

/* --- ОТДЕЛКА НАКЛАДКИ КОМНАТЫ (E14): productFacingValues + productsForRoom по материал/форма/цвет --- */
const FR = (id, over) => Object.assign({ id, series: ["Arke"], name: "рамка " + id }, over);
const FACING_CATALOG = [
  FR(1, { frameMaterial: "Металл", frameShape: "Скруглённая", frameColor: "Никель матовый" }),
  FR(2, { frameMaterial: "Металл", frameShape: "Классическая", frameColor: "Титан матовый" }),
  FR(3, { frameMaterial: "Технополимер", frameShape: "Классическая", frameColor: "Белая матовая" }),
  FR(4, { series: ["Plana"], frameMaterial: "Стекло", frameShape: "Скруглённая", frameColor: "Никель матовый" }),
];

test("productFacingValues: восходящий список различных значений признака (для селектора комнаты)", () => {
  assert.deepEqual(productFacingValues(FACING_CATALOG, "frameMaterial"), ["Металл", "Стекло", "Технополимер"]);
  assert.deepEqual(productFacingValues(FACING_CATALOG, "frameShape"), ["Классическая", "Скруглённая"]);
  assert.deepEqual(productFacingValues(FACING_CATALOG, "frameColor"), ["Белая матовая", "Никель матовый", "Титан матовый"]);
  assert.deepEqual(productFacingValues([], "frameColor"), []);
  // товар без признака в список не попадает (пустое не считается значением)
  assert.deepEqual(productFacingValues([{ id: 9 }], "frameColor"), []);
});

test("productsForRoom: отбор по материалу накладки — равенство строк, лишний вид отсеян", () => {
  const metal = productsForRoom(FACING_CATALOG, { frameMaterial: "Металл" });
  assert.deepEqual(metal.map(p => p.id), [1, 2], "остаются только металлические накладки");
});

test("productsForRoom: критерии отделки И коллекция складываются В И-цепочку", () => {
  // Металл + Скруглённая + цвет «Никель матовый» + коллекция Arke → только рамка 1 (рамка 4 — Plana)
  const out = productsForRoom(FACING_CATALOG, {
    collection: "Arke", frameMaterial: "Металл", frameShape: "Скруглённая", frameColor: "Никель матовый" });
  assert.deepEqual(out.map(p => p.id), [1]);
  // тот же цвет без коллекции даёт и Plana-рамку 4
  const byColor = productsForRoom(FACING_CATALOG, { frameColor: "Никель матовый" });
  assert.deepEqual(byColor.map(p => p.id), [1, 4]);
});

test("productsForRoom: невозможное сочетание отделки → ПУСТОЙ список (не весь каталог)", () => {
  // Стекло бывает только Скруглённое (рамка 4); Стекло+Классическая не существует → []
  const out = productsForRoom(FACING_CATALOG, { frameMaterial: "Стекло", frameShape: "Классическая" });
  assert.deepEqual(out, [], "сочетание без накладок обязано дать пусто, а не подмену каталогом");
});

test("productsForRoom: пустой признак отделки НЕ сужает (null/отсутствие ключа игнорируются)", () => {
  assert.deepEqual(productsForRoom(FACING_CATALOG, { frameMaterial: null, frameShape: null, frameColor: null }).map(p => p.id),
    [1, 2, 3, 4], "все null → фильтра нет, весь список");
});

/* --- МОНТАЖНЫЙ СТАНДАРТ КОМНАТЫ (встреча 24.08 §4.1): productStandards + standardLabel +
   предикат standard в productsForRoom ---------------------------------------------------
   Смысл значений поля standard накладки: "IT" — итальянский, "DE" — немецкий, "BOTH" —
   универсальная (садится и туда, и туда). Человек выбирает физический стандарт коробки (IT|DE);
   универсальная накладка годна под ЛЮБОЙ выбор. Ошибка «standard===выбор» молча срезала бы из
   немецкой выборки все серии без DE-накладок — здесь это и фиксируем числами и на синтетике. */
const { productStandards, standardLabel } = require("../js/catalog.js");

const STD_CATALOG = [
  { id: 1, series: ["Arke"],  standard: "IT",   name: "итальянская Arke" },
  { id: 2, series: ["Arke"],  standard: "DE",   name: "немецкая Arke" },
  { id: 3, series: ["Arke"],  standard: "BOTH", name: "универсальная Arke" },
  { id: 4, series: ["Plana"], standard: "IT",   name: "итальянская Plana" },
  { id: 5, series: ["Plana"], standard: "BOTH", name: "универсальная Plana" }
];

test("productStandards: варианты выбора — итальянский/немецкий; BOTH раскрывается в ОБА, но сам вариантом не приходит", () => {
  assert.deepEqual(productStandards(STD_CATALOG), ["DE", "IT"], "IT + DE присутствуют; BOTH сам вариантом не становится");
  // каталог совсем без DE-накладок, но с универсальной — «немецкий» всё равно предлагается (BOTH годна)
  assert.deepEqual(productStandards([{ standard: "IT" }, { standard: "BOTH" }]), ["DE", "IT"]);
  // только IT — «немецкий» не предлагаем (годной под него накладки нет)
  assert.deepEqual(productStandards([{ standard: "IT" }]), ["IT"]);
  assert.deepEqual(productStandards([]), []);
  assert.deepEqual(productStandards([{ id: 9 }]), [], "накладка без поля standard в список не добавляет ничего");
});

test("standardLabel: код → человеческое слово; ЕДИНСТВЕННЫЙ перевод (незнакомое — как есть)", () => {
  assert.equal(standardLabel("IT"), "итальянский");
  assert.equal(standardLabel("DE"), "немецкий");
  assert.equal(standardLabel("BOTH"), "BOTH", "универсальный не выбирается — до подписи не доходит, код возвращаем как есть");
  assert.equal(standardLabel(undefined), "", "нет значения → пустая строка, а не «undefined»");
});

test("productsForRoom: выбор стандарта пропускает свои накладки И УНИВЕРСАЛЬНЫЕ (BOTH годна под оба)", () => {
  const it = productsForRoom(STD_CATALOG, { standard: "IT" });
  assert.deepEqual(it.map(p => p.id), [1, 3, 4, 5], "итальянский: IT-накладки + все универсальные");
  const de = productsForRoom(STD_CATALOG, { standard: "DE" });
  assert.deepEqual(de.map(p => p.id), [2, 3, 5], "немецкий: DE-накладка + все универсальные (итальянских НЕТ)");
});

test("productsForRoom: РАВЕНСТВО standard===выбор было бы неверно — универсальная (BOTH) выпала бы из обеих выборок", () => {
  // якорь против регресса «item.standard === c.standard»: универсальная накладка обязана быть в IT И в DE
  const universal = STD_CATALOG.find(p => p.standard === "BOTH");
  assert.ok(productsForRoom([universal], { standard: "IT" }).length === 1, "универсальная проходит под итальянский");
  assert.ok(productsForRoom([universal], { standard: "DE" }).length === 1, "универсальная проходит и под немецкий");
});

test("productsForRoom: стандарт НЕ задан → фильтра нет (старый проект без room.standard — выдача как раньше)", () => {
  assert.deepEqual(productsForRoom(STD_CATALOG, { standard: null }).map(p => p.id), [1, 2, 3, 4, 5]);
  assert.deepEqual(productsForRoom(STD_CATALOG, {}).map(p => p.id), [1, 2, 3, 4, 5], "пустой критерий — весь список");
});

test("productsForRoom: стандарт складывается В И-цепочку с коллекцией/отделкой", () => {
  // немецкий + серия Plana → только универсальная Plana (id 5): итальянская Plana (id 4) отсеяна стандартом
  assert.deepEqual(productsForRoom(STD_CATALOG, { standard: "DE", collection: "Plana" }).map(p => p.id), [5]);
});

/* --- РЕАЛЬНЫЙ каталог VIMAR: числа выбора стандарта (замерено продакшн-функциями) ---
   Если перезалить прайс — тест упадёт осмысленно, а не молча пропустит смену состава. Обогащение
   стандартом делает data.js (catalog-vimar.js → catalog-vimar-attrs.js → data.js), как в браузере. */
test("реальный каталог: IT → 1275 из 1627, DE → 625, стандарта нет → 1627; под немецким 4 IT-only серии уходят", async () => {
  const win = {};
  const ctx = vm.createContext({ window: win, structuredClone });
  const jsDir = path.join(__dirname, "..", "js");
  for (const f of ["catalog-vimar.js", "catalog-vimar-attrs.js", "data.js"]) {
    vm.runInContext(fs.readFileSync(path.join(jsDir, f), "utf8"), ctx, { filename: f });
  }
  const frames = (await win.DataService.getProducts()).filter(p => p.kind === "frame" && p.active);
  assert.equal(frames.length, 1627, "активных накладок всего");
  // Распределение по стандарту. Решение владельца 19.10: 34 герметичные крышки/накладки IP44/IP55
  // группы «Накладной или Гермитичный монтаж» ВЕРНУЛИСЬ в накладки (kind=frame). Стандарт у всех 34
  // проставлен: 12 (Plana 14931*/14932* → BOTH, 14943*/14944* → IT) из каталога 732ae3a, 22 новых
  // (Neve Up/Linea и 2 Plana) — ручной разметкой tools/data/frame-standard-overrides.json, сверено
  // владельцем по vimar.com (2M → BOTH, 3/4M → IT). UNKNOWN среди активных накладок нет.
  const byStd = frames.reduce((m, f) => (m[f.standard] = (m[f.standard] || 0) + 1, m), {});
  assert.deepEqual(byStd, { IT: 1002, DE: 352, BOTH: 273 }, "IT 1002 + DE 352 + BOTH 273 = 1627; все накладки со стандартом");

  const itPool = productsForRoom(frames, { standard: "IT" });
  const dePool = productsForRoom(frames, { standard: "DE" });
  assert.equal(itPool.length, 1275, "итальянский: 1002 IT + 273 универсальных");
  assert.equal(dePool.length, 625, "немецкий: 352 DE + 273 универсальных");
  assert.equal(productsForRoom(frames, {}).length, 1627, "стандарт не выбран — весь каталог");

  // Коллекций в каталоге 10. Под ИТАЛЬЯНСКИМ присутствуют все 10. Под НЕМЕЦКИМ остаётся 6:
  // 4 серии (Eikon Flat/Tactil/Tondo/Vintage) в файле заказчика имеют ТОЛЬКО итальянские
  // накладки — ни своих DE, ни универсальных BOTH, — поэтому под немецкий они честно уходят.
  // Это данные заказчика, а не поведение кода: прежний каталог держал все серии на BOTH.
  const all = productCollections(frames);
  assert.equal(all.length, 10);
  assert.equal(productCollections(itPool).length, 10, "итальянский — все 10 серий на месте");
  const deColls = productCollections(dePool);
  assert.equal(deColls.length, 6, "немецкий — остаётся 6 серий (4 IT-only уходят)");

  // именно эти 4 серии в файле заказчика без DE и без универсальных накладок → под немецкий исчезают
  for (const coll of ["Eikon Flat", "Eikon Tactil", "Eikon Tondo", "Eikon Vintage"]) {
    assert.ok(all.includes(coll), `${coll}: в каталоге есть`);
    assert.ok(!deColls.includes(coll), `${coll}: под немецкий отсутствует (нет ни DE, ни BOTH накладок)`);
  }
  // остальные 6 серий под немецкий на месте
  for (const coll of ["Arke", "Eikon Evo", "Eikon Exe", "Linea", "Neve Up", "Plana"]) {
    assert.ok(deColls.includes(coll), `${coll}: под немецкий держится`);
  }

  // селектор стандарта каталога — ровно два человеческих варианта
  assert.deepEqual(productStandards(frames), ["DE", "IT"]);
  assert.deepEqual(productStandards(frames).map(standardLabel), ["немецкий", "итальянский"]);
});

/* Поведенческий тест сборки spec блока «план с бирками» (app.js → planLabelsSpec).
   Функция-связка: читает state/DOM и решает, ЧТО отдать чистому EPPlanLabels. Структурные
   *Wiring-тесты ловят удаление строки, но не смену смысла, поэтому исполняем НАСТОЯЩИЙ текст
   planLabelsSpec из app.js в vm-стенде (helpers/appStand). Проверяем ровно новый контракт:
   подложка опциональна и не идёт в документ при «скрыта», помещения (контурные и без контура)
   передаются, пустой проект даёт null. */
const test = require("node:test");
const assert = require("node:assert/strict");
const stand = require("./helpers/appStand.js");
const { polygonCentroid, roomLabelPoint, roomNamePoint } = require("../js/geometry.js");
const EPLightingGroups = require("../js/lightingGroups.js");
const EPLightingByRoom = require("../js/lightingByRoom.js");

/* Контекст vm: ровно те имена, что planLabelsSpec берёт из лексики app.js. planImageForDoc
   подменяем маркером «IMG» — саму перекодировку подложки проверяет не этот тест. */
function makeCtx(over) {
  over = over || {};
  const img = Object.assign({ src: "data:x", naturalWidth: 800, naturalHeight: 600 }, over.img || {});
  const state = Object.assign({ planLoaded: true, planVisibility: "show", posts: [], rooms: [] }, over.state || {});
  return {
    state,
    $: id => (id === "planImage" ? img : null),
    canvas: { clientWidth: 1000, clientHeight: 700 },
    POST_ICON_HALF: 15,
    polygonCentroid,
    roomLabelPoint,
    roomNamePoint,
    EPLightingGroups,
    EPLightingByRoom,
    planImageForDoc: () => "IMG"
  };
}
/* planLabelsSpec теперь зовёт настоящий postsForGroupLinks (сборка постов с группами — одна на
   документ и холст), поэтому режем и исполняем обе функции в общем контексте. */
const spec = ctx => stand.run(["postsForGroupLinks", "planLabelsSpec"], ctx)();

const SQUARE = [{ x: 0, y: 0 }, { x: 100, y: 0 }, { x: 100, y: 100 }, { x: 0, y: 100 }];

test("скрытая подложка (planVisibility=hide) в документ не передаётся", () => {
  const s = spec(makeCtx({ state: { planVisibility: "hide", posts: [{ number: 1, x: 10, y: 20 }] } }));
  assert.notEqual(s, null, "блок остаётся: пост есть");
  assert.equal(s.imageUrl, undefined, "подложка скрыта — imageUrl не передан");
  assert.equal(s.natW, undefined, "размеры подложки тоже не передаются");
});

test("бледная подложка (dim) идёт как обычная", () => {
  const s = spec(makeCtx({ state: { planVisibility: "dim", posts: [{ number: 1, x: 10, y: 20 }] } }));
  assert.equal(s.imageUrl, "IMG", "dim — это рабочий вид, документ подложку получает");
  assert.equal(s.natW, 800);
});

test("блок строится без подложки: план не загружен, но есть помещение", () => {
  const s = spec(makeCtx({ state: { planLoaded: false, rooms: [{ name: "Кухня", polygon: SQUARE }] } }));
  assert.notEqual(s, null, "нет подложки — блок всё равно собран");
  assert.equal(s.imageUrl, undefined, "подложки нет — imageUrl не передан");
  assert.equal(s.rooms.length, 1, "помещение отдано");
});

test("контурное помещение отдаётся с полигоном и якорем-центроидом (выпуклый — прежняя точка)", () => {
  const s = spec(makeCtx({ state: { rooms: [{ name: "Кухня", polygon: SQUARE }] } }));
  const r = s.rooms[0];
  assert.deepEqual(r.polygon, SQUARE, "контур передан как есть");
  const c = polygonCentroid(SQUARE);
  assert.equal(r.x, c.x, "якорь подписи по X — центроид контура (выпуклый: roomLabelPoint = центроид)");
  assert.equal(r.y, c.y, "якорь подписи по Y — центроид контура");
});

/* В10: у вогнутого контура (Г-образного) среднее вершин лежит ВНЕ комнаты — имя в документе берётся
   через roomNamePoint (точку визуального центрирования = сам полюс), а не «сырой» центроид и НЕ якорь
   экранной таблички (иначе в узком коридоре имя ушло бы за стену). */
const GAMMA = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 40 }, { x: 40, y: 40 }, { x: 40, y: 300 }, { x: 0, y: 300 }];
test("вогнутое (Г-образное) помещение: имя в документе — в точке визуального центрирования (полюс), не центроид", () => {
  const s = spec(makeCtx({ state: { rooms: [{ name: "Коридор", polygon: GAMMA }] } }));
  const r = s.rooms[0];
  const { pointInPolygon } = require("../js/geometry.js");
  const c = polygonCentroid(GAMMA);
  assert.equal(pointInPolygon(c.x, c.y, GAMMA), false, "среднее вершин Г-комнаты — вне контура (иначе тест бессмыслен)");
  const nm = roomNamePoint(GAMMA);
  assert.equal(r.x, nm.x, "точка имени по X — roomNamePoint (полюс)");
  assert.equal(r.y, nm.y, "точка имени по Y — roomNamePoint");
  assert.equal(pointInPolygon(r.x, r.y, GAMMA), true, "имя стоит внутри контура коридора");
  assert.notEqual(r.x, roomLabelPoint(GAMMA).x, "это НЕ якорь экранной таблички (тот сдвинут на −(20,10))");
});

/* В10 п.2: узкий коридор (30 px). Имя в документе = полюс (внутри), и оно НЕ равно якорю экранной
   таблички: документ центрирует имя translate(−50%) прямо по точке, экранного сдвига −45/−16 у него
   нет, поэтому имя = якорь + (10,2). Мутация «брать для документа якорь таблички» краснит здесь. */
const GAMMA30 = [{ x: 0, y: 0 }, { x: 300, y: 0 }, { x: 300, y: 30 }, { x: 30, y: 30 }, { x: 30, y: 300 }, { x: 0, y: 300 }];
test("узкий коридор 30 px: имя в документе внутри контура и сдвинуто от якоря таблички на (10,2)", () => {
  const s = spec(makeCtx({ state: { rooms: [{ name: "Коридор", polygon: GAMMA30 }] } }));
  const r = s.rooms[0];
  const { pointInPolygon } = require("../js/geometry.js");
  assert.equal(pointInPolygon(r.x, r.y, GAMMA30), true, "имя (roomNamePoint) — внутри узкого коридора");
  const anchor = roomLabelPoint(GAMMA30);
  assert.equal(r.x, anchor.x + 10, "имя по X = якорь таблички + 10 (документ не берёт якорь как есть)");
  assert.equal(r.y, anchor.y + 2, "имя по Y = якорь таблички + 2");
});

test("комната без контура не теряется: подпись по seedX/seedY", () => {
  const s = spec(makeCtx({ state: { posts: [{ number: 1, x: 5, y: 5 }], rooms: [{ name: "Т", x: 100, y: 50, seedX: 120, seedY: 60 }] } }));
  const r = s.rooms[0];
  assert.equal(r.polygon, undefined, "контура у неё нет");
  assert.equal(r.x, 120, "якорь подписи по X из seedX");
  assert.equal(r.y, 60, "якорь подписи по Y из seedY");
});

test("комната без контура и без seed: фолбэк x+55 / y+18", () => {
  const s = spec(makeCtx({ state: { rooms: [{ name: "Т", x: 100, y: 50 }] } }));
  assert.equal(s.rooms[0].x, 155, "фолбэк якоря по X");
  assert.equal(s.rooms[0].y, 68, "фолбэк якоря по Y");
});

test("пустой проект (ни постов, ни помещений) — spec === null", () => {
  assert.equal(spec(makeCtx({ state: { posts: [], rooms: [] } })), null);
});

/* Группы света поста (часть 1b): planLabelsSpec обязан отдать по каждой клавише её группу — ключ
   и печатное имя, — а модуль по ним строит подпись у бирки и линию между постами группы. */

test("группы света поста уходят в spec ключом и печатным именем", () => {
  const s = spec(makeCtx({ state: { posts: [{ number: 1, x: 10, y: 20, keyGroups: ["Кухня", "", "Кухня-бра"] }] } }));
  const g = s.posts[0].groups;
  /* g создан внутри vm-реалма стенда — deepStrictEqual спотыкался бы о чужой Array.prototype;
     примитивы сравниваем поэлементно (они сравнимы между реалмами). */
  assert.equal(g.length, 2, "пустая клавиша группы не даёт, две назначенные — две группы");
  assert.equal(g[0].label, EPLightingGroups.normalizeGroup("Кухня"), "печатное имя первой группы");
  assert.equal(g[1].label, EPLightingGroups.normalizeGroup("Кухня-бра"), "печатное имя второй группы");
  assert.equal(g[0].key, "", "без № проходной ключ пуст — пунктир не рисуется");
});

test("«№ 5 » и «5» — ОДИН непустой ключ связи; без № проходной ключ пуст (пунктира нет)", () => {
  /* Связь задаётся только через № проходной: пробелы нормализуются и дают общий непустой ключ,
     а одинаковые названия в keyGroups без № проходной не дают ключа связи. */
  const s = spec(makeCtx({ state: { posts: [
    { number: 1, x: 0, y: 0, keyGroups: ["Кухня"], keyCrossNumbers: [" 5 "] },
    { number: 2, x: 50, y: 50, keyGroups: ["кухня "], keyCrossNumbers: ["5"] },
    { number: 3, x: 80, y: 0, keyGroups: ["Кухня"] }
  ] } }));
  assert.ok(s.posts[0].groups[0].key !== "", "с № проходной ключ связи непустой");
  assert.equal(s.posts[0].groups[0].key, s.posts[1].groups[0].key, "пробелы в № проходной — один ключ связи");
  assert.equal(s.posts[2].groups[0].key, "", "без № проходной название не создаёт ключ связи");
});

test("пост без назначенных групп не несёт поле groups", () => {
  const s = spec(makeCtx({ state: { posts: [
    { number: 1, x: 0, y: 0, keyGroups: ["", ""] },
    { number: 2, x: 5, y: 5 }
  ] } }));
  assert.equal(s.posts[0].groups, undefined, "все клавиши без группы — поля нет");
  assert.equal(s.posts[1].groups, undefined, "keyGroups вовсе нет — поля нет");
});

test("две клавиши одной группы в одном посте — одна связь, а не две", () => {
  const s = spec(makeCtx({ state: { posts: [{ number: 1, x: 0, y: 0, keyGroups: ["Зал", "зал"] }] } }));
  assert.equal(s.posts[0].groups.length, 1, "дубль ключа в посте схлопнут: пост в группе один");
});

/* Покомнатность связей (часть 1d): planLabelsSpec обязан положить в каждый пост КЛЮЧ КОМНАТЫ,
   посчитанный ТЕМ ЖЕ EPLightingByRoom.partitionNorm от post.roomId, что и расчёт денег. Модуль
   раскладки по этому ключу разводит одноимённые группы разных комнат. */

test("ключ комнаты кладётся в пост из post.roomId через partitionNorm", () => {
  const s = spec(makeCtx({ state: { posts: [{ number: 1, x: 10, y: 20, roomId: 5 }] } }));
  assert.equal(s.posts[0].room, EPLightingByRoom.partitionNorm(5), "ключ комнаты — partitionNorm(roomId)");
});

test("пост без комнаты (roomId===null) → корзина «без помещения»", () => {
  const s = spec(makeCtx({ state: { posts: [{ number: 1, x: 10, y: 20, roomId: null }] } }));
  assert.equal(s.posts[0].room, EPLightingByRoom.partitionNorm(null), "roomId=null → ключ «без помещения»");
});

test("число 1 и строка \"1\" как id комнаты — ОДНА комната", () => {
  /* Мутационная опора: если бы ключ считался сырым roomId, число и строка разошлись бы. */
  const s = spec(makeCtx({ state: { posts: [
    { number: 1, x: 0, y: 0, roomId: 1 },
    { number: 2, x: 5, y: 5, roomId: "1" }
  ] } }));
  assert.equal(s.posts[0].room, s.posts[1].room, "id 1 и \"1\" дают один ключ комнаты");
});

test("одноимённые группы в РАЗНЫХ комнатах получают разные ключи комнаты в spec", () => {
  /* Отдельный тест с реальными комнатами (старый «Кухня»/«кухня » — на постах без комнат). */
  const s = spec(makeCtx({ state: { posts: [
    { number: 1, x: 0, y: 0, roomId: 1, keyGroups: ["Кухня"] },
    { number: 2, x: 5, y: 5, roomId: 2, keyGroups: ["Кухня"] }
  ] } }));
  assert.equal(s.posts[0].groups[0].key, s.posts[1].groups[0].key, "имя группы одно — ключ группы совпал");
  assert.notEqual(s.posts[0].room, s.posts[1].room, "но комнаты разные — ключи комнат различаются");
});

/* Поворот ВСЕГО плана (Б3, ч.2б): planLabelsSpec обязан отдать state.worldAngle, иначе документ не
   узнает, что холст повёрнут, и КП выйдет неповёрнутым. Проверяем ПОВЕДЕНЧЕСКИ — исполняя настоящий
   текст planLabelsSpec в стенде. МУТАЦИЯ «spec не передаёт worldAngle» краснит первый assert. */
test("угол поворота всего плана (worldAngle) уходит в spec как есть", () => {
  const s = spec(makeCtx({ state: { worldAngle: 37, posts: [{ number: 1, x: 10, y: 20 }] } }));
  assert.equal(s.worldAngle, 37, "worldAngle передан в spec — документ повернёт план тем же углом");
});

test("worldAngle отдаётся и БЕЗ подложки (угол вращает и голую разметку)", () => {
  const s = spec(makeCtx({ state: { planLoaded: false, worldAngle: 90, rooms: [{ name: "Кухня", polygon: SQUARE }] } }));
  assert.equal(s.imageUrl, undefined, "подложки нет");
  assert.equal(s.worldAngle, 90, "но угол всё равно передан: контуры/бирки тоже поворачиваются");
});

test("старый проект без worldAngle: поле не появляется (layout трактует как 0)", () => {
  const s = spec(makeCtx({ state: { posts: [{ number: 1, x: 10, y: 20 }] } }));
  assert.equal(s.worldAngle, undefined, "нет поля — undefined, документ не поворачивается (совместимость)");
});

test("подложка из другого окна: печать совмещает повёрнутую отметку, контур и пост по сохранённому боксу", () => {
  const { layout } = require("../js/planLabels.js");
  // Кадр 800×400 помещается в смещённый бокс 400×300 как [100, 130, 400, 200].
  // Ориентир в 1/4 ширины и на половине высоты изначально в (200, 230).
  // Поворот подложки на 90° с коэффициентом 3/4 ставит его в (300, 155).
  const state = {
    planBox: { x: 100, y: 80, width: 400, height: 300 },
    planRotation: 90,
    worldAngle: 90,
    posts: [{ number: 17, x: 285, y: 140 }], // точка (300, 155) — центр бирки при полуразмере 15
    rooms: [{ polygon: [{ x: 300, y: 155 }, { x: 270, y: 200 }, { x: 340, y: 200 }] }]
  };
  const ctx = makeCtx({ state, img: { naturalWidth: 800, naturalHeight: 400 } });
  const first = layout(spec(ctx));
  const resized = layout(spec({ ...ctx, canvas: { clientWidth: 640, clientHeight: 724 } }));
  assert.deepEqual(resized, first, "координаты печати не зависят от размера открытого окна");
  assert.equal(first.imageTransform, "rotate(180deg) scale(0.75)");
  // После поворота всего плана на 90° отмеченная точка — (375, 230).
  // Видимый кадр подложки: [150, 155, 300, 150]; отметка приходится на (75%, 50%).
  const badge = first.badges[0];
  const corner = first.rooms[0].polygon[0];
  for (const point of [badge, corner]) {
    assert.ok(Math.abs(point.left - 75) < 1e-8, "ориентир на 75% ширины кадра");
    assert.ok(Math.abs(point.top - 50) < 1e-8, "ориентир на 50% высоты кадра");
  }
});

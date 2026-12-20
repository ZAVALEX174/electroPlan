/* Перенос пользовательских полей комнаты при пересчёте контуров.

   ЗАЧЕМ. Пересчёт помещений (detectRooms / detectRoomsML / buildRoomsFromLines) выбрасывает
   ВСЕ авто-комнаты (autoPolygon===true) и строит новые с новым uid("room_") и авто-именем
   «Комната N» / «Помещение N». Вместе с объектом гибнет всё, что человек ввёл руками — сейчас
   это ИМЯ и ПЛОЩАДЬ (набор имени, в отличие от правки вершин, не снимает autoPolygon). Этот
   модуль сопоставляет старые авто-комнаты с новыми по ГЕОМЕТРИИ и говорит оркестратору, какие
   пользовательские поля на какую новую комнату перенести. Само чтение state.rooms и запись
   полей остаются в app.js — здесь только чистое сопоставление, без state и без DOM.

   ЧТО ПЕРЕНОСИМ. Только введённое человеком: имя (если оно НЕ авто-формата), непустую площадь,
   схему электрики комнаты (room.lightingScheme — своя схема, отличная от проектной), монтажный
   стандарт (room.standard — IT/DE), коллекцию накладок (room.collection, E13), отделку накладок
   комнаты (room.frameMaterial/frameShape/frameColor, E14) и доп.варианты отделки (room.moreVariants,
   К8а — варианты 2..5 набора; вариант 1 едет плоскими полями). Список полей расширяется в
   normUserFields — правило сбора «ручного» держим в одной точке.
   НЕ переносим геометрию (polygon, seedX/seedY, x/y, roomSource) и id — они на то и
   пересчитываются, а привязка объектов к комнатам всё равно пересчитывается заново.

   ПРАВИЛО СОПОСТАВЛЕНИЯ (детерминированное, порядко-независимое). У каждой комнаты берём ТОЧКУ
   СОПОСТАВЛЕНИЯ — EPGeom.roomMatchPoint: центроид, когда он ВНУТРИ контура (выпуклые/прямоугольные),
   иначе полюс недоступности — точку ВНУТРИ вогнутого (Г/П-образного) контура. Раньше тут стоял голый
   центроид, а у Г/П-комнат он уезжает НАРУЖУ (среднее вершин вне контура), и двунаправленная проверка
   проваливалась ВСЕГДА: при любой пересборке такая комната получала новое id, авто-имя и пустые поля,
   теряя имя/площадь/схему/коллекцию/отделку (мотив В13). Пара «старая O — новая N» считается «той же
   областью», если точка O лежит внутри N И точка N лежит внутри O (двунаправленное попадание —
   симметричный признак, не зависящий от порядка входа), а меньшая из площадей составляет не меньше
   AREA_RATIO_MIN от большей (страховка: при полностью перерисованной планировке имена не налипают на
   несвязанные комнаты). Из всех прошедших пар берём взаимно-однозначное соответствие: сортируем
   кандидатов по близости площадей (лучший первым), тай-брейк — по ГЕОМЕТРИЧЕСКИМ ключам (точка
   сопоставления, затем площадь), а НЕ «кто первый во входе», и жадно назначаем, пропуская уже занятые
   O и N. Так одна старая не отдаёт имя двум новым и одна новая не берёт имена от двух старых.

   РАЗДЕЛЕНИЕ И СЛИЯНИЕ. Комнаты внутри каждого набора — разбиение плоскости, т.е. не перекрываются.
   Точка сопоставления лежит внутри СВОЕГО контура (гарантия roomMatchPoint), поэтому точка новой
   попадает максимум в одну старую, а точка старой — максимум в одну новую: двунаправленный признак сам
   даёт «один-к-одному». При РАЗДЕЛЕНИИ (одна старая → две новых) поля достаются тому фрагменту, внутрь
   которого попала точка сопоставления старой; второй фрагмент получает свежее авто-имя. При СЛИЯНИИ
   (две старых → одна новая) поля берутся у той старой, внутрь которой попала точка новой. Правило
   спорное, но устойчивое и объяснимое; жадное назначение с геометрическим тай-брейком добивает редкий
   вырожденный случай перекрытия. */
(() => {
"use strict";

/* Порог «осмысленности» совпадения по площади: меньшая комната пары должна быть не меньше
   четверти большей. Достаточно свободный, чтобы пережить неравные разделения/слияния, и
   достаточно строгий, чтобы сливер не украл имя у крупной комнаты (и наоборот). */
const AREA_RATIO_MIN = 0.25;

/* Геометрия берётся из EPGeom — не дублируем pointInPolygon/centroid/area. В браузере namespace
   уже загружен (geometry.js подключён раньше), в Node — резолвим через require. Можно передать
   свой geom аргументом (для тестов), но по умолчанию хватает глобального. */
function defaultGeom() {
  if (typeof window !== "undefined" && window.EPGeom) return window.EPGeom;
  if (typeof require !== "undefined") return require("./geometry.js");
  return null;
}

/* Нормализация отметок стен комнаты (К4в, room.wallKinds) живёт в EPRoomWalls — зовём ЕЁ, а не свою
   копию, чтобы «что такое валидная стена» было одним правилом (§7.1). Как defaultGeom: в браузере
   namespace уже загружен (roomWalls.js подключён раньше), в Node — через require; обе ветки
   опциональны, нет модуля → отметки не переносим (а не падаем). */
function roomWalls() {
  if (typeof window !== "undefined" && window.EPRoomWalls) return window.EPRoomWalls;
  if (typeof require !== "undefined") return require("./roomWalls.js");
  return null;
}

/* Варианты отделки комнаты (К8а, room.moreVariants) живут в EPRoomVariants — зовём ЕЁ, чтобы правило
   «что такое валидный вариант и сколько их» было одним (§7.1), без второй копии чистки/среза. Как
   defaultGeom/roomWalls: в браузере namespace уже загружен (roomVariants.js подключён раньше), в Node —
   через require; обе ветки опциональны, нет модуля → доп.варианты не переносим (а не падаем). */
function roomVariants() {
  if (typeof window !== "undefined" && window.EPRoomVariants) return window.EPRoomVariants;
  if (typeof require !== "undefined") return require("./roomVariants.js");
  return null;
}

/* Авто-имя — то, что пересчёт раздаёт сам: «Комната N» и «Помещение N». Такие имена переносить
   НЕЛЬЗЯ: они конфликтуют с нумерацией новых комнат и родят дубли. Правило распознавания живёт
   здесь одно (не размазано по вызывающим). «Новая комната» (ручная) сюда не входит намеренно —
   ручные комнаты пересчёт не трогает, источниками переноса они не бывают. */
function isAutoName(name) {
  return /^(Комната|Помещение)\s+\d+$/.test(String(name == null ? "" : name).trim());
}

/* Валидный полигон для сопоставления: замкнутый контур из ≥3 вершин. Вручную созданная комната
   полигона не имеет (её создают без него) — на такой функция не падает, просто не матчит. */
function hasPolygon(r) {
  return !!r && Array.isArray(r.polygon) && r.polygon.length >= 3;
}

/* Собираем «ручные» поля старой комнаты для переноса. Здесь же нормализация как в saveRoom:
   trim, пустое → не переносим (null). Имя авто-формата не переносим. Точка расширения: новые
   пользовательские поля комнаты добавлять сюда. */
function normUserFields(o) {
  const rawName = String(o.name == null ? "" : o.name).trim();
  const name = rawName && !isAutoName(rawName) ? rawName : null;
  const rawArea = String(o.area == null ? "" : o.area).trim();
  const area = rawArea ? rawArea : null;
  /* Схема электрики комнаты (её ввёл человек, autoPolygon это не снимает — как и имя/площадь).
     Переносим ТОЛЬКО непустую строку: отсутствие поля = «как в проекте» (EPRoom.roomLightingScheme),
     и материализовать его в значение при переносе нельзя — иначе комната, которая следовала за
     проектом, после первого же пересчёта контуров молча прибила бы к себе схему. Валидность id
     здесь не проверяем: список схем — забота представления, перенос обязан сохранить ровно то,
     что стоит в поле. */
  const rawScheme = o.lightingScheme;
  const lightingScheme = typeof rawScheme === "string" && rawScheme ? rawScheme : null;
  /* Коллекция накладок комнаты (room.collection, E13) — такое же введённое человеком поле, как
     схема: пересчёт контуров стирает авто-комнаты, и без переноса коллекция исчезала бы при
     каждой правке линий разметки — молчаливая потеря настройки. Переносим ТОЛЬКО непустую строку;
     отсутствие поля = «коллекция не задана», материализовать его нельзя. Валидность названия по
     каталогу здесь не проверяем — это забота представления, перенос сохраняет ровно то, что стоит
     (мёртвое значение отфильтрует уже EPRoom.roomCollection при чтении). */
  const rawCollection = o.collection;
  const collection = typeof rawCollection === "string" && rawCollection ? rawCollection : null;
  /* Монтажный стандарт комнаты (room.standard, IT/DE — решение владельца по В13: переносить). Это
     введённое человеком поле, как коллекция/отделка: задаёт, из какого стандарта конструктор предлагает
     накладки. Стандарт пропадает при пересборке у ВСЕХ форм (и у прямоугольных), поэтому переносим тем
     же правилом: непустая строка или null; отсутствие = «не задан», материализовать нельзя. Валидность
     стандарта по каталогу здесь не проверяем — забота представления. Каскад «смена стандарта сбрасывает
     серию/отделку» живёт в интерактивном мастере (framePicker), а не в записи поля, поэтому прямое
     присваивание при переносе его не задевает: восстанавливаем ровно то сочетание, что человек и задал. */
  const rawStandard = o.standard;
  const standard = typeof rawStandard === "string" && rawStandard ? rawStandard : null;
  /* Отделка накладки комнаты (E14: frameMaterial/frameShape/frameColor) — такие же введённые
     человеком поля, как коллекция: без переноса они исчезали бы при каждой правке линий разметки
     (scheduleRoomsFromLines пересобирает авто-комнаты). Переносим ТОЛЬКО непустую строку; отсутствие
     поля = «признак не задан», материализовать нельзя. Валидность по каталогу здесь не проверяем —
     мёртвое написание отсеет EPRoom.roomFrameFacing при чтении, как у коллекции. */
  const facing = (raw) => (typeof raw === "string" && raw ? raw : null);
  const frameMaterial = facing(o.frameMaterial);
  const frameShape = facing(o.frameShape);
  const frameColor = facing(o.frameColor);
  /* Отметки стен комнаты (К4в, room.wallKinds) — такое же введённое человеком поле, как коллекция:
     пересчёт контуров выбрасывает авто-комнаты, и без переноса отметки «бетон/ГКЛ» исчезали бы при
     каждой правке линий разметки (молчаливая потеря настройки, из-за которой предупреждение К4в
     перестало бы срабатывать). В отличие от строковых полей это МАССИВ: нормализуем единым правилом
     EPRoomWalls.normalizeKinds (валидные виды, без повторов) и переносим ТОЛЬКО непустой — пустой/нет
     поля = «отметки не заданы», материализовать нельзя. Новый массив (slice в normalizeKinds) —
     старая и новая комнаты его не делят. */
  const rw = roomWalls();
  const kindsArr = rw ? rw.normalizeKinds(o.wallKinds) : [];
  const wallKinds = kindsArr.length ? kindsArr : null;
  /* Доп.варианты отделки комнаты (К8а, room.moreVariants) — варианты 2..5 набора отделки. Вариант 1 уже
     уехал ПЛОСКИМИ полями выше (standard/collection/frameMaterial/frameShape/frameColor), а moreVariants —
     остальные варианты ТОЙ ЖЕ комнаты: при переносе они обязаны ехать ВМЕСТЕ с вариантом 1 (одна комната —
     один набор, варианты двух комнат не склеиваются — carry назначает один-к-одному по геометрии).
     Нормализацию (чистку мусора) и срез до пяти держим в одной точке EPRoomVariants.serialize(list) — то
     же правило, что при чтении вариантов; второй копии не плодим. serialize.list() кладёт вариант 1 в
     fields (его мы НЕ берём — он в плоских полях), а варианты 2..n — в moreVariants: ровно их и несём.
     Пусто/нет модуля → null: отсутствие поля = «доп.вариантов нет», материализовать нельзя (как wallKinds). */
  const rv = roomVariants();
  const mv = rv ? rv.serialize(rv.list(o)).moreVariants : [];
  const moreVariants = mv.length ? mv : null;
  return { name, area, lightingScheme, standard, collection, frameMaterial, frameShape, frameColor, wallKinds, moreVariants };
}

/* Есть ли в наборе полей хоть одно переносимое (не null). Одно правило «нести/помнить нечего» —
   и у carry (пара занята, но переноса не создаём), и у памяти В15 (набор без полей не запоминаем).
   Раздельные копии этого условия молча разъехались бы при добавлении нового поля в normUserFields. */
function hasAnyField(f) {
  return f.name != null || f.area != null || f.lightingScheme != null || f.standard != null
    || f.collection != null || f.frameMaterial != null || f.frameShape != null || f.frameColor != null
    || f.wallKinds != null || f.moreVariants != null;
}

/* carry(oldRooms, newRooms[, geom]) → массив переносов
   [{ toId, fromId, name, area, lightingScheme, standard, collection, frameMaterial, frameShape, frameColor, wallKinds, moreVariants }].
   Каждый перенос — на ОДНУ новую комнату (toId); каждое поле = значение для записи либо null, если оно
   не переносится (wallKinds — непустой нормализованный массив либо null; moreVariants — непустой массив
   вариантов 2..5 либо null). В массив попадают только пары, где переносить есть хоть что-то. geom по умолчанию —
   EPGeom (defaultGeom); из него берётся roomMatchPoint — точка сопоставления ВНУТРИ контура (В13). */
function carry(oldRooms, newRooms, geom) {
  geom = geom || defaultGeom();
  if (!geom) return [];
  const pointIn = geom.pointInPolygon, matchPoint = geom.roomMatchPoint, areaPx = geom.polygonAreaPx;

  /* Источники — только уничтожаемые авто-комнаты с валидным контуром. autoPolygon===false —
     это ручной контур (правка вершин), он пересчёт переживает и источником не бывает. */
  const sources = (oldRooms || []).filter(o => hasPolygon(o) && o.autoPolygon !== false);
  const targets = (newRooms || []).filter(hasPolygon);

  /* Кэшируем точку сопоставления (внутри контура) и площадь ОДИН раз на комнату — чтобы не считать в
     двойном цикле (В13 И5). У выпуклых точка = центроид, у Г/П — полюс недоступности (roomMatchPoint). */
  const srcMeta = sources.map(o => ({ room: o, c: matchPoint(o.polygon), a: areaPx(o.polygon) }));
  const dstMeta = targets.map(n => ({ room: n, c: matchPoint(n.polygon), a: areaPx(n.polygon) }));

  const cands = [];
  srcMeta.forEach(s => {
    dstMeta.forEach(d => {
      /* двунаправленное попадание точек сопоставления — симметричный, не зависящий от порядка признак */
      if (!pointIn(s.c.x, s.c.y, d.room.polygon)) return;
      if (!pointIn(d.c.x, d.c.y, s.room.polygon)) return;
      const ratio = s.a > 0 && d.a > 0 ? Math.min(s.a, d.a) / Math.max(s.a, d.a) : 0;
      if (ratio < AREA_RATIO_MIN) return;   /* страховка от прилипания к несвязанной области */
      cands.push({ s, d, ratio });
    });
  });

  /* Детерминированный порядок: ближе площади — раньше; тай-брейк по геометрическим ключам
     (точка сопоставления X, Y, затем площадь), а не по порядку входа. keyCmp сравнивает предвычисленные
     метрики, поэтому результат один и тот же при любой перестановке входных массивов. */
  cands.sort((A, B) => B.ratio - A.ratio || keyCmp(A.s, B.s) || keyCmp(A.d, B.d));

  const usedSrc = new Set(), usedDst = new Set(), out = [];
  cands.forEach(c => {
    if (usedSrc.has(c.s.room) || usedDst.has(c.d.room)) return;   /* один-к-одному */
    const f = normUserFields(c.s.room);
    /* пара занята в любом случае (один-к-одному), но перенос добавляем, только если есть что нести */
    if (!hasAnyField(f)) { usedSrc.add(c.s.room); usedDst.add(c.d.room); return; }
    usedSrc.add(c.s.room); usedDst.add(c.d.room);
    out.push({ toId: c.d.room.id, fromId: c.s.room.id, name: f.name, area: f.area, lightingScheme: f.lightingScheme,
      standard: f.standard, collection: f.collection, frameMaterial: f.frameMaterial, frameShape: f.frameShape, frameColor: f.frameColor, wallKinds: f.wallKinds, moreVariants: f.moreVariants });
  });
  return out;
}

/* Устойчивый геометрический ключ: точка сопоставления, затем площадь. Порядок входа не участвует. */
function keyCmp(a, b) {
  return a.c.x - b.c.x || a.c.y - b.c.y || a.a - b.a;
}

/* ПАМЯТЬ ПОЛЕЙ ИСЧЕЗНУВШИХ КОМНАТ (В15). Предел числа НАБОРОВ, которые память держит разом. Реальный
   план — десятки комнат; 64 с запасом покрывает «удалил стену → перерисовал» для всех, но не даёт
   памяти пухнуть без предела на бесконечной серии правок. При переполнении вытесняем СТАРЕЙШИЕ (FIFO,
   срез с начала): свежезабытые нужнее — их вот-вот перерисуют, а совсем старые уже вряд ли вернутся. */
const MEMORY_LIMIT = 64;

/* Запись из старого файла может быть неполной. Сохраняем порядок, floorId
   и неизвестные поля исправных записей, исходный снимок не меняем. */
function cleanMemory(memory) {
  if (!Array.isArray(memory)) return [];
  const clean = [];
  for (const entry of memory) {
    if (!hasPolygon(entry) || !entry.polygon.every(p => p && Number.isFinite(p.x) && Number.isFinite(p.y))) continue;
    const raw = entry.fields;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
    const fields = { ...raw };
    for (const key of ["name", "area", "lightingScheme", "standard", "collection", "frameMaterial", "frameShape", "frameColor"]) {
      if (key === "area" && typeof fields[key] === "number" && Number.isFinite(fields[key])) fields[key] = String(fields[key]);
      else if (fields[key] != null && typeof fields[key] !== "string") delete fields[key];
    }
    if (fields.wallKinds != null && !Array.isArray(fields.wallKinds)) delete fields.wallKinds;
    if (fields.moreVariants != null && !Array.isArray(fields.moreVariants)) delete fields.moreVariants;
    if (hasAnyField(fields)) clean.push({ ...entry, fields });
  }
  return clean;
}

/* reconcile(oldRooms, newRooms, memory[, geom]) → { transfers, memory }
   Расширяет carry ПАМЯТЬЮ исчезнувших комнат (В15). Мотив: удалили стену — контур комнаты разомкнулся,
   грани у неё больше нет, комната исчезает вместе с введёнными человеком полями; перерисовали стену —
   комната возвращается пустым «Помещение N». Один carry этого не лечит: между удалением и перерисовкой
   исходной комнаты уже нет в state.rooms, и переносить не с чего. Память хранит поля «растворившихся»
   комнат до их возвращения.

   ДВЕ ФАЗЫ, память — ДОБАВКА к carry, не замена:
     1) обычный carry(old→new) — БАЙТ-В-БАЙТ как раньше: пересборки, где ничего не исчезло и не слилось,
        дают ТОТ ЖЕ перенос (Ж3). Из его итога берём, кто из старых комнат С ПОЛЯМИ НЕ нашёл новую, —
        их поля уходят в память (комната удалена совсем или слилась с соседкой);
     2) записи ПАМЯТИ восстанавливаются на новые комнаты, которые в фазе 1 полей не получили
        (свежепостроенные «Помещение N»), — ТЕМ ЖЕ правилом, что carry (двунаправленное попадание точек
        ВНУТРЬ контуров + порог площади AREA_RATIO_MIN, назначение один-к-одному). Второй копии геометрии
        нет: те же pointInPolygon/roomMatchPoint/polygonAreaPx.

   ПОЧЕМУ НЕ ПУТАЮТСЯ ПОЛЯ (Ж2). Точка сопоставления лежит ВНУТРИ своего контура и привязывает набор к
   ГЕОМЕТРИЧЕСКОЙ ОБЛАСТИ, а не к комнате-объекту. При слиянии A+B→M одна из старых наследуется M через
   carry (по своей точке), ВТОРАЯ уходит в память со СВОИМ полигоном. При обратном разделении M→A'+B'
   carry возвращает наследницу в её фрагмент, а память — вторую в её фрагмент: набор приходит именно
   туда, где была его область, без перестановки. Комната без полей ничего не помнит; комната, чьи поля
   уже уехали в новую, в память не дублируется — иначе набор раздался бы дважды (Ж4).

   Память — чистые данные [{ polygon, fields }]; state и запись в state.rooms остаются в app.js. Здесь ни
   state, ни DOM: прежнюю память принимаем аргументом, обновлённую возвращаем — хранит и кладёт её в
   проект (переживает автосейв и перезагрузку) оркестратор. */
function reconcile(oldRooms, newRooms, memory, geom) {
  geom = geom || defaultGeom();
  memory = cleanMemory(memory);
  if (!geom) return { transfers: [], memory };
  const pin = geom.pointInPolygon, mpoint = geom.roomMatchPoint, apx = geom.polygonAreaPx;

  /* Фаза 1 — обычный перенос старая→новая, дословно (Ж3). */
  const transfers = carry(oldRooms, newRooms, geom);
  const usedTo = new Set(transfers.map(t => t.toId));     /* новые, уже получившие поля в фазе 1 */
  const usedFrom = new Set(transfers.map(t => t.fromId)); /* старые, чьи поля уже уехали в новую */

  /* В память — старые авто-комнаты С ПОЛЯМИ, не нашедшие новую (исчезли/слились). Ручные контуры
     (autoPolygon===false) пересчёт не трогает, источниками не бывают — их не помним (Ж6). */
  const fresh = [];
  (oldRooms || []).forEach(o => {
    if (!hasPolygon(o) || o.autoPolygon === false || usedFrom.has(o.id)) return;
    const f = normUserFields(o);
    if (!hasAnyField(f)) return;
    fresh.push({ polygon: o.polygon.map(p => ({ x: p.x, y: p.y })), fields: f });
  });

  /* Фаза 2 — восстановление из памяти на СВОБОДНЫЕ (не занятые фазой 1) новые комнаты. */
  const freeTargets = (newRooms || []).filter(n => hasPolygon(n) && !usedTo.has(n.id));
  const memMeta = memory.map((m, i) => ({ i, poly: m.polygon, fields: m.fields, c: mpoint(m.polygon), a: apx(m.polygon) }));
  const dstMeta = freeTargets.map(n => ({ room: n, c: mpoint(n.polygon), a: apx(n.polygon) }));
  const cands = [];
  memMeta.forEach(s => {
    dstMeta.forEach(d => {
      if (!pin(s.c.x, s.c.y, d.room.polygon)) return;   /* точка памяти внутри новой */
      if (!pin(d.c.x, d.c.y, s.poly)) return;           /* точка новой внутри полигона памяти (двунаправленно) */
      const ratio = s.a > 0 && d.a > 0 ? Math.min(s.a, d.a) / Math.max(s.a, d.a) : 0;
      if (ratio < AREA_RATIO_MIN) return;               /* тот же порог: набор не липнет к посторонней комнате (Ж4) */
      cands.push({ s, d, ratio });
    });
  });
  /* Тот же детерминированный порядок, что в carry: ближе площади — раньше, тай-брейк геометрический. */
  cands.sort((A, B) => B.ratio - A.ratio || keyCmp(A.s, B.s) || keyCmp(A.d, B.d));
  const usedMem = new Set(), usedDst = new Set();
  cands.forEach(c => {
    if (usedMem.has(c.s.i) || usedDst.has(c.d.room)) return;   /* один-к-одному: набор — не больше одной комнате (Ж4) */
    usedMem.add(c.s.i); usedDst.add(c.d.room);
    const f = c.s.fields;
    transfers.push({ toId: c.d.room.id, fromId: null, name: f.name, area: f.area, lightingScheme: f.lightingScheme,
      standard: f.standard, collection: f.collection, frameMaterial: f.frameMaterial, frameShape: f.frameShape, frameColor: f.frameColor, wallKinds: f.wallKinds, moreVariants: f.moreVariants });
  });

  /* Обновлённая память: НЕвыданные прежние записи (usedMem убирает розданные — запись забывается сразу
     после выдачи, иначе набор достался бы и второй раз) + свежезабытые. Предел — FIFO по старейшим. */
  const kept = memory.filter((_, i) => !usedMem.has(i));
  let next = kept.concat(fresh);
  if (next.length > MEMORY_LIMIT) next = next.slice(next.length - MEMORY_LIMIT);
  return { transfers, memory: next };
}

/* Допуск площади для признака «накрыта» (В16, п.3). Авто-комната считается накрытой поправленной, если
   её ПЛОЩАДЬ не больше площади поправленной с этим запасом. Дубль, построенный из тех же линий, по площади
   практически равен поправленной (их контуры совпадают; расхождение — лишь суб-пиксельное от склейки
   зазоров/упрощения, EPConfig.roomHealTol/roomSimplifyEps на рёбрах, что на комнате в тысячи px² даёт
   доли процента). 2% берём с большим запасом над этим шумом, но НАМНОГО меньше кратного разрыва «большая
   авто-комната против маленькой ручной внутри неё» (там отношение в разы). Так предохранитель пропускает
   дубль и НЕ даёт маленькой ручной «съесть» крупную авто-комнату, в которую она вложена. */
const AREA_COVER_TOL = 0.02;

/* Допуск «вершина лежит НА границе поправленной», px (В17 Н2). Дубль/половина поправленной комнаты и сама
   поправленная строятся из ОДНИХ линий разметки — их общие узлы это один и тот же склеенный узел планарного
   графа (EPConfig.roomWeldTol = 0.75), то есть совпадают почти точно. Вложенная же комната («санузел посреди
   зала») отстоит от границы зала на свой зазор — десятки/сотни px. 1 px уверенно отделяет совпавший узел от
   отстоящей вершины: больше weldTol (ложный «не делит» у дубля исключён), НАМНОГО меньше зазора вложенной. */
const BOUNDARY_TOUCH_TOL = 1;

/* АВТО-КОМНАТЫ, НАКРЫТЫЕ ПОПРАВЛЕННОЙ РУКАМИ (В16, решение владельца: «поправленная — главная, СО СВОИМ
   названием, схемой и ценой; второй комнаты поверх неё не появляется»). Пересчёт контуров ручные комнаты
   (autoPolygon===false) не трогает — они остаются в state.rooms, — но из тех же линий строит АВТО-комнаты
   ПОВЕРХ поправленной (её линии ведь никуда не делись). Это дубли её площади: если их оставить, пост
   привяжется к первой в state.rooms (поправленной), а дубль ещё и заберёт из памяти запись исчезнувшей
   комнаты. Функция говорит оркестратору, какие свежепостроенные авто-комнаты НЕ оставлять. Полей НЕ
   переносит: поправленная остаётся строго со своими — оркестратор исключает дубли ДО переноса/выдачи
   памяти, чтобы ничего не пропало (см. carryUserRoomFields).

   КРИТЕРИЙ «НАКРЫТА» по смыслу «поправленная накрывает авто-комнату»:
     1) точка СОПОСТАВЛЕНИЯ авто-комнаты (roomMatchPoint — гарантированно ГЛУБОКО ВНУТРИ неё) лежит внутри
        контура поправленной (pointInPolygon) — области совпадают, а не просто соприкасаются;
     2) площадь авто-комнаты ≤ площади поправленной·(1+AREA_COVER_TOL) — иначе это НЕ дубль, а крупная
        авто-комната, в которую вложена маленькая ручная: её съедать нельзя (п.3);
     3) авто-комната ДЕЛИТ ГРАНИЦУ с поправленной — хоть одна её вершина лежит на ребре поправленной
        (sharesBoundary, В17 Н2). Дубль и половина поправленной строятся из ТЕХ ЖЕ линий, что и она, —
        их рёбра совпадают с её рёбрами. А «комната внутри комнаты» (санузел посреди зала) границы зала
        не касается: её точка попадает внутрь зала и площадь мала (условия 1–2 выполнены), но без условия
        3 её молча съедало как дубль — вложенная комната со своим именем/схемой/ценой исчезала (В17 Н2).
   Вся геометрия — тот же EPGeom (второй копии нет). Если авто-комната накрыта сразу несколькими ручными
   (их контуры могут перекрываться после правки), берём самую ТЕСНУЮ (наименьшей площади), тай-брейк — по
   точке сопоставления ручной: порядок входа не участвует.

   УБИРАЕМ НЕ ВСЕ НАКРЫТЫЕ, А ТОЛЬКО «ТЕЛО» (В18, решение владельца 03.10). Когда человек дорисовал в
   поправленной комнате перегородку или чулан, пересчёт делит её площадь на НЕСКОЛЬКО граней: одну —
   остаток поправленной (её настоящий дубль) и мелкие (дорисованные части). Убрать нужно ТОЛЬКО грань-дубль
   каждой ручной; мелкие — это новые комнаты (перегородка/чулан), они остаются на плане отдельными (DoD:
   «нарисовали чулан — он появляется отдельной комнатой; дубля поверх не появляется»). «Тело» — грань, в
   которую попадает ТОЧКА СОПОСТАВЛЕНИЯ самой ручной (roomMatchPoint её контура), а НЕ просто крупнейшая
   грань (В20 п.4): при обычном делении центр ручной лежит в её бо́льшей части, но когда растянутая рука
   заходит на БО́ЛЬШУЮ соседнюю комнату (кухню растянули на гостиную), крупнейшей оказывается грань соседки —
   «крупнейшая» съедала бы её дублем, теряя имя/схему/цену соседки (DoD: «дубля поверх не появляется», но
   соседка остаётся своей комнатой). Прежнее «убрать все накрытые» прятало угловой чулан: он накрыт залом
   (точка внутри, площадь меньше, общая граница), и его молча съедало как дубль. Чистое «комната в комнате»
   (санузел посреди зала) границы не делит и в группу не попадает вовсе (условие 3), как и было в В17.

   Возвращает { dropIds }: id авто-комнат, которые оркестратор УБИРАЕТ из state.rooms (и из целей carry). */
/* Делит ли built-контур ГРАНИЦУ с manual: лежит ли хоть одна вершина built на ребре manual (в пределах
   BOUNDARY_TOUCH_TOL). У дубля/половины поправленной рёбра общие с ней (строились из тех же линий), у
   вложенной комнаты — нет ни одной общей точки. Расстояние считаем через geom.distancePointToSegment —
   второй реализации дистанции не заводим (В17 Н2). */
function sharesBoundary(builtPoly, manualPoly, dseg) {
  if (!dseg) return true;   /* нет дистанции в geom — не ослабляем прежнее поведение (накрыта, если 1–2) */
  for (const v of builtPoly) {
    for (let i = 0, j = manualPoly.length - 1; i < manualPoly.length; j = i++) {
      if (dseg(v.x, v.y, manualPoly[j].x, manualPoly[j].y, manualPoly[i].x, manualPoly[i].y) <= BOUNDARY_TOUCH_TOL) return true;
    }
  }
  return false;
}

function coveredByManual(manualRooms, builtRooms, geom) {
  geom = geom || defaultGeom();
  if (!geom) return { dropIds: [] };
  const matchPoint = geom.roomMatchPoint, pin = geom.pointInPolygon, apx = geom.polygonAreaPx;
  const dseg = geom.distancePointToSegment;
  const manuals = (manualRooms || []).filter(hasPolygon);
  const builts = (builtRooms || []).filter(hasPolygon);
  if (!manuals.length || !builts.length) return { dropIds: [] };
  const manMeta = manuals.map(m => ({ room: m, c: matchPoint(m.polygon), a: apx(m.polygon) }));

  /* Группируем накрытые built-грани по ТЕСНЕЙШЕЙ накрывающей ручной: у каждой ручной — свой список
     накрытых ею граней. Внутри группы (ниже) убираем только «ТЕЛО» — грань, в которой лежит точка
     сопоставления самой ручной (В18/В20). Храним host-мету (её точка сопоставления нужна ниже). */
  const groups = new Map();   /* mm.room → { host: mm, list: [{ room, a, c }] } */
  builts.forEach(b => {
    const c = matchPoint(b.polygon), ba = apx(b.polygon);
    let host = null;
    manMeta.forEach(mm => {
      if (!pin(c.x, c.y, mm.room.polygon)) return;          /* глубокая точка авто-комнаты внутри ручной */
      if (ba > mm.a * (1 + AREA_COVER_TOL)) return;         /* авто крупнее ручной — не дубль, а объемлющая */
      if (!sharesBoundary(b.polygon, mm.room.polygon, dseg)) return; /* не делит границу — это вложенная комната, не дубль (Н2) */
      /* самая тесная ручная (наименьшая площадь); тай-брейк по её точке сопоставления, не по входу */
      if (!host || mm.a < host.a || (mm.a === host.a && (mm.c.x - host.c.x || mm.c.y - host.c.y) < 0)) host = mm;
    });
    if (host) { const g = groups.get(host.room) || { host, list: [] }; g.list.push({ room: b, a: ba, c }); groups.set(host.room, g); }
  });

  /* Из накрытых каждой ручной граней убираем ТОЛЬКО ТЕЛО — грань, в которую попадает точка
     СОПОСТАВЛЕНИЯ самой ручной (roomMatchPoint её контура). Это её настоящий дубль; остальные грани
     (дорисованные перегородка/чулан — и частично накрытая СОСЕДНЯЯ комната) остаются своими.
     Раньше убирали КРУПНЕЙШУЮ грань — и когда растянутая рука заходила на БО́ЛЬШУЮ соседку (кухню
     растянули на гостиную), крупнейшей оказывалась грань соседки: её молча съедало дублем, пост в ней
     уходил в схему проекта, а имя/схема/цена соседки терялись (В20 п.4, ДЕНЬГИ+потеря данных). Грани —
     разбиение плоскости (не перекрываются), поэтому точку сопоставления содержит максимум одна —
     её и берём. Вырожденный случай «точка ровно на общем ребре граней, ни в одну не попала» (крайне
     редкий: равное прямое деление) гасим прежним правилом «крупнейшая», чтобы дубль всё же исчез;
     тай-брейк там по точке сопоставления грани, НЕ по порядку входа (§7.1). */
  const dropIds = [];
  groups.forEach(({ host, list }) => {
    const body = list.find(g => pin(host.c.x, host.c.y, g.room.polygon));
    if (body) { dropIds.push(body.room.id); return; }
    list.sort((A, B) => B.a - A.a || A.c.x - B.c.x || A.c.y - B.c.y);
    dropIds.push(list[0].room.id);
  });
  return { dropIds };
}

/* Двойной экспорт: браузеру — namespace (сборщика нет, PLAN 2.2),
   Node — module.exports для автотестов (PLAN 7.1). */
const api = { carry, reconcile, cleanMemory, isAutoName, coveredByManual };
if (typeof window !== "undefined") window.EPRoomCarry = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

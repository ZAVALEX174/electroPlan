/* План с бирками номеров постов для ПЕЧАТНЫХ документов (D9).

   ЗАЧЕМ. В эталонном «Расчёте ЭУИ» заказчика после титула идёт страница с планом, где у
   каждого поста висит бирка с его номером, и только потом таблица «№ / Наполнение /
   Модульность / Иллюстрация». Без этой страницы номер в таблице не с чем сверить: монтажник
   и клиент видят «пост № 7», но не знают, где он на объекте. Блок вставляется и в КП
   (offerPdf), и в лист монтажника всего проекта (installSheet) — один и тот же чертёж с
   одними и теми же номерами.

   ЧИСТЫЙ МОДУЛЬ, как offerPdf.js/installSheet.js/postImage.js: ни DOM, ни state, ни
   window.open. На вход — данные, на выход строка HTML с ИНЛАЙН-стилями (документ уходит в
   печать, внешнего CSS там нет). Поэтому вся геометрия бирок проверяется автотестом, не
   поднимая браузер.

   ГЕОМЕТРИЯ — ГЛАВНОЕ ЗДЕСЬ. Посты живут в МИРОВЫХ координатах холста (post.x/post.y).
   Зум и панораму вида компенсировать НЕ надо: это одна CSS-трансформация #canvas
   (applyView: translate(panX,panY) scale(scale)), в координаты объектов она не входит.
   Подложка плана вписана в сохранённый мировой бокс с object-fit:contain, то есть
   ЛЕТТЕРБОКСИТСЯ внутри него: у картинки свой отображаемый прямоугольник со сдвигом offX/offY.
   Чтобы бирка в документе встала ровно туда же, где она на экране, мировую точку надо
   перевести в долю ЭТОГО прямоугольника — та же математика, что в EPRoomSeg.mapPolygon,
   только в обратную сторону. Отсюда обязательные canvasW/canvasH в spec: без размера мирового
   бокса леттербокс не посчитать. canvasX/canvasY задают положение бокса относительно начала холста.

   ПОСТ ЗА ПРЕДЕЛАМИ ПОДЛОЖКИ — штатный случай (холст бесконечный: при отдалённом виде клик
   попадает в мировые координаты за краем картинки). Такие бирки не обрезаем и не притягиваем
   к краю — РАСШИРЯЕМ кадр документа так, чтобы в него вошли и подложка, и все бирки. Документ
   показывает ровно то же, что экран, а не выдуманное «в углу плана».

   ПОДЛОЖКА ОПЦИОНАЛЬНА. Замысел владельца: чертёж был лишь фоном, «чтобы по нему можно было
   обвести, а ориентироваться на нарисованное». Помещения штатно рисуются разметкой и БЕЗ
   картинки («Определить помещения по линиям»), и документ обязан их показать. Есть подложка —
   ложится фоном под контуры; нет — блок строится по контурам и биркам. Блок исчезает, только
   когда печатать нечего совсем: ни помещения, ни поста.

   spec = {
     imageUrl?,          // подложка (у нас всегда data-URL) — ОПЦИОНАЛЬНА, нет её — блок без фона
     natW?, natH?,       // НАТУРАЛЬНЫЕ размеры подложки (img.naturalWidth/naturalHeight)
     canvasW?, canvasH?, // размеры мирового бокса подложки
     canvasX?, canvasY?, // начало мирового бокса подложки, по умолчанию (0,0)
     posts: [ { number, x, y, groups?: [{ key, label }] } ],
       //  x/y — мировая ТОЧКА поста (центр иконки, не левый угол);
       //  groups — ГРУППЫ СВЕТА, которыми пост управляет (по клавишам). key — уже приведённый
       //  ключ группы (тем же EPLightingGroups.groupKeyOf, что и расчёт: «Кухня» и «кухня » — один
       //  ключ), label — печатное имя. Ключ здесь НЕ нормализуем повторно (второй копии правила
       //  нет): по нему лишь собираем посты одной группы для подписи у бирки и линии между ними.
     rooms: [ { name, polygon?: [{x,y}], x?, y? } ],
       //  polygon — контур помещения в МИРОВЫХ точках (той же системе, что post.x/y);
       //  x/y — мировая точка ЯКОРЯ подписи (центроид у контурного, позиция подписи у
       //  комнаты без контура — созданной инструментом «T»: у неё есть только точка).
     title?, note?,                 // подписи блока
     maxWidthMm?, maxHeightMm?      // полезная площадь листа (по умолчанию A4 с полями)
   }
   deps = { esc(s) }.
   Возвращает строку HTML-секции либо "" (печатать нечего: ни помещений, ни постов). */
(() => {
"use strict";

/* Полезная площадь листа A4 в мм: 210×297 минус поля документов (16 мм в КП, 14 мм в листе
   монтажника) и минус место под заголовок с подписью. Кадр вписывается в ЭТИ габариты —
   иначе высокий (портретный) чертёж, растянутый на всю ширину страницы, не влезал бы по
   высоте и рвался бы пополам. Конкретный документ может прислать свои цифры. */
const DEF_MAX_W_MM = 176, DEF_MAX_H_MM = 224;
/* Поле вокруг крайних бирок в долях от большей стороны подложки: бирка рисуется кружком
   поверх точки, и без запаса крайняя из них наполовину вылезла бы за кадр. */
const PAD_RATIO = 0.015;
/* Диаметр бирки в пикселях документа. ФИКСИРОВАННЫЙ, а не в процентах кадра: номер должен
   оставаться читаемым и когда чертёж ужат до ширины страницы. */
const BADGE = 22, BADGE_BORDER = 2;

/* Число или NaN. Пустая строка, null и true/false — НЕ числа (Number("") === 0 подсунул бы
   бирку в угол плана вместо честного пропуска). */
const fin = v => (v === null || v === "" || typeof v === "boolean") ? NaN : Number(v);

/* Среднее по вершинам — запасной якорь подписи, когда app.js не прислал точку x/y у
   контурного помещения. Это НЕ площадной центроид (для вогнутых чуть смещён), но имени
   хватает: в приложении якорь всегда приходит извне готовым, сюда попадаем лишь как фолбэк. */
function meanPoint(poly) {
  let sx = 0, sy = 0;
  poly.forEach(p => { sx += p.x; sy += p.y; });
  return { x: sx / poly.length, y: sy / poly.length };
}

/* Порядок постов в цепочке связи группы. ОБЪЯСНИМЫЙ и СТАБИЛЬНЫЙ: по номеру поста по возрастанию —
   числовые раньше буквенных («В15»), внутри буквенных — коллацией с разбором цифр («В2» < «В10»),
   при равенстве — по входному индексу (ord). Так линия рисуется цепочкой (не «все со всеми») и не
   зависит от того, в каком порядке app.js подал посты; иначе картинка прыгала бы от входа. */
function cmpMember(a, b) {
  const na = Number(a.number), nb = Number(b.number);
  const aNum = a.number !== "" && a.number !== "?" && isFinite(na);
  const bNum = b.number !== "" && b.number !== "?" && isFinite(nb);
  if (aNum && bNum) return (na - nb) || (a.ord - b.ord);
  if (aNum !== bNum) return aNum ? -1 : 1;   /* числовые номера идут раньше буквенных */
  return String(a.number).localeCompare(String(b.number), "ru") || (a.ord - b.ord);
}

/* КТО С КЕМ СВЯЗАН И В КАКОМ ПОРЯДКЕ — ЕДИНСТВЕННАЯ копия правила связей групп света (§7.1
   HANDOFF: правило живёт в одной функции). Возвращает связи ОТРЕЗКАМИ в МИРОВЫХ координатах
   постов (x/y как пришли на вход), без всякой привязки к листу документа. Тем же расчётом
   пользуются оба потребителя: печатный план (layout ниже переводит мир→доли кадра) и рабочий
   холст приложения (app.js рисует отрезки прямо в координатах #canvas — зум/панораму снимает
   его CSS-трансформация).

   Посты одной группы собираем по ключу и соединяем ЦЕПОЧКОЙ в порядке cmpMember, а не «все со
   всеми»: при трёх и более местах клубок из полного графа превратил бы план в паутину. Группа с
   ОДНИМ местом линии не даёт — соединять нечего (подпись у бирки при этом остаётся, её собирает
   вызывающий). ПОКОМНАТНО: бакет цепочки — пара «комната + ключ группы», а не только ключ; иначе
   одноимённая «Кухня» на разных этажах сшилась бы в одну линию через весь проект. Ключ комнаты и
   ключ группы приходят готовыми (room / g.key) — второй нормализации здесь нет. В паре их отделяем
   переводом строки, которого нет ни в одном ключе: иначе склейка строк («a b»+«c» и «a»+«b c»)
   дала бы ложное совпадение бакетов.

   ⚠️ ПРОХОДНАЯ ПО НОМЕРУ — СКВОЗНАЯ ПО ПРОЕКТУ (владелец 13.09.2026). Связь по номеру человек
   задаёт ЯВНО, и она обязана соединять посты через границы комнат — иначе номер, придуманный ради
   связи «свет из разных мест», рвался бы на этаже. Для таких групп вызывающий ставит g.global:true,
   и комната из бакета уходит — цепочка строится ТЕМ ЖЕ ключом, что считает механизмы (buildRegistry
   тоже группирует проходную по номеру сквозно): линии и механизмы не расходятся (§7.1). Группы без
   флага (связь по имени) остаются покомнатными, как были.

   Вход — посты [{ number, x, y, room?, groups:[{ key, label, global? }] }]. Пост без координат или
   место без ключа группы в связь не идут — так же, как их отбрасывает layout. */
function groupChains(posts) {
  const byGroup = new Map();
  (Array.isArray(posts) ? posts : []).forEach((p, i) => {
    const o = p || {};
    const x = fin(o.x), y = fin(o.y);
    if (!isFinite(x) || !isFinite(y)) return;   /* пост без координат соединять некуда */
    const room = o.room == null ? "" : String(o.room);
    const number = (o.number === null || o.number === undefined || String(o.number).trim() === "") ? "?" : String(o.number);
    (Array.isArray(o.groups) ? o.groups : []).forEach(g => {
      const key = (g && g.key != null) ? String(g.key) : "";
      if (key === "") return;                   /* место без назначенной группы в связь не идёт */
      /* Проходная по номеру — сквозная (g.global): бакет без комнаты. Связь по имени — покомнатно. */
      const bucket = (g && g.global) ? ("\n" + key) : (room + "\n" + key);
      let m = byGroup.get(bucket);
      if (!m) { m = { members: [] }; byGroup.set(bucket, m); }
      m.members.push({ number, x, y, ord: i, key, label: (g && g.label != null) ? String(g.label) : "" });
    });
  });
  const links = [];
  byGroup.forEach(g => {
    if (g.members.length < 2) return;
    const chain = g.members.slice().sort(cmpMember);
    for (let i = 1; i < chain.length; i++) {
      const a = chain[i - 1], b = chain[i];
      links.push({ x1: a.x, y1: a.y, x2: b.x, y2: b.y, key: a.key, label: a.label });
    }
  });
  return links;
}

/* Геометрия блока в долях кадра — отдельно от вёрстки, чтобы проверять её тестом напрямую.
   Возвращает null, когда печатать нечего совсем (ни помещений, ни постов с координатами).
   Подложка опциональна: есть — идёт фоном, нет — кадр строится по контурам и биркам. */
function layout(spec) {
  const s = spec || {};

  /* Подложка теперь ОПЦИОНАЛЬНА (см. шапку файла). SVG без внутренних размеров даёт
     naturalWidth 0 — арифметика леттербокса ушла бы в NaN; такую подложку считаем
     отсутствующей, но блок из-за этого больше НЕ пропадаем: он строится без фона. */
  const imageUrl = typeof s.imageUrl === "string" ? s.imageUrl.trim() : "";
  const natW = fin(s.natW), natH = fin(s.natH);
  const cw = fin(s.canvasW), ch = fin(s.canvasH);
  const x = fin(s.canvasX), y = fin(s.canvasY);
  const boxX = Number.isFinite(x) ? x : 0, boxY = Number.isFinite(y) ? y : 0;
  const hasImage = !!imageUrl && [natW, natH, cw, ch].every(n => Number.isFinite(n) && n > 0);

  /* Та же геометрия бокса, что у подложки на холсте (object-fit:contain). */
  let img = null;
  if (hasImage) {
    const underlay = (typeof window !== "undefined" && window.EPPlanUnderlay)
      ? window.EPPlanUnderlay : require("./planUnderlay.js");
    const rect = underlay.contain({ x: boxX, y: boxY, width: cw, height: ch }, natW, natH);
    img = { offX: rect.x, offY: rect.y, dispW: rect.width, dispH: rect.height };
  }

  /* ПОВОРОТ ВСЕГО ПЛАНА (Б3, ч.2б). worldAngle на холсте вращает ВЕСЬ вид #canvas, поэтому документ
     обязан вывести план повёрнутым так же: запекаем поворот в КООРДИНАТЫ всех мировых точек (посты,
     контуры, якоря имён, точки линий групп, углы подложки) ДО расчёта кадра. Правило поворота точки
     — одна чистая функция EPViewport.rotatePoint (тем же знаком, что матрица вида холста: копии нет).
     Центр берём в боксе подложки, без неё — в начале координат. Выбор центра для поворота всего
     плана меняет лишь общий сдвиг, который снимается при кадрировании. worldAngle 0/нет оставляет
     исходные координаты, и документ
     остаётся байт-в-байт прежним. geo же отдаёт и bounds ниже — второго require не заводим. */
  const geo = (typeof window !== "undefined" && window.EPViewport)
    ? window.EPViewport : require("./viewport.js");
  const wa = fin(s.worldAngle);
  const worldAngle = isFinite(wa) ? wa : 0;
  const rcx = hasImage ? boxX + cw / 2 : 0, rcy = hasImage ? boxY + ch / 2 : 0;
  const rot = pt => geo.rotatePoint(pt, worldAngle, rcx, rcy);

  /* ПОВОРОТ ПОДЛОЖКИ. Фон в документе крутится на СУММУ углов: поворот всего плана (worldAngle)
     поверх поворота самого чертежа (planRotation, ч.1). УМЕНЬШАТЬ его под бокс надо только на
     planRotation (fitAngle шестым аргументом): worldAngle крутит весь вид, кадр документа под его
     углы расширяется сам (4 повёрнутых угла ниже). Центр трансформации — центр прямоугольника
     подложки (= центр бокса), его задаёт buildHtml (transform-origin). worldAngle=0 → сумма равна
     planRotation и вписывание по нему же → строка байт-в-байт прежняя (старый КП не меняется). */
  const rotate = (typeof window !== "undefined" && window.EPPlanRotate)
    ? window.EPPlanRotate : require("./planRotate.js");
  const planAngle = rotate.normalizeAngle(s.planRotation) || 0;
  const imageTransform = hasImage
    ? rotate.cssTransform(planAngle + worldAngle, natW, natH, cw, ch, planAngle) : "";

  /* Пост без номера не роняет документ: на плане он рисуется знаком вопроса (compactIcon),
     здесь — тем же. Пост без координат печатать некуда — пропускаем. */
  const pts = (Array.isArray(s.posts) ? s.posts : [])
    .map(p => {
      const o = p || {};
      const label = (o.number === null || o.number === undefined || String(o.number).trim() === "")
        ? "?" : String(o.number);
      /* Группы света поста: ключ приходит уже приведённым из app.js, здесь берём его как есть.
         Место без ключа (группа не назначена) в связи не участвует — отбрасываем. */
      const groups = (Array.isArray(o.groups) ? o.groups : [])
        .map(g => ({ key: (g && g.key != null) ? String(g.key) : "", label: (g && g.label != null) ? String(g.label) : "", global: !!(g && g.global) }))
        .filter(g => g.key !== "" || g.label !== "");
      /* Комната поста для ПОКОМНАТНОГО разбиения связей (часть 1d): ключ приходит готовым из
         app.js (EPLightingByRoom.partitionNorm от roomId). Старый spec без поля комнаты не должен
         падать и обязан вести себя как раньше — тогда у всех постов ключ один (""), и разбиение
         вырождается в единственную корзину. */
      const pt = { number: label, x: fin(o.x), y: fin(o.y), groups, room: o.room == null ? "" : String(o.room) };
      if (o.roomId !== undefined) pt.roomId = o.roomId == null ? null : String(o.roomId);
      return pt;
    })
    .filter(p => isFinite(p.x) && isFinite(p.y));

  /* Помещения: контур (polygon в мировых точках) и/или якорь подписи (x/y). Комната без
     контура — созданная инструментом «T»: у неё физически есть только точка подписи, и
     терять её нельзя. Комнату совсем без геометрии (ни контура >2 точек, ни якоря) печатать
     некуда — отбрасываем. Якорь берём из x/y, а если контур есть, но точки нет, — из среднего
     по вершинам, чтобы имя контурного помещения всё равно встало у центра. */
  const rooms = (Array.isArray(s.rooms) ? s.rooms : [])
    .map(r => {
      const o = r || {};
      const poly = (Array.isArray(o.polygon) ? o.polygon : [])
        .map(pt => ({ x: fin((pt || {}).x), y: fin((pt || {}).y) }))
        .filter(pt => isFinite(pt.x) && isFinite(pt.y));
      const polygon = poly.length > 2 ? poly : null;
      const lx = fin(o.x), ly = fin(o.y);
      const label = (isFinite(lx) && isFinite(ly)) ? { x: lx, y: ly }
        : (polygon ? meanPoint(polygon) : null);
      const roomObj = { name: o.name == null ? "" : String(o.name), polygon, label };
      if (o.id !== undefined) roomObj.id = o.id == null ? null : String(o.id);
      return roomObj;
    })
    .filter(r => r.polygon || r.label);

  /* Запекаем поворот всего плана в координаты точек (см. комментарий у worldAngle выше): посты,
     контуры и якоря имён крутятся вокруг того же центра, что и подложка, — на экране они едины.
     Под угол 0 блок не входит: координаты не трогаются, документ байт-в-байт как был. */
  if (worldAngle) {
    pts.forEach(p => { const r = rot(p); p.x = r.x; p.y = r.y; });
    rooms.forEach(r => {
      if (r.polygon) r.polygon = r.polygon.map(rot);
      if (r.label) r.label = rot(r.label);
    });
  }

  /* Блок исчезает, только когда печатать нечего совсем. Одна подложка без разметки блок НЕ
     поднимает — она лишь фон для обводки (замысел владельца). */
  if (!pts.length && !rooms.length) return null;

  /* Кадр = все печатаемые мировые точки ∪ прямоугольник подложки. bbox считаем ОБЩЕЙ
     EPViewport.bounds — не заводим четвёртую копию min/max (geo получен выше). */
  const bounds = geo.bounds;

  /* Базовые точки (подложка, контуры, якоря подписей) в кадр входят БЕЗ поля: их край —
     это и есть край чертежа. Поле нужно только биркам-кружкам (см. ниже).
     Подложка входит в кадр ЧЕТЫРЬМЯ углами ВИДИМОЙ картинки после поворота (ч.1: planRotation +
     вписывающий fitScale) и поворота всего плана (worldAngle), а не двумя углами неповёрнутого
     прямоугольника: иначе повёрнутая на 90° картинка выходила бы за рамку блока (контейнер без
     overflow:hidden) — дыра ч.1, чиним здесь. Полуразмеры ужаты тем же fitScale, что применит CSS,
     и углы повёрнуты на сумму углов вокруг центра бокса — ровно туда они встанут после трансформации. */
  const base = [];
  if (img) {
    const fs2 = rotate.fitScale(planAngle, natW, natH, cw, ch);
    const total = planAngle + worldAngle;
    const hw = img.dispW / 2 * fs2, hh = img.dispH / 2 * fs2;
    [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]].forEach(o =>
      base.push(geo.rotatePoint({ x: rcx + o[0], y: rcy + o[1] }, total, rcx, rcy)));
  }
  rooms.forEach(r => {
    if (r.polygon) r.polygon.forEach(pt => base.push(pt));
    if (r.label) base.push(r.label);
  });

  /* Поле вокруг бирок: кружок рисуется ПОВЕРХ точки, без запаса крайний вылез бы за кадр
     наполовину. Размах поля берём от всего содержимого (раньше был привязан к размеру
     подложки, которой теперь может не быть). Вырожденный случай (единственная точка,
     size 0) не делит на ноль. */
  const raw = bounds(base.concat(pts.map(p => ({ x: p.x, y: p.y }))));
  const span = Math.max(raw.maxX - raw.minX, raw.maxY - raw.minY);
  const pad = (span > 0 ? span : 100) * PAD_RATIO;

  /* Тот же набор точек, но посты раздуты на поле: подложку и контуры НЕ раздуваем, иначе
     картинка отошла бы от края кадра там, где раньше стояла впритык (тесты леттербокса). */
  const framePts = base.slice();
  pts.forEach(p => framePts.push({ x: p.x - pad, y: p.y - pad }, { x: p.x + pad, y: p.y + pad }));
  const fb = bounds(framePts);
  const x0 = fb.minX, y0 = fb.minY, x1 = fb.maxX, y1 = fb.maxY;
  const frameW = x1 - x0, frameH = y1 - y0;

  const maxW = fin(s.maxWidthMm) > 0 ? fin(s.maxWidthMm) : DEF_MAX_W_MM;
  const maxH = fin(s.maxHeightMm) > 0 ? fin(s.maxHeightMm) : DEF_MAX_H_MM;
  /* мм на мировой пиксель: кадр вписан в лист целиком, пропорции сохранены */
  const k = Math.min(maxW / frameW, maxH / frameH);

  const px = v => 100 * v / frameW, py = v => 100 * v / frameH;

  /* СВЯЗИ ГРУПП СВЕТА. КТО с кем и в каком порядке считает groupChains (единственная копия
     правила, §7.1). Здесь остаётся лишь перевод его МИРОВЫХ отрезков в доли кадра документа:
     леттербокс подложки и поле вокруг бирок — забота печатного листа, а не правила связей. */
  const groupLines = groupChains(pts).map(ln => ({
    x1: px(ln.x1 - x0), y1: py(ln.y1 - y0),
    x2: px(ln.x2 - x0), y2: py(ln.y2 - y0)
  }));

  return {
    imageUrl: hasImage ? imageUrl : null,
    imageTransform,
    widthMm: frameW * k,
    /* высота кадра долей ШИРИНЫ: резиновый блок держит пропорцию процентным padding-top
       (тот же приём, что в EPPostImage) — при сужении страницы чертёж не плющит */
    aspectPct: 100 * frameH / frameW,
    image: img ? { left: px(img.offX - x0), top: py(img.offY - y0), width: px(img.dispW), height: py(img.dispH) } : null,
    /* groups у бирки — печатные имена групп поста (подпись под кружком); линии между постами
       отданы отдельно (groupLines): подпись висит у бирки, а линия живёт в общем SVG кадра. */
    badges: pts.map(p => {
      const b = { number: p.number, left: px(p.x - x0), top: py(p.y - y0), groups: p.groups.map(g => g.label) };
      if (p.roomId !== undefined) b.roomId = p.roomId;
      return b;
    }),
    groupLines,
    rooms: rooms.map(r => {
      const rm = {
        name: r.name,
        polygon: r.polygon ? r.polygon.map(pt => ({ left: px(pt.x - x0), top: py(pt.y - y0) })) : null,
        label: r.label ? { left: px(r.label.x - x0), top: py(r.label.y - y0) } : null
      };
      if (r.id !== undefined) rm.id = r.id;
      return rm;
    })
  };
}

function buildHtml(spec, deps, preparedLayout) {
  const esc = (deps && deps.esc) || (v => String(v == null ? "" : v));
  const L = preparedLayout || layout(spec);
  if (!L) return "";
  const s = spec || {};
  const title = s.title != null && String(s.title).trim() !== "" ? String(s.title) : "Расположение постов на плане";
  const note = s.note != null ? String(s.note)
    : "Номер на бирке — номер поста в таблицах ниже.";
  const f = n => n.toFixed(3);

  /* БИРКА: белый кружок с синей рамкой и ТЁМНЫМ номером, а не синяя заливка с белым текстом,
     как бейджи внутри документов. Причина ровно одна: Chrome по умолчанию НЕ печатает фоны
     (галочка «Фоновая графика» в диалоге печати). Синий кружок без фона дал бы белый номер на
     белом — бирка исчезла бы из PDF. Тёмный номер читается и без фона. print-color-adjust:exact
     просит движок всё-таки залить фон, а внешнее белое кольцо (box-shadow) отделяет бирку от
     тёмных участков чертежа. Размер фиксированный в px — номер читаем при любом масштабе листа.
     Отрицательные margin вместо transform: кружок центрируется по точке поста без зависимости
     от поддержки трансформаций в движке печати. */
  const half = BADGE / 2, inner = BADGE - 2 * BADGE_BORDER;
  const badges = L.badges.map(b =>
    `<div style="position:absolute;left:${f(b.left)}%;top:${f(b.top)}%;width:${BADGE}px;height:${BADGE}px;`
    + `margin:-${half}px 0 0 -${half}px;box-sizing:border-box;border:${BADGE_BORDER}px solid #1675c8;border-radius:50%;`
    + `background:#fff;color:#14395c;font:700 11px/${inner}px Arial,sans-serif;text-align:center;overflow:hidden;`
    + `box-shadow:0 0 0 2px rgba(255,255,255,.92);-webkit-print-color-adjust:exact;print-color-adjust:exact">`
    + `${esc(b.number)}</div>`
  ).join("");

  /* ПОДПИСЬ ГРУПП СВЕТА под биркой: имя(имена) групп, которыми управляет пост, мелким шрифтом.
     Несколько групп у одного поста (несколько клавиш) перечисляем через « · ». Длинное имя не
     ломает вёрстку: ширина ограничена (max-width), текст переносится и обрезается многоточием на
     ДВУХ строках (-webkit-line-clamp — движок печати Chrome его понимает). Подпись отдельным
     блоком под кружком (transform сдвигает её ниже бирки), а не внутри бирки: имя длиннее номера
     и в кружок не влезло бы. Полупрозрачная белая подложка держит читаемость над тёмным чертежом. */
  const captions = L.badges
    .filter(b => b.groups && b.groups.length)
    .map(b =>
      `<div style="position:absolute;left:${f(b.left)}%;top:${f(b.top)}%;`
      + `transform:translate(-50%,${half + 3}px);max-width:76px;`
      + `font:600 8px/1.15 Arial,sans-serif;color:#1675c8;text-align:center;`
      + `background:rgba(255,255,255,.82);padding:0 3px;border-radius:3px;`
      + `overflow:hidden;text-overflow:ellipsis;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;`
      + `word-break:break-word;-webkit-print-color-adjust:exact;print-color-adjust:exact">`
      + `${esc(b.groups.join(" · "))}</div>`
    ).join("");

  /* КОНТУРЫ помещений — SVG-полигоном ПОВЕРХ подложки (или вместо неё), в тех же процентах
     кадра, что и бирки. viewBox 0 0 100 100 + preserveAspectRatio:none кладёт проценты прямо
     в координаты вьюбокса; кадр неквадратный, поэтому масштаб по осям разный — vector-effect:
     non-scaling-stroke держит линию тонкой и ровной, а не растянутой вслед за кадром. Стиль —
     как .room-poly на экране: обводка без заливки. Контур печатается на переднем плане (линия,
     а не фон), фоновую графику принтера не требует. */
  const polyRooms = L.rooms.filter(r => r.polygon);
  const contours = polyRooms.length
    ? `<svg viewBox="0 0 100 100" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none">`
      + polyRooms.map(r =>
          `<polygon points="${r.polygon.map(pt => f(pt.left) + "," + f(pt.top)).join(" ")}" `
          + `fill="none" stroke="#33475b" stroke-width="1.2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`
        ).join("")
      + `</svg>`
    : "";

  /* ЛИНИИ СВЯЗЕЙ ГРУПП — тем же приёмом, что контуры: SVG-линиями в процентах кадра, viewBox
     0 0 100 + preserveAspectRatio:none. ТОНКАЯ ПУНКТИРНАЯ (stroke-dasharray) синим — чтобы не
     спорить с тёмными контурами помещений: монтажник должен различать «стена» и «связь клавиш».
     non-scaling-stroke держит толщину и штрих ровными при неквадратном кадре. Линия — на переднем
     плане (не фон), фоновую графику принтера не требует. */
  const links = (L.groupLines && L.groupLines.length)
    ? `<svg viewBox="0 0 100 100" preserveAspectRatio="none" style="position:absolute;inset:0;width:100%;height:100%;overflow:visible;pointer-events:none">`
      + L.groupLines.map(ln =>
          `<line x1="${f(ln.x1)}" y1="${f(ln.y1)}" x2="${f(ln.x2)}" y2="${f(ln.y2)}" `
          + `stroke="#1675c8" stroke-width="1" stroke-dasharray="4 3" vector-effect="non-scaling-stroke"/>`
        ).join("")
      + `</svg>`
    : "";

  /* НАЗВАНИЯ помещений — у якоря подписи (центроид контурного, позиция подписи у комнаты без
     контура). Полупрозрачная подложка под текстом читается и над тёмным чертежом, и над белым
     фоном. Центрируем translate(-50%,-50%): ширину текста заранее не знаем, margin-приёмом
     (как у бирок) её не сдвинуть. Пустое имя не печатаем — контур говорит сам за себя. */
  const names = L.rooms
    .filter(r => r.label && String(r.name).trim() !== "")
    .map(r => {
      const left = r.label.left;
      // У края фрагмента направляем подпись внутрь кадра.
      const shift = s.clipFrame ? -Math.min(50, Math.max(left, 0) * 2.5)
        - Math.min(50, Math.max(left - 80, 0) * 2.5) : -50;
      const limit = s.clipFrame ? "max-width:40%;overflow:hidden;text-overflow:ellipsis;" : "";
      const top = s.clipFrame ? `clamp(7px,${f(r.label.top)}%,calc(100% - 7px))` : `${f(r.label.top)}%`;
      return `<div style="position:absolute;left:${f(left)}%;top:${top};`
        + `transform:translate(${shift}%,-50%);font:700 10px/1.2 Arial,sans-serif;color:#14395c;`
        + `background:rgba(255,255,255,.82);padding:1px 5px;border-radius:4px;white-space:nowrap;`
        + limit
        + `-webkit-print-color-adjust:exact;print-color-adjust:exact">${esc(r.name)}</div>`;
    }).join("");

  /* object-fit:fill у картинки НЕ случайность: прямоугольник ей уже посчитан по пропорции
     (тот же леттербокс, что на экране), второй contain внутри него сжал бы её ещё раз и
     развёл бы бирки с чертежом. break-after:page — блок печатается своей страницей, как в
     эталонном документе заказчика. Подложки может не быть — тогда фон белый, а поверх остаются
     контуры, подписи и бирки. */
  /* Поворот фона (Б3, ч.1) — тем же углом/вписывающим scale, что на экране (L.imageTransform от
     EPPlanRotate). transform-origin:center = центр прямоугольника подложки = центр бокса, вокруг
     которого вращает и холст. Нет поворота → строка пуста, атрибут не добавляется (старый КП как был). */
  const tr = L.imageTransform ? `;transform:${L.imageTransform};transform-origin:center` : "";
  const image = L.imageUrl
    ? `<img src="${esc(L.imageUrl)}" alt="${esc(title)}" style="position:absolute;left:${f(L.image.left)}%;`
      + `top:${f(L.image.top)}%;width:${f(L.image.width)}%;height:${f(L.image.height)}%;object-fit:fill${tr}">`
    : "";
  /* ПО УМОЛЧАНИЮ блок печатается своей страницей (эталон заказчика, КП). Лист монтажника (K11) просит
     обратного: план не должен оставлять под собой пустой лист — следующий блок (карточка поста) идёт
     сразу за ним. Он передаёт flowNext:true, и принудительный разрыв после плана снимается; КП флага не
     передаёт, поэтому её план печатается как прежде (page-break-after:always под тестом). */
  const breakAfter = s.flowNext ? "" : ";break-after:page;page-break-after:always";
  return `<section style="margin:0 0 16px;break-inside:avoid;page-break-inside:avoid${breakAfter}">`
    + (s.hideTitle ? "" : `<h2 style="font-size:16px;color:#185d96;margin:0 0 10px">${esc(title)}</h2>`)
    + `<div style="width:${f(L.widthMm)}mm;max-width:100%;margin:0 auto">`
    + `<div style="position:relative;height:0;padding-top:${f(L.aspectPct)}%">`
    + `<div style="position:absolute;inset:0;border:1px solid #d8e6f2;border-radius:8px;background:#fff;`
    + `-webkit-print-color-adjust:exact;print-color-adjust:exact"></div>`
    + (s.clipFrame ? '<div style="position:absolute;inset:0;overflow:clip;contain:strict">' : "")
    + image
    + contours
    + links
    + names
    + (s.clipFrame ? "</div>" : "")
    + (deps?.drawSymbols ? deps.drawSymbols(L) : "")
    + badges
    + captions
    + `</div></div>`
    + (note.trim() ? `<div style="margin:8px 0 0;color:#687f94;font-size:10px;text-align:center">${esc(note)}</div>` : "")
    + `</section>`;
}

/* Двойной экспорт: браузеру — namespace (сборщика нет, PLAN 2.2),
   Node — module.exports для автотестов (PLAN 7.1). layout отдан наружу отдельно: перевод
   мировых координат в доли кадра — самостоятельная логика, её проверяют числами, а не
   поиском подстрок в HTML. groupChains — тоже наружу: тем же правилом связей пользуется
   рабочий холст (app.js.renderGroupLinks), второй копии быть не должно. */
const api = { buildHtml, layout, groupChains };
if (typeof window !== "undefined") window.EPPlanLabels = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

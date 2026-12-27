/* Сводная спецификация по артикулам — документ для ПОСТАВЩИКА (D11).

   ЗАЧЕМ. Заказчик на встрече 24.08 (§4.7 итогов): «чтобы он из всех этих выдернул всё
   идентичное, то есть например коробки монтажные такие-то, столько-то штук… Потому что вот
   это как бы то, что ты будешь в поставщику отправлять». Ни КП, ни лист монтажника эту роль
   не закрывают: КП сгруппировано ПО ПОСТАМ («компл.» с ценой), лист монтажника — по постам
   и помещениям. Поставщику нужен разрез ПО АРТИКУЛАМ: один артикул — одна строка на весь
   проект, с фактическим количеством и без цен. Образец у заказчика — накладная на сборку
   «Реализация товаров №V24»: колонки «№ / Товар / Артикул / Кол-во / Ед.» и итог строкой
   «Всего наименований N».

   ПОЧЕМУ НЕ ПЕРЕИСПОЛЬЗУЕМ смету (estimate.build). Смета группирует ПОСТ ЦЕЛИКОМ: ключ —
   накладка + мультимножество механизмов, строка — «компл.» с ценой, а состав внутри строки
   лежит текстом («2 × суппорт …, 1 подрозетн., накладка …»). Разобрать этот текст обратно в
   артикулы можно только парсингом собственного вывода — свод обязан считать по объектам
   каталога, а не по фразам. Поэтому здесь свой проход по составу постов; общее у них ровно
   одно — ПРАВИЛА КОЛИЧЕСТВ (суппортов столько же, сколько коробок; накладка одна на сборку),
   и они читаются из того же postComposition, а не изобретаются заново.

   ЧИСТЫЙ МОДУЛЬ, как planLabels.js/installSheet.js: ни DOM, ни state. На вход — состав
   проекта готовыми объектами, на выход — данные свода (collect) и строка HTML с ИНЛАЙН-
   стилями (buildHtml): секция уходит и в КП, и в лист монтажника, а внешний CSS у них разный.

   ПОРЯДОК СТРОК — по типу изделия, внутри типа по артикулу. Так набирают на складе: сначала
   доходят до стеллажа с накладками и берут всё, что нужно оттуда, потом идут к механизмам и
   так далее; перескакивать между стеллажами на каждой строке — лишние ходки. Сами типы идут
   в том же порядке, что детали во взрыв-схеме листа монтажника, — от лица сборки вглубь
   стены: накладки → механизмы и клавиши → подсветка клавиш → суппорты → монтажные коробки.
   Подсветка стоит сразу за клавишами: LED вставлен в механизм, читается рядом с ним (тот же
   порядок, что в смете estimate.js). Один порядок во всех документах: кто видел лист
   монтажника, ищет позицию в своде на том же месте.

   spec = {
     posts: [ {
       mechanisms: [ {code,name,unit?} ],   // по одному объекту на механизм/клавишу поста;
                                            // нет в каталоге → объект с пустым code и честным
                                            // именем («Механизм не найден (арт. N)») — как в
                                            // таблице модулей листа монтажника
       frame: {code,name,unit?}|null,       // накладка; одна на сборку при любом числе коробок
       support: {code,name,unit?}|null, supportCount, supportAssumed, supportNotRequired,
       box: {code,name,unit?}|null, boxCount,
       backlight?: [ {code,name,unit?} ],   // аксессуары-LED, по объекту на подобранный LED
                                            // (одинаковые складываются в count); пусто/нет поля —
                                            // подсветки в посте нет, свод как раньше
       backlightGaps?: number               // сколько механизмов приняли бы подсветку, но
                                            // совместимой в каталоге нет — строка БЕЗ артикула
     } ],
     extras?: [ {code,name,unit?,count?,kind?} ]   // изделия вне постов (одиночные на плане);
                                                   // kind — группа свода ("frame"|"mechanism"|
                                                   // "support"|"box"), незнакомое значение
                                                   // уходит в "other". Одиночная накладка с
                                                   // плана обязана лечь к накладкам: группа
                                                   // строки — это ЧТО за изделие, а не то,
                                                   // стоит ли оно в посте
   }
   Суппорт и коробку модуль разбирает САМ (в т.ч. случай «не подобран»): правило количеств —
   его ответственность, и оно проверяется тестом. Механизмы и накладку оркестратор передаёт
   готовыми объектами: имя ненайденного товара он формирует так же, как для других документов.

   deps = { esc(s), showArticles=true, itemText(name, code)=name, packs=null, packMultiple=false }.
     showArticles — печатать ли колонку «Артикул» и говорить в заголовке/примечании про артикулы;
       false убирает и колонку, и слово «по артикулам» из шапки (но НЕ строки: состав и
       количества свода от флага не зависят — меняется только показанное).
     itemText — как оркестратор чистит подпись товара без артикулов (тот же EPOfferOptions.itemText,
       что в КП): по умолчанию имя отдаётся как есть.
     packs, packMultiple — ОКРУГЛЕНИЕ свода вверх до целых упаковок (К6б ч.3, решения владельца
       23–24.10). packs — карта «нормализованный артикул → размер упаковки» (EPPackTopUp.buildPackMap),
       packMultiple — галка проекта. При обоих заданных КОЛИЧЕСТВО каждого артикула округляется тем же
       правилом EPPackRound.packRound, что и лист Excel «По артикулам», и появляется столбец «В упаковке»
       (последним, как колонка H в Excel); «Общее количество» считается по округлённым числам. Нет
       упаковки у артикула → количество без округления, ячейка пустая (то же, что в Excel). Лист
       монтажника зовёт buildHtml БЕЗ этих полей и остаётся «по факту» при любой галке.
   collect(spec) → {rows, totalNames, totalUnits, missing}; buildHtml(spec, deps) → строка
   секции либо "" (в проекте нечего заказывать — секции в документе не будет);
   kindFromCatalog(kind товара) → kind свода (перевод вокабуляра прайса — им пользуется
   оркестратор, собирая extras). */
(() => {
"use strict";

/* Порядок групп — от лица сборки вглубь стены (см. шапку). Вид изделия, которого здесь нет,
   не теряется и не заводит собственную группу, а сливается с «Прочими» (kindOf ниже): два
   незнакомых вида дали бы в документе два подзаголовка с одной и той же подписью. */
const KIND_ORDER = ["frame", "mechanism", "backlight", "support", "box", "other"];
/* Словарь БЕЗ прототипа: kind — документированное поле публичного контракта, то есть вход
   НЕ доверенный. На обычном объектном литерале KIND_LABEL["constructor"] вернул бы функцию
   из Object.prototype, и вместо подписи группы в документ уехал бы её исходный код. */
const KIND_LABEL = Object.assign(Object.create(null), {
  frame: "Накладки",
  mechanism: "Механизмы и клавиши",
  backlight: "Подсветка клавиш",
  support: "Суппорты",
  box: "Монтажные коробки",
  other: "Прочие изделия"
});
/* Нормализация вида изделия — ОДНА точка на входе (add), а не три разные проверки в
   группировке, подписи и сортировке: разъехавшись, они дали бы строку в одной группе с
   подписью от другой. Set, а не indexOf по массиву, по той же причине, что и словарь выше. */
const KIND_SET = new Set(KIND_ORDER);
const kindOf = k => KIND_SET.has(k) ? k : "other";

/* Вид товара В КАТАЛОГЕ → группа свода: вокабуляры разные. Монтажная коробка в прайсе VIMAR
   называется «socket_box», а «accessory»/«standalone» собственной группы в накладной
   поставщика не заслуживают — им место в «Прочих изделиях». Перевод держим ЗДЕСЬ, рядом с
   самими группами, и отдаём наружу отдельной функцией: в оркестраторе он был бы второй копией
   вокабуляра и разошёлся бы с KIND_ORDER при первом же новом виде изделия. Без прототипа —
   по той же причине, что и KIND_LABEL.
   Перевод ИДЕМПОТЕНТЕН: значения свода переводятся сами в себя (box → box), а не падают
   в «Прочие». Три вида из четырёх совпадают по написанию в обоих вокабулярах, и только
   коробка называется по-разному — незамеченное kindFromCatalog("box") === "other" тихо
   увело бы уже переведённую коробку в чужую группу. Функция, которую можно применить
   дважды, безопаснее той, у которой это правило надо помнить. */
const CATALOG_KIND = Object.assign(Object.create(null),
  { frame: "frame", mechanism: "mechanism", support: "support", socket_box: "box", box: "box" });
const kindFromCatalog = k => CATALOG_KIND[String(k == null ? "" : k).trim()] || "other";

/* Формулировка пометки — ОДНА во всех документах (смета estimate.js, лист монтажника
   installSheet.js, панель состава в app.js). Менять только вместе: разнобой в документах
   хуже, чем отсутствие пометки. */
const ASSUMED_MARK = " (предположительно)";
/* Пробел подбора печатаем словами в колонке артикула, а не прочерком: поставщик должен
   увидеть, что позиция в проекте есть, а артикула у неё нет. */
const NO_CODE_TEXT = "артикул не определён";

const text = v => (v === null || v === undefined) ? "" : String(v);
/* Ключ свода по артикулу: регистр и пробелы — оформление, а не разные товары. «20001.0»,
   «20001.0 » и «20001.0» из разных постов обязаны сойтись в одну строку, иначе поставщик
   получит два заказа на один товар. Внутренние пробелы тоже снимаем: в номенклатуре
   встречается «14513 » и «14 513». */
const codeKey = c => text(c).replace(/\s+/g, "").toUpperCase();
/* Ключ строки БЕЗ артикула — по имени: две одинаковые дыры подбора («Суппорт не подобран»)
   складываются в одну строку с количеством, а разные остаются разными. */
const nameKey = n => text(n).trim().replace(/\s+/g, " ").toLowerCase();

/* Правило округления «кратно упаковке» (К6) — ОДНА копия на все документы (js/packRound.js): лист
   Excel «По артикулам» и свод по артикулам в КП зовут одну и ту же функцию, иначе округление
   разошлось бы между документами (§7.1). Доступ ленивый: packRound.js грузится отдельным тегом ПОСЛЕ
   supplierSpec.js, поэтому ссылаться на него на этапе загрузки нельзя — только в момент вызова
   buildHtml (тот же приём, что в specExcel.js/packTopUp.js/estimate.js). Нет модуля → округления нет,
   свод печатается по факту. */
function packRoundApi() {
  if (typeof window !== "undefined" && window.EPPackRound) return window.EPPackRound;
  if (typeof require !== "undefined") return require("./packRound.js");
  return null;
}

/* Группировка по коллекциям (Блок 5.2) — ленивый доступ к чистому модулю EPSupplierByCollection. */
function byCollectionApi() {
  if (typeof window !== "undefined" && window.EPSupplierByCollection) return window.EPSupplierByCollection;
  if (typeof require !== "undefined") {
    try { return require("./supplierByCollection.js"); } catch (_) { return null; }
  }
  return null;
}

function mergeSeries(existing, incoming) {
  const toArr = v => Array.isArray(v) ? v : (v == null ? [] : [v]);
  const out = Array.isArray(existing) ? existing.slice() : [];
  const seen = new Set(out.map(s => String(s).trim().toLowerCase()));
  for (const raw of toArr(incoming)) {
    const s = String(raw == null ? "" : raw).trim();
    if (!s) continue;
    const low = s.toLowerCase();
    if (seen.has(low)) continue;
    seen.add(low);
    out.push(s);
  }
  return out;
}

/* Свод проекта по артикулам. Возвращает уже отсортированные строки и итоги — вёрстка
   (buildHtml) числа не считает, поэтому правила количеств проверяются тестом напрямую. */
function collect(spec) {
  const s = spec || {};
  const byKey = new Map();
  const order = [];   /* порядок первого появления — стабильный тай-брейк сортировки */

  /* Одна позиция в свод. item может быть null — тогда это честная дыра подбора, и строка
     всё равно появляется (с fallbackName и без артикула): молча выброшенная позиция
     означала бы недопоставку на объект. */
  const add = (rawKind, item, count, opts) => {
    const n = Number(count);
    /* Ноль и отрицательное в заказ не идут: нулевое количество — это «узла в поставке нет»
       (пустой пост без коробок), а не строка спецификации. */
    if (!(n > 0)) return null;
    const kind = kindOf(rawKind);
    const o = opts || {};
    const src = item || {};
    const code = text(src.code).trim();
    const name = text(src.name).trim() || text(o.fallbackName) || "Без названия";
    const key = code ? "c:" + codeKey(code) : "n:" + kind + ":" + nameKey(name);
    let row = byKey.get(key);
    if (!row) {
      row = { kind, code: code || null, name, unit: text(src.unit).trim() || "шт.", count: 0, assumed: false };
      if (src.series !== undefined) row.series = mergeSeries([], src.series);
      byKey.set(key, row);
      order.push(row);
    } else if (src.series !== undefined) {
      row.series = mergeSeries(row.series, src.series);
    }
    row.count += n;
    /* Достаточно ОДНОГО неподтверждённого вхождения, чтобы пометить строку: суппорт
       подбирается от накладки, и один и тот же артикул бывает подтверждённым в одном посте
       и нашей догадкой в другом. Убрать пометку из-за подтверждённого соседа — выдать
       догадку за согласованный факт. К строке БЕЗ артикула пометка не липнет: «подобрано
       предположительно» и «не подобрано вовсе» — разные состояния, и вместе они читаются
       как противоречие. */
    if (o.assumed && row.code) row.assumed = true;
    return row;
  };

  (Array.isArray(s.posts) ? s.posts : []).forEach(p => {
    const po = p || {};
    /* Механизмы и клавиши — по объекту на модуль: пост с двумя одинаковыми выключателями
       даёт 2 шт. одного артикула, а не одну строку. */
    (Array.isArray(po.mechanisms) ? po.mechanisms : [])
      .forEach(m => add("mechanism", m, 1, { fallbackName: "Механизм не подобран" }));
    /* Подсветка клавиш — аксессуары-LED, вставленные в принимающие механизмы (postComposition.
       backlight). По объекту на подобранный LED, одинаковые артикулы складываются в count, как
       механизмы. Пробел подбора (механизм подсветку принимает, а совместимой в каталоге нет)
       идёт строкой БЕЗ артикула с количеством непокрытых механизмов — как «суппорт не подобран»:
       поставщик видит, что позиция в проекте есть, а артикула у неё нет, а в количество к заказу
       она не попадает (строка без кода — в «Позициях без артикула»). Формулировка «Подсветка не
       подобрана» — та же, что в смете (estimate.js) и обвязке листа монтажника; менять только
       вместе. Нет поля / выключена → ни одной строки, свод байт в байт как раньше. */
    (Array.isArray(po.backlight) ? po.backlight : []).forEach(b => add("backlight", b, 1));
    const backGaps = Number(po.backlightGaps) > 0 ? Number(po.backlightGaps) : 0;
    if (backGaps) add("backlight", null, backGaps, { fallbackName: "Подсветка не подобрана" });

    /* Накладка на сборку ровно одна при любом числе коробок и постов: импосты делят её
       изнутри, но заказывается она целиком (то же правило, что в installSheet.buildFittings). */
    if (po.frame) add("frame", po.frame, 1);

    const boxes = Number(po.boxCount) > 0 ? Number(po.boxCount) : 0;
    /* «Суппорт не требуется» (крышки IP55 по номенклатуре монтируются в коробку без планки) —
       это НЕ пробел подбора, строки в заказе быть не должно. Отличаем явным флагом: молчание
       и «не требуется» для поставщика разные вещи. */
    if (!po.supportNotRequired) {
      /* Суппортов столько же, сколько коробок (postComposition.supportCount) — по каждой
         немецко-французской сборке их 2–4. Свой счёт не изобретаем, берём готовый; ноль в нём
         означает «суппорт не подобран» (posts.js обнуляет количество вместе с артикулом), и
         тогда количество дыры берём от коробок — поставщику важно видеть, СКОЛЬКО планок не
         подобрано, а не просто факт пробела.
         ТО ЖЕ ДОПУЩЕНИЕ при отсутствующем supportCount держит смета (estimate.js): «планка
         садится в каждую коробку». Раньше смета в этом случае брала единицу — два документа
         об одном проекте трактовали одно необязательное поле по-разному и на немецко-
         французской сборке разошлись бы. Менять только вместе, есть перекрёстный тест. */
      const supports = Number(po.supportCount) > 0 ? Number(po.supportCount) : boxes;
      add("support", po.support, supports, { assumed: !!po.supportAssumed, fallbackName: "Суппорт не подобран" });
    }
    add("box", po.box, boxes, { fallbackName: "Монтажная коробка не подобрана" });
  });

  /* Изделия вне постов (одиночные элементы на плане). Заказчик 24.08 просил убрать их из
     инструмента (§4.8 «элементы только в блоках будут»), но в уже сохранённых проектах они
     есть — из заказа их выкидывать нельзя. */
  (Array.isArray(s.extras) ? s.extras : []).forEach(e => {
    const it = e || {};
    const count = it.count == null ? 1 : Number(it.count);
    if (!(count > 0)) return;
    add(text(it.kind).trim() || "other", it, count,
      { fallbackName: "Изделие не подобрано" });
  });

  /* kind уже нормализован в add(), поэтому индекс всегда находится; защитный хвост
     оставлен на случай, если KIND_ORDER и KIND_SET когда-нибудь разойдутся. */
  const kindRank = k => {
    const i = KIND_ORDER.indexOf(k);
    return i < 0 ? KIND_ORDER.length : i;
  };
  const seq = new Map(order.map((r, i) => [r, i]));
  const rows = order.slice().sort((a, b) => {
    const ka = kindRank(a.kind), kb = kindRank(b.kind);
    if (ka !== kb) return ka - kb;
    /* Позиции без артикула — в КОНЕЦ своей группы, а не в конец документа: пробел виден
       рядом с однотипными позициями, и понятно, чего именно не хватает. */
    if (!a.code !== !b.code) return a.code ? -1 : 1;
    if (a.code && b.code) {
      /* numeric: «09663» и «20001.0» сравниваются как номера, а не посимвольно —
         иначе «10…» встало бы между «1…» и «2…». */
      const cmp = a.code.localeCompare(b.code, "ru", { numeric: true, sensitivity: "base" });
      if (cmp) return cmp;
    }
    const byName = a.name.localeCompare(b.name, "ru");
    return byName || (seq.get(a) - seq.get(b));
  });

  return {
    rows,
    totalNames: rows.length,                                  /* «Всего наименований N» из образца */
    totalUnits: rows.reduce((sum, r) => sum + r.count, 0),    /* общее количество штук */
    missing: rows.filter(r => !r.code).length                 /* строк без артикула — их видно в подвале */
  };
}

/* Секция документа. ИНЛАЙН-СТИЛИ: строка вставляется и в КП, и в лист монтажника, у которых
   свой <style>; секция не должна зависеть от их классов. */
function buildHtml(spec, deps) {
  const esc = (deps && deps.esc) || (v => String(v == null ? "" : v));
  const showArticles = deps?.showArticles !== false;
  const itemText = deps?.itemText || text;
  const data = collect(spec);
  /* Округление свода вверх до целых упаковок: включается ТОЛЬКО по галке проекта (packMultiple) и
     ТОЛЬКО когда оркестратор передал карту упаковок packs и доступно само правило (EPPackRound).
     Лист монтажника зовёт buildHtml без них и остаётся «по факту» при любой галке. */
  const packs = deps?.packs || null;
  const packRound = (packs && deps?.packMultiple) ? packRoundApi() : null;
  const roundOn = !!(packRound && packRound.packRound);
  /* Размер упаковки артикула: код нормализуем тем же codeKey, что склеивает строки свода. Берём ТОЛЬКО
     конечное положительное число (как карта упаковок в Excel) — нет кода, нет данных или мусор из
     прототипа объекта packs → undefined, и packRound вернёт количество как есть, а ячейка «В упаковке»
     останется пустой (то же правило, что в листе Excel «По артикулам», К6а). */
  const packOf = r => {
    if (!roundOn || !r.code) return undefined;
    const p = packs[codeKey(r.code)];
    return (typeof p === "number" && isFinite(p) && p > 0) ? p : undefined;
  };
  /* Показанное количество строки: по галке — вверх до целой упаковки тем же packRound, что Excel,
     иначе фактическое из collect. «Общее количество» в подвале считается по ЭТИМ же числам (ниже),
     чтобы итог не расходился с видимой колонкой — как в листе Excel. */
  const shownCount = r => roundOn ? packRound.packRound(r.count, packOf(r)) : r.count;
  /* Пустой проект — секции в документе нет вовсе (а не пустая таблица с «Всего 0»). */
  if (!data.rows.length) return "";
  const s = spec || {};
  const title = text(s.title).trim() || (showArticles ? "Сводная спецификация по артикулам" : "Сводная спецификация");
  let note = s.note !== undefined ? text(s.note)
    : showArticles ? "Все одинаковые позиции проекта сведены по артикулам. Документ для поставщика — без цен."
      : "Артикулы скрыты. Для заказа поставщику сформируйте версию с артикулами.";
  /* Пометку об округлении дописываем к примечанию ТЕМ ЖЕ признаком roundOn, что включает столбец
     «В упаковке» (решение владельца 24.10): отдельного условия у неё нет, поэтому она физически не
     может разойтись со столбцом (§7.1). Лист монтажника зовёт buildHtml без packMultiple → roundOn
     ложь → примечание без пометки при любой галке; КП без галки — текст примечания байт в байт
     прежний. Пустое примечание (явный note:"") пометкой не оживляем — сноска без своего текста. */
  if (roundOn && note.trim()) note += " Количества — до целых упаковок (см. столбец «В упаковке»).";

  /* Рамки у ячеек, а не только фон: Chrome по умолчанию НЕ печатает фоновую графику
     (та же причина, что у бирок плана), и без границ шапка таблицы в PDF растворилась бы.
     print-color-adjust:exact просит движок всё-таки залить фон, если пользователь разрешил. */
  const cell = "padding:6px 8px;border:1px solid #d8e6f2;vertical-align:top";
  const th = cell + ";background:#e8f4ff;color:#185d96;font-size:11px;"
    + "-webkit-print-color-adjust:exact;print-color-adjust:exact;text-align:";

  /* Подзаголовки групп печатаем, ТОЛЬКО когда групп больше одной: в проекте из одних
     накладок строка «Накладки» над единственной группой не сообщает ничего (тот же приём,
     что с «×N» у количеств — метка появляется там, где что-то меняет). Колонки при этом
     остаются ровно как в накладной заказчика: № / Товар / Артикул / Кол-во / Ед. */
  const kinds = [...new Set(data.rows.map(r => r.kind))];
  const showGroups = kinds.length > 1;
  /* Сколько столбцов перекрывает подзаголовок группы: № + Товар + (Артикул) + Кол-во + Ед. плюс,
     при округлении, столбец «В упаковке». Разойдись это число со списком колонок — подзаголовок
     съехал бы или оставил пустую клетку. */
  const bodyCols = (showArticles ? 5 : 4) + (roundOn ? 1 : 0);

  const avoid = "break-after:avoid;page-break-after:avoid";
  let n = 0;
  const renderItemRow = r => {
    n += 1;
    /* Артикул моноширинным — как в остальных документах: так его сверяют глазами со счётом
       поставщика. Нет артикула — вместо него честная фраза, а не прочерк. */
    const code = r.code
      ? `<span style="font-family:'Courier New',monospace">${esc(r.code)}</span>${r.assumed ? esc(ASSUMED_MARK) : ""}`
      : `<span style="color:#a3552a">${esc(NO_CODE_TEXT)}</span>`;
    return `<tr><td style="${cell};text-align:left;width:34px;color:#687f94">${n}</td>`
      + `<td style="${cell};text-align:left">${esc(itemText(r.name, r.code))}${!showArticles ? (r.assumed ? esc(ASSUMED_MARK) : !r.code ? ` · ${esc(NO_CODE_TEXT)}` : "") : ""}</td>`
      + (showArticles ? `<td style="${cell};text-align:left">${code}</td>` : "")
      + `<td style="${cell};text-align:right;font-weight:bold;width:64px">${shownCount(r)}</td>`
      + `<td style="${cell};text-align:left;width:52px">${esc(r.unit)}</td>`
      /* «В упаковке» — размер упаковки числом либо пустая клетка (упаковка неизвестна), как колонка H
         в Excel. Числа каталожные, экранировать нечего — в ячейку идёт только число или "". */
      + (roundOn ? `<td style="${cell};text-align:right;width:72px">${packOf(r) != null ? packOf(r) : ""}</td>` : "")
      + `</tr>`;
  };
  const renderKindHead = kind =>
    `<tr style="${avoid}"><td colspan="${bodyCols}" style="${cell};text-align:left;background:#f0f7ff;color:#185d96;font-weight:bold;font-size:11px;`
    + `${avoid};-webkit-print-color-adjust:exact;print-color-adjust:exact">${esc(KIND_LABEL[kind] || KIND_LABEL.other)}</td></tr>`;

  /* Блок 5.2: группировка по коллекциям (включается флагом deps.groupByCollection или spec.groupByCollection;
     по умолчанию выключена для обратной совместимости прямых вызовов). Единый collect() уже свёл
     каждый артикул в одну строку, поэтому totalNames/totalUnits/packMultiple не расходятся. */
  const wantCollections = !!(deps?.groupByCollection || s.groupByCollection);
  const colApi = wantCollections ? byCollectionApi() : null;
  const colGroups = (colApi && colApi.groupRows) ? colApi.groupRows(data.rows, shownCount) : null;
  const useCollections = !!(colGroups && colGroups.length && colGroups.some(g => !g.universal));

  let body;
  if (useCollections) {
    body = colGroups.map(cg => {
      const colTitle = cg.universal ? cg.label : `Коллекция: ${cg.label}`;
      const colMeta = `${cg.totalNames} наим. · ${cg.totalUnits} шт.`;
      const colHead = `<tr class="supplier-collection-row" style="${avoid}"><td colspan="${bodyCols}" style="${cell};text-align:left;background:#dceeff;color:#124877;font-weight:bold;font-size:12px;`
        + `${avoid};-webkit-print-color-adjust:exact;print-color-adjust:exact">${esc(colTitle)} `
        + `<span style="font-weight:normal;font-size:11px;color:#3d5b78">(${esc(colMeta)})</span></td></tr>`;
      const groupKinds = [...new Set(cg.rows.map(r => r.kind))];
      const showSubKinds = groupKinds.length > 1;
      let prevK = null;
      return colHead + cg.rows.map(r => {
        const kh = (showSubKinds && r.kind !== prevK) ? renderKindHead(r.kind) : "";
        prevK = r.kind;
        return kh + renderItemRow(r);
      }).join("");
    }).join("");
  } else {
    let prevKind = null;
    body = data.rows.map(r => {
      const head = (showGroups && r.kind !== prevKind) ? renderKindHead(r.kind) : "";
      prevKind = r.kind;
      return head + renderItemRow(r);
    }).join("");
  }

  /* Итог как в накладной заказчика («Всего наименований N»), плюс общее количество штук:
     по нему на складе сверяют объём набора. */
  /* «Общее количество» — по ПОКАЗАННЫМ количествам (с учётом округления по галке), чтобы подвал не
     расходился с видимой колонкой; без галки shownCount возвращает факт, и итог равен data.totalUnits —
     поведение свода без округления байт в байт прежнее. */
  const totalUnits = roundOn ? data.rows.reduce((s, r) => s + shownCount(r), 0) : data.totalUnits;
  const totals = `<div style="margin:10px 0 0;font-size:12px;color:#172b3f">`
    + `<b>Всего наименований:</b> ${data.totalNames} &nbsp;·&nbsp; <b>Общее количество:</b> ${totalUnits} шт.</div>`;
  /* Пробелы подбора выносим в подвал цифрой: строку в таблице легко пролистать, а
     недокомплект на объекте обнаруживается уже при монтаже. */
  const gap = data.missing
    ? `<div style="margin:6px 0 0;font-size:10px;color:#a3552a">Позиций без артикула: ${data.missing}. `
      + `Уточните их до отправки заказа — подбор по ним не закрыт.</div>`
    : "";

  /* break-before:page — свод печатается СВОЕЙ страницей: его отрывают и отдают поставщику
     отдельно от остального документа. */
  return `<section style="margin:24px 0 0;break-before:page;page-break-before:always">`
    + `<h2 style="font-size:16px;color:#185d96;margin:0 0 4px">${esc(title)}</h2>`
    + (note.trim() ? `<div style="color:#687f94;font-size:11px;margin:0 0 8px">${esc(note)}</div>` : "")
    + `<table style="width:100%;border-collapse:collapse;font-size:11px">`
    /* th заканчивается на «text-align:» — значение дописывает каждая колонка, чтобы в
       инлайн-стиле не оказалось двух конкурирующих text-align. */
    + `<thead><tr><th style="${th}left;width:34px">№</th><th style="${th}left">Товар</th>`
    + (showArticles ? `<th style="${th}left">Артикул</th>` : "") + `<th style="${th}right;width:64px">Кол-во</th>`
    + `<th style="${th}left;width:52px">Ед.</th>`
    + (roundOn ? `<th style="${th}right;width:72px">В упаковке</th>` : "") + `</tr></thead>`
    + `<tbody>${body}</tbody></table>`
    + totals + gap
    + `</section>`;
}

/* Двойной экспорт: браузеру — namespace (сборщика нет, PLAN 2.2),
   Node — module.exports для автотестов (PLAN 7.1). collect отдан наружу отдельно:
   количества и порядок строк — самостоятельная логика, её проверяют числами, а не
   поиском подстрок в HTML. */
const api = { buildHtml, collect, kindFromCatalog };
if (typeof window !== "undefined") window.EPSupplierSpec = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

/* Помодульный лист для монтажников (PLAN 11) — сборка HTML-документа.
   ОТДЕЛЬНЫЙ документ, не КП: у КП адресат — клиент, здесь — монтажник на объекте,
   поэтому ни цен, ни итогов, ни курса. По каждому посту: таблица «Модуль · Элемент ·
   Артикул · Примечание» с точной позицией модуля (одномодульный «2», двухмодульный
   «2–3») и обвязка (суппорт → коробка → накладка) в порядке сборки.

   Модуль — чистый, как offerPdf.js: на вход готовые данные (их собирает оркестратор
   из EPPosts.moduleLayout и каталога) и форматтеры (esc), на выход строка HTML. Ни
   state, ни DOM, ни window.open — открытие окна остаётся в app.js. Так документ можно
   проверить автотестом, не поднимая браузер (PLAN 7.1).

   Интерфейс приложению — window.EPInstallSheet.buildHtml(data, deps),
   buildFittings(comp, box, lighting), cardModuleOrder(moduleGroups, modules) и
   cardFittingOrder(fittings, moduleGroups, modules): и обвязка поста, и ПОРЯДОК всех трёх блоков
   карточки (таблица модулей, взрыв-схема, обвязка) собираются ЗДЕСЬ, а не в оркестраторе, потому
   что это часть контракта документа (см. fittings и cardModuleOrder ниже).
   lighting — необязательный третий аргумент: механизмы групп света, подставленные расчётом
   (EPLightingPlan). Старый вызов с двумя аргументами работает как раньше. */
(() => {
"use strict";

/* Логотип в шапку рисует ОБЩИЙ EPDocImages — то же правило, что и у КП (§7.1): размер <img> и
   пустой случай (логотипа нет → "") живут в одном месте, этот документ решает только КУДА в
   своей (другой) шапке поставить готовую строку. В лист монтажника идёт ТОЛЬКО логотип: подпись и
   печать — коммерческая часть, они остаются в КП (как и подвал условий). Резолвим как в offerPdf.js:
   в браузере namespace уже загружен, в Node — через require; без модуля логотипа просто нет. */
function docLogoApi() {
  if (typeof window !== "undefined" && window.EPDocImages) return window.EPDocImages;
  if (typeof require !== "undefined") return require("./docImages.js");
  return { imgHtml: () => "" };
}

/* Очистка наименования от вкраплённого артикула при выключенных «Артикулах» (К11-3б, п.4): ПРАВИЛО
   ОДНО с КП — EPOfferOptions.itemText (§7.1, переиспользуем, не копируем). Резолвим так же, как логотип:
   в браузере namespace уже загружен, в Node — через require; без модуля отдаём имя как есть (деградация,
   а не падение). Вызывается ТОЛЬКО когда артикулы выключены — при включённых лист печатает имя байт-в-байт. */
function offerTextApi() {
  if (typeof window !== "undefined" && window.EPOfferOptions) return window.EPOfferOptions.itemText;
  if (typeof require !== "undefined") return require("./offerOptions.js").itemText;
  return (v) => v;
}

/* Автопечать окна листа монтажника: печатаем НЕ по таймеру, а когда догрузятся картинки
   (иллюстрации собранных постов тянутся с vimar.ru и за прежние 400 мс могли не успеть — сборка
   уезжала в PDF недогруженной). Все <img> уже complete → печать сразу; иначе ждём load/error
   каждой незагруженной и печатаем на нуле счётчика. Сверху предохранитель 4000 мс, чтобы одна
   битая картинка не подвесила печать навсегда. Флаг done — печать ровно один раз. Инлайн-скрипт:
   в окне печати наших модулей нет. */
const printScript = `<script>(function(){var done=false;function pr(){if(done)return;done=true;window.print();}`
  + `var imgs=[].slice.call(document.images),pending=0;`
  + `imgs.forEach(function(img){if(img.complete)return;pending++;`
  + `function tick(){if(--pending===0)pr();}`
  + `img.addEventListener("load",tick);img.addEventListener("error",tick);});`
  + `if(pending===0)pr();setTimeout(pr,4000);})();<\/script>`;

/* Обвязка одного поста в порядке сборки: суппорт → коробка → накладка. Чистая функция от
   состава поста (comp = EPPosts.postComposition) и ФАКТИЧЕСКОЙ коробки (box — точная
   comp.box либо стандартно-совместимый фолбэк comp.boxFallback; выбор между ними остаётся
   за приложением, оно одно знает тип стены проекта).
   Живёт здесь, а не в оркестраторе, не ради красоты: количество суппорта стояло в app.js
   литералом «1», и по немецко-французской сборке монтажник получал по документу одну
   планку на два поста — дефект, которого не мог поймать ни один автотест, потому что
   app.js в тесты не грузится. Формат строк всё равно принадлежит этому документу
   (см. fittings в описании data ниже), так что правило и проверяется рядом с ним.
   Возвращает [{role, name, code, count}] — ровно те строки, что печатает таблица
   «Обвязка поста». */
function buildFittings(comp, box, lighting) {
  const fittings = [];
  if (!comp) return fittings;
  /* Механизмы групп света (EPLightingPlan.rowsByPost) — ПЕРВЫМИ в обвязке: монтажник ставит их
     в коробку раньше всего остального, они физически стоят ЗА клавишами. В таблице модулей выше
     их нет и быть не может — модуля рамки они не занимают (там стоит клавиша), поэтому место
     механизма в документе именно здесь, в обвязке, с указанием модуля и группы.
     Пробел подбора печатаем СТРОКОЙ С НУЛЁМ и текстом причины из расчёта: монтажник обязан
     увидеть, что за клавишей ничего не стоит, ДО поездки на объект. Это то же правило, по
     которому «суппорт не требуется» пишется словами, а не пропускается. */
  (Array.isArray(lighting) ? lighting : []).forEach(r => {
    if (!r) return;
    const where = `Механизм · модуль ${r.moduleLabel || "—"} · группа «${r.groupLabel || "—"}»`;
    /* keyIndex — позиция клавиши в посте — едет ВМЕСТЕ со строкой обвязки: по нему документ
       раскладывает эти строки в ТОМ ЖЕ порядке, что таблицу модулей и взрыв-схему
       (cardFittingOrder ниже). Без него обвязка печаталась плоским порядком набора, и адреса
       «1.1 · 2.1–2 · 1.2» спорили с «1.1 · 1.2 · 2.1–2» в таблице над ней. */
    const at = { keyIndex: r.keyIndex };
    if (r.missing) fittings.push(Object.assign(at, { role: where, name: r.missingText || "механизм не подобран", code: null, count: 0 }));
    else fittings.push(Object.assign(at, { role: where, name: r.name, code: r.code, count: 1 }));
  });
  /* Подсветка клавиш: аксессуары-LED, вставленные в механизмы (comp.backlight). Одинаковые
     артикулы сводим в count — как «N × суппорт», а не строкой на каждый LED. Пробел подбора
     (механизм подсветку принимает, совместимой в каталоге нет) печатаем словами со счётчиком
     механизмов и НУЛЁМ в «Кол.» — как «суппорт не требуется»: пустое место монтажник читает
     как забытую позицию, а в заказ пробел не идёт (buildHtml печатает 0 как прочерк).
     Формулировка «подсветка не подобрана» — та же, что в смете (estimate.js) и своде
     поставщику (supplierSpec.js); менять только вместе. Порядок — сразу за клавишами (механизмы
     групп света выше) и до суппорта, как в смете: LED вставлен в механизм. Строки без keyIndex —
     cardFittingOrder оставляет их после упорядоченных по клавишам, сохраняя этот порядок. */
  const back = comp.backlight;
  if (back) {
    const agg = new Map();
    (Array.isArray(back.items) ? back.items : []).forEach(u => {
      const acc = u && u.accessory;
      if (!acc) return;
      const k = String(acc.code || acc.name);
      const cur = agg.get(k);
      if (cur) cur.count += 1;
      else agg.set(k, { role: "Подсветка", name: acc.name, code: acc.code || null, count: 1 });
    });
    agg.forEach(row => fittings.push(row));
    const gapCount = Array.isArray(back.gaps) ? back.gaps.length : 0;
    if (gapCount) fittings.push({ role: "Подсветка",
      name: gapCount > 1 ? `${gapCount} × подсветка не подобрана` : "подсветка не подобрана",
      code: null, count: 0 });
  }
  /* Термодатчик терморегулятора (К5в, владелец 21.10 «да, добавь в лист монтажника»): выносной
     датчик 02965.1, по одному на терморегулятор «с датчиком» (comp.sensors — уже с учётом решения
     поста «без датчика», тогда items пуст и строки нет). Одинаковые артикулы сводим в count, пробел —
     словами с нулём, как подсветка. Порядок — сразу за подсветкой (датчик относится к механизму-
     терморегулятору), до суппорта. Во взрыв-схему датчик НЕ идёт: он не механизм рамки (её строит
     отдельная buildExplodedSpec по mechanismIds, а датчик туда не входит). */
  const sens = comp.sensors;
  if (sens) {
    const agg = new Map();
    (Array.isArray(sens.items) ? sens.items : []).forEach(u => {
      const s = u && u.sensor;
      if (!s) return;
      const k = String(s.code || s.name);
      const cur = agg.get(k);
      if (cur) cur.count += 1;
      else agg.set(k, { role: "Термодатчик", name: s.name, code: s.code || null, count: 1 });
    });
    agg.forEach(row => fittings.push(row));
    const gapCount = Array.isArray(sens.gaps) ? sens.gaps.length : 0;
    if (gapCount) fittings.push({ role: "Термодатчик",
      name: gapCount > 1 ? `${gapCount} × термодатчик не подобран` : "термодатчик не подобран",
      code: null, count: 0 });
  }
  /* Суппорт: сколько насчитал состав (столько же, сколько коробок), а не «одна планка».
     Изделие, которое по номенклатуре монтируется В КОРОБКУ БЕЗ ПЛАНКИ (крышки IP55,
     принцип NO_SUPPORT), даёт строку «не требуется» с нулём — buildHtml напечатает в
     «Кол.» прочерк. Совсем пропустить строку нельзя: пустое место в обвязке монтажник
     читает как забытую позицию и звонит уточнять. А вот суппорт, который просто НЕ
     ПОДОБРАЛСЯ (пробел каталога), словами не описываем — «не требуется» соврало бы. */
  if (comp.support && comp.supportCount) {
    /* assumed — «артикул подобран нами, заказчиком не подтверждён» (postComposition.supportAssumed):
       монтажное правило у накладки в номенклатуре есть, а планки под него нет, и она выбрана
       по серии и модульности. Монтажник должен видеть это ДО поездки на объект, поэтому
       признак едет строкой обвязки и печатается рядом с артикулом. */
    fittings.push({ role: "Суппорт", name: comp.support.name, code: comp.support.code, count: comp.supportCount,
      assumed: !!comp.supportAssumed });
  } else if (comp.supportNotRequired) {
    fittings.push({ role: "Суппорт", name: "не требуется", code: null, count: 0 });
  }
  if (box && comp.boxCount) fittings.push({ role: "Монтажная коробка", name: box.name, code: box.code, count: comp.boxCount });
  /* Накладка на сборку ровно одна при любом числе постов: импосты делят её изнутри,
     но заказывается она целиком — в отличие от коробок и планок.
     frameAvailability — единое состояние из EPPosts: исчезнувший артикул и снятая
     позиция обязаны быть названы здесь теми же словами, что в смете, подсказке и КП.
     Старый comp без нового поля сохраняет прежнее поведение. */
  const frameInfo = comp.frameAvailability;
  if (frameInfo && !frameInfo.unset) {
    fittings.push({ role: "Накладка", name: frameInfo.displayName,
      code: frameInfo.code || null, count: 1, frameState: frameInfo.state });
  } else if (!frameInfo && comp.frame) {
    fittings.push({ role: "Накладка", name: comp.frame.name, code: comp.frame.code, count: 1 });
  }
  return fittings;
}

/* ПОРЯДОК МОДУЛЕЙ В КАРТОЧКЕ ПОСТА — ОДНО ПРАВИЛО НА ВСЮ КАРТОЧКУ. Карточка показывает одни и те
   же модули ТРИЖДЫ: строками таблицы, деталями взрыв-схемы и строками «Обвязка поста» (механизмы
   групп света стоят ЗА клавишами и адресуются тем же «пост.модуль»). Монтажник читает все три
   блока рядом.
   Таблица немецко-французской сборки идёт ПО ПОСТАМ (moduleGroups: «Пост 1 → 1.1, 1.2», «Пост 2
   → 2.1–2»), а взрыв-схема шла плоским порядком набора — и адреса в двух блоках расходились
   («1.1, 2.1–2, 1.2» против «1.1, 1.2, 2.1–2»). Номера при этом были верные: расходился ПОРЯДОК,
   а это то же самое для человека, который ищет модуль глазами.
   ⚠️ ПРАВИЛО ПРИМЕНЯЕТСЯ КО ВСЕЙ КАРТОЧКЕ, А НЕ К ОТДЕЛЬНЫМ БЛОКАМ. Прежняя правка починила
   таблицу и схему и забыла обвязку — та печатала механизмы групп света плоским порядком набора,
   и адреса разошлись ровно так же, только в третьем блоке. Поэтому порядок обвязки считается
   ЗДЕСЬ ЖЕ (cardFittingOrder) и из того же cardModuleOrder: чтобы «применили к двум блокам из
   трёх» больше не могло случиться, третьего места, где порядок задаётся, просто нет.
   Раскладка по постам применяется, только когда постов БОЛЬШЕ ОДНОГО: у обычной итальянской
   накладки сборка одна, и порядок остаётся прежним плоским байт в байт.
   Возвращает строки модулей (те же объекты, что пришли) в порядке карточки. */
const byPosts = moduleGroups => Array.isArray(moduleGroups) && moduleGroups.length > 1;
function cardModuleOrder(moduleGroups, modules) {
  if (byPosts(moduleGroups)) {
    return moduleGroups.reduce((all, g) => all.concat(Array.isArray(g.modules) ? g.modules : []), []);
  }
  return Array.isArray(modules) ? modules.slice() : [];
}

/* Позиция клавиши (keyIndex) → её место в порядке карточки. Читаем СТРОГО: keyIndex может не
   прийти вовсе (старые вызовы buildFittings без него), и Number(undefined) = NaN не должен
   становиться нулём — иначе строка без адреса уехала бы в начало обвязки. */
const keyIndexOf = row => {
  const k = Number(row && row.keyIndex);
  return Number.isInteger(k) && k >= 0 ? k : null;
};
/* Обвязка поста в порядке карточки: строки механизмов групп света (они несут keyIndex своей
   клавиши) идут в порядке cardModuleOrder, остальные узлы — суппорт → коробка → накладка —
   остаются на своих местах и в своём порядке сборки.
   Строку, чьей клавиши в раскладке по постам нет вовсе (механизм шире накладки — ушёл в
   overflow), НЕ теряем: она встаёт после упорядоченных, как и деталь в схеме. */
function cardFittingOrder(fittings, moduleGroups, modules) {
  const list = Array.isArray(fittings) ? fittings : [];
  const pos = new Map();
  cardModuleOrder(moduleGroups, modules).forEach(m => {
    const k = keyIndexOf(m);
    if (k !== null && !pos.has(k)) pos.set(k, pos.size);
  });
  if (!pos.size) return list.slice();
  const keyed = [], rest = [];
  list.forEach(f => (keyIndexOf(f) === null ? rest : keyed).push(f));
  const at = f => { const k = keyIndexOf(f); return pos.has(k) ? pos.get(k) : Infinity; };
  keyed.sort((a, b) => at(a) - at(b));   /* сортировка устойчива: строки вне раскладки сохраняют свой порядок */
  return keyed.concat(rest);
}

/* ГАЛОЧКИ ЛИСТА (К11-3б) — ОДНА ТОЧКА, где произвольный вход превращается в набор булевых флагов.
   Оркестратор кладёт нормализованный набор в data.options (13 флагов из EPInstallSheetOptions);
   документ по каждому флагу показывает/прячет СВОЙ блок. Старые вызовы (без data.options — тесты,
   лист одного поста из конструктора до К11-3в) должны печатать лист КАК СЕГОДНЯ: все блоки
   включены, вид поста — из прежнего data.assemblyView, а «Общая сборка» (крупная картинка) по
   умолчанию ВЫКЛЮЧЕНА (она новая, иначе собранная картинка задвоилась бы с «Иллюстрацией»).
   Отсутствующий ключ в переданном наборе читаем как «включён» (!==false): полупустой объект не
   должен внезапно опустошить лист — это тот же принцип «умолчание = сегодняшнее поведение». */
const OPTION_KEYS = ["plan", "number", "illustration", "assembled", "exploded", "fill", "modules",
  "box", "articles", "notes", "description", "prices", "lighting", "supplier"];
function resolveOptions(data) {
  const src = data && data.options;
  const out = {};
  if (src && typeof src === "object") {
    OPTION_KEYS.forEach(k => { out[k] = src[k] !== false; });
    return out;
  }
  OPTION_KEYS.forEach(k => { out[k] = true; });
  out.assembled = false;                                   // новый блок — старый вызов его не печатает
  out.exploded = !data || data.assemblyView !== "assembled";  // прежний выбор вида поста
  return out;
}

/* data = {
     title?, subtitle?,
     options?,                                   // галочки листа (13 флагов), см. resolveOptions
     header?: { project?, developer?, date? },   // пустые поля не печатаются
     planBlockHtml?: string,                     // план с бирками номеров постов (EPPlanLabels),
                                                 // готовая секция от оркестратора — см. ниже
     posts: [ {
       number, room?, standardLabel?, german?: { postCount },
       frameName?, frameCode?, color?, height?, purpose?,
       modules: [ { label, name, code, note? } ],       // строки таблицы модулей (плоские)
       moduleGroups?: [ { post, capacity, modules:[…] } ],  // нумерация ПО ПОСТАМ (если >1 поста)
       priceText?: string,                              // «Стоимость блока» готовой строкой (moneyShown,
                                                        // валюта показа) — печатается в мете по opt.prices
       assembledImageHtml?: string,                     // готовая картинка собранного поста (EPPostImage)
       explodedViewHtml?: string,                       // взрыв-схема поста (EPExplodedView) — деталь → выносная линия → артикул
       fittings: [ { role, name, code, count, keyIndex? } ]  // обвязка: механизмы групп света →
                                                        // подсветка клавиш → суппорт → коробка →
                                                        // накладка. У строк
                                                        // групп света keyIndex — позиция их
                                                        // клавиши в посте: по нему документ сам
                                                        // ставит их в порядок карточки
     } ],
     lightingHtml?: string,                      // блок «Группы света» (EPLightingPlan.buildHtml):
                                                 // какие механизмы подставил расчёт, сколько нужно
                                                 // импульсных реле и какие места остались без
                                                 // подстановки. Печатается ПОСЛЕ карточек постов
                                                 // и ПЕРЕД подвалом: это свод по проекту, а не
                                                 // состав конкретного поста (состав уже в обвязке)
     supplierSpecHtml?: string,                  // сводная спецификация по артикулам (EPSupplierSpec),
                                                 // готовая секция от оркестратора — см. ниже
     assembledLargeHtml?: string,                // КРУПНАЯ собранная картинка (EPPostImage, size lg)
                                                 // для блока «Общая сборка» (opt.assembled)
     options?,                                   // галочки листа (13 флагов), см. resolveOptions — ЧТО
                                                 // показать; нет поля → всё как сегодня + вид из assemblyView
     assemblyView?: "exploded" | "assembled"     // ВИД ПОСТА для СТАРОГО вызова без options (Б2): "assembled"
                                                 // — только собранная картинка без взрыв-схемы; иначе —
                                                 // собранная картинка + взрыв-схема. С options не читается
   }
   deps = { esc(s), logo? }.   // logo — data-URL логотипа компании (EPPrefs); пусто → шапка как раньше

   planBlockHtml печатается СРАЗУ ПОСЛЕ шапки и ПЕРЕД карточками постов — своей страницей:
   монтажник сначала видит, где на объекте пост № 7, и только потом читает его состав. Секцию
   целиком собирает EPPlanLabels (координаты бирок, вписывание чертежа в лист), потому что
   геометрию холста знает только оркестратор; сюда она приходит готовой строкой с инлайн-стилями,
   как assembledImageHtml и explodedViewHtml. Плана в проекте нет — поле пустое, документ
   собирается ровно как раньше.

   supplierSpecHtml печатается ПОСЛЕ всех карточек постов, своей страницей: это приложение
   для поставщика (одинаковые артикулы сведены с количествами), а не рабочий материал
   монтажника — сначала он читает свои посты, свод идёт следом и отрывается отдельно.
   Секцию целиком собирает EPSupplierSpec; сюда она приходит готовой строкой с инлайн-стилями,
   как planBlockHtml.
   Свод — ПОСЛЕДНИЙ блок документа, ниже подвала («Документ для монтажа…»). Подвал стоял
   после свода и печатался НА ЕГО СТРАНИЦЕ: страницу отрывают и отдают поставщику, а он
   читал адресованную монтажнику приписку про позиции модулей. Денежных формулировок здесь
   нет, но разделение обязано быть тем же, что в КП (offerPdf.js, где на отрывной лист
   уезжала оговорка о ценах): всё, что адресовано читателю ЭТОГО документа, остаётся на
   его страницах.
   Возвращает строку полного HTML-документа с авто-печатью. */
function buildHtml(data, deps) {
  const esc = deps.esc;
  const posts = (data && data.posts) || [];
  const single = posts.length === 1;
  /* ВЫБОР БЛОКОВ ЛИСТА — ОДНА ТОЧКА НА ВЕСЬ ДОКУМЕНТ (К11-3б). Галочки нормализуются здесь (resolveOptions),
     и каждый блок ниже гейтится СВОИМ флагом. Решение принимается ЗДЕСЬ, а не в renderPost для каждого
     поста, чтобы у выбора не было краёв: все посты одного листа одинаковы.
     «Иллюстрация» (opt.illustration) — маленькая собранная картинка в карточке; «Общая сборка»
     (opt.assembled) — ТА ЖЕ картинка КРУПНО, во всю ширину карточки, отдельным блоком; «Взрыв-схема»
     (opt.exploded) — разложенная по деталям схема. Все три независимы. */
  const opt = resolveOptions(data);
  /* Артикулы (opt.articles, п.4). Выключены → коды пропадают ВЕЗДЕ в листе: из столбцов «Артикул»
     обеих таблиц (их просто не добавляем ниже), из меты «Накладка [код]» и из самих НАИМЕНОВАНИЙ
     (вкраплённый код чистим тем же EPOfferOptions.itemText, что в КП). itemText резолвим ОДИН раз и
     только при выключенных артикулах — при включённых cleanName отдаёт имя как есть, лист байт-в-байт. */
  const itemText = opt.articles ? null : offerTextApi();
  const cleanName = (name, code) => itemText ? itemText(name, false, code) : name;
  /* СТОЛБЦЫ ТАБЛИЦЫ МОДУЛЕЙ — по галочкам (К11-3б): «Модуль» (позиция) → modules, «Элемент» → fill,
     «Артикул» → articles, «Примечание» → notes. Каждый столбец — пара [th, рендер ячейки]. Таблица без
     единого столбца не печатается вовсе (решение владельца, п.7). При всех включённых набор столбцов тот
     же, что был жёстко в разметке, — лист остаётся сегодняшним. */
  const moduleCols = [];
  if (opt.modules) moduleCols.push(["<th>Модуль</th>", m => `<td class="mod">${esc(m.label)}</td>`]);
  if (opt.fill) moduleCols.push(["<th>Элемент</th>", m => `<td>${esc(cleanName(m.name, m.code))}</td>`]);
  if (opt.articles) moduleCols.push(["<th>Артикул</th>", m => `<td class="code">${esc(m.code || "—")}</td>`]);
  if (opt.notes) moduleCols.push(["<th>Примечание</th>", m => `<td class="note">${esc(m.note || "")}</td>`]);
  /* СТОЛБЦЫ ОБВЯЗКИ: «Узел» и «Наименование» всегда (если таблица печатается), «Артикул» → articles,
     «Кол.» всегда. Пометку «(предположительно)» несёт ячейка артикула — вместе с ним и исчезает при
     выключенных артикулах. Сами СТРОКИ обвязки фильтруются по fill/box в renderPost (см. ниже). */
  const fittingCols = [
    ["<th>Узел</th>", f => `<td>${esc(f.role)}</td>`],
    ["<th>Наименование</th>", f => `<td>${esc(cleanName(f.name, f.code))}</td>`]
  ];
  if (opt.articles) fittingCols.push(["<th>Артикул</th>",
    f => `<td class="code">${esc(f.code || "—")}${f.assumed ? " (предположительно)" : ""}</td>`]);
  fittingCols.push(['<th class="right">Кол.</th>',
    f => `<td class="right">${Number(f.count) > 0 ? Number(f.count) : "—"}</td>`]);
  /* Логотип компании над заголовком листа (deps.logo — тот же data-URL, что в КП). Пусто →
     imgHtml вернёт "" и блок заголовка останется байт-в-байт как раньше. */
  const logoImg = docLogoApi().imgHtml(deps.logo, esc);

  /* Шапка документа: печатаем только заполненные поля (не «Проект: —»). */
  const header = data.header || {};
  const headerRows = [
    ["Проект", header.project],
    ["Разработчик", header.developer],
    ["Дата", header.date]
  ].filter(([, v]) => v != null && String(v).trim() !== "")
   .map(([k, v]) => `<span><b>${esc(k)}:</b> ${esc(v)}</span>`).join("");

  /* Одна карточка поста: шапка поста + таблица модулей + обвязка. */
  const renderPost = (post) => {
    /* Строки шапки поста — тоже только заполненные (высота/назначение/цвет появятся
       у поста в PLAN 6, здесь они уже подхватятся, когда будут). */
    /* «Накладка» в мете: с артикулами — «[код] имя», без — только имя, очищенное от вкраплённого
       кода (cleanName). При включённых артикулах строка та же, что была. */
    const frameMeta = opt.articles
      ? (post.frameCode ? `[${post.frameCode}] ${post.frameName || ""}`.trim() : post.frameName)
      : cleanName(post.frameName, post.frameCode);
    /* «Описание поста» (opt.description, К11-3б): вся мета карточки, КРОМЕ стоимости блока. Заказчик
       15.10 — клиенту нужны «номер и картинка», а не то, «чем я её шпигую»: выключенное описание гасит
       эти пункты разом. «Стоимость блока» сюда НЕ входит — она по своей галочке «Цены» (может печататься
       и при description:false). При включённом описании набор меты тот же, что был жёстко в разметке. */
    const descMeta = opt.description ? [
      ["Помещение", post.room],
      ["Высота установки", post.height],
      ["Назначение", post.purpose],
      ["Накладка", frameMeta],
      ["Цвет", post.color],
      ["Стандарт", post.standardLabel]
    ] : [];
    const meta = descMeta.concat([
      /* «Стоимость блока» (opt.prices, п.6) — та же цена и формат, что одноимённый столбец КП: готовую
         строку (в валюте показа, moneyShown) кладёт оркестратор в post.priceText, печатать ли её — решает
         галочка «Цены» (НЕ «Описание»). Старый вызов без цены (priceText нет) отфильтруется как пустой пункт. */
      ["Стоимость блока", opt.prices ? post.priceText : ""]
    ]).filter(([, v]) => v != null && String(v).trim() !== "")
     .map(([k, v]) => `<div class="post-meta-item"><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("");

    /* Строка модуля — только из включённых столбцов (moduleCols). Пустой список столбцов обрабатываем
       на уровне всей таблицы (ncols ниже), сюда он не попадёт. */
    const ncols = moduleCols.length;
    const moduleTr = m => `<tr>${moduleCols.map(([, td]) => td(m)).join("")}</tr>`;
    /* Раскладка модулей ПО ПОСТАМ: когда постов больше одного (немецкий стандарт,
       двухрядные), модули идут группами под подзаголовком «Пост N» — монтажнику важно, что
       это отдельные коробки. Один пост (итальянская сплошная накладка) или нет moduleGroups
       (старые вызовы) — плоская таблица как прежде.
       ⚠️ САМИ НОМЕРА МОДУЛЕЙ ЗАДАЁТ ОРКЕСТРАТОР (app.js, buildPostSheet) — и он обязан дать
       ОДИН адрес модуля на всю карточку: та же строка стоит в таблице, в обвязке ниже и во
       взрыв-схеме, монтажник читает их рядом. Пока таблица нумеровала модули заново в каждом
       посте, а обвязка — сквозняком, одна клавиша имела в одной карточке два номера. */
    const groups = post.moduleGroups;
    /* colspan строк-подзаголовков/«пусто» = числу ВКЛЮЧЁННЫХ столбцов. « · до X мод.» в подзаголовке
       «Пост N» — это модульность (opt.modules): выключена → суффикс пропадает (п.2), сам подзаголовок
       (физическая коробка) остаётся. */
    const moduleRows = byPosts(groups)
      ? groups.map(g => {
          const rows = (g.modules || []).map(moduleTr).join("") || `<tr><td colspan="${ncols}" class="empty">Пост без механизмов</td></tr>`;
          return `<tr class="post-row"><td colspan="${ncols}">Пост ${esc(g.post)}${opt.modules && g.capacity ? ` · до ${esc(g.capacity)} мод.` : ""}</td></tr>${rows}`;
        }).join("")
      : (post.modules || []).map(moduleTr).join("") || `<tr><td colspan="${ncols}" class="empty">Пост без механизмов</td></tr>`;

    /* Кол. без количества — прочерк, а не «0»: так печатается узел, которого в поставке
       нет по устройству изделия (суппорт «не требуется» у крышек IP55). Ноль монтажник
       читает как ошибку расчёта, прочерк — как «нечего везти».
       f.assumed — артикул подобран нами и заказчиком не подтверждён: печатаем пометку
       ВПЛОТНУЮ к артикулу, иначе догадка неотличима от согласованной позиции. Формулировка
       та же, что в смете (estimate.js) и в панели «Состав поста» (app.js) — менять только
       вместе, разнобой в документах хуже, чем отсутствие пометки.
       ⚠️ ПОРЯДОК СТРОК — ТОТ ЖЕ, ЧТО У ТАБЛИЦЫ ВЫШЕ И У ВЗРЫВ-СХЕМЫ (cardFittingOrder поверх
       cardModuleOrder): механизмы групп света адресуются модулями клавиш, и печатать их
       порядком набора, пока таблица идёт по постам, значило бы дать монтажнику третий,
       несогласованный список адресов. */
    /* СТРОКИ обвязки по галочкам (п.1, п.3): строка монтажной коробки живёт по box, ВСЕ остальные
       (механизмы групп света, подсветка, суппорт, накладка, термодатчик) — по fill. Коробка от fill
       не зависит: fill выкл + box вкл → обвязка из одной строки коробки. Порядок карточки
       (cardFittingOrder) считаем ДО фильтра — он не должен зависеть от набора галочек. */
    const fittingRows = cardFittingOrder(post.fittings, groups, post.modules)
      .filter(f => f.role === "Монтажная коробка" ? opt.box : opt.fill)
      .map(f => `<tr>${fittingCols.map(([, td]) => td(f)).join("")}</tr>`).join("");

    /* Для немецко-французского стандарта монтажнику важно, что коробок НЕСКОЛЬКО
       (пост = 2 модуля), а между постами — импосты; иначе он поставит одну коробку.
       Суппортов столько же: планка садится в каждую коробку, а прежнее примечание
       молчало про них — и на две коробки везли одну планку. Число суппортов берём из
       данных поста, но упоминаем только когда оно пришло (старые вызовы без
       supportCount печатают примечание ровно как раньше). */
    const germanSupports = post.german && Number(post.german.supportCount) > 1
      ? ` и <b>${Number(post.german.supportCount)}</b> суппорта (по одному в каждую коробку)`
      : "";
    /* Плашка живёт по той же галочке «Монтажная коробка» (opt.box), что и строка коробки
       в обвязке: это разъяснение про коробки/импосты и адресовано монтажнику. В наборе
       «Клиенту» (box:false) её нет, в «Строителю»/миграции/старых вызовах (box:true) — на
       месте байт-в-байт. Решение владельца 28.10: «убери» плашку из листа «Клиенту». */
    const germanNote = opt.box && post.german && post.german.postCount > 1
      ? `<div class="german-note">Немецко-французский стандарт: сборка разбита на <b>${Number(post.german.postCount)}</b> поста по 2 модуля — <b>${Number(post.german.postCount)}</b> монтажные коробки${germanSupports}, между постами устанавливаются импосты.</div>`
      : "";

    /* Собранный пост картинкой (EPPostImage): показывает разделение на посты и импосты —
       та же иллюстрация, что в конструкторе/КП. Готовый HTML с инлайн-стилями (без
       экранного CSS), поэтому в печати не разваливается. Галочка «Иллюстрация» (opt.illustration). */
    const illus = opt.illustration && post.assembledImageHtml ? `<div class="post-illus">${post.assembledImageHtml}</div>` : "";
    /* «Общая сборка» (opt.assembled) — ТА ЖЕ собранная накладка, но КРУПНО, во всю ширину карточки
       (решение владельца 27.10). Отдельный блок, независимый от «Иллюстрации»: можно обе, можно ни
       одной. Крупную картинку (size lg) собирает оркестратор — post.assembledLargeHtml. */
    const assembled = opt.assembled && post.assembledLargeHtml ? `<div class="post-assembled">${post.assembledLargeHtml}</div>` : "";
    /* Взрыв-схема ДОПОЛНЯЕТ собранную картинку (не заменяет): по ней монтажник видит состав поста
       с артикулом каждой детали. Готовый HTML с инлайн-стилями (EPExplodedView) — в печати цел.
       Галочка «Взрыв-схема» (opt.exploded) выключена → блок не печатаем. Решение про весь лист — opt,
       см. buildHtml. */
    const exploded = opt.exploded && post.explodedViewHtml
      ? `<div class="post-exploded-wrap"><div class="exploded-title">Взрыв-схема поста</div><div class="post-exploded">${post.explodedViewHtml}</div></div>`
      : "";
    /* Иллюстрация и взрыв-схема — В ОДНОМ РЯДУ (K11): раньше они шли друг под другом и съедали высоту,
       из-за чего карточка на 3–4 механизма не влезала на страницу, а взрыв-схема уезжала переносом.
       Когда есть ОБА блока — кладём их в flex-ряд, рядом (если влезает) или схема под иллюстрацией
       (flex-wrap), иначе (только иллюстрация в виде «общая сборка», либо только схема) печатаем одиночным
       блоком. САМ РЯД делим: когда схема переносится под иллюстрацию, Chrome может разорвать flex-контейнер
       между этими двумя flex-строками — иллюстрация остаётся на прежней странице под шапкой, а схема целиком
       уходит на следующую (решение владельца 27.10, см. CSS .post-visuals / .post-exploded-wrap). */
    const visuals = (illus && exploded) ? `<div class="post-visuals">${illus}${exploded}</div>` : (illus + exploded);
    /* Карточка ТЕЧЁТ целиком — шапка, мета, таблицы переносятся между страницами где угодно (решение
       владельца 26.10: «а в чём проблема делить пост на две страницы, взрыв-схема только не раздельная»).
       Прежде шапку+мету+визуалы держал неделимый .post-keep, и этот ~450px-блок не паковался на страницу,
       оставляя снизу пустоту. Теперь неделима ТОЛЬКО сама взрыв-схема с её заголовком (.post-exploded-wrap) —
       иллюстрация и всё остальное свободно разрываются. */
    /* Бейдж «Пост № N» — галочка «№ поста» (opt.number). Выключена → шапки-бейджа нет; бирки с
       номерами на плане остаются (план без номеров бессмыслен), они живут в planBlockHtml. */
    const head = opt.number ? `<div class="post-card-head"><span class="post-badge">Пост № ${esc(post.number)}</span></div>` : "";
    /* Таблица модулей — только если остался хоть один столбец (п.7): без «Модуль/Элемент/Артикул/
       Примечание» печатать нечего, таблица уходит целиком. При всех включённых шапка та же, что была. */
    const modulesTable = ncols
      ? `<table class="modules"><thead><tr>${moduleCols.map(([th]) => th).join("")}</tr></thead>
        <tbody>${moduleRows}</tbody></table>`
      : "";
    /* Обвязка — заголовок «Обвязка поста» и таблица печатаются, только если осталась хоть одна строка
       (п.7: пустая таблица не печатается вместе с заголовком — это уже было для пустой обвязки). */
    const fittingsTable = fittingRows
      ? `<div class="fittings-title">Обвязка поста</div>
      <table class="fittings"><thead><tr>${fittingCols.map(([th]) => th).join("")}</tr></thead>
        <tbody>${fittingRows}</tbody></table>`
      : "";
    /* Пустой <dl class="post-meta"> не печатаем: при выключенном описании и без цены (набор «Клиенту»)
       внутри не осталось бы ни одного пункта, а пустой dl даёт лишний отступ в карточке. */
    const metaBlock = meta ? `<dl class="post-meta">${meta}</dl>` : "";
    return `<section class="post-card">
      ${head}
      ${metaBlock}
      ${assembled}
      ${visuals}
      ${germanNote}
      ${modulesTable}
      ${fittingsTable}
    </section>`;
  };

  /* Один пост — печатаем как есть; покомнатный режим (Блок 5.1: data.roomSections) —
     каждая комната со своей страницы с количеством постов, фрагментом плана комнаты и
     карточками; иначе обычный проект целиком — группируем по помещениям подряд. */
  let body;
  if (Array.isArray(data.roomSections) && data.roomSections.length) {
    body = data.roomSections.map(sec => {
      const list = Array.isArray(sec.posts) ? sec.posts : [];
      const countBadge = sec.postCountText
        ? ` <span class="room-post-count">${esc(sec.postCountText)}</span>`
        : "";
      const roomPlan = opt.plan && sec.planHtml ? `<div class="room-plan">${sec.planHtml}</div>` : "";
      return `<div class="room-group room-page">`
        + `<h2 class="room-heading">${esc(sec.title || sec.roomName || "Без помещения")}${countBadge}</h2>`
        + roomPlan
        + list.map(renderPost).join("")
        + `</div>`;
    }).join("");
  } else if (single) {
    body = renderPost(posts[0]);
  } else {
    const groups = new Map();   /* Map сохраняет порядок первого появления помещения */
    posts.forEach(p => {
      const room = (p.room && String(p.room).trim()) || "Без помещения";
      const floor = p.floorName && String(p.floorName).trim() ? String(p.floorName).trim() : "";
      const key = floor ? `${floor} · ${room}` : room;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(p);
    });
    body = [...groups].map(([room, list]) =>
      `<div class="room-group"><h2 class="room-heading">${esc(room)}</h2>${list.map(renderPost).join("")}</div>`
    ).join("");
  }
  const interFloorLinks = (deps && deps.interFloorLinksHtml) || (data && data.interFloorLinksHtml) || "";

  const title = esc(data.title || "Лист монтажника");
  const subtitle = esc(data.subtitle || (single ? "Помодульная раскладка поста" : "Помодульная раскладка постов по проекту"));

  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>
  @page{size:A4;margin:14mm}body{font-family:Arial,sans-serif;color:#172b3f;font-size:12px;margin:0}
  h1{font-size:22px;color:#1675c8;margin:0 0 4px}.sub{color:#687f94;margin-bottom:16px}
  .doc-head{display:flex;flex-wrap:wrap;gap:6px 18px;padding:10px 12px;background:#edf6ff;border-radius:10px;margin-bottom:18px;color:#33465a;font-size:11px}
  /* Заголовок комнаты держится со своей ПЕРВОЙ карточкой (break-after:avoid): прежде он мог остаться
     внизу страницы, а карточки комнаты уезжали на следующую. */
  .room-heading{font-size:15px;color:#185d96;margin:12px 0 8px;padding-bottom:6px;border-bottom:2px solid #d8e6f2;break-after:avoid;page-break-after:avoid;display:flex;align-items:baseline;justify-content:space-between;gap:12px}
  .room-post-count{font-size:12px;font-weight:normal;color:#687f94;white-space:nowrap}
  .room-page{break-before:page;page-break-before:always}
  .room-plan{margin:0 0 10px}
  /* Карточку НЕ держим целиком на одной странице (K11): когда она не влезает в остаток листа (например,
     идёт сразу под планом), прежний break-inside:avoid уводил её ВСЮ на новую страницу и оставлял под
     планом пустое место. Теперь карточка течёт — таблицы при необходимости переносятся по строкам, —
     а неделимыми остаются только ряд иллюстрации+схемы (.post-visuals) и сама взрыв-схема (.post-exploded). */
  /* K11 раунд 4: вертикальные отступы карточки срезаны (padding 14→10, margin 14→10, head/meta/visuals
     по 10→6). Шрифты и горизонтальные поля не трогаем — только пустота по вертикали, которой владелец
     насчитал «очень много». На проекте из нескольких постов эти миллиметры решают, сколько постов
     ляжет на страницу. */
  .post-card{border:1px solid #d8e6f2;border-radius:12px;padding:10px 16px;margin:0 0 10px}
  .post-card-head{margin-bottom:5px}
  .post-badge{display:inline-block;background:#1675c8;color:#fff;font-weight:bold;border-radius:8px;padding:4px 12px;font-size:14px}
  .post-meta{display:flex;flex-wrap:wrap;gap:6px 22px;margin:0 0 6px}
  .post-meta-item{margin:0}.post-meta dt{color:#687f94;font-size:10px;text-transform:uppercase;letter-spacing:.03em}.post-meta dd{margin:0;font-weight:bold}
  .german-note{background:#fff5e6;border:1px solid #f0d8ac;border-radius:8px;padding:8px 10px;margin:0 0 10px;font-size:11px;color:#7a5a17}
  table{width:100%;border-collapse:collapse;margin-top:6px}
  /* K11 раунд 4: вертикальный padding строк срезан 7→4 (горизонтальный 9 оставлен для читаемости колонок).
     Таблицы модулей и обвязки — самая длинная часть карточки; по 6px с каждой строки на проекте с
     десятками строк складываются в целую страницу экономии. Шрифт строк не меняем. */
  th,td{padding:4px 9px;border-bottom:1px solid #e2edf6;text-align:left}
  th{background:#e8f4ff;color:#185d96;font-size:11px}
  td.mod{font-weight:bold;color:#185d96;white-space:nowrap;width:64px}
  tr.post-row td{background:#f0f7ff;color:#185d96;font-weight:bold;font-size:11px}
  .post-illus{margin:0 0 6px}
  /* «Общая сборка» (K11-3б) — крупная собранная картинка во всю ширину карточки, отдельным блоком
     над рядом «иллюстрация + схема». Центрируем; сама картинка (EPPostImage, size lg) резиновая
     (max-width:100% инлайном), поэтому за карточку не вылезет. break-inside:avoid — крупный кадр не
     рвём между страницами. */
  .post-assembled{margin:0 0 8px;text-align:center;break-inside:avoid;page-break-inside:avoid}
  /* Ряд «иллюстрация + взрыв-схема» (K11, раунд 5). Прежде схема забирала остаток ряда и СЖИМАЛАСЬ
     (flex:1 1 0 у иллюстрации), а на посте с 4+ клавишами схема натурально шире карточки → иллюстрация
     схлопывалась в 0, а max-width:100% жал %-позиции схемы, но не px-боксы и текст — подписи наезжали (Д1).
     Теперь ОБА блока держат натуральную ширину (flex:0 0 auto) и ряд может ПЕРЕНОСИТЬ (flex-wrap:wrap):
     схема, не влезшая рядом с иллюстрацией, встаёт ПОД неё во всю ширину карточки (владелец: «иллюстрация и
     схема рядом, схема ниже»). Иллюстрация НИКОГДА не схлопывается — у неё своя ширина (≈182px). Ширину
     самой схемы EPExplodedView держит ≤FIT_W<654 (наращивает рядность стека), поэтому и под иллюстрацией она
     не сжимается — рассинхрона нет. */
  /* K11 раунд 6 (владелец 27.10). Ряд БОЛЬШЕ НЕ держим целиком (убран break-inside:avoid у .post-visuals):
     когда схема перенеслась под иллюстрацию, неделимый ряд ~470px целиком уезжал на следующую страницу и
     оставлял под шапкой поста пустоту до конца листа. Неделима ТОЛЬКО сама взрыв-схема вместе с её
     заголовком (.post-exploded-wrap) — владелец: «неделима только взрыв-схема, иллюстрация может остаться
     на предыдущей странице». Chrome рвёт flex-контейнер между flex-строками: в перенесённом ряду иллюстрация
     и схема — две строки, разрыв проходит между ними, иллюстрация остаётся под шапкой, схема уходит целиком.
     Заголовок схемы не осиротеет — он внутри неделимого .post-exploded-wrap, не отдельной строкой. */
  .post-visuals{display:flex;flex-wrap:wrap;align-items:flex-start;gap:6px 16px;margin:0 0 6px}
  /* Взрыв-схема печатается 1:1 (flex:0 0 auto — не сжимается): её бокс и текст заданы в px, а позиции в %,
     любое сжатие рассинхронило бы их. Иллюстрация тоже flex:0 0 auto — держит натуральную ширину и не
     схлопывается; когда рядом со схемой не помещается, перенос (wrap) уводит схему на строку ниже. */
  .post-visuals .post-illus{flex:0 0 auto;margin:0}
  /* Заголовок + схема одним неделимым блоком (break-inside:avoid): так схема не рвётся между страницами и
     её подпись-заголовок не остаётся сиротой внизу страницы (владелец 27.10). */
  .post-visuals .post-exploded-wrap{flex:0 0 auto;max-width:100%;break-inside:avoid;page-break-inside:avoid}
  .exploded-title{margin:0 0 3px;font-weight:bold;color:#185d96;font-size:12px}
  .post-exploded{margin:0;break-inside:avoid}
  td.code{font-family:"Courier New",monospace;color:#33465a}
  td.note{color:#687f94}td.right,th.right{text-align:right}td.empty{color:#687f94;font-style:italic}
  .fittings-title{margin:9px 0 0;font-weight:bold;color:#185d96;font-size:12px}
  /* Блок «Группы света» держим ЦЕЛИКОМ (не рвём по последней строке): раньше его итоговая строка
     «Механизмы подобраны расчётом …» оставалась одна на почти пустой странице. Если блок длиннее
     страницы — движок всё равно разобьёт его, это не повиснет. */
  .lighting-block{break-inside:avoid;page-break-inside:avoid}
  /* Подвал держится ЗА предыдущим блоком (break-before:avoid), иначе он срывался на отдельную страницу
     один, без содержимого (дефект K11: стр.6 из одного футера). Верхний отступ срезан 26→14: короткая
     строка не должна тянуть за собой пустую страницу. Свод поставщику ниже всё равно уходит своей
     страницей (его break-before:page), подвал остаётся с последним блоком монтажника. */
  .footer{margin-top:14px;color:#687f94;font-size:10px;break-before:avoid;page-break-before:avoid}
  @media print{button{display:none}}
  </style></head><body>
  <div style="display:flex;justify-content:space-between;align-items:flex-start">
    <div>${logoImg}<h1>${title}</h1><div class="sub">${subtitle}</div></div>
    <button onclick="window.print()">Печать / PDF</button>
  </div>
  ${headerRows ? `<div class="doc-head">${headerRows}</div>` : ""}
  ${opt.plan ? (data.planBlockHtml || "") : ""}
  ${body}${interFloorLinks ? "\n  " + interFloorLinks : ""}
  ${opt.lighting && data.lightingHtml ? `<div class="lighting-block">${data.lightingHtml}</div>` : ""}
  ${opt.description ? `<div class="footer">Документ для монтажа. Позиции модулей указаны слева направо, как в собранной накладке.</div>` : ""}
  ${opt.supplier ? (data.supplierSpecHtml || "") : ""}
  ${printScript}</body></html>`;
}

/* Двойной экспорт: браузеру — namespace (сборщика нет, PLAN 2.2),
   Node — module.exports для автотестов (PLAN 7.1). */
const api = { buildHtml, buildFittings, cardModuleOrder, cardFittingOrder };
if (typeof window !== "undefined") window.EPInstallSheet = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

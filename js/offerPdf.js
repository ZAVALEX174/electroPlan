/* Коммерческое предложение (печать/PDF) — сборка HTML-документа (PLAN 2.1).
   Модуль знает только про готовую смету (est из EPEstimate.build) и форматтеры,
   переданные аргументами: ни state, ни window.open, ни toast. Открытие окна и
   расчёт остаются в app.js. Так HTML КП можно проверить автотестом, не поднимая
   браузер (PLAN 7.1).

   Интерфейс приложению — window.EPOfferPdf.buildHtml(est, deps). */
(() => {
"use strict";

/* Оговорку о неполноте итога берём из EPEstimate.pricelessNote(est) — ТОЙ ЖЕ функции, что печатает
   её на экране (js/app.js #pricelessStatus). Резолвим как roomCarry свою геометрию: в браузере
   namespace уже загружен (estimate.js подключён раньше offerPdf.js), в Node — через require. Это
   не state и не DOM, а переиспользование чистой логики — общая формулировка не имеет права на
   вторую копию (§7.1). Отсутствие модуля не срывает сборку документа: тогда оговорки просто нет. */
function defaultEstimate() {
  if (typeof window !== "undefined" && window.EPEstimate) return window.EPEstimate;
  if (typeof require !== "undefined") return require("./estimate.js");
  return { pricelessNote: () => "" };
}

/* Картинки бланка (логотип в шапке, подпись/печать в конце КП) рисует ОБЩИЙ EPDocImages — то же
   правило разметки и тот же пустой случай ("" при отсутствии), что и у листа монтажника (§7.1):
   безопасный <img> из data-URL живёт в одном месте, этот документ решает только КУДА и с какой
   геометрией поставить готовую строку. Резолвим как EPEstimate: в браузере namespace уже загружен,
   в Node — через require; без модуля картинок просто нет. */
function docImagesApi() {
  if (typeof window !== "undefined" && window.EPDocImages) return window.EPDocImages;
  if (typeof require !== "undefined") return require("./docImages.js");
  return { imgHtml: () => "" };
}

/* Деление строк сметы на обычные и добор — ЕДИНОЕ правило EPPackTopUp.splitRows (§7.1): КП печатает
   обычную спецификацию без добора, а добор — отдельным разделом. Резолвим как EPEstimate. Без модуля
   добора в смете всё равно нет (его строит build через тот же EPPackTopUp) — тогда split вернёт все
   строки обычными, и КП выглядит как до К6б. */
function packTopUpApi() {
  if (typeof window !== "undefined" && window.EPPackTopUp) return window.EPPackTopUp;
  if (typeof require !== "undefined") return require("./packTopUp.js");
  return null;
}

/* Блок денежных итогов + оговорка — ОДНА вёрстка на КП и экспликацию (EPDocTotals, §7.1, решение
   владельца 05.11 «экспликация считает как в КП»). Резолвим как EPEstimate: в браузере namespace уже
   загружен (docTotals.js подключён раньше offerPdf.js), в Node — через require. */
function docTotalsApi() {
  if (typeof window !== "undefined" && window.EPDocTotals) return window.EPDocTotals;
  if (typeof require !== "undefined") return require("./docTotals.js");
  return { footerHtml: () => "" };
}

/* Предел длины редактируемых условий сделки. «Соглашение сторон» — это несколько абзацев (условия
   оплаты, поставка до 180 дней, претензии, срок действия цен), а не документ: 2000 символов — это
   ~30–40 строк, с большим запасом на любые разумные условия. Больше почти наверняка не условия КП,
   а случайная вставка; предел защищает и печать (текст не разносит вёрстку A4), и хранилище (EPPrefs
   → LocalStorage: 2000 символов ≪ квоты, рядом с data-URL логотипа это ничто). Ограничение применяет
   ВВОД (app.js обрезает при сохранении, textarea maxlength не даёт напечатать больше — обрезка видима,
   не «молча»); число ЭКСПОРТИРУЕМ, чтобы у ввода и печати был ОДИН предел, а не две копии. */
const MAX_TERMS_CHARS = 2000;

/* Подвал «Условия сделки» — редактируемый человеком текст (EPPrefs.companyTerms), бланк КОМПАНИИ, а
   не свойство проекта (как логотип/наборы столбцов): вписал один раз — стоит во всех своих КП. ОДНО
   правило в одном месте (§7.1): ЧТО печатается в подвале условий, решает только эта функция. Живёт
   здесь, в offerPdf, а НЕ рядом с pricelessNote в estimate: pricelessNote производна от est.missing
   (неполнота сметы) и печатается в обоих документах, а этот текст к смете и цифрам отношения не имеет
   и идёт ТОЛЬКО в КП (в лист монтажника не идёт — тот не коммерческий документ). Пусто → "" (никакого
   пустого блока: без текста КП обязан выглядеть байт-в-байт как раньше — отдельный проверяемый случай).
   Это ТЕКСТ, а не HTML: экранируем целиком (конвенция 4), затем переносы строк человека → <br>, чтобы
   его абзацы сохранились в печати. Порядок важен — сначала esc (он не трогает \n), потом \n → <br>:
   обратный порядок экранировал бы уже вставленные <br>. \r\n и одиночный \r приводим к \n. */
function termsFooterHtml(terms, esc) {
  const raw = typeof terms === "string" ? terms.trim() : "";
  if (!raw) return "";
  const e = typeof esc === "function" ? esc : (s => String(s));
  const body = e(raw.replace(/\r\n?/g, "\n")).replace(/\n/g, "<br>");
  return `<div class="terms">${body}</div>`;
}

/* Блок подписи и печати в КОНЦЕ КП (итоги встречи 24.08 §1.3: подпись и печать — опция бланка).
   Картинки — бланк КОМПАНИИ (EPPrefs.companySignature/companyStamp), приходят data-URL'ами; сам
   безопасный <img> рисует ОБЩИЙ EPDocImages (§7.1: тот же guard data-URL и экранирование, что у
   логотипа), здесь — только КОМПоновка блока и его место в документе.
   Печатаем ТЕ картинки, что загружены: у логотипа отдельной галочки «печатать» нет, и человек
   управляет тем же жестом — загрузил или убрал (решение владельца п.3, одна доктрина на три
   картинки). Ничего не загружено → "" (блока нет совсем, документ прежний — отдельный проверяемый
   случай). Загружена одна → печатается она одна, без пустой ячейки под вторую.
   Фамилия (developer, поле «Разработчик» реквизитов) стоит ПОД подписью и только если подпись есть:
   без подписи подписывать нечего. Это ТЕКСТ — экранируем (конвенция 4).
   Гейт по уровню подписки НЕ здесь: механика «загружено → печатается» не знает про тарифы, тариф
   подключится потом одним условием у ВЫЗОВА (какие картинки вообще передать).

   ⚠️ НАХЛЁСТ ПЕЧАТИ НА ПОДПИСЬ (В6, решение владельца 11.10: «подпись должна читаться сквозь печать»).
   Когда есть И подпись, И печать — печать ставится ПОВЕРХ подписи, внахлёст, а не рядом. Подпись
   остаётся читаемой сквозь печать за счёт mix-blend-mode:multiply у печати (см. .sign-stamp в стилях
   КП): при умножении белый фон печати исчезает (白×X = X), а её линии затемняют то, что под ними, —
   так же как настоящая печать поверх подписи на бумаге. Это работает и для печати на ПРОЗРАЧНОМ PNG
   (прозрачные области и так показывают подпись), и для печати на БЕЛОМ фоне (белое уходит в multiply).
   Печать абсолютом поверх подписи в потоке; фамилия — под обеими. Только подпись или только печать —
   как раньше, одним столбцом. */
function signatureBlockHtml(signature, stamp, developer, esc, docImages) {
  const e = typeof esc === "function" ? esc : (s => String(s));
  const api = docImages || docImagesApi();
  const sig = api.imgHtml(signature, e, { alt: "Подпись", maxHeight: 70, maxWidth: 260, margin: 0 });
  const seal = api.imgHtml(stamp, e, { alt: "Печать", maxHeight: 110, maxWidth: 150, margin: 0 });
  if (!sig && !seal) return "";
  const name = typeof developer === "string" && developer.trim()
    ? `<div class="sign-name">${e(developer.trim())}</div>` : "";
  /* И подпись, и печать → печать внахлёст поверх подписи (sign-stamp абсолютом над sign-stack). */
  if (sig && seal) {
    return `<div class="signature"><div class="sign-col">`
      + `<div class="sign-stack">${sig}<span class="sign-stamp">${seal}</span></div>${name}</div></div>`;
  }
  /* Что-то одно — как раньше, одним столбцом (у печати без подписи фамилию не печатаем). */
  const only = sig ? sig + name : seal;
  return `<div class="signature"><div class="sign-col">${only}</div></div>`;
}

/* КП открывается для просмотра. После нажатия даём иллюстрациям время догрузиться,
   затем открываем диалог Chrome. Скрипт исполняется в окне самого документа. */
function bindOfferPrint() {
  const button = document.getElementById("offerPrint");
  button.addEventListener("click", () => {
    if (button.disabled) return;
    const pending = Array.from(document.images).filter(image => !image.complete);
    if (!pending.length) {
      window.print();
      return;
    }

    button.disabled = true;
    const listeners = new AbortController();
    let remaining = pending.length;
    function print() {
      clearTimeout(timeout);
      listeners.abort();
      button.disabled = false;
      window.print();
    }
    function imageFinished() {
      if (--remaining === 0) print();
    }
    const timeout = setTimeout(print, 4000);
    for (const image of pending) {
      const options = { once: true, signal: listeners.signal };
      image.addEventListener("load", imageFinished, options);
      image.addEventListener("error", imageFinished, options);
    }
  });
}

const printScript = `<script>(${bindOfferPrint.toString()})();</script>`;

/* est   — результат EPEstimate.build (groups, equipment, discount, vat, total, …)
   deps  — { money(n), esc(s), displayCurrency(), effectiveRate(settings), settings, options,
             header, postLayout, planBlockHtml, lightingHtml, supplierSpecHtml }
   options — выбор разделов/столбцов КП (EPOfferOptions-схема): ЧТО показать. На деньги и состав
   не влияет — только на видимость (нормализуется здесь же, отсутствие = все разделы полностью).
   planBlockHtml — готовая секция «план с бирками» (EPPlanLabels.buildHtml), собирает её
   оркестратор: только он знает про #canvas и state. Приходит СТРОКОЙ ровно как
   assembledImageHtml в раскладке постов — этот документ вёрстку блока не трогает.
   lightingHtml — готовая секция «Группы света» (EPLightingPlan.buildHtml): какие механизмы
   подставил расчёт по числу мест управления группой, сколько нужно импульсных реле и какие
   места остались без подстановки. Печатается СРАЗУ ПОД спецификацией и ПЕРЕД итогами: это
   пояснение к составу позиций выше (откуда в посте на три клавиши переключатель и инвертор,
   а не три выключателя), и после итогов его бы никто не прочитал.
   supplierSpecHtml — готовая секция «сводная спецификация по артикулам» (EPSupplierSpec):
   те же позиции, но в разрезе артикулов и БЕЗ ЦЕН — её отправляют поставщику. Печатается
   ПОСЛЕ денежных итогов, своей страницей: КП читают ради цены, свод — приложение к нему,
   и вклинившись перед итогами он бы отодвинул главное.
   Свод идёт ПОСЛЕДНИМ блоком документа, ниже обоих подвалов (курс пересчёта и оговорка о
   ценах). Раньше подвал стоял после него и печатался НА ЕГО СТРАНИЦЕ: страницу отрывают и
   отдают поставщику, а он читал «Цены являются ориентировочными…» — денежные формулировки
   КП на листе, где цен нет по замыслу. Заказчик 24.08 просил разделять, что кому уходит:
   «этот лист отправляется поставщику». Всё, что относится к сделке, обязано остаться на
   страницах КП, а не уезжать с отрывным листом.
   Возвращает { html, hasContent }: html — полный HTML-документ с авто-печатью, hasContent —
   будет ли в документе хоть один видимый содержательный блок (см. contentFragments ниже).
   Оба ответа считаются ОДНИМ проходом, чтобы страж пустого КП (app.js) и печать не разошлись. */
function compose(est, deps) {
  const money = deps.money;
  const esc = deps.esc;
  const displayCurrency = deps.displayCurrency;
  const s = deps.settings || {};
  const config = typeof window !== "undefined" && window.EPOfferOptions
    ? window.EPOfferOptions : require("./offerOptions.js");
  const options = config.normalize(deps.options);
  const itemText = (value, code) => config.itemText(value, options.articles, code);
  const estimate = deps.EPEstimate || defaultEstimate();

  /* Курс и валюта показа питают и строки спецификации (specShown ниже), и блок итогов (EPDocTotals —
     ВЕСЬ блок «Оборудование…Итого с НДС» вынесен в общую с экспликацией вёрстку, §7.1). moneyShown
     форматирует уже-показанное число без повторного умножения на курс (money() умножил бы второй раз);
     без зависимостей (старый вызов на rate=1) moneyShown == money, числа те же. */
  const rate = deps.displayRate ? deps.displayRate() : 1;
  /* Валюта показа (К7): в рублях ядро округляет суммы до целого рубля (скидка вниз, прочее вверх),
     в евро — до копейки. moneyShown форматирует эти уже-целые числа; старый вызов без displayCurrency
     даёт "EUR" — поведение евро, числа прежние. */
  const currency = deps.displayCurrency ? deps.displayCurrency() : "EUR";
  const moneyShown = deps.moneyShown || money;
  /* Печатные «Цена» и «Сумма» КАЖДОЙ строки спецификации — из ОДНОЙ EPEstimate.specShown (В26):
     цена строки собрана по изделиям состава, сумма = цена × количество, и Σ сумм = «Оборудование»
     (totals.equipment тоже отсюда). Числа приходят УЖЕ в валюте показа и округлёнными — печатаем их
     moneyShown (без повторного ×курс), второй копии арифметики у КП нет (§7.1). rows[i] ↔ est.groups[i]. */
  const spec = estimate.specShown(est, rate, currency);

  /* Пометка личной скидки строки/поста — ОДНА формулировка на КП, спецификацию, раскладку и экспликацию
     (EPEstimate.discountMark, §7.1: текст пометки живёт в одном месте, у копии правка имела края). Здесь
     остаётся только гейт «цены включены»: в документе без цен (options.prices=false) скидке взяться
     неоткуда. Своя 0% при общей >0 → «без скидки», иначе «скидка N%» с десятичной запятой. */
  const discMark = (personal, percent) => !options.prices ? "" : estimate.discountMark(personal, percent);

  /* Подвал с курсом печатаем честно. Суммы в КП уже пересчитаны money() по
     эффективному курсу; здесь важно не выдать курс с надбавкой за официальный
     курс ЦБ РФ — документ уходит клиенту. Показываем обе величины, а при
     надбавке 0 (или ручном курсе, где надбавка не применяется) — как раньше. */
  const rateFooter = () => {
    const base = Number(s.eurRate) || 0;
    const eff = deps.effectiveRate ? deps.effectiveRate(s) : base;
    const isManual = s.rateSource === "вручную";
    const pct = Number(s.rateSurchargePercent) || 0;
    const src = esc(s.rateSource || "вручную");
    const dateNote = s.rateDate ? " от " + new Date(s.rateDate).toLocaleDateString("ru-RU") : "";
    /* Дробная часть курса — через запятую: в русском коммерческом документе точка
       как десятичный разделитель неуместна («92,5000 ₽», а не «92.5000 ₽»). */
    const rub = n => n.toFixed(4).replace(".", ",");
    const body = (!isManual && pct > 0)
      ? `по курсу ${src} ${rub(base)} ₽ + ${pct}% = ${rub(eff)} ₽ за 1 €`
      : `по курсу 1 € = ${rub(eff)} ₽ (${src}${dateNote})`;
    return `<div class="footer">Пересчёт из евро ${body}. Курс на дату выставления предложения.</div>`;
  };

  /* Строки добора (g.topUp) в обычную спецификацию НЕ идут — у них свой раздел ниже. splitRows —
     единое правило на панель/КП/Excel (§7.1); i внутри каждого элемента — исходный индекс в est.groups
     (он же индекс в spec.rows), поэтому печатные цена/сумма берутся по тому же i и после фильтра. */
  const topUp = packTopUpApi();
  const split = topUp ? topUp.splitRows(est, spec)
    : { normal: est.groups.map((g, i) => ({ g, i, row: spec.rows[i] || {} })), topUp: [] };

  /* позиции группируются, поэтому в КП честное «Кол.» вместо жёсткой единицы */
  const rows = split.normal.map(({ g, i }) => ({
    name: itemText(g.name, g.items?.length === 1 ? g.items[0].code : null),
    /* Не вырезаем коды из склеенной строки: состав строится тем же renderItem,
       что и смета, но над копиями подписей без артикулов. Старый внешний вызов
       без items не позволяет надёжно отделить код от имени — явно сообщаем это. */
    composition: options.articles ? g.composition : (Array.isArray(g.items)
      ? g.items.map(it => estimate.renderItem({ ...it, name: itemText(it.name, it.code) })).filter(Boolean).join(", ")
      : "Состав без артикулов недоступен"),
    article: (g.items || []).filter(it => !it.notRequired && it.count > 0)
      .map(it => `${it.code || "артикул не определён"}${it.count > 1 ? " × " + it.count : ""}${it.assumed ? " (предположительно)" : ""}`).join(", "),
    quantity: g.count, unit: g.unit,
    /* Цена/сумма — печатные числа строки из specShown (уже в валюте показа, уже округлены). */
    price: spec.rows[i].price, sum: spec.rows[i].sum,
    /* Пометка личной скидки строки (est.groups[].discountPersonal/discountPercent из
       EPEstimate.build). Цену и сумму строки НЕ трогаем — они остаются каталожными (до скидки),
       как и «Стоимость блока/артикулов» в раскладке: скидка учтена ОДНОЙ строкой «Скидка» в
       итогах, а пометка объясняет клиенту, откуда у итоговой скидки разный процент по позициям
       (иначе единая строка «Скидка» на смеси процентов была бы необъяснима). */
    discountMark: discMark(g.discountPersonal, g.discountPercent)
  }));

  /* Шапка документа (PLAN 5 / A5): проектные строки + два блока реквизитов — «Исполнитель» (мои
     реквизиты, общий бланк человека) и «Заказчик» (свои у проекта). ЧТО печатать в блоках решает
     ОДНА чистая функция EPDocRequisites.printedFields (§7.1) — КП её лишь раскладывает. Печатаем
     только непустое; блок без единого печатаемого поля не выводим вовсе (без пустого заголовка,
     решение владельца п.4). Дата по умолчанию — сегодня. */
  const reqCfg = typeof window !== "undefined" && window.EPDocRequisites
    ? window.EPDocRequisites : require("./docRequisites.js");
  const h = deps.header || {};
  const kv = (k, v) => `<b>${esc(k)}:</b> ${esc(v)}`;
  /* Строка «Разработчик» — под своей галочкой (решение владельца п.1): developerShow===false прячет
     ТОЛЬКО эту строку шапки. Подпись (signatureBlockHtml) и лист монтажника берут developer отдельно
     и галочкой не управляются. «Клиента» в проектных строках больше нет — его заменяет блок «Заказчик». */
  const floorScopeLabel = deps.floorScopeLabel && String(deps.floorScopeLabel).trim()
    ? String(deps.floorScopeLabel).trim() : "";
  const projectRows = [
    ["Проект", h.project], ["Адрес объекта", h.address],
    ...(floorScopeLabel ? [["Этажи", floorScopeLabel]] : []),
    ...(h.developerShow !== false ? [["Разработчик", h.developer]] : []),
    ["Дата", h.date || new Date().toLocaleDateString("ru-RU")], ["Номер КП", h.number]
  ].filter(([, v]) => v != null && String(v).trim() !== "").map(([k, v]) => kv(k, v)).join("<br>");
  const reqBlock = (title, fields, src) => {
    const rows = reqCfg.printedFields(fields, (src || {}).values, (src || {}).show);
    if (!rows.length) return "";
    return `<div class="req-block"><div class="req-title">${esc(title)}</div>`
      + rows.map(r => kv(r.label, r.value)).join("<br>") + `</div>`;
  };
  const headerRows = [
    projectRows,
    reqBlock("Исполнитель", reqCfg.MY_FIELDS, h.my),
    reqBlock("Заказчик", reqCfg.CUSTOMER_FIELDS, h.customer)
  ].filter(Boolean).join("");
  /* Логотип компании над реквизитами (deps.logo — data-URL из EPPrefs, бланк человека, не свойство
     проекта). Пусто → imgHtml вернёт "" и шапка останется байт-в-байт как раньше. */
  const logoImg = docImagesApi().imgHtml(deps.logo, esc);

  /* Раздел «Раскладка постов» (PLAN 1) — перед позиционной таблицей: по строке на пост,
     наполнение словами с количеством (а не список артикулов), модульность отдельной
     колонкой и иллюстрация собранного поста. Артикулы остаются ниже, в спецификации.
     Постов в проекте нет — раздел не печатаем. */
  const layout = deps.postLayout || [];
  /* У исправной накладки подпись под иллюстрацией не дублируем. Но исчезнувший артикул
     или снятая позиция — существенное состояние: его готовый текст даёт оркестратор из
     EPPosts.frameAvailability. Без этой строки «Раскладка постов» молчала о детали,
     которую смета в том же КП называла отсутствующей. */
  const layoutIllustration = p => {
    const picture = p.assembledImageHtml
      || (p.imageUrl ? `<img src="${esc(p.imageUrl)}" alt="${esc(itemText(p.frameName || ("Пост № " + p.number), p.frameCode))}">` : "—");
    const status = p.frameStatusText
      ? `<div class="pl-frame-status">${esc(itemText(p.frameStatusText, p.frameCode))}</div>`
      : "";
    return picture + status;
  };
  /* Печать раскладки производна ОТ СХЕМЫ (fields.layout), а не от рукописного switch с фолбэком
     на номер поста: раньше новое поле схемы давало колонку в шапке, а в теле — номер под чужим
     заголовком, без признака ошибки. Ячейку рисует рендерер, ЗАВЕДЁННЫЙ ПОД ТОТ ЖЕ ключ; ключ
     без рендерера в колонки не попадает (layoutColumns), поэтому данные под чужой шапкой
     невозможны — колонка появляется только вместе со своим рендерером. */
  /* Личная скидка ПОСТА для пометки в раскладке (набор «Для клиента» печатает раскладку без
     спецификации — там пометок иначе не было бы вовсе). Процент/признак «личная» считает ТА ЖЕ
     discountOf, что и строки сметы; p.discount кладёт оркестратор (buildPostLayout). Пометку
     вешаем на столбец «№ поста» — он есть во всех наборах раскладки, поэтому она не пропадёт
     вместе с выключенным столбцом. */
  const layoutDisc = p => {
    const d = estimate.discountOf ? estimate.discountOf(p.discount, s.discountPercent) : { personal: false };
    return discMark(d.personal, d.percent);
  };
  const layoutRenderers = {
    number: p => { const m = layoutDisc(p); return esc(p.number) + (m ? `<div class="pl-disc">${esc(m)}</div>` : ""); },
    fill: p => (p.fill || []).map(f => f.noCount ? esc(itemText(f.word)) : `${esc(itemText(f.word))} — ${Number(f.count) || 0}`).join("<br>") || "—",
    modules: p => Number(p.modules) || 0,
    box: p => `${esc(itemText(p.box?.name || "Монтажная коробка не подобрана", p.box?.code))}`
      + (options.articles && p.box?.code ? ` [${esc(p.box.code)}]` : "")
      + (p.box?.count > 0 ? ` × ${Number(p.box.count)}` : ""),
    article: p => esc(p.frameCode || "—"),
    /* Стоимость блока — напечатанная цена ОДНОГО поста, УЖЕ в валюте показа (postTotalCost считает её
       тем же правилом «по изделиям», что «Цена» строки спецификации — EPEstimate.postPriceShown, §7.1).
       Поэтому форматируем moneyShown без повторного ×курс — иначе цена блока разошлась бы со строкой. */
    price: p => moneyShown(Number(p.price) || 0),
    /* Стоимость артикулов — разбивка цены поста по изделиям (p.itemPrices приходит из
       EPEstimate.build того же расчёта, что смета: замена цельных изделий уже сделана). По строке на
       узел: «Наименование — [N × ]цена». Цена узла (item.price) — за штуку, поэтому при count>1
       показываем множитель, а ИТОГ строки — количество × НАПЕЧАТАННАЯ цена узла (EPEstimate.shownSum,
       то же ядро, что цена поста): «2 × 78,63 = 157,26», а не 157,25 от округления сырого произведения
       (В26, решение владельца 13.10). Так Σ этих строк ровно равна «Стоимости блока». Узел без артикула
       каталога (пробел подбора, снятая позиция) цены не имеет — печатаем «цена не определена», а не
       ложный ноль (та же честность, что у pricelessNote). Имя — через itemText, как в наполнении:
       без артикулов коды из подписи вычищаются. Пустой список (пост без ценимых узлов) — «—». */
    itemPrices: p => {
      const items = (p.itemPrices || []).filter(it => it && (Number(it.count) || 0) > 0);
      if (!items.length) return "—";
      return items.map(it => {
        const name = esc(itemText(it.name, it.code));
        if (!it.code) return `${name} — цена не определена`;
        const unit = Number(it.price) || 0, count = Number(it.count) || 0;
        return count > 1 ? `${name} — ${count} × ${money(unit)} = ${moneyShown(estimate.shownSum([{ price: unit, count }], rate, currency))}` : `${name} — ${money(unit)}`;
      }).join("<br>");
    },
    illustration: p => layoutIllustration(p)
  };
  const layoutColumns = config.fields.layout.filter(([key]) =>
    options.layout[key] && layoutRenderers[key]
      && (key !== "article" || options.articles)
      && (!["price", "itemPrices"].includes(key) || options.prices));
  const layoutCell = (p, key) => layoutRenderers[key](p);
  const layoutSection = options.sections.layout && layout.length && layoutColumns.length ? `<h2 class="section-title">Раскладка постов</h2>
  <table class="layout"><thead><tr>${layoutColumns.map(([key, label]) => `<th${key === "price" ? ' class="right"' : ""}>${esc(label)}</th>`).join("")}</tr></thead><tbody>
  ${layout.map(p => `<tr>${layoutColumns.map(([key]) => `<td class="${key === "number" ? "pl-num" : key === "illustration" ? "pl-illus" : key === "price" ? "right" : ""}">${layoutCell(p, key)}</td>`).join("")}</tr>`).join("")}
  </tbody></table>` : "";
  /* Выключенная иллюстрация/раскладка не должна заодно прятать снятую накладку.
     По умолчанию эти же предупреждения остаются под иллюстрациями без дублирования. */
  const frameWarnings = !layoutSection || !options.layout.illustration
    ? layout.filter(p => p.frameStatusText).map(p => `<div class="pl-frame-status">Пост ${esc(p.number)}: ${esc(itemText(p.frameStatusText, p.frameCode))}</div>`).join("")
    : "";
  const specColumns = [
    ...(options.specification.number ? [["number", "№"]] : []), ["name", "Наименование"],
    ...config.fields.specification.filter(([key]) => key !== "number" && options.specification[key]
      && (key !== "article" || options.articles) && (!["price", "sum"].includes(key) || options.prices))
      .map(([key, label]) => [key, key === "composition" && options.articles ? "Состав / артикул" : label])
  ];
  const specSection = options.sections.specification ? `<h2 class="section-title">Спецификация и комплектация</h2>
  <table class="specification"><thead><tr>${specColumns.map(([key, label]) => `<th${["price", "sum"].includes(key) ? ' class="right"' : ""}>${esc(label)}</th>`).join("")}</tr></thead><tbody>
  ${rows.map((r, i) => `<tr>${specColumns.map(([key]) => ["price", "sum"].includes(key)
    ? `<td class="right">${moneyShown(r[key])}</td>`
    : `<td>${key === "name" ? `<b>${esc(r.name)}</b>${r.discountMark ? ` <span class="disc-mark">${esc(r.discountMark)}</span>` : ""}` : esc(key === "number" ? i + 1 : r[key])}</td>`).join("")}</tr>`).join("")}
  </tbody></table>` : "";

  /* Раздел «Добор до целых упаковок» (К6б) — ОДНА вёрстка на КП и экспликацию (EPDocTotals, §7.1,
     решение владельца 05.11 «добор разделом, как в КП»). Печатается, КОГДА строки добора есть,
     НЕЗАВИСИМО от options.sections.specification (в т.ч. набор «Для клиента»): это приложение к ней, не
     часть. Набор столбцов, гейты (№/артикулы/цены), печатные цены spec.rows[i] — внутри общей функции
     тем же правилом, что было здесь; итог раздела у экспликации и КП совпадает по построению. */
  const topUpSection = docTotalsApi().topUpSectionHtml(est, { esc, moneyShown, rate, currency, options, itemText, EPEstimate: estimate });

  /* Секции-строки, приходящие оркестратором готовыми, — ОТДЕЛЬНЫМИ const: их же читает страж
     пустого КП (hasContent), поэтому «раздел включён, но печатать нечего» не размазано по шаблону. */
  const floorSummarySection = options.prices && deps.floorSummaryHtml ? deps.floorSummaryHtml : "";
  const planSection = options.sections.plan ? deps.planBlockHtml || "" : "";
  const lightingSection = options.sections.lighting ? deps.lightingHtml || "" : "";
  const supplierSection = options.sections.supplier ? deps.supplierSpecHtml || "" : "";
  /* Документу есть что показать, если включены цены (итоги печатаются всегда) ИЛИ хоть один
     содержательный блок непуст. Проверяем НЕ «раздел включён», а «раздел что-то напечатает»:
     раскладка без столбцов/без постов и план без чертежа дают "" и документ не открывают.
     Оговорки, курс и подвал — производные от цен, отдельного содержимого не несут. */
  const contentFragments = [planSection, layoutSection, frameWarnings, specSection, lightingSection, topUpSection, supplierSection];
  const hasContent = options.prices || contentFragments.some(f => f && String(f).trim() !== "");

  /* Подвал редактируемых условий сделки — из бланка компании (deps.terms, EPPrefs). НЕ зависит от
     цен: условия оплаты и поставки печатаются и в КП без цен, поэтому считается ВНЕ ветки
     options.prices. Стоит НИЖЕ денежных подвалов, но ВЫШЕ свода поставщика: условия относятся к
     сделке и обязаны остаться на страницах КП, а не уехать с отрывным листом поставщика (см. коммент
     о supplierSection выше). Пусто → "" (термин не гейтит hasContent: подвал из одних условий без
     спецификации и цен — не повод открывать документ). */
  const termsFooter = termsFooterHtml(deps.terms, esc);

  /* Подпись и печать — из бланка компании (deps.signature/deps.stamp, EPPrefs). Стоят ПОСЛЕ подвала
     условий, но ПЕРЕД сводом поставщика (решение владельца п.4): свод отрывают и отдают поставщику,
     а подпись должна остаться при КП — та же причина, по которой там же стоят условия. Ничего не
     загружено → "" и документ прежний. Как и условия, hasContent не гейтит: КП из одной подписи без
     спецификации и цен открывать незачем. Фамилия — из шапки (developer). */
  const signatureBlock = signatureBlockHtml(deps.signature, deps.stamp, (deps.header || {}).developer, esc);

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Коммерческое предложение</title><style>
  @page{size:A4;margin:16mm}body{font-family:Arial,sans-serif;color:#172b3f;font-size:12px}h1{font-size:24px;color:#1675c8;margin:0 0 4px}.sub{color:#687f94;margin-bottom:24px}.meta{display:flex;justify-content:space-between;margin-bottom:20px}.box{padding:12px;background:#edf6ff;border-radius:10px}table{width:100%;border-collapse:collapse;margin-top:14px}th,td{padding:9px;border-bottom:1px solid #d8e6f2;text-align:left}th{background:#e8f4ff;color:#185d96}.right{text-align:right}.totals{width:340px;margin:22px 0 0 auto}.totals div{display:flex;justify-content:space-between;padding:7px}.grand{font-size:16px;font-weight:bold;color:white;background:#1675c8;border-radius:8px}.footer{margin-top:35px;color:#687f94;font-size:10px}.priceless{width:340px;margin:8px 0 0 auto;color:#9b3f2b;font-size:11px;font-weight:bold;line-height:1.3;-webkit-print-color-adjust:exact;print-color-adjust:exact}.terms{margin-top:28px;padding-top:12px;border-top:1px solid #d8e6f2;color:#4a5b6c;font-size:11px;line-height:1.45}.signature{margin-top:34px;page-break-inside:avoid}.sign-col{display:inline-block;text-align:center}.sign-name{margin-top:8px;font-size:11px;color:#4a5b6c;position:relative;z-index:1}.sign-stack{position:relative;display:inline-block;padding:22px 34px}.sign-stack>img{position:relative;z-index:1}.sign-stamp{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);z-index:2;pointer-events:none;mix-blend-mode:multiply;-webkit-print-color-adjust:exact;print-color-adjust:exact}.sign-stamp>img{display:block}.section-title{font-size:16px;color:#185d96;margin:26px 0 4px}.layout td.pl-num{font-weight:bold;color:#185d96;text-align:center}.layout td.pl-illus{text-align:center}.layout td.pl-illus>img{max-height:56px;max-width:96px;object-fit:contain}.pl-frame-status{margin-top:5px;color:#9b3f2b;font-size:10px;font-weight:bold;line-height:1.25}.disc-mark{color:#9b3f2b;font-size:10px;font-weight:normal;white-space:nowrap}.pl-disc{color:#9b3f2b;font-size:9px;font-weight:normal;margin-top:2px}.req-block{margin-top:10px}.req-title{font-weight:bold;color:#185d96;margin-bottom:2px}@media print{button{display:none}}</style></head><body>
  <h1>Коммерческое предложение</h1><div class="sub">Проект электрики и комплектация электроустановочных изделий</div>
  <div class="meta"><div class="box">${logoImg}${headerRows}</div><button id="offerPrint" type="button">Сохранить в PDF</button></div>
  ${planSection}
  ${layoutSection}
  ${frameWarnings}
  ${specSection}
  ${lightingSection}
  ${topUpSection}${floorSummarySection ? "\n  " + floorSummarySection : ""}
  ${docTotalsApi().footerHtml(est, { moneyShown, esc, rate, currency, prices: options.prices, EPEstimate: estimate })}
  ${options.prices && displayCurrency() === "RUB" ? rateFooter() : ""}
  ${options.prices ? `<div class="footer">Цены являются ориентировочными и могут быть уточнены после согласования бренда, серии оборудования и условий монтажа.</div>` : ""}
  ${termsFooter}
  ${signatureBlock}
  ${supplierSection}
  ${printScript}</body></html>`;
  return { html, hasContent };
}

/* buildHtml — прежний интерфейс приложению (строка документа). hasContent — тонкая обёртка над
   тем же compose: страж пустого КП в app.js зовёт её на ТЕХ ЖЕ deps, что уйдут в печать, и не
   заводит вторую копию правил «что напечатается». */
function buildHtml(est, deps) { return compose(est, deps).html; }
function hasContent(est, deps) { return compose(est, deps).hasContent; }

/* Двойной экспорт: браузеру — namespace (сборщика нет, PLAN 2.2),
   Node — module.exports для автотестов (PLAN 7.1). */
const api = { buildHtml, hasContent, termsFooterHtml, signatureBlockHtml, MAX_TERMS_CHARS };
if (typeof window !== "undefined") window.EPOfferPdf = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

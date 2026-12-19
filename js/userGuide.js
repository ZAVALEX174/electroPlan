/* Инструкция пользователя ElectroPlan Pro — отдельное модальное окно с выпадающим
   списком тем, быстрым поиском и раскрывающимися разделами + возможность открыть
   полную инструкцию в отдельной вкладке браузера.

   Чистая часть (TOPICS, filterTopics, renderBodyHtml, buildStandaloneHtml) не зависит от DOM;
   attach(ctx) провязывает кнопку #userGuideBtn и модалку #userGuideModal.
   Двойной экспорт: window.EPUserGuide / module.exports. */
(() => {
"use strict";

const PREFS_KEY = "userGuideTopic";

const TOPICS = [
  {
    id: "quickstart",
    title: "1. Быстрый старт (5 шагов)",
    summary: "Как пройти путь от пустого проекта до готового КП и листа монтажника за несколько минут.",
    blocks: [
      {
        type: "steps",
        heading: "Порядок работы в новом проекте",
        items: [
          { lead: "Заполните «Данные проекта и КП».", text: "Укажите название объекта, адрес, заказчика и условия сметы (работы, материалы, скидку, НДС). Ваши реквизиты, логотип, подпись, печать и условия сделки сохраняются в браузере один раз для всех проектов." },
          { lead: "Загрузите исходный план (или рисуйте без него).", text: "В левой панели откройте «Исходный план» → «Загрузить план» (PNG, JPG, PDF, DXF, DWG, SVG, фото из мессенджеров) и задайте масштаб по известной стене." },
          { lead: "Разметьте помещения и задайте отделку.", text: "Обведите комнаты инструментом «Разметка» (L) и нажмите «Определить помещения по линиям» — либо поставьте текстовую комнату инструментом «Комната» (R). Выберите комнату и задайте коллекцию, цвет, стандарт и тип стены." },
          { lead: "Соберите и расставьте посты.", text: "Нажмите «+ Создать» в блоке «Готовые посты», соберите пост, сохраните его в библиотеку и расставьте на плане. Одинаковые посты удобно ставить серией через Shift + клик." },
          { lead: "Настройте группы света и выгрузите документы.", text: "Нажмите «Задать группы света» над планом, проставьте одинаковый «№ проходной» для связанных клавиш и откройте «КП в PDF» или «Документы → Лист монтажника / Экспликация / Спецификация Excel»." }
        ]
      }
    ]
  },
  {
    id: "navigation",
    title: "2. Навигация по полю и управление",
    summary: "Перемещение по большому чертежу, масштаб, подложка и отмена действий.",
    blocks: [
      {
        type: "table",
        heading: "Способы перемещения и управления видом",
        cols: ["Действие", "Как сделать"],
        rows: [
          ["Перемещать поле (панорама)", "ПКМ + тянуть в любом режиме · Пробел + ЛКМ · или кнопка «Рука» (H) над холстом (выход — Esc или V)"],
          ["Сдвинуть поле стрелками", "Клавиши стрелок, когда на плане ничего не выделено (Shift + стрелки — быстрый шаг)"],
          ["Масштаб (зум)", "Колесо мыши к курсору · или кнопки «−» / «+» над холстом"],
          ["Горизонтальная прокрутка", "Shift + колесо мыши"],
          ["Вписать весь план в экран", "Кнопка «Вписать в экран» или клавиша F"],
          ["Подложка (показана / бледная / скрыта)", "Кнопка слоя над холстом или клавиша B"],
          ["Отменить / вернуть действие", "Ctrl + Z / Ctrl + Y (или стрелки над холстом)"]
        ]
      },
      {
        type: "note",
        text: "Левую и правую панели можно сворачивать кнопками в заголовке, а их границы — перетягивать мышью, чтобы расширить холст или библиотеку постов."
      }
    ]
  },
  {
    id: "saving",
    title: "3. Сохранение и перенос проектов",
    summary: "Автосохранение в браузере, скачивание файла .electroplan.json и перенос на другой компьютер.",
    blocks: [
      {
        type: "bullets",
        heading: "Как хранить проекты безопасно",
        items: [
          { lead: "Автосохранение:", text: "текущий проект сохраняется в браузере автоматически и по нажатию Ctrl + S / кнопки «Сохранить проект»." },
          { lead: "Файл проекта (.electroplan.json):", text: "кнопка «Скачать проект» в левом верхнем углу выгружает полный файл (план, этажи, комнаты, посты, стены, настройки и библиотеку шаблонов)." },
          { lead: "Открыть сохранённый проект:", text: "нажмите «Открыть проект» и выберите файл .electroplan.json." },
          { lead: "Важно:", text: "память браузера привязана к конкретному ПК и браузеру. Перед очисткой кэша или передачей проекта коллеге обязательно скачивайте файл проекта." }
        ]
      }
    ]
  },
  {
    id: "plan-floors",
    title: "4. Исходный план, поворот и несколько этажей",
    summary: "Поддерживаемые форматы, режимы поворота чертежа и работа с многоэтажными домами.",
    blocks: [
      {
        type: "bullets",
        heading: "Загрузка и поворот чертежа",
        items: [
          { lead: "Форматы:", text: "PNG, JPG, WEBP, GIF, BMP, AVIF, SVG, HEIC, PDF (с выбором страницы), DXF, DWG." },
          { lead: "Поворот «только чертёж»:", text: "вращает лишь фон-подложку, а стены, комнаты и посты остаются на месте." },
          { lead: "Поворот «весь план»:", text: "поворачивает чертёж вместе со всей разметкой и постами; в том же повороте план выходит в КП и лист монтажника." }
        ]
      },
      {
        type: "bullets",
        heading: "Несколько этажей",
        items: [
          { lead: "Добавление этажа:", text: "в секции «Исходный план» нажмите «Дублировать этаж» или переключите нужный этаж в списке «Настройки этажа»." },
          { lead: "Поэтажная печать:", text: "при нажатии «КП в PDF» или «Лист монтажника» в многоэтажном проекте открывается выбор этажей — можно распечатать весь дом или только выбранные этажи (например, 1-й и 3-й). Межэтажные проходные сохраняют верные роли." }
        ]
      }
    ]
  },
  {
    id: "rooms-finish",
    title: "5. Помещения и отделка",
    summary: "Разметка контуров, быстрые комнаты, до 5 вариантов отделки и массовый пересчёт комнаты.",
    blocks: [
      {
        type: "bullets",
        heading: "Создание и правка комнат",
        items: [
          { lead: "Разметка (L):", text: "обведите стены линиями (внизу доступны режимы «Ортогонально» F8 и «Привязка к сетке» F9) и нажмите «Определить помещения по линиям» — контуры и площади построятся автоматически." },
          { lead: "Комната (R):", text: "быстрая текстовая метка комнаты без контура." },
          { lead: "Правка комнат (E):", text: "перемещение вершин, добавление и удаление точек существующего контура." }
        ]
      },
      {
        type: "bullets",
        heading: "Отделка и пересчёт",
        items: [
          { lead: "Варианты отделки:", text: "в свойствах комнаты можно завести до 5 вариантов (например, «Основной цвет», «Тёмная стена», «Скрытые места»)." },
          { lead: "Пересчёт всей комнаты:", text: "при смене отделки комнаты появляется уведомление «Пересчитать» и кнопка «Пересчитать посты комнаты» в свойствах. Программа переведёт накладки и механизмы всех постов комнаты разом (отменяется одним Ctrl + Z)." }
        ]
      }
    ]
  },
  {
    id: "walls",
    title: "6. Тип стены: ГКЛ и Бетон",
    summary: "Настройка типа стены для всей комнаты и для отдельных перегородок с автоподбором коробок.",
    blocks: [
      {
        type: "bullets",
        heading: "Как разметить отдельную стену из ГКЛ или бетона",
        items: [
          { lead: "Тип стены всей комнаты:", text: "задаётся в свойствах комнаты; от него зависит выбор монтажных коробок (V713xx для бетона, V717xx для ГКЛ)." },
          { lead: "Отдельная сторона контура комнаты:", text: "выделите комнату (V) и кликните прямо по нужной стороне контура на плане (или выберите её в блоке «Отдельные стены контура» справа). Клики переключают: по умолчанию → ГКЛ (оранжевый штрихпунктир) → Бетон (синий) → по умолчанию." },
          { lead: "Отдельная стена (W):", text: "выделите нарисованную стену и задайте её тип в правой панели («Не задан / Бетон / ГКЛ»)." },
          { lead: "Автоподхват и перевод постов:", text: "новый, вставленный (Ctrl + V) или перенесённый пост у размеченной стены автоматически берёт её тип и коробку. Если рядом уже стояли посты другого типа, появится кнопка «Перевести пост(ы) на ГКЛ / бетон» (отменяется одним Ctrl + Z)." }
        ]
      }
    ]
  },
  {
    id: "builder-library",
    title: "7. Конструктор постов и «Готовые посты»",
    summary: "Сборка «От рамки» и «Сначала механизмы», живое превью под комнату, серийная расстановка и сравнение.",
    blocks: [
      {
        type: "bullets",
        heading: "Два режима конструктора",
        items: [
          { lead: "От рамки (по умолчанию):", text: "выбираете количество модулей и накладку, затем заполняете свободные слоты." },
          { lead: "Сначала механизмы:", text: "набираете нужные механизмы из каталога, а программа сама предлагает подходящие рамки с точным заполнением. Если точной рамки нет (например, 5 модулей), состав не сбрасывается — видны ближайшие размеры (4М, 6М, 7М)." },
          { lead: "Фильтр цвета:", text: "галочка «Только клавиши, розетки и механизмы в цвет накладки» сужает каталог под цвет рамки; снимите её, если нужен контрастный механизм." }
        ]
      },
      {
        type: "bullets",
        heading: "Библиотека, расстановка и перенос",
        items: [
          { lead: "Живое превью под комнату:", text: "при выделении комнаты на плане карточки в «Готовых постах» сразу перерисовываются в отделку этой комнаты без создания дубликатов шаблона. При отсутствии аналога (например, розетка в Vintage) карточка помечается знаком ⚠." },
          { lead: "Серийная расстановка:", text: "нажмите «Разместить» на шаблоне — Shift + клик ставит посты серией подряд, обычный клик ставит 1 пост и возвращает «Выбор», Esc выходит." },
          { lead: "Адаптация и «Требует внимания»:", text: "при постановке, вставке или переносе в другую комнату автоматически меняются и накладка, и механизмы. Если точного аналога нет, пост сохраняет состав и получает красный знак «!» («Требует внимания») с кнопкой «Исправить в конструкторе»." },
          { lead: "Сравнение карточек:", text: "Shift + клик по посту на плане закрепляет его карточку под холстом; в свойствах проходного поста кнопка «Сравнить связанные (N)» закрепляет всю группу." }
        ]
      }
    ]
  },
  {
    id: "lighting",
    title: "8. Группы света и проходные связи",
    summary: "Правило связи только по «№ проходной», общий ввод, диммеры, Eikon Vintage и ручной выбор.",
    blocks: [
      {
        type: "bullets",
        heading: "Правила расчёта проходных",
        items: [
          { lead: "Связь только по «№ проходной»:", text: "одинаковый номер связывает клавиши везде — в одной рамке, в разных комнатах и на разных этажах (4.1 и 4.10 — разные группы). Поле «Группа света» — это только подпись на плане и в документах; без «№ проходной» клавиша считается обычным выключателем." },
          { lead: "Общий ввод «Задать группы света»:", text: "кнопка над холстом открывает таблицу всех клавиш проекта для быстрого заполнения номеров и названий." },
          { lead: "Автоподбор механизмов:", text: "1 место → выключатель; 2 места → 2 переключателя; 3+ мест в классике → 2 переключателя + инвертор(ы) (приоритет широкому месту и совместимой серии); в схеме «Реле» → кнопки + 1 импульсное реле на группу." },
          { lead: "Диммеры и Eikon Vintage:", text: "один ведущий диммер + клавиши с тем же № проходной → остальные места получают звонковые кнопки (при 2+ диммерах в одной группе выводится предупреждение). Для Vintage на 1–2 места подбираются тумблеры 22004.xx с сохранением отделки, на 3+ мест в классике выводится подсказка про схему «Реле»." },
          { lead: "Ручной выбор главнее:", text: "выбранный вручную механизм у конкретной клавиши всегда сохраняется поверх автоподбора." }
        ]
      }
    ]
  },
  {
    id: "documents",
    title: "9. Документы: КП, Лист монтажника, Экспликация и Excel",
    summary: "Покомнатный лист монтажника, сводная по коллекциям, округление кратно упаковке и наборы галочек.",
    blocks: [
      {
        type: "bullets",
        heading: "Что можно выгрузить",
        items: [
          { lead: "КП в PDF:", text: "полное коммерческое предложение с планом, раскладкой, ценами, итогами, условиями сделки, подписью/печатью и отрывной сводной для поставщика. Настройка столбцов и разделов — в окне «Данные проекта и КП → Настройка состава КП» (готовые наборы + 3 своих)." },
          { lead: "Лист монтажника по комнатам:", text: "в меню «Документы → Лист монтажника» выберите «План на A4 → Общий вид и по комнатам». Сначала идёт общий план, затем каждое помещение со своей страницы — со счётчиком постов, увеличенным фрагментом чертежа комнаты и карточками наполнения." },
          { lead: "Сводная спецификация по коллекциям:", text: "галочка «Группировать сводную спецификацию по коллекциям» (включена по умолчанию в Листе монтажника и КП) разбивает свод по коллекциям (Eikon, Linea, Neve Up, Arke…) с подытогами и блоком «Универсальные и общие позиции» внизу." },
          { lead: "Экспликация и Excel:", text: "«Экспликация по комнатам» даёт таблицу постов и цен по помещениям с итогами как в КП; «Спецификация Excel» выгружает книгу .xlsx. Галка «рассчитать кратно упаковке» округляет артикулы вверх до целых упаковок в Excel и сводной КП." }
        ]
      }
    ]
  },
  {
    id: "hotkeys",
    title: "10. Горячие клавиши (шпаргалка)",
    summary: "Все быстрые клавиши инструментов, навигации и работы с постами в одной таблице.",
    blocks: [
      {
        type: "table",
        heading: "Таблица горячих клавиш",
        cols: ["Клавиша / сочетание", "Действие"],
        rows: [
          ["V / H / W / L / R / E / Del", "Инструменты: Выбор / Рука / Стены / Разметка / Комната / Правка комнат / Удалить"],
          ["ПКМ + тянуть · Пробел + ЛКМ", "Перемещать поле в любом режиме"],
          ["Колесо мыши · Shift + колесо", "Масштаб к курсору · горизонтальная прокрутка"],
          ["F · B", "Вписать план в экран · переключить подложку (показана / бледная / скрыта)"],
          ["F8 · F9", "Ортогональное черчение · привязка к сетке"],
          ["Стрелки · Shift + стрелки", "Двигать выделенный объект, либо двигать поле (если ничего не выделено)"],
          ["Shift + клик (размещение)", "Ставить посты серией подряд"],
          ["Shift + клик (по посту)", "Закрепить / снять карточку поста для сравнения"],
          ["Ctrl + клик", "Добавить / убрать пост из группового выделения"],
          ["Ctrl + C · Ctrl + V", "Копировать / вставить выделенные посты"],
          ["Ctrl + Z · Ctrl + Y", "Отменить / вернуть действие"],
          ["Ctrl + S", "Сохранить проект в браузере"],
          ["Esc", "Выйти из режима / закрыть окно"]
        ]
      }
    ]
  }
];

function topicSearchText(topic) {
  const parts = [topic.title || "", topic.summary || ""];
  (topic.blocks || []).forEach(b => {
    if (b.heading) parts.push(b.heading);
    if (b.text) parts.push(b.text);
    (b.items || []).forEach(it => { parts.push(it.lead || "", it.text || ""); });
    (b.rows || []).forEach(r => { if (Array.isArray(r)) parts.push(...r); });
  });
  return parts.join(" ").toLocaleLowerCase("ru-RU");
}

function filterTopics(query) {
  const q = String(query == null ? "" : query).trim().toLocaleLowerCase("ru-RU");
  if (!q) return TOPICS.slice();
  const words = q.split(/\s+/).filter(Boolean);
  return TOPICS.filter(t => {
    const hay = topicSearchText(t);
    return words.every(w => hay.includes(w));
  });
}

function renderBlockHtml(block, esc) {
  const head = block.heading ? `<h4 class="ug-block-title">${esc(block.heading)}</h4>` : "";
  if (block.type === "steps") {
    return `${head}<ol class="ug-steps">${(block.items || []).map(it =>
      `<li><strong>${esc(it.lead)}</strong> ${esc(it.text)}</li>`
    ).join("")}</ol>`;
  }
  if (block.type === "bullets") {
    return `${head}<ul class="ug-list">${(block.items || []).map(it =>
      `<li><strong>${esc(it.lead)}</strong> ${esc(it.text)}</li>`
    ).join("")}</ul>`;
  }
  if (block.type === "table") {
    const cols = block.cols || [];
    return `${head}<table class="ug-table"><thead><tr>${cols.map(c => `<th>${esc(c)}</th>`).join("")}</tr></thead>`
      + `<tbody>${(block.rows || []).map(row =>
        `<tr>${row.map((cell, i) => `<td${i === 0 ? ' class="ug-key"' : ""}>${esc(cell)}</td>`).join("")}</tr>`
      ).join("")}</tbody></table>`;
  }
  if (block.type === "note") {
    return `<div class="ug-note">${esc(block.text)}</div>`;
  }
  return "";
}

function renderTopicContentHtml(topic, esc) {
  return `<p class="ug-summary">${esc(topic.summary)}</p>`
    + (topic.blocks || []).map(b => renderBlockHtml(b, esc)).join("");
}

/* Рендер тела окна инструкции:
   - при поиске (query не пуст) показывает все совпавшие темы раскрытыми <details open>;
   - при selectedId === "all" показывает все 10 тем в виде выпадающих аккордеонов <details>
     (первая открыта, остальные сворачиваются/раскрываются по клику);
   - при конкретном id темы показывает эту тему целиком. */
function renderBodyHtml(selectedId, query, deps) {
  const esc = (deps && deps.esc) || (v => String(v == null ? "" : v));
  const q = String(query == null ? "" : query).trim();
  if (q) {
    const hits = filterTopics(q);
    if (!hits.length) {
      return `<div class="ug-empty">По запросу «${esc(q)}» ничего не найдено. Попробуйте другое слово (например: проходная, ГКЛ, поворот, упаковка).</div>`;
    }
    return `<div class="ug-search-stat">Найдено разделов: ${hits.length}</div>`
      + hits.map(t =>
        `<details class="ug-acc" open data-ug-topic="${esc(t.id)}">`
        + `<summary><span class="ug-acc-title">${esc(t.title)}</span><span class="ug-acc-sub">${esc(t.summary)}</span></summary>`
        + `<div class="ug-acc-body">${renderTopicContentHtml(t, esc)}</div>`
        + `</details>`
      ).join("");
  }

  if (selectedId === "all") {
    return `<div class="ug-all-bar">`
      + `<button class="btn ghost small" type="button" data-ug-expand="all">Развернуть все</button>`
      + `<button class="btn ghost small" type="button" data-ug-expand="none">Свернуть все</button>`
      + `</div>`
      + TOPICS.map((t, idx) =>
        `<details class="ug-acc"${idx === 0 ? " open" : ""} data-ug-topic="${esc(t.id)}">`
        + `<summary><span class="ug-acc-title">${esc(t.title)}</span><span class="ug-acc-sub">${esc(t.summary)}</span></summary>`
        + `<div class="ug-acc-body">${renderTopicContentHtml(t, esc)}</div>`
        + `</details>`
      ).join("");
  }

  const topic = TOPICS.find(t => t.id === selectedId) || TOPICS[0];
  return `<article class="ug-article" data-ug-topic="${esc(topic.id)}">`
    + `<h3 class="ug-article-title">${esc(topic.title)}</h3>`
    + renderTopicContentHtml(topic, esc)
    + `</article>`;
}

/* Отдельная вкладка / печатная версия инструкции. */
function buildStandaloneHtml(deps) {
  const esc = (deps && deps.esc) || (v => String(v == null ? "" : v));
  const sections = TOPICS.map(t =>
    `<section id="${esc(t.id)}" style="margin:0 0 22px;padding-bottom:14px;border-bottom:1px solid #d8e6f2">`
    + `<h2 style="font-size:17px;color:#185d96;margin:0 0 6px">${esc(t.title)}</h2>`
    + renderTopicContentHtml(t, esc)
    + `</section>`
  ).join("");
  const toc = TOPICS.map(t =>
    `<li><a href="#${esc(t.id)}" style="color:#1675c8;text-decoration:none">${esc(t.title)}</a></li>`
  ).join("");
  return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><title>Инструкция — ElectroPlan Pro</title><style>`
    + `body{font-family:Arial,sans-serif;color:#172b3f;font-size:13px;line-height:1.5;max-width:860px;margin:24px auto;padding:0 20px}`
    + `h1{font-size:24px;color:#1675c8;margin:0 0 6px}.ug-summary{color:#536b82;margin:0 0 10px}`
    + `.ug-block-title{font-size:13px;color:#185d96;margin:12px 0 6px}`
    + `.ug-steps,.ug-list{margin:0 0 8px;padding-left:20px}.ug-steps li,.ug-list li{margin:0 0 5px}`
    + `.ug-table{width:100%;border-collapse:collapse;margin:6px 0 10px;font-size:12px}`
    + `.ug-table th,.ug-table td{padding:6px 8px;border:1px solid #d8e6f2;text-align:left;vertical-align:top}`
    + `.ug-table th{background:#e8f4ff;color:#185d96}.ug-key{font-weight:bold;white-space:nowrap}`
    + `.ug-note{background:#edf6ff;border-left:3px solid #1675c8;padding:8px 10px;border-radius:6px;margin:8px 0}`
    + `@media print{button,.toc{display:none}}`
    + `</style></head><body>`
    + `<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:14px">`
    + `<div><h1>ElectroPlan Pro — Инструкция пользователя</h1><div class="ug-summary">Краткое руководство по всем функциям программы</div></div>`
    + `<button onclick="window.print()" style="padding:7px 14px;cursor:pointer">Печать / PDF</button></div>`
    + `<nav class="toc" style="background:#f5f9fd;border:1px solid #d8e6f2;border-radius:10px;padding:12px 16px;margin-bottom:22px">`
    + `<strong>Содержание</strong><ul style="margin:6px 0 0;padding-left:18px;columns:2;gap:20px">${toc}</ul></nav>`
    + sections
    + `</body></html>`;
}

function attach(ctx) {
  const $ = ctx.$;
  const esc = ctx.esc;
  const EPPrefs = ctx.EPPrefs;
  const modal = $("userGuideModal");
  const openBtn = $("userGuideBtn");
  const closeBtn = $("userGuideClose");
  const closeFooterBtn = $("userGuideCloseBtn");
  const select = $("userGuideTopicSelect");
  const search = $("userGuideSearch");
  const body = $("userGuideBody");
  const prevBtn = $("userGuidePrevBtn");
  const nextBtn = $("userGuideNextBtn");
  const popoutBtn = $("userGuidePopoutBtn");

  if (!modal || !select || !body) {
    return { open() {}, close() {}, isOpen() { return false; } };
  }

  const validIds = new Set(["all", ...TOPICS.map(t => t.id)]);
  let currentTopic = "all";

  function populateSelect() {
    select.innerHTML = `<option value="all">Все темы (полная инструкция)</option>`
      + TOPICS.map(t => `<option value="${esc(t.id)}">${esc(t.title)}</option>`).join("");
  }

  function syncNavButtons() {
    const searching = !!(search && search.value.trim());
    if (!prevBtn || !nextBtn) return;
    if (searching || currentTopic === "all") {
      prevBtn.disabled = true;
      nextBtn.disabled = searching;
      if (!searching && currentTopic === "all") {
        nextBtn.disabled = false;
        nextBtn.textContent = "Начать с темы 1 →";
      } else {
        nextBtn.textContent = "Следующая →";
      }
      return;
    }
    const idx = TOPICS.findIndex(t => t.id === currentTopic);
    prevBtn.disabled = idx <= 0;
    nextBtn.disabled = idx < 0 || idx >= TOPICS.length - 1;
    nextBtn.textContent = "Следующая →";
  }

  function render() {
    const q = search ? search.value : "";
    body.innerHTML = renderBodyHtml(currentTopic, q, { esc });
    body.scrollTop = 0;
    syncNavButtons();
  }

  function setTopic(id, savePref) {
    currentTopic = validIds.has(id) ? id : "all";
    select.value = currentTopic;
    if (savePref && EPPrefs && typeof EPPrefs.set === "function") {
      EPPrefs.set(PREFS_KEY, currentTopic);
    }
    render();
  }

  function isOpen() { return modal.classList.contains("open"); }
  function close() { modal.classList.remove("open"); }
  function open(topicId) {
    const saved = EPPrefs && typeof EPPrefs.get === "function" ? EPPrefs.get(PREFS_KEY, "all") : "all";
    const initial = topicId && validIds.has(topicId) ? topicId : (validIds.has(saved) ? saved : "all");
    if (search) search.value = "";
    setTopic(initial, false);
    modal.classList.add("open");
    setTimeout(() => select.focus(), 0);
  }

  populateSelect();
  if (openBtn) openBtn.onclick = () => open();
  if (closeBtn) closeBtn.onclick = close;
  if (closeFooterBtn) closeFooterBtn.onclick = close;
  modal.onclick = e => { if (e.target === modal) close(); };
  select.onchange = () => {
    if (search && search.value.trim()) search.value = "";
    setTopic(select.value, true);
  };
  if (search) {
    search.oninput = () => render();
  }
  body.onclick = e => {
    const btn = e.target && e.target.closest ? e.target.closest("[data-ug-expand]") : null;
    if (!btn) return;
    const expand = btn.dataset.ugExpand === "all";
    body.querySelectorAll("details.ug-acc").forEach(d => { d.open = expand; });
  };
  if (prevBtn) {
    prevBtn.onclick = () => {
      const idx = TOPICS.findIndex(t => t.id === currentTopic);
      if (idx > 0) setTopic(TOPICS[idx - 1].id, true);
    };
  }
  if (nextBtn) {
    nextBtn.onclick = () => {
      if (currentTopic === "all") { setTopic(TOPICS[0].id, true); return; }
      const idx = TOPICS.findIndex(t => t.id === currentTopic);
      if (idx >= 0 && idx < TOPICS.length - 1) setTopic(TOPICS[idx + 1].id, true);
    };
  }
  if (popoutBtn) {
    popoutBtn.onclick = () => {
      const win = window.open("", "_blank");
      if (!win) {
        if (typeof ctx.toast === "function") ctx.toast("Разрешите всплывающие окна для открытия инструкции");
        return;
      }
      win.document.write(buildStandaloneHtml({ esc }));
      win.document.close();
    };
  }

  return { open, close, isOpen, setTopic };
}

const api = { TOPICS, filterTopics, renderBodyHtml, buildStandaloneHtml, attach };
if (typeof window !== "undefined") window.EPUserGuide = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

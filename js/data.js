/* Product catalog from the VIMAR price list.
   Replace DataService.mode with "api" and set apiBase when backend is ready. */
window.EP_DATA = {
  settings: {
    dataMode: "static",
    catalogManifest: "catalog/current.json",
    apiBase: "/api",
    currency: window.EP_VIMAR_CATALOG?.meta?.currency || "EUR",
    workPercent: 18,
    materialsPercent: 7,
    discountPercent: 0,   // общая скидка на оборудование, задаётся в интерфейсе
    // Личные скидки позиций (А2) хранятся НА ОБЪЕКТАХ (post.discount/device.discount), не в settings:
    // ключ строки сметы производен от состава и «уплывал» бы при перенумерации/смене стены.
    vatPercent: 20,       // ставка НДС
    vatEnabled: true,     // включать ли НДС в коммерческое предложение
    // Надбавка к курсу ЦБ, % (правило ЦентрСвет: цена = курс ЦБ + 3%).
    // Новые проекты стартуют с 3; старые проекты без этого поля открываются
    // с 0 (см. restoreProject), иначе ранее сохранённые сметы задним числом
    // подорожали бы на надбавку. К ручному курсу надбавка не применяется.
    rateSurchargePercent: 3,
    // Тип стены — свойство ОТДЕЛЬНОГО ПОСТА (post.wallType), а не проекта: настройку стены
    // проекта из панели убрали (К4б, решение владельца 17.10). Пост без своей стены считается
    // по общему дефолту «бетон» (solid); старым проектам стену проставляет миграция при
    // открытии (EPPosts.applyProjectWallToPosts). Поэтому поля wallType в settings здесь нет.
    // Схема электрики проекта: classic — «Классическая» (выключатель/переключатели/инверторы
    // по числу мест управления группой), relay — «Реле» (кнопки + импульсное реле на группу),
    // bell — «Звонковые кнопки» (кнопка на каждом месте, как в «Реле», но импульсные реле не считаются).
    // Свойство ПРОЕКТА, как и тип стены: определяет, какой механизм подставляется за клавишу.
    // Проекты, сохранённые до появления поля, открываются с классической — это и требуется.
    lightingScheme: "classic",
    // Подсветка клавиш — свойство ПРОЕКТА (решение владельца 09.09): считать её вообще
    // (enabled), каким цветом (color) и на какое напряжение (voltage). По умолчанию
    // ВЫКЛЮЧЕНА — включение добавляет в смету аксессуары-LED, и старые проекты без этого
    // поля обязаны открываться без наценки (см. restoreProject, тот же принцип, что у
    // надбавки к курсу). Цвет по умолчанию — «Белая»: нейтральный индикатор, при выключенной
    // подсветке значения не касается вовсе. Напряжение по умолчанию 110-250V — распространённая
    // сетевая подсветка (переопределение у конкретного поста — отдельная задача B2). Цвет и
    // напряжение матчатся строго (===), поэтому список берётся из каталога, а не хардкодится.
    backlight: { enabled: false, color: "Белая", voltage: "110-250V" },
    // Вид поста в листе монтажника (Б2): "exploded" — взрыв-схема (по деталям, умолчание),
    // "assembled" — собранная накладка с клавишами. Свойство ПРОЕКТА, как тип стены и схема
    // электрики, а НЕ часть набора столбцов КП (наборы его не читают и не переписывают).
    // Старые проекты без поля открываются со взрыв-схемой — прежнее поведение (см. restoreProject).
    assemblyView: "exploded",
    // Прайс VIMAR в евро — это базовая валюта всех цен в каталоге.
    // displayCurrency лишь меняет представление, сами цены не переписываются.
    displayCurrency: "EUR",
    eurRate: null,        // рублей за 1 евро (курс ЦБ РФ либо введён вручную)
    rateDate: null,
    rateSource: null
  },
  catalogMeta: window.EP_VIMAR_CATALOG?.meta || null,
  categories: [
    {id:1,name:"Механизмы"},
    {id:2,name:"Рамки"},
    {id:3,name:"Монтажные элементы"}
  ],
  /* Признаки автосостава поста (стандарт накладки, тип стены коробки) лежат отдельным
     JS-глобалом EP_VIMAR_ATTRS (js/catalog-vimar-attrs.js), а не в catalog-vimar.js:
     тот пересобирается конвертером и правки в нём теряются, а fetch() JSON с диска не
     работает при открытии index.html через file:// (PLAN 2.2). Подмешиваем их к товарам
     здесь, один раз при загрузке; если файла нет — товары просто без этих полей
     (стандарт → unknown, тип стены → не подтверждён), приложение это переживает. */
  products: (function enrichCatalog(){
    const list = window.EP_VIMAR_CATALOG?.products || [];
    const attrs = window.EP_VIMAR_ATTRS || {standards:{},supports:{},wallTypes:{},boxes:{},mounting:{},roles:{},groups:{},colors:{},nameColors:{},articleColors:{},sensors:{},packs:{}};
    const supports = attrs.supports || {};
    const boxes = attrs.boxes || {};
    /* Роль детали в посте и роль управления — из колонок номенклатуры «Функциональная группа»
       и «Тип управления», а не из эвристики по названию. До этого раздела отличить клавишу от
       голого механизма в рантайме можно было только косвенно: по categoryId=900 (его ставит
       classify() за слово «клавиш» — заодно со словами «накладк», «крышк», «винт») и по
       отсутствию moduleSpan. Оба — побочный эффект, и любая новая строка «Крышка…» стала бы
       «клавишей». Ключ раздела — артикул, запись {part, control}. */
    const roles = attrs.roles || {};
    /* Функциональная группа и подгруппа механизма («управление светом», «Розетки»,
       «Информационные разъемы»…) — РАЗДЕЛЫ ВЫБОРА товара в полноэкранном конструкторе поста.
       Берём их из номенклатуры заказчика (раздел groups), а не из categoryId: тот ставит
       эвристика classify() по названию, и её разделы расходятся с теми, которыми думает
       заказчик («управление светом» размазано по пяти категориям, «Информационные разъемы»
       и «Зарядные устройства» слиты в одну). Ключ раздела — артикул, запись {group, subgroup}. */
    const groups = attrs.groups || {};
    // Цвет элемента начинки («Цвет элемента» номенклатуры, раздел colors) — СОБСТВЕННЫЙ цвет
    // механизмов/клавиш, отдельный от цвета накладки. По нему конструктор поста сужает начинку
    // под цвет комнаты (ОТДЕЛКА-ПОРЯДОК, п.4). Ключ — полный артикул; поле появляется, только
    // если номенклатура столбец заполнила (у накладок он пуст), — как frameColor у рамок.
    const colors = attrs.colors || {};
    // ВЫВЕДЕННЫЙ из названия цвет механизма (К12 ч.3, раздел nameColors) — ТОЛЬКО для окна поста/
    // шага «Цвет механизмов» (фильтр и список значений цвета через EPMechColor.colorOf). В СМЕТУ
    // не идёт: автозамена изделия и фильтр «в цвет накладки» читают item.elementColor (столбец) и
    // остаются как в HEAD. Поле появляется, только если цвет удалось вывести из названия (столбца
    // нет, механизм не голый) — «цвета из названия нет» отличается по отсутствию ключа, как elementColor.
    const nameColors = attrs.nameColors || {};
    // ВЫВЕДЕННЫЙ из АРТИКУЛА цвет механизма (К12 ч.3 раунд 3, раздел articleColors) — у серий с
    // постоянной палитрой цвет кодируется суффиксом артикула (20066 — серый, 20066.B — белый), а ни
    // в столбце, ни в названии его нет. Как и nameColors — ТОЛЬКО для окна поста/шага цвета механизмов
    // (EPMechColor.colorOf = elementColor || nameColor || articleColor). В СМЕТУ не идёт: автозамена и
    // фильтр «в цвет накладки» читают item.elementColor. Отдельный раздел (не nameColors), чтобы
    // nameColor-гард сметы читал цвет из названия без примеси артикула. Ключа нет, если вывести из
    // артикула не удалось (столбца/названия нет, механизм не голый) — как elementColor/nameColor.
    const articleColors = attrs.articleColors || {};
    // Термодатчик терморегулятора (К5а): артикул датчика, который требует терморегулятор «с
    // возможностью подключения термодатчика» (раздел sensors, ключ — артикул терморегулятора). По нему
    // автосостав поста добавляет по одному датчику на каждый такой механизм (EPThermoSensor). Поля нет
    // у терморегуляторов без датчика и у всех прочих механизмов — «датчик не нужен» отличается от
    // «нужен» по отсутствию ключа, как functionalGroup/principle.
    const sensors = attrs.sensors || {};
    // Кол-во в упаковке (К6): число штук в упаковке поставщика, ключ — артикул (раздел packs).
    // По нему выгрузка «По артикулам» считает заказ кратно упаковке (округление вверх до целых
    // упаковок). Поля нет у позиций, где номенклатура упаковку не указала, — «упаковка неизвестна»
    // отличается от «упаковка = 1» по отсутствию ключа, как у sensors/elementColor.
    const packs = attrs.packs || {};
    // Монтажное правило видов, у которых своего раздела признаков нет (механизмы, аксессуары):
    // «Принцип обработки» номенклатуры заполнен и им (BUTTON/SCHUP/Bluetooth). У накладок,
    // суппортов и коробок правило приезжает вместе с их атрибутами — см. ветки ниже.
    const mounting = attrs.mounting || {};
    // Перенос монтажного правила на товар — одинаковый для любого вида, поэтому одной
    // функцией. Поле появляется, ТОЛЬКО если номенклатура его заполнила: рантайм отличает
    // «правила нет» (подбор по ёмкости, как раньше) от «правило есть» по наличию ключа.
    const applyRule = (out, a) => {
      if (a && a.principle) out.principle = a.principle;
      if (a && a.boxModularity != null) out.boxModularity = a.boxModularity;
      return out;
    };
    // Измеренные монтажные окна накладок (js/catalog-vimar-openings.js) — снятые детектором с
    // ДЕТАЛЬНОГО фото прямоугольники в % фото. Итальянская несёт одно окно → mountRect,
    // немецкая несколько → mountRects; EPCatalog.frameOpening/frameOpenings читают эти поля.
    const openings = window.EP_VIMAR_OPENINGS || {};
    // Ключ группировки окон — «артикул БЕЗ последнего сегмента» (последний сегмент — цвет):
    // 09673.01 → 09673; трёхсегментные варианты по числу отверстий остаются раздельными
    // (22673.1.01 → 22673.1, а не 22673 — иначе всем достаётся геометрия первого варианта).
    // ⚠️ ТО ЖЕ ПРАВИЛО, что openingKey в tools/detect-openings.mjs (генераторе этого файла): тул и
    // рантайм — разные процессы, общий модуль им не импортировать (сборщика нет, PLAN 2.2). При
    // правке меняй ОБА места; расхождение ловит tests/openingsKeyConsistency.test.js.
    const openingKey = code => {
      const seg = String(code || "").split(".");
      return seg.length <= 1 ? seg[0] : seg.slice(0, -1).join(".");
    };
    const attachOpenings = (p, out) => {
      const o = openings[openingKey(p.code)];
      if (!o || !Array.isArray(o.rects) || !o.rects.length) return out;
      const res = out === p ? {...p} : out;
      const rects = o.rects.map(r => ({left: r[0], top: r[1], width: r[2], height: r[3], aspect: o.aspect}));
      if (rects.length === 1) res.mountRect = rects[0]; else res.mountRects = rects;
      return res;
    };
    // Лицевой прямоугольник механизма (js/catalog-vimar-faces.js) — снятый детектором с ДЕТАЛЬНОГО
    // фото прямоугольник [left,top,width,height] в % фото. В собранном посте им обрезается фото
    // механизма под ячейку модуля (postImage). Ключ — ПОЛНЫЙ артикул (у механизмов база ненадёжна:
    // суффикс после точки кодирует и цвет, и число модулей — 09001.0.250 это 1М, 09001.2.CM это 2М).
    // EPCatalog.moduleFace читает это поле; нет файла/записи → механизм рисуется клавишей-фолбэком.
    const faces = window.EP_VIMAR_FACES || {};
    const enriched = list.map(p => {
      if (p.kind === "frame") {
        let out = p;
        if (attrs.standards[p.code]) {
          const a = attrs.standards[p.code];
          // layoutRows — раскладка накладки на посты (немецкая «(2+2)», двухрядная «4+4»);
          // EPPosts.frameLayout читает её для превью/распределения. Нет её (обычная итальянская
          // однорядная) — рантайм выведет один пост на всю ширину.
          out = {...p, standard: a.standard, postCount: a.postCount};
          if (a.layoutRows) out.layoutRows = a.layoutRows;
          // Отделка накладки (E14): материал/форма/цвет каноническим написанием (из номенклатуры,
          // раздел standards). По ним конструктор поста сужает список рамок под отделку комнаты
          // (room.frameMaterial/frameShape/frameColor). Поля появляются, ТОЛЬКО если номенклатура
          // их заполнила, — «признака нет» отличается от «пустой» по отсутствию ключа, как principle.
          if (a.frameMaterial) out.frameMaterial = a.frameMaterial;
          if (a.frameShape) out.frameShape = a.frameShape;
          if (a.frameColor) out.frameColor = a.frameColor;
          // Монтажное правило накладки («Принцип обработки» + «Модульность для коробки»):
          // principle — код схемы монтажа (1M_CENTRAL/2M_CENTRAL/NO_SUPPORT/…), boxModularity —
          // модульность КОРОБКИ, которая у «центральных» накладок больше их собственной ёмкости
          // (1М-накладка садится в коробку на 2 модуля, 2М — на 3). EPPostFit подбирает по ним
          // коробку и суппорт; нет правила в номенклатуре — полей нет, подбор идёт как раньше.
          applyRule(out, a);
        }
        return attachOpenings(p, out);
      }
      // Суппорт: стандарт + число модулей + межосевой шаг — для findSupport (подбор
      // планки той же серии, модульности и стандарта, что накладка). principle/boxModularity —
      // то же монтажное правило, что у накладки: по совпадению пары (принцип + модульность
      // коробки) выделенный «центральный» суппорт находит свою накладку (09672→09606,
      // 14652→14612) — без них он неотличим от обычного суппорта той же модульности.
      if (p.kind === "support" && supports[p.code]) {
        const a = supports[p.code];
        return applyRule({...p, standard: a.standard, moduleCount: a.modules, pitchMm: a.pitchMm}, a);
      }
      // Коробка: тип стены + форма + число модулей + совместимые стандарты — для findBox.
      // boxStandards отделено от standard накладки: у коробки это СПИСОК (круглая годна
      // под IT_ROUND/DE/FR, прямоугольная — под IT), фолбэк по нему не противоречит стандарту.
      // principle коробки — её монтажное правило («NO_INNERS, AQUAPLATE» у IP55-корпусов
      // 14901–14904): признак влагозащищённой линейки, по нему документы отличают корпус
      // накладного монтажа от врезной коробки.
      if (p.kind === "socket_box") {
        const b = boxes[p.code];
        if (b) return applyRule({...p, wallType: b.wallType, boxShape: b.shape, boxModules: b.modules, boxStandards: b.standards}, b);
        if (attrs.wallTypes[p.code]) return {...p, wallType: attrs.wallTypes[p.code]};
      }
      // Механизм: лицевой прямоугольник фото (faceRect) — по ПОЛНОМУ артикулу, для обрезки фото
      // под ячейку модуля в собранном посте. Нет записи → останется без faceRect (клавиша-фолбэк).
      let out = p;
      if (p.kind === "mechanism") {
        const f = faces[p.code];
        if (f && Array.isArray(f.face) && f.face.length === 4) {
          out = {...p, faceRect: {left: f.face[0], top: f.face[1], width: f.face[2], height: f.face[3]}};
        }
      }
      // Монтажное правило для видов без своего раздела признаков (механизмы, аксессуары):
      // у механизма это принцип обработки (BUTTON — клавишный, SCHUP — с заземляющими
      // контактами, Bluetooth и т. д.). Раньше сборка клала правило только накладкам и
      // суппортам, и до рантайма не доходил ни один из 158 механизмов с заполненным полем.
      const m = mounting[p.code];
      if (m) out = applyRule(out === p ? {...p} : out, m);
      /* Роль детали: partRole — "bare_mechanism" (изделие без клавиши, её надо подобрать
         отдельно) либо "key" (клавиша, садится на голый механизм); controlRole — "switch" /
         "changeover" / "button" / "inverter" / "sensor" / "bluetooth", те же строки, что ROLES
         в js/lightingGroups.js, чтобы подбор механизма по роли места сравнивал их напрямую.
         Полей нет, если номенклатура признака не даёт, — «нет роли» отличается от «роль пустая»
         по отсутствию ключа, как у principle/boxModularity. Раздел сквозной (роли есть только
         у механизмов и клавиш — у накладок, суппортов и коробок «Тип управления» не заполнен
         ни у одной позиции, проверено на сборке), поэтому лежит здесь, рядом с mounting. */
      const r = roles[p.code];
      if (r) {
        out = out === p ? {...p} : out;
        if (r.part) out.partRole = r.part;
        if (r.control) out.controlRole = r.control;
      }
      /* Раздел выбора товара: functionalGroup — крупный раздел («управление светом»),
         functionalSubgroup — второй уровень («Выключатели», «Диммеры»), заполнен у 161
         механизма из 435. Полей нет, если номенклатура признака не даёт, — «раздела нет»
         отличается от «раздел пустой» по отсутствию ключа, как у principle/partRole. */
      const g = groups[p.code];
      if (g) {
        out = out === p ? {...p} : out;
        if (g.group) out.functionalGroup = g.group;
        if (g.subgroup) out.functionalSubgroup = g.subgroup;
      }
      /* Цвет элемента начинки: по нему productsForRoom сужает клавиши/розетки/механизмы под цвет
         накладки комнаты (ОТДЕЛКА-ПОРЯДОК, п.4). Поля нет, если столбец пуст, — «цвета нет»
         отличается от «пустой» по отсутствию ключа, как functionalGroup/partRole. */
      const col = colors[p.code];
      if (col) {
        out = out === p ? {...p} : out;
        out.elementColor = col;
      }
      /* Выведенный из названия цвет механизма (К12 ч.3): ТОЛЬКО для окна поста/шага цвета механизмов
         (EPMechColor.colorOf = elementColor || nameColor). Столбца тут нет по построению nameColors;
         в смету не идёт. Поля нет, если вывести не удалось, — как у elementColor. */
      const nameCol = nameColors[p.code];
      if (nameCol) {
        out = out === p ? {...p} : out;
        out.nameColor = nameCol;
      }
      /* Выведенный из АРТИКУЛА цвет механизма (К12 ч.3 раунд 3): ТОЛЬКО для окна поста/шага цвета
         механизмов (colorOf = elementColor || nameColor || articleColor). Столбца и названия тут нет
         по построению articleColors; в смету не идёт. Поля нет, если вывести не удалось. */
      const artCol = articleColors[p.code];
      if (artCol) {
        out = out === p ? {...p} : out;
        out.articleColor = artCol;
      }
      /* Термодатчик терморегулятора (К5а): артикул датчика на механизм-терморегулятор. По нему
         EPThermoSensor добавляет датчик в состав поста. Поля нет, если механизм датчика не требует, —
         «датчик не нужен» отличается от «нужен» по отсутствию ключа, как elementColor/partRole. */
      const sensorCode = sensors[p.code];
      if (sensorCode) {
        out = out === p ? {...p} : out;
        out.thermoSensorCode = sensorCode;
      }
      return out;
    })
    /* Кол-во в упаковке — ОТДЕЛЬНЫМ сквозным проходом поверх всех видов, а не внутри веток
       frame/support/box/mechanism выше: те возвращаются РАНО (return в своей ветке), и признак,
       вписанный в конец цикла, не достался бы ни накладкам, ни суппортам, ни большинству коробок
       (§7.1: правило по потребителям обрастает краями). Упаковка есть у позиций ЛЮБОГО вида,
       поэтому садится здесь одним местом. Нет ключа в packs → поле не появляется. */
    .map(p => {
      const pack = packs[p.code];
      return pack != null ? {...p, packQty: pack} : p;
    });
    /* Снятые с производства (В23 / решение владельца К2): артикулы прежнего каталога, убранные
       номенклатурой К2, лежат ОТДЕЛЬНЫМ глобалом EP_VIMAR_DISCONTINUED (js/catalog-vimar-discontinued.js)
       с active=false, прежними id/ценой и уже вмешанными признаками автосостава. Держим их вне
       EP_VIMAR_CATALOG/EP_VIMAR_ATTRS специально: те два файла описывают ОТГРУЖАЕМЫЙ каталог по
       текущей номенклатуре (на их счётчики опираются тесты), а снятые — это хвост для уже
       сохранённых проектов. В рантайме же подбор один: product()/frameProduct ищут по всему
       списку, byKind фильтрует active — поэтому снятые новым постам не предлагаются, но
       сохранённый проект считает их по своей цене. Признаки у них уже inline (снимок снят из
       рантайма 732ae3a), поэтому через enrichCatalog повторно не прогоняем — ключей в текущих
       attrs для этих кодов нет, и мерж всё равно оставил бы их как есть. */
    const discontinued = (window.EP_VIMAR_DISCONTINUED && window.EP_VIMAR_DISCONTINUED.products) || [];
    return discontinued.length ? enriched.concat(discontinued) : enriched;
  })()
};

const EPTemplateStore = (() => {
  const key = "ep_post_templates";
  let warning = null, damaged = null;
  const valid = list => Array.isArray(list) && list.every(item => item && typeof item === "object" && !Array.isArray(item));
  const report = (mode, raw = null) => { warning = mode; damaged = raw; };
  function read() {
    let raw;
    try { raw = localStorage.getItem(key); }
    catch { report("unavailable"); return null; }
    if (raw === null) { report(null); return []; }
    try {
      const list = JSON.parse(raw);
      if (!valid(list)) throw new Error("Некорректный список шаблонов");
      report(null);
      return list;
    } catch {
      report("corrupt", raw);
      return null;
    }
  }
  function change(operation) {
    const list = read();
    if (!list) {
      throw new Error(warning === "corrupt"
        ? "Библиотека готовых постов повреждена — сбросьте её перед сохранением шаблона"
        : "Хранилище браузера недоступно — шаблон не сохранён");
    }
    const next = operation(list.slice());
    if (!valid(next)) throw new Error("Не удалось подготовить список шаблонов");
    try { localStorage.setItem(key, JSON.stringify(next)); }
    catch {
      report("write");
      throw new Error("Не удалось сохранить библиотеку шаблонов в браузере");
    }
  }
  function resetDamaged() {
    if (warning !== "corrupt") return false;
    try {
      if (localStorage.getItem(key) !== damaged) return false;
      localStorage.removeItem(key);
      report(null);
      return true;
    } catch { return false; }
  }
  return { read, change, resetDamaged, get warning(){ return warning; }, get damaged(){ return damaged; } };
})();

window.DataService = {
  mode: window.EP_DATA.settings.dataMode,
  get templateWarning(){ return EPTemplateStore.warning; },
  get damagedTemplates(){ return EPTemplateStore.damaged; },
  resetDamagedTemplates: EPTemplateStore.resetDamaged,
  importTemplates(list){
    if (!Array.isArray(list)) return false;
    try {
      EPTemplateStore.change(current => current.length ? current : list);
      return true;
    } catch { return false; }
  },
  async getProducts(){
    if(this.mode === "api"){
      const response = await fetch(window.EP_DATA.settings.apiBase + "/products");
      if(!response.ok) throw new Error("Ошибка загрузки каталога");
      return response.json();
    }
    if(this.mode === "static" && window.EPCatalogRemote){
      const loaded = await window.EPCatalogRemote.load({
        manifestUrl: window.EP_DATA.settings.catalogManifest,
        baseUrl: window.location && window.location.href,
        fallback: window.EP_DATA.products
      });
      this.catalogStatus = loaded.status;
      return loaded.products;
    }
    this.catalogStatus = { source: "embedded" };
    return structuredClone(window.EP_DATA.products);
  },
  async getSavedPosts(){
    if(this.mode === "api"){
      const response = await fetch(window.EP_DATA.settings.apiBase + "/posts");
      if(!response.ok) throw new Error("Ошибка загрузки постов");
      return response.json();
    }
    return EPTemplateStore.read() || [];
  },
  async savePost(post){
    if(this.mode === "api"){
      const response = await fetch(window.EP_DATA.settings.apiBase + "/posts",{
        method: post.id ? "PUT" : "POST",
        headers:{"Content-Type":"application/json"},
        body:JSON.stringify(post)
      });
      if(!response.ok) throw new Error("Ошибка сохранения поста");
      return response.json();
    }
    EPTemplateStore.change(list => {
      const index = list.findIndex(x => x.id === post.id);
      if (index >= 0) list[index] = post; else list.push(post);
      return list;
    });
    return post;
  },
  async deletePost(id){
    if(this.mode === "api"){
      await fetch(window.EP_DATA.settings.apiBase + "/posts/"+id,{method:"DELETE"});
      return;
    }
    EPTemplateStore.change(list => list.filter(x => x.id !== id));
  }
};

/* Автотесты связки «группы света ↔ проект» (C8).
   Запуск без зависимостей и без сборщика:  node --test tests/

   Модуль js/lightingPlan.js — чистый, но он ЗНАЕТ ФОРМУ ПОСТА приложения, и именно на нём
   держится контракт EPLightingGroups: позиция клавиши обязательна, группа — строка, механизм
   подбирается только своей серии и только с артикулом. Ошибка здесь не падает, а молча меняет
   деньги в смете, поэтому проверяем контракт напрямую и вместе с настоящим расчётом. */
const test = require("node:test");
const assert = require("node:assert/strict");
const LP = require("../js/lightingPlan.js");
const LG = require("../js/lightingGroups.js");

/* ── каталог-заглушка в форме настоящего (partRole/controlRole из attrs.roles) ───────── */
const KEY_EIKON = { id: 1, code: "20021", name: "Клавиша на 1 модуль серая", price: 5.08,
  partRole: "key", series: ["Eikon Evo", "Eikon Exe"] };
const KEY_PLANA = { id: 2, code: "14021", name: "Клавиша Plana", price: 4, partRole: "key", series: ["Plana"] };
const SOCKET = { id: 3, code: "20210", name: "Розетка", price: 9, series: ["Eikon Evo"] };
const SWITCH = { id: 10, code: "20001.0", name: "Механизм-выключатель 1P 16AX серый", price: 20.26,
  partRole: "bare_mechanism", controlRole: "switch", series: ["Eikon Evo", "Eikon Exe"] };
const CHANGEOVER = { id: 11, code: "20005.0", name: "Механизм-переключатель 1P 16AX серый", price: 25.79,
  partRole: "bare_mechanism", controlRole: "changeover", series: ["Eikon Evo", "Eikon Exe"] };
const INVERTER = { id: 12, code: "20013.0", name: "Механизм переключателя с 4-мя контактами ( инвертор ) 1P 16A",
  price: 42.33, partRole: "bare_mechanism", controlRole: "inverter", series: ["Eikon Evo", "Eikon Exe"] };
const BUTTON_12 = { id: 13, code: "09008.0.12", name: "Механизм кнопки 1П 16AX 1 модуль с подсветкой 12В",
  price: 15, partRole: "bare_mechanism", controlRole: "button", series: ["Neve Up"] };
const BUTTON_250 = { id: 14, code: "09008.0.250", name: "Механизм кнопки 1П 16AX 1 модуль с подсветкой 250В",
  price: 17, partRole: "bare_mechanism", controlRole: "button", series: ["Neve Up"] };
const KEY_NEVE = { id: 4, code: "09021.N", name: "Клавиша 1M neutro, белая", price: 6, partRole: "key", series: ["Neve Up"] };
const MECHS = [SWITCH, CHANGEOVER, INVERTER, BUTTON_12, BUTTON_250];

const ALL = [KEY_EIKON, KEY_PLANA, SOCKET, KEY_NEVE].concat(MECHS);
const product = id => ALL.find(p => p.id === Number(id));
const seriesOf = item => (item && item.series) || [];
const isKey = item => !!item && item.partRole === "key";
const collect = posts => LP.collect(posts, { product, seriesOf, isKey });

/* Настоящий расчёт со строгим подбором — ровно так его подставляет приложение. */
const planOf = (posts, scheme) => {
  const places = collect(posts);
  const plan = LG.plan({ scheme: scheme || "classic", places }, {
    seriesOf,
    findMechanism: q => LP.resolveMechanism(q, MECHS).product
  });
  return { plan, places, rows: LP.rowsByPost(plan, places, LG.GAP_TEXTS) };
};

/* ── сборка мест ──────────────────────────────────────────────────────────────────── */

test("местом управления становится ТОЛЬКО клавиша, а не любой механизм поста", () => {
  const places = collect([{ id: "p1", number: 1, mechanismIds: [1, 3], keyGroups: ["Кухня", "Кухня"] }]);
  assert.equal(places.length, 1);
  assert.equal(places[0].keyId, 1);
});

test("keyIndex — ПОЗИЦИЯ в посте: две клавиши одного поста не дубль, но ОДНО место управления", () => {
  /* Соблазн взять индекс через indexOf даёт обеим клавишам адрес 0 — модуль опознал бы дубль и
     выкинул бы одну клавишу. Позиция читается как 0 и 1, обе клавиши остаются. При этом место
     управления у них ОДНО (пост один), поэтому обе — обычные выключатели, а не проходная внутри
     рамки: нажимать их всё равно с одной точки (правило «место управления = пост»). */
  const places = collect([{ id: "p1", number: 1, mechanismIds: [1, 1], keyGroups: ["Кухня", "Кухня"] }]);
  assert.deepEqual(places.map(p => p.keyIndex), [0, 1]);
  const { plan } = planOf([{ id: "p1", number: 1, mechanismIds: [1, 1], keyGroups: ["Кухня", "Кухня"] }]);
  assert.deepEqual(plan.duplicates, []);
  assert.equal(plan.groups[0].placeCount, 1);   /* один пост — одно место управления */
  assert.deepEqual(plan.places.map(p => p.code), ["20001.0", "20001.0"]);
});

test("keyIndex всегда десятичное число — модуль читает его именно так", () => {
  const places = collect([{ id: "p1", number: 1, mechanismIds: [1, 1, 1], keyGroups: [] }]);
  places.forEach(p => assert.equal(typeof p.keyIndex, "number"));
  assert.deepEqual(places.map(p => LG.keyIndexOf(p)), [0, 1, 2]);
});

test("группа передаётся СТРОКОЙ: «4.10» и «4.1» остаются разными группами", () => {
  const posts = [{ id: "p1", number: 1, mechanismIds: [1, 1], keyGroups: ["4.10", "4.1"] }];
  const places = collect(posts);
  places.forEach(p => assert.equal(typeof p.group, "string"));
  const { plan } = planOf(posts);
  assert.equal(plan.groups.length, 2, "две разные группы по одному месту");
  assert.deepEqual(plan.places.map(p => p.code), ["20001.0", "20001.0"]);
});

test("пост без keyGroups (старый проект): клавиша это самостоятельный выключатель, а не пробел", () => {
  /* Раньше клавиша без имени группы давала пробел NO_GROUP; теперь это самостоятельный свет
     с одним местом управления — обычный выключатель, и старый проект открывается молча. */
  const { plan } = planOf([{ id: "p1", number: 1, mechanismIds: [1], keyGroups: undefined }]);
  assert.equal(plan.places[0].missing, false);
  assert.equal(plan.places[0].role, LG.ROLES.SWITCH);
  assert.equal(plan.places[0].code, "20001.0");
  assert.equal(plan.gaps.length, 0);
  /* Имя группы для документов программа проставляет сама. */
  assert.equal(plan.places[0].groupLabel, "Пост 1 · клавиша 1");
});

/* ── потерянная клавиша: товара нет в каталоге (прайс перезалит) ───────────────────── */

/* Три поста одной группы «Кухня»: по классической схеме первые два места — переключатели,
   третье — инвертор. Дальше из каталога пропадает товар ПЕРВОЙ клавиши (заказчик перезаливает
   прайс до 7 раз в год, а старые проекты обязаны открываться). Прежде такое место исчезало
   молча — и N группы падал с 3 до 2, из-за чего ТРЕТИЙ, нетронутый пост получал переключатель
   вместо инвертора: механизм дешевле и физически неверный, проходная схема не работает. */
const KITCHEN3 = [
  { id: "p1", number: 1, mechanismIds: [1], keyGroups: ["Кухня"], keyCrossNumbers: ["1"] },
  { id: "p2", number: 2, mechanismIds: [1], keyGroups: ["Кухня"], keyCrossNumbers: ["1"] },
  { id: "p3", number: 3, mechanismIds: [1], keyGroups: ["Кухня"], keyCrossNumbers: ["1"] }
];
const lostKeyPosts = () => [
  { id: "p1", number: 1, mechanismIds: [999], keyGroups: ["Кухня"], keyCrossNumbers: ["1"] },   /* 999 нет в каталоге */
  KITCHEN3[1], KITCHEN3[2]
];

test("клавиша, пропавшая из каталога, становится ПРОБЕЛОМ, а не исчезает", () => {
  const { plan } = planOf(lostKeyPosts());
  assert.equal(plan.places.length, 3, "место осталось в расчёте");
  const lost = plan.places[0];
  assert.equal(lost.missing, true);
  assert.equal(lost.missingReason, LG.GAPS.KEY_UNKNOWN);
  assert.equal(lost.product, null, "механизм не подобран — догадок нет");
  assert.match(LG.GAP_TEXTS[LG.GAPS.KEY_UNKNOWN], /не найден в каталоге/);
  assert.ok(plan.gaps.some(g => g.kind === LG.GAPS.KEY_UNKNOWN && g.groupLabel === "Кухня"),
    "пробел назван в списке пробелов с группой");
});

test("потеря товара НЕ роняет N группы и НЕ меняет механизмы соседних постов", () => {
  const whole = planOf(KITCHEN3).plan;
  const broken = planOf(lostKeyPosts()).plan;
  assert.equal(whole.groups[0].placeCount, 3);
  assert.equal(broken.groups[0].placeCount, 3, "число мест группы прежнее");
  /* соседи — те же роли и те же артикулы, что и в целом проекте */
  assert.deepEqual(broken.places.slice(1).map(p => p.role), whole.places.slice(1).map(p => p.role));
  assert.deepEqual(broken.places.slice(1).map(p => p.code), ["20005.0", "20013.0"]);
  assert.equal(broken.places[0].role, LG.ROLES.CHANGEOVER, "роль у потерянного места названа");
});

test("пробел потерянной клавиши — пробел ПОСТАВКИ: поставщик и монтажник обязаны его видеть", () => {
  /* «Изделие нужно, а заказать нечего» — это накладная и обвязка, а не блок «дозаполните
     проект» (там место только у нераспознанной/неописанной схемы). */
  assert.equal(LG.isSupplyGap(LG.GAPS.KEY_UNKNOWN), true);
  assert.equal(LG.isProjectGap(LG.GAPS.KEY_UNKNOWN), false);
});

test("пропавший товар БЕЗ группы местом не становится — розетка не выдаёт себя за клавишу", () => {
  /* Группу назначают месту управления, и поле для неё есть только у клавиши. Без группы о
     пропавшем товаре сказать нечего, а на расчёт он не влияет: место без группы и так не
     попало бы ни в одну группу. Печатать его «клавишей без группы» значило бы соврать. */
  const places = collect([{ id: "p1", number: 1, mechanismIds: [999], keyGroups: [""] }]);
  assert.deepEqual(places, []);
});

test("найденный НЕ-клавишный товар местом не становится даже с группой", () => {
  /* Каталог о розетке знает и знает, что механизм под ней не нужен. Устаревшая группа
     (осталась от замены клавиши) не должна раздувать N и менять механизмы соседей. */
  const places = collect([{ id: "p1", number: 1, mechanismIds: [3], keyGroups: ["Кухня"] }]);
  assert.deepEqual(places, []);
});

test("ОСИРОТЕВШАЯ группа на розетке ждёт своего часа: пропал артикул — сменился механизм соседа", () => {
  /* ЗАЧЕМ ЭТОТ ТЕСТ. Пока конструктор при замене клавиши на розетку сохранял группу (см.
     EPBuilderSlots.replaceAt), она оставалась в проекте невидимо: поля у розетки нет, человек
     её не видит и убрать не может. Пока товар розетки в каталоге — правило выше молчит, и
     дефект выглядит безобидным. Но прайс перезаливают до 7 раз в год, и как только артикул
     пропадёт, та же позиция станет ПОТЕРЯННОЙ КЛАВИШЕЙ: N группы вырастет с 2 до 3, и ЧУЖОЙ,
     нетронутый пост переедет с переключателя (25.79 €) на инвертор (42.33 €). Здесь зафиксирована
     именно эта цена ошибки — почему группу обязан уносить конструктор, а не «как-нибудь потом»
     фильтровать расчёт. */
  const twoKeys = [
    { id: "p2", number: 2, mechanismIds: [1], keyGroups: ["Кухня"], keyCrossNumbers: ["1"] },
    { id: "p3", number: 3, mechanismIds: [1], keyGroups: ["Кухня"], keyCrossNumbers: ["1"] }
  ];
  const clean = planOf([{ id: "p1", number: 1, mechanismIds: [999], keyGroups: [""], keyCrossNumbers: [""] }].concat(twoKeys)).plan;
  const orphan = planOf([{ id: "p1", number: 1, mechanismIds: [999], keyGroups: ["Кухня"], keyCrossNumbers: ["1"] }].concat(twoKeys)).plan;
  assert.equal(clean.groups[0].placeCount, 2, "мест в группе ровно два — клавиш две");
  assert.equal(orphan.groups[0].placeCount, 3, "осиротевшая группа добавила фантомное место");
  assert.deepEqual(clean.places.map(p => p.code), ["20005.0", "20005.0"]);
  assert.deepEqual(orphan.places.map(p => p.code), [null, "20005.0", "20013.0"],
    "нетронутый пост № 3 получил инвертор вместо переключателя");
});

/* ── подбор механизма ─────────────────────────────────────────────────────────────── */

test("подбор строго по серии: клавише Plana механизм Eikon НЕ подставляется", () => {
  /* EPCatalog.compatibleMechanisms при отсутствии пересечения возвращает ВЕСЬ список —
     здесь так нельзя: чужая серия это неверная смета и физически несобираемый пост. */
  const found = LP.resolveMechanism({ role: "switch", series: ["Plana"] }, MECHS);
  assert.equal(found.product, null);
  const { plan } = planOf([{ id: "p1", number: 1, mechanismIds: [2], keyGroups: ["Кухня"] }]);
  assert.equal(plan.places[0].missingReason, LG.GAPS.NOT_IN_SERIES);
});

test("регистр серий не мешает: серия места приходит в СВОЁМ написании", () => {
  assert.equal(LP.resolveMechanism({ role: "switch", series: ["EIKON EVO"] }, MECHS).product, SWITCH);
  assert.equal(LP.resolveMechanism({ role: "switch", series: ["  eikon exe "] }, MECHS).product, SWITCH);
});

test("изделие без артикула не подбирается вовсе", () => {
  const noCode = Object.assign({}, SWITCH, { code: "   " });
  assert.equal(LP.resolveMechanism({ role: "switch", series: ["Eikon Evo"] }, [noCode]).product, null);
});

test("готовое изделие (не bare_mechanism) за клавишу не подставляется", () => {
  const ready = Object.assign({}, SWITCH, { partRole: "key" });
  assert.equal(LP.resolveMechanism({ role: "switch", series: ["Eikon Evo"] }, [ready]).product, null);
});

test("два кандидата 12 В и 250 В: для сетевой группы выбирается 250 В", () => {
  /* Neve Up: кнопка есть в двух исполнениях. Цепь освещения сетевая, 12-вольтовое изделие в
     ней физически не работает — низковольтный кандидат уходит, выбор становится однозначным. */
  const found = LP.resolveMechanism({ role: "button", series: ["Neve Up"] }, MECHS);
  assert.equal(found.product, BUTTON_250);
  assert.equal(found.ambiguous, false);
});

test("неоднозначность, которую нечем разобрать, НЕ решается монетой", () => {
  const twin = Object.assign({}, BUTTON_250, { id: 99, code: "09008.0.251" });
  const found = LP.resolveMechanism({ role: "button", series: ["Neve Up"] }, [BUTTON_250, twin]);
  assert.equal(found.product, null);
  assert.equal(found.ambiguous, true);
  assert.equal(found.candidates.length, 2);
});

test("isExtraLowVoltage читает напряжение, а не любые цифры названия", () => {
  assert.equal(LP.isExtraLowVoltage(BUTTON_12), true);
  assert.equal(LP.isExtraLowVoltage(BUTTON_250), false);
  assert.equal(LP.isExtraLowVoltage(SWITCH), false, "«16AX» и «1P» — не напряжение");
});

/* ── Eikon Flat (K1): у серии нет голого ВЫКЛЮЧАТЕЛЯ, его роль исполняет переключатель 22104 ── */
const KEY_FLAT = { id: 50, code: "22751.11", name: "Две плоские клавиши, символ, Flat, никель матовый",
  price: 36.49, partRole: "key", series: ["Eikon Flat"] };
const FLAT_CHANGEOVER = { id: 51, code: "22104", name: "Переключатель 1P 10AX осевой, Flat", price: 52.26,
  partRole: "bare_mechanism", controlRole: "changeover", series: ["Eikon Flat"] };
const FLAT_BUTTON = { id: 52, code: "22108", name: "Переключатель 1P NO 10A осевой, Flat", price: 52.26,
  partRole: "bare_mechanism", controlRole: "button", series: ["Eikon Flat"] };
const FLAT_MECHS = [FLAT_CHANGEOVER, FLAT_BUTTON];

test("Flat: роль «выключатель» подменяется переключателем 22104 (владелец 17.10)", () => {
  /* В серии Eikon Flat голого ВЫКЛЮЧАТЕЛЯ нет — только осевой переключатель 22104 и кнопка 22108.
     Переключатель электрически делает и работу выключателя, поэтому на роль switch ставится 22104.
     Кнопка берёт свой 22108; инвертора в серии нет и заменять его нечем — честный пробел. */
  assert.equal(LP.resolveMechanism({ role: "switch", series: ["Eikon Flat"] }, FLAT_MECHS).product, FLAT_CHANGEOVER);
  assert.equal(LP.resolveMechanism({ role: "changeover", series: ["Eikon Flat"] }, FLAT_MECHS).product, FLAT_CHANGEOVER);
  assert.equal(LP.resolveMechanism({ role: "button", series: ["Eikon Flat"] }, FLAT_MECHS).product, FLAT_BUTTON);
  assert.equal(LP.resolveMechanism({ role: "inverter", series: ["Eikon Flat"] }, FLAT_MECHS).product, null);
});

test("подмена роли НЕ срабатывает, если свой механизм роли в серии есть", () => {
  /* Гарантия, что правило Flat не заденет прочие серии: у Eikon Evo выключатель 20001.0 есть, и
     switch обязан вернуть именно его, а не переключатель. Подмена действует ТОЛЬКО при полном
     отсутствии механизма роли в серии. */
  assert.equal(LP.resolveMechanism({ role: "switch", series: ["Eikon Evo"] }, MECHS).product, SWITCH);
});

test("Flat в полном расчёте: 1 место — выключатель→22104, кнопка→22108, инвертор — пробел", () => {
  const flatProduct = id => [KEY_FLAT].concat(FLAT_MECHS).find(p => p.id === Number(id));
  const flatCollect = posts => LP.collect(posts, { product: flatProduct, seriesOf, isKey });
  const flatPlan = (posts, scheme) => {
    const places = flatCollect(posts);
    const plan = LG.plan({ scheme: scheme || "classic", places }, {
      seriesOf, findMechanism: q => LP.resolveMechanism(q, FLAT_MECHS).product });
    return { plan, rows: LP.rowsByPost(plan, places, LG.GAP_TEXTS) };
  };
  /* Один пост, 4 клавиши в разных группах → 4 места по одному → выключатель → 22104 ×4. */
  const post4 = [{ id: "p1", number: "22684.4.11", mechanismIds: [50, 50, 50, 50], keyGroups: ["Г1", "Г2", "Г3", "Г4"] }];
  assert.deepEqual(flatPlan(post4).rows.get("p:p1").map(r => r.code), ["22104", "22104", "22104", "22104"]);
  /* Схема «Реле» → кнопка → 22108. */
  assert.deepEqual(flatPlan(post4, "relay").rows.get("p:p1").map(r => r.code), ["22108", "22108", "22108", "22108"]);
  /* Три поста одной группы (N=3) → переключатель, переключатель, инвертор; инвертора в Flat нет. */
  const post3 = [
    { id: "a", number: 1, mechanismIds: [50], keyGroups: ["Зал"], keyCrossNumbers: ["1"] },
    { id: "b", number: 2, mechanismIds: [50], keyGroups: ["Зал"], keyCrossNumbers: ["1"] },
    { id: "c", number: 3, mechanismIds: [50], keyGroups: ["Зал"], keyCrossNumbers: ["1"] }
  ];
  const r3 = flatPlan(post3).plan;
  assert.deepEqual(r3.places.map(p => p.code), ["22104", "22104", null]);
  assert.equal(r3.places[2].missingReason, LG.GAPS.NOT_IN_SERIES);
});

/* ── раскладка по постам ──────────────────────────────────────────────────────────── */

test("классическая схема по числу ПОСТОВ группы: 1 → выключатель, 2 → переключатели, 3 → +инвертор", () => {
  /* Число мест управления — это число ПОСТОВ группы, а не клавиш: клавиши одной рамки — одно
     место. Поэтому группу «на N мест» собираем из N РАЗНЫХ постов по одной клавише в каждом. */
  const posts = [
    { id: "p1", number: 1, mechanismIds: [1], keyGroups: ["Одна"] },
    { id: "p2", number: 2, mechanismIds: [1], keyGroups: ["Две"], keyCrossNumbers: ["2"] },
    { id: "p3", number: 3, mechanismIds: [1], keyGroups: ["Две"], keyCrossNumbers: ["2"] },
    { id: "p4", number: 4, mechanismIds: [1], keyGroups: ["Три"], keyCrossNumbers: ["3"] },
    { id: "p5", number: 5, mechanismIds: [1], keyGroups: ["Три"], keyCrossNumbers: ["3"] },
    { id: "p6", number: 6, mechanismIds: [1], keyGroups: ["Три"], keyCrossNumbers: ["3"] }
  ];
  const { rows } = planOf(posts);
  assert.deepEqual(rows.get("p:p1").map(r => r.code), ["20001.0"]);            /* 1 пост — выключатель */
  assert.deepEqual([rows.get("p:p2")[0].code, rows.get("p:p3")[0].code], ["20005.0", "20005.0"]);
  const three = [rows.get("p:p4")[0].code, rows.get("p:p5")[0].code, rows.get("p:p6")[0].code].sort();
  assert.deepEqual(three, ["20005.0", "20005.0", "20013.0"]);
});

test("места одной группы из РАЗНЫХ постов считаются вместе", () => {
  const posts = [
    { id: "p1", number: 1, mechanismIds: [1], keyGroups: ["Кухня"], keyCrossNumbers: ["1"] },
    { id: "p2", number: 2, mechanismIds: [1], keyGroups: ["кухня"], keyCrossNumbers: ["1"] }
  ];
  const { plan, rows } = planOf(posts);
  assert.equal(plan.groups.length, 1);
  assert.equal(plan.groups[0].placeCount, 2);
  assert.equal(rows.get("p:p1")[0].code, "20005.0");
  assert.equal(rows.get("p:p2")[0].code, "20005.0");
});

test("строки поста отсортированы по позиции клавиши, а не по порядку расчёта", () => {
  const posts = [{ id: "p1", number: 1, mechanismIds: [3, 1, 3, 1], keyGroups: ["", "А", "", "Б"] }];
  const { rows } = planOf(posts);
  assert.deepEqual(rows.get("p:p1").map(r => r.keyIndex), [1, 3]);
});

test("строка несёт причину пробела СЛОВАМИ РАСЧЁТА, а не своим текстом", () => {
  /* Клавиша Plana: механизма её серии в каталоге-заглушке нет → честный пробел NOT_IN_SERIES.
     Текст строки обязан прийти из GAP_TEXTS расчёта, а не из своего словаря интерфейса. */
  const { rows } = planOf([{ id: "p1", number: 1, mechanismIds: [2], keyGroups: ["Кухня"] }]);
  const row = rows.get("p:p1")[0];
  assert.equal(row.missing, true);
  assert.equal(row.missingReason, LG.GAPS.NOT_IN_SERIES);
  assert.equal(row.missingText, LG.GAP_TEXTS[LG.GAPS.NOT_IN_SERIES]);
});

test("адрес поста читается одним правилом и на стороне приложения", () => {
  assert.equal(LP.postKey({ id: "p7", number: 7 }), "p:p7");
  assert.equal(LP.postKey({ number: " 7 " }), "n:7");
  assert.equal(LP.postKey({}), "");
});

/* ── схемы «Реле» и «Звонковые кнопки» ────────────────────────────────────────────── */

test("схема «Реле»: кнопки на местах и реле БЕЗ артикула", () => {
  const posts = [{ id: "p1", number: 1, mechanismIds: [4, 4], keyGroups: ["Холл", "Холл"], keyCrossNumbers: ["1", "1"] }];
  const { plan, rows } = planOf(posts, "relay");
  assert.deepEqual(rows.get("p:p1").map(r => r.code), ["09008.0.250", "09008.0.250"]);
  assert.equal(plan.relayTotal, 1);
  assert.equal(plan.relays[0].articleKnown, false);
  assert.equal(plan.relays[0].article, null);
  assert.ok(plan.gaps.some(g => g.kind === LG.GAPS.RELAY_ARTICLE));
});

test("«Звонковые кнопки»: те же кнопки, что у «Реле», но реле НЕ считаются (реле без реле)", () => {
  const posts = [{ id: "p1", number: 1, mechanismIds: [4, 4], keyGroups: ["Холл", "Холл"], keyCrossNumbers: ["1", "1"] }];
  const relay = planOf(posts, "relay").plan;
  const { plan, rows } = planOf(posts, "bell");
  assert.equal(plan.supported, true);
  assert.deepEqual(rows.get("p:p1").map(r => r.code), ["09008.0.250", "09008.0.250"], "кнопки на местах");
  assert.deepEqual(plan.totals, relay.totals, "итоги по кнопкам совпадают с «Реле»");
  assert.equal(relay.relayTotal, 1, "у «Реле» одно реле…");
  assert.equal(plan.relayTotal, 0, "…у «Звонковых кнопок» — ни одного");
  assert.deepEqual(plan.relays, []);
  assert.ok(!plan.gaps.some(g => g.kind === LG.GAPS.RELAY_ARTICLE), "пробела про артикул реле нет");
  assert.ok(!plan.gaps.some(g => g.kind === LG.GAPS.SCHEME_NOT_READY), "«расчёт недоступен» больше не ставится");
});

/* ── печатный блок ────────────────────────────────────────────────────────────────── */

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const money = n => `${(Number(n) || 0).toFixed(2)} €`;

test("блок печатает группы, подставленные роли и причины пробелов", () => {
  const { plan } = planOf([
    { id: "p1", number: 1, mechanismIds: [1], keyGroups: ["Кухня"], keyCrossNumbers: ["1"] },
    { id: "p2", number: 2, mechanismIds: [1], keyGroups: ["Кухня"], keyCrossNumbers: ["1"] },   /* Кухня из двух постов — переключатели */
    { id: "p3", number: 3, mechanismIds: [2], keyGroups: ["Прихожая"] }   /* Plana — механизма серии нет: пробел */
  ]);
  const html = LP.buildHtml(plan, { esc, money, total: 51.58 });
  assert.ok(html.includes("Кухня"));
  assert.ok(html.includes("Переключатель"));
  assert.ok(html.includes(LG.GAP_TEXTS[LG.GAPS.NOT_IN_SERIES]), "причина пробела — словами расчёта");
  assert.ok(html.includes("Классическая"));
});

test("блок печатает реле числом и честно говорит, что артикула нет", () => {
  const { plan } = planOf([{ id: "p1", number: 1, mechanismIds: [4], keyGroups: ["Холл"] }], "relay");
  const html = LP.buildHtml(plan, { esc, money });
  assert.ok(html.includes("Импульсное реле"));
  assert.ok(html.includes("артикул не определён"));
});

test("ДОКУМЕНТ «Звонковые кнопки»: кнопки есть, строки реле в блоке НЕТ", () => {
  /* Проверка идёт до печатного блока, а не только до чистой функции: у звонковых кнопок в
     «Группах света» стоит кнопка на каждом месте, а секции «Импульсное реле» нет вовсе. */
  const posts = [{ id: "p1", number: 1, mechanismIds: [4, 4], keyGroups: ["Холл", "Холл"] }];
  const { plan } = planOf(posts, "bell");
  const html = LP.buildHtml(plan, { esc, money });
  assert.ok(html.includes("Звонковые кнопки"), "схема названа в шапке блока");
  assert.ok(html.includes("Кнопка"), "кнопки в блоке есть");
  assert.ok(!html.includes("Импульсное реле"), "строки реле в документе нет");
  assert.ok(!/недоступ/i.test(html), "и никакого «расчёт недоступен»");
});

test("проекту без единой группы и без пробелов блок не нужен вовсе", () => {
  const { plan } = planOf([]);
  assert.equal(LP.buildHtml(plan, { esc, money }), "");
  assert.equal(LP.buildHtml(null, { esc, money }), "");
});

test("имя группы из ввода человека экранируется", () => {
  const { plan } = planOf([{ id: "p1", number: 1, mechanismIds: [1], keyGroups: ['<b>Кухня</b>'] }]);
  const html = LP.buildHtml(plan, { esc, money });
  assert.ok(!html.includes("<b>Кухня</b>"));
  assert.ok(html.includes("&lt;b&gt;Кухня&lt;/b&gt;"));
});

/* ---- Размещение шаблона: группа принадлежит ПОСТУ НА ПЛАНЕ, а не заготовке ---------------
   Это самая дорогая ошибка всего узла, и проверяется она сквозь настоящий расчёт: правило
   копирования полей живёт в EPPosts.placementFields, а цена ошибки видна только здесь —
   в ролях механизмов и в их сумме. */
const EPPosts = require("../js/posts.js");

/* Размещение шаблона на плане ровно так, как это делает addPending: служебные поля от
   приложения, состав — от placementFields. */
const place = (template, n) => Array.from({ length: n }, (_, i) =>
  Object.assign({ id: "post" + (i + 1), number: i + 1 }, EPPosts.placementFields(template)));

test("шаблон с заполненной группой, размещённый трижды, НЕ становится одной группой на три места", () => {
  /* Прямой сценарий заказчика: типовой пост копируется по комнатам. Пока размещение копировало
     группу шаблона, три одинаковых поста давали ОДНУ группу с тремя местами управления —
     проходную схему (переключатель + переключатель + инвертор) вместо трёх независимых
     выключателей. Это другая электрика, другой монтаж и другие деньги, и выбирал это не
     пользователь, а копирование поля. */
  const template = { id: "tpl", name: "Выключатель у двери", frameId: 100,
    mechanismIds: [1], keyGroups: ["Кухня"] };
  const posts = place(template, 3);
  assert.deepEqual(posts.map(p => p.keyGroups), [[""], [""], [""]], "группы не приехали из шаблона");

  const { plan } = planOf(posts);
  /* Группа шаблона не приезжает, поэтому каждый пост — БЕЗ имени группы. По новому правилу это не
     пробел, а самостоятельный свет: каждый получает СВОЮ группу-выключатель. Проходной из трёх
     точек внутри разных постов не возникает — ровно то, что защищает этот тест. */
  assert.equal(plan.groups.length, 3, "три ОТДЕЛЬНЫЕ группы-выключателя, а не одна на три места");
  plan.groups.forEach(g => assert.equal(g.placeCount, 1, "у каждой — одно место управления"));
  assert.deepEqual(plan.places.map(p => p.role),
    [LG.ROLES.SWITCH, LG.ROLES.SWITCH, LG.ROLES.SWITCH],
    "каждое место — самостоятельный выключатель, а не проходная");
  assert.equal(plan.totals.switch, 3, "три выключателя");
  assert.equal(plan.totals.changeover, 0, "переключателей не подставлено");
  assert.equal(plan.totals.inverter, 0, "инвертора не подставлено");
});

test("те же три поста с группами, заданными НА ПЛАНЕ по одной, дают три выключателя", () => {
  /* Обратная половина правила: заполнить группы у размещённых постов — это по-прежнему
     работающий сценарий, и три разные группы дают три выключателя (3 × 20.26 €), а не
     проходную схему. Сумма проверяется числом: именно она разъезжалась. */
  const template = { id: "tpl", frameId: 100, mechanismIds: [1], keyGroups: ["Кухня"] };
  const posts = place(template, 3);
  ["Кухня", "Спальня", "Холл"].forEach((g, i) => { posts[i].keyGroups = [g]; });
  const { plan } = planOf(posts);
  assert.equal(plan.groups.length, 3, "три разные группы по одному месту");
  assert.equal(plan.totals.switch, 3);
  assert.equal(plan.totals.changeover, 0);
  assert.equal(plan.places.reduce((s, p) => s + (p.product ? p.product.price : 0), 0), 3 * SWITCH.price);
});

test("одна и та же группа в двух размещённых постах — по-прежнему проходная схема", () => {
  /* Проходную схему заказчик выражает ОСОЗНАННО: вводит то же имя группы во втором посте.
     Правило «не копировать» не должно её ломать. */
  const template = { id: "tpl", frameId: 100, mechanismIds: [1], keyGroups: [] };
  const posts = place(template, 2);
  posts.forEach(p => { p.keyGroups = ["Кухня"]; p.keyCrossNumbers = ["1"]; });
  const { plan } = planOf(posts);
  assert.equal(plan.groups.length, 1);
  assert.equal(plan.groups[0].placeCount, 2);
  assert.equal(plan.totals.changeover, 2, "два переключателя — та самая проходная схема");
});

test("placementFields переносит состав поимённо и не тащит чужие поля шаблона", () => {
  /* Забытое поле теряется молча, лишнее — тащит в пост мусор библиотеки (координаты чужого
     поста, id шаблона как id поста). Проверяем обе стороны. */
  const fields = EPPosts.placementFields({ id: "tpl", name: "Пост", frameId: 100,
    mechanismIds: [1, 2], keyGroups: ["Кухня", "Холл"], socketBoxProductId: 30, x: 5, y: 7, number: 42 });
  assert.deepEqual(Object.keys(fields).sort(),
    ["frameId", "keyGroups", "mechanismIds", "name", "socketBoxProductId", "templateId"]);
  assert.equal(fields.templateId, "tpl", "связь с шаблоном сохраняется");
  assert.deepEqual(fields.mechanismIds, [1, 2]);
  assert.deepEqual(fields.keyGroups, ["", ""], "длина как у mechanismIds, значения пустые");
});

test("шаблон без mechanismIds размещается пустым постом, а не падает", () => {
  const fields = EPPosts.placementFields({ id: "tpl" });
  assert.deepEqual(fields.mechanismIds, []);
  assert.deepEqual(fields.keyGroups, []);
  assert.deepEqual(EPPosts.placementFields(null).mechanismIds, []);
});

test("массив механизмов шаблона не мутируется размещением", () => {
  /* Шаблон живёт в библиотеке и переживает много размещений: общий массив связал бы посты
     между собой — правка одного меняла бы остальные. */
  const template = { id: "tpl", mechanismIds: [1, 2] };
  const fields = EPPosts.placementFields(template);
  fields.mechanismIds.push(3);
  assert.deepEqual(template.mechanismIds, [1, 2]);
});

/* ── подписи расчёта: что увидит человек перед перенумерацией ─────────────────────────

   Перенумерация постов меняет канонический порядок мест, и перед необратимой правкой
   приложение показывает, что именно изменится. Подпись, состоявшая из роли и артикула,
   не замечала перестановку, которая меняет ТОЛЬКО адреса мест, — а «место N из M»
   печатается и в примечании к клавише в листе монтажника, и в блоке групп света. */

/* Два поста, по одной клавише в каждом, обе в группе «Холл». Мест два → обе получают
   переключатель (один и тот же артикул), различаются они ТОЛЬКО адресом «место N из 2».
   number задаёт канонический порядок; порядок входа списка постов при этом один и тот же. */
const hallPosts = (firstNumber, secondNumber) => [
  { id: "pA", number: firstNumber, mechanismIds: [1], keyGroups: ["Холл"], keyCrossNumbers: ["1"] },
  { id: "pB", number: secondNumber, mechanismIds: [1], keyGroups: ["Холл"], keyCrossNumbers: ["1"] }
];

test("перенумерация, меняющая ТОЛЬКО адреса мест, видна в planSignature", () => {
  const before = planOf(hallPosts(2, 1)).plan;
  const after = planOf(hallPosts(1, 2)).plan;
  /* механизмы не изменились — ни роль, ни артикул */
  assert.deepEqual(before.places.map(p => p.code), after.places.map(p => p.code));
  assert.equal(LP.kitSignature(before), LP.kitSignature(after), "по ролям и артикулам не отличить");
  /* а адреса поменялись местами — документы будут другие */
  assert.deepEqual(before.places.map(p => p.placeNo), [2, 1]);
  assert.deepEqual(after.places.map(p => p.placeNo), [1, 2]);
  assert.notEqual(LP.planSignature(before), LP.planSignature(after),
    "подпись обязана заметить перестановку адресов — иначе перенумерация пройдёт без вопроса");
});

test("расчёт не изменился — обе подписи совпадают, лишнего вопроса не будет", () => {
  const a = planOf(hallPosts(1, 2)).plan, b = planOf(hallPosts(1, 2)).plan;
  assert.equal(LP.planSignature(a), LP.planSignature(b));
  assert.equal(LP.kitSignature(a), LP.kitSignature(b));
});

test("подписи не падают на пустом и битом расчёте", () => {
  assert.equal(LP.planSignature(null), "[]");
  assert.equal(LP.kitSignature({}), "[]");
});

/* ── НАСТОЯЩИЙ каталог VIMAR: точное совпадение серии главнее семейного (решение владельца 18.10) ──
   Денежный край К2: на запросе «Eikon» (общее семейство) переключатель совместим и с 20005.0 (серия
   «Eikon», ТОЧНО), и с 22104 (серия «Eikon Flat/Tondo», через базу семейства). Без приоритета точного
   подбор ложно-неоднозначен и пост-переключатель теряет механизм (пара проходных: 131.62 € вместо
   157.41 €). Грузим каталог как приложение (vm), чтобы правило проверялось на реальных сериях, а не
   на фикстуре. */
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
function catalogMechanisms() {
  const JS = path.join(__dirname, "..", "js");
  const win = {};
  const ctx = vm.createContext({ window: win, structuredClone });
  for (const f of ["catalog-vimar.js", "catalog-vimar-attrs.js", "data.js"]) {
    vm.runInContext(fs.readFileSync(path.join(JS, f), "utf8"), ctx, { filename: f });
  }
  return win.EP_DATA.products.filter(x => x.kind === "mechanism");
}

test("каталог: Eikon changeover → 20005.0 (точная серия), Flat changeover → 22104 (точная подсерия)", () => {
  const mechs = catalogMechanisms();
  const eikon = LP.resolveMechanism({ role: "changeover", series: ["Eikon"] }, mechs);
  assert.equal(eikon.ambiguous, false, "«Eikon» changeover не должен быть неоднозначным — точная серия 20005.0 главнее семейной 22104");
  assert.equal(eikon.product && eikon.product.code, "20005.0");
  const flat = LP.resolveMechanism({ role: "changeover", series: ["Eikon Flat"] }, mechs);
  assert.equal(flat.ambiguous, false);
  assert.equal(flat.product && flat.product.code, "22104", "для подсерии Flat точный 22104 выигрывает у семейного 20005.0 (К1 сохранён)");
  /* выключатель серии «Eikon» — своя точная серия 20001.0 */
  const sw = LP.resolveMechanism({ role: "switch", series: ["Eikon"] }, mechs);
  assert.equal(sw.product && sw.product.code, "20001.0");
});

/* ── НАСТОЯЩИЙ каталог: ВЫДЕЛЕННАЯ серия Eikon Flat игнорирует общий механизм семейства (К1, 17.10) ──
   Эталон — поведение до шага 3 (коммит 732ae3a) на тех же ролях: switch=22104 (подмена на переключатель),
   changeover=22104, button=22108, inverter=null (своего нет, заменять нечем — честный пробел). Шаг 3
   ввёл family-правило, и общий «Eikon» 20001.0/20013.0 начал цепляться к Flat через базу, подменяя
   22104 и оживляя инвертор, которого в серии нет. Выделенная серия (есть в SERIES_ROLE_FALLBACK)
   принимает ТОЛЬКО точное совпадение серии — поэтому результат снова совпадает с эталоном. */
test("каталог: Eikon Flat берёт свои 22104/22108, общий Eikon не подставляется (switch→22104, inverter→null)", () => {
  const mechs = catalogMechanisms();
  const r = role => { const x = LP.resolveMechanism({ role, series: ["Eikon Flat"] }, mechs); return x.product ? x.product.code : null; };
  assert.equal(r("switch"), "22104", "Flat switch → 22104 (подмена роли), а НЕ общий 20001.0; мутация «fallback только при пустом списке» вернула бы 20001.0");
  assert.equal(r("changeover"), "22104");
  assert.equal(r("button"), "22108");
  assert.equal(r("inverter"), null, "инвертора в Flat нет; общий 20013.0 через семейство подставляться НЕ должен — честный пробел");
  /* Обычная подсерия Eikon Evo продолжает брать общий механизм семейства (своих у неё нет). */
  const evo = role => { const x = LP.resolveMechanism({ role, series: ["Eikon Evo"] }, mechs); return x.product ? x.product.code : null; };
  assert.equal(evo("switch"), "20001.0");
  assert.equal(evo("changeover"), "20005.0");
  assert.equal(evo("inverter"), "20013.0");
});

/* ── НАСТОЯЩИЙ каталог: Eikon Tondo (шаг 5 К2) — та же выделенная логика, что Flat ──
   Под клавишу Tondo 22761.RN садятся осевые 22104 (выключатель/проходной) и 22108 (кнопка), которые
   несут обе серии «Eikon Flat, Eikon Tondo»; инвертора в серии нет — честный пробел. Общий «Eikon»
   (20001.0/20013.0) к Tondo цепляться не должен, как и к Flat. Клавиша 22761.RN (электромеханическая)
   опознаётся клавишей, а 22751.RN (KNX/автоматика) — НЕ клавиша и механизм не получает. */
function catalogProducts() {
  const JS = path.join(__dirname, "..", "js");
  const win = {};
  const ctx = vm.createContext({ window: win, structuredClone });
  for (const f of ["catalog-vimar.js", "catalog-vimar-attrs.js", "data.js"]) {
    vm.runInContext(fs.readFileSync(path.join(JS, f), "utf8"), ctx, { filename: f });
  }
  return win.EP_DATA.products;
}
/* Вид места управления — та же формула, что в app.js (controlPlaceKind): key → своё место с
   подбором голого механизма; не-клавиша без роли управления → null (места нет, механизм не ищется). */
const placeKind = item => !item ? null : item.partRole === "key" ? "key"
  : (!item.partRole && ["switch", "changeover", "inverter", "button"].includes(item.controlRole) ? "integrated" : null);

test("каталог: Eikon Tondo берёт свои 22104/22108 (switch→22104, inverter→null), Flat не затронут", () => {
  const mechs = catalogMechanisms();
  const t = role => { const x = LP.resolveMechanism({ role, series: ["Eikon Tondo"] }, mechs); return x.product ? x.product.code : null; };
  assert.equal(t("switch"), "22104", "Tondo switch → 22104 (подмена роли); мутация «убрать Tondo из выделенных» дала бы общий 20001.0");
  assert.equal(t("changeover"), "22104");
  assert.equal(t("button"), "22108");
  assert.equal(t("inverter"), null, "инвертора в Tondo нет; общий 20013.0 через семейство подставляться НЕ должен");
  /* Flat остаётся прежним (не задет добавлением Tondo). */
  const f = role => { const x = LP.resolveMechanism({ role, series: ["Eikon Flat"] }, mechs); return x.product ? x.product.code : null; };
  assert.deepEqual([f("switch"), f("changeover"), f("button"), f("inverter")], ["22104", "22104", "22108", null]);
});

test("каталог: клавиша Tondo 22761.RN опознаётся клавишей; KNX 22751.RN — не клавиша, механизм не подбирается", () => {
  const P = catalogProducts();
  const byCode = c => P.find(p => p.code === c);
  assert.equal(byCode("22761.RN.01").partRole, "key", "электромеханическая круглая клавиша → key");
  assert.equal(placeKind(byCode("22761.RN.01")), "key", "22761.RN — место управления, механизм (22104/22108) ему подбирается");
  /* KNX-клавиша: механизм не получает (KNX в программе не считаем). */
  assert.notEqual(byCode("22751.RN.01").partRole, "key", "KNX-клавиша клавишей НЕ считается");
  assert.equal(placeKind(byCode("22751.RN.01")), null, "22751.RN — не место управления, механизм не ищется");
});

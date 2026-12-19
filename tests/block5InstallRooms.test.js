/* Блок 5.1: Лист монтажника по комнатам — общий план + секции по помещениям
   (фрагмент плана комнаты с соседним контекстом + счётчик постов + карточки). */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const stand = require("./helpers/appStand.js");

const EPPlanLabels = require("../js/planLabels.js");
const EPInstallPlan = require("../js/installPlan.js");
const EPInstallRoomPlan = require("../js/installRoomPlan.js");
const EPInstallSheet = require("../js/installSheet.js");
const EPInstallSheetOptions = require("../js/installSheetOptions.js");
const EPInstallSheetWindow = require("../js/installSheetWindow.js");

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));

function makeCard(number, room, roomId) {
  return {
    number,
    room: room || "",
    roomId: roomId != null ? roomId : null,
    standardLabel: "Немецкий",
    frameName: "Накладка 2M",
    frameCode: "30642.00",
    color: "Белая",
    height: "900",
    purpose: "Свет",
    modules: [{ label: "1", name: "Клавиша", code: "31000.B", note: "" }],
    moduleGroups: null,
    fittings: [],
    assembledImageHtml: "",
    assembledLargeHtml: "",
    explodedViewHtml: "",
    german: null,
    priceText: "100,00 €"
  };
}

test("5.1: pluralPosts склоняет счётчик постов по-русски", () => {
  assert.equal(EPInstallRoomPlan.pluralPosts(1), "1 пост");
  assert.equal(EPInstallRoomPlan.pluralPosts(2), "2 поста");
  assert.equal(EPInstallRoomPlan.pluralPosts(4), "4 поста");
  assert.equal(EPInstallRoomPlan.pluralPosts(5), "5 постов");
  assert.equal(EPInstallRoomPlan.pluralPosts(11), "11 постов");
  assert.equal(EPInstallRoomPlan.pluralPosts(14), "14 постов");
  assert.equal(EPInstallRoomPlan.pluralPosts(21), "21 пост");
  assert.equal(EPInstallRoomPlan.pluralPosts(23), "23 поста");
});

test("5.1: roomCropRect даёт контекстный запас вокруг комнаты и расширяет маленькую комнату до minSpan", () => {
  const spec = {
    canvasW: 1000, canvasH: 800,
    rooms: [
      { id: "r1", name: "Гостиная", polygon: [{ x: 100, y: 100 }, { x: 500, y: 100 }, { x: 500, y: 400 }, { x: 100, y: 400 }], x: 300, y: 250 },
      { id: "r2", name: "Кладовая", polygon: [{ x: 850, y: 650 }, { x: 900, y: 650 }, { x: 900, y: 700 }, { x: 850, y: 700 }], x: 875, y: 675 }
    ],
    posts: [
      { number: 1, x: 100, y: 250, roomId: "r1", groups: [] }, // прямо на стене гостиной
      { number: 2, x: 860, y: 675, roomId: "r2", groups: [] }
    ]
  };
  const plan = EPPlanLabels.layout(spec);
  assert.ok(plan);
  assert.equal(plan.rooms[0].id, "r1");
  assert.equal(plan.badges[0].roomId, "r1");

  const r1 = plan.rooms[0];
  const rect1 = EPInstallRoomPlan.roomCropRect(plan, r1, [plan.badges[0]]);
  assert.ok(rect1);
  // Контур r1 и его пост строго внутри вырезанного окна с запасом на соседние стены
  r1.polygon.forEach(pt => {
    assert.ok(pt.left >= rect1[0] && pt.left <= rect1[2], "вершина по X внутри кадра");
    assert.ok(pt.top >= rect1[1] && pt.top <= rect1[3], "вершина по Y внутри кадра");
  });
  assert.ok(rect1[2] - rect1[0] < 95, "кадр гостиной обрезан, а не весь план целиком");

  // Маленькая кладовая расширяется минимум до 24% и остаётся в пределах [0, 100]
  const r2 = plan.rooms[1];
  const rect2 = EPInstallRoomPlan.roomCropRect(plan, r2, [plan.badges[1]]);
  assert.ok(rect2[2] - rect2[0] >= 23.9, "ширина кадра не меньше minSpan");
  assert.ok(rect2[3] - rect2[1] >= 23.9, "высота кадра не меньше minSpan");
  assert.ok(rect2[0] >= 0 && rect2[1] >= 0 && rect2[2] <= 100 && rect2[3] <= 100);
});

test("5.1: buildFloor строит общий план + секции по комнатам, не теряет посты на стенах и пропускает пустые комнаты", () => {
  const spec = {
    canvasW: 1000, canvasH: 800,
    rooms: [
      { id: "r1", name: "Кухня", polygon: [{ x: 50, y: 50 }, { x: 450, y: 50 }, { x: 450, y: 350 }, { x: 50, y: 350 }], x: 250, y: 200 },
      { id: "r_empty", name: "Балкон", polygon: [{ x: 50, y: 400 }, { x: 250, y: 400 }, { x: 250, y: 700 }, { x: 50, y: 700 }], x: 150, y: 550 },
      { id: "r2", name: "Спальня (без контура)", x: 750, y: 600 }
    ],
    posts: [
      { number: 1, x: 50, y: 200, roomId: "r1", groups: [] },
      { number: 2, x: 450, y: 200, roomId: "r1", groups: [] },
      { number: 3, x: 780, y: 620, roomId: "r2", groups: [] },
      { number: 4, x: 600, y: 120, roomId: null, groups: [] }
    ]
  };
  const groups = [
    { room: { id: "r1", name: "Кухня" }, posts: [makeCard(1, "Кухня", "r1"), makeCard(2, "Кухня", "r1")] },
    { room: { id: "r_empty", name: "Балкон" }, posts: [] },
    { room: { id: "r2", name: "Спальня (без контура)" }, posts: [makeCard(3, "Спальня (без контура)", "r2")] },
    { room: null, posts: [makeCard(4, "", null)] }
  ];

  const built = EPInstallRoomPlan.buildFloor({
    spec,
    groups,
    floorName: "",
    includePlan: true,
    renderer: EPPlanLabels,
    cropper: EPInstallPlan,
    deps: { esc }
  });

  assert.match(built.overviewHtml, /Общий план/);
  assert.match(built.overviewHtml, /по помещениям \(3\)/);
  assert.equal(built.sections.length, 3, "пустая комната пропущена, «Без помещения» добавлена");

  const [sKitchen, sBed, sRest] = built.sections;
  assert.equal(sKitchen.title, "Кухня");
  assert.equal(sKitchen.postCount, 2);
  assert.equal(sKitchen.postCountText, "2 поста");
  assert.ok(sKitchen.planHtml.includes(">1</div>"), "пост №1 на стене кухни есть на фрагменте");
  assert.ok(sKitchen.planHtml.includes(">2</div>"), "пост №2 на стене кухни есть на фрагменте");
  assert.ok(!sKitchen.planHtml.includes("<h2"), "фрагмент комнаты не дублирует заголовок h2");

  assert.equal(sBed.title, "Спальня (без контура)");
  assert.equal(sBed.postCountText, "1 пост");
  assert.ok(sBed.planHtml.includes(">3</div>"), "текстовая комната без полигона тоже получила фрагмент с постом №3");

  assert.equal(sRest.title, "Без помещения");
  assert.equal(sRest.postCountText, "1 пост");
  assert.ok(sRest.planHtml.includes(">4</div>"), "пост без помещения получил свой фрагмент");
});

test("5.1: buildFloor работает при worldAngle=90 и на многоэтажном проекте с одноимёнными комнатами", () => {
  const specF1 = {
    canvasW: 1000, canvasH: 600, worldAngle: 90, floorName: "Этаж 1",
    rooms: [{ id: "f1_r1", name: "Спальня", polygon: [{ x: 100, y: 100 }, { x: 400, y: 100 }, { x: 400, y: 300 }, { x: 100, y: 300 }], x: 250, y: 200 }],
    posts: [{ number: 1, x: 200, y: 200, roomId: "f1_r1", groups: [] }]
  };
  const specF2 = {
    canvasW: 1000, canvasH: 600, worldAngle: 90, floorName: "Этаж 2",
    rooms: [{ id: "f2_r1", name: "Спальня", polygon: [{ x: 600, y: 300 }, { x: 900, y: 300 }, { x: 900, y: 500 }, { x: 600, y: 500 }], x: 750, y: 400 }],
    posts: [{ number: 11, x: 750, y: 400, roomId: "f2_r1", groups: [] }]
  };
  const b1 = EPInstallRoomPlan.buildFloor({
    spec: specF1, groups: [{ room: { id: "f1_r1", name: "Спальня" }, posts: [makeCard(1, "Спальня", "f1_r1")] }],
    floorName: "Этаж 1", includePlan: true, renderer: EPPlanLabels, cropper: EPInstallPlan, deps: { esc }
  });
  const b2 = EPInstallRoomPlan.buildFloor({
    spec: specF2, groups: [{ room: { id: "f2_r1", name: "Спальня" }, posts: [makeCard(11, "Спальня", "f2_r1")] }],
    floorName: "Этаж 2", includePlan: true, renderer: EPPlanLabels, cropper: EPInstallPlan, deps: { esc }
  });
  assert.match(b1.overviewHtml, /Этаж 1 — Общий план/);
  assert.match(b2.overviewHtml, /Этаж 2 — Общий план/);
  assert.equal(b1.sections[0].title, "Этаж 1 · Спальня");
  assert.equal(b2.sections[0].title, "Этаж 2 · Спальня");
  assert.ok(b1.sections[0].planHtml.includes(">1</div>"));
  assert.ok(b2.sections[0].planHtml.includes(">11</div>"));
});

test("5.1: EPInstallSheet.buildHtml рендерит roomSections, экранирует XSS и скрывает планы при opt.plan=false", () => {
  const sections = [
    { title: "Кухня <script>x</script>", roomName: "Кухня", postCount: 1, postCountText: "1 пост",
      planHtml: '<section class="mock-room-plan">ROOM-PLAN-1</section>', posts: [makeCard(1, "Кухня", "r1")] }
  ];
  const htmlOn = EPInstallSheet.buildHtml({
    posts: [makeCard(1, "Кухня", "r1")],
    roomSections: sections,
    planBlockHtml: '<section class="mock-overview">OVERVIEW</section>',
    options: EPInstallSheetOptions.preset("builder")
  }, { esc });

  assert.ok(htmlOn.includes("OVERVIEW"));
  assert.ok(htmlOn.includes("room-group room-page"));
  assert.ok(htmlOn.includes("ROOM-PLAN-1"));
  assert.ok(htmlOn.includes("1 пост"));
  assert.ok(!htmlOn.includes("<script>x</script>"), "имя комнаты экранировано");
  assert.ok(htmlOn.includes("&lt;script&gt;x&lt;/script&gt;"));

  const optNoPlan = Object.assign({}, EPInstallSheetOptions.preset("builder"), { plan: false });
  const htmlOff = EPInstallSheet.buildHtml({
    posts: [makeCard(1, "Кухня", "r1")],
    roomSections: sections,
    planBlockHtml: '<section class="mock-overview">OVERVIEW</section>',
    options: optNoPlan
  }, { esc });
  assert.ok(!htmlOff.includes("OVERVIEW"), "при plan=false общий план скрыт");
  assert.ok(!htmlOff.includes("ROOM-PLAN-1"), "при plan=false комнатный план скрыт");
  assert.ok(htmlOff.includes("Пост № 1"), "карточка поста осталась");
});

test("5.1: EPInstallSheetWindow передаёт 'rooms' строкой (не NaN) и запоминает выбор в EPPrefs", () => {
  const makeNode = (extra) => Object.assign({
    value: "", hidden: false, disabled: false, checked: false, innerHTML: "", dataset: {},
    classList: { s: new Set(), add(c) { this.s.add(c); }, remove(c) { this.s.delete(c); }, contains(c) { return this.s.has(c); }, toggle(c, v) { v ? this.s.add(c) : this.s.delete(c); } },
    focus() {}, querySelector() { return null; }, querySelectorAll() { return []; }
  }, extra);
  const nodes = {
    installSheetWindowModal: makeNode(),
    installSheetWindowClose: makeNode(),
    installSheetWindowOpen: makeNode(),
    installSheetOptionsFields: makeNode(),
    installSheetCustomPresets: makeNode(),
    installSheetPlanLayout: makeNode({ value: "0" }),
    installSheetPlanLayoutField: makeNode(),
    installSheetSymbols: makeNode({ value: "numbers" }),
    installSheetPlanHint: makeNode(),
    installSheetFloorsSection: makeNode({ hidden: true }),
    installSheetFloorsList: makeNode()
  };
  const prefsMap = {};
  const prefs = {
    get(k, d) { return k in prefsMap ? prefsMap[k] : d; },
    set(k, v) { prefsMap[k] = v; }
  };
  global.document = { querySelectorAll: () => [] };
  let opts = EPInstallSheetOptions.preset("builder");
  const win = EPInstallSheetWindow.create({
    $: id => nodes[id], esc, EPPrefs: prefs, EPInstallSheetOptions,
    readOptions: () => opts, writeOptions: o => { opts = o; }
  });

  let got = null;
  win.open({ target: "project", print: (frag, sym) => { got = [frag, sym]; } });
  nodes.installSheetPlanLayout.value = "rooms";
  nodes.installSheetSymbols.value = "plan";
  nodes.installSheetWindowOpen.onclick();

  assert.deepEqual(got, ["rooms", "plan"], "режим 'rooms' передаётся строкой, а не NaN");
  assert.equal(prefsMap.installSheetPlanLayout, "rooms", "выбор сохранён в EPPrefs");
  assert.equal(prefsMap.installSheetSymbols, "plan", "режим обозначений сохранён в EPPrefs");

  // При повторном открытии восстановлен сохранённый выбор
  nodes.installSheetPlanLayout.value = "0";
  win.open({ target: "project", print: () => {} });
  assert.equal(nodes.installSheetPlanLayout.value, "rooms", "повторное открытие восстановило 'rooms'");
});

test("5.1: интеграция installSheetForProject('rooms') строит общий план и секции по комнатам", () => {
  let written = "";
  const rooms = [
    { id: "r1", name: "Кухня", polygon: [{ x: 0, y: 0 }, { x: 400, y: 0 }, { x: 400, y: 300 }, { x: 0, y: 300 }] },
    { id: "r2", name: "Спальня", polygon: [{ x: 500, y: 0 }, { x: 900, y: 0 }, { x: 900, y: 300 }, { x: 500, y: 300 }] }
  ];
  const posts = [
    { id: "p1", number: 1, roomId: "r1", x: 100, y: 150 },
    { id: "p2", number: 2, roomId: "r1", x: 300, y: 150 },
    { id: "p3", number: 3, roomId: "r2", x: 700, y: 150 }
  ];
  const ctx = {
    Object, Array, Number, String, RegExp, JSON, Map, Set, Infinity,
    window: { open: () => ({ document: { write: s => { written += s; }, close() {} } }) },
    state: { posts, rooms },
    toast: () => {},
    projectLighting: () => null,
    installSheetOptions: () => EPInstallSheetOptions.preset("builder"),
    buildPostSheet: (p) => makeCard(p.number, rooms.find(r => r.id === p.roomId)?.name || "", p.roomId),
    lightingHtml: () => "",
    planLabelsSpec: () => ({
      canvasW: 900, canvasH: 300,
      rooms: rooms.map(r => ({ id: r.id, name: r.name, polygon: r.polygon, x: r.polygon[0].x + 150, y: 150 })),
      posts: posts.map(p => ({ number: p.number, x: p.x, y: p.y, roomId: p.roomId, groups: [] }))
    }),
    EPPlanLabels, EPInstallPlan, EPInstallRoomPlan,
    supplierSpecHtml: () => "",
    docHeader: () => ({ project: "Тест 5.1", developer: "Дев", date: "19.12.2026" }),
    companyLogo: () => "", esc,
    EPInstallSheet, EPInstallSheetOptions, EP_DATA: { settings: {} }
  };
  stand.run(["postsByRooms", "openInstallSheet", "installSheetForProject"], ctx)("rooms", "numbers");

  assert.match(written, /Общий план/, "есть общий план");
  assert.match(written, /class="room-group room-page"/, "секции комнат с разрывом страницы");
  assert.match(written, /Кухня <span class="room-post-count">2 поста<\/span>/, "заголовок и счётчик Кухни");
  assert.match(written, /Спальня <span class="room-post-count">1 пост<\/span>/, "заголовок и счётчик Спальни");
  assert.equal((written.match(/class="room-plan"/g) || []).length, 2, "два отдельных фрагмента комнат");
});

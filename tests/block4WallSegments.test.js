"use strict";
/* Блок 4.4: тип стены для отдельных участков контура комнаты (room.edgeWalls) и отдельных стен
   (wall.wallType — инструмент «Стены» W). Проверяем чистую геометрию, сдвиги при правке вершин,
   перенос по геометрии, изоляцию этажей, подавление ложного warnWallMismatch на ГКЛ-ребре и
   реальную смену монтажной коробки и цены в каталоге VIMAR. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const EPWallSegments = require("../js/wallSegments.js");
const EPRoomWalls = require("../js/roomWalls.js");
const EPPosts = require("../js/posts.js");
const EPPostFit = require("../js/postfit.js");
const EPCatalog = require("../js/catalog.js");

function loadRealCatalog() {
  const win = {};
  const ctx = { window: win };
  vm.createContext(ctx);
  for (const f of ["catalog-vimar.js", "catalog-vimar-attrs.js", "catalog-vimar-openings.js", "catalog-vimar-faces.js", "catalog-vimar-discontinued.js", "data.js"]) {
    vm.runInContext(fs.readFileSync(path.join(__dirname, "..", "js", f), "utf8"), ctx);
  }
  return win.EP_DATA.products;
}

const RECT = [{ x: 0, y: 0 }, { x: 200, y: 0 }, { x: 200, y: 160 }, { x: 0, y: 160 }];

test("EPWallSegments: setEdgeWall / cycleEdgeWall / normalizeEdgeWalls без мусора", () => {
  const room = { id: "r1", polygon: RECT.slice() };
  assert.equal(EPWallSegments.getEdgeWall(room, 1), null);
  assert.equal(EPWallSegments.cycleEdgeWall(null), "hollow");
  assert.equal(EPWallSegments.cycleEdgeWall("hollow"), "solid");
  assert.equal(EPWallSegments.cycleEdgeWall("solid"), null);

  EPWallSegments.setEdgeWall(room, 1, "hollow");
  assert.deepEqual(room.edgeWalls, { 1: "hollow" });
  assert.equal(EPWallSegments.getEdgeWall(room, 1), "hollow");

  EPWallSegments.setEdgeWall(room, 1, null);
  assert.equal("edgeWalls" in room, false, "пустой edgeWalls удаляется с комнаты");

  const clean = EPWallSegments.normalizeEdgeWalls({ 0: "hollow", 2: "bad", 9: "solid", "-1": "hollow", foo: "solid" }, 4);
  assert.deepEqual(clean, { 0: "hollow" });
});

test("EPWallSegments: сдвиг edgeWalls при добавлении и удалении вершин полигона", () => {
  // Вставка вершины на ребро 1 (ГКЛ): делится на 1 и 2 (оба ГКЛ), старое ребро 3 (Бетон) -> 4
  const afterIns = EPWallSegments.shiftEdgeWallsOnInsert({ 1: "hollow", 3: "solid" }, 1, 4);
  assert.deepEqual(afterIns, { 1: "hollow", 2: "hollow", 4: "solid" });

  // Удаление вершины 2 между двумя ГКЛ-рёбрами (1 и 2) -> объединённое ребро 1 остаётся ГКЛ, 4 -> 3
  const afterDelSame = EPWallSegments.shiftEdgeWallsOnDelete(afterIns, 2, 5);
  assert.deepEqual(afterDelSame, { 1: "hollow", 3: "solid" });

  // Удаление вершины 1 между обычным (0: null) и ГКЛ (1: hollow) -> объединённое теряет отметку
  const afterDelDiff = EPWallSegments.shiftEdgeWallsOnDelete({ 1: "hollow", 3: "solid" }, 1, 4);
  assert.deepEqual(afterDelDiff, { 2: "solid" });
});

test("EPWallSegments: remapEdgeWallsByGeometry переносит отметки при другой нумерации вершин", () => {
  // Тот же прямоугольник, но вершины сдвинуты циклически на 2 и с погрешностью 2px
  const rotated = [{ x: 201, y: 160 }, { x: 0, y: 161 }, { x: 0, y: 0 }, { x: 200, y: 1 }];
  // В исходном RECT ребро 1 — правая стена (200,0)-(200,160). В rotated это ребро 3: (200,1)-(201,160)!
  const remapped = EPWallSegments.remapEdgeWallsByGeometry(RECT, { 1: "hollow", 2: "solid" }, rotated, 12);
  assert.deepEqual(remapped, { 3: "hollow", 0: "solid" });
});

test("EPWallSegments: detectSegmentWall находит ГКЛ-ребро, отдельную стену и изолирует этажи", () => {
  const room = { id: "r1", floorId: "f1", polygon: RECT, edgeWalls: { 1: "hollow" } };
  const wallF1 = { id: "w1", floorId: "f1", a: { x: 50, y: 80 }, b: { x: 150, y: 80 }, wallType: "solid" };
  const wallF2 = { id: "w2", floorId: "f2", a: { x: 50, y: 80 }, b: { x: 150, y: 80 }, wallType: "hollow" };

  // Рядом с правым ГКЛ-ребром комнаты (x=190, y=120 -> dist 10 <= 36)
  const nearEdge = EPWallSegments.detectSegmentWall({ x: 190, y: 120 }, room, [wallF1, wallF2]);
  assert.equal(nearEdge.wallType, "hollow");
  assert.equal(nearEdge.source, "edge");
  assert.equal(nearEdge.edgeIndex, 1);

  // Вдали от размеченных стен (x=20, y=20 -> левое и верхнее не размечены, до w1 и ребра 1 > 36)
  const far = EPWallSegments.detectSegmentWall({ x: 20, y: 20 }, room, [wallF1, wallF2]);
  assert.equal(far, null);

  // Рядом со стеной на этаже f1 (берёт wallF1 = solid, игнорирует wallF2 с другого этажа!)
  const onF1 = EPWallSegments.detectSegmentWall({ x: 100, y: 85 }, room, [wallF1, wallF2], { floorId: "f1" });
  assert.equal(onF1.wallType, "solid");
  assert.equal(onF1.wallId, "w1");

  // То же место на этаже f2 -> wallF2 (hollow)
  const onF2 = EPWallSegments.detectSegmentWall({ x: 100, y: 85 }, null, [wallF1, wallF2], { floorId: "f2" });
  assert.equal(onF2.wallType, "hollow");
  assert.equal(onF2.wallId, "w2");
});

test("EPWallSegments: postsNearSegment находит только посты другого типа рядом с отрезком (с учётом центра +12)", () => {
  const posts = [
    { id: "p1", number: 1, roomId: "r1", x: 178, y: 70, wallType: "solid" },  // центр (190,82) -> 10px от ребра x=200
    { id: "p2", number: 2, roomId: "r1", x: 178, y: 90, wallType: "hollow" }, // уже hollow -> пропускаем
    { id: "p3", number: 3, roomId: "r1", x: 50, y: 70, wallType: "solid" },   // далеко (138px) -> пропускаем
    { id: "p4", number: 4, roomId: "r2", x: 178, y: 70, wallType: "solid" }   // другая комната -> пропускаем
  ];
  const near = EPWallSegments.postsNearSegment(posts, { x: 200, y: 0 }, { x: 200, y: 160 }, {
    roomId: "r1", targetWall: "hollow"
  });
  assert.deepEqual(near.map(p => p.id), ["p1"]);
});

test("EPRoomWalls.warnWallMismatch: пост ГКЛ у ГКЛ-ребра бетонной комнаты не даёт ложного предупреждения", () => {
  const shown = [];
  const notices = { show: (kind, text, prune, action) => shown.push({ kind, text, action }) };
  const room = { id: "r1", name: "Гостиная", wallKinds: ["solid"], polygon: RECT, edgeWalls: { 1: "hollow" } };
  const postAtGkl = { id: "p1", number: 1, roomId: "r1", x: 180, y: 70, wallType: "hollow" }; // центр (192, 82) у ребра 1
  const postAtSolid = { id: "p2", number: 2, roomId: "r1", x: 10, y: 70, wallType: "hollow" }; // центр (22, 82) далеко от ГКЛ
  const state = { rooms: [room], posts: [postAtGkl, postAtSolid], walls: [], autoWalls: [] };

  // Подставляем EPWallSegments в глобал на время проверки (как в браузере)
  const prev = global.EPWallSegments;
  global.EPWallSegments = EPWallSegments;
  try {
    const { warnWallMismatch } = EPRoomWalls.attach({
      state, notices, EPPosts, renderAll: () => {}, renderSummary: () => {}, renderProperties: () => {}, persistProject: () => {}
    });
    warnWallMismatch([postAtGkl]);
    assert.equal(shown.length, 0, "пост ГКЛ на отмеченном ГКЛ-участке бетонной комнаты — без ложного предупреждения");

    warnWallMismatch([postAtSolid]);
    assert.equal(shown.length, 1, "пост ГКЛ вдали от ГКЛ-участка в бетонной комнате — предупреждение сохраняется");
    assert.match(shown[0].text, /№ 2/);
  } finally {
    if (prev === undefined) delete global.EPWallSegments; else global.EPWallSegments = prev;
  }
});

test("Денежная проверка на реальном каталоге VIMAR: автоподхват ГКЛ-участка меняет монтажную коробку и цену", () => {
  const products = loadRealCatalog();
  const byCode = c => products.find(p => p.code === c);
  const frame = byCode("30642.00");
  const mech = byCode("30208.B");
  assert.ok(frame && mech);

  const boxes = products.filter(p => p.kind === "socket_box" && p.active);
  const supports = products.filter(p => p.kind === "support" && p.active);
  const byId = id => products.find(p => Number(p.id) === Number(id));
  const compDeps = {
    product: byId,
    frameProduct: byId,
    socketBoxes: boxes,
    supports,
    mechanismSpan: EPCatalog.mechanismSpan,
    frameSlotCount: EPCatalog.frameSlotCount,
    productSeries: EPCatalog.productSeries
  };

  const room = { id: "r1", polygon: RECT, edgeWalls: { 1: "hollow" } };
  const post = { id: "p1", number: 1, roomId: "r1", x: 180, y: 70, frameId: frame.id, mechanismIds: [mech.id], wallType: "solid" };

  // До автоподхвата — бетонная коробка
  const beforeBox = EPPostFit.selectBox({ boxes, frame, capacity: 2, wantedWall: post.wallType });
  assert.ok(beforeBox, "бетонная коробка найдена");

  // Автоподхват по ГКЛ-ребру комнаты
  const hit = EPWallSegments.detectSegmentWall({ x: post.x + 12, y: post.y + 12 }, room, []);
  assert.equal(hit && hit.wallType, "hollow");
  post.wallType = hit.wallType;

  const afterBox = EPPostFit.selectBox({ boxes, frame, capacity: 2, wantedWall: post.wallType });
  assert.ok(afterBox, "ГКЛ-коробка найдена");
  assert.notEqual(afterBox.code, beforeBox.code, "артикул монтажной коробки реально сменился с бетона на ГКЛ");
  assert.notEqual(afterBox.price, beforeBox.price, "цена монтажной коробки реально изменилась (мутация wallType ломает это)");
});

test("EPWallSegments UI HTML: экранирование и корректный выбор сторон/кнопок", () => {
  const room = { id: "r1", name: "Комната", polygon: RECT, edgeWalls: { 0: "hollow" } };
  const html = EPWallSegments.roomEdgesFieldHtml(room, s => String(s).replace(/</g, "&lt;"));
  assert.match(html, /Отдельные стены контура \(1 отм\.\)/);
  assert.match(html, /Сторона 1 \(верхняя\)/);
  assert.match(html, /value="hollow" selected/);

  const wHtml = EPWallSegments.wallSegmentTypeHtml({ id: "w1", wallType: "hollow" });
  assert.match(wHtml, /data-wall-seg="hollow"[^>]*>ГКЛ/);
  assert.match(wHtml, /aria-checked="true" class="wall-type-option active" data-wall-seg="hollow"/);
});

test("Перевод по участку проверяет текущую стену, комнату и положение каждого поста", () => {
  const stand = require("./helpers/appStand.js");
  const room = { id:"r", floorId:"f", polygon:[{x:0,y:0},{x:500,y:0},{x:500,y:500}] };
  const wall = { id:"w", floorId:"f", a:room.polygon[0], b:room.polygon[1] };
  const posts = [1,2,3,4].map(id => ({ id, number:id, roomId:"r", floorId:"f", x:id*50, y:0, wallType:"solid" }));
  let notice, saves=0;
  const noop=()=>{};
  const ctx = { EPPosts, EPWallSegments, EPRoomWalls, state:{rooms:[room], walls:[wall], posts},
    notices:{show:(kind,text,prune,action)=>{notice={prune,action}},dismiss:()=>{notice=null}},
    renderRooms:noop,renderAll:noop,renderProperties:noop,drawWalls:noop,renderSummary:noop,toast:noop,
    persistProject:()=>saves++ };
  const setEdge=stand.run(["notifyPostsNearWallSegment","setRoomEdgeWall"],ctx);
  setEdge(room,0,"hollow");
  posts[0].y=250;
  posts[1].roomId="other";
  posts[2].floorId="other";
  notice.action.onClick();
  assert.deepEqual(posts.map(p=>p.wallType),["solid","solid","solid","hollow"]);
  assert.equal(saves,2);
  posts[3].wallType="solid";
  setEdge(room,0,"hollow");
  const old=notice;
  setEdge(room,0,null);
  assert.equal(old.prune(),true);
  old.action.onClick();
  assert.equal(posts[3].wallType,"solid");
  const setWall=stand.run(["notifyPostsNearWallSegment","setWallSegmentType"],ctx);
  setWall(wall,"hollow");
  ctx.state.walls=[];
  assert.equal(notice.prune(),true);
  notice.action.onClick();
  assert.equal(posts[3].wallType,"solid");
});

test("Пересборка сохраняет тип ГКЛ короткого участка, в том числе при обратном обходе",()=>{
  const a=[{x:0,y:0},{x:400,y:0},{x:400,y:300},{x:0,y:300}];
  const split=[a[0],{x:100,y:0},...a.slice(1)];
  const map=poly=>EPWallSegments.remapEdgeWallsByGeometry(a,{0:"hollow"},poly);
  assert.deepEqual(map(split),{0:"hollow",1:"hollow"});
  assert.deepEqual(map(split.slice().reverse()),{2:"hollow",3:"hollow"});
  assert.equal(map(a.map(p=>({...p,y:p.y+30}))),null,"чужая параллельная стена не наследует тип");
});

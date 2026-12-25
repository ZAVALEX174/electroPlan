"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {sync}=require("../js/roomLineSync.js");
const p=(x,y)=>({x,y});
const polygon=[p(0,0),p(10,0),p(10,10),p(0,10)];
const room=(id,poly=polygon)=>({id,roomSource:"lines",polygon:poly,collection:"keep",seedX:5});
const outline=(poly=polygon)=>poly.map((a,i)=>({id:"l"+i,a,b:poly[(i+1)%poly.length]}));
const freeze=o=>{if(o&&typeof o==="object"){Object.freeze(o);Object.values(o).forEach(freeze)}return o};
test("перенос угла изменяет два конца разметки, сохраняет остальные поля и вход",()=>{
  const rooms=freeze([room("a")]),lines=freeze(outline()),after=polygon.map((v,i)=>i===1?p(12,1):v);
  const result=sync(rooms,lines,"a",polygon,after);
  assert.equal(result.accepted,true);assert.equal(result.synced,true);
  assert.deepEqual(result.lines[0].b,p(12,1));assert.deepEqual(result.lines[1].a,p(12,1));
  assert.equal(result.rooms[0].collection,"keep");assert.equal(result.rooms[0].seedX,5);
  assert.deepEqual(rooms[0].polygon,polygon);assert.equal(result.lines[2],lines[2]);
});
test("общий узел двигает соседнюю комнату и третью ветвь разметки",()=>{
  const neighbour=[p(10,0),p(20,0),p(20,10),p(10,10)];
  const rooms=[room("a"),room("b",neighbour)],lines=outline().concat({id:"branch",a:p(10,0),b:p(20,0)});
  const after=[p(0,0),p(12,0),p(10,10),p(0,10)],r=sync(rooms,lines,"a",polygon,after);
  assert.deepEqual(r.rooms[1].polygon[0],p(12,0));assert.deepEqual(r.lines[4].a,p(12,0));
});
test("общая вершина, упрощённая в прямой стене соседа, восстанавливается",()=>{
  const before=[p(0,0),p(10,0),p(10,10),p(0,10)];
  const neighbour=[p(10,-10),p(20,-10),p(20,20),p(10,20)];
  const after=before.map((v,i)=>i===1?p(12,0):v),r=sync([room("a",before),room("b",neighbour)],outline(),"a",before,after);
  assert.ok(r.rooms[1].polygon.some(v=>v.x===12&&v.y===0));
  assert.ok(r.rooms[1].polygon.some(v=>v.x===10&&v.y===10));
});
test("добавление вершины разбивает общее ребро в обоих направлениях обхода",()=>{
  const neighbour=[p(10,0),p(20,0),p(20,10),p(10,10)],after=[p(0,0),p(10,0),p(12,5),p(10,10),p(0,10)];
  const lines=outline();lines[1].id="wall";lines.push({id:"wall_split",a:p(30,0),b:p(30,10)});
  const r=sync([room("a"),room("b",neighbour)],lines,"a",polygon,after);
  assert.equal(r.accepted,true);assert.equal(r.lines.length,6);
  assert.deepEqual(r.lines[1],{id:"wall",a:p(10,0),b:p(12,5)});
  assert.deepEqual(r.lines[2],{id:"wall_split_1",a:p(12,5),b:p(10,10)});
  assert.deepEqual(r.rooms[1].polygon,[p(10,0),p(20,0),p(20,10),p(10,10),p(12,5)]);
});
test("удаление вершины объединяет линии и соседнее ребро",()=>{
  const before=[p(0,0),p(10,0),p(12,5),p(10,10),p(0,10)],after=polygon;
  const neighbour=[p(10,0),p(20,0),p(20,10),p(10,10),p(12,5)];
  const r=sync([room("a",before),room("b",neighbour)],outline(before),"a",before,after);
  assert.equal(r.synced,true);assert.equal(r.lines.length,4);
  assert.deepEqual(r.lines[1],{id:"l1",a:p(10,0),b:p(10,10)});
  assert.deepEqual(r.rooms[1].polygon,[p(10,0),p(20,0),p(20,10),p(10,10)]);
});
test("удаление узла с третьей ветвью отклоняется целиком",()=>{
  const before=[p(0,0),p(10,0),p(12,5),p(10,10),p(0,10)];
  const rooms=[room("a",before)],lines=outline(before).concat({id:"branch",a:p(12,5),b:p(20,5)});
  const r=sync(rooms,lines,"a",before,polygon);
  assert.equal(r.accepted,false);assert.equal(r.reason,"junction-delete");assert.equal(r.rooms,rooms);assert.equal(r.lines,lines);
});
test("дублирующая линия не даёт частично поменять узел",()=>{
  const rooms=[room("a")],lines=outline();lines.push({...lines[0],id:"duplicate"});
  const after=polygon.map((v,i)=>i===1?p(12,0):v),r=sync(rooms,lines,"a",polygon,after);
  assert.equal(r.accepted,false);assert.equal(r.lines,lines);assert.equal(r.rooms,rooms);
});
test("ручной несвязанный контур редактируется без изменения разметки",()=>{
  const a={...room("a"),roomSource:"grid"},lines=outline(),after=polygon.map((v,i)=>i===1?p(12,0):v);
  const r=sync([a],lines,"a",polygon,after);
  assert.equal(r.accepted,true);assert.equal(r.synced,false);assert.equal(r.reason,"unlinked-room");assert.equal(r.lines,lines);assert.deepEqual(r.rooms[0].polygon,after);
});
test("совпадение с другой вершиной разметки отклоняется",()=>{
  const lines=outline().concat({id:"remote",a:p(12,0),b:p(20,0)}),after=polygon.map((v,i)=>i===1?p(12,0):v);
  assert.equal(sync([room("a")],lines,"a",polygon,after).reason,"node-collision");
});
test("вставка и удаление первой вершины поддерживают замыкание контура",()=>{
  const after=[p(-1,5),...polygon],rooms=[room("a")],lines=outline();
  const added=sync(rooms,lines,"a",polygon,after);
  assert.equal(added.synced,true);assert.equal(added.lines.length,5);
  const removed=sync(added.rooms,added.lines,"a",after,polygon);
  assert.equal(removed.synced,true);assert.equal(removed.lines.length,4);assert.deepEqual(removed.rooms[0].polygon,polygon);
});
test("касание углом без общего ребра не сдвигает чужую комнату",()=>{
  const touching=room("b",[p(10,0),p(20,-10),p(20,10)]),after=polygon.map((v,i)=>i===1?p(12,1):v);
  const r=sync([room("a"),touching],outline(),"a",polygon,after);
  assert.equal(r.accepted,true);assert.equal(r.rooms[1],touching);
});
test("совпавшие вершины комнаты другого источника остаются на месте",()=>{
  const other={...room("b",[p(10,0),p(20,0),p(20,10),p(10,10)]),roomSource:"grid"};
  const after=polygon.map((v,i)=>i===1?p(12,0):v),r=sync([room("a"),other],outline(),"a",polygon,after);
  assert.equal(r.accepted,true);assert.equal(r.rooms[1],other);
});
test("самопересечение целевой комнаты отклоняет весь результат",()=>{
  const rooms=[room("a")],lines=outline(),after=polygon.map((v,i)=>i===1?p(12,12):v);
  const r=sync(rooms,lines,"a",polygon,after);
  assert.equal(r.accepted,false);assert.equal(r.reason,"invalid-polygon");assert.equal(r.rooms,rooms);assert.equal(r.lines,lines);
});
test("самопересечение соседа отклоняется даже при допустимой цели",()=>{
  const neighbour=room("b",[p(10,0),p(20,0),p(20,10),p(10,10)]),rooms=[room("a"),neighbour],lines=outline();
  const after=polygon.map((v,i)=>i===1?p(25,9):v),r=sync(rooms,lines,"a",polygon,after);
  assert.equal(r.accepted,false);assert.equal(r.reason,"invalid-neighbour");assert.equal(r.rooms,rooms);assert.equal(r.lines,lines);
});
test("выражденный контур после удаления не сохраняется",()=>{
  const before=[p(0,0),p(5,0),p(10,0),p(10,10)],after=before.slice(0,3);
  const r=sync([room("a",before)],outline(before),"a",before,after);
  assert.equal(r.accepted,false);assert.equal(r.reason,"invalid-polygon");
});
test("часть общей стены без точного соответствия ребру не меняется частично",()=>{
  const neighbour=room("b",[p(10,-10),p(20,-10),p(20,20),p(10,20)]),rooms=[room("a"),neighbour],lines=outline();
  const after=[p(0,0),p(10,0),p(12,5),p(10,10),p(0,10)],r=sync(rooms,lines,"a",polygon,after);
  assert.equal(r.accepted,false);assert.equal(r.reason,"unmatched-neighbour");assert.equal(r.rooms,rooms);assert.equal(r.lines,lines);
});
test("перенос при частично совпадающей стене соседа отклоняется без разрыва",()=>{
  const neighbour=room("b",[p(10,5),p(20,5),p(20,15),p(10,15)]),rooms=[room("a"),neighbour],lines=outline();
  const after=polygon.map((v,i)=>i===1?p(12,0):v),r=sync(rooms,lines,"a",polygon,after);
  assert.equal(r.accepted,false);assert.equal(r.reason,"unmatched-neighbour");assert.equal(r.rooms,rooms);assert.equal(r.lines,lines);
});

test("обрезанный контур отличаем от комнаты без исходной разметки",()=>{
  const {linked}=require("../js/roomLineSync.js");
  assert.equal(linked(polygon,[]),false);
  assert.equal(linked(polygon,[{a:p(30,0),b:p(40,0)}]),false);
  assert.equal(linked(polygon,[{a:p(-5,0),b:p(15,0)}]),true);
});

test("Тип стены переезжает вместе с общим углом, включая соседний контур",()=>{
  const a=[p(0,0),p(400,0),p(400,300),p(0,300)];
  const b=[p(400,0),p(600,0),p(600,300),p(400,300)];
  const rooms=freeze([{...room("a",a),edgeWalls:{0:"hollow",1:"solid"}},{...room("b",b),edgeWalls:{3:"hollow"}}]);
  const after=[a[0],p(460,-45),a[2],a[3]];
  const r=sync(rooms,outline(a),"a",a,after);
  assert.ok(r.synced);
  assert.deepEqual(r.rooms[0].edgeWalls,{0:"hollow",1:"solid"});
  assert.deepEqual(r.rooms[1].edgeWalls,{3:"hollow"});
  assert.deepEqual(r.rooms[1].polygon[0],after[1]);
});
test("Разрез общей стены сохраняет материал обеих частей с каждой стороны и после удаления вершины",()=>{
  const a=[p(0,0),p(400,0),p(400,300),p(0,300)],b=[p(400,0),p(600,0),p(600,300),p(400,300)];
  const rooms=freeze([{...room("a",a),edgeWalls:{1:"hollow",2:"solid"}},{...room("b",b),edgeWalls:{3:"solid"}}]);
  const after=[a[0],a[1],p(400,40),a[2],a[3]];
  const r=sync(rooms,outline(a),"a",a,after);
  assert.ok(r.synced);
  assert.deepEqual(r.rooms[0].edgeWalls,{1:"hollow",2:"hollow",3:"solid"});
  assert.deepEqual(r.rooms[1].edgeWalls,{3:"solid",4:"solid"});
  const back=sync(r.rooms,r.lines,"a",after,a);
  assert.ok(back.synced);
  assert.deepEqual(back.rooms.map(x=>x.edgeWalls),rooms.map(x=>x.edgeWalls));
});
test("При восстановлении узлов в прямой стене соседа все её части наследуют его материал",()=>{
  const b=[p(10,-10),p(20,-10),p(20,20),p(10,20)];
  const r=sync([room("a"),{...room("b",b),edgeWalls:{3:"hollow"}}],outline(),"a",polygon,[p(0,0),p(12,0),p(10,10),p(0,10)]);
  assert.ok(r.synced);
  assert.deepEqual(r.rooms[1].edgeWalls,{3:"hollow",4:"hollow",5:"hollow"});
});

test("Замыкающая сторона при вставке в начало и конфликт материалов при удалении",()=>{
  const a={...room("a"),edgeWalls:{0:"solid",3:"hollow"}};
  const after=[p(0,5),...polygon];
  const r=sync([a],outline(),"a",polygon,after);
  assert.deepEqual(r.rooms[0].edgeWalls,{0:"hollow",1:"solid",4:"hollow"});
  r.rooms[0].edgeWalls[0]="solid";
  const back=sync(r.rooms,r.lines,"a",after,polygon);
  assert.deepEqual(back.rooms[0].edgeWalls,{0:"solid"});
});

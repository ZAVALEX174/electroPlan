"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const actions=require("../js/floorActions.js"),groups=require("../js/lightingGroups.js");
const p=(x,y)=>({x,y}),clone=v=>JSON.parse(JSON.stringify(v));
function fixture(){
  return {floors:[
    {id:"floor-1",name:"Первый",box:{x:0,y:0,width:100,height:100},locked:true,plan:null},
    {id:"floor-2",name:"Второй",box:{x:200,y:0,width:100,height:100},plan:"data:image/png;base64,SECOND",
      label:"two.png",planBox:{x:205,y:5,width:90,height:90},rotation:90,visibility:"dim",pxPerMeter:20,
      scaleSegment:{a:p(210,10),b:p(230,10),meters:1}}
  ],planBox:{x:5,y:5,width:90,height:90},planRotation:30,planVisibility:"hide",planLabel:"one.png",pxPerMeter:10,
    scaleSegment:{a:p(10,10),b:p(30,10),meters:2},
    rooms:[{id:"r",x:20,y:20,polygon:[p(10,10),p(80,10),p(80,80),p(10,80)],seedX:45,seedY:45,
      collection:"LINEA",frameColor:"white",wallKinds:["solid"],floorId:"floor-1"}],
    posts:[{id:"post",number:7,x:20,y:20,roomId:"r",floorId:"floor-1",templateId:"library-1",
      mechanismIds:[11,12],frameId:100,keyGroups:["Лестница","Зал"],keyCrossNumbers:[" 1 ",""],keyMechanisms:["inverter",""]},
      {id:"post2",number:11,x:70,y:20,roomId:"r",floorId:"floor-1",mechanismIds:[13],keyCrossNumbers:["1"],keyMechanisms:["switch"]},
      {id:"post3",number:12,x:220,y:20,floorId:"floor-2",keyCrossNumbers:["2"]}],
    devices:[{id:"d",x:30,y:30,roomId:"r",floorId:"floor-1",productId:77,price:999}],
    walls:[{id:"w",a:p(0,0),b:p(100,0),floorId:"floor-1"}],
    autoWalls:[{id:"a",a:p(0,100),b:p(100,100),floorId:"floor-1"}],
    roomLines:[{id:"l",a:p(10,10),b:p(80,10),floorId:"floor-1"}],
    roomFieldMemory:[{polygon:[p(20,20),p(40,20),p(40,40),p(20,40)],fields:{name:"Кухня"},floorId:"floor-1"}]};
}
test("копия первого этажа получает актуальную подложку, масштаб и независимую геометрию справа",()=>{
  const s=fixture(),before=clone(s),floor=actions.duplicate(s,"floor-1","data:image/png;base64,FIRST");
  assert.equal(floor.name,"Первый (копия)");assert.equal(floor.locked,false);
  assert.deepEqual(floor.box,{x:420,y:0,width:100,height:100});
  assert.deepEqual(floor.planBox,{x:425,y:5,width:90,height:90});
  assert.equal(floor.plan,"data:image/png;base64,FIRST");assert.equal(floor.label,"one.png");
  assert.equal(floor.rotation,30);assert.equal(floor.visibility,"hide");assert.equal(floor.pxPerMeter,10);
  assert.deepEqual(floor.scaleSegment,{a:p(430,10),b:p(450,10),meters:2});
  assert.deepEqual(s.floors.slice(0,2),before.floors);
  for(const key of ["rooms","posts","devices","walls","autoWalls","roomLines","roomFieldMemory"])
    assert.deepEqual(s[key].slice(0,before[key].length),before[key]);
  const room=s.rooms.at(-1),post=s.posts.find(p=>p.floorId===floor.id);
  assert.notEqual(room.id,"r");assert.equal(room.x,440);assert.equal(room.seedX,465);
  assert.equal(room.collection,"LINEA");assert.deepEqual(room.wallKinds,["solid"]);
  assert.equal(post.roomId,room.id);assert.equal(post.templateId,"library-1");
  assert.deepEqual(post.mechanismIds,[11,12]);assert.deepEqual(post.keyMechanisms,["inverter",""]);
  assert.equal(s.devices.at(-1).roomId,room.id);assert.equal(s.devices.at(-1).price,999);
  assert.deepEqual(s.walls.at(-1).b,p(520,0));assert.deepEqual(s.autoWalls.at(-1).b,p(520,100));
  assert.deepEqual(s.roomLines.at(-1).a,p(430,10));assert.deepEqual(s.roomFieldMemory.at(-1).polygon[0],p(440,20));
  room.wallKinds.push("hollow");post.mechanismIds.push(999);s.roomFieldMemory.at(-1).fields.name="Другая";
  assert.deepEqual(s.rooms[0].wallKinds,["solid"]);assert.deepEqual(s.posts[0].mechanismIds,[11,12]);
  assert.equal(s.roomFieldMemory[0].fields.name,"Кухня");
});
test("номера постов уникальны, новая проходная сохраняет пары копии и отделена от всех исходных",()=>{
  const s=fixture(),f=actions.duplicate(s,"floor-1",null),copies=s.posts.filter(p=>p.floorId===f.id);
  assert.deepEqual(copies.map(p=>p.number),[13,14]);
  assert.equal(copies[0].keyCrossNumbers[0],"3");assert.equal(copies[1].keyCrossNumbers[0],"3");
  assert.equal(copies[0].keyCrossNumbers[1],"");assert.equal(s.posts[0].keyCrossNumbers[0]," 1 ");
  assert.deepEqual(copies[0].keyGroups,["Лестница","Зал"]);
  const f2=actions.duplicate(s,"floor-1",null),next=s.posts.filter(p=>p.floorId===f2.id);
  assert.equal(next[0].keyCrossNumbers[0],"4");assert.deepEqual(next.map(p=>p.number),[15,16]);
  assert.equal(new Set(s.posts.map(p=>p.id)).size,s.posts.length);
  assert.equal(new Set(s.floors.map(f=>f.id)).size,s.floors.length);assert.equal(f2.name,"Первый (копия) 2");
});
test("используется действующая нормализация проходных, 01 и 1 остаются разными связями",()=>{
  const s=fixture();s.posts[0].keyCrossNumbers=["1","01","ЛЕСТНИЦА"];s.posts[1].keyCrossNumbers=[" лестница "];
  const f=actions.duplicate(s,"floor-1",null),copies=s.posts.filter(p=>p.floorId===f.id);
  const values=copies[0].keyCrossNumbers;
  assert.equal(new Set(values.map(groups.crossGroupKey)).size,3);
  assert.equal(copies[1].keyCrossNumbers[0],values[2]);
});
test("второй этаж копируется со своей подложкой и линейкой без влияния настроек первого",()=>{
  const s=fixture(),f=actions.duplicate(s,"floor-2","IGNORED");
  assert.equal(f.plan,"data:image/png;base64,SECOND");assert.equal(f.rotation,90);assert.equal(f.visibility,"dim");
  assert.equal(f.pxPerMeter,20);assert.deepEqual(f.planBox,{x:425,y:5,width:90,height:90});
  assert.deepEqual(f.scaleSegment,{a:p(430,10),b:p(450,10),meters:1});
});
test("старое владение вычисляется по положению без изменения исходных объектов",()=>{
  const s=fixture();for(const key of ["rooms","posts","devices","walls","autoWalls","roomLines","roomFieldMemory"])
    s[key].forEach(o=>delete o.floorId);
  const original=clone(s.rooms[0]),f=actions.duplicate(s,"floor-1",null);
  assert.deepEqual(s.rooms[0],original);assert.equal(s.posts.filter(p=>p.floorId===f.id).length,2);
});
test("удаление первого возвращает готового преемника с планом и всеми метаданными",()=>{
  const s=fixture(),next=s.floors[1],firstFields=clone([s.planBox,s.scaleSegment,s.planLabel]);
  const result=actions.remove(s,"floor-1");assert.equal(result,next);assert.equal(s.floors[0],next);
  assert.equal(next.plan,"data:image/png;base64,SECOND");assert.equal(next.rotation,90);assert.equal(next.visibility,"dim");
  assert.deepEqual([s.planBox,s.scaleSegment,s.planLabel],firstFields);
  assert.deepEqual(s.posts.map(p=>p.id),["post3"]);
  for(const key of ["rooms","devices","walls","autoWalls","roomLines","roomFieldMemory"])assert.equal(s[key].length,0);
});
test("удаление второго сохраняет первый, чистит выделение и удаляет только его объекты",()=>{
  const s=fixture();s.selected={kind:"posts",ids:["post3","post"]};const first=clone(s.floors[0]);
  assert.equal(actions.remove(s,"floor-2"),null);assert.deepEqual(s.floors,[first]);
  assert.deepEqual(s.posts.map(p=>p.id),["post","post2"]);assert.deepEqual(s.selected,{kind:"post",id:"post"});
  assert.equal(s.rooms.length,1);assert.equal(s.roomFieldMemory.length,1);
});
test("последний и неизвестный этаж защищены, ошибки не меняют данные",()=>{
  const s=fixture();actions.remove(s,"floor-2");const before=clone(s);
  assert.throws(()=>actions.remove(s,"floor-1"),/последний/);assert.deepEqual(s,before);
  assert.throws(()=>actions.remove(s,"missing"),/не найден/);assert.deepEqual(s,before);
  assert.throws(()=>actions.duplicate(s,"missing",null),/не найден/);assert.deepEqual(s,before);
});
test("ссылки копии на комнату другого этажа не привязывают её к оригиналу",()=>{
  const s=fixture();s.posts[2].roomId="r";const f=actions.duplicate(s,"floor-2",null);
  assert.equal(s.posts.find(p=>p.floorId===f.id).roomId,null);assert.equal(s.posts[2].roomId,"r");
});
test("за пределами допустимых координат копия не создаётся и исходные данные сохраняются",()=>{
  const s=fixture();s.floors[1].box.x=99900;const before=clone(s);
  assert.throws(()=>actions.duplicate(s,"floor-1",null),/пределы координат/);assert.deepEqual(s,before);
});
test("смещение подложки за пределы координат блокирует даже допустимую рамку этажа",()=>{
  const s=fixture();s.planBox.x=99900;const before=clone(s);
  assert.throws(()=>actions.duplicate(s,"floor-1",null),/пределы координат/);assert.deepEqual(s,before);
});

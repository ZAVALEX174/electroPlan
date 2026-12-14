"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
const EPGeom=require("../js/geometry.js"),EPConfig=require("../js/config.js"),EPViewport=require("../js/viewport.js");
const EPRoomsFromLines=require("../js/roomsFromLines.js"),EPRoomCarry=require("../js/roomCarry.js"),EPRoomOverlap=require("../js/roomOverlap.js");
const clone=x=>JSON.parse(JSON.stringify(x));
function polygon(x){return [{x,y:0},{x:x+200,y:0},{x:x+200,y:200},{x,y:200}]}
function room(id,floorId,x,color){return {id,floorId,polygon:polygon(x),name:"Санузел",area:"",autoPolygon:true,roomSource:"lines",standard:"IT",collection:"Arke",frameColor:color,x:x+50,y:80,seedX:x+100,seedY:100}}
function lines(floorId,x){const p=polygon(x);return p.map((a,i)=>({id:floorId+"-"+i,floorId,a:{...a},b:{...p[(i+1)%p.length]}}))}
function fixture(multi=true){
  const lower=room("lower","floor-1",0,"Белый"),upper=room("upper","floor-2",500,"Чёрный");
  const state={tool:"roomline",scale:1,roomLines:multi?[...lines("floor-1",0),...lines("floor-2",500)]:lines("floor-1",0),
    rooms:multi?[lower,upper]:[lower],roomLinePoints:[],roomLineIds:[],roomLineHover:null,
    roomFieldMemory:multi?[{floorId:"floor-1",polygon:polygon(250),fields:{name:"Нижняя память",frameColor:"Золото"}},{floorId:"floor-2",polygon:polygon(750),fields:{name:"Верхняя память",frameColor:"Серый"}}]:[],
    posts:[{id:"post",floorId:"floor-1",roomId:"lower",x:40,y:40,mechanismIds:[101],price:39.75}],devices:[],walls:[],autoWalls:[],orthoMode:false,snapGrid:false,gridStep:10};
  if(multi){state.floors=[{id:"floor-1",box:{x:0,y:0,width:400,height:400}},{id:"floor-2",box:{x:500,y:0,width:400,height:400}}];state.floorTarget="floor-2"}
  return state;
}
function build(state){
  let count=0;const elements=new Map();
  const node=()=>({innerHTML:"",appendChild(){},setAttribute(){},addEventListener(){},style:{},classList:{add(){},remove(){}}});
  const $=id=>{if(!elements.has(id))elements.set(id,node());return elements.get(id)};
  const context={module:{exports:{}},EPGeom,EPConfig,EPViewport,EPRoomsFromLines,EPRoomCarry,EPRoomOverlap,
    EPFloorGeometry:require("../js/floorGeometry.js"),EPFloorSettings:require("../js/floorSettings.js"),document:{createElementNS:node}};
  context.EPFloorScope=require("../js/floorScope.js");
  context.window=context;
  vm.runInNewContext(fs.readFileSync(require.resolve("../js/roomDetect.js"),"utf8"),context);
  const ctx={$,SVG_NS:"http://www.w3.org/2000/svg",state,canvas:node(),canvasScroll:node(),clientToWorld:(x,y)=>({x,y}),uid:prefix=>prefix+(++count),
    roomLabelPoint:EPGeom.roomLabelPoint,roomNamePoint:EPGeom.roomNamePoint,wallRadiusFor:()=>7,
    markCanvasUsed(){},persistProject(){},scheduleSave(){},renderAll(){},renderRooms(){},scheduleRoomsFromLines(){},
    planLostDuringOp(){return false},showTraceProgress(){},toast(){},updateStatus(){},refreshAfterRoomAssignments(paint,save){paint?.();save?.()}};
  return {api:context.module.exports.attach(ctx),elements};
}
test("пересборка верхнего этажа сохраняет нижнюю одноимённую комнату, её отделку и объекты",()=>{
  const state=fixture(),before=clone(state),lower=state.rooms[0],{api}=build(state);
  api.buildRoomsFromLines();
  assert.equal(state.rooms.find(r=>r.id==="lower"),lower,"чужая комната сохраняет идентификатор и объект");
  assert.deepEqual(state.rooms.find(r=>r.id==="lower"),before.rooms[0]);
  assert.equal(state.rooms.length,2);
  const upper=state.rooms.find(r=>r.floorId==="floor-2");
  assert.ok(upper,"новый контур принадлежит верхнему этажу");assert.notEqual(upper.id,"upper");
  assert.equal(upper.name,"Санузел");assert.equal(upper.frameColor,"Чёрный");assert.equal(upper.collection,"Arke");
  assert.deepEqual(state.posts,before.posts);assert.deepEqual(state.roomLines,before.roomLines);
  assert.deepEqual(clone(state.roomFieldMemory.filter(m=>m.floorId==="floor-1")),before.roomFieldMemory.filter(m=>m.floorId==="floor-1"));
});
test("очистка разметки верхнего этажа сохраняет линии и память нижнего",()=>{
  const state=fixture(),before=clone(state),{elements}=build(state);
  elements.get("clearRoomLinesBtn").onclick();
  assert.deepEqual(state.roomLines,before.roomLines.filter(l=>l.floorId==="floor-1"));
  assert.deepEqual(state.roomFieldMemory,before.roomFieldMemory.filter(m=>m.floorId==="floor-1"));
  assert.deepEqual(state.posts,before.posts);assert.deepEqual(state.rooms,before.rooms);
});
test("проект без этажей пересобирает и очищает разметку по прежнему сценарию",()=>{
  const state=fixture(false),{api,elements}=build(state);
  api.buildRoomsFromLines();
  assert.equal(state.rooms.length,1);assert.equal(state.rooms[0].name,"Санузел");assert.equal(state.rooms[0].frameColor,"Белый");
  elements.get("clearRoomLinesBtn").onclick();assert.equal(state.roomLines.length,0);assert.equal(state.roomFieldMemory.length,0);
});

const scope=require("../js/floorScope.js");
test("отложенный пересчёт привязан к этажу линии, даже если выбрана другая вкладка",()=>{
  const state=fixture(),{api}=build(state);
  state.floorTarget="floor-1";
  api.buildRoomsFromLines({silent:true,floorId:"floor-2"});
  assert.ok(state.rooms.some(r=>r.id==="lower"));
  assert.ok(!state.rooms.some(r=>r.id==="upper"));
  assert.equal(state.rooms.find(r=>r.floorId==="floor-2").frameColor,"Чёрный");
});
test("при общей границе перенос угла не сдвигает чужую комнату и её пунктир",()=>{
  const state=fixture(),engine=require("../js/roomLineSync.js");
  state.rooms[1].polygon=polygon(200);
  state.roomLines=[...lines("floor-1",0),...lines("floor-2",200)];
  const lower=state.rooms[0],upper=state.rooms[1],before=clone(state);
  const after=clone(upper.polygon);after[0].x+=20;
  const next=scope.sync(state,upper,after,engine);
  assert.equal(next.accepted,true);
  assert.deepEqual(next.rooms[0],before.rooms[0]);
  assert.deepEqual(next.lines.filter(l=>l.floorId==="floor-1"),before.roomLines.slice(0,4));
  assert.deepEqual(next.rooms[1].polygon,after);
  assert.equal(engine.linked(lower.polygon,state.roomLines.slice(4),lower.floorId),false);
});
test("копия поста у левого края другого этажа привязывается по центру значка",()=>{
  const state=fixture(),copy=require("../js/postCopy.js");
  const [p]=copy.buildCopies(copy.snapshot(state.posts),{point:{x:505,y:100},genId:()=>"new",nextPostNumber:()=>2,crossKey:()=>""});
  assert.equal(p.floorId,undefined);assert.equal(p.roomId,undefined);
  assert.ok(p.x<500&&p.x+12>=500);
  state.posts.push(p);
  require("../js/floorGeometry.js").assign(state,state.floors);
  assert.equal(p.floorId,"floor-2");assert.equal(state.posts[0].floorId,"floor-1");
});
test("контекст подбора комнаты исключает соседей даже при совпадающих контурах",()=>{
  const state=fixture(),r=state.rooms[1];r.polygon=polygon(0);
  const ctx={byFloor:new Map(),polyRooms:state.rooms,gridRooms:[],walls:[]};
  const resolve=require("./helpers/appStand.js").run("resolveRoomForPoint",{
    EPFloorScope:scope,state,tightestRoomAtPoint:EPGeom.tightestRoomAtPoint
  });
  assert.equal(resolve(50,50,ctx,"floor-1").id,"lower");
  assert.equal(resolve(50,50,ctx,"floor-2").id,"upper");
});

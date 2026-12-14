const test=require("node:test"),assert=require("node:assert/strict");
global.EPFloorGeometry=require("../js/floorGeometry.js");
const {bounds,commit}=require("../js/floorFrame.js");
const box={x:100,y:50,width:400,height:300};
test("Край меняет одну границу, угол — две, без инверсии",()=>{
  assert.deepEqual(bounds(box,"n",55,-25),{x:100,y:25,width:400,height:325});
  assert.deepEqual(bounds(box,"w",60,45),{x:160,y:50,width:340,height:300});
  assert.deepEqual(bounds(box,"se",170,10),{x:100,y:50,width:570,height:310});
  assert.deepEqual(bounds(box,"nw",500,600),{x:452,y:302,width:48,height:48});
});
test("Изменение рамки не затрагивает план, линейку, комнаты, линии и посты",()=>{
  const f={id:"b",box,plan:"image",pxPerMeter:58,scaleSegment:{a:{x:200,y:90},b:{x:258,y:90},meters:1}};
  const s={floors:[{id:"a",box:{...box,x:-500}},f],rooms:[{floorId:"b",id:"r",x:180,y:80}],
    posts:[{floorId:"b",roomId:"r",x:205,y:152}],roomLines:[{floorId:"b",a:{x:110,y:80},b:{x:380,y:80}}]};
  const before=structuredClone(s);
  assert.ok(commit(s,f,bounds(box,"nw",-60,-20)));
  before.floors[1].planBox=box;
  before.floors[1].box={x:40,y:30,width:460,height:320};
  assert.deepEqual(s,before);
  f.locked=true;
  assert.equal(commit(s,f,box),false);
  assert.deepEqual(f.planBox,box);
});
test("Основной план с общей исходной рамкой остаётся на месте",()=>{
  const f={id:"a",box},s={floors:[f],planBox:box,planLoaded:true};
  assert.ok(commit(s,f,bounds(box,"e",140,-80)));
  assert.equal(s.planBox,box);
  assert.equal(s.planBox.width,400);
  assert.equal(f.box.width,540);
});

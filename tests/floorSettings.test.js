"use strict";
const test=require("node:test");
const assert=require("node:assert/strict");
const vm=require("node:vm"),fs=require("node:fs");
const stand=require("./helpers/appStand.js");
const underlay=require("../js/planUnderlay.js");
const geometry=require("../js/floorGeometry.js");
const context={window:{},EPPlanUnderlay:underlay,EPFloorGeometry:geometry};
vm.runInNewContext(fs.readFileSync(require.resolve("../js/floorSettings.js"),"utf8"),context);
const api=context.EPFloorSettings=context.window.EPFloorSettings;
vm.runInNewContext(fs.readFileSync(require.resolve("../js/floors.js"),"utf8"),context);
function fixture(){
  return {floorTarget:"up",planLoaded:true,pxPerMeter:100,planBox:{x:8,y:4,width:900,height:600},
    floors:[{id:"down",box:{x:0,y:0,width:900,height:600}},
      {id:"up",plan:"data:image/png;base64,AAAA",box:{x:1020,y:0,width:900,height:600},pxPerMeter:50,
       planBox:{x:1035,y:-5,width:875,height:580},scaleSegment:{a:{x:1100,y:200},b:{x:1300,y:200},meters:4}}]};
}
test("одинаковый контур 200×100 даёт 2 и 8 м² независимо от открытой вкладки",()=>{
  const state=fixture();
  const area=stand.run("roomAreaM2",{state,EPFloorSettings:api,polygonAreaPx:require("../js/geometry.js").polygonAreaPx});
  const polygon=[{x:1100,y:100},{x:1300,y:100},{x:1300,y:200},{x:1100,y:200}];
  for(const id of ["up","down"]){
    state.floorTarget=id;
    assert.equal(area({floorId:"down",polygon}),2);
    assert.equal(area({floorId:"up",polygon}),8);
    assert.equal(area({polygon}),8);
  }
  state.floors[1].pxPerMeter=null;
  assert.equal(area({floorId:"up",polygon}),null);
  assert.equal(area({floorId:"down",polygon}),2);
});
test("подгонка и перенос сохраняют сдвиг от начала этажа и линейку",()=>{
  const s=fixture(),f=s.floors[1];
  assert.equal(api.localBox(s).x,15);
  f.planBox=api.worldBox(s,{x:-20,y:10,width:800,height:540});
  assert.equal(f.planBox.x,1000);
  assert.ok(geometry.move(s,s.floors,"up",90,35));
  assert.equal(f.planBox.x,1090);assert.equal(api.localBox(s).x,-20);
  assert.equal(f.scaleSegment.a.x,1190);assert.equal(f.scaleSegment.a.y,235);
  assert.equal(s.planBox.x,8);
  assert.equal(api.withinLimit(s,f,99000,0),false);
});
test("открытие файла и удаление нижнего этажа не теряют изображение и калибровку верхнего",()=>{
  const s=fixture(),f=context.window.EPFloors.restore(JSON.parse(JSON.stringify(s.floors)))[1];
  const src=f.plan;
  api.promote(s,f,p=>{assert.equal(p.plan,src);assert.equal(p.planBox.x,1035)});
  assert.equal(s.pxPerMeter,50);assert.equal(s.scaleSegment.meters,4);
  assert.equal(f.plan,null);assert.equal(f.scaleSegment,undefined);
});
test("некорректная калибровка и рамка из файла отклоняются до замены проекта",()=>{
  const f=fixture().floors[1];
  assert.throws(()=>api.read({...f,scaleSegment:{meters:0}}));
  assert.throws(()=>api.read({...f,planBox:{...f.planBox,width:-3}}));
});

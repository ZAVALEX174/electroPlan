const test=require("node:test");
const assert=require("node:assert/strict");
const {scaleFloor,meters}=require("../js/floorSettings.js");
function example(){
  const box=x=>({x,y:0,width:100,height:100});
  return {floorTarget:"a",scalePoints:[],floors:[{id:"a",box:box(0)},{id:"b",box:box(200),planBox:box(230)}]};
}
test("Все этажи — начало замера на втором плане при ранее выбранном первом",()=>{
  const s=example();
  assert.equal(scaleFloor(s,230,20,true).id,"b");
  assert.equal(scaleFloor(s,230,20,false),null);
  assert.equal(scaleFloor(s,150,20,true),null);
  s.floorTarget="b";
  s.scalePoints.push({x:230,y:20});
  assert.equal(scaleFloor(s,30,20,true),null);
  assert.equal(scaleFloor(s,320,20,true).id,"b");
});
test("Масштаб принимает метры с запятой и точкой",()=>{
  for(const text of ["3,64"," 3.64 "])assert.equal(meters(text),3.64);
  for(const text of ["","0","-1","1,2.3","Infinity","0xff"])assert.equal(meters(text),null);
});

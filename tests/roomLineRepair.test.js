"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {repair}=require("../js/roomLineRepair.js");
const square=[{x:0,y:0},{x:100,y:0},{x:100,y:100},{x:0,y:100}];
function fixture(){
  const lines=square.map((p,i)=>({id:"l"+i,a:{...p},b:{...square[(i+1)%4]}}));
  const room={id:"r",roomSource:"lines",autoPolygon:false,edited:true,polygon:square.map(p=>({...p}))};
  room.polygon[1]={x:90,y:5};
  return {room,lines};
}
test("старый угол восстанавливается по ручному контуру с сохранением идентификаторов и без мутации",()=>{
  const {room,lines}=fixture(),before=JSON.stringify({room,lines});
  const result=repair([room],lines);
  assert.deepEqual(result[0].b,{x:90,y:5});assert.deepEqual(result[1].a,{x:90,y:5});
  assert.equal(result[0].id,"l0");assert.strictEqual(result[2],lines[2]);
  assert.equal(JSON.stringify({room,lines}),before);assert.strictEqual(repair([room],result),result);
});
test("направление и порядок отдельных линий не влияют на сопоставление",()=>{
  const {room,lines}=fixture();const reversed=lines.slice().reverse().map(l=>({...l,a:l.b,b:l.a}));
  const result=repair([room],reversed);
  assert.deepEqual(result.find(l=>l.id==="l0").a,room.polygon[1]);
  assert.deepEqual(result.find(l=>l.id==="l1").b,room.polygon[1]);
});
test("согласованная разметка и несколько разошедшихся вершин остаются без изменений",()=>{
  const {room,lines}=fixture();room.polygon=square.map(p=>({...p}));assert.strictEqual(repair([room],lines),lines);
  room.polygon[0]={x:5,y:5};room.polygon[1]={x:90,y:5};assert.strictEqual(repair([room],lines),lines);
});
test("автоматические комнаты и ручные комнаты из другого источника пропускаются",()=>{
  for(const patch of [{autoPolygon:true},{edited:false},{roomSource:"manual"}]){
    const {room,lines}=fixture();Object.assign(room,patch);assert.strictEqual(repair([room],lines),lines);
  }
});
test("ответвление, дублирующее ребро, общие узлы и пересечения блокируют восстановление",()=>{
  for(const extra of [
    {a:{x:100,y:0},b:{x:150,y:0}},
    {a:{x:0,y:0},b:{x:100,y:0}},
    {a:{x:50,y:-10},b:{x:50,y:10}},
    {a:{x:100,y:0},b:{x:100,y:-50}}
  ]){
    const {room,lines}=fixture();lines.push({id:"extra",...extra});assert.strictEqual(repair([room],lines),lines);
  }
});
test("соседняя комната с общей границей или касанием препятствует автоматическому восстановлению",()=>{
  const {room,lines}=fixture();
  for(const polygon of [[{x:0,y:0},{x:-50,y:0},{x:-50,y:100},{x:0,y:100}],[{x:100,y:0},{x:130,y:0},{x:130,y:-30}]]){
    assert.strictEqual(repair([room,{id:"neighbor",polygon}],lines),lines);
  }
});
test("самопересечение нового контура и несовпадающая топология отклоняются",()=>{
  const {room,lines}=fixture();room.polygon[1]={x:-20,y:80};assert.strictEqual(repair([room],lines),lines);
  room.polygon=[square[0],{x:90,y:5},square[3],square[2]];assert.strictEqual(repair([room],lines),lines);
});
test("другая изолированная разметка сохраняется, не мешая восстановлению",()=>{
  const {room,lines}=fixture();const extra={id:"extra",a:{x:300,y:0},b:{x:400,y:0}};lines.push(extra);
  const result=repair([room],lines);assert.deepEqual(result[0].b,room.polygon[1]);assert.strictEqual(result[4],extra);
});
test("неполные и повреждённые данные не изменяются",()=>{
  const {room,lines}=fixture();lines.push({a:{x:NaN,y:0},b:{x:0,y:0}});assert.strictEqual(repair([room],lines),lines);
  assert.equal(repair([],null),null);
});

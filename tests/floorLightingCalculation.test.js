"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),path=require("node:path"),vm=require("node:vm");
const LP=require("../js/lightingPlan.js"),LG=require("../js/lightingGroups.js"),LBR=require("../js/lightingByRoom.js");
const window={};const context=vm.createContext({window,structuredClone});
for(const name of ["catalog-vimar.js","catalog-vimar-attrs.js","data.js"])
  vm.runInContext(fs.readFileSync(path.join(__dirname,"../js",name),"utf8"),context);
const products=window.EP_DATA.products,mechanisms=products.filter(p=>p.kind==="mechanism");
const product=id=>products.find(p=>p.id===Number(id));
const seriesOf=p=>p?.series||[];
const resolve=query=>LP.resolveMechanism({role:query.role,series:query.series,key:query.source},mechanisms).product;
const post=(n,extra={})=>({id:"stair-"+n,number:n,floorId:"floor-"+n,roomId:"hall-"+n,
  mechanismIds:[203245],keyGroups:["Лестница"],keyCrossNumbers:["Л1"],keyMechanisms:[],...extra});
function calculate(posts){
  const roomOf=new Map(posts.map(p=>[p.id,p.roomId]));
  return LBR.planByRooms({places:LP.collect(posts,{product,seriesOf,isKey:p=>p?.partRole==="key"}),
    projectScheme:"classic",partitionKeyOf:p=>roomOf.get(p.postId),schemeForPartition:()=>"classic",
    crossKeyOf:p=>LG.crossGroupKey(p.crossNo),plan:LG.plan,
    planDeps:{seriesOf,findMechanism:resolve,probeMechanism:resolve}});
}
const codes=plan=>Array.from(plan.places,p=>p.code);
const cents=plan=>plan.places.reduce((s,p)=>s+Math.round(p.product.price*100),0);
test("Один номер связывает два этажа после JSON-сериализации проекта",()=>{
  const posts=[post(1),post(2)];const plan=calculate(JSON.parse(JSON.stringify(posts)));
  assert.deepEqual(codes(plan),["30004","30004"]);
  assert.equal(plan.groups.length,1);assert.equal(cents(plan),3076);
  assert.deepEqual(posts.map(p=>p.floorId),["floor-1","floor-2"]);
});
test("Три этажа дают два переключателя и один инвертор по настоящему каталогу",()=>{
  for(const order of [[1,2,3],[3,1,2]]){
    const plan=calculate(order.map(n=>post(n)));
    const address=Object.fromEntries(plan.places.map(p=>[p.postId,p.code]));
    assert.deepEqual(address,{"stair-1":"30004","stair-2":"30004","stair-3":"30012"});
    assert.equal(cents(plan),5975);assert.equal(plan.groups.length,1);
  }
});
test("Ручной механизм на третьем этаже главнее вычисленного инвертора",()=>{
  const plan=calculate([post(1),post(2),post(3,{keyMechanisms:["changeover"]})]);
  assert.deepEqual(codes(plan),["30004","30004","30004"]);
  assert.equal(cents(plan),4614);
});
test("Одно имя без номера на разных этажах не создаёт проходную",()=>{
  const plan=calculate([post(1,{keyCrossNumbers:[]}),post(2,{keyCrossNumbers:[]})]);
  assert.equal(plan.groups.length,2);
  assert.deepEqual(Array.from(plan.places,p=>p.role),["switch","switch"]);
});
test("Разные номера при одном имени на трёх этажах не объединяются",()=>{
  const plan=calculate([post(1),post(2),post(3,{keyCrossNumbers:["Л2"]})]);
  assert.equal(plan.groups.length,2);
  const third=plan.places.find(p=>p.postId==="stair-3");
  assert.equal(third.missingReason,LG.GAPS.CROSS_LONELY);
  assert.deepEqual(codes(plan).filter(Boolean),["30004","30004"]);
});

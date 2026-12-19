"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const fs=require("node:fs"),vm=require("node:vm");
const LP=require("../js/lightingPlan.js"),LG=require("../js/lightingGroups.js"),LBR=require("../js/lightingByRoom.js");
const cat=require("../js/catalog.js"),color=require("../js/mechColor.js"),estimate=require("../js/estimate.js"),fit=require("../js/postfit.js"),post=require("../js/posts.js");
const context=vm.createContext({window:{},structuredClone});
const source=name=>fs.readFileSync(require("node:path").join(__dirname,"../js",name+".js"),"utf8");
for(const name of ["catalog-vimar","catalog-vimar-attrs","data"])vm.runInContext(source(name),context);
const {products,settings}=context.window.EP_DATA;
const controlKind=vm.runInNewContext(source("app").match(/^const controlPlaceKind=.*$/m)[0]+";controlPlaceKind");
const product=id=>products.find(p=>p.id===Number(id)),code=c=>products.find(p=>p.code===c);
const seriesOf=p=>p.series||[],mechanisms=products.filter(p=>p.kind==="mechanism");
function resolve({role,source}){
  return LP.resolveReplacement({role,source},mechanisms,{seriesOf,spanOf:cat.mechanismSpan,colorKeyOf:p=>color.colorKey(p,{keyOf:cat.facingColorKey})}).product;
}
function build(n,scheme="classic",manual="",sku="22004.01"){
  const posts=Array.from({length:n},(_,i)=>({id:"v"+i,number:i+1,frameId:code("22672.1.01").id,wallType:"solid",
    mechanismIds:[code(sku).id],keyCrossNumbers:n>1?["Л1"]:[],keyMechanisms:i===n-1?[manual]:[]}));
  const places=LP.collect(posts,{product,seriesOf,controlKind});
  const plan=LBR.planByRooms({places,projectScheme:scheme,partitionKeyOf:p=>p.postId,schemeForPartition:()=>scheme,
    crossKeyOf:p=>LG.crossGroupKey(p.crossNo),plan:LG.plan,planDeps:{seriesOf,findMechanism:resolve,probeMechanism:resolve}});
  const rows=LP.rowsByPost(plan,places,LG.GAP_TEXTS);
  const boxes=products.filter(p=>p.kind==="socket_box"),supports=products.filter(p=>p.kind==="support");
  const boxOpts=q=>({...q,boxes,frameModules:q.frame.slotCount,wantedWall:q.wallType});
  const deps={product,frameProduct:product,mechanismSpan:cat.mechanismSpan,findBox:q=>fit.findBox(boxOpts(q)),
    fallbackBox:q=>fit.fallbackBox(boxOpts(q)),supportRequired:fit.supportRequired,
    resolveSupport:q=>fit.resolveSupport({...q,supports,frameModules:q.frame.slotCount,seriesOf})};
  const est=estimate.build({posts,devices:[],settings,product,frameProduct:product,postComposition:p=>post.postComposition(p,deps),
    postCost:p=>post.postCost(p,deps),lightingOf:p=>rows.get(LP.postKey(p))||[]});
  return {plan,est};
}

// Встреча 30.11, часть 2, 22:19–22:48. Отдельно проверяем тумблеры, без цены реле и арматуры.
const codes=plan=>plan.places.map(p=>p.code);
function toggles(est){
  const result=[];
  for(const g of est.groups)for(const item of g.items){
    if(item.kind!=="mechanism")continue;
    for(let i=0;i<item.count*g.count;i++)result.push(item);
  }
  return result;
}
test("Vintage, одно место без номера — 22004.01 работает выключателем",()=>{
  for(const sku of ["22004.01","22008.01"]){
    const {plan,est}=build(1,"classic","",sku);
    assert.deepEqual(codes(plan),["22004.01"],sku);
    assert.equal(plan.missingTotal,0);
    assert.deepEqual(toggles(est).map(item=>item.code),["22004.01"]);
  }
});
test("Vintage, два места — два переключателя, три и четыре в классике требуют инвертор",()=>{
  const {plan,est}=build(2);
  assert.deepEqual(codes(plan),["22004.01","22004.01"]);
  assert.equal(plan.missingTotal,0);
  assert.equal(toggles(est).reduce((sum,item)=>sum+Math.round(item.price*100),0),11912);
  for(const n of [3,4]){
    const classic=build(n).plan;
    assert.equal(classic.missingTotal,n-2);
    assert.equal(classic.relayTotal,0);
    assert.equal(classic.places.filter(p=>p.missingReason===LG.GAPS.NOT_IN_SERIES).length,n-2);
  }
});
test("Vintage, схема Реле — одно реле и замена тумблеров без дублирования в смете",()=>{
  for(const [n,cents] of [[3,17868],[4,23824]]){
    const {plan,est}=build(n,"relay");
    assert.equal(plan.relayTotal,1);
    assert.equal(plan.missingTotal,0);
    assert.deepEqual(codes(plan),Array(n).fill("22008.01"));
    assert.deepEqual(toggles(est).map(item=>item.code),Array(n).fill("22008.01"));
    assert.equal(toggles(est).reduce((sum,item)=>sum+Math.round(item.price*100),0),cents);
  }
});
test("Vintage, из латуни и воронёной стали — каждая отделка даёт свою кнопку",()=>{
  for(const suffix of ["01","03","11","12","82","88","89","90","91"]){
    const {plan,est}=build(3,"relay","","22004."+suffix);
    assert.deepEqual(codes(plan),Array(3).fill("22008."+suffix),suffix);
    assert.deepEqual(toggles(est).map(item=>item.code),Array(3).fill("22008."+suffix));
  }
});
test("Vintage, вручную назначенная кнопка сохраняется, схема проекта не подменяется",()=>{
  const {plan,est}=build(3,"classic","button");
  assert.deepEqual(codes(plan),["22004.01","22004.01","22008.01"]);
  assert.deepEqual(toggles(est).map(item=>item.code).sort(),["22004.01","22004.01","22008.01"]);
  assert.equal(plan.relayTotal,0);
});
test("Vintage, диагностика в схеме Реле сообщает, что артикул и стоимость реле не включены",()=>{
  const {plan}=build(3,"relay");
  const relayGap=plan.gaps.find(g=>g.kind===LG.GAPS.RELAY_ARTICLE);
  assert.ok(relayGap,"должно быть предупреждение RELAY_ARTICLE");
  assert.match(relayGap.text,/артикул не определён/i);
  assert.match(relayGap.text,/стоимость.*не включена/i);
  const html=LP.buildHtml(plan,{moneyShown:n=>`${Number(n).toFixed(2)} €`});
  assert.match(html,/артикул не определён/i);
  assert.match(html,/стоимость.*не включена/i);
});
test("Исключение Vintage (switch → changeover и суффикс) не переносится на другие серии",()=>{
  const fakeOther={id:999001,code:"99004.89",name:"Переключатель чужой",series:["Plana"],controlRole:"changeover",partRole:null,moduleSpan:1,functionalGroup:"Выключатели",functionalSubgroup:""};
  const fakeBtn1={id:999002,code:"99008.89",name:"Кнопка 1",series:["Plana"],controlRole:"button",partRole:null,moduleSpan:1,functionalGroup:"Выключатели",functionalSubgroup:""};
  const fakeBtn2={id:999003,code:"99008.90",name:"Кнопка 2",series:["Plana"],controlRole:"button",partRole:null,moduleSpan:1,functionalGroup:"Выключатели",functionalSubgroup:""};
  const rSwitch=LP.resolveReplacement({role:"switch",source:fakeOther},[fakeOther,fakeBtn1,fakeBtn2],{seriesOf,spanOf:cat.mechanismSpan});
  assert.equal(rSwitch.product,null,"для не-Vintage changeover не подставляется как switch");
  const rBtn=LP.resolveReplacement({role:"button",source:fakeOther},[fakeOther,fakeBtn1,fakeBtn2],{seriesOf,spanOf:cat.mechanismSpan});
  assert.equal(rBtn.product,null,"для не-Vintage неоднозначность по суффиксу не снимается");
  assert.equal(rBtn.ambiguous,true);
});

test("Vintage, усечённый каталог без парного суффикса (.89 / .90 / оба / один чужой / несколько чужих): нет тихой подмены отделки",()=>{
  const runWithCatalog=(sku,excludeCodes)=>{
    const filteredMechs=mechanisms.filter(m=>!excludeCodes.includes(String(m.code||"").trim()));
    const resFn=({role,source})=>LP.resolveReplacement({role,source},filteredMechs,{seriesOf,spanOf:cat.mechanismSpan,colorKeyOf:p=>color.colorKey(p,{keyOf:cat.facingColorKey})}).product;
    const posts=[0,1,2].map(i=>({id:"vt"+i,number:i+1,frameId:code("22672.1.01").id,wallType:"solid",
      mechanismIds:[code(sku).id],keyCrossNumbers:["Л1"],keyMechanisms:[]}));
    const places=LP.collect(posts,{product,seriesOf,controlKind});
    const plan=LBR.planByRooms({places,projectScheme:"relay",partitionKeyOf:p=>p.postId,schemeForPartition:()=>"relay",
      crossKeyOf:p=>LG.crossGroupKey(p.crossNo),plan:LG.plan,planDeps:{seriesOf,findMechanism:resFn,probeMechanism:resFn}});
    const rows=LP.rowsByPost(plan,places,LG.GAP_TEXTS);
    const boxes=products.filter(p=>p.kind==="socket_box"),supports=products.filter(p=>p.kind==="support");
    const boxOpts=q=>({...q,boxes,frameModules:q.frame.slotCount,wantedWall:q.wallType});
    const deps={product,frameProduct:product,mechanismSpan:cat.mechanismSpan,findBox:q=>fit.findBox(boxOpts(q)),
      fallbackBox:q=>fit.fallbackBox(boxOpts(q)),supportRequired:fit.supportRequired,
      resolveSupport:q=>fit.resolveSupport({...q,supports,frameModules:q.frame.slotCount,seriesOf})};
    const est=estimate.build({posts,devices:[],settings,product,frameProduct:product,postComposition:p=>post.postComposition(p,deps),
      postCost:p=>post.postCost(p,deps),lightingOf:p=>rows.get(LP.postKey(p))||[]});
    return {plan,est};
  };

  /* 1. Нет 22008.89 → 22004.89 НЕ подменяется на 22008.90 (один чужой кандидат) */
  const no89=runWithCatalog("22004.89",["22008.89"]);
  assert.deepEqual(codes(no89.plan),[null,null,null]);
  assert.equal(no89.plan.missingTotal,3);
  assert.ok(no89.plan.places.every(p=>p.missing && p.missingReason===LG.GAPS.NOT_IN_SERIES));
  assert.ok(!toggles(no89.est).some(it=>it.code==="22008.90"),"22008.90 не попадает в смету вместо .89");

  /* 2. Нет 22008.90 → 22004.90 НЕ подменяется на 22008.89 */
  const no90=runWithCatalog("22004.90",["22008.90"]);
  assert.deepEqual(codes(no90.plan),[null,null,null]);
  assert.equal(no90.plan.missingTotal,3);
  assert.ok(!toggles(no90.est).some(it=>it.code==="22008.89"),"22008.89 не попадает в смету вместо .90");

  /* 3. Нет обеих кнопок (.89 и .90) → честный пробел */
  const noBoth=runWithCatalog("22004.89",["22008.89","22008.90"]);
  assert.deepEqual(codes(noBoth.plan),[null,null,null]);
  assert.equal(noBoth.plan.missingTotal,3);

  /* 4. Прямой вызов resolveReplacement: несколько чужих кандидатов (.90 и .91 при отсутствии .89) → null */
  const src89=code("22004.89");
  const foreignTwo=[code("22008.90"),code("22008.91")];
  const rMany=LP.resolveReplacement({role:"button",source:src89},foreignTwo,{seriesOf,spanOf:cat.mechanismSpan,colorKeyOf:p=>color.colorKey(p,{keyOf:cat.facingColorKey})});
  assert.equal(rMany.product,null,"при нескольких чужих суффиксах без своего .89 — честный null");

  /* 5. Один чужой кандидат (.90 при отсутствии .89) → null */
  const rOne=LP.resolveReplacement({role:"button",source:src89},[code("22008.90")],{seriesOf,spanOf:cat.mechanismSpan,colorKeyOf:p=>color.colorKey(p,{keyOf:cat.facingColorKey})});
  assert.equal(rOne.product,null,"при одном чужом кандидате .90 без своего .89 — честный null");
});

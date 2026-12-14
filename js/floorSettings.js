/* У первого этажа остаются прежние поля проекта. У остальных параметры хранятся
   в записи этажа. Выбор в панели меняет только цель инструментов, не историю. */
(()=>{
"use strict";
function current(s,id=s.floorTarget){
  return s.floors?.find(f=>f.id===id)||s.floors?.[0];
}
function settings(s,id){
  const f=current(s,id);
  return !f||f===s.floors[0]?s:f;
}
function roomScale(s,r){
  if(!s.floors?.length)return s.pxPerMeter;
  if(r.floorId)return settings(s,r.floorId).pxPerMeter;
  // Свежий контур может быть нарисован до первого сохранения и назначения floorId.
  const room={...r};
  EPFloorGeometry.assign({rooms:[room]},s.floors);
  return settings(s,room.floorId).pxPerMeter;
}
function withinLimit(s,f,dx,dy){
  const boxes=[f.box,settings(s,f.id).planBox];
  return boxes.every(b=>!b||EPPlanUnderlay.normalize({...b,x:b.x+dx,y:b.y+dy}));
}
function atPoint(s,x,y){
  return s.floors.find(({box:b})=>x>=b.x&&x<=b.x+b.width&&y>=b.y&&y<=b.y+b.height);
}
function scaleFloor(s,x,y,allVisible){
  const selected=current(s);
  const inside=b=>b&&x>=b.x&&x<=b.x+b.width&&y>=b.y&&y<=b.y+b.height;
  const frame=atPoint(s,x,y);
  const canChoose=allVisible&&!s.scalePoints.length;
  if(frame)return canChoose||frame===selected?frame:null;
  const matches=f=>inside(settings(s,f.id).planBox);
  return matches(selected)?selected:canChoose?s.floors.find(matches)||null:null;
}
function scaleHelp(s,allVisible){
  const name=current(s)?.name||"План";
  if(s.scalePoints.length)return name+" · 2/2 · Нажмите на конец отрезка";
  return (allVisible?"На нужном этаже":name)+" · 1/2 · Нажмите на начало отрезка";
}
function showScaleStep($,s,allVisible){
  const help=$("floorScaleHelp"),button=$("floorScaleBtn"),measuring=s.tool==="scale";
  help.hidden=!measuring;
  button.textContent=measuring?"Отменить замер":"Задать масштаб";
  button.setAttribute("aria-pressed",String(measuring));
  if(measuring)help.textContent=scaleHelp(s,allVisible);
}
function meters(value){
  const text=String(value).trim().replace(",",".");
  const n=Number(text);
  return /^(?:[0-9]+[.]?[0-9]*|[.][0-9]+)$/.test(text)&&Number.isFinite(n)&&n>0?n:null;
}
function localBox(s){
  const f=current(s),p=settings(s);
  const box=p===s?(s.planLoaded?s.planBox:null):(p.plan?p.planBox||p.box:null);
  return box&&f?{...box,x:box.x-f.box.x,y:box.y-f.box.y}:box;
}
function worldBox(s,box){
  const f=current(s);
  return f?EPPlanUnderlay.normalize({...box,x:box.x+f.box.x,y:box.y+f.box.y}):box;
}
function read(f){
  const seg=f.scaleSegment;
  if(seg&&(![seg.a?.x,seg.a?.y,seg.b?.x,seg.b?.y,seg.meters].every(Number.isFinite)||seg.meters<=0))throw Error("Некорректная линейка");
  const planBox=EPPlanUnderlay.normalize(f.planBox);
  if(f.planBox&&!planBox)throw Error("Некорректное положение подложки");
  return {planBox,pxPerMeter:Number.isFinite(f.pxPerMeter)&&f.pxPerMeter>0?f.pxPerMeter:null,
    scaleSegment:seg||null,rotation:Number.isFinite(f.rotation)?f.rotation:0,
    visibility:["hide","dim"].includes(f.visibility)?f.visibility:"show"};
}
function promote(s,f,applyPlanUnderlay){
  const primary={plan:f.plan,planBox:f.planBox||f.box,planLabel:f.label,planVisibility:f.visibility};
  s.pxPerMeter=f.pxPerMeter||null;s.scaleSegment=f.scaleSegment||null;
  s.planRotation=f.rotation||0;
  f.plan=null;
  for(const key of ["planBox","scaleSegment","pxPerMeter","rotation","visibility"])delete f[key];
  applyPlanUnderlay(primary);
}
const api={scaleFloor,showScaleStep,meters,current,settings,roomScale,withinLimit,atPoint,localBox,worldBox,read,promote};
if(typeof window!=="undefined")window.EPFloorSettings=api;
if(typeof module!=="undefined"&&module.exports)module.exports=api;
})();

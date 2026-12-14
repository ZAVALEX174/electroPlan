/* Дублирование и удаление этажей локального прототипа. Геометрия остаётся
   в мировых координатах. Подложка первого этажа приходит из живого planImage. */
(()=>{
"use strict";
const KEYS=["rooms","posts","devices","walls","autoWalls","roomLines","roomFieldMemory"];
const array=(s,k)=>Array.isArray(s[k])?s[k]:[];
const clone=v=>v==null?v:JSON.parse(JSON.stringify(v));
function dependencies(){
  if(typeof module!=="undefined"&&module.exports)return {
    geometry:require("./floorGeometry.js"),copy:require("./postCopy.js"),groups:require("./lightingGroups.js"),underlay:require("./planUnderlay.js")};
  return {geometry:window.EPFloorGeometry,copy:window.EPPostCopy,groups:window.EPLightingGroups,underlay:window.EPPlanUnderlay};
}
function checked(state,id){
  if(!Array.isArray(state?.floors))throw Error("Нет списка этажей");
  const floor=state.floors.find(f=>f.id===id);
  if(!floor)throw Error("Этаж не найден");
  return floor;
}
/* Владение старых объектов вычисляем на оболочках. Исходные данные при
   дублировании сохраняются буквально, включая объекты без floorId. */
function owned(state,geometry){
  const shadow={};
  for(const key of KEYS)shadow[key]=array(state,key).map(o=>({...o}));
  geometry.assign(shadow,state.floors);
  return shadow;
}
function duplicate(state,id,mainPlan){
  const source=checked(state,id),{geometry,copy,groups,underlay}=dependencies();
  const shadow=owned(state,geometry),first=source===state.floors[0];
  const used=new Set(state.floors.map(f=>String(f.id)));
  for(const key of KEYS)array(state,key).forEach(o=>{if(o.id!=null)used.add(String(o.id))});
  function uid(base){
    const root=String(base||"object")+"_copy";let value=root,index=2;
    while(used.has(value))value=root+"_"+(index++);
    used.add(value);return value;
  }
  const floor=clone(source);floor.id=uid(source.id);floor.locked=false;
  const names=new Set(state.floors.map(f=>f.name)),root=String(source.name||"Этаж")+" (копия)";
  floor.name=root;let suffix=2;
  while(names.has(floor.name))floor.name=root+" "+suffix++;
  if(first){
    floor.plan=mainPlan||null;floor.label=state.planLabel||"";
    floor.planBox=clone(state.planBox||source.box);
    floor.pxPerMeter=state.pxPerMeter??null;floor.scaleSegment=clone(state.scaleSegment||null);
    floor.rotation=state.planRotation||0;floor.visibility=state.planVisibility||"show";
  }else{
    floor.planBox=clone(source.planBox||source.box);
  }
  const staged={floors:[...state.floors,floor]},roomIds=new Map();
  for(const key of KEYS){
    staged[key]=shadow[key].filter(o=>o.floorId===id).map(o=>{
      const item=clone(o);item.floorId=floor.id;
      if(item.id!=null){const next=uid(item.id);if(key==="rooms")roomIds.set(item.id,next);item.id=next}
      return item;
    });
  }
  for(const key of ["posts","devices"])staged[key].forEach(o=>{
    if(o.roomId!=null)o.roomId=roomIds.get(o.roomId)??null;
  });
  let number=array(state,"posts").reduce((n,p)=>Math.max(n,Number(p.number)||0),0)+1;
  const crosses=copy.newCrossNumbers(staged.posts,array(state,"posts"),groups.crossGroupKey);
  staged.posts.forEach(p=>{
    p.number=number++;
    if(Array.isArray(p.keyCrossNumbers))p.keyCrossNumbers=p.keyCrossNumbers.map(value=>{
      const key=groups.crossGroupKey(value);return key?crosses.get(key):value;
    });
  });
  const right=Math.max(...state.floors.map(f=>f.box.x+f.box.width));
  const dx=right+120-floor.box.x;
  if(!geometry.move(staged,staged.floors,floor.id,dx,0))throw Error("Не удалось разместить копию этажа");
  if(!underlay.normalize(floor.box)||(floor.planBox&&!underlay.normalize(floor.planBox)))
    throw Error("Копия этажа выходит за пределы координат плана. Переместите этажи ближе к началу холста");
  state.floors.push(floor);
  for(const key of KEYS)if(staged[key].length)state[key]=[...array(state,key),...staged[key]];
  return floor;
}
function remove(state,id){
  const floor=checked(state,id);
  if(state.floors.length<=1)throw Error("Нельзя удалить последний этаж");
  const first=floor===state.floors[0],{geometry}=dependencies(),shadow=owned(state,geometry);
  const removedIds=new Set(KEYS.flatMap(key=>array(state,key).filter((o,i)=>shadow[key][i].floorId===id).map(o=>o.id)));
  state.floors=state.floors.filter(f=>f!==floor);
  for(const key of KEYS){
    if(!Array.isArray(state[key]))continue;
    state[key]=state[key].filter((o,i)=>shadow[key][i].floorId!==id);
  }
  for(const key of ["posts","devices"])array(state,key).forEach(o=>{
    if(o.roomId!=null&&removedIds.has(o.roomId))o.roomId=null;
  });
  if(state.selected?.kind==="posts"){
    const ids=state.selected.ids.filter(value=>!removedIds.has(value));
    state.selected=ids.length>1?{kind:"posts",ids}:ids.length?{kind:"post",id:ids[0]}:null;
  }else if(state.selected&&removedIds.has(state.selected.id))state.selected=null;
  return first?state.floors[0]:null;
}
const api={duplicate,remove};
if(typeof window!=="undefined")window.EPFloorActions=api;
if(typeof module!=="undefined"&&module.exports)module.exports=api;
})();

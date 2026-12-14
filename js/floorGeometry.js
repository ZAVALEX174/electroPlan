/* Геометрия первого локального этапа этажей. Объекты пока остаются в мировых
   координатах приложения. Владение этажом явно записывается в floorId.
   assign и move изменяют переданные данные, интерфейс и расчёты здесь отсутствуют. */
(() => {
"use strict";
const EPS=1e-7;
const finite=Number.isFinite;
const point=p=>p&&finite(p.x)&&finite(p.y);
const validBox=b=>point(b)&&finite(b.width)&&finite(b.height)&&b.width>0&&b.height>0;
const list=(s,key)=>Array.isArray(s[key])?s[key]:[];
function anchor(object){
  if(Array.isArray(object.polygon)&&object.polygon.some(point)){
    const p=object.polygon.filter(point);
    return {x:(Math.min(...p.map(v=>v.x))+Math.max(...p.map(v=>v.x)))/2,
      y:(Math.min(...p.map(v=>v.y))+Math.max(...p.map(v=>v.y)))/2};
  }
  if(point(object.a)&&point(object.b))return {x:(object.a.x+object.b.x)/2,y:(object.a.y+object.b.y)/2};
  if(finite(object.seedX)&&finite(object.seedY))return {x:object.seedX,y:object.seedY};
  return point(object)?object:null;
}
function owner(object,floors){
  const p=anchor(object);
  if(p){
    const inside=(f,margin)=>p.x>=f.box.x+margin&&p.x<=f.box.x+f.box.width-margin&&
      p.y>=f.box.y+margin&&p.y<=f.box.y+f.box.height-margin;
    const strict=floors.find(f=>inside(f,EPS));
    if(strict)return strict.id;
    const border=floors.find(f=>inside(f,-EPS));
    if(border)return border.id;
  }
  // Старая разметка может выходить за изображение и всё равно принадлежит первому этажу.
  return floors[0]?.id;
}
function assign(state,floors){
  const usable=(Array.isArray(floors)?floors:[]).filter(f=>f&&f.id&&validBox(f.box));
  if(!state||!usable.length)return state;
  const ids=new Set(usable.map(f=>f.id));
  const set=(object,fallback)=>{
    if(object&&!ids.has(object.floorId))object.floorId=fallback||owner(object,usable);
  };
  list(state,"rooms").forEach(r=>set(r));
  const roomFloors=new Map(list(state,"rooms").map(r=>[r.id,r.floorId]));
  for(const key of ["posts","devices"])list(state,key).forEach(o=>{
    if(ids.has(o.floorId))return;
    // Как и у привязки к комнате, точка постановки — центр значка поста.
    const center=key==="posts"&&point(o)?{x:o.x+12,y:o.y+12}:o;
    set(o,roomFloors.get(o.roomId)||owner(center,usable));
  });
  for(const key of ["walls","autoWalls","roomLines","roomFieldMemory"])list(state,key).forEach(o=>set(o));
  return state;
}
function canMove(floors,id,dx,dy){
  if(!Array.isArray(floors)||!finite(dx)||!finite(dy))return false;
  const target=floors.find(f=>f?.id===id);
  if(!target||!validBox(target.box))return false;
  const b={...target.box,x:target.box.x+dx,y:target.box.y+dy};
  if(!point(b))return false;
  return !floors.some(f=>f!==target&&validBox(f?.box)&&
    b.x<f.box.x+f.box.width-EPS&&b.x+b.width>f.box.x+EPS&&
    b.y<f.box.y+f.box.height-EPS&&b.y+b.height>f.box.y+EPS);
}
function move(state,floors,id,dx,dy){
  if(!state||!canMove(floors,id,dx,dy))return false;
  if(!dx&&!dy)return true;
  assign(state,floors);
  const floor=floors.find(f=>f.id===id),shifted=new WeakMap();
  const shift=p=>{
    if(!point(p))return p;
    if(!shifted.has(p))shifted.set(p,{...p,x:p.x+dx,y:p.y+dy});
    return shifted.get(p);
  };
  const shiftedObjects=new WeakSet();
  const entity=o=>{
    if(!o||shiftedObjects.has(o))return;
    shiftedObjects.add(o);
    if(point(o)){o.x+=dx;o.y+=dy}
    if(finite(o.seedX)&&finite(o.seedY)){o.seedX+=dx;o.seedY+=dy}
    if(Array.isArray(o.polygon))o.polygon=o.polygon.map(shift);
    if(o.a)o.a=shift(o.a);
    if(o.b)o.b=shift(o.b);
  };
  const oldBox=floor.box;
  floor.box={...oldBox,x:oldBox.x+dx,y:oldBox.y+dy};
  for(const key of ["rooms","posts","devices","walls","autoWalls","roomLines","roomFieldMemory"])
    list(state,key).filter(o=>o.floorId===id).forEach(entity);
  if(floor.planBox)floor.planBox={...floor.planBox,x:floor.planBox.x+dx,y:floor.planBox.y+dy};
  if(floor.scaleSegment)entity(floor.scaleSegment);
  // В текущем приложении основная подложка и её линейка остаются в state.
  if(id===floors[0]?.id){
    if(state.planBox===oldBox)state.planBox=floor.box;
    else if(validBox(state.planBox))state.planBox={...state.planBox,x:state.planBox.x+dx,y:state.planBox.y+dy};
    if(state.scaleSegment)entity(state.scaleSegment);
  }
  return true;
}
const api={assign,move,canMove};
if(typeof window!=="undefined")window.EPFloorGeometry=api;
if(typeof module!=="undefined"&&module.exports)module.exports=api;
})();

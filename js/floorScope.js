/* Границы пересборки. Имена комнат и расстояние между картинками не задают этаж. */
(()=>{
"use strict";
function select(state,id=state.floorTarget){
  const floors=state.floors;
  if(!floors?.length)return null;
  const floor=floors.find(f=>f.id===id)||floors[0];
  const owns=item=>item.floorId===floor.id;
  const local=items=>(items||[]).filter(owns);
  const other=items=>(items||[]).filter(item=>!owns(item));
  const tag=item=>({...item,floorId:floor.id});
  return {floor,owns,local,other,tag};
}
function at(state,x,y){
  const f=state.floors?.find(({box:b})=>x>=b.x&&x<=b.x+b.width&&y>=b.y&&y<=b.y+b.height);
  return f?.id;
}
function reconcile(scope,oldRooms,targets,memory,carry,geom){
  const result=carry.reconcile(oldRooms,targets,scope.local(memory),geom);
  return {...result,memory:[...scope.other(memory),...result.memory.map(scope.tag)]};
}
function sync(state,room,after,engine){
  const scope=select(state,room.floorId);
  const next=engine.sync(scope.local(state.rooms),scope.local(state.roomLines),room.id,room.polygon,after);
  if(!next.accepted||!next.synced)return next;
  const rooms=new Map(next.rooms.map(r=>[r.id,r]));
  // Обработчик перетаскивания сопоставляет комнаты с SVG по исходному порядку.
  return {...next,rooms:state.rooms.map(r=>rooms.get(r.id)||r),
    lines:[...scope.other(state.roomLines),...next.lines.map(scope.tag)]};
}
function context(ctx,id){
  if(!id)return ctx;
  if(!ctx.byFloor.has(id)){
    const same=o=>o.floorId===id;
    ctx.byFloor.set(id,{polyRooms:ctx.polyRooms.filter(same),gridRooms:ctx.gridRooms.filter(same),
      map:ctx.map,walls:ctx.walls.filter(same)});
  }
  return ctx.byFloor.get(id);
}
const api={select,at,reconcile,sync,context};
if(typeof window!=="undefined")window.EPFloorScope=api;
if(typeof module!=="undefined"&&module.exports)module.exports=api;
})();

/* Ссылки между этажами используют ключ проходной из расчёта. Название — только подпись. */
(()=>{
"use strict";
const lighting=typeof window==="undefined"?require("./lightingGroups.js"):window.EPLightingGroups;
function locations(state){
  const floors=new Map(state.floors.map(f=>[f.id,f.name]));
  const rooms=new Map(state.rooms.map(r=>[r.id,r]));
  return new Map(state.posts.map(p=>{
    const room=rooms.get(p.roomId);
    const floorId=p.floorId||room?.floorId;
    return [p.id,{id:p.id,number:p.number,floorId,floor:floors.get(floorId),room:room?.name}];
  }));
}
function routes(entries){
  const groups=new Map();
  for(const entry of entries){
    const key=lighting.crossGroupKey(entry.cross);
    if(!key||!entry.floorId)continue;
    if(!groups.has(key))groups.set(key,new Map());
    groups.get(key).set(entry.id,entry);
  }
  const result=new Map();
  for(const posts of groups.values()){
    const places=[...posts.values()].sort((a,b)=>a.number-b.number);
    if(new Set(places.map(p=>p.floorId)).size<2)continue;
    for(const source of places){
      if(!result.has(source.id))result.set(source.id,[]);
      result.get(source.id).push({cross:lighting.normalizeGroup(source.cross),
        peers:places.filter(p=>p.id!==source.id)});
    }
  }
  return result;
}
function preview(rows){
  const links=routes(rows.map(row=>({...row.place,cross:row.crossInput.value})));
  for(const row of rows){
    const group=links.get(row.postId)?.find(g=>lighting.crossGroupKey(g.cross)===lighting.crossGroupKey(row.crossInput.value));
    row.hint.hidden=!group;
    row.hint.textContent=group?"Также управляют · "+group.peers.map(p=>p.floor+" · № "+p.number).join(", "):"";
  }
}
function render({state,nav,canvas,keySlotKind,jump}){
  if(!nav)return;
  nav.replaceChildren();nav.hidden=true;
  canvas.querySelectorAll(".light-peer").forEach(el=>el.classList.remove("light-peer"));
  if(state.floors.length<2||state.selected?.kind!=="post")return;
  const places=locations(state);
  const entries=[];
  for(const p of state.posts){
    if(!Array.isArray(p.keyCrossNumbers))continue;
    p.keyCrossNumbers.forEach((cross,i)=>{
      if(lighting.crossGroupKey(cross)&&keySlotKind(p.mechanismIds?.[i])===true)entries.push({...places.get(p.id),cross});
    });
  }
  const groups=routes(entries).get(state.selected.id);
  if(!groups)return;
  const ids=new Set();
  for(const group of groups){
    const title=document.createElement("strong");
    title.textContent="Проходная № "+group.cross+" · перейти к посту";
    nav.append(title);
    for(const p of group.peers){
      ids.add(String(p.id));
      const button=document.createElement("button");
      button.type="button";
      button.textContent=p.floor+" · Пост № "+p.number;
      button.title="Перейти к посту № "+p.number+" · "+p.floor+(p.room?" · "+p.room:"");
      button.onclick=()=>jump(p.id);
      nav.append(button);
    }
  }
  canvas.querySelectorAll(".plan-icon.post").forEach(el=>{
    if(ids.has(el.dataset.id))el.classList.add("light-peer");
  });
  nav.hidden=false;
}
function focus(id,ctx){
  const {state,floorUI,selectEntity,view,viewportCenter,setView,updateZoomUi,scheduleSave}=ctx;
  const post=state.posts.find(p=>p.id===id);
  if(!post)return;
  floorUI.highlight(locations(state).get(id).floorId);
  selectEntity("post",id);
  const v=view(),center=viewportCenter();
  v.scale=Math.max(v.scale,1);
  const point=EPViewport.worldToScreen({x:post.x+ctx.half,y:post.y+ctx.half},v);
  setView({...v,panX:v.panX+center.x-point.x,panY:v.panY+center.y-point.y});
  updateZoomUi(false);scheduleSave();
}
const api={locations,routes,preview,render,focus};
if(typeof window!=="undefined")window.EPFloorLighting=api;
if(typeof module!=="undefined"&&module.exports)module.exports=api;
})();

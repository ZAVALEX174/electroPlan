/* Согласованная правка контура комнаты и исходной разметки. Чистый модуль:
   одна операция над вершиной, точное соответствие рёбер, без поиска ближайших узлов.
   accepted=false означает, что исходная топология неоднозначна и правку следует отменить. */
(function(){
"use strict";
const EPS=1e-5;
const point=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y);
const same=(a,b)=>point(a)&&point(b)&&Math.abs(a.x-b.x)<=EPS&&Math.abs(a.y-b.y)<=EPS;
const copy=p=>({x:p.x,y:p.y});
const edge=(l,a,b)=>same(l.a,a)&&same(l.b,b)||same(l.a,b)&&same(l.b,a);
function overlaps(a,b,c,d){
  const dx=b.x-a.x,dy=b.y-a.y,len=Math.hypot(dx,dy);
  if(len<=EPS||Math.abs((c.x-a.x)*dy-(c.y-a.y)*dx)>EPS*len||Math.abs((d.x-a.x)*dy-(d.y-a.y)*dx)>EPS*len)return false;
  const t=p=>((p.x-a.x)*dx+(p.y-a.y)*dy)/(len*len),u=t(c),v=t(d);
  return Math.min(1,Math.max(u,v))-Math.max(0,Math.min(u,v))>EPS/len;
}
const shares=(poly,edges)=>poly.some((p,k)=>edges.some(([a,b])=>overlaps(a,b,p,poly[(k+1)%poly.length])));
function simple(poly){
  const validator=typeof module!=="undefined"&&module.exports?require("./roomLineRepair.js"):window.EPRoomLineRepair;
  return !!validator&&validator.simple(poly);
}
function interior(p,a,b){
  const dx=b.x-a.x,dy=b.y-a.y,len=dx*dx+dy*dy;
  if(len<=EPS*EPS)return false;
  const t=((p.x-a.x)*dx+(p.y-a.y)*dy)/len;
  return t>EPS&&t<1-EPS&&Math.abs((p.x-a.x)*dy-(p.y-a.y)*dx)<=EPS*Math.sqrt(len);
}
function edit(before,after){
  if(!Array.isArray(before)||!Array.isArray(after)||before.length<3||after.length<3||!before.every(point)||!after.every(point))return null;
  if(before.length===after.length){
    const changed=[];
    before.forEach((p,i)=>{if(!same(p,after[i]))changed.push(i)});
    return changed.length===0?{kind:"none"}:changed.length===1?{kind:"move",i:changed[0]}:null;
  }
  const add=after.length===before.length+1,del=before.length===after.length+1;
  if(!add&&!del)return null;
  const longer=add?after:before,shorter=add?before:after;
  for(let i=0;i<longer.length;i++){
    if(shorter.every((p,j)=>same(p,longer[j<i?j:j+1])))return {kind:add?"add":"delete",i};
  }
  return null;
}
/* Сохраняем номер исходной стороны при каждом разрезе. Операции выполняются
   в порядке обхода контура, поэтому индекс уже учитывает предыдущие вставки. */
function changedRoom(room,polygon,insertions,removed){
  const next={...room,polygon};
  if(!room.edgeWalls||(!insertions.length&&removed==null))return next;
  const walls=typeof module!=="undefined"&&module.exports?require("./wallSegments.js"):window.EPWallSegments;
  let marks=room.edgeWalls,n=room.polygon.length;
  for(const index of insertions){
    marks=walls.shiftEdgeWallsOnInsert(marks,(index+n-1)%n,n);
    // Вставка перед первой вершиной меняет начало циклического списка.
    if(index===0&&marks)marks=Object.fromEntries(Object.entries(marks).map(([k,v])=>[(Number(k)+1)%(n+1),v]));
    n++;
  }
  if(removed!=null)marks=walls.shiftEdgeWallsOnDelete(marks,removed,n);
  if(marks)next.edgeWalls=marks;
  else delete next.edgeWalls;
  return next;
}
function sync(rooms,lines,roomId,before,after){
  const reject=reason=>({rooms,lines,accepted:false,synced:false,reason});
  if(!Array.isArray(rooms)||!Array.isArray(lines)||lines.some(l=>!l||!point(l.a)||!point(l.b)))return reject("invalid-input");
  const target=rooms.find(r=>r.id===roomId),op=edit(before,after);
  if(!target||!op)return reject("unsupported-edit");
  if(!simple(after))return reject("invalid-polygon");
  const targetRooms=()=>rooms.map(r=>r===target?{...r,polygon:after.map(copy)}:r);
  const unlinked=reason=>({rooms:targetRooms(),lines,accepted:true,synced:false,reason});
  if(op.kind==="none")return {rooms:targetRooms(),lines,accepted:true,synced:true};
  if(target.roomSource!=="lines")return unlinked("unlinked-room");
  const exact=(a,b)=>lines.map((l,i)=>edge(l,a,b)?i:-1).filter(i=>i>=0);
  const n=before.length,i=op.i;
  let nextLines,transform,affectedEdges;
  if(op.kind==="move"){
    const old=before[i],next=after[i],prev=before[(i+n-1)%n],following=before[(i+1)%n];
    const incident=lines.filter(l=>same(l.a,old)||same(l.b,old));
    if(!incident.length)return unlinked("unlinked-vertex");
    if(exact(prev,old).length!==1||exact(old,following).length!==1)return reject("unmatched-edges");
    affectedEdges=[[prev,old],[old,following]];
    /* Два различных узла графа нельзя молча склеить перетаскиванием. */
    if(lines.some(l=>[l.a,l.b].some(p=>same(p,next)&&!same(p,old))))return reject("node-collision");
    nextLines=lines.map(l=>{
      const a=same(l.a,old),b=same(l.b,old);
      return a||b?{...l,a:a?copy(next):l.a,b:b?copy(next):l.b}:l;
    });
    transform=(poly,insertions)=>{
      const result=[];
      poly.forEach((p,k)=>{
        result.push(same(p,old)?copy(next):p);
        /* В соседнем контуре узлы могли исчезнуть при упрощении прямой стены.
           Восстанавливаем оба конца общего ребра, иначе его наклон станет другим. */
        const q=poly[(k+1)%poly.length],dx=q.x-p.x,dy=q.y-p.y;
        [prev,old,following].filter(v=>interior(v,p,q))
          .sort((a,b)=>(a.x-b.x)*dx+(a.y-b.y)*dy)
          .forEach(v=>{insertions.push(result.length);result.push(same(v,old)?copy(next):copy(v))});
      });
      return result;
    };
  }else if(op.kind==="add"){
    const prev=after[(i+after.length-1)%after.length],next=after[(i+1)%after.length],added=after[i];
    const indices=exact(prev,next);
    if(!indices.length)return unlinked("unlinked-edge");
    if(indices.length!==1)return reject("ambiguous-edge");
    affectedEdges=[[prev,next]];
    if(lines.some(l=>same(l.a,added)||same(l.b,added)))return reject("node-collision");
    const at=indices[0],source=lines[at],ids=new Set(lines.map(l=>l.id));
    let id=String(source.id||"rline")+"_split",suffix=1;
    while(ids.has(id))id=String(source.id||"rline")+"_split_"+(suffix++);
    nextLines=lines.slice();
    nextLines.splice(at,1,{...source,b:copy(added)},{...source,id,a:copy(added)});
    transform=(poly,insertions)=>{
      const result=[];
      poly.forEach((p,k)=>{result.push(p);if(edge({a:p,b:poly[(k+1)%poly.length]},prev,next)){insertions.push(result.length);result.push(copy(added))}});
      return result;
    };
  }else{
    const old=before[i],prev=before[(i+n-1)%n],next=before[(i+1)%n];
    const first=exact(prev,old),second=exact(old,next);
    const incident=lines.filter(l=>same(l.a,old)||same(l.b,old));
    if(!incident.length)return unlinked("unlinked-vertex");
    if(first.length!==1||second.length!==1||incident.length!==2)return reject("junction-delete");
    if(exact(prev,next).length)return reject("ambiguous-edge");
    affectedEdges=[[prev,old],[old,next]];
    for(const r of rooms){
      if(r===target||r.roomSource!=="lines"||!Array.isArray(r.polygon))continue;
      const poly=r.polygon;
      if(!shares(poly,affectedEdges))continue;
      if(!poly.some(p=>same(p,old)))return reject("unmatched-neighbour");
      for(let k=0;k<poly.length;k++)if(same(poly[k],old)){
        if(poly.length<=3||!edge({a:poly[(k+poly.length-1)%poly.length],b:poly[(k+1)%poly.length]},prev,next))return reject("shared-delete");
      }
    }
    nextLines=lines.filter((l,k)=>k!==second[0]).map(l=>l===lines[first[0]]?{...l,a:copy(prev),b:copy(next)}:l);
    transform=poly=>poly.filter(p=>!same(p,old));
  }
  if(op.kind==="move"&&rooms.some(r=>r!==target&&r.roomSource==="lines"&&Array.isArray(r.polygon)&&shares(r.polygon,affectedEdges)&&r.polygon.some(p=>affectedEdges.some(([a,b])=>interior(p,a,b)))))return reject("unmatched-neighbour");
  if(op.kind==="add"&&rooms.some(r=>r!==target&&r.roomSource==="lines"&&Array.isArray(r.polygon)&&shares(r.polygon,affectedEdges)&&!r.polygon.some((p,k)=>edge({a:p,b:r.polygon[(k+1)%r.polygon.length]},affectedEdges[0][0],affectedEdges[0][1]))))return reject("unmatched-neighbour");
  const nextRooms=rooms.map(r=>{
    if(r===target)return changedRoom(r,after.map(copy),op.kind==="add"?[i]:[],op.kind==="delete"?i:null);
    if(r.roomSource!=="lines"||!Array.isArray(r.polygon))return r;
    const shared=shares(r.polygon,affectedEdges);
    if(!shared)return r;
    const insertions=[];
    const polygon=transform(r.polygon,insertions);
    if(polygon.length===r.polygon.length&&polygon.every((p,k)=>same(p,r.polygon[k])))return r;
    const removed=op.kind==="delete"?r.polygon.findIndex(p=>same(p,before[i])):null;
    return changedRoom(r,polygon,insertions,removed);
  });
  if(nextRooms.some((r,i)=>r!==rooms[i]&&!simple(r.polygon)))return reject("invalid-neighbour");
  return {rooms:nextRooms,lines:nextLines,accepted:true,synced:true};
}
/* Удалённая целиком разметка не должна блокировать ручную правку комнаты.
   Для частичного совпадения проверяем конкретный узел через sync. */
function linked(poly,lines,floorId){
  return lines.some(l=>(!floorId||l.floorId===floorId)&&poly.some((p,i)=>same(p,l.a)||same(p,l.b)||overlaps(p,poly[(i+1)%poly.length],l.a,l.b)));
}
const api={sync,linked};
if(typeof window!=="undefined")window.EPRoomLineSync=api;
if(typeof module!=="undefined"&&module.exports)module.exports=api;
})();

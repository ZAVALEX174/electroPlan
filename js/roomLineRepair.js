/* Однозначное восстановление одного старого разошедшегося угла отдельной комнаты.
   Контур комнаты остаётся источником истины. Общие границы и сложная разметка пропускаются. */
(function(){
"use strict";
const EPS=1e-5;
const valid=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y);
const same=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y)<=EPS;
const cross=(a,b,c)=>(b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x);
function on(p,a,b){
  const len=Math.hypot(b.x-a.x,b.y-a.y);
  return len>EPS&&Math.abs(cross(a,b,p))<=EPS*len&&p.x>=Math.min(a.x,b.x)-EPS&&p.x<=Math.max(a.x,b.x)+EPS&&p.y>=Math.min(a.y,b.y)-EPS&&p.y<=Math.max(a.y,b.y)+EPS;
}
function intersects(a,b,c,d){
  const ab1=cross(a,b,c),ab2=cross(a,b,d),cd1=cross(c,d,a),cd2=cross(c,d,b);
  return (ab1*ab2<0&&cd1*cd2<0)||on(a,c,d)||on(b,c,d)||on(c,a,b)||on(d,a,b);
}
function simple(p){
  if(p.length<3||!p.every(valid))return false;
  for(let i=0;i<p.length;i++){
    const a=p[(i+p.length-1)%p.length],b=p[i],c=p[(i+1)%p.length];
    if(on(c,a,b)||on(a,b,c))return false;
  }
  for(let i=0;i<p.length;i++)for(let j=i+1;j<p.length;j++){
    if(same(p[i],p[j]))return false;
    if(j===i+1||(i===0&&j===p.length-1))continue;
    if(intersects(p[i],p[(i+1)%p.length],p[j],p[(j+1)%p.length]))return false;
  }
  return Math.abs(p.reduce((a,v,i)=>a+v.x*p[(i+1)%p.length].y-v.y*p[(i+1)%p.length].x,0))>EPS;
}
function boundariesTouch(a,b){
  return a.some((p,i)=>b.some((q,j)=>intersects(p,a[(i+1)%a.length],q,b[(j+1)%b.length])));
}
function repair(rooms,lines){
  if(!Array.isArray(rooms)||!Array.isArray(lines)||lines.some(l=>!l||!valid(l.a)||!valid(l.b)))return lines;
  if(!rooms.some(r=>r?.roomSource==="lines"&&r.edited===true&&r.autoPolygon===false))return lines;
  const nodes=[],edges=[];
  function node(p){
    const matches=nodes.map((n,i)=>same(n.p,p)?i:-1).filter(i=>i>=0);
    if(matches.length>1)return -1;
    if(matches.length)return matches[0];
    nodes.push({p,edges:[]});return nodes.length-1;
  }
  for(let i=0;i<lines.length;i++){
    const a=node(lines[i].a),b=node(lines[i].b);
    if(a<0||b<0||a===b)return lines;
    edges.push([a,b]);nodes[a].edges.push(i);nodes[b].edges.push(i);
  }
  const proposals=[];
  for(const room of rooms){
    const poly=room&&room.polygon;
    if(room?.roomSource!=="lines"||room.autoPolygon!==false||room.edited!==true||!Array.isArray(poly)||!simple(poly))continue;
    const matched=poly.map(p=>nodes.map((n,i)=>same(n.p,p)?i:-1).filter(i=>i>=0));
    if(matched.some(m=>m.length>1)||matched.filter(m=>!m.length).length!==1)continue;
    const missing=matched.findIndex(m=>!m.length),start=matched.find(m=>m.length)[0],component=new Set([start]),todo=[start];
    while(todo.length){
      const n=todo.pop();
      for(const e of nodes[n].edges)for(const v of edges[e])if(!component.has(v)){component.add(v);todo.push(v)}
    }
    if(component.size!==poly.length||[...component].some(n=>nodes[n].edges.length!==2))continue;
    const known=new Set(matched.flat()),unmatched=[...component].filter(n=>!known.has(n));
    if(unmatched.length!==1||known.size!==poly.length-1||[...known].some(n=>!component.has(n)))continue;
    const old=unmatched[0],order=matched.map((m,i)=>i===missing?old:m[0]);
    if(!order.every((n,i)=>nodes[n].edges.some(e=>edges[e].includes(order[(i+1)%order.length]))))continue;
    const componentEdges=new Set([...component].flatMap(n=>nodes[n].edges));
    const oldPoly=order.map(n=>nodes[n].p);
    if(!simple(oldPoly))continue;
    // Учитываем и пересечения в середине отрезка, где явного узла графа ещё нет.
    if(lines.some((l,j)=>!componentEdges.has(j)&&
      (boundariesTouch([l.a,l.b],oldPoly)||boundariesTouch([l.a,l.b],poly))))continue;
    if(rooms.some(other=>other!==room&&Array.isArray(other?.polygon)&&other.polygon.length>1&&other.polygon.every(valid)&&(boundariesTouch(other.polygon,oldPoly)||boundariesTouch(other.polygon,poly))))continue;
    proposals.push({node:old,to:poly[missing]});
  }
  if(!proposals.length)return lines;
  // Два ручных контура, претендующих на один узел, делают восстановление неоднозначным.
  const accepted=proposals.filter(p=>proposals.filter(q=>q.node===p.node).length===1);
  if(!accepted.length)return lines;
  return lines.map((line,i)=>{
    const a=accepted.find(p=>p.node===edges[i][0]),b=accepted.find(p=>p.node===edges[i][1]);
    return a||b?{...line,a:a?{...a.to}:line.a,b:b?{...b.to}:line.b}:line;
  });
}
const api={repair,simple};
if(typeof window!=="undefined")window.EPRoomLineRepair=api;
if(typeof module!=="undefined"&&module.exports)module.exports=api;
})();

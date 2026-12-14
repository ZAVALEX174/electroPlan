/* Меняем только рабочую область. Координаты содержимого остаются мировыми. */
(()=>{
"use strict";
function bounds(b,side,dx,dy){
  const minW=Math.min(48,b.width),minH=Math.min(48,b.height);
  const x=side.includes("w")?Math.min(dx,b.width-minW):0;
  const y=side.includes("n")?Math.min(dy,b.height-minH):0;
  return {x:b.x+x,y:b.y+y,
    width:side.includes("e")?Math.max(minW,b.width+dx):b.width-x,
    height:side.includes("s")?Math.max(minH,b.height+dy):b.height-y};
}
function commit(state,f,box){
  if(f.locked||!state.floors.includes(f)||Object.keys(box).every(key=>box[key]===f.box[key]))return false;
  EPFloorGeometry.assign(state,state.floors);
  // Старые дополнительные этажи использовали рамку как неявное положение картинки.
  const primary=f===state.floors[0],target=primary?state:f;
  if((primary?state.planLoaded:f.plan)&&!target.planBox)target.planBox={...f.box};
  f.box=box;
  return true;
}
function attach(frame,f,ctx){
  const {state,clientToWorld,position,updateStatus,toast}=ctx;
  function start(e){
    e.stopPropagation();
    if(e.button!==0||!e.isPrimary||f.locked||!ctx.ready())return;
    e.preventDefault();
    const node=e.currentTarget,side=node.dataset.side,initial=f.box;
    const origin=clientToWorld(e.clientX,e.clientY);
    let box=initial,blocked=false;
    node.setPointerCapture(e.pointerId);
    frame.classList.add("is-moving");
    function move(ev){
      if(ev.pointerId!==e.pointerId)return;
      const p=clientToWorld(ev.clientX,ev.clientY);
      box=bounds(initial,side,Math.round(p.x-origin.x),Math.round(p.y-origin.y));
      const floors=state.floors.map(item=>item===f?{...f,box}:item);
      blocked=!EPPlanUnderlay.normalize(box)||!EPFloorGeometry.canMove(floors,f.id,0,0);
      frame.classList.toggle("is-blocked",blocked);
      position(frame,box);
      updateStatus(blocked?"Рамка выходит за границы или пересекает соседний этаж":
        f.name+" · меняется только рамка · Esc — отменить");
    }
    function key(ev){
      if(ev.key!=="Escape")return;
      ev.preventDefault();ev.stopPropagation();stop(ev);
    }
    function stop(ev){
      if(ev.pointerId!==undefined&&ev.pointerId!==e.pointerId)return;
      node.onpointermove=node.onpointerup=node.onpointercancel=node.onlostpointercapture=null;
      window.removeEventListener("keydown",key,true);
      if(node.hasPointerCapture(e.pointerId))node.releasePointerCapture(e.pointerId);
      frame.classList.remove("is-moving","is-blocked");
      if(ev.type==="pointerup"&&state.floors.includes(f)&&f.box===initial){
        if(blocked)toast("Проверьте границы холста и пересечение этажей");
        else if(commit(state,f,box))ctx.save();
      }
      position(frame,f.box);
      updateStatus();
    }
    node.onpointermove=move;
    node.onpointerup=node.onpointercancel=node.onlostpointercapture=stop;
    window.addEventListener("keydown",key,true);
  }
  for(const side of ["n","s","w","e","nw","ne","sw","se"]){
    const node=document.createElement("div");
    node.className="floor-size";node.dataset.side=side;
    node.title="Потяните, чтобы изменить границы этажа. Содержимое останется на месте";
    node.onpointerdown=start;
    node.onclick=node.ondblclick=node.onmousedown=e=>e.stopPropagation();
    frame.append(node);
  }
}
const api={attach,bounds,commit};
if(typeof window!=="undefined")window.EPFloorFrame=api;
if(typeof module!=="undefined"&&module.exports)module.exports=api;
})();

/* Локальный просмотр этажей. Главный чертёж по-прежнему обслуживает planImage.
   Рамка этажа и рамка самой подложки различаются при ручной подгонке. */
(()=>{
"use strict";
function restore(raw){
  if(!Array.isArray(raw))throw Error("Некорректный список этажей");
  const ids=new Set();
  return raw.map((f,i)=>{
    const box=EPPlanUnderlay.normalize(f?.box);
    if(!box||typeof f.id!=="string"||!f.id||ids.has(f.id))throw Error("Некорректная рамка или номер этажа");
    ids.add(f.id);
    if(f.plan&&!/^data:image\/[a-z0-9.+-]+[;,]/i.test(f.plan))throw Error("У этажа нет локального изображения");
    return {...(i?EPFloorSettings.read(f):{}),id:f.id,name:String(f.name||"Этаж "+(i+1)).slice(0,100),box,
      locked:!!f.locked,plan:i?f.plan||null:null,label:String(f.label||"")};
  });
}
function corners(floors){
  return floors.flatMap(({box:b})=>[{x:b.x,y:b.y},{x:b.x+b.width,y:b.y+b.height}]);
}
function position(node,b){
  Object.assign(node.style,{left:b.x+"px",top:b.y+"px",width:b.width+"px",height:b.height+"px"});
}
function button(text,title,fn){
  const b=document.createElement("button");
  b.type="button";b.textContent=text;b.title=title;b.setAttribute("aria-label",title);
  b.onclick=e=>{e.stopPropagation();fn(e)};
  return b;
}
function attach(ctx){
  const {$,state,canvas,canvasScroll,clientToWorld,setView,updateZoomUi,flushPendingRoomBuild,
    setTool,toast,markCanvasUsed,fitToScreen,scheduleSave,persistProject,updateStatus,finish}=ctx;
  let active=null,busy=false;
  const tabs=$("floorTabs"),images=$("floorImages"),handles=$("floorHandles");
  const parts=new Map();
  function highlight(id){
    active=id;
    const target=id||EPFloorSettings.current(state)?.id||null;
    const changed=target!==state.floorTarget;
    if(changed){
      flushPendingRoomBuild();
      if(state.tool==="scale")state.scalePoints=[];
      if(state.roomLinePoints.length){ctx.finishRoomLineChain();ctx.drawRoomLines()}
      if(state.wallPoints.length){state.wallPoints=[];ctx.drawWalls()}
    }
    state.floorTarget=target;
    $("floorTarget").value=target||"";
    const floor=EPFloorSettings.current(state);
    $("floorMarkupHint").hidden=!floor;
    $("floorMarkupHint").textContent=floor?"Этаж для работы с разметкой — "+floor.name:"";
    if(changed)ctx.syncSettings(true);
    for(const [key,item] of parts){
      item.tab.setAttribute("aria-pressed",String(key===id));
      item.frame?.classList.toggle("is-focused",key===id);
    }
  }
  function focus(f){
    if(state.tool==="scale")state.scalePoints=[];
    highlight(f?.id||null);
    if(state.tool==="scale")ctx.renderScaleRuler();
    if(!f){fitToScreen();return}
    const rect=canvasScroll.getBoundingClientRect();
    setView(EPViewport.fitView(EPViewport.bounds(corners([f])),rect.width,rect.height,
      {padding:54,minScale:EPConfig.viewMinScale,maxScale:EPConfig.viewMaxScale,angle:state.worldAngle||0}));
    updateZoomUi(true);scheduleSave();
  }
  function manage(f){
    if(f)focus(f);
    $("panePlan").open=true;
    const panel=$("panePlan").closest(".left-panel");
    if(panel?.closest(".workspace")?.hasAttribute("data-left-collapsed"))$("leftDockToggle")?.click();
    $("floorTools").scrollIntoView({block:"nearest"});
    if(f)$("floorTarget").focus({preventScroll:true});
  }
  function changeFloor(removing){
    if(busy)return;
    const floors=state.floors;
    if(removing&&floors.length<2)return;
    flushPendingRoomBuild();ctx.flushRoomDraft();
    const wasSingle=!floors.length;
    if(wasSingle)floors.push({id:"floor-1",name:"Этаж 1",box:EPPlanUnderlay.resolve(state.planBox,canvas.clientWidth,canvas.clientHeight),plan:null,label:"",locked:false});
    const f=EPFloorSettings.current(state);
    if(removing){
      const count=items=>items.filter(o=>o.floorId===f.id).length;
      if(!window.confirm("Удалить этаж «"+f.name+"» вместе с подложкой и разметкой?\nКомнат — "+count(state.rooms)+", постов — "+count(state.posts)+". Смета будет пересчитана.\nДействие можно отменить (Ctrl+Z)."))return;
    }
    setTool("select");
    try{
      let selected;
      if(removing){
        const first=EPFloorActions.remove(state,f.id);
        if(first)ctx.promote(first);
        selected=state.floors[0];
      }else selected=EPFloorActions.duplicate(state,f.id,state.planLoaded?$("planImage").src:null);
      EPFloorGeometry.assign(state,state.floors);
      state.selected=null;
      active=selected.id;state.floorTarget=selected.id;
      render();finish();fitToScreen();
      toast(removing?"Этаж удалён · Ctrl+Z для отмены":"Создан этаж «"+selected.name+"»");
    }catch(error){
      if(wasSingle&&floors.length===1)floors.pop();
      toast(error.message);
    }
  }
  $("floorTarget").onchange=e=>manage(EPFloorSettings.current(state,e.target.value));
  $("duplicateFloor").onclick=()=>changeFloor(false);
  $("removeFloor").onclick=()=>changeFloor(true);
  function rename(f){
    const value=window.prompt("Название этажа",f.name)?.trim().slice(0,80);
    if(!value||value===f.name)return;
    f.name=value;render();persistProject();
  }
  // Временное смещение элементов холста. Данные и история меняются только на отпускании.
  function previewNodes(f){
    const members=new Set([...state.posts,...state.rooms,...state.devices]
      .filter(o=>o.floorId===f.id).map(o=>String(o.id)));
    const nodes=[...canvas.querySelectorAll(".plan-icon,.room-label,.room-poly")]
      .filter(el=>members.has(el.dataset.id||el.dataset.roomId));
    if(f===state.floors[0])nodes.push($("planImage"),$("detectSvg"));
    else nodes.push(parts.get(f.id).layer);
    if(state.floorTarget===f.id)nodes.push($("scaleSvg"));
    $("markupSvg").querySelectorAll(".room-line").forEach((el,i)=>{
      if(state.roomLines[i]?.floorId===f.id)nodes.push(el);
    });
    const walls=[...state.autoWalls,...state.walls];
    // В инструменте выбора у каждой стены две линии — видимая и область захвата.
    $("wallsSvg").querySelectorAll("line").forEach((el,i)=>{
      if(walls[Math.floor(i/2)]?.floorId===f.id)nodes.push(el);
    });
    return nodes;
  }
  function drag(e,f){
    e.stopPropagation();
    if(e.button!==0||f.locked||busy)return;
    e.preventDefault();
    flushPendingRoomBuild();setTool("select");
    const start=clientToWorld(e.clientX,e.clientY),node=e.currentTarget;
    let dx=0,dy=0,blocked=false;
    const {frame,layer}=parts.get(f.id);
    highlight(f.id);node.setPointerCapture(e.pointerId);
    EPFloorGeometry.assign(state,state.floors);
    const nodes=previewNodes(f);
    const move=ev=>{
      if(ev.pointerId!==e.pointerId)return;
      const p=clientToWorld(ev.clientX,ev.clientY);
      dx=Math.round(p.x-start.x);dy=Math.round(p.y-start.y);
      blocked=!EPFloorGeometry.canMove(state.floors,f.id,dx,dy)||!EPFloorSettings.withinLimit(state,f,dx,dy);
      frame.classList.toggle("is-blocked",blocked);
      frame.classList.add("is-moving");
      frame.style.transform="translate("+dx+"px,"+dy+"px)";
      const offset=dx+"px "+dy+"px";
      nodes.forEach(el=>el.style.translate=offset);
      $("linksSvg").style.visibility="hidden";
      updateStatus(blocked?"Оставьте свободное место между этажами":"Переносим этаж вместе с разметкой и постами");
    };
    const stop=ev=>{
      if(ev.pointerId!==e.pointerId)return;
      node.onpointermove=node.onpointerup=node.onpointercancel=node.onlostpointercapture=null;
      nodes.forEach(el=>el.style.translate="");
      $("linksSvg").style.visibility="";
      frame.style.transform="";frame.classList.remove("is-moving","is-blocked");
      updateStatus();
      if(ev.type!=="pointerup"||!state.floors.includes(f)||(!dx&&!dy))return;
      if(blocked){toast("Проверьте границы холста и пересечение этажей");return}
      if(!EPFloorGeometry.move(state,state.floors,f.id,dx,dy))return;
      position(frame,f.box);position(layer,f.planBox||f.box);
      finish();updateStatus(f.name+" · этаж перемещён");
    };
    node.onpointermove=move;node.onpointerup=node.onpointercancel=node.onlostpointercapture=stop;
  }
  function render(){
    tabs.replaceChildren();images.replaceChildren();handles.replaceChildren();parts.clear();
    const floors=state.floors;
    $("floorNav").classList.toggle("is-multi",!!floors.length);
    $("floorChoice").hidden=!floors.length;
    $("floorOffsetHint").hidden=!floors.length;
    $("removeFloor").hidden=floors.length<2;
    $("floorTarget").replaceChildren(...floors.map(f=>new Option(f.name,f.id)));
    if(!floors.some(f=>f.id===active))active=null;
    if(!floors.length){
      active=null;state.floorTarget=null;$("floorMarkupHint").hidden=true;ctx.syncSettings(true);
      const first=button("Этаж 1","Вписать план в экран",fitToScreen);
      first.setAttribute("aria-pressed","true");tabs.append(first);return;
    }
    markCanvasUsed();
    const all=button("Все этажи","Показать все этажи",()=>focus(null));
    parts.set(null,{tab:all});tabs.append(all);
    floors.forEach((f,i)=>{
      const tab=button(f.name,"Показать "+f.name,()=>focus(f));tabs.append(tab);
      const layer=document.createElement("div");layer.className="floor-layer";
      if(i&&f.plan){
        const image=new Image();image.alt="";image.draggable=false;
        image.onload=()=>{
          if(!image.isConnected)return;
          const b=f.planBox||f.box;
          image.style.transform=EPPlanRotate.cssTransform(f.rotation||0,image.naturalWidth,image.naturalHeight,b.width,b.height);
          if(state.floorTarget===f.id)ctx.syncSettings(false);
        };
        image.style.opacity=f.visibility==="hide"?"0":f.visibility==="dim"?String(EPConfig.planDimOpacity):"";
        image.src=f.plan;layer.append(image);
      }
      position(layer,f.planBox||f.box);images.append(layer);
      const frame=document.createElement("div");frame.className="floor-frame";position(frame,f.box);
      const bar=document.createElement("div");bar.className="floor-grip";
      const head=button("⠿  "+f.name,f.locked?"Перемещение заблокировано":"Потяните за название, чтобы переместить этаж",()=>{});
      head.className="floor-title";head.onpointerdown=e=>drag(e,f);head.disabled=f.locked;
      const pen=button("✎","Переименовать "+f.name,()=>rename(f));
      const lock=button(f.locked?"Снять блокировку":"Закрепить",f.locked?"Разрешить перемещение":"Заблокировать перемещение этажа",()=>{
        f.locked=!f.locked;render();persistProject();
      });
      lock.className="floor-lock";lock.setAttribute("aria-pressed",String(f.locked));
      const options=button("⚙","Настройки этажа «"+f.name+"»",()=>manage(f));
      options.className="floor-options";
      bar.append(head,options,pen,lock);
      for(const type of ["pointerdown","click","dblclick","mousedown"])bar.addEventListener(type,e=>e.stopPropagation());
      frame.append(bar);
      if(!f.locked)EPFloorFrame.attach(frame,f,{state,clientToWorld,position,updateStatus,toast,
        ready:()=>!busy,save:()=>{syncUnderlay(true);persistProject()}});
      handles.append(frame);
      parts.set(f.id,{frame,layer,tab});
    });
    highlight(active);ctx.syncSettings(true);
  }
  async function add(){
    if(busy)return;
    busy=true;
    try{
      const data=await EPFloorDialog.open("Этаж "+(Math.max(1,state.floors.length)+1));
      if(!data)return;
      flushPendingRoomBuild();setTool("select");
      const floors=state.floors;
      const first=floors[0]?.box||EPPlanUnderlay.resolve(state.planBox,canvas.clientWidth,canvas.clientHeight);
      const width=first.width,height=data.width&&data.height?width*data.height/data.width:first.height;
      const right=floors.length?Math.max(...floors.map(f=>f.box.x+f.box.width)):first.x+first.width;
      const box=EPPlanUnderlay.normalize({x:right+Math.max(80,width*.1),y:first.y,width,height});
      if(!box){toast("Для такого размера плана не хватает места");return}
      if(!floors.length)floors.push({id:"floor-1",name:"Этаж 1",box:{...first},plan:null,label:"",locked:false});
      EPFloorGeometry.assign(state,floors);
      const id="floor-"+crypto.randomUUID();
      floors.push({id,name:data.name,box,plan:data.plan,label:data.label,locked:false});
      active=null;state.floorTarget=id;render();focus(null);persistProject();
      updateStatus("Перетащите этаж за название над планом");
    }catch(error){console.error(error);toast("Не удалось добавить этаж")}
    finally{busy=false}
  }
  $("addFloor").onclick=$("addFloorSide").onclick=add;
  function syncUnderlay(force=false){
    const target=EPFloorSettings.settings(state);
    const img=target===state?$("planImage"):parts.get(target.id)?.layer.querySelector("img");
    ctx.controls.sync(EPFloorSettings.localBox(state),img?.naturalWidth,img?.naturalHeight,force);
  }
  return {render,highlight,allVisible:()=>!active,syncUnderlay,reset(){active=null;state.floorTarget=null}};
}
const api={attach,restore,corners};
if(typeof window!=="undefined")window.EPFloors=api;
if(typeof module!=="undefined"&&module.exports)module.exports=api;
})();

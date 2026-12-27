/* Текущий проект. Небольшие проекты сохраняются синхронно в localStorage.
   Большие проекты (многоэтажные и одиночные с тяжёлыми подложками) при переполнении
   localStorage целиком уходят в IndexedDB, localStorage хранит короткий маркер.
   Старое сохранение остаётся доступным до успешной записи и переключения маркера. */
(() => {
"use strict";
const MARKER="electroplan-indexeddb-v1",DB="electroplan-projects",TABLE="projects";
let revision=0,serial=0,opening=null,pendingRevision=null;
const prefix=Date.now().toString(36)+"_"+Math.random().toString(36).slice(2);
function marker(raw){
  try{const p=JSON.parse(raw||"null");return p&&p.storage===MARKER&&typeof p.token==="string"?p:null}catch{return null}
}
function database(){
  if(opening)return opening;
  opening=new Promise((resolve,reject)=>{
    const idb=window.indexedDB;
    if(!idb){reject(new Error("IndexedDB недоступна"));return}
    let request;
    try{request=idb.open(DB,1)}catch(e){reject(e);return}
    request.onupgradeneeded=()=>{if(!request.result.objectStoreNames.contains(TABLE))request.result.createObjectStore(TABLE)};
    request.onsuccess=()=>{const db=request.result;db.onversionchange=()=>{db.close();opening=null};resolve(db)};
    request.onerror=()=>reject(request.error||new Error("Не удалось открыть хранилище проекта"));
    request.onblocked=()=>reject(new Error("Хранилище проекта занято другой вкладкой"));
  });
  opening.catch(()=>{opening=null});
  return opening;
}
async function record(mode,run){
  const db=await database();
  return new Promise((resolve,reject)=>{
    let tx,result;
    try{
      tx=db.transaction(TABLE,mode);
      const request=run(tx.objectStore(TABLE));
      if(request)request.onsuccess=()=>{result=request.result};
      tx.oncomplete=()=>resolve(result);
      tx.onabort=tx.onerror=()=>reject(tx.error||new Error("Не удалось сохранить проект"));
    }catch(e){reject(e)}
  });
}
function removeRecord(token){return token?record("readwrite",store=>store.delete(token)).catch(()=>{}):undefined}
function quota(e){return e&&(e.name==="QuotaExceededError"||e.code===22||e.code===1014)}
// Вкладка имеет право изменять только последнюю версию, которую она открыла
// или успешно записала сама. Событие storage обычно приходит ПОСЛЕ записи:
// сравнение перед setItem / removeItem защищает и до доставки события.
let baseline, warning=null, recoveryRaw=null;
function warn(mode, original=null, unsaved=false){
  const changed=warning!==mode;
  warning=mode;
  recoveryRaw=original;
  if(changed||unsaved)api.onWarning?.(mode,unsaved);
}
function conflict(){
  const unsaved=pendingRevision===revision;
  revision++;
  pendingRevision=null;
  warn("conflict",null,unsaved);
}
function currentRaw(options){
  let raw;
  try{raw=localStorage.getItem(api.key)}
  catch(e){warn("unavailable");throw e}
  const forced=options?.force===true;
  if(!forced&&baseline!==undefined&&raw!==baseline)conflict();
  if(warning&&!forced&&!(warning==="corrupt"&&options?.replaceCorrupt===true))
    throw new Error("Сохранение защищено от перезаписи");
  return raw;
}
function committed(raw){
  baseline=raw;
  warn(null);
}
function decode(raw){
  try{
    const p=JSON.parse(raw);
    if(!p||typeof p!=="object"||Array.isArray(p)||p.storage===MARKER)throw new Error();
    for(const key of ["posts","devices","rooms","roomLines","floors","walls","autoWalls"]){
      if(p[key]!==undefined&&(!Array.isArray(p[key])||
          p[key].some(item=>!item||typeof item!=="object"||Array.isArray(item))))throw new Error();
    }
    api.validateSnapshot?.(p);
    warn(null);
    return p;
  }catch{
    warn("corrupt",raw);
    return null;
  }
}
const api={
  get warning(){return warning},
  get recoveryRaw(){return recoveryRaw},
  key:"electroplan_current_project",
  save(project,options){
    const before=currentRaw(options);
    const current=++revision,key=this.key,raw=JSON.stringify(project);
    const previous=marker(before);
    try{
      localStorage.setItem(key,raw);
      committed(raw);
      if(previous)removeRecord(previous.token);
      return;
    }catch(e){
      if(!quota(e)||!window.indexedDB)throw e;
    }
    const token=prefix+"_"+(++serial);
    // Только актуальная запись может сменить маркер. Завершение старой
    // транзакции не должно снимать защиту нового проекта после clear().
    pendingRevision=current;
    const finish=()=>{if(pendingRevision===current)pendingRevision=null};
    return record("readwrite",store=>store.put(raw,token)).then(()=>{
      // Новый проект, clear и запись из другой вкладки имеют приоритет над ожидавшей транзакцией.
      let now=null;
      try{now=localStorage.getItem(key)}catch{removeRecord(token);throw new Error("Хранилище браузера недоступно")}
      if(current!==revision){removeRecord(token);return false}
      if(now!==before){removeRecord(token);conflict();return false}
      const next=JSON.stringify({storage:MARKER,token});
      try{localStorage.setItem(key,next)}
      catch(e){removeRecord(token);throw e}
      committed(next);
      if(previous)removeRecord(previous.token);
    }).then(
      res=>{finish();return res},
      err=>{finish();if(current!==revision)return false;throw err}
    );
  },
  isPending(){return pendingRevision===revision},
  load(){
    let raw;
    try{raw=localStorage.getItem(this.key)}catch{warn("unavailable");return null}
    baseline=raw;
    if(raw===null){warn(null);return null}
    const pointer=marker(raw);
    if(!pointer)return decode(raw);
    const key=this.key;
    return record("readonly",store=>store.get(pointer.token)).then(payload=>{
      let now=null;
      try{now=localStorage.getItem(key)}catch{warn("unavailable");return null}
      if(now!==raw)return this.load();
      if(typeof payload!=="string"){warn("corrupt",raw);return null}
      return decode(payload);
    },()=>{
      if(baseline!==raw)return this.load();
      warn("unavailable");
      return null;
    });
  },
  clear(options){
    let previous;
    try{
      previous=marker(currentRaw(options));
      localStorage.removeItem(this.key);
    }catch{return false}
    // До успешного удаления маркера сохраняем и данные, и ожидающую запись.
    revision++;
    pendingRevision=null;
    committed(null);
    if(previous)return removeRecord(previous.token);
  }
};
if(typeof window!=="undefined")window.ProjectStore=api;
if(typeof module!=="undefined"&&module.exports)module.exports=api;
if(typeof window!=="undefined"&&typeof window.addEventListener==="function")window.addEventListener("storage",event=>{
  if(event.key!==api.key&&event.key!==null)return;
  if(baseline===undefined&&!api.isPending())return;
  try{
    if(localStorage.getItem(api.key)!==baseline)conflict();
  }catch{warn("unavailable")}
});
})();

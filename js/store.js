/* Текущий проект. Одиночные проекты сохраняются синхронно в localStorage.
   Большие многоэтажные проекты целиком уходят в IndexedDB, localStorage хранит маркер.
   Старое сохранение остаётся доступным до успешной записи и переключения маркера. */
(() => {
"use strict";
const MARKER="electroplan-indexeddb-v1",DB="electroplan-projects",TABLE="projects";
let revision=0,serial=0,opening=null;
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
const api={
  key:"electroplan_current_project",
  save(project){
    const current=++revision,key=this.key,raw=JSON.stringify(project),before=localStorage.getItem(key),previous=marker(before);
    try{
      localStorage.setItem(key,raw);
      if(previous)removeRecord(previous.token);
      return;
    }catch(e){
      if(!quota(e)||!Array.isArray(project?.floors)||!project.floors.length)throw e;
    }
    const token=prefix+"_"+(++serial);
    return record("readwrite",store=>store.put(raw,token)).then(()=>{
      // Новый проект, clear и запись из другой вкладки имеют приоритет над ожидавшей транзакцией.
      if(current!==revision||localStorage.getItem(key)!==before){removeRecord(token);return false}
      try{localStorage.setItem(key,JSON.stringify({storage:MARKER,token}))}
      catch(e){removeRecord(token);throw e}
      if(previous)removeRecord(previous.token);
    });
  },
  load(){
    let raw;
    try{raw=localStorage.getItem(this.key)}catch{return null}
    const pointer=marker(raw);
    if(!pointer){try{return JSON.parse(raw||"null")}catch{return null}}
    const key=this.key;
    return record("readonly",store=>store.get(pointer.token)).then(payload=>{
      if(localStorage.getItem(key)!==raw)return this.load();
      if(typeof payload!=="string")throw new Error("Сохранённый проект не найден в хранилище браузера");
      return JSON.parse(payload);
    });
  },
  clear(){
    revision++;
    let previous=null;
    try{previous=marker(localStorage.getItem(this.key));localStorage.removeItem(this.key)}catch{}
    if(previous)return removeRecord(previous.token);
  }
};
window.ProjectStore=api;
if(typeof window.addEventListener==="function")window.addEventListener("storage",event=>{if(event.key===api.key||event.key===null)revision++});
})();

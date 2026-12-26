"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),vm=require("node:vm"),fs=require("node:fs");
function fixture(){
  const values=new Map(),records=new Map(),control={limit:300,failWrite:false,failMarker:false,delay:1};
  const quota=()=>Object.assign(new Error("quota"),{name:"QuotaExceededError"});
  const localStorage={getItem:k=>values.get(k)||null,setItem(k,v){if(v.length>control.limit||control.failMarker&&v.includes('electroplan-indexeddb-v1'))throw quota();values.set(k,v)},removeItem:k=>values.delete(k)};
  const database={objectStoreNames:{contains:()=>true},close(){},transaction(table,mode){
    const tx={error:null},operations=[];
    const store={put(v,k){operations.push(()=>records.set(k,v));return {}},delete(k){operations.push(()=>records.delete(k));return {}},get(k){const request={};operations.push(()=>{request.result=records.get(k);request.onsuccess?.()});return request}};
    tx.objectStore=()=>store;
    setTimeout(()=>{
      if(mode==='readwrite'&&control.failWrite){tx.error=new Error('disk full');tx.onabort?.();return}
      operations.forEach(run=>run());tx.oncomplete?.();
    },control.delay);
    return tx;
  }};
  const window={indexedDB:{open(){const req={result:database};setTimeout(()=>req.onsuccess?.(),0);return req}},addEventListener(){}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../js/store.js'),'utf8'),{window,localStorage,console});
  return {store:window.ProjectStore,values,records,control,localStorage};
}
const floors=name=>({name,floors:[{id:'floor-1',plan:null},{id:'floor-2',plan:'data:image/png;base64,'+'A'.repeat(1000)}],posts:[{id:'p1',x:10,y:20}]});
const plain=o=>JSON.parse(JSON.stringify(o));
const settled=()=>new Promise(resolve=>setTimeout(resolve,25));

test('малый проект сохраняется синхронно; большой одиночный уходит в IndexedDB, а без IndexedDB бросает квоту',async()=>{
  const {store,records}=fixture();
  assert.equal(store.save({name:'one'}),undefined);
  assert.deepEqual(plain(store.load()),{name:'one'});
  const pending=store.save({name:'big-single',plan:'A'.repeat(1000)});
  assert.equal(typeof pending?.then,'function');
  await pending;
  assert.equal(records.size,1);
  assert.equal((await store.load()).plan.length,1000);

  // Без IndexedDB сохраняется прежняя синхронная ошибка квоты и прежний проект остаётся цел
  const vals=new Map();
  const quota=()=>Object.assign(new Error("quota"),{name:"QuotaExceededError"});
  const ls={getItem:k=>vals.get(k)||null,setItem(k,v){if(v.length>300)throw quota();vals.set(k,v)},removeItem:k=>vals.delete(k)};
  const win={indexedDB:undefined,addEventListener(){}};
  vm.runInNewContext(fs.readFileSync(require.resolve('../js/store.js'),'utf8'),{window:win,localStorage:ls,console});
  win.ProjectStore.save({name:'one'});
  assert.throws(()=>win.ProjectStore.save({plan:'A'.repeat(1000)}),{name:'QuotaExceededError'});
  assert.deepEqual(plain(win.ProjectStore.load()),{name:'one'});
});
test('многоэтажный проект после квоты полностью открывается через IndexedDB',async()=>{
  const {store,values,records}=fixture(),project=floors('large');
  const pending=store.save(project);assert.equal(typeof pending.then,'function');
  project.posts[0].x=999; // запись заморожена на момент save
  await pending;assert.ok(values.get(store.key).length<300);assert.equal(records.size,1);
  const loaded=await store.load();assert.equal(loaded.name,'large');assert.equal(loaded.posts[0].x,10);assert.equal(loaded.floors[1].plan.length,1022);
});
test('clear не даёт ожидающей транзакции воскресить удалённый проект',async()=>{
  const {store,records,control}=fixture();control.delay=8;
  const pending=store.save(floors('old'));store.clear();await pending;await settled();
  assert.equal(await store.load(),null);assert.equal(records.size,0);
});
test('новый малый проект имеет приоритет над ожидающим большим сохранением',async()=>{
  const {store,records,control}=fixture();control.delay=8;
  const pending=store.save(floors('old'));store.save({name:'new'});await pending;await settled();
  assert.deepEqual(plain(await store.load()),{name:'new'});assert.equal(records.size,0);
});
test('из двух ожидающих больших сохранений остаётся последнее',async()=>{
  const {store,records}=fixture();
  await Promise.all([store.save(floors('one')),store.save(floors('two'))]);await settled();
  assert.equal((await store.load()).name,'two');assert.equal(records.size,1);
});
test('ошибка IndexedDB и ошибка маркера сохраняют предыдущий доступный проект',async()=>{
  const {store,control,records}=fixture();store.save({name:'previous'});
  control.failWrite=true;await assert.rejects(store.save(floors('failed')),/disk full/);
  assert.equal((await store.load()).name,'previous');control.failWrite=false;control.failMarker=true;
  await assert.rejects(store.save(floors('failed')),{name:'QuotaExceededError'});await settled();
  assert.equal((await store.load()).name,'previous');assert.equal(records.size,0);
});
test('замена большого проекта и переход на малый убирают старые записи после успешной записи',async()=>{
  const {store,records}=fixture();await store.save(floors('one'));await store.save(floors('two'));await settled();
  assert.equal(records.size,1);assert.equal((await store.load()).name,'two');
  store.save({name:'small'});await settled();assert.equal(records.size,0);assert.equal((await store.load()).name,'small');
});
test('начавшееся чтение старого маркера после clear возвращает новый текущий проект',async()=>{
  const {store,control}=fixture();await store.save(floors('one'));control.delay=8;
  const pending=store.load();store.clear();store.save({name:'replacement'});
  assert.equal((await pending).name,'replacement');
});

test("Отказ удаления маркера сохраняет большую запись и позволяет повторить очистку",async()=>{
  const {store,localStorage,records,values}=fixture();
  const project=floors("original");
  await store.save(project);
  const marker=values.get(store.key),remove=localStorage.removeItem;
  localStorage.removeItem=()=>{throw Object.assign(new Error("denied"),{name:"SecurityError"})};
  const result=await store.clear();
  await settled();
  assert.equal(records.size,1);
  assert.equal(values.get(store.key),marker);
  assert.deepEqual(plain(await store.load()),project);
  assert.equal(result,false);
  localStorage.removeItem=remove;
  await store.clear();
  assert.equal(records.size,0);
  assert.equal(await store.load(),null);
});
test("Старая транзакция после clear не снимает защиту новой записи",async()=>{
  const {store}=fixture();
  const first=store.save(floors("old"));
  store.clear();
  const second=store.save(floors("new"));
  assert.equal(await first,false);
  assert.equal(store.isPending(),true);
  await second;
  assert.equal(store.isPending(),false);
  assert.equal((await store.load()).name,"new");
});
test("Малый проект заменяет ожидающий большой без ложного предупреждения",async()=>{
  const {store}=fixture();
  const first=store.save(floors("old"));
  store.save({name:"small"});
  assert.equal(store.isPending(),false);
  assert.equal(await first,false);
  assert.equal(store.load().name,"small");
});

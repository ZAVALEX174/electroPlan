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

test('малый проект сохраняется синхронно, старый большой проект без floors сохраняет прежнюю ошибку квоты',()=>{
  const {store}=fixture();assert.equal(store.save({name:'one'}),undefined);assert.deepEqual(plain(store.load()),{name:'one'});
  assert.throws(()=>store.save({plan:'A'.repeat(1000)}),{name:'QuotaExceededError'});
  assert.deepEqual(plain(store.load()),{name:'one'});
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

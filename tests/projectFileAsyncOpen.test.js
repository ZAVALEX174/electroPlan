"use strict";
const test=require('node:test'),assert=require('node:assert/strict'),vm=require('node:vm'),fs=require('node:fs');
function fixture(){
  const elements=new Map(),storage=new Map(),calls={saved:0,loaded:0,prefs:0,templates:0,toasts:[]};let resolve,reject;
  const pending=new Promise((ok,fail)=>{resolve=ok;reject=fail});
  const $=id=>{if(!elements.has(id))elements.set(id,{classList:{add(){},remove(){}},click(){}});return elements.get(id)};
  class FileReader{readAsText(file){this.result=file.text;this.onload()}}
  const context={module:{exports:{}},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},
    ProjectStore:{save(){calls.saved++;return pending}},FileReader,EPPrefs:{get:()=>null,set(){calls.prefs++}},setTimeout};
  context.window=context;
  context.EPFloorSettings=require('../js/floorSettings.js');
  context.EPPlanUnderlay=require('../js/planUnderlay.js');
  vm.runInNewContext(fs.readFileSync(require.resolve('../js/floors.js'),'utf8'),context);
  vm.runInNewContext(fs.readFileSync(require.resolve('../js/projectFile.js'),'utf8'),context);
  const api=context.module.exports,current={name:'old'};
  const attached=api.attach({$,projectSnapshot:()=>current,loadProject:async()=>{calls.loaded++},docHeader:()=>({}),toast:t=>calls.toasts.push(t),readTemplates:()=>[],writeTemplates(){calls.templates++}});
  attached.setCleanBaseline(current);
  const file=JSON.stringify(api.build({name:'new',floors:[{id:'floor-1',box:{x:0,y:0,width:400,height:300}}]},{companyTerms:'Условия'},[{name:'Шаблон'}]));
  return {calls,resolve,reject,open(){ $('openProjectInput').onchange({target:{files:[{text:file}]}}) }};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('открытие файла ждёт IndexedDB перед заменой интерфейса, бланка и шаблонов',async()=>{
  const f=fixture();f.open();assert.equal(f.calls.saved,1);assert.equal(f.calls.loaded,0);assert.equal(f.calls.prefs,0);assert.equal(f.calls.templates,0);
  f.resolve();await tick();assert.equal(f.calls.loaded,1);assert.equal(f.calls.prefs,1);assert.equal(f.calls.templates,1);assert.equal(f.calls.toasts.at(-1),'Проект открыт');
});
test('ошибка асинхронного сохранения файла оставляет интерфейс, бланк и шаблоны прежними',async()=>{
  const f=fixture();f.open();f.reject(new Error('quota'));await tick();
  assert.equal(f.calls.loaded,0);assert.equal(f.calls.prefs,0);assert.equal(f.calls.templates,0);assert.equal(f.calls.toasts.length,1);assert.match(f.calls.toasts[0],/не поместился/);
});

test('устаревшее открытие завершается без смены интерфейса после другого проекта или clear',async()=>{
  const f=fixture();f.open();f.resolve(false);await tick();
  assert.equal(f.calls.loaded,0);assert.equal(f.calls.prefs,0);assert.equal(f.calls.templates,0);assert.equal(f.calls.toasts.length,0);
});

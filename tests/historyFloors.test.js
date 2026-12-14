"use strict";
const test=require("node:test"),assert=require("node:assert/strict"),fs=require("node:fs"),vm=require("node:vm");
const H=require("../js/history.js");
const image="data:image/png;base64,"+"A".repeat(200000);
const floor=(id="floor-1",plan=null)=>({id,name:id,box:{x:id==="floor-1"?0:1000,y:0,width:900,height:600},plan,locked:false,rotation:0,pxPerMeter:50,scaleSegment:{a:{x:10,y:20},b:{x:110,y:20}}});
const copy=o=>JSON.parse(JSON.stringify(o));

test("этаж добавляется, переносится и удаляется отдельными отменяемыми действиями",()=>{
  const h=H.create();h.reset({});
  const first=floor();h.push({floors:[first]});
  const second=floor("floor-2",image);h.push({floors:[first,second]});
  const moved=copy(second);moved.box.x=1400;h.push({floors:[first,moved]});
  h.push({floors:[first]});
  assert.equal(h.undo().floors[1].box.x,1400);
  assert.equal(h.undo().floors[1].box.x,1000);
  assert.equal(h.undo().floors.length,1);
  assert.deepEqual(h.undo().floors,[]);
  h.redo();h.redo();h.redo();assert.equal(h.redo().floors.length,1);
});

test("геометрия и настройки этажей меняют ключ, активный этаж и вид холста остаются вне истории",()=>{
  const base={floors:[floor()]},key=H.planKey(base);
  for(const [name,value] of [["name","Первый"],["locked",true],["rotation",90],["pxPerMeter",60],["plan",image]]){
    const next=copy(base);next.floors[0][name]=value;
    assert.notEqual(H.planKey(next),key,name);
  }
  const next=copy(base);next.floors[0].scaleSegment.a.x++;
  assert.notEqual(H.planKey(next),key);
  assert.equal(H.planKey({...base,activeFloorId:"floor-2",view:{panX:900}}),key);
  assert.equal(H.planKey({}),H.planKey({floors:null}));
});

test("мутации живой геометрии и отданного undo не портят этажи в истории",()=>{
  const h=H.create(),first=floor(),second=floor("floor-2",image),state={floors:[first,second]};
  h.reset(state);second.box.x=1400;second.scaleSegment.a.x=1500;h.push(state);
  second.name="Изменено после шага";
  const back=h.undo();assert.equal(back.floors[1].box.x,1000);assert.equal(back.floors[1].scaleSegment.a.x,10);
  back.floors[1].box.x=-999;back.floors.splice(0,1);
  assert.equal(h.redo().floors[1].name,"floor-2");
  assert.equal(h.undo().floors[1].box.x,1000);
});

test("пересборка комнат не подменяет этажи текущего шага данными следующего действия",()=>{
  const h=H.create(),first=floor(),second=floor("floor-2",image);
  h.reset({floors:[first]});h.push({floors:[first,second]});
  const moved=copy(second);moved.box.x=3000;
  h.amendRooms({rooms:[{id:"r1",floorId:"floor-2"}],floors:[first,moved]});
  h.undo();const next=h.redo();assert.equal(next.floors[1].box.x,1000);assert.equal(next.rooms[0].floorId,"floor-2");
});

test("ключи и клоны истории не сериализуют data URL этажей даже при перестановке массива",()=>{
  let calls=0;
  function withoutImages(value){
    if(typeof value==="string"){assert.equal(value.startsWith("data:image/"),false,"data URL попал в JSON.stringify");return;}
    if(!value||typeof value!=="object")return;
    for(const child of Object.values(value))withoutImages(child);
  }
  const sandbox={module:{exports:{}},JSON:{parse:JSON.parse,stringify(value){calls++;withoutImages(value);return JSON.stringify(value)}}};
  vm.runInNewContext(fs.readFileSync(require.resolve("../js/history.js"),"utf8"),sandbox);
  const h=sandbox.module.exports.create(),a=floor(),b=floor("floor-2",image);
  h.reset({plan:image,floors:[a,b]});h.push({plan:image,floors:[b,a]});
  assert.equal(h.undo().floors[1].plan,image);assert.equal(h.redo().floors[0].plan,image);
  assert.ok(calls>0);
});

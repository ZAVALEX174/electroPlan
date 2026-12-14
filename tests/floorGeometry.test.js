"use strict";
const test=require("node:test"),assert=require("node:assert/strict");
const {assign,move,canMove}=require("../js/floorGeometry.js");
const p=(x,y)=>({x,y});
const floors=()=>[
  {id:"floor-1",name:"Первый",box:{x:0,y:0,width:100,height:100}},
  {id:"floor-2",name:"Второй",box:{x:200,y:0,width:100,height:100}}
];
const poly=(x,y)=>[p(x,y),p(x+20,y),p(x+20,y+20),p(x,y+20)];
test("старое сохранение присваивает этаж комнате по контуру, посту по комнате, подпись может быть снаружи",()=>{
  const f=floors(),s={rooms:[{id:"r",polygon:poly(220,20),x:-30,y:-20}],
    posts:[{id:"p",roomId:"r",x:200,y:40,price:45.32}],devices:[{x:100,y:0}],
    walls:[{a:p(200,20),b:p(200,80)}],roomLines:[{a:p(-50,-50),b:p(-10,-50)}]};
  assert.equal(assign(s,f),s);
  assert.equal(s.rooms[0].floorId,"floor-2");assert.equal(s.posts[0].floorId,"floor-2");
  assert.equal(s.devices[0].floorId,"floor-1");assert.equal(s.walls[0].floorId,"floor-2");
  assert.equal(s.roomLines[0].floorId,"floor-1");assert.equal(s.posts[0].price,45.32);
});
test("назначение сохраняет явное владение и повторный вызов не меняет проект",()=>{
  const s={posts:[{x:250,y:20,floorId:"floor-1"},{x:250,y:30,floorId:"deleted"}]},f=floors();
  assign(s,f);assert.deepEqual(s.posts.map(p=>p.floorId),["floor-1","floor-2"]);
  const a=JSON.stringify(s);assign(s,f);assert.equal(JSON.stringify(s),a);
});
test("общая граница получает устойчивое владение, внутреннее попадание главнее допуска границы",()=>{
  const f=floors();f[1].box.x=100;
  const s={devices:[p(100,50),p(100.0001,50)]};assign(s,f);
  assert.deepEqual(s.devices.map(d=>d.floorId),["floor-1","floor-2"]);
});
test("пустые и неполные данные не падают и не создают неизвестный floorId",()=>{
  const s={rooms:[{id:"r"}],posts:[],walls:[]};assign(s,[]);assert.equal(s.rooms[0].floorId,undefined);
  assert.equal(assign(null,floors()),null);assert.equal(move({},[],"missing",1,1),false);
  assign(s,floors());assert.equal(s.rooms[0].floorId,"floor-1");
});
test("перенос этажа сдвигает картинку, все геометрические слои, ручные подписи и память, сохраняет деньги и соседей",()=>{
  const f=floors(),segment={a:p(10,10),b:p(80,10),meters:7};f[0].scaleSegment=segment;f[0].pxPerMeter=10;
  const room={id:"r",polygon:poly(20,20),x:-20,y:10,seedX:30,seedY:30,labelManual:true,
    collection:"LINEA",frameColor:"white",wallKinds:["solid"]};
  const memory={polygon:poly(25,25),fields:{name:"Кухня",collection:"LINEA"}};
  const s={planBox:f[0].box,scaleSegment:segment,pxPerMeter:10,rooms:[room],
    posts:[{x:25,y:25,roomId:"r",number:56,price:500519,keyCrossNumbers:["1"],mechanismIds:[11,12]}],
    devices:[{x:40,y:20,roomId:"r"}],walls:[{a:p(0,0),b:p(100,0)}],
    autoWalls:[{a:p(0,100),b:p(100,100)}],roomLines:[{a:p(20,20),b:p(40,20)}],roomFieldMemory:[memory]};
  const other={id:"b",polygon:poly(220,20),x:220,y:30};s.rooms.push(other);assign(s,f);
  const otherJSON=JSON.stringify(other),fields=memory.fields;
  assert.equal(move(s,f,"floor-1",-100,200),true);
  assert.deepEqual(f[0].box,{x:-100,y:200,width:100,height:100});assert.equal(s.planBox,f[0].box);
  assert.deepEqual(room.polygon,poly(-80,220));assert.equal(room.x,-120);assert.equal(room.y,210);
  assert.equal(room.seedX,-70);assert.equal(room.seedY,230);assert.equal(room.labelManual,true);
  assert.equal(room.collection,"LINEA");assert.deepEqual(room.wallKinds,["solid"]);
  assert.equal(s.posts[0].x,-75);assert.equal(s.posts[0].price,500519);assert.equal(s.posts[0].number,56);
  assert.deepEqual(s.posts[0].mechanismIds,[11,12]);assert.deepEqual(s.posts[0].keyCrossNumbers,["1"]);
  assert.equal(s.devices[0].y,220);assert.deepEqual(s.walls[0].a,p(-100,200));
  assert.deepEqual(s.autoWalls[0].b,p(0,300));assert.deepEqual(s.roomLines[0].a,p(-80,220));
  assert.deepEqual(memory.polygon,poly(-75,225));assert.equal(memory.fields,fields);
  assert.deepEqual(segment.a,p(-90,210));assert.deepEqual(segment.b,p(-20,210));assert.equal(segment.meters,7);
  assert.equal(s.pxPerMeter,10);assert.equal(f[0].pxPerMeter,10);assert.equal(JSON.stringify(other),otherJSON);
});
test("второй этаж переносит только свою линейку и оставляет основную подложку на месте",()=>{
  const f=floors(),s={planBox:{...f[0].box},scaleSegment:{a:p(10,10),b:p(80,10)},
    posts:[{x:250,y:20}],rooms:[]};
  f[1].scaleSegment={a:p(210,10),b:p(280,10),meters:7};
  const first=JSON.stringify([s.planBox,s.scaleSegment]);move(s,f,"floor-2",50,100);
  assert.equal(JSON.stringify([s.planBox,s.scaleSegment]),first);assert.equal(s.posts[0].x,300);
  assert.deepEqual(f[1].scaleSegment.b,p(330,110));
});
test("общие ссылки на концы не сдвигают соседний этаж и не удваивают перенос",()=>{
  const f=floors(),shared=p(20,20),s={rooms:[],walls:[
    {a:shared,b:p(40,40),floorId:"floor-1"},{a:shared,b:p(250,40),floorId:"floor-2"}],
    roomLines:[{a:shared,b:p(50,20),floorId:"floor-1"}]};
  move(s,f,"floor-1",0,120);
  assert.deepEqual(s.walls[0].a,p(20,140));assert.deepEqual(s.roomLines[0].a,p(20,140));
  assert.equal(s.walls[0].a,s.roomLines[0].a);assert.deepEqual(s.walls[1].a,p(20,20));
});
test("перекрытие подложек отклоняется целиком, касание разрешено и не меняет размеры",()=>{
  const f=floors(),s={posts:[p(20,20)]},before=JSON.stringify([s,f]);
  assert.equal(canMove(f,"floor-1",101,0),false);assert.equal(move(s,f,"floor-1",101,0),false);
  assert.equal(JSON.stringify([s,f]),before);assert.equal(canMove(f,"floor-1",100,0),true);
  assert.equal(move(s,f,"floor-1",100,0),true);assert.equal(f[0].box.width,100);assert.equal(f[0].box.height,100);
});
test("нечисловой перенос и неизвестный этаж отклоняются без изменения данных",()=>{
  const f=floors(),s={posts:[p(20,20)]},before=JSON.stringify([s,f]);
  for(const [id,x,y] of [["floor-1",NaN,0],["floor-1",0,Infinity],["floor-3",0,0]]){
    assert.equal(move(s,f,id,x,y),false);assert.equal(JSON.stringify([s,f]),before);
  }
});

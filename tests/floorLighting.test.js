const test=require("node:test"),assert=require("node:assert/strict");
const {routes,locations,preview}=require("../js/floorLighting.js");
const place=(n,cross="Л1",floorId=n)=>({id:"p"+n,floorId:"f"+floorId,floor:"Этаж "+floorId,number:n,cross});
test("Лестница — два других поста, без себя, повтора клавиш и постороннего номера",()=>{
  const links=routes([place(3," л1 "),place(2),place(1),place(2),place(4,"Л2")]);
  assert.deepEqual(links.get("p1")[0].peers.map(p=>p.number),[2,3]);
  assert.deepEqual(links.get("p3")[0].peers.map(p=>p.number),[1,2]);
  assert.equal(links.has("p4"),false);
});
test("Две проходные у одного поста ведут к разным адресатам",()=>{
  const links=routes([place(1),place(1,"Б"),place(2),place(3,"Б")]);
  assert.deepEqual(links.get("p1").map(g=>g.peers.map(p=>p.number)),[[2],[3]]);
  assert.equal(routes([place(1),place(2,"Л1",1)]).size,0);
  assert.equal(routes([place(1,""),place(2,"")]).size,0);
});
test("Подсказки учитывают несохранённый ввод и исчезают при снятии номера",()=>{
  const rows=[1,2].map(n=>({place:place(n),postId:"p"+n,crossInput:{value:"31"},hint:{}}));
  preview(rows);
  assert.match(rows[0].hint.textContent,/Этаж 2 · № 2/);
  rows[1].crossInput.value="";
  preview(rows);
  assert(rows.every(r=>r.hint.hidden&&!r.hint.textContent));
});
test("Этаж определяется по идентификатору, даже если у этажей и комнат одинаковые названия",()=>{
  const state={floors:[1,2].map(n=>({id:"f"+n,name:"Корпус"})),rooms:[1,2].map(n=>({id:"r"+n,floorId:"f"+n,name:"Холл"})),
    posts:[1,2].map(n=>({id:"p"+n,number:n,roomId:"r"+n}))};
  const items=Array.from(locations(state).values(),p=>({...p,cross:"5"}));
  assert.equal(routes(items).get("p1")[0].peers[0].floorId,"f2");
});

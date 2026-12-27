const test=require("node:test");
const assert=require("node:assert/strict");
const diff=require("../js/catalogDiff.js");
const history=require("../js/history.js");
const old=[
  {id:11,code:"AA",kind:"frame",price:30},
  {id:12,code:"BB",kind:"mechanism",price:15},
  {id:13,code:"CC",kind:"mechanism",price:5}
];
const current=[{...old[1],id:11,price:16},{...old[0],id:12},{...old[2],id:33}];
const project={posts:[{id:"p",frameId:11,mechanismIds:[12,12],discount:5,keyCrossNumbers:["4.1","4.10"]}],
  devices:[{id:"d",productId:13}]};
test("Обновление сопоставляет по артикулу даже при обмене ID, сохраняет скидки и не меняет оригинал",()=>{
  const move=diff.migration(old,current,[11,12,13]);
  const next=move.plan(project);
  assert.equal(move.missing.size,0);
  assert.deepEqual(next.posts[0],{...project.posts[0],frameId:12,mechanismIds:[11,11]});
  assert.equal(next.devices[0].productId,33);
  assert.equal(project.posts[0].frameId,11);
  assert.deepEqual(project.posts[0].mechanismIds,[12,12]);
  const price=id=>current.find(p=>p.id===id).price;
  assert.equal([next.posts[0].frameId,...next.posts[0].mechanismIds,next.devices[0].productId].reduce((s,id)=>s+price(id),0),67);
  assert.ok(diff.compare({snapshotProducts:old,currentProducts:old.map(p=>({...p,id:p.id+1}))}).hasDiff);
});
test("Чужой артикул на том же ID, неоднозначность и смена вида блокируют обновление",()=>{
  for(const now of [[{...old[0],code:"DD"}],[old[0],{...old[0],id:999,code:"aa"}],[{...old[0],kind:"mechanism"}]]){
    assert.ok(diff.migration(old,now,[11]).missing.has("AA"));
  }
  assert.ok(diff.migration(old,current,[99]).missing.has("ID 99"));
});
test("История переносит старые ID без потери Undo и Redo",()=>{
  const stack=history.create(5);
  stack.reset(project);
  stack.push({...project,posts:[]});
  assert.equal(stack.remapCatalog(diff.migration(old,current)),true);
  assert.deepEqual(stack.undo().posts[0].mechanismIds,[11,11]);
  assert.equal(stack.redo().devices[0].productId,33);
  assert.equal(stack.remapCatalog(diff.migration(current,[])),false);
  assert.equal(stack.undo().posts[0].frameId,12);
});

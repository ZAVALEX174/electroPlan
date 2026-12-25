const {test}=require("node:test");
const assert=require("node:assert/strict");
const vm=require("node:vm");
const fs=require("node:fs");
const app=fs.readFileSync(require.resolve("../js/app.js"),"utf8");
const wiring=app.slice(app.indexOf("let lightingGroupsBaseline="),app.indexOf("const workspacePanels="));

function setup(save){
  const state={posts:[{id:"p",mechanismIds:[203245],keyGroups:["Лестница"],keyCrossNumbers:["9"]}],rooms:[]};
  const events=[],messages=[];
  const ctx={state,Promise,$:()=>{},EPBuilderSlots:require("../js/builderSlots.js"),
    EPLightingGroupEdits:require("../js/lightingGroupEdits.js"),
    EPLightingGroupsEditor:{attach:opts=>opts},keySlotKind:()=>true,
    EPPosts:{moduleLayout:()=>[{item:{name:"Клавиша"},label:"1"}]},
    spanForFrame:()=>1,frameProduct:()=>null,product:()=>({}),controlPlaceKind:()=>"key",
    EPLightingGroups:require("../js/lightingGroups.js"),
    hideHover(){},renderPosts(){events.push("posts")},renderGroupLinks(){},renderProperties(){},renderSummary(){},
    postCompare:{render(){events.push("compare "+state.posts[0].keyCrossNumbers[0])}},
    persistProject:save,toast:m=>messages.push(m)};
  const editor=vm.runInNewContext(wiring+"\nlightingGroupsEditor",ctx);
  editor.read();
  return {events,messages,apply:()=>editor.apply([{postId:"p",index:0,group:"Лестница",cross:""}])};
}
test("Изменение номера немедленно обновляет закреплённые карточки после замены значков",async()=>{
  const ui=setup(()=>"full");
  assert.equal(ui.apply(),true);
  assert.deepEqual(ui.events,["posts","compare "]);
  await Promise.resolve();
  assert.deepEqual(ui.messages,["Группы света сохранены"]);
});
test("При записи в IndexedDB результат сообщается только после завершения",async()=>{
  for(const status of ["full",null]){
    let finish;
    const pending=new Promise(resolve=>{finish=resolve});
    const ui=setup(()=>pending);
    assert.equal(ui.apply(),true);
    assert.deepEqual(ui.messages,[]);
    finish(status);
    await pending;
    await Promise.resolve();
    assert.deepEqual(ui.messages,status?["Группы света сохранены"]:[]);
  }
});
test("Сообщение хранилища о сбое или потере подложки не затирается",async()=>{
  for(const status of [null,"noplan"]){
    const ui=setup(()=>status);
    ui.apply();
    await Promise.resolve();
    assert.deepEqual(ui.messages,[]);
  }
});

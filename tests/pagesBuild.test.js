"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const {createHash} = require("node:crypto");
const hash = data => createHash("sha256").update(data).digest("hex");
const tools = import("../tools/build-pages.mjs");

function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(),"ep-public-test-"));
  const tracked = new Set();
  function write(name,data) {
    fs.mkdirSync(path.dirname(path.join(base,name)),{recursive:true});
    fs.writeFileSync(path.join(base,name),data);
    tracked.add(name);
  }
  function version(code) {
    const data=JSON.stringify({schema:1,products:[{id:1,code,name:"Пост",kind:"frame",active:true,price:10,currency:"EUR",series:[]}]});
    const sha256=hash(data),file="versions/"+sha256+".json";
    write("catalog/"+file,data);
    return {schema:1,count:1,file,sha256};
  }
  const old=version("old"),current=version("current");
  const list="index.html\njs/app.js\ncss/styles.css\nimg/catalog/1.webp\n";
  write("tools/pages-public-files.txt",list);
  write("catalog/current.json",JSON.stringify(current));
  write("index.html",'<link rel="stylesheet" href="css/styles.css?v=1"><script src="js/app.js?v=1"></script>');
  write("js/app.js","// public");
  write("css/styles.css","body{}");
  write("img/catalog/1.webp","test");
  t.after(()=>fs.rmSync(base,{recursive:true,force:true}));
  return {base,tracked,write,list,current,old};
}

test("Сборка берёт только явные пути и проверенные версии каталога",async t=>{
  const {build,verify}=await tools;
  const {base,tracked,write,current,old}=fixture(t);
  for(const name of ["docs/readme.md","tools/log.js","local/test.php","database/schema.sql","tests/a.js",
    "chertez/drawing.jpg","catalog/reports/a.json","js/spare.js","img/catalog/private.jpg",
    "vendor/.env","preview-posts.html",".idea/a.xml","catalog/versions/notes.json"])write(name,"private");
  const {dir,hashes}=build(base,tracked);
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  assert.deepEqual([...hashes.keys()].sort(),[".nojekyll","index.html","css/styles.css","js/app.js",
    "img/catalog/1.webp","catalog/current.json","catalog/"+current.file,"catalog/"+old.file].sort());
  assert.equal(fs.existsSync(path.join(dir,"docs")),false);
  fs.writeFileSync(path.join(dir,"note.txt"),"extra");
  assert.throws(()=>verify(dir,hashes),/Неожиданный/);
  fs.unlinkSync(path.join(dir,"note.txt"));
  fs.writeFileSync(path.join(dir,"index.html"),"changed");
  assert.throws(()=>verify(dir,hashes),/изменённый/);
});

test("Служебные, скрытые и выходящие за разрешённые папки пути запрещены",async t=>{
  const {inventory}=await tools;
  const {base,tracked,write,list}=fixture(t);
  for(const item of ["docs/internal.md","js/../docs/internal.js","js/.local.js","img/catalog/file.pdf",
    "vendor/pdfjs/report.md","catalog/reports/info.json","/index.html","js/app.js.bak"]){
    write("tools/pages-public-files.txt",list+item);
    assert.throws(()=>inventory(base,tracked),/Запрещён/);
  }
});

test("Отсутствующее подключение, неотслеживаемый файл и неверный прайс блокируют сборку",async t=>{
  const {inventory}=await tools;
  const {base,tracked,write,current,list}=fixture(t);
  write("tools/pages-public-files.txt",list.replace("js/app.js\n",""));
  assert.throws(()=>inventory(base,tracked),/Нет подключения/);
  write("tools/pages-public-files.txt",list);
  tracked.delete("js/app.js");
  assert.throws(()=>inventory(base,tracked),/Нет в Git/);
  tracked.add("js/app.js");
  write("catalog/current.json",JSON.stringify({...current,count:2}));
  assert.throws(()=>inventory(base,tracked),/количество/);
  write("catalog/current.json",JSON.stringify(current));
  write("catalog/"+current.file,"{}");
  assert.throws(()=>inventory(base,tracked),/сумма/);
  tracked.delete("catalog/"+current.file);
  assert.throws(()=>inventory(base,tracked),/текущей версии/);
});

test("Каталог с символической ссылкой не копируется",async t=>{
  const {build}=await tools;
  const {base,tracked}=fixture(t);
  fs.renameSync(path.join(base,"js"),path.join(base,"source"));
  fs.symlinkSync(path.join(base,"source"),path.join(base,"js"),process.platform==="win32"?"junction":"dir");
  assert.throws(()=>build(base,tracked),/Недопустимый тип/);
});

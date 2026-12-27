// Сборка статической поставки. Нет установки пакетов или исполнения кода редактора.
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createRequire } from "node:module";
const { validateProducts } = createRequire(import.meta.url)("../js/catalogRemote.js");
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const versionFile = /^catalog\/versions\/([a-f0-9]{64})\.json$/;
const digest = data => createHash("sha256").update(data).digest("hex");

function allowed(file) {
  return file === "index.html" || file === "js/vendor/xlsx-LICENSE.txt" || file === "vendor/opencv-LICENSE.txt" ||
    /^css\/[\w-]+\.css$/.test(file) ||
    /^js\/(?:[\w.-]+\.js|vendor\/xlsx\.full\.min\.js)$/.test(file) ||
    /^img\/catalog\/[\w.-]+\.(?:jpg|webp)$/.test(file) ||
    /^vendor\/(?:opencv\.js|(?:dwgdxf|dxf-parser|heic-to|pdfjs)\/(?:[\w-]+\/)*(?:LICENSE[\w-]*|[\w.-]+\.(?:js|mjs|wasm|bcmap|icc|pfb|ttf)))$/.test(file);
}

// Проверяем каждый компонент, чтобы ссылка на каталог не подменила источник.
function readFile(base, file) {
  let current = base;
  for (const part of file.split("/")) {
    current = path.join(current, part);
    const stat = fs.lstatSync(current);
    if (stat.isSymbolicLink() || !(stat.isFile() || stat.isDirectory()))
      throw Error("Недопустимый тип файла: " + file);
  }
  return fs.readFileSync(current);
}

export function inventory(base, tracked) {
  const names = new Set();
  const add = file => {
    if (!tracked.has(file)) throw Error("Нет в Git: " + file);
    if (names.has(file)) throw Error("Повтор: " + file);
    names.add(file);
  };
  const manifest = readFile(base,"tools/pages-public-files.txt").toString("utf8");
  for (const file of manifest.split(/\r?\n/).filter(Boolean)) {
    if (!allowed(file) || file.split("/").some(s => s.startsWith(".")))
      throw Error("Запрещён путь в списке публикации: " + file);
    add(file);
  }
  if (!names.has("index.html")) throw Error("Не указан index.html");
  const html = readFile(base,"index.html").toString("utf8");
  for (const match of html.matchAll(/<(?:script|link)\b[^>]*?\b(?:src|href)\s*=\s*["']([^"']+)["']/gi)) {
    const file = match[1].split(/[?#]/)[0];
    if (!names.has(file)) throw Error("Нет подключения в поставке: " + file);
  }
  add("catalog/current.json");
  const info = JSON.parse(readFile(base,"catalog/current.json"));
  if (info.schema !== 1 || !/^[a-f0-9]{64}$/.test(info.sha256) ||
      info.file !== "versions/" + info.sha256 + ".json" || !Number.isSafeInteger(info.count) ||
      Object.keys(info).some(k => !["schema","file","sha256","count"].includes(k)))
    throw Error("Некорректный манифест каталога");
  for (const file of tracked) {
    const match = versionFile.exec(file);
    if (!match) continue;
    const bytes = readFile(base,file);
    if (digest(bytes) !== match[1]) throw Error("Неверная сумма каталога: " + file);
    const v = JSON.parse(bytes);
    if (v.schema !== 1 || !Array.isArray(v.products)) throw Error("Неверная версия каталога");
    if (match[1] === info.sha256) {
      if (v.products.length !== info.count) throw Error("Неверное количество товаров");
      validateProducts(v.products);
      for (const product of v.products) {
        for (const url of [product.imageUrl, product.previewImageUrl]) {
          if (!url || /^https?:/i.test(url)) continue;
          const local = url.replace(/^\.\//,"").split(/[?#]/)[0];
          if (!names.has(local)) throw Error("Нет изображения в поставке: " + local);
        }
      }
    }
    add(file);
  }
  if (!names.has("catalog/" + info.file)) throw Error("Нет текущей версии каталога");
  return names;
}

export function verify(dir, hashes) {
  const files = fs.readdirSync(dir,{recursive:true,withFileTypes:true});
  let count = 0;
  for (const entry of files) {
    const file = path.relative(dir,path.join(entry.parentPath,entry.name)).split(path.sep).join("/");
    if (entry.isDirectory()) continue;
    if (!entry.isFile() || !hashes.has(file) || digest(fs.readFileSync(path.join(dir,file))) !== hashes.get(file))
      throw Error("Неожиданный или изменённый файл: " + file);
    count++;
  }
  if (count !== hashes.size) throw Error("Неполный комплект файлов");
}

export function build(base, tracked) {
  const names = inventory(base,tracked);
  // Только новая директория. Файлы прошлых выпусков не могут попасть в артефакт.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),"electroplan-pages-"));
  const hashes = new Map();
  for (const file of [...names,".nojekyll"]) {
    const data = file === ".nojekyll" ? Buffer.alloc(0) : readFile(base,file);
    const dest = path.join(dir,file);
    fs.mkdirSync(path.dirname(dest),{recursive:true});
    fs.writeFileSync(dest,data,{flag:"wx"});
    hashes.set(file,digest(data));
  }
  verify(dir,hashes);
  return {dir,hashes};
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const tracked = new Set(execFileSync("git",["ls-files","-z"],{cwd:root,encoding:"utf8"}).split("\0"));
  const {dir,hashes} = build(root,tracked);
  console.log("Проверено файлов:",hashes.size);
  console.log("Каталог сайта:",dir);
  if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT,"path="+dir+"\n");
}

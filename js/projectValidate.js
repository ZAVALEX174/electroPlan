/* Проверка структуры, типов, диапазонов и связей снимка проекта (SEC-012, SEC-018, SEC-027).
   Чистый модуль: без DOM и state. Вызывается до замены текущего проекта при открытии файла
   (.electroplan.json) и при проверке снимка из хранилища браузера. Совместим со старыми файлами. */
(() => {
"use strict";

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const OBJECT_ARRAY_FIELDS = ["posts", "devices", "rooms", "roomLines", "floors", "walls", "autoWalls", "roomFieldMemory"];
const MAX_COLLECTION = 50000;

function isPlainObject(v) {
  return !!v && typeof v === "object" && !Array.isArray(v);
}

function hasForbiddenOwnKey(obj, depth) {
  if (!obj || typeof obj !== "object" || depth > 12) return false;
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) {
      if (hasForbiddenOwnKey(obj[i], depth + 1)) return true;
    }
    return false;
  }
  for (const key of Object.keys(obj)) {
    if (FORBIDDEN_KEYS.has(key)) return true;
    if (hasForbiddenOwnKey(obj[key], depth + 1)) return true;
  }
  return false;
}

function catalogApi() {
  if (typeof window !== "undefined" && window.EPProjectCatalog) return window.EPProjectCatalog;
  if (typeof require !== "undefined") {
    try { return require("./projectCatalog.js"); } catch { return null; }
  }
  return null;
}

function validateProject(project, opts) {
  const o = opts || {};
  if (!isPlainObject(project)) {
    return { ok: false, error: "Файл проекта повреждён — некорректная структура данных." };
  }
  if (hasForbiddenOwnKey(project, 0)) {
    return { ok: false, error: "Файл проекта содержит недопустимые поля." };
  }
  for (const field of OBJECT_ARRAY_FIELDS) {
    const val = project[field];
    if (val === undefined || val === null) continue;
    if (!Array.isArray(val) || val.length > MAX_COLLECTION) {
      return { ok: false, error: `Файл проекта повреждён — некорректный раздел «${field}».` };
    }
    for (let i = 0; i < val.length; i++) {
      if (!isPlainObject(val[i])) {
        return { ok: false, error: `Файл проекта повреждён — некорректный элемент в «${field}».` };
      }
    }
  }
  if (Array.isArray(project.posts)) {
    for (const po of project.posts) {
      if (po.x !== undefined && !Number.isFinite(Number(po.x))) {
        return { ok: false, error: "Файл проекта повреждён — некорректные координаты поста." };
      }
      if (po.y !== undefined && !Number.isFinite(Number(po.y))) {
        return { ok: false, error: "Файл проекта повреждён — некорректные координаты поста." };
      }
      if (po.mechanismIds !== undefined && !Array.isArray(po.mechanismIds)) {
        return { ok: false, error: "Файл проекта повреждён — некорректный состав механизмов поста." };
      }
      if (Array.isArray(po.mechanismIds)) {
        for (const id of po.mechanismIds) {
          if (id == null || (typeof id !== "number" && typeof id !== "string") || (typeof id === "number" && !Number.isFinite(id))) {
            return { ok: false, error: "Файл проекта повреждён — некорректный ID механизма в посте." };
          }
        }
      }
    }
  }
  if (Array.isArray(project.devices)) {
    for (const d of project.devices) {
      if ((d.x !== undefined && !Number.isFinite(Number(d.x))) || (d.y !== undefined && !Number.isFinite(Number(d.y)))) {
        return { ok: false, error: "Файл проекта повреждён — некорректные координаты изделия." };
      }
    }
  }
  if (Array.isArray(project.rooms)) {
    const seenRooms = new Set();
    for (const r of project.rooms) {
      if (r.id != null) {
        const key = String(r.id);
        if (seenRooms.has(key)) {
          return { ok: false, error: "Файл проекта повреждён — повторяющийся идентификатор помещения." };
        }
        seenRooms.add(key);
      }
      if (r.polygon !== undefined && r.polygon !== null) {
        if (!Array.isArray(r.polygon)) {
          return { ok: false, error: "Файл проекта повреждён — некорректный контур помещения." };
        }
        for (const pt of r.polygon) {
          if (!isPlainObject(pt) || !Number.isFinite(Number(pt.x)) || !Number.isFinite(Number(pt.y))) {
            return { ok: false, error: "Файл проекта повреждён — некорректная точка контура помещения." };
          }
        }
      }
    }
  }
  if (Array.isArray(project.floors) && project.floors.length) {
    const seenFloors = new Set();
    for (const fl of project.floors) {
      const id = typeof fl.id === "string" ? fl.id.trim() : "";
      if (!id || seenFloors.has(id)) {
        return { ok: false, error: "Файл проекта повреждён — некорректный или повторяющийся идентификатор этажа." };
      }
      seenFloors.add(id);
      if (fl.box !== undefined && fl.box !== null) {
        if (!isPlainObject(fl.box)
          || !Number.isFinite(Number(fl.box.x)) || !Number.isFinite(Number(fl.box.y))
          || !Number.isFinite(Number(fl.box.width)) || Number(fl.box.width) <= 0
          || !Number.isFinite(Number(fl.box.height)) || Number(fl.box.height) <= 0) {
          return { ok: false, error: "Файл проекта повреждён — некорректные размеры рамки этажа." };
        }
      }
      if (fl.plan !== undefined && fl.plan !== null && fl.plan !== "") {
        if (typeof fl.plan !== "string" || !/^data:image\//i.test(fl.plan.trim())) {
          return { ok: false, error: "Файл проекта содержит недопустимую ссылку в подложке этажа." };
        }
      }
    }
  }
  if (project.plan !== undefined && project.plan !== null && project.plan !== "") {
    if (typeof project.plan !== "string" || !/^data:image\//i.test(project.plan.trim())) {
      return { ok: false, error: "Файл проекта содержит недопустимую ссылку в подложке плана." };
    }
  }
  if (project.terms !== undefined && project.terms !== null && !isPlainObject(project.terms)) {
    return { ok: false, error: "Файл проекта повреждён — некорректные условия расчёта." };
  }
  if (project.docHeader !== undefined && project.docHeader !== null && !isPlainObject(project.docHeader)) {
    return { ok: false, error: "Файл проекта повреждён — некорректные реквизиты проекта." };
  }
  if (o.strictCatalog !== false && project.catalogSnapshot != null) {
    const cat = catalogApi();
    if (cat && typeof cat.unpack === "function") {
      try { cat.unpack(project.catalogSnapshot); }
      catch (e) {
        return { ok: false, error: "Файл проекта повреждён — некорректный снимок каталога (" + (e && e.message ? e.message : "ошибка формата") + ")." };
      }
    }
  }
  return { ok: true };
}

const api = { validateProject, OBJECT_ARRAY_FIELDS };
if (typeof window !== "undefined") window.EPProjectValidate = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

/* К9: неизменяемая версия каталога внутри проекта.
   Записываем все товары: состав поста включает автоматически подобранные коробки,
   суппорты, подсветки и механизмы групп света, поэтому одних явных ID недостаточно.
   Индексы имён полей уменьшают JSON без потери полей и без отдельной базы данных. */
(() => {
"use strict";

function pack(products) {
  if (!Array.isArray(products)) throw new TypeError("Ожидался каталог товаров");
  const keys = [], indexes = new Map();
  const rows = products.map(product => {
    if (!product || typeof product !== "object" || Array.isArray(product))
      throw new TypeError("Некорректный товар каталога");
    const row = [];
    for (const [key, value] of Object.entries(product)) {
      if (value === undefined) continue;
      let index = indexes.get(key);
      if (index === undefined) { index = keys.length; keys.push(key); indexes.set(key, index); }
      row.push(index, value && typeof value === "object" ? JSON.parse(JSON.stringify(value)) : value);
    }
    return row;
  });
  return { format: 1, keys, rows };
}

const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);
function assertSafeObject(value) {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    for (const child of value) assertSafeObject(child);
    return;
  }
  for (const [k, child] of Object.entries(value)) {
    if (FORBIDDEN_KEYS.has(k)) throw new TypeError("Недопустимое поле каталога");
    assertSafeObject(child);
  }
}

function unpack(snapshot) {
  if (!snapshot || snapshot.format !== 1 || !Array.isArray(snapshot.keys) || !Array.isArray(snapshot.rows)
    || !snapshot.keys.every(key => typeof key === "string" && !FORBIDDEN_KEYS.has(key)))
    throw new TypeError("Некорректный снимок каталога");
  const seenIds = new Set();
  const seenCodes = new Set();
  return snapshot.rows.map(row => {
    if (!Array.isArray(row) || row.length % 2) throw new TypeError("Некорректная строка каталога");
    const product = {};
    for (let i = 0; i < row.length; i += 2) {
      const index = row[i];
      if (!Number.isInteger(index) || index < 0 || index >= snapshot.keys.length)
        throw new TypeError("Некорректное поле каталога");
      const val = row[i + 1];
      assertSafeObject(val);
      product[snapshot.keys[index]] = val;
    }
    const idOk = (typeof product.id === "number" && Number.isSafeInteger(product.id) && product.id > 0)
      || (typeof product.id === "string" && product.id.trim() !== "");
    if (!idOk || typeof product.code !== "string" || !product.code.trim())
      throw new TypeError("У товара нет ID или артикула");
    const idKey = String(product.id);
    const codeKey = product.code.trim().toUpperCase();
    if (seenIds.has(idKey) || seenCodes.has(codeKey))
      throw new TypeError("Повтор ID или артикула в снимке каталога");
    seenIds.add(idKey);
    seenCodes.add(codeKey);
    if (product.price != null && (typeof product.price !== "number" || !Number.isFinite(product.price) || product.price < 0))
      throw new TypeError("Некорректная цена в снимке каталога");
    if (product.packQty != null && (!Number.isSafeInteger(product.packQty) || product.packQty < 1))
      throw new TypeError("Некорректная упаковка в снимке каталога");
    return product;
  });
}

const api = { pack, unpack };
if (typeof window !== "undefined") window.EPProjectCatalog = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

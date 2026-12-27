/* Сверка сохранённой версии цен проекта с актуальным каталогом (SEC-020).
   Решение владельца: сохранять цены проекта, показывать отличие и предлагать обновление
   только с явным подтверждением. Чистый модуль: без DOM и state. */
(() => {
"use strict";

function codeKey(code) {
  return String(code == null ? "" : code).trim().toUpperCase();
}

function indexProducts(list) {
  const byId = new Map();
  const byCode = new Map();
  (Array.isArray(list) ? list : []).forEach(p => {
    if (!p || typeof p !== "object") return;
    if (p.id != null) byId.set(String(p.id), p);
    const ck = codeKey(p.code);
    if (ck) byCode.set(ck, p);
  });
  return { byId, byCode };
}

// У разных выпусков один артикул может иметь разные внутренние номера.
// Привязка только по ID могла бы незаметно выбрать совершенно другой товар.
function migration(previous, current, usedIds) {
  const old = indexProducts(previous), target = indexProducts(current);
  const ambiguous = new Set(), seen = new Set();
  for (const item of current) {
    const key = codeKey(item.code);
    if (seen.has(key)) ambiguous.add(key);
    seen.add(key);
  }
  const ids = new Map(), missing = new Set();
  for (const [id, source] of old.byId) {
    const key = codeKey(source.code), item = target.byCode.get(key);
    if (item && !ambiguous.has(key) && item.kind === source.kind) ids.set(id, item.id);
  }
  function mapId(id) {
    if (id == null || id === "") return id;
    const k = String(id);
    if (ids.has(k)) return ids.get(k);
    missing.add(old.byId.get(k)?.code || "ID " + k);
    return id;
  }
  for (const id of usedIds || []) mapId(id);
  function post(p) {
    const copy = {...p};
    if (p.frameId != null) copy.frameId = mapId(p.frameId);
    if (Array.isArray(p.mechanismIds)) copy.mechanismIds = p.mechanismIds.map(mapId);
    return copy;
  }
  function plan(p) {
    return {posts:p.posts.map(post),devices:p.devices.map(d=>({...d,productId:mapId(d.productId)}))};
  }
  return {plan,post,missing,changed:[...ids].some(([id,next])=>id!==String(next))};
}

function compare({ snapshotProducts, currentProducts, usedIds } = {}) {
  if (!Array.isArray(snapshotProducts) || !snapshotProducts.length
    || !Array.isArray(currentProducts) || !currentProducts.length
    || snapshotProducts === currentProducts) {
    return { active: false, hasDiff: false, totalChanged: 0, usedChanged: 0, missingInCurrent: 0, text: "" };
  }
  const cur = indexProducts(currentProducts);
  const usedSet = usedIds ? new Set(Array.from(usedIds, id => String(id))) : null;
  let totalChanged = 0;
  let usedChanged = 0;
  let missingInCurrent = 0;
  const seenKeys = new Set();

  for (const sp of snapshotProducts) {
    if (!sp || typeof sp !== "object") continue;
    const idKey = sp.id != null ? String(sp.id) : "";
    const ck = codeKey(sp.code);
    const match = cur.byCode.get(ck);
    if (match && match.id != null) seenKeys.add(String(match.id));
    const isUsed = usedSet ? (usedSet.has(idKey) || (ck && usedSet.has(ck))) : false;
    if (!match) {
      totalChanged++;
      if (isUsed) { usedChanged++; missingInCurrent++; }
      continue;
    }
    const priceDiff = Math.abs((Number(sp.price) || 0) - (Number(match.price) || 0)) > 1e-6;
    const activeDiff = Boolean(sp.active) !== Boolean(match.active);
    if (priceDiff || activeDiff || idKey !== String(match.id) || sp.kind !== match.kind) {
      totalChanged++;
      if (isUsed && priceDiff) usedChanged++;
    }
  }
  // Новые позиции в актуальном прайсе тоже считаем обновлением каталога
  for (const cp of currentProducts) {
    if (cp && cp.id != null && !seenKeys.has(String(cp.id))) totalChanged++;
  }

  const hasDiff = totalChanged > 0 || usedChanged > 0;
  let text = "";
  if (usedChanged > 0) {
    text = `Цены проекта сохранены из прежнего прайса (отличаются у ${usedChanged} поз. проекта).`;
  } else if (hasDiff) {
    text = `Проект использует сохранённую версию прайса (в актуальном прайсе обновлено ${totalChanged} поз.).`;
  }
  return { active: true, hasDiff, totalChanged, usedChanged, missingInCurrent, text };
}

const api = { compare, migration };
if (typeof window !== "undefined") window.EPCatalogDiff = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

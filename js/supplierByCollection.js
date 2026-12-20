/* Блок 5.2: группировка сводной спецификации поставщика по коллекциям VIMAR
   (слова заказчика 30.11, ч.2 22:08, 23:46–24:39).

   КРИТИЧЕСКИЙ ИНВАРИАНТ:
   - Один артикул НИКОГДА не делится между двумя коллекциями — EPSupplierSpec.collect
     уже свёл одинаковые артикулы в одну строку (сохраняя totalNames, totalUnits и
     округление packMultiple). Здесь мы только раскладываем ГОТОВЫЕ строки по корзинам.
   - Подсерии семейства Eikon (Eikon Evo, Eikon Exe, Eikon Flat, Eikon Vintage,
     Eikon Tactil, Eikon Tondo, а также Flat/Tondo из прайса) объединяются в общую
     коллекцию «Eikon», чтобы накладки Eikon Evo/Exe шли вместе с механизмами и
     суппортами Eikon (то же семейное правило, что EPSeriesMatch.FAMILY_BASES).
   - Изделия без серии (монтажные коробки V71303 и др.), пробелы подбора без артикула
     и мультисерийные аксессуары/механизмы из разных семейств попадают в корзину
     «Универсальные и общие позиции» в конце свода.

   Чистый модуль (ни DOM, ни state). Двойной экспорт: window.EPSupplierByCollection / module.exports. */
(() => {
"use strict";

const UNIVERSAL_KEY = "__universal__";
const UNIVERSAL_LABEL = "Универсальные и общие позиции";

/* Базовые семейства и подсерии прайса VIMAR, которые относятся к общему семейству Eikon. */
const EIKON_STANDALONE_SUBSERIES = new Set(["flat", "tondo"]);

function normalizeSeriesList(series) {
  const raw = Array.isArray(series) ? series : (series == null ? [] : [series]);
  const out = [];
  const seen = new Set();
  for (const item of raw) {
    const s = String(item == null ? "" : item).trim();
    if (!s) continue;
    const low = s.toLocaleLowerCase("ru-RU");
    if (seen.has(low)) continue;
    seen.add(low);
    out.push(s);
  }
  return out;
}

/* Определяет имя коллекции-семейства для одной строки серии из каталога. */
function familyOf(seriesName) {
  const s = String(seriesName == null ? "" : seriesName).trim();
  if (!s) return "";
  const low = s.toLocaleLowerCase("ru-RU");
  if (low === "eikon" || low.startsWith("eikon ") || EIKON_STANDALONE_SUBSERIES.has(low)) {
    return "Eikon";
  }
  return s;
}

/* Возвращает ровно одну корзину { key, label, universal } для товара с заданным списком series. */
function collectionOf(series) {
  const list = normalizeSeriesList(series);
  if (!list.length) {
    return { key: UNIVERSAL_KEY, label: UNIVERSAL_LABEL, universal: true };
  }
  const families = new Map(); // low -> display label
  for (const name of list) {
    const fam = familyOf(name);
    if (!fam) continue;
    const low = fam.toLocaleLowerCase("ru-RU");
    if (!families.has(low)) families.set(low, fam);
  }
  if (families.size !== 1) {
    return { key: UNIVERSAL_KEY, label: UNIVERSAL_LABEL, universal: true };
  }
  const [[key, label]] = families.entries();
  return { key, label, universal: false };
}

/* Раскладывает готовые строки EPSupplierSpec.collect по коллекциям.
   Внутри каждой коллекции сохраняется исходный порядок строк (KIND_ORDER + код + имя).
   Порядок групп: именованные коллекции по алфавиту, «Универсальные и общие позиции» — в конце.
   shownCountFn — опциональный пересчёт количества строки (например, с округлением packMultiple). */
function groupRows(rows, shownCountFn) {
  const list = Array.isArray(rows) ? rows : [];
  const countOf = typeof shownCountFn === "function" ? shownCountFn : (r => Number(r && r.count) || 0);
  const byKey = new Map();

  for (const row of list) {
    const col = collectionOf(row && row.series);
    let bucket = byKey.get(col.key);
    if (!bucket) {
      bucket = {
        key: col.key,
        label: col.label,
        universal: col.universal,
        rows: [],
        totalNames: 0,
        totalUnits: 0
      };
      byKey.set(col.key, bucket);
    }
    bucket.rows.push(row);
    bucket.totalNames += 1;
    bucket.totalUnits += countOf(row);
  }

  return [...byKey.values()].sort((a, b) => {
    if (a.universal !== b.universal) return a.universal ? 1 : -1;
    return a.label.localeCompare(b.label, "ru", { sensitivity: "base" });
  });
}

/* Проверка инвариантов: сумма наименований и сумма единиц по всем коллекциям обязаны
   в точности равняться плоскому своду, и ни одна строка не потеряна / не продублирована. */
function verifyInvariants(flatCollect, groups, shownCountFn) {
  const flatRows = (flatCollect && Array.isArray(flatCollect.rows)) ? flatCollect.rows : [];
  const countOf = typeof shownCountFn === "function" ? shownCountFn : (r => Number(r && r.count) || 0);
  const flatNames = flatRows.length;
  const flatUnits = flatRows.reduce((s, r) => s + countOf(r), 0);

  const grps = Array.isArray(groups) ? groups : [];
  const expected = new Set(flatRows);
  const seen = new Set();
  let dup = false, consistent = true, grpNames = 0, grpUnits = 0;
  for (const g of grps) {
    let units = 0;
    for (const r of g.rows) {
      if (!expected.has(r) || collectionOf(r && r.series).key !== g.key) consistent = false;
      if (seen.has(r)) dup = true;
      seen.add(r);
      units += countOf(r);
    }
    if (g.totalNames !== g.rows.length || g.totalUnits !== units) consistent = false;
    grpNames += g.rows.length;
    grpUnits += units;
  }
  return {
    ok: consistent && !dup && seen.size === flatNames && grpNames === flatNames && grpUnits === flatUnits,
    flatNames,
    grpNames,
    flatUnits,
    grpUnits,
    duplicateRow: dup
  };
}

const api = {
  UNIVERSAL_KEY,
  UNIVERSAL_LABEL,
  normalizeSeriesList,
  familyOf,
  collectionOf,
  groupRows,
  verifyInvariants
};
if (typeof window !== "undefined") window.EPSupplierByCollection = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

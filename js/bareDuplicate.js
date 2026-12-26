/* Защита от двойного начисления голого механизма рядом с клавишей (Блок 6 · К1).
   Мотив: в старых проектах (например, Eikon Flat до К1, когда клавиша 22751.* ещё не получала
   механизм 22104 автоматически) пользователь мог положить в один пост и клавишу, и голый механизм
   22104 вручную. После внедрения автоподстановки такой пост считает механизм дважды (ручной слот
   в postComposition + автоподставленный в EPLightingPlan).

   Модуль ЧИСТЫЙ (без DOM и state): диагностирует дубли в посте и проекте, формирует единый текст
   предупреждения для холста, свойств поста, конструктора, сметы, КП и листа монтажника, и умеет
   аккуратно убрать дублирующие голые механизмы без потери клавиш и их параллельных полей.

   ВАЖНО:
   - Цену молча НЕ меняем — посты с одними голыми механизмами без клавиш (как проект LUNAR с
     4 × 22104 вручную) дублем НЕ считаются и остаются без изменений.
   - Удаление дублей происходит только по явному действию пользователя (кнопка «Убрать лишние»). */
(() => {
"use strict";

function round2(n) {
  return Math.round((Number(n) || 0) * 100) / 100;
}

function normCode(c) {
  return String(c == null ? "" : c).trim().toUpperCase();
}

function seriesSetOf(item) {
  const out = new Set();
  if (!item) return out;
  const list = Array.isArray(item.series) ? item.series : (item.series ? [item.series] : []);
  for (const s of list) {
    const v = String(s || "").trim().toLowerCase();
    if (v) out.add(v);
  }
  return out;
}

function sharesSeries(a, b) {
  if (!a.size || !b.size) return false;
  for (const s of a) {
    if (b.has(s)) return true;
    // Базовая серия Eikon совместима со своими подсериями (Eikon Flat / Evo / Exe / Tondo / Vintage)
    if (s === "eikon") {
      for (const t of b) if (t === "eikon" || t.startsWith("eikon ")) return true;
    }
    if (s.startsWith("eikon ") && b.has("eikon")) return true;
  }
  return false;
}

/* analyzePost(post, deps) → { hasDuplicate, duplicates, extraEur, exactCount, sameSeriesCount, summary, reason }
   deps = { product(id), lightingRows: [...] } */
function analyzePost(post, deps) {
  const empty = { hasDuplicate: false, duplicates: [], extraEur: 0, exactCount: 0, sameSeriesCount: 0, summary: "", reason: "" };
  if (!post || !Array.isArray(post.mechanismIds) || !post.mechanismIds.length) return empty;
  const d = deps || {};
  const product = typeof d.product === "function" ? d.product : (() => null);
  const rows = Array.isArray(d.lightingRows) ? d.lightingRows : [];

  // Автоподставленные механизмы за клавишами этого поста
  const autoRows = rows.filter(r => r && r.kind === "key" && !r.missing && r.code);
  if (!autoRows.length) return empty;

  // Вручную размещённые голые механизмы в слотах этого поста
  const bareSlots = [];
  post.mechanismIds.forEach((id, index) => {
    const item = product(id);
    if (item && item.partRole === "bare_mechanism") {
      bareSlots.push({
        index,
        id: item.id,
        code: String(item.code || ""),
        normCode: normCode(item.code),
        name: String(item.name || ""),
        price: Number(item.price) || 0,
        series: seriesSetOf(item)
      });
    }
  });
  if (!bareSlots.length) return empty;

  const autoByCode = new Map();
  const autoSeriesList = [];
  let autoRemaining = autoRows.length;
  for (const r of autoRows) {
    const nc = normCode(r.code);
    if (nc) autoByCode.set(nc, (autoByCode.get(nc) || 0) + 1);
    const prod = r.product || null;
    autoSeriesList.push(seriesSetOf(prod));
  }

  const pickedIdx = new Set();
  const duplicates = [];

  // Проход 1: точное совпадение артикула (например, ручной 22104 + автоподставленный 22104)
  for (const slot of bareSlots) {
    const avail = autoByCode.get(slot.normCode) || 0;
    if (avail > 0) {
      autoByCode.set(slot.normCode, avail - 1);
      autoRemaining--;
      pickedIdx.add(slot.index);
      duplicates.push({
        index: slot.index,
        id: slot.id,
        code: slot.code,
        name: slot.name,
        price: slot.price,
        exact: true
      });
    }
  }

  // Проход 2: оставшиеся ручные голые механизмы той же серии рядом с клавишей
  // (например, старый пост Flat с 22751 + 22104 в схеме «Реле», где расчёт подставил 22108)
  if (autoRemaining > 0) {
    for (const slot of bareSlots) {
      if (pickedIdx.has(slot.index) || autoRemaining <= 0) continue;
      if (autoSeriesList.some(s => sharesSeries(slot.series, s))) {
        autoRemaining--;
        pickedIdx.add(slot.index);
        duplicates.push({
          index: slot.index,
          id: slot.id,
          code: slot.code,
          name: slot.name,
          price: slot.price,
          exact: false
        });
      }
    }
  }

  if (!duplicates.length) return empty;

  duplicates.sort((a, b) => a.index - b.index);
  const extraEur = round2(duplicates.reduce((sum, item) => sum + item.price, 0));
  const exactCount = duplicates.filter(x => x.exact).length;
  const sameSeriesCount = duplicates.length - exactCount;

  // Группировка артикулов для читаемого сообщения
  const byCode = new Map();
  for (const item of duplicates) {
    const key = item.code || item.name || "механизм";
    byCode.set(key, (byCode.get(key) || 0) + 1);
  }
  const codesText = [...byCode.entries()].map(([c, qty]) => qty > 1 ? `${c} ×${qty}` : c).join(", ");
  const summary = `Возможна двойная оплата голого механизма: ${codesText}`;
  const reason = `В посте есть клавиша с автоподбором механизма и вручную добавленный голый механизм (${codesText}) — механизм посчитан дважды. Уберите лишний голый механизм в конструкторе.`;

  return {
    hasDuplicate: true,
    duplicates,
    extraEur,
    exactCount,
    sameSeriesCount,
    summary,
    reason
  };
}

/* Удаляет дублирующие голые механизмы из слотов поста, сохраняя параллельные массивы клавиш.
   Входной post не мутирует. */
function stripDuplicates(post, analysis) {
  const drop = new Set((analysis && Array.isArray(analysis.duplicates) ? analysis.duplicates : []).map(d => d.index));
  const ids = Array.isArray(post && post.mechanismIds) ? post.mechanismIds : [];
  const keepIndices = [];
  ids.forEach((_, idx) => { if (!drop.has(idx)) keepIndices.push(idx); });

  const pickArr = arr => Array.isArray(arr) ? keepIndices.map(i => arr[i]) : undefined;
  const removedCount = ids.length - keepIndices.length;
  const savedEur = analysis && Number.isFinite(analysis.extraEur) ? analysis.extraEur : 0;

  const out = {
    mechanismIds: keepIndices.map(i => ids[i]),
    removedCount,
    savedEur
  };
  if (Array.isArray(post && post.keyGroups)) out.keyGroups = pickArr(post.keyGroups);
  if (Array.isArray(post && post.keyCrossNumbers)) out.keyCrossNumbers = pickArr(post.keyCrossNumbers);
  if (Array.isArray(post && post.keyMechanisms)) out.keyMechanisms = pickArr(post.keyMechanisms);
  if (Array.isArray(post && post.flatHalves)) out.flatHalves = pickArr(post.flatHalves);
  return out;
}

/* Анализ всех постов проекта (или выбранных этажей).
   deps = { product(id), lightingRowsOf(post), postKey(post) } */
function analyzeProject(posts, deps) {
  const d = deps || {};
  const list = Array.isArray(posts) ? posts : [];
  const rowsOf = typeof d.lightingRowsOf === "function" ? d.lightingRowsOf : (() => []);
  const keyOf = typeof d.postKey === "function" ? d.postKey : (p => String(p && p.id != null ? p.id : ""));
  const hits = [];
  let totalExtraEur = 0;

  for (const p of list) {
    if (!p) continue;
    const analysis = analyzePost(p, { product: d.product, lightingRows: rowsOf(p) });
    if (!analysis.hasDuplicate) continue;
    totalExtraEur = round2(totalExtraEur + analysis.extraEur);
    hits.push({
      postKey: keyOf(p),
      postId: p.id,
      postNumber: p.number != null ? p.number : null,
      postName: String(p.name || ""),
      analysis
    });
  }

  return { posts: hits, totalExtraEur };
}

/* Фильтрация результата analyzeProject по множеству разрешённых ключей постов (для выбора части этажей). */
function filterProjectResult(result, allowedKeys) {
  if (!result || !Array.isArray(result.posts) || !result.posts.length) {
    return { posts: [], totalExtraEur: 0 };
  }
  if (!allowedKeys) return result;
  const filtered = result.posts.filter(h => allowedKeys.has(String(h.postKey)));
  const totalExtraEur = round2(filtered.reduce((s, h) => s + (h.analysis ? h.analysis.extraEur : 0), 0));
  return { posts: filtered, totalExtraEur };
}

/* Единое правило (В26) подсчёта суммы переплаты в валюте показа:
   каждый дублирующий механизм округляется поштучно через EPEstimate.shownSum,
   чтобы сумма переплаты в предупреждении совпадала со снижением сметы до рубля/копейки. */
function estimateApi(deps) {
  if (deps && deps.EPEstimate) return deps.EPEstimate;
  if (typeof window !== "undefined" && window.EPEstimate) return window.EPEstimate;
  if (typeof require !== "undefined") {
    try { return require("./estimate.js"); } catch (_) { return null; }
  }
  return null;
}

function extraShown(duplicates, deps) {
  const list = Array.isArray(duplicates) ? duplicates : [];
  if (!list.length) return 0;
  const items = list.map(d => ({ price: Number(d && d.price) || 0, count: 1 }));
  const d = deps || {};
  if (typeof d.shownSum === "function") return Number(d.shownSum(items)) || 0;
  const est = estimateApi(d);
  if (est && typeof est.shownSum === "function" && (d.rate != null || d.currency != null)) {
    return est.shownSum(items, d.rate, d.currency);
  }
  return round2(items.reduce((sum, it) => sum + it.price, 0));
}

/* Единый HTML-блок предупреждения для панели сметы, конструктора, КП и листа монтажника. */
function buildHtml(result, deps) {
  if (!result || !Array.isArray(result.posts) || !result.posts.length) return "";
  const d = deps || {};
  const esc = typeof d.esc === "function" ? d.esc : (v => String(v == null ? "" : v));
  const useShown = typeof d.moneyShown === "function" && (typeof d.shownSum === "function" || d.rate != null || d.currency != null);
  const money = typeof d.money === "function" ? d.money : (n => `${Number(n || 0).toFixed(2)} €`);
  const formatDups = (dups, fallbackEur) => {
    if (useShown) {
      const val = extraShown(dups, d);
      return val > 0 ? d.moneyShown(val) : "";
    }
    return fallbackEur > 0 ? money(fallbackEur) : "";
  };
  const showPrices = d.showPrices !== false;
  const showArticles = d.showArticles !== false;

  const allDups = [];
  const lines = result.posts.map(h => {
    const dups = (h.analysis && Array.isArray(h.analysis.duplicates)) ? h.analysis.duplicates : [];
    dups.forEach(item => allDups.push(item));
    const label = h.postNumber != null ? `Пост №${h.postNumber}` : (h.postName || "Пост");
    const itemsText = dups.map(dup => {
      if (!showArticles) return dup.name || "голый механизм";
      return dup.code ? `${dup.code}${dup.name ? " — " + dup.name : ""}` : (dup.name || "голый механизм");
    }).join("; ");
    const formatted = showPrices ? formatDups(dups, h.analysis ? h.analysis.extraEur : 0) : "";
    const priceSuffix = formatted ? ` (+${formatted})` : "";
    return `<div style="margin-top:4px">${esc(label)}: ${esc(itemsText)}${esc(priceSuffix)}</div>`;
  }).join("");

  const totalFormatted = showPrices ? formatDups(allDups, result.totalExtraEur) : "";
  const totalSuffix = totalFormatted ? ` — возможная переплата ${esc(totalFormatted)}` : "";
  return `<div class="bare-dup-warning" style="margin:10px 0;padding:9px 11px;border:1px solid #f0c2c2;border-radius:10px;background:#fef2f2;font-family:Arial,sans-serif;font-size:10px;color:#8a2f2f">`
    + `<b>Возможна двойная оплата голого механизма рядом с клавишей${totalSuffix}</b>`
    + lines
    + `<div style="margin-top:4px;opacity:.85">Механизм под клавишу уже добавлен расчётом групп света. Откройте пост и уберите лишний голый механизм, если он остался из старого проекта.</div>`
    + `</div>`;
}

const api = { analyzePost, stripDuplicates, analyzeProject, filterProjectResult, extraShown, buildHtml };
if (typeof window !== "undefined") window.EPBareDuplicate = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

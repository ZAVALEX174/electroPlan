/* Блок 4.1: группировка и сворачивание библиотеки «Готовые посты» по отделке (Серия · Цвет).
   Чистый IIFE-модуль без DOM и глобального state; двойной экспорт window.EPPostLibrary + module.exports. */
(() => {
"use strict";

const PREF_KEY = "libraryCollapsedGroups";

function normText(v) {
  return String(v == null ? "" : v).replace(/\s+/g, " ").trim();
}

/* Группа шаблона по его накладке: «Серия · Цвет» (либо только серия/цвет; без рамки — «Без накладки»). */
function groupMeta(template, deps) {
  const d = deps || {};
  const frameProduct = typeof d.frameProduct === "function" ? d.frameProduct : () => null;
  const productSeries = typeof d.productSeries === "function" ? d.productSeries : () => [];
  const productFacingValues = typeof d.productFacingValues === "function" ? d.productFacingValues : () => [];

  const frame = template && template.frameId != null ? frameProduct(template.frameId) : null;
  if (!frame) return { key: "__no_frame__", label: "Без накладки", order: 2 };

  const series = normText((productSeries(frame) || [])[0] || "");
  const color = normText((productFacingValues([frame], "frameColor") || [])[0] || frame.frameColor || "");
  const parts = [series, color].filter(Boolean);
  if (!parts.length) return { key: "__other__", label: "Прочие", order: 1 };

  const label = parts.join(" · ");
  const key = parts.map(p => p.toLocaleLowerCase("ru-RU")).join("|");
  return { key, label, order: 0 };
}

/* Группировка списка шаблонов с сохранением порядка карточек внутри каждой группы.
   Если передан предикат deps.prefer(template), группы с подходящими шаблонами поднимаются
   наверх списка, но остальные группы НЕ скрываются (решение Вадима 30.11 + владельца 19.12:
   один шаблон можно размещать в комнату любой отделки с автоадаптацией). */
function groupTemplates(templates, deps) {
  const list = Array.isArray(templates) ? templates : [];
  const prefer = deps && typeof deps.prefer === "function" ? deps.prefer : null;
  const byKey = new Map();
  list.forEach(t => {
    if (!t) return;
    const meta = groupMeta(t, deps);
    let g = byKey.get(meta.key);
    if (!g) {
      g = { key: meta.key, label: meta.label, order: meta.order, preferred: false, items: [] };
      byKey.set(meta.key, g);
    }
    if (prefer && prefer(t)) g.preferred = true;
    g.items.push(t);
  });
  return [...byKey.values()].sort((a, b) =>
    (b.preferred ? 1 : 0) - (a.preferred ? 1 : 0)
    || a.order - b.order
    || a.label.localeCompare(b.label, "ru-RU")
  );
}

/* Чтение / переключение свёрнутых групп в EPPrefs (объект с get/set). */
function readCollapsed(prefs) {
  if (!prefs || typeof prefs.get !== "function") return new Set();
  const raw = prefs.get(PREF_KEY, []);
  if (!Array.isArray(raw)) return new Set();
  return new Set(raw.map(v => String(v)).filter(Boolean));
}

function toggleCollapsed(prefs, key) {
  const k = String(key || "");
  if (!k) return new Set();
  const set = readCollapsed(prefs);
  if (set.has(k)) set.delete(k);
  else set.add(k);
  if (prefs && typeof prefs.set === "function") prefs.set(PREF_KEY, [...set]);
  return set;
}

/* HTML сгруппированной библиотеки. Каждая группа имеет кнопку сворачивания и адаптивную сетку
   карточек (.lib-group-grid: 1 колонка в узкой панели, 2 колонки при расширении панели). */
function renderGroupsHtml(groups, opts) {
  const list = Array.isArray(groups) ? groups : [];
  const o = opts || {};
  const collapsed = o.collapsed instanceof Set ? o.collapsed : new Set(Array.isArray(o.collapsed) ? o.collapsed : []);
  const renderCard = typeof o.renderCard === "function" ? o.renderCard : () => "";
  const esc = typeof o.esc === "function" ? o.esc : (v => String(v == null ? "" : v));

  return list.map(g => {
    const isCollapsed = collapsed.has(g.key);
    const cards = g.items.map(renderCard).join("");
    return `<section class="lib-group${isCollapsed ? " is-collapsed" : ""}${g.preferred ? " is-room-match" : ""}" data-lib-group="${esc(g.key)}"${g.preferred ? ' data-room-match="1"' : ""}>`
      + `<button type="button" class="lib-group-head" data-lib-toggle="${esc(g.key)}" aria-expanded="${isCollapsed ? "false" : "true"}">`
      + `<span class="lib-group-arrow" aria-hidden="true"></span>`
      + `<span class="lib-group-name">${esc(g.label)}</span>`
      + `<span class="lib-group-count">${g.items.length}</span>`
      + `</button>`
      + `<div class="lib-group-grid"${isCollapsed ? " hidden" : ""}>${cards}</div>`
      + `</section>`;
  }).join("");
}

/* Целевой объект отделки комнаты для превью карточек: если у комнаты > 1 варианта отделки
   и пользователь переключил вкладку на конкретный вариант в свойствах, подстраиваем превью
   под активный вариант (не мутируя саму комнату). Для одновариантной комнаты — сама комната. */
function previewTargetRoom(room, activeIndex, variants) {
  if (!room) return null;
  if (!Array.isArray(variants) || variants.length <= 1) return room;
  const idx = Number.isInteger(activeIndex) && activeIndex >= 0 && activeIndex < variants.length ? activeIndex : 0;
  const v = variants[idx];
  if (!v || typeof v !== "object") return room;
  return Object.assign({}, room, {
    standard: v.standard,
    collection: v.collection,
    frameMaterial: v.frameMaterial,
    frameShape: v.frameShape,
    frameColor: v.frameColor,
    mechColor: v.mechColor,
    moreVariants: []
  });
}

/* Виртуальный вид шаблона под выделенную комнату (решение владельца 19.12, вариант 2):
   не мутирует исходный template и не плодит копии в библиотеке — возвращает новый объект
   для превью и группировки, адаптированный единым правилом adaptPostToRoom. Если в комнате
   нет однозначного аналога (например, розетка в Eikon Vintage), возвращает исходный шаблон
   и неблокирующий warning. */
function previewForRoom(template, room, deps) {
  if (!template) return { template, adapted: false, warning: null };
  const d = deps || {};
  if (!room || typeof d.adaptPostToRoom !== "function") {
    return { template, adapted: false, warning: null };
  }
  const res = d.adaptPostToRoom(template, room);
  if (!res) return { template, adapted: false, warning: null };
  if (res.ok && res.changed) {
    const view = Object.assign({}, template, {
      frameId: res.frameId != null ? res.frameId : template.frameId,
      mechanismIds: Array.isArray(res.mechanismIds) ? res.mechanismIds.slice() : template.mechanismIds
    });
    delete view.frameColor;
    if (res.flatHalves !== undefined) view.flatHalves = res.flatHalves;
    else if (Object.prototype.hasOwnProperty.call(res, "flatHalves")) delete view.flatHalves;
    return { template: view, adapted: true, warning: null };
  }
  if (!res.ok && res.warning) {
    return { template, adapted: false, warning: res.warning };
  }
  return { template, adapted: false, warning: null };
}

const api = { PREF_KEY, groupMeta, groupTemplates, readCollapsed, toggleCollapsed, renderGroupsHtml, previewTargetRoom, previewForRoom };
if (typeof window !== "undefined") window.EPPostLibrary = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

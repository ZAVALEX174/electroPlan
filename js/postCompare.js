/* Блок 4.1: закрепление карточек постов для сравнения (Shift+клик по посту или «Сравнить связанные»).
   Чистая логика набора закреплённых ID + attach(ctx) для отрисовки полосы сравнения.
   Единый источник состава и цены — postComposition / lightingRowsFor / postTotalCost из ctx. */
(() => {
"use strict";

function normId(id) {
  return id === null || id === undefined ? "" : String(id).trim();
}

/* Переключить закрепление одного поста (добавить в конец или убрать). */
function toggle(list, postId) {
  const id = normId(postId);
  const src = Array.isArray(list) ? list.map(normId).filter(Boolean) : [];
  if (!id) return src;
  return src.includes(id) ? src.filter(x => x !== id) : src.concat([id]);
}

/* Закрепить набор постов (добавляя отсутствующие в порядке передачи, без дублей). */
function pinMany(list, postIds) {
  const out = Array.isArray(list) ? list.map(normId).filter(Boolean) : [];
  const seen = new Set(out);
  (Array.isArray(postIds) ? postIds : []).forEach(raw => {
    const id = normId(raw);
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  });
  return out;
}

function unpin(list, postId) {
  const id = normId(postId);
  return (Array.isArray(list) ? list : []).map(normId).filter(x => x && x !== id);
}

/* Оставить только посты, реально присутствующие в state.posts (удаление, Undo, новый проект). */
function syncWithPosts(list, posts) {
  const alive = new Set((Array.isArray(posts) ? posts : []).map(p => normId(p && p.id)).filter(Boolean));
  return (Array.isArray(list) ? list : []).map(normId).filter(id => id && alive.has(id));
}

/* Найти все посты проекта, связанные с данным постом по № проходной (включая сам пост),
   отсортированные по номеру поста. Работает как внутри одного этажа, так и между этажами. */
function relatedPostIds(post, posts, deps) {
  if (!post) return [];
  const d = deps || {};
  const crossKeyOf = typeof d.crossKeyOf === "function"
    ? d.crossKeyOf
    : (raw => {
      if (typeof window !== "undefined" && window.EPLightingGroups) return window.EPLightingGroups.crossGroupKey(raw);
      return normId(raw) ? "x:" + normId(raw) : "";
    });
  const crosses = Array.isArray(post.keyCrossNumbers) ? post.keyCrossNumbers : [];
  const targetKeys = new Set(crosses.map(crossKeyOf).filter(Boolean));
  if (!targetKeys.size) return [];

  const matched = (Array.isArray(posts) ? posts : []).filter(p => {
    if (!p || !Array.isArray(p.keyCrossNumbers)) return false;
    return p.keyCrossNumbers.some(c => targetKeys.has(crossKeyOf(c)));
  });
  matched.sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0));
  return matched.map(p => normId(p.id)).filter(Boolean);
}

/* Компактные строки ролей/артикулов групп света одного поста для карточки сравнения. */
function formatLightingLines(rows) {
  const list = Array.isArray(rows) ? rows : [];
  return list.map(r => {
    const grp = r.groupLabel ? r.groupLabel + ": " : "";
    if (r.missing) return grp + (r.missingText || "не подобран");
    const role = r.roleLabel || (r.kind === "dimmer" ? "Диммер" : "Механизм");
    const art = r.kind === "dimmer" ? (r.keyCode || r.code || "") : (r.code || "");
    return grp + role + (art ? " [" + art + "]" : "");
  });
}

function attach(ctx) {
  const {
    $, state, canvas, esc, money, moneyShown,
    postNumberLabel, postComposition, postTotalCost,
    projectLighting, lightingRowsFor, assembledPostHtml,
    selectEntity, openPostBuilder, crossKeyOf,
    onChange
  } = ctx;

  let pinned = [];

  function sync() {
    pinned = syncWithPosts(pinned, state.posts);
  }

  function isPinned(postId) {
    const id = normId(postId);
    return !!id && pinned.includes(id);
  }

  function syncCanvasMarkers() {
    if (!canvas) return;
    const set = new Set(pinned);
    canvas.querySelectorAll(".plan-icon.post").forEach(el => {
      el.classList.toggle("pinned", set.has(String(el.dataset.id)));
    });
  }

  function render() {
    sync();
    syncCanvasMarkers();
    const tray = $("postCompareTray");
    if (!tray) return;
    if (!pinned.length) {
      tray.hidden = true;
      tray.innerHTML = "";
      return;
    }

    const light = projectLighting();
    const roomsById = new Map((state.rooms || []).map(r => [r.id, r]));
    const floorsById = new Map((state.floors || []).map(f => [f.id, f]));
    const multiFloor = Array.isArray(state.floors) && state.floors.length > 1;

    const cardsHtml = pinned.map(id => {
      const p = (state.posts || []).find(x => String(x.id) === id);
      if (!p) return "";
      const comp = postComposition(p);
      const frameInfo = comp.frameAvailability || { displayName: "—" };
      const room = p.roomId ? roomsById.get(p.roomId) : null;
      const floor = multiFloor ? floorsById.get(p.floorId || (room && room.floorId)) : null;
      const where = [floor && floor.name, room ? room.name : "Без комнаты"].filter(Boolean).join(" · ");
      const lightLines = formatLightingLines(lightingRowsFor(p, light));
      const lightHtml = lightLines.length
        ? `<div class="compare-light">${lightLines.map(s => `<div>${esc(s)}</div>`).join("")}</div>`
        : "";
      const boxUnit = comp.box || comp.boxFallback;
      const boxText = boxUnit ? `${comp.boxCount} × ${money(boxUnit.price)}` : (comp.boxCount ? `${comp.boxCount} шт.` : "—");
      const priceText = moneyShown(postTotalCost(p, light));
      const warnBadge = p.finishWarning
        ? `<div class="compare-card-warn" title="${esc(p.finishWarning.summary || "Требует внимания")}">Требует внимания</div>`
        : "";

      return `<article class="compare-card" data-compare-post="${esc(id)}">`
        + `<div class="compare-card-head">`
        + `<button type="button" class="compare-card-title" data-compare-focus="${esc(id)}" title="Выделить пост (двойной клик — открыть конструктор)">${esc(postNumberLabel(p))}</button>`
        + `<button type="button" class="compare-card-close" data-compare-unpin="${esc(id)}" aria-label="Открепить пост" title="Открепить">×</button>`
        + `</div>`
        + `<div class="compare-card-where">${esc(where)}</div>`
        + warnBadge
        + `<div class="compare-card-thumb">${assembledPostHtml(p, { size: "sm" })}</div>`
        + `<dl class="compare-card-meta">`
        + `<dt>Накладка</dt><dd>${esc(frameInfo.displayName)}</dd>`
        + `<dt>Коробки</dt><dd>${esc(boxText)}</dd>`
        + `<dt>Стоимость</dt><dd>${esc(priceText)}</dd>`
        + `</dl>`
        + lightHtml
        + `</article>`;
    }).join("");

    tray.innerHTML = `<div class="compare-tray-bar">`
      + `<strong>Сравнение постов (${pinned.length})</strong>`
      + `<span class="compare-tray-hint">Shift+клик по посту добавляет или снимает карточку</span>`
      + `<button type="button" class="btn ghost small" id="postCompareClear">Снять все</button>`
      + `</div>`
      + `<div class="compare-tray-cards">${cardsHtml}</div>`;
    tray.hidden = false;

    const clearBtn = $("postCompareClear");
    if (clearBtn) clearBtn.onclick = () => clear();

    tray.querySelectorAll("[data-compare-unpin]").forEach(btn => {
      btn.onclick = e => { e.stopPropagation(); remove(btn.dataset.compareUnpin); };
    });
    tray.querySelectorAll("[data-compare-focus]").forEach(btn => {
      btn.onclick = () => selectEntity("post", btn.dataset.compareFocus);
      btn.ondblclick = () => openPostBuilder({ placedId: btn.dataset.compareFocus });
    });
  }

  function notify() {
    render();
    if (typeof onChange === "function") onChange();
  }

  function togglePin(postId) {
    pinned = toggle(pinned, postId);
    notify();
    return isPinned(postId);
  }

  function pinRelated(post) {
    const ids = relatedPostIds(post, state.posts, { crossKeyOf });
    if (!ids.length) return 0;
    pinned = pinMany(pinned, ids);
    notify();
    return ids.length;
  }

  function remove(postId) {
    pinned = unpin(pinned, postId);
    notify();
  }

  function clear() {
    if (!pinned.length) return;
    pinned = [];
    notify();
  }

  function getRelated(post) {
    return relatedPostIds(post, state.posts, { crossKeyOf });
  }

  return {
    render,
    syncCanvasMarkers,
    togglePin,
    pinRelated,
    remove,
    clear,
    isPinned,
    getRelated,
    list: () => pinned.slice()
  };
}

const api = { toggle, pinMany, unpin, syncWithPosts, relatedPostIds, formatLightingLines, attach };
if (typeof window !== "undefined") window.EPPostCompare = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

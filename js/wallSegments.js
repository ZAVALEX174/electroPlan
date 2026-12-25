/* Блок 4.4: тип стены для отдельных участков контура комнаты (room.edgeWalls) и отдельных стен
   (wall.wallType — инструмент «Стены» W). Пожелание Вадима (30.11, ч.1, 06:56–08:39):
   «если мы задаём помещение, мы можем указывать у него какую-нибудь отдельную стену, как гипсокартон?».

   ЧИСТЫЙ IIFE-модуль без state и DOM (PLAN 2.2): двойной экспорт window.EPWallSegments + module.exports.
   Обратная совместимость: при отсутствии room.edgeWalls и wall.wallType все функции возвращают null/пусто
   и никак не меняют поведение или цены старых проектов. */
(() => {
"use strict";

const VALID_TYPES = new Set(["solid", "hollow"]);
const DEFAULT_SNAP_DIST = 36; /* мировых px от участка стены для автоподхвата и подбора соседних постов */

const WALL_LABEL = {
  solid: "Бетон",
  hollow: "ГКЛ"
};

const WALL_LABEL_LONG = {
  solid: "Бетон, кирпич, сплошные",
  hollow: "ГКЛ и полые стены"
};

function validWallType(v) {
  return v === "solid" || v === "hollow" ? v : null;
}

/* Расстояние от точки p до отрезка ab (и ближайшая точка на отрезке). Локальная чистая формула,
   чтобы модуль не зависел от EPGeom при автономном подключении в тестах. */
function pointToSegmentDist(p, a, b) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-9) return Math.hypot(p.x - a.x, p.y - a.y);
  let t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/* Нормализация room.edgeWalls: оставляем только целые индексы рёбер 0..polyLen-1 (если polyLen задан)
   и валидные значения "solid" | "hollow". Пустой результат → null (чтобы не мусорить в JSON проекта). */
function normalizeEdgeWalls(raw, polyLen) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const hasLen = Number.isInteger(polyLen) && polyLen > 0;
  const out = {};
  let count = 0;
  Object.keys(raw).forEach(k => {
    if (!/^\d+$/.test(k)) return;
    const idx = Number(k);
    if (hasLen && (idx < 0 || idx >= polyLen)) return;
    const wt = validWallType(raw[k]);
    if (!wt) return;
    out[idx] = wt;
    count++;
  });
  return count > 0 ? out : null;
}

/* Чтение типа стены конкретного ребра комнаты ("solid" | "hollow" | null). */
function getEdgeWall(room, edgeIndex) {
  if (!room || !room.edgeWalls || !Number.isInteger(edgeIndex) || edgeIndex < 0) return null;
  return validWallType(room.edgeWalls[edgeIndex]);
}

/* Запись типа стены конкретного ребра комнаты. null/пусто снимает отметку; если отметок не осталось —
   удаляет room.edgeWalls полностью. Возвращает новое значение ("solid" | "hollow" | null). */
function setEdgeWall(room, edgeIndex, type) {
  if (!room || !Number.isInteger(edgeIndex) || edgeIndex < 0) return null;
  const polyLen = Array.isArray(room.polygon) ? room.polygon.length : 0;
  if (polyLen && edgeIndex >= polyLen) return null;
  const wt = validWallType(type);
  const next = Object.assign({}, normalizeEdgeWalls(room.edgeWalls, polyLen || undefined) || {});
  if (wt) next[edgeIndex] = wt;
  else delete next[edgeIndex];
  const cleaned = normalizeEdgeWalls(next, polyLen || undefined);
  if (cleaned) room.edgeWalls = cleaned;
  else delete room.edgeWalls;
  return wt;
}

/* Циклическое переключение для быстрого клика по ребру контура на холсте:
   по умолчанию (null) → ГКЛ ("hollow") → Бетон ("solid") → по умолчанию (null).
   ГКЛ идёт первым, т.к. основная задача (Вадим 30.11) — быстро пометить отдельную перегородку ГКЛ. */
function cycleEdgeWall(current) {
  const cur = validWallType(current);
  if (cur === null) return "hollow";
  if (cur === "hollow") return "solid";
  return null;
}

/* Все отмеченные типы стен у рёбер комнаты (без повторов). */
function roomEdgeWallKinds(room) {
  const ew = normalizeEdgeWalls(room && room.edgeWalls, Array.isArray(room && room.polygon) ? room.polygon.length : undefined);
  if (!ew) return [];
  const out = [];
  Object.keys(ew).forEach(k => {
    const wt = ew[k];
    if (out.indexOf(wt) < 0) out.push(wt);
  });
  return out;
}

/* Сдвиг room.edgeWalls при вставке вершины на ребро edgeIndex (старое ребро делится на два новых
   с тем же типом стены, индексы > edgeIndex сдвигаются на +1). */
function shiftEdgeWallsOnInsert(rawEdgeWalls, edgeIndex, oldLen) {
  const ew = normalizeEdgeWalls(rawEdgeWalls, oldLen);
  if (!ew || !Number.isInteger(edgeIndex) || edgeIndex < 0 || edgeIndex >= oldLen) return ew;
  const out = {};
  Object.keys(ew).forEach(k => {
    const idx = Number(k);
    const wt = ew[k];
    if (idx < edgeIndex) {
      out[idx] = wt;
    } else if (idx === edgeIndex) {
      out[idx] = wt;
      out[idx + 1] = wt;
    } else {
      out[idx + 1] = wt;
    }
  });
  return normalizeEdgeWalls(out, oldLen + 1);
}

/* Сдвиг room.edgeWalls при удалении вершины vertexIndex (рёбра prevEdge и vertexIndex сливаются в одно;
   новое объединённое ребро сохраняет тип только если оба старых имели одинаковый тип). */
function shiftEdgeWallsOnDelete(rawEdgeWalls, vertexIndex, oldLen) {
  if (!Number.isInteger(oldLen) || oldLen <= 3) return null;
  const ew = normalizeEdgeWalls(rawEdgeWalls, oldLen);
  if (!ew || !Number.isInteger(vertexIndex) || vertexIndex < 0 || vertexIndex >= oldLen) return ew;
  const prevEdge = (vertexIndex - 1 + oldLen) % oldLen;
  const nextEdge = vertexIndex;
  const newLen = oldLen - 1;
  const out = {};
  for (let oldIdx = 0; oldIdx < oldLen; oldIdx++) {
    if (oldIdx === prevEdge || oldIdx === nextEdge) continue;
    const wt = ew[oldIdx];
    if (!wt) continue;
    const newIdx = oldIdx > vertexIndex ? oldIdx - 1 : oldIdx;
    out[newIdx] = wt;
  }
  const mergedType = ew[prevEdge] && ew[prevEdge] === ew[nextEdge] ? ew[prevEdge] : null;
  if (mergedType) {
    const mergedIdx = vertexIndex === 0 ? newLen - 1 : vertexIndex - 1;
    out[mergedIdx] = mergedType;
  }
  return normalizeEdgeWalls(out, newLen);
}

/* Перенос room.edgeWalls между старым и новым полигоном комнаты по геометрии (для EPRoomCarry):
   каждому новому ребру ищем старое размеченное ребро с близкой серединой и почти коллинеарным направлением. */
function remapEdgeWallsByGeometry(oldPoly, rawEdgeWalls, newPoly, tol) {
  if (!Array.isArray(oldPoly) || oldPoly.length < 3 || !Array.isArray(newPoly) || newPoly.length < 3) return null;
  const ew = normalizeEdgeWalls(rawEdgeWalls, oldPoly.length);
  if (!ew) return null;
  const maxDist = Number.isFinite(tol) && tol > 0 ? tol : 12;
  const out = {};
  for (let ni = 0; ni < newPoly.length; ni++) {
    const na = newPoly[ni], nb = newPoly[(ni + 1) % newPoly.length];
    if (!na || !nb) continue;
    const nMid = { x: (na.x + nb.x) / 2, y: (na.y + nb.y) / 2 };
    const ndx = nb.x - na.x, ndy = nb.y - na.y;
    const nLen = Math.hypot(ndx, ndy);
    if (nLen < 1e-6) continue;
    let bestType = null, bestScore = Infinity;
    Object.keys(ew).forEach(k => {
      const oi = Number(k);
      const oa = oldPoly[oi], ob = oldPoly[(oi + 1) % oldPoly.length];
      if (!oa || !ob) return;
      const odx = ob.x - oa.x, ody = ob.y - oa.y;
      const oLen = Math.hypot(odx, ody);
      if (oLen < 1e-6) return;
      const cos = Math.abs((ndx * odx + ndy * ody) / (nLen * oLen));
      if (cos < 0.92) return; /* угол > ~23° — другое ребро */
      const dMid = pointToSegmentDist(nMid, oa, ob);
      const oMid = { x: (oa.x + ob.x) / 2, y: (oa.y + ob.y) / 2 };
      const dRev = pointToSegmentDist(oMid, na, nb);
      // После пересборки разметки короткая часть старой стены может не
      // содержать её середину. Оба конца должны лежать на исходном отрезке.
      const contained = pointToSegmentDist(na, oa, ob) < 1e-5 && pointToSegmentDist(nb, oa, ob) < 1e-5;
      const d = contained ? 0 : Math.max(dMid, dRev);
      if (d <= maxDist && d < bestScore) {
        bestScore = d;
        bestType = ew[oi];
      }
    });
    if (bestType) out[ni] = bestType;
  }
  return normalizeEdgeWalls(out, newPoly.length);
}

/* Размеченные отрезки, видимые для точки (рёбра комнаты + отдельные стены на том же этаже). */
function markedSegmentsFor(room, walls, floorId) {
  const segs = [];
  if (room && Array.isArray(room.polygon) && room.polygon.length >= 3) {
    const ew = normalizeEdgeWalls(room.edgeWalls, room.polygon.length);
    if (ew) {
      const n = room.polygon.length;
      Object.keys(ew).forEach(k => {
        const idx = Number(k);
        const a = room.polygon[idx], b = room.polygon[(idx + 1) % n];
        if (a && b) {
          segs.push({ a, b, wallType: ew[idx], source: "edge", roomId: room.id, edgeIndex: idx });
        }
      });
    }
  }
  const hasFloor = floorId != null && floorId !== "";
  (Array.isArray(walls) ? walls : []).forEach(w => {
    if (!w || !w.a || !w.b) return;
    const wt = validWallType(w.wallType);
    if (!wt) return;
    if (hasFloor && (w.floorId || "") !== floorId) return;
    if (!hasFloor && w.floorId) return;
    segs.push({ a: w.a, b: w.b, wallType: wt, source: "wall", wallId: w.id });
  });
  return segs;
}

/* Главная функция автоподхвата типа стены: находит ближайший РАЗМЕЧЕННЫЙ участок стены
   (ребро комнаты room.edgeWalls или отдельную стену с wall.wallType) в пределах maxDist.
   Возвращает { wallType, source, roomId?, edgeIndex?, wallId?, dist } или null. */
function detectSegmentWall(point, room, walls, opts) {
  if (!point || !Number.isFinite(point.x) || !Number.isFinite(point.y)) return null;
  const o = opts || {};
  const maxDist = Number.isFinite(o.maxDist) && o.maxDist > 0 ? o.maxDist : DEFAULT_SNAP_DIST;
  const floorId = o.floorId !== undefined ? o.floorId : (room ? room.floorId : undefined);
  const segs = markedSegmentsFor(room, walls, floorId);
  if (!segs.length) return null;
  let best = null;
  segs.forEach(s => {
    const d = pointToSegmentDist(point, s.a, s.b);
    if (d <= maxDist && (!best || d < best.dist - 1e-6)) {
      best = Object.assign({}, s, { dist: d });
    }
  });
  return best;
}

/* После переноса или отмены используем актуальные координаты и тип участка. */
function currentSegment(state, ref, targetWall) {
  const room = ref.roomId == null ? null : (state.rooms || []).find(r => r.id === ref.roomId);
  if (ref.roomId != null && (!room || room.floorId !== ref.floorId)) return null;
  const walls = ref.wallId == null ? [] : [...(state.walls || []), ...(state.autoWalls || [])];
  return markedSegmentsFor(room, walls, ref.floorId).find(seg =>
    seg.wallType === targetWall && (room ? seg.edgeIndex === ref.edgeIndex : seg.wallId === ref.wallId)
  ) || null;
}

/* Посты рядом с отрезком (a, b), у которых текущий тип стены отличается от targetWall.
   Если задан roomId — берём только посты этой комнаты (для ребра контура комнаты);
   для отдельной стены (roomId == null) — все посты того же этажа рядом с отрезком. */
function postsNearSegment(posts, a, b, opts) {
  if (!Array.isArray(posts) || !a || !b) return [];
  const o = opts || {};
  const maxDist = Number.isFinite(o.maxDist) && o.maxDist > 0 ? o.maxDist : DEFAULT_SNAP_DIST;
  const iconHalf = Number.isFinite(o.iconHalf) ? o.iconHalf : 12;
  const targetWall = validWallType(o.targetWall);
  const getPostWall = typeof o.postWallType === "function"
    ? o.postWallType
    : (p => (p && (p.wallType === "hollow" || p.wallType === "solid") ? p.wallType : "solid"));
  const filterRoom = o.roomId != null;
  const hasFloor = o.floorId != null && o.floorId !== "";
  return posts.filter(p => {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return false;
    if (filterRoom && p.roomId !== o.roomId) return false;
    if (hasFloor && (p.floorId || "") !== o.floorId) return false;
    if (!hasFloor && o.floorId === "" && p.floorId) return false;
    if (targetWall && getPostWall(p) === targetWall) return false;
    return pointToSegmentDist({ x: p.x + iconHalf, y: p.y + iconHalf }, a, b) <= maxDist;
  });
}

/* Человеческое описание стороны контура комнаты по положению середины относительно центроида:
   «Сторона 1 (верхняя)», «Сторона 2 (правая)» и т.д. */
function edgeDirectionHint(polygon, edgeIndex) {
  if (!Array.isArray(polygon) || polygon.length < 3 || edgeIndex < 0 || edgeIndex >= polygon.length) return "";
  const a = polygon[edgeIndex], b = polygon[(edgeIndex + 1) % polygon.length];
  if (!a || !b) return "";
  const cx = polygon.reduce((s, p) => s + p.x, 0) / polygon.length;
  const cy = polygon.reduce((s, p) => s + p.y, 0) / polygon.length;
  const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
  const dx = Math.abs(b.x - a.x), dy = Math.abs(b.y - a.y);
  if (dx >= dy * 2) return my <= cy ? "верхняя" : "нижняя";
  if (dy >= dx * 2) return mx <= cx ? "левая" : "правая";
  return "наклонная";
}

function edgeLabel(room, edgeIndex) {
  const hint = edgeDirectionHint(room && room.polygon, edgeIndex);
  return "Сторона " + (edgeIndex + 1) + (hint ? " (" + hint + ")" : "");
}

/* Разметка списка сторон контура комнаты для панели свойств комнаты (#properties). */
function roomEdgesFieldHtml(room, esc) {
  const e = typeof esc === "function" ? esc : (v => String(v == null ? "" : v));
  if (!room || !Array.isArray(room.polygon) || room.polygon.length < 3) return "";
  const n = room.polygon.length;
  const ew = normalizeEdgeWalls(room.edgeWalls, n) || {};
  const markedCount = Object.keys(ew).length;
  const rows = [];
  for (let i = 0; i < n; i++) {
    const cur = ew[i] || "";
    rows.push(
      '<div class="room-edge-row" data-edge-index="' + i + '">'
      + '<span class="room-edge-name">' + e(edgeLabel(room, i)) + '</span>'
      + '<select class="room-edge-select" data-room-edge="' + i + '">'
      + '<option value=""' + (cur === "" ? " selected" : "") + '>Как у комнаты</option>'
      + '<option value="hollow"' + (cur === "hollow" ? " selected" : "") + '>ГКЛ</option>'
      + '<option value="solid"' + (cur === "solid" ? " selected" : "") + '>Бетон</option>'
      + '</select>'
      + '</div>'
    );
  }
  const summaryCount = markedCount > 0 ? " (" + markedCount + " отм.)" : "";
  return '<details class="room-edges-details"' + (markedCount > 0 ? " open" : "") + '>'
    + '<summary>Отдельные стены контура' + e(summaryCount) + '</summary>'
    + '<small class="prop-hint">Клик по стороне выделенной комнаты на плане или выбор ниже: посты у этой стены сами получат её тип.</small>'
    + '<div class="room-edges-list">' + rows.join("") + '</div>'
    + '</details>';
}

/* Разметка переключателя типа стены для отдельной линии-стены (инструмент «Стены» W). */
function wallSegmentTypeHtml(wall) {
  const cur = validWallType(wall && wall.wallType) || "";
  return '<div class="wall-seg-type">'
    + '<span class="room-walls-title">Тип стены участка</span>'
    + '<div class="wall-type-options is-triple" id="wallSegTypeGroup" role="radiogroup" aria-label="Тип стены участка">'
    + '<button type="button" role="radio" aria-checked="' + (cur === "" ? "true" : "false") + '" class="wall-type-option' + (cur === "" ? " active" : "") + '" data-wall-seg="">Не задан</button>'
    + '<button type="button" role="radio" aria-checked="' + (cur === "solid" ? "true" : "false") + '" class="wall-type-option' + (cur === "solid" ? " active" : "") + '" data-wall-seg="solid">Бетон</button>'
    + '<button type="button" role="radio" aria-checked="' + (cur === "hollow" ? "true" : "false") + '" class="wall-type-option' + (cur === "hollow" ? " active" : "") + '" data-wall-seg="hollow">ГКЛ</button>'
    + '</div>'
    + '<small class="prop-hint">Посты, размещённые или перенесённые к этой стене, автоматически получат её тип и подходящую коробку.</small>'
    + '</div>';
}

const api = {
  DEFAULT_SNAP_DIST, WALL_LABEL, WALL_LABEL_LONG,
  validWallType, pointToSegmentDist,
  normalizeEdgeWalls, getEdgeWall, setEdgeWall, cycleEdgeWall, roomEdgeWallKinds,
  shiftEdgeWallsOnInsert, shiftEdgeWallsOnDelete, remapEdgeWallsByGeometry,
  markedSegmentsFor, detectSegmentWall, currentSegment, postsNearSegment,
  edgeDirectionHint, edgeLabel, roomEdgesFieldHtml, wallSegmentTypeHtml
};
if (typeof window !== "undefined") window.EPWallSegments = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

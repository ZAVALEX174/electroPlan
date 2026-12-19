/* Блок 5.1: лист монтажника по комнатам — общий план + секции по каждому помещению
   с увеличенным фрагментом чертежа комнаты (с соседними стенами для ориентира),
   количеством постов и карточками наполнения.
   Чистый модуль (ни DOM, ни state): работает поверх EPPlanLabels.layout и EPInstallPlan.crop. */
(() => {
"use strict";

const OVERVIEW_MAX_W_MM = 182;
const OVERVIEW_MAX_H_MM = 200;
/* Фрагмент комнаты на странице вместе с заголовком и началом карточек постов:
   высоту ограничиваем 148 мм (из ~269 мм печатной области A4), чтобы под чертежом
   не оставался пустой лист и сразу начиналась первая карточка. */
const ROOM_MAX_W_MM = 182;
const ROOM_MAX_H_MM = 148;

const CONTEXT_PAD_RATIO = 0.22; // Запас вокруг габарита комнаты для показа соседних стен.
const CONTEXT_PAD_MIN_PCT = 6;  // Минимальный отступ с каждой стороны (% от всего плана).
const MIN_SPAN_PCT = 24;        // Минимальный размер кадра (% от всего плана), чтобы малый санузел сохранял ориентиры.
const FULL_PLAN_SNAP = 96;      // Если кадр почти равен всему плану — берём [0, 0, 100, 100].

const ROOM_NOTE = "Фрагмент помещения с соседней областью для ориентира. Номера постов соответствуют карточкам ниже.";
const OVERVIEW_NOTE_BASE = "Номер на бирке — номер поста в карточках ниже.";

function pluralPosts(n) {
  const count = Math.abs(Math.trunc(Number(n) || 0));
  const mod100 = count % 100;
  const mod10 = count % 10;
  let word = "постов";
  if (mod100 < 11 || mod100 > 19) {
    if (mod10 === 1) word = "пост";
    else if (mod10 >= 2 && mod10 <= 4) word = "поста";
  }
  return `${count} ${word}`;
}

function clampSpan(minVal, maxVal, pad, minSpan) {
  let a = minVal - pad;
  let b = maxVal + pad;
  const span = b - a;
  if (span < minSpan) {
    const extra = (minSpan - span) / 2;
    a -= extra;
    b += extra;
  }
  if (a < 0) {
    b = Math.min(100, b - a);
    a = 0;
  }
  if (b > 100) {
    a = Math.max(0, a - (b - 100));
    b = 100;
  }
  a = Math.max(0, Math.min(100, a));
  b = Math.max(0, Math.min(100, b));
  if (b - a < 1) return [0, 100];
  return [a, b];
}

/* Вычисляет прямоугольник обрезки [left, top, right, bottom] в % от общего плана (0..100)
   вокруг контура/подписи комнаты и всех её бирок, с контекстным запасом на соседние стены. */
function roomCropRect(plan, room, roomBadges, opts) {
  if (!plan) return null;
  const pts = [];
  if (room && Array.isArray(room.polygon)) {
    room.polygon.forEach(pt => {
      if (pt && isFinite(pt.left) && isFinite(pt.top)) pts.push(pt);
    });
  }
  if (room && room.label && isFinite(room.label.left) && isFinite(room.label.top)) {
    pts.push(room.label);
  }
  (Array.isArray(roomBadges) ? roomBadges : []).forEach(b => {
    if (b && isFinite(b.left) && isFinite(b.top)) pts.push(b);
  });
  if (!pts.length) return null;

  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  pts.forEach(p => {
    if (p.left < minX) minX = p.left;
    if (p.left > maxX) maxX = p.left;
    if (p.top < minY) minY = p.top;
    if (p.top > maxY) maxY = p.top;
  });

  const o = opts || {};
  const padRatio = o.padRatio != null ? o.padRatio : CONTEXT_PAD_RATIO;
  const minPad = o.minPad != null ? o.minPad : CONTEXT_PAD_MIN_PCT;
  const minSpan = o.minSpan != null ? o.minSpan : MIN_SPAN_PCT;

  const spanX = Math.max(0, maxX - minX);
  const spanY = Math.max(0, maxY - minY);
  const padX = Math.max(spanX * padRatio, minPad);
  const padY = Math.max(spanY * padRatio, minPad);

  const [left, right] = clampSpan(minX, maxX, padX, minSpan);
  const [top, bottom] = clampSpan(minY, maxY, padY, minSpan);

  if ((right - left) >= FULL_PLAN_SNAP && (bottom - top) >= FULL_PLAN_SNAP) {
    return [0, 0, 100, 100];
  }
  return [left, top, right, bottom];
}

function findPlanRoom(plan, roomId, roomName) {
  if (!plan || !Array.isArray(plan.rooms)) return null;
  if (roomId != null) {
    const idStr = String(roomId);
    const byId = plan.rooms.find(r => r && r.id != null && String(r.id) === idStr);
    if (byId) return byId;
  }
  if (roomName) {
    const norm = String(roomName).trim();
    const byName = plan.rooms.find(r => r && String(r.name || "").trim() === norm);
    if (byName) return byName;
  }
  return null;
}

function findRoomBadges(plan, roomId, postCards) {
  if (!plan || !Array.isArray(plan.badges)) return [];
  if (roomId != null) {
    const idStr = String(roomId);
    const byRoom = plan.badges.filter(b => b && b.roomId != null && String(b.roomId) === idStr);
    if (byRoom.length) return byRoom;
  }
  const nums = new Set((Array.isArray(postCards) ? postCards : []).map(c => String(c.number)));
  if (!nums.size) return [];
  return plan.badges.filter(b => b && nums.has(String(b.number)));
}

/* Собирает секции по помещениям и общий план для одного этажа (или всего одноэтажного проекта).
   args = {
     spec,         // выход planLabelsSpec() для этого этажа (может быть null)
     groups,       // [{ room, posts: [card, ...] }] в нужном порядке комнат
     floorName?,   // имя этажа для многоэтажного проекта (или "")
     includePlan,  // true если галочка «План с номерами» включена
     renderer,     // EPPlanLabels
     cropper,      // EPInstallPlan (нужен crop)
     deps          // { esc, drawSymbols }
   }
   Возвращает { overviewHtml, sections: [{ title, roomName, floorName, postCount, postCountText, planHtml, posts }] }. */
function buildFloor(args) {
  const a = args || {};
  const floorName = a.floorName ? String(a.floorName).trim() : "";
  const withFloor = text => floorName ? `${floorName} — ${text}` : text;
  const groups = (Array.isArray(a.groups) ? a.groups : []).filter(g => g && Array.isArray(g.posts) && g.posts.length > 0);
  const renderer = a.renderer;
  const cropper = a.cropper;
  const deps = a.deps || {};
  const includePlan = !!a.includePlan && !!a.spec && !!renderer && typeof renderer.layout === "function";

  let plan = null;
  let printSpec = null;
  let overviewHtml = "";
  if (includePlan) {
    printSpec = Object.assign({}, a.spec, {
      maxWidthMm: OVERVIEW_MAX_W_MM,
      maxHeightMm: OVERVIEW_MAX_H_MM,
      note: OVERVIEW_NOTE_BASE
    });
    plan = renderer.layout(printSpec);
    if (plan) {
      const note = groups.length
        ? `На следующих страницах — планы и карточки по помещениям (${groups.length}). ${OVERVIEW_NOTE_BASE}`
        : OVERVIEW_NOTE_BASE;
      overviewHtml = renderer.buildHtml(
        Object.assign({}, printSpec, {
          title: withFloor("Общий план"),
          note,
          clipFrame: false,
          flowNext: true
        }),
        deps,
        plan
      );
    }
  }

  const sections = groups.map(g => {
    const room = g.room || null;
    const roomName = (room && room.name && String(room.name).trim()) || "Без помещения";
    const roomId = room && room.id != null ? String(room.id) : null;
    const title = floorName ? `${floorName} · ${roomName}` : roomName;
    const postCount = g.posts.length;
    let planHtml = "";

    if (plan && cropper && typeof cropper.crop === "function") {
      const planRoom = room ? findPlanRoom(plan, roomId, roomName) : null;
      const roomBadges = findRoomBadges(plan, roomId, g.posts);
      const rect = roomCropRect(plan, planRoom, roomBadges);
      if (rect) {
        const keepNumbers = new Set(g.posts.map(c => String(c.number)));
        const cropped = cropper.crop(plan, rect[0], rect[1], rect[2], rect[3], {
          maxWidthMm: ROOM_MAX_W_MM,
          maxHeightMm: ROOM_MAX_H_MM,
          keepRoomId: roomId,
          keepNumbers
        });
        planHtml = renderer.buildHtml(
          Object.assign({}, printSpec, {
            title,
            hideTitle: true,
            note: ROOM_NOTE,
            clipFrame: true,
            flowNext: true
          }),
          deps,
          cropped
        );
      }
    }

    return {
      title,
      roomName,
      floorName,
      postCount,
      postCountText: pluralPosts(postCount),
      planHtml,
      posts: g.posts
    };
  });

  return { overviewHtml, sections };
}

const api = { pluralPosts, roomCropRect, buildFloor };
if (typeof window !== "undefined") window.EPInstallRoomPlan = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

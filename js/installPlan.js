/* Кадры листа монтажника: все слои обрезаем в одной системе координат. */
(() => {
"use strict";

// A4 с полями 14 мм и запасом под шапку первого листа.
const maxWidthMm = 182, maxHeightMm = 200;
const overlap = 9; // Сколько процентов общего плана брать за линией деления с каждой стороны.
const start = 50 - overlap, end = 50 + overlap;
const markerMarginMm = 3.5; // Бирка 22 px плюс белый ободок.
const note = "Номер на бирке — номер поста в карточках ниже.";

function crop(plan, left, top, right, bottom, opts) {
  const o = opts || {};
  const limW = o.maxWidthMm > 0 ? o.maxWidthMm : maxWidthMm;
  const limH = o.maxHeightMm > 0 ? o.maxHeightMm : maxHeightMm;
  const width = right - left, height = bottom - top;
  const aspectPct = plan.aspectPct * height / width;
  const widthMm = Math.min(limW, 100 * limH / aspectPct);
  const heightMm = widthMm * aspectPct / 100;
  const x = value => (value - left) * 100 / width;
  const y = value => (value - top) * 100 / height;
  const point = value => ({ left: x(value.left), top: y(value.top) });
  const labelInFrame = label => label.left >= left && label.left <= right && label.top >= top && label.top <= bottom;
  const image = plan.image;
  // Срезаем бирки только на внутренней границе. Даже на узком плане
  // пограничная бирка должна целиком остаться хотя бы на одном листе.
  const mx = Math.min(100 * markerMarginMm / widthMm, 100 * overlap / width);
  const my = Math.min(100 * markerMarginMm / heightMm, 100 * overlap / height);
  const keepRoomId = o.keepRoomId != null ? String(o.keepRoomId) : null;
  const keepNumbers = o.keepNumbers instanceof Set ? o.keepNumbers : null;

  return {
    ...plan, widthMm, aspectPct,
    image: image && { ...point(image), width: image.width * 100 / width, height: image.height * 100 / height },
    badges: plan.badges.map(badge => ({ ...badge, ...point(badge) }))
      .filter(badge => {
        const isOwn = (keepRoomId != null && badge.roomId != null && String(badge.roomId) === keepRoomId)
          || (keepNumbers && keepNumbers.has(String(badge.number)));
        if (isOwn) {
          return badge.left >= 0 && badge.left <= 100 && badge.top >= 0 && badge.top <= 100;
        }
        return (left === 0 || badge.left >= mx) && (right === 100 || badge.left <= 100 - mx)
          && (top === 0 || badge.top >= my) && (bottom === 100 || badge.top <= 100 - my);
      }),
    groupLines: plan.groupLines.map(line => ({
      x1: x(line.x1), x2: x(line.x2), y1: y(line.y1), y2: y(line.y2)
    })),
    rooms: plan.rooms.map(room => ({
      ...room,
      polygon: room.polygon?.map(point),
      label: room.label && labelInFrame(room.label) ? point(room.label) : null
    }))
  };
}

function fragmentFrames(plan, count) {
  if (count === 4) return [
    ["Сверху слева", 0, 0, end, end], ["Сверху справа", start, 0, 100, end],
    ["Снизу слева", 0, start, end, 100], ["Снизу справа", start, start, 100, 100]
  ];
  if (count !== 2) return [];
  return plan.aspectPct / 100 <= maxHeightMm / maxWidthMm
    ? [["Слева", 0, 0, end, 100], ["Справа", start, 0, 100, 100]]
    : [["Сверху", 0, 0, 100, end], ["Снизу", 0, start, 100, 100]];
}

function buildHtml(spec, count, renderer, deps) {
  if (!spec) return "";
  const floorName = (spec.floorName && String(spec.floorName).trim())
    || (deps && deps.floorName && String(deps.floorName).trim()) || "";
  const withFloor = text => floorName ? `${floorName} — ${text}` : text;
  const print = { ...spec, maxWidthMm, maxHeightMm, note };
  const plan = renderer.layout(print);
  if (!plan) return "";
  const frames = fragmentFrames(plan, count);
  if (!frames.length) {
    return renderer.buildHtml(
      floorName ? { ...print, title: withFloor(spec.title || "Расположение постов на плане"), flowNext: true }
        : { ...print, flowNext: true },
      deps, plan
    );
  }

  const draw = (layout, title, caption, clipFrame) =>
    renderer.buildHtml({ ...print, title, note: caption, clipFrame }, deps, layout);
  const overview = draw(plan, withFloor("Общий план"), `На следующих страницах — ${count} увеличенных фрагмента. ${note}`, false);
  return overview + frames.map(([position, ...rect], index) =>
    draw(crop(plan, ...rect), withFloor(`Фрагмент ${index + 1} из ${count} · ${position}`),
      "Часть соседней области видна для ориентира. Номера постов соответствуют карточкам.", true)
  ).join("");
}

const api = { buildHtml, fragmentFrames, crop };
if (typeof window !== "undefined") window.EPInstallPlan = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

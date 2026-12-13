/* Лист монтажника. Места для обозначений ищем заново в каждом кадре A4.
   Номер и его координаты остаются общими с обычным планом. */
(() => {
"use strict";

function intersects(a, b) {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function create(cards, mode, esc) {
  const byNumber = new Map();
  const shown = new Set();
  for (const card of cards) {
    const key = String(card.number);
    // В старом сохранении номера могут повторяться. Тогда используем таблицу.
    byNumber.set(key, byNumber.has(key) ? null : card);
  }

  function draw(layout) {
    if (mode !== "plan") return "";
    const width = layout.widthMm * 96 / 25.4;
    const height = width * layout.aspectPct / 100;
    const occupied = [];
    const points = layout.badges.map(badge => {
      const x = badge.left * width / 100, y = badge.top * height / 100;
      occupied.push({x:x-14, y:y-14, w:28, h:28});
      if (badge.groups?.length) occupied.push({x:x-42, y:y+13, w:84, h:22});
      return {x, y, card:byNumber.get(String(badge.number))};
    });
    for (const room of layout.rooms) {
      if (!room.label) continue;
      const w = Math.min(width, 12 + String(room.name).length * 7);
      occupied.push({x:room.label.left*width/100-w/2, y:room.label.top*height/100-9, w, h:18});
    }
    const strips = [];
    for (const {x, y, card} of points) {
      if (!card?.symbols.length) continue;
      const h = 20;
      const w = card.symbols.reduce((sum, symbol) => sum + Math.ceil(symbol.width * 16 / 24) + 1, 4);
      const candidates = [[x-w/2,y-14-h],[x+14,y-h/2],[x-14-w,y-h/2],[x-w/2,y+14]];
      const box = candidates.map(([left,top]) => ({x:left,y:top,w,h})).find(rect =>
        rect.x >= 1 && rect.x+w < width && rect.y >= 1 && rect.y+h < height &&
        !occupied.some(other => intersects(rect,other)));
      if (!box) continue;
      occupied.push(box);
      shown.add(card);
      strips.push(`<div class="plan-symbols" style="position:absolute;left:${box.x/width*100}%;top:${box.y/height*100}%;width:${w}px;height:${h}px;display:flex;align-items:center;justify-content:center;gap:1px;background:white;print-color-adjust:exact;-webkit-print-color-adjust:exact;border-radius:3px">${card.symbols.map(symbol => symbol.svg).join("")}</div>`);
    }
    return strips.join("");
  }

  function table() {
    const rows = cards.filter(card => !shown.has(card) && card.symbols.length);
    const style = "<style>.plan-symbols svg.install-symbol{height:16px;width:auto;flex:none}.symbol-list svg.install-symbol{height:22px;width:auto;vertical-align:middle}.symbol-list td,.symbol-list th{padding:4px 6px;border-bottom:1px solid #d6e1eb;text-align:left}.symbol-list tr{break-inside:avoid}.symbol-list td{overflow-wrap:anywhere}</style>";
    if (!rows.length) return style;
    const title = mode === "plan" ? "Посты без значков на плане" : "Обозначения постов";
    return style + `<section class="symbol-list" style="break-after:page">
      <h2 class="room-heading">${title}</h2>
      <table style="width:100%;border-collapse:collapse;table-layout:fixed">
        <thead><tr><th style="width:11%">Пост</th><th style="width:28%">Помещение</th><th>Механизмы в порядке карточки</th></tr></thead>
        <tbody>${rows.map(card => `<tr><td>№ ${esc(card.number)}</td><td>${esc(card.room || "—")}</td><td>${card.symbols.map(symbol => symbol.svg).join(" ")}</td></tr>`).join("")}</tbody>
      </table></section>`;
  }
  return {draw, table};
}

const api = {create};
if (typeof window !== "undefined") window.EPInstallSymbolLayout = api;
if (typeof module !== "undefined") module.exports = api;
})();

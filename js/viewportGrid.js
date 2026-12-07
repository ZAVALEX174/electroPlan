/* Покрытие видимой области сеткой в координатах чертежа. */
(() => {
"use strict";

const viewport = typeof window !== "undefined" ? window.EPViewport : require("./viewport.js");

function cover(view, width, height, step) {
  const corners = [
    { x: 0, y: 0 }, { x: width, y: 0 },
    { x: width, y: height }, { x: 0, y: height }
  ];
  const box = viewport.bounds(corners.map(point => viewport.screenToWorld(point, view)));
  // Начало совпадает с узлом сетки даже в отрицательных координатах.
  // Одна клетка запаса по краям скрывает швы при дробном зуме и повороте.
  const x = (Math.floor(box.minX / step) - 1) * step;
  const y = (Math.floor(box.minY / step) - 1) * step;
  const right = (Math.ceil(box.maxX / step) + 1) * step;
  const bottom = (Math.ceil(box.maxY / step) + 1) * step;
  return { x, y, width: right - x, height: bottom - y, step };
}

const api = { cover };
if (typeof window !== "undefined") window.EPViewportGrid = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

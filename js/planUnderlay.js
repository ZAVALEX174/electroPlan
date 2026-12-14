/* Мировая рамка картинки подложки. Содержимое вписывается в неё без растяжения. */
(() => {
"use strict";

const LIMIT = 100000;

function validSize(value) {
  return Number.isFinite(value) && value >= 1 && value <= LIMIT;
}

function validOffset(value) {
  return Number.isFinite(value) && Math.abs(value) <= LIMIT;
}

function normalize(value) {
  if (!value) return null;
  const { x, y, width, height } = value;
  return validOffset(x) && validOffset(y) && validSize(width) && validSize(height)
    ? { x, y, width, height }
    : null;
}

function resolve(box, width, height) {
  return normalize(box) || {
    x: 0,
    y: 0,
    width: validSize(width) ? width : 1,
    height: validSize(height) ? height : 1
  };
}

function contain(box, natW, natH) {
  const scale = Math.min(box.width / natW, box.height / natH);
  const width = natW * scale;
  const height = natH * scale;
  return {
    x: box.x + (box.width - width) / 2,
    y: box.y + (box.height - height) / 2,
    width,
    height
  };
}

function readNumber(input) {
  const value = input.value.trim().replace(",", ".");
  return value ? Number(value) : NaN;
}

function formatNumber(value) {
  return String(value).replace(".", ",");
}

function attach({ $, apply }) {
  const panel = $("planUnderlayControls");
  const form = $("planUnderlayForm");
  const x = $("planUnderlayX");
  const y = $("planUnderlayY");
  const width = $("planUnderlayWidth");
  const error = $("planUnderlayError");
  let current = null;
  let visibleWidth = 0;

  function sync(box, natW, natH, force=false) {
    const next = normalize(box);
    const nextWidth = next ? (natW > 0 && natH > 0 ? contain(next, natW, natH).width : next.width) : 0;
    panel.hidden = !next;
    if (!next) panel.open = false;
    if (!force && next && current && next.x === current.x && next.y === current.y &&
      next.width === current.width && next.height === current.height && nextWidth === visibleWidth) return;

    current = next;
    visibleWidth = nextWidth;
    error.hidden = true;
    x.value = next ? formatNumber(next.x) : "";
    y.value = next ? formatNumber(next.y) : "";
    width.value = next ? formatNumber(visibleWidth) : "";
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!current) return;
    const ratio = readNumber(width) / visibleWidth;
    const next = normalize({
      x: readNumber(x),
      y: readNumber(y),
      width: current.width * ratio,
      height: current.height * ratio
    });

    error.hidden = !!next;
    if (next) apply(next);
  });

  return { sync };
}

const api = { normalize, resolve, contain, attach };
if (typeof window !== "undefined") window.EPPlanUnderlay = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

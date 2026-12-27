/* Политика внешних изображений и автономная очистка SVG (SEC-007, SEC-014).
   Решение владельца: внешние изображения из прайсов и проектов разрешать только по явному
   подтверждению. До подтверждения EPCatalog.productImage возвращает локальное фото или ""
   (заглушка «Нет фото», 0 сетевых обращений во всех экранах и документах).
   Чистый модуль: без DOM и state. Двойной экспорт: window.EPExternalMedia и module.exports. */
(() => {
"use strict";

let externalAllowed = false;

function isExternalUrl(url) {
  const s = String(url == null ? "" : url).trim();
  return /^(?:https?:)?\/\//i.test(s);
}

function isAllowed() {
  return externalAllowed;
}

function setAllowed(value) {
  externalAllowed = !!value;
  return externalAllowed;
}

function reset() {
  externalAllowed = false;
}

function filterProductUrl(url) {
  const s = String(url == null ? "" : url).trim();
  if (!s) return "";
  if (isExternalUrl(s) && !externalAllowed) return "";
  return s;
}

function isPlaceholder(url) {
  return /no_photo/i.test(String(url || ""));
}

/* Сколько товаров каталога опираются на внешние http(s)-ссылки (без локальной замены). */
function countExternalInProducts(products) {
  let count = 0;
  for (const item of (Array.isArray(products) ? products : [])) {
    if (!item || typeof item !== "object") continue;
    const urls = [
      item.previewImageUrl || item.preview_image_url || "",
      item.detailImageUrl || item.detail_image_url || item.imageUrl || item.image_url || ""
    ].filter(u => u && !isPlaceholder(u));
    if (!urls.length) continue;
    const hasLocal = urls.some(u => !isExternalUrl(u));
    const hasExternal = urls.some(u => isExternalUrl(u));
    if (hasExternal && !hasLocal) count++;
  }
  return count;
}

/* Автономная очистка SVG (SEC-014): удаляет скрипты, foreignObject, обработчики событий,
   javascript:/vbscript: и внешние http(s):// ссылки, сохраняя вектор и встроенные data:image. */
function sanitizeSvgText(svgText) {
  if (typeof svgText !== "string" || !/<svg[\s/>]/i.test(svgText)) {
    throw new Error("Файл не является корректным SVG");
  }
  if (/<!\s*ENTITY\b/i.test(svgText)) {
    throw new Error("SVG содержит запрещённые объявления ENTITY");
  }
  let clean = svgText;
  clean = clean.replace(/<script\b[\s\S]*?<\/script\s*>/gi, "");
  clean = clean.replace(/<script\b[^>]*\/?>/gi, "");
  clean = clean.replace(/<foreignObject\b[\s\S]*?<\/foreignObject\s*>/gi, "");
  clean = clean.replace(/<foreignObject\b[^>]*\/?>/gi, "");
  clean = clean.replace(/<(?:iframe|object|embed)\b[\s\S]*?(?:<\/(?:iframe|object|embed)\s*>|\/?>)/gi, "");
  clean = clean.replace(/\s+on[a-z0-9_-]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
  clean = clean.replace(/\b(?:xlink:)?href\s*=\s*(?:"\s*(?:javascript|vbscript):[^"]*"|'\s*(?:javascript|vbscript):[^']*')/gi, "");
  clean = clean.replace(/\b(?:xlink:)?href\s*=\s*(?:"\s*(?:https?:)?\/\/[^"]*"|'\s*(?:https?:)?\/\/[^']*')/gi, "");
  clean = clean.replace(/url\(\s*['"]?\s*(?:https?:)?\/\/[^)]+\)/gi, "none");
  clean = clean.replace(/url\(\s*['"]?\s*(?:javascript|vbscript):[^)]+\)/gi, "none");
  return clean;
}

function decodeBase64Utf8(b64) {
  if (typeof Buffer !== "undefined") return Buffer.from(b64, "base64").toString("utf8");
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder("utf-8").decode(bytes);
}

function encodeBase64Utf8(text) {
  if (typeof Buffer !== "undefined") return Buffer.from(text, "utf8").toString("base64");
  const bytes = new TextEncoder().encode(text);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function sanitizeSvgDataUrl(dataUrl) {
  if (typeof dataUrl !== "string") throw new Error("Некорректный SVG");
  const m = /^data:image\/svg\+xml([^,]*),([\s\S]*)$/i.exec(dataUrl.trim());
  if (!m) throw new Error("Ожидался data-URL формата image/svg+xml");
  const isB64 = /;base64\b/i.test(m[1]);
  let raw;
  try {
    raw = isB64 ? decodeBase64Utf8(m[2]) : decodeURIComponent(m[2]);
  } catch {
    throw new Error("Не удалось декодировать SVG");
  }
  const clean = sanitizeSvgText(raw);
  return "data:image/svg+xml;base64," + encodeBase64Utf8(clean);
}

const api = {
  isExternalUrl,
  isAllowed,
  setAllowed,
  reset,
  filterProductUrl,
  countExternalInProducts,
  sanitizeSvgText,
  sanitizeSvgDataUrl
};
if (typeof window !== "undefined") window.EPExternalMedia = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

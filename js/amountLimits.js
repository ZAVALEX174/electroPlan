/* Границы денежных настроек общие для формы, входящего файла и расчёта (SEC-018).
   Чистый модуль: без DOM и state. Двойной экспорт: window.EPAmountLimits и module.exports. */
(() => {
"use strict";
const limits = Object.freeze({
  workPercent: 200,
  materialsPercent: 200,
  discountPercent: 100,
  vatPercent: 30,
  rateSurchargePercent: 100
});
const VAT_MODES = new Set(["none", "included", "surcharge"]);
const CURRENCIES = new Set(["EUR", "RUB"]);

function clamp(key, value) {
  const max = limits[key];
  if (max === undefined) return 0;
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(0, n)) : 0;
}

function terms(raw) {
  const out = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const key of Object.keys(limits)) {
    const value = raw[key];
    if (value != null && value !== "") out[key] = clamp(key, value);
  }
  if (raw.vatMode != null && VAT_MODES.has(raw.vatMode)) out.vatMode = raw.vatMode;
  if (typeof raw.vatEnabled === "boolean") out.vatEnabled = raw.vatEnabled;
  if (raw.displayCurrency != null && CURRENCIES.has(raw.displayCurrency)) out.displayCurrency = raw.displayCurrency;
  if (raw.eurRate != null && raw.eurRate !== "") {
    const r = Number(raw.eurRate);
    if (Number.isFinite(r) && r > 0) out.eurRate = r;
  }
  for (const key of ["lightingScheme", "backlight", "rateDate", "rateSource", "wallType"]) {
    const value = raw[key];
    if (value != null && value !== "") out[key] = value;
  }
  return out;
}

// Берём неизменённые настройки запуска. Для старых файлов надбавка равна нулю,
// а отсутствие режима НДС означает чтение прежней галочки vatEnabled.
function restoreTerms(defaults, raw) {
  const clean = terms(raw);
  return {
    ...terms(defaults), vatMode: null, wallType: undefined,
    eurRate: null, rateDate: null, rateSource: null, rateSurchargePercent: 0,
    ...clean, backlight: { ...defaults.backlight, ...clean.backlight }
  };
}
const api = { limits, clamp, terms, restoreTerms };
if (typeof window !== "undefined") window.EPAmountLimits = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

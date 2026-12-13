/* Обозначения К11(д), по таблице Вадима и прототипу встречи 30.11.
   Чистый рендерер одного изделия. Состав и роли получает от расчёта.
   Телефон, вывод кабеля и неизвестные позиции обозначаются текстом,
   пока рисунки этих позиций не подтверждены. */
(() => {
"use strict";

const ROLES = {
  switch: ["switch", "В"],
  changeover: ["changeover", "П"],
  inverter: ["inverter", "И"],
  button: ["button", "Кн"],
  sensor: ["motion", null],
  bluetooth: ["bluetooth", null]
};
const DRAWINGS = {
  motion: '<path d="M2 12a8 8 0 0 1 16 0"/><circle cx="10" cy="12" r="3"/>',
  bell: '<path d="M3.5 14.5h13c-1.6-1.8-2-2.8-2-5.5A4.5 4.5 0 0 0 5.5 9c0 2.7-.4 3.7-2 5.5ZM8.5 17h3"/>',
  thermostat: '<path d="M8 11V4a2 2 0 1 1 4 0v7a4 4 0 1 1-4 0Zm2-1v5"/><circle cx="10" cy="15" r="1.3" fill="currentColor"/>',
  wifi: '<path d="M3 16A13 13 0 0 1 16 3M7 16a9 9 0 0 1 9-9m-5 9a5 5 0 0 1 5-5"/><circle cx="16" cy="16" r="1.2" fill="currentColor"/>',
  bluetooth: '<path d="M10 2v16l4.7-4.2L5 5.5m5-3.5 4.7 4.2L5 14.5"/>',
  "shutters-fixed": '<path d="M7.5 5.5 2 10l5.5 4.5ZM12.5 5.5 18 10l-5.5 4.5Z" fill="currentColor"/>',
  "shutters-momentary": '<path d="m7 6-5 4 5 4m6-8 5 4-5 4"/>',
  socket: '<circle cx="7" cy="10" r="1.5" fill="currentColor"/><circle cx="13" cy="10" r="1.5" fill="currentColor"/>',
  "socket-cover": '<circle cx="7" cy="7" r="1.5" fill="currentColor"/><circle cx="13" cy="7" r="1.5" fill="currentColor"/><text x="10" y="17" text-anchor="middle" stroke="none" fill="currentColor" font-size="7">КР</text>'
};

function escape(value) {
  return String(value ?? "").replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

/* Названия используются для старых снимков без функциональных атрибутов.
   Неизвестная клавиша без рассчитанной роли получает явный вопрос. */
function definition(product, role) {
  if (Object.hasOwn(ROLES, role)) return ROLES[role];
  const name = String(product?.name || "").toLowerCase().replace(/ё/g, "е");
  const group = String(product?.functionalGroup || "").toLowerCase();
  const subgroup = String(product?.functionalSubgroup || "").toLowerCase();
  if (/dnd/i.test(name)) return ["dnd", "DND"];
  if (/pls/i.test(name)) return ["pls", "PLS"];
  if (/bluetooth/.test(name + group + subgroup)) return ["bluetooth", null];
  if (/датчик движения/.test(name + subgroup)) return ["motion", null];
  if (/термостат|терморегулятор/.test(name + group)) return ["thermostat", null];
  if (/вентилятор/.test(name)) return ["fan", "3210"];
  if (/диммер|светорегулятор/.test(name + subgroup)) return ["dimmer", "Д"];
  if (!/розет/.test(name) && /жалюзи|штор/.test(name + group)) {
    if (/без фиксации|возврат|кнопк/.test(name)) return ["shutters-momentary", null];
    if (/с фиксацией/.test(name)) return ["shutters-fixed", null];
    return ["unknown", "?"];
  }
  if (/звонок|звонк|зуммер/.test(name)) return ["bell", null];
  if (/wi[ -]?fi/.test(name)) return ["wifi", null];
  if (/вывод кабеля|выход кабеля/.test(name)) return ["cable", "КАБ"];
  if (/телефон|rj[ -]?11/.test(name)) return ["phone", "ТЕЛ"];
  if (/rj[ -]?45/.test(name)) return ["rj45", "RJ45"];
  if (/hdmi/.test(name)) return ["hdmi", "HDMI"];
  if (/телевиз|\bтв\b|\btv\b/.test(name)) return ["tv", "ТВ"];
  // Комбинированная силовая розетка с USB сохраняет оба вида подключения.
  const socket = /розет/.test(name) && /силов|sicury|2[пp]|220|250в|schuko|немецк|usa|евро/.test(name + group);
  if (/usb/.test(name)) {
    if (socket) return ["socket-usb", "•• USB"];
    const pair = name.match(/([ac])\s*\+\s*([ac])/i);
    if (pair) return ["usb", "USB " + (pair[1] + "+" + pair[2]).toUpperCase()];
    const port = name.match(/(?:usb[ -]*([ac])\b|\b([ac])[ -]*usb)/i);
    return ["usb", port ? "USB " + (port[1] || port[2]).toUpperCase() : "USB"];
  }
  if (socket) return [/крышк/.test(name) ? "socket-cover" : "socket", null];
  if (/заглушк|фальшблок/.test(name)) return ["blank", "Z"];
  if (Object.hasOwn(ROLES, product?.controlRole)) return ROLES[product.controlRole];
  if (/инвертор|перекрест/.test(name)) return ["inverter", "И"];
  if (/переключател/.test(name)) return ["changeover", "П"];
  if (/выключател/.test(name)) return ["switch", "В"];
  if (/кнопк/.test(name)) return ["button", "Кн"];
  return ["unknown", "?"];
}

function width(product) {
  const span = Number(product?.moduleSpan);
  return Number.isFinite(span) && span >= 0.5 && span <= 8 ? span * 20 + 4 : 24;
}

const TITLES = {
  switch: "Выключатель", changeover: "Переключатель", inverter: "Инвертор", button: "Кнопка",
  motion: "Датчик движения", bell: "Звонок", thermostat: "Термостат", wifi: "Wi-Fi",
  bluetooth: "Bluetooth", "shutters-fixed": "Жалюзи с фиксацией", "shutters-momentary": "Жалюзи без фиксации",
  socket: "Силовая розетка", "socket-cover": "Розетка с крышкой", "socket-usb": "Розетка с USB",
  usb: "USB", phone: "Телефон", cable: "Вывод кабеля", rj45: "RJ45", hdmi: "HDMI", tv: "ТВ",
  blank: "Заглушка", dimmer: "Диммер", fan: "Вентилятор", dnd: "DND", pls: "PLS", unknown: "Неизвестное изделие"
};

function render(product, role) {
  const [kind, label] = definition(product, role);
  const size = width(product);
  const title = escape(TITLES[kind]);
  const body = label === null
    ? '<g transform="translate(' + (size / 2 - 10) + ' 2)" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round">' + DRAWINGS[kind] + '</g>'
    : '<text x="' + size / 2 + '" y="15" text-anchor="middle" font-family="Arial,sans-serif" font-size="' + (label.length > 4 ? 6 : label.length > 2 ? 8 : 11) + '" fill="currentColor">' + escape(label) + '</text>';
  return '<svg xmlns="http://www.w3.org/2000/svg" class="install-symbol" data-symbol="' + kind + '" role="img" aria-label="' + title + '" width="' + size + '" height="24" viewBox="0 0 ' + size + ' 24"><title>' + title + '</title><rect x="1" y="1" width="' + (size - 2) + '" height="22" rx="1" fill="white" stroke="currentColor" stroke-width="1.2"/>' + body + '</svg>';
}

const api = { render, width };
if (typeof window !== "undefined") window.EPInstallSymbols = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

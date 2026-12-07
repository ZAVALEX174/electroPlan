/* Автоматическое размещение инверторов внутри классической группы.
   Встреча 30.11, часть 1, 04:19–06:09 — широкое совместимое место имеет приоритет.
   Канонический порядок и число ролей получает от существующего расчёта. */
(() => {
"use strict";

function assign(groups, { describe, compatible, classicRole, roles }) {
  const assignments = new Map();

  for (const group of groups) {
    if (group.placeCount < 3) continue;

    const byOrdinal = new Map();
    group.places.forEach((index, position) => {
      const ordinal = group.placeOrdinals[position];
      if (!byOrdinal.has(ordinal)) byOrdinal.set(ordinal, []);
      byOrdinal.get(ordinal).push({ index, detail: describe(index) });
    });

    const movable = [];
    for (const [ordinal, entries] of byOrdinal) {
      // Ручное решение и недостоверные данные фиксируют всё место управления.
      if (entries.some(entry => entry.detail.fixed)) continue;
      const canonical = classicRole(ordinal, group.placeCount);
      const canSwitch = entries.every(entry => compatible(entry.index, roles.CHANGEOVER));
      const canInvert = entries.every(entry => compatible(entry.index, roles.INVERTER));
      const widths = entries.map(entry => {
        const width = entry.detail.width;
        return Number.isFinite(width) && width > 0 ? width : 0;
      });
      movable.push({
        ordinal, entries, canonical,
        gain: Number(canInvert) - Number(canSwitch),
        width: canInvert ? Math.min(...widths) : 0
      });
    }

    const inverterCount = movable.filter(place => place.canonical === roles.INVERTER).length;
    // При заданном числе инверторов gain максимизирует число совместимых мест.
    // При равном результате предпочтительна большая ширина, затем прежняя роль.
    movable.sort((a, b) => b.gain - a.gain || b.width - a.width
      || Number(b.canonical === roles.INVERTER) - Number(a.canonical === roles.INVERTER)
      || a.ordinal - b.ordinal);

    movable.forEach((place, position) => {
      const role = position < inverterCount ? roles.INVERTER : roles.CHANGEOVER;
      if (role === place.canonical) return;
      place.entries.forEach(entry => assignments.set(entry.index, role));
    });
  }

  return assignments;
}

const api = { assign };
if (typeof window !== "undefined") window.EPLightingRolePlacement = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

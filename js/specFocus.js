/* Блок 7 (З4): чистый расчёт целевого поля скидки после перерисовки #specList.
   При изменении личной скидки одной строки спецификации:
     - две строки могут слиться в одну (индексы последующих строк сдвигаются вверх);
     - строка может остаться на месте или переместиться.
   Восстанавливать фокус по старому числовому индексу (data-disc-row) ошибочно: он уводит
   курсор на чужую строку или теряет фокус, если число строк уменьшилось.
   Здесь мы сопоставляем строки по их реальным объектам (group.members), а не по индексу.

   Чистый модуль (ни DOM, ни state). Двойной экспорт: window.EPSpecFocus / module.exports. */
(() => {
"use strict";

function isEditableGroup(g) {
  return !!(g && !g.topUp);
}

/* Возвращает индекс строки в groups (только среди обычных не-topUp строк), содержащей
   хотя бы один объект из memberSet. Если не найдено — -1. */
function findRowByMembers(groups, memberSet) {
  if (!Array.isArray(groups) || !memberSet || !memberSet.size) return -1;
  for (let i = 0; i < groups.length; i++) {
    const g = groups[i];
    if (!isEditableGroup(g) || !Array.isArray(g.members)) continue;
    for (const m of g.members) {
      if (memberSet.has(m)) return i;
    }
  }
  return -1;
}

function editableIndices(groups) {
  const out = [];
  if (!Array.isArray(groups)) return out;
  for (let i = 0; i < groups.length; i++) {
    if (isEditableGroup(groups[i])) out.push(i);
  }
  return out;
}

/* Вычисляет индекс data-disc-row в newGroups, куда нужно вернуть фокус после applyItemDiscount.
   Аргументы:
     oldGroups  — _specGroups до пересчёта;
     newGroups  — _specGroups после пересчёта;
     editedRow  — числовой индекс строки, которую редактировали;
     targetRow  — числовой индекс строки, куда шёл фокус (null/undefined, если ушёл вне #specList);
     opts       — { viaTab?: boolean } (true, если переход был по Tab / Shift+Tab).
   Возвращает числовой индекс в newGroups либо null (если фокус ушёл наружу и возвращать не надо). */
function resolveNextRow(oldGroups, newGroups, editedRow, targetRow, opts) {
  if (targetRow == null || !isFinite(Number(targetRow))) return null;
  const edIdx = Number(editedRow);
  const tgtIdx = Number(targetRow);
  if (!Array.isArray(oldGroups) || !Array.isArray(newGroups)) return null;

  const editable = editableIndices(newGroups);
  if (!editable.length) return null;

  const edGroup = oldGroups[edIdx];
  const tgtGroup = oldGroups[tgtIdx];
  const edMembers = new Set((edGroup && Array.isArray(edGroup.members)) ? edGroup.members : []);
  const tgtMembers = new Set((tgtGroup && Array.isArray(tgtGroup.members)) ? tgtGroup.members : []);

  const newEdIdx = findRowByMembers(newGroups, edMembers);
  // 1) Остались в том же поле (Enter, стрелки spinbutton и т.п.)
  if (tgtIdx === edIdx) {
    if (newEdIdx >= 0) return newEdIdx;
    return editable.includes(tgtIdx) ? tgtIdx : editable[editable.length - 1];
  }

  // 2) Переходили на ДРУГУЮ строку спецификации (Tab, Shift+Tab или клик мышью)
  const newTgtIdx = findRowByMembers(newGroups, tgtMembers);
  if (newTgtIdx >= 0) {
    // Строки НЕ слились — целевая строка просто могла сместиться на другой индекс
    if (newTgtIdx !== newEdIdx) return newTgtIdx;

    // Строки СЛИЛИСЬ в одну (З4): целевая строка объединилась с отредактированной.
    // Если пользователь шёл вперёд (Tab → следующая строка), двигаем фокус на следующую
    // редактируемую строку после объединённой, чтобы не застревать на той же строке дважды.
    const pos = editable.indexOf(newEdIdx);
    if ((!opts || opts.viaTab !== false) && tgtIdx > edIdx && pos >= 0 && pos + 1 < editable.length) {
      return editable[pos + 1];
    }
    return newEdIdx;
  }

  // Фолбэк (если старых members не было в заглушке): сохраняем прежний индекс в пределах списка.
  if (editable.includes(tgtIdx)) return tgtIdx;
  return editable[Math.min(editable.length - 1, Math.max(0, tgtIdx))];
}

const api = { resolveNextRow, findRowByMembers };
if (typeof window !== "undefined") window.EPSpecFocus = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

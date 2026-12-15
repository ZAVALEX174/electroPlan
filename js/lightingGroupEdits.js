/* Общий ввод групп использует позиции и поля размещённых постов. */
(() => {
"use strict";

const builderSlots = typeof window !== "undefined" ? window.EPBuilderSlots : require("./builderSlots.js");

function rows(posts, rooms, { keySlotKind, moduleLayout, roleLabel }) {
  const roomNames = new Map(rooms.map(room => [room.id, room.name]));
  return posts.slice().sort((a, b) => (Number(a.number) || 0) - (Number(b.number) || 0)).flatMap(post => {
    const slots = builderSlots.fromPost(post, keySlotKind);
    const layout = moduleLayout(post);
    const keys = slots.flatMap((slot, index) => {
      if (keySlotKind(slot.id) !== true) return [];
      const { item, label } = layout[index];
      return [{
        index, slotId: slot.id, label, name: item.name, code: item.code,
        group: slot.group, cross: slot.cross, mechanism: roleLabel(slot.mech, item)
      }];
    });
    return keys.length ? [{
      id: post.id, number: post.number, name: post.name,
      room: roomNames.get(post.roomId) || "Без помещения", keys
    }] : [];
  });
}

/* Сначала проверяем весь пакет. У поста могли измениться состав или поля
   клавиши с момента открытия окна. Чужие поля и данные соседних слотов не копируем. */
function apply(posts, baseline, changes, keySlotKind) {
  if (!changes.length) return posts;
  const byId = new Map(posts.map(post => [post.id, post]));
  const baselineById = new Map(baseline.map(row => [row.id, new Map(row.keys.map(key => [key.index, key]))]));
  const staged = new Map();
  for (const change of changes) {
    const post = byId.get(change.postId);
    const before = baselineById.get(change.postId)?.get(change.index);
    if (!post || !before || Number(post.mechanismIds?.[change.index]) !== before.slotId
      || keySlotKind(before.slotId) !== true) return null;
    const values = [["keyGroups", "group"], ["keyCrossNumbers", "cross"]];
    for (const [field, key] of values) {
      const current = post[field];
      const value = change[key];
      if (String(current?.[change.index] ?? "") !== before[key] || typeof value !== "string"
        || (value !== before[key] && value.length > builderSlots.GROUP_NAME_MAX)) return null;
      if (value === before[key]) continue;
      const updated = staged.get(post.id) || { ...post };
      if (updated[field] === current) {
        updated[field] = Array.isArray(current) ? current.slice() : [];
        while (updated[field].length < post.mechanismIds.length) updated[field].push("");
      }
      updated[field][change.index] = value;
      staged.set(post.id, updated);
    }
  }
  return staged.size ? posts.map(post => staged.get(post.id) || post) : posts;
}

const api = { rows, apply };
if (typeof window !== "undefined") window.EPLightingGroupEdits = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

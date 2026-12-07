const test = require("node:test");
const assert = require("node:assert/strict");
const edit = require("../js/lightingGroupEdits.js");
const slots = require("../js/builderSlots.js");
const postsModel = require("../js/posts.js");
const light = require("../js/lightingGroups.js");
const lightingPlan = require("../js/lightingPlan.js");

const items = new Map([
  [1, { id: 1, code: "20021", name: "Клавиша", control: "key", span: 1 }],
  [2, { id: 2, code: "30208.B", name: "Розетка", span: 2 }],
  [3, { id: 3, code: "09001", name: "Цельный выключатель", control: "integrated", span: 1 }]
]);
const product = id => items.get(id);
const keySlotKind = id => items.has(id) ? !!product(id).control : null;
const makeRows = posts => edit.rows(posts, [{ id: "k", name: "Кухня" }], {
  keySlotKind,
  moduleLayout: post => postsModel.moduleLayout(post.mechanismIds, { product, mechanismSpan: item => item?.span }),
  roleLabel: role => light.ROLE_LABELS[role] || ""
});

test("список включает только места управления с теми же номерами модулей, что раскладка", () => {
  const post = { id: "p", number: 2, roomId: "k", mechanismIds: [2, 1, 999, 3],
    keyGroups: ["", "4.10", "Старая группа", ""], keyMechanisms: ["", "button"] };
  const rows = makeRows([{ id: "s", number: 1, mechanismIds: [2] }, post]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].room, "Кухня");
  assert.deepEqual(rows[0].keys.map(k => [k.index, k.label, k.code, k.group, k.mechanism]),
    [[1, "3", "20021", "4.10", "Кнопка"], [3, "5", "09001", "", ""]]);
});

test("пакет правит только выбранные поля и сохраняет старую запись о пропавшей клавише", () => {
  const p = { id: "p", number: 1, mechanismIds: [1, 999, 3], keyGroups: ["", "Лестница"],
    keyCrossNumbers: ["", "9"], keyMechanisms: ["switch"], flatHalves: ["bottom"], wallType: "solid" };
  const old = { id: "old", number: 2, mechanismIds: [1] };
  const posts = [p, old];
  const baseline = makeRows(posts);
  const updated = edit.apply(posts, baseline, [
    { postId: "p", index: 0, group: "4.10", cross: "4.10" },
    { postId: "p", index: 2, group: "4.1", cross: "" },
    { postId: "old", index: 0, group: "Вход", cross: "" }
  ], keySlotKind);
  assert.deepEqual(updated, [
    { ...p, keyGroups: ["4.10", "Лестница", "4.1"], keyCrossNumbers: ["4.10", "9", ""] },
    { ...old, keyGroups: ["Вход"] }
  ]);
  assert.deepEqual(p.keyGroups, ["", "Лестница"]);
  assert.equal(edit.apply(posts, baseline, [], keySlotKind), posts);
  assert.equal(edit.apply(posts, baseline, [
    { postId: "p", index: 0, group: "Подмена", cross: "" },
    { postId: "p", index: 1, group: "", cross: "" }
  ], keySlotKind), null);
  assert.deepEqual(p.keyGroups, ["", "Лестница"]);
});

test("устаревший черновик не перезаписывает правки в посте", () => {
  const previous = { id: "p", number: 1, mechanismIds: [1], keyGroups: ["Вход"] };
  const changed = { ...previous, keyGroups: ["Прихожая"] };
  const patch = [{ postId: "p", index: 0, group: "Холл", cross: "3" }];
  assert.equal(edit.apply([changed], makeRows([previous]), patch, keySlotKind), null);
  assert.deepEqual(changed.keyGroups, ["Прихожая"]);
});

test("номера из общего окна доходят до расчёта состава и цены с 2, 3 и 4 местами", () => {
  const mechanisms = {
    changeover: { id: 201454, code: "20005.0", price: 25.79 },
    inverter: { id: 201456, code: "20013.0", price: 42.33 },
    switch: { id: 201453, code: "20001.0", price: 20.26 }
  };
  const expected = [
    { cents: 5158, codes: ["20005.0", "20005.0"] },
    { cents: 9391, codes: ["20005.0", "20005.0", "20013.0"] },
    { cents: 13624, codes: ["20005.0", "20005.0", "20013.0", "20013.0"] }
  ];
  expected.forEach(({ cents, codes }, idx) => {
    const initial = codes.map((_, n) => ({ id: "p" + n, number: n + 1, roomId: "r" + n, mechanismIds: [1] }));
    const changes = initial.map(post => ({ postId: post.id, index: 0, group: "Метка " + post.number, cross: "4.10" }));
    const updated = edit.apply(initial, makeRows(initial), changes, keySlotKind);
    const places = lightingPlan.collect(updated, { product, controlKind: item => item.control, seriesOf: () => ["Eikon Exe"] });
    const result = light.plan({ scheme: "classic", places }, { findMechanism: ({ role }) => mechanisms[role] });
    assert.equal(result.groups.length, 1);
    assert.equal(result.groups[0].placeCount, idx + 2);
    assert.deepEqual(result.places.map(place => place.code), codes);
    assert.equal(result.places.reduce((sum, place) => sum + Math.round(mechanisms[place.role].price * 100), 0), cents);
  });
});

/* Тесты окна инструкции пользователя (EPUserGuide): темы, выпадающий список,
   поиск, аккордеоны, память в EPPrefs, отдельная вкладка и экранирование XSS. */
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const EPUserGuide = require("../js/userGuide.js");

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
}[c]));

test("EPUserGuide: содержит 10 уникальных тем с непустыми заголовками и контентом", () => {
  assert.equal(EPUserGuide.TOPICS.length, 10);
  const ids = new Set();
  for (const t of EPUserGuide.TOPICS) {
    assert.ok(t.id && !ids.has(t.id));
    ids.add(t.id);
    assert.ok(t.title && t.summary && Array.isArray(t.blocks) && t.blocks.length > 0);
  }
});

test("EPUserGuide: filterTopics ищет по словам в заголовках, тексте и таблицах", () => {
  const gkl = EPUserGuide.filterTopics("ГКЛ");
  assert.ok(gkl.some(t => t.id === "walls"), "находит тему про стены ГКЛ");

  const cross = EPUserGuide.filterTopics("проходной Vintage");
  assert.ok(cross.some(t => t.id === "lighting"), "находит тему про группы света");

  const none = EPUserGuide.filterTopics("несуществующееслово12345");
  assert.equal(none.length, 0);
});

test("EPUserGuide: renderBodyHtml рендерит все темы аккордеонами, конкретную тему, поиск и экранирует XSS", () => {
  const allHtml = EPUserGuide.renderBodyHtml("all", "", { esc });
  assert.equal((allHtml.match(/<details class="ug-acc"/g) || []).length, 10, "в режиме 'all' ровно 10 аккордеонов");
  assert.ok(allHtml.includes('data-ug-expand="all"'));

  const oneHtml = EPUserGuide.renderBodyHtml("lighting", "", { esc });
  assert.ok(oneHtml.includes("8. Группы света и проходные связи"));
  assert.ok(!oneHtml.includes("<details"), "в режиме одной темы аккордеон не нужен");

  const searchXss = EPUserGuide.renderBodyHtml("all", "<script>alert(1)</script>", { esc });
  assert.ok(!searchXss.includes("<script>alert(1)</script>"), "запрос поиска экранирован");
  assert.ok(searchXss.includes("&lt;script&gt;alert(1)&lt;/script&gt;"));
});

test("EPUserGuide: buildStandaloneHtml строит полную автономную HTML-страницу со всеми темами и содержанием", () => {
  const html = EPUserGuide.buildStandaloneHtml({ esc });
  assert.match(html, /<!doctype html>/i);
  assert.ok(html.includes("ElectroPlan Pro — Инструкция пользователя"));
  for (const t of EPUserGuide.TOPICS) {
    assert.ok(html.includes(`id="${t.id}"`), `секция ${t.id} присутствует`);
  }
});

test("EPUserGuide.attach: выпадающий список, кнопки Назад/Вперёд, поиск и память темы в EPPrefs", () => {
  const makeNode = (extra) => Object.assign({
    value: "", innerHTML: "", textContent: "", disabled: false, scrollTop: 0,
    classList: { s: new Set(), add(c) { this.s.add(c); }, remove(c) { this.s.delete(c); }, contains(c) { return this.s.has(c); } },
    focus() {}, querySelectorAll() { return []; }
  }, extra);
  const nodes = {
    userGuideModal: makeNode(),
    userGuideBtn: makeNode(),
    userGuideClose: makeNode(),
    userGuideCloseBtn: makeNode(),
    userGuideTopicSelect: makeNode(),
    userGuideSearch: makeNode(),
    userGuideBody: makeNode(),
    userGuidePrevBtn: makeNode(),
    userGuideNextBtn: makeNode(),
    userGuidePopoutBtn: makeNode()
  };
  const prefs = { map: {}, get(k, d) { return k in this.map ? this.map[k] : d; }, set(k, v) { this.map[k] = v; } };
  const api = EPUserGuide.attach({ $: id => nodes[id], esc, EPPrefs: prefs, toast: () => {} });

  assert.ok(nodes.userGuideTopicSelect.innerHTML.includes('value="all"'));
  assert.ok(nodes.userGuideTopicSelect.innerHTML.includes('value="lighting"'));

  nodes.userGuideBtn.onclick();
  assert.equal(api.isOpen(), true);
  assert.equal(nodes.userGuideTopicSelect.value, "all");

  // Выбор темы из выпадающего списка
  nodes.userGuideTopicSelect.value = "walls";
  nodes.userGuideTopicSelect.onchange();
  assert.equal(prefs.map.userGuideTopic, "walls", "выбранная тема сохранена в EPPrefs");
  assert.ok(nodes.userGuideBody.innerHTML.includes("6. Тип стены: ГКЛ и Бетон"));
  assert.equal(nodes.userGuidePrevBtn.disabled, false);
  assert.equal(nodes.userGuideNextBtn.disabled, false);

  // Переход к следующей теме
  nodes.userGuideNextBtn.onclick();
  assert.equal(nodes.userGuideTopicSelect.value, "builder-library");

  // Повторное открытие восстанавливает сохранённую тему
  api.close();
  assert.equal(api.isOpen(), false);
  api.open();
  assert.equal(nodes.userGuideTopicSelect.value, "builder-library");
});

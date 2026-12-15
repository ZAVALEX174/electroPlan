/* Общее окно редактирования групп у размещённых постов. */
(() => {
"use strict";

const text = value => value == null ? "" : String(value);

function attach({ $, read, apply, fieldMax, locations }) {
  const modal = $("lightingGroupsEditorModal");
  const list = $("lightingGroupsEditorList");
  const error = $("lightingGroupsEditorError");
  const saveButton = $("lightingGroupsEditorSave");
  const openButton = $("lightingGroupsEditBtn");
  let opener = null;
  let rows = [];

  function element(tag, className, value) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (value != null) node.textContent = text(value);
    return node;
  }

  function field(row, property, caption, context) {
    const label = element("label", "lighting-group-field");
    label.append(element("span", "", caption));
    const input = element("input");
    input.type = "text";
    input.value = row[property];
    input.maxLength = fieldMax;
    input.autocomplete = "off";
    input.setAttribute("aria-label", caption + " · " + context);
    input.dataset.groupField = property;
    input.addEventListener("input", () => { error.hidden = true; });
    label.append(input);
    return { label, input };
  }

  function render() {
    rows = [];
    list.replaceChildren();
    error.hidden = true;
    const posts = read();
    const places = locations?.();
    for (const post of posts) {
      if (!post.keys.length) continue;
      const section = element("section", "lighting-group-post");
      const heading = element("div", "lighting-group-post-head");
      const title = "Пост № " + text(post.number);
      heading.append(element("h3", "", title));
      const place = places?.get(post.id);
      if (place?.floor) heading.append(element("b", "light-floor-name", place.floor));
      const details = [post.room, post.name].filter(Boolean).join(" · ");
      if (details) heading.append(element("span", "", details));
      section.append(heading);

      for (const key of post.keys) {
        const row = {
          postId: post.id, index: key.index,
          group: text(key.group), cross: text(key.cross)
        };
        const keyRow = element("div", "lighting-group-key");
        const identity = element("div", "lighting-group-key-name");
        const slot = "Модуль " + text(key.label);
        identity.append(element("strong", "", slot));
        identity.append(element("span", "", key.name));
        if (key.code) identity.append(element("small", "", key.code));
        if (key.mechanism) identity.append(element("small", "lighting-group-manual", "Вручную · " + text(key.mechanism)));
        const context = title + ", " + slot;
        const group = field(row, "group", "Группа света", context);
        const cross = field(row, "cross", "№ проходной", context);
        row.groupInput = group.input;
        row.crossInput = cross.input;
        rows.push(row);
        keyRow.append(identity, group.label, cross.label);
        if (places) {
          row.place = place;
          row.hint = element("small", "light-floor-hint");
          keyRow.append(row.hint);
          cross.input.addEventListener("input", () => EPFloorLighting.preview(rows));
        }
        section.append(keyRow);
      }
      list.append(section);
    }
    if (places) EPFloorLighting.preview(rows);
    saveButton.disabled = rows.length === 0;
    if (!rows.length) {
      list.append(element("p", "lighting-group-empty",
        "На плане пока нет клавиш для назначения групп света. Разместите пост с клавишами и откройте это окно."));
    }
  }

  function isOpen() {
    return modal.classList.contains("open");
  }

  function close() {
    if (!isOpen()) return;
    modal.classList.remove("open");
    rows = [];
    if (opener && opener.isConnected) opener.focus();
  }

  function open() {
    opener = document.activeElement;
    render();
    modal.classList.add("open");
    const focusTarget = list.querySelector("input") || $("lightingGroupsEditorClose");
    focusTarget.focus();
  }

  function save() {
    const changes = rows.filter(row =>
      row.groupInput.value !== row.group || row.crossInput.value !== row.cross
    ).map(row => ({
      postId: row.postId, index: row.index,
      group: row.groupInput.value, cross: row.crossInput.value
    }));
    if (!changes.length || apply(changes) === true) {
      close();
      return;
    }
    error.textContent = "Посты изменились во время редактирования. Проверьте проект и откройте окно заново.";
    error.hidden = false;
  }

  modal.addEventListener("keydown", event => {
    if (event.key === "Enter" && event.target.tagName === "INPUT") {
      event.preventDefault();
      return;
    }
    if (event.key !== "Tab") return;
    const focusable = [...modal.querySelectorAll("button:not(:disabled), input:not(:disabled)")];
    const first = focusable[0], last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  });
  openButton.addEventListener("click", open);
  $("lightingGroupsEditorClose").addEventListener("click", close);
  $("lightingGroupsEditorCancel").addEventListener("click", close);
  saveButton.addEventListener("click", save);
  modal.addEventListener("click", event => { if (event.target === modal) close(); });

  return { close, isOpen };
}

const api = { attach };
if (typeof window !== "undefined") window.EPLightingGroupsEditor = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

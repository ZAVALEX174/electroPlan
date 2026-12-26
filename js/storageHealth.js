/* Индикатор состояния автосохранения проекта в браузере (Блок 2.5).
   Мотив: при переполнении квоты IndexedDB / localStorage или запрете хранилища
   всплывающий тост гаснет через 3 секунды, и пользователь рискует продолжать работу,
   не заметив, что изменения не сохраняются. Этот модуль держит единые тексты и рендер
   постоянного предупреждения с кнопкой «Скачать проект». */
(() => {
"use strict";

function statusFor(mode) {
  if (mode === "noplan") {
    return {
      visible: true,
      severity: "warn",
      text: "Чертёж не поместился в память браузера — сохранены посты и комнаты. Скачайте проект в файл, чтобы не потерять чертёж."
    };
  }
  if (mode === "failed") {
    return {
      visible: true,
      severity: "error",
      text: "Автосохранение в браузере не сработало (не хватает места или доступ закрыт). Скачайте проект в файл, чтобы не потерять изменения."
    };
  }
  return { visible: false, severity: "ok", text: "" };
}

function render(node, mode, deps) {
  if (!node) return statusFor(mode);
  const info = statusFor(mode);
  const d = deps || {};
  const esc = typeof d.esc === "function" ? d.esc : (v => String(v == null ? "" : v));
  if (!info.visible) {
    node.hidden = true;
    node.innerHTML = "";
    node.classList.remove("is-error", "is-warn");
    return info;
  }
  node.hidden = false;
  node.classList.toggle("is-error", info.severity === "error");
  node.classList.toggle("is-warn", info.severity === "warn");
  node.innerHTML = `<span>${esc(info.text)}</span>`
    + (typeof d.onDownload === "function"
      ? `<button type="button" class="btn small canvas-storage-btn" data-storage-download="1">Скачать проект</button>`
      : "");
  if (typeof d.onDownload === "function") {
    const btn = node.querySelector("[data-storage-download]");
    if (btn) btn.onclick = () => d.onDownload();
  }
  return info;
}

const api = { statusFor, render };
if (typeof window !== "undefined") window.EPStorageHealth = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

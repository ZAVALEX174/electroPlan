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
  if (mode === "conflict") {
    return {
      visible: true,
      severity: "error",
      text: "Проект изменён в другой вкладке — автосохранение здесь остановлено, чтобы не затереть новые данные. Скачайте копию этой вкладки или перезагрузите страницу."
    };
  }
  if (mode === "corrupt") {
    return {
      visible: true,
      severity: "error",
      text: "Сохранённый в браузере проект повреждён — автосохранение остановлено, чтобы не затереть данные. Скачайте сырую копию или начните новый проект."
    };
  }
  if (mode === "unavailable") {
    return {
      visible: true,
      severity: "error",
      text: "Хранилище браузера недоступно — изменения не сохраняются автоматически. Скачайте проект в файл."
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
  let buttons = "";
  if (mode === "corrupt") {
    if (typeof d.onDownloadRaw === "function") {
      buttons += `<button type="button" class="btn small canvas-storage-btn" data-storage-raw="1">Скачать сырую копию</button>`;
    }
    if (typeof d.onResetCorrupt === "function") {
      buttons += `<button type="button" class="btn small canvas-storage-btn" data-storage-reset="1">Начать заново</button>`;
    }
  } else {
    if (typeof d.onDownload === "function") {
      buttons += `<button type="button" class="btn small canvas-storage-btn" data-storage-download="1">Скачать проект</button>`;
    }
    if (mode === "conflict" && typeof d.onReload === "function") {
      buttons += `<button type="button" class="btn small canvas-storage-btn" data-storage-reload="1">Перезагрузить</button>`;
    }
  }
  node.innerHTML = `<span>${esc(info.text)}</span>` + buttons;
  const bind = (sel, fn) => {
    if (typeof fn !== "function") return;
    const btn = node.querySelector(sel);
    if (btn) btn.onclick = () => fn();
  };
  bind("[data-storage-download]", d.onDownload);
  bind("[data-storage-reload]", d.onReload);
  bind("[data-storage-raw]", d.onDownloadRaw);
  bind("[data-storage-reset]", d.onResetCorrupt);
  return info;
}

const api = { statusFor, render };
if (typeof window !== "undefined") window.EPStorageHealth = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

/* Ширина, сворачивание и восстановление боковых панелей. */
(() => {
"use strict";

const sides = ["left", "right"];
const minimum = { left: 220, right: 240 };
const maximum = { left: 620, right: 520 };
const railWidth = 44;
const prefKey = "workspacePanels";
const clamp = (value, min, max) => Math.round(Math.max(min, Math.min(value, max)));

function normalize(value) {
  const saved = value || {};
  const result = { priority: saved.priority === "left" ? "left" : "right" };
  for (const side of sides) {
    const panel = saved[side] || {};
    result[side] = {
      width: Number.isFinite(panel.width) ? clamp(panel.width, minimum[side], maximum[side]) : null,
      collapsed: panel.collapsed === true
    };
  }
  return result;
}

function fit(availableWidth, prefs, docked, compact) {
  const collapsed = Object.fromEntries(sides.map(side => [side, docked[side] && prefs[side].collapsed]));
  const shared = collapsed.left && collapsed.right;
  const widths = { left: 0, right: 0 };
  const max = { ...maximum };
  const defaults = compact ? { left: 240, right: 270 } : { left: 264, right: 300 };
  const open = sides.filter(side => docked[side] && !collapsed[side]);
  // Поля рабочей области 12 px, зазор между видимыми колонками 12 px.
  const railCount = Number(collapsed.left) + Number(collapsed.right) - Number(shared);
  const usable = availableWidth - 24 - (open.length + railCount) * 12 - railCount * railWidth;
  const canvasWidth = docked.right ? 440 : 340;
  let remaining = Math.max(usable - canvasWidth, open.reduce((sum, side) => sum + minimum[side], 0));
  const order = [prefs.priority, prefs.priority === "left" ? "right" : "left"].filter(side => open.includes(side));
  order.forEach((side, index) => {
    const next = order[index + 1];
    max[side] = Math.min(maximum[side], remaining - (next ? minimum[next] : 0));
    widths[side] = clamp(prefs[side].width ?? defaults[side], minimum[side], max[side]);
    remaining -= widths[side];
  });
  for (const side of open) {
    const other = side === "left" ? "right" : "left";
    // Доступная ширина ручки учитывает минимум соседней панели при изменении приоритета.
    max[side] = Math.min(maximum[side], Math.max(max[side], widths[side] + remaining
      + (open.includes(other) ? widths[other] - minimum[other] : 0)));
  }
  if (collapsed.left) widths.left = railWidth;
  if (collapsed.right && !shared) widths.right = railWidth;
  return { widths, max, collapsed };
}

function attach({ $, EPPrefs }) {
  const workspace = $("workspace");
  const sharedRight = $("rightRailToggle");
  const phoneToggle = $("lpToggle");
  const leftPanel = $("leftPanel");
  const phone = matchMedia("(max-width:760px)");
  const narrow = matchMedia("(max-width:1100px)");
  const compact = matchMedia("(max-width:1280px)");
  const panels = Object.fromEntries(sides.map(side => [side, {
    button: $(side + "DockToggle"),
    handle: $(side + "PanelResize")
  }]));
  let prefs = normalize(EPPrefs.get(prefKey));
  let layout;

  function setButton(button, expanded, name) {
    const label = (expanded ? "Свернуть " : "Открыть ") + name;
    button.setAttribute("aria-expanded", String(expanded));
    button.setAttribute("aria-label", label);
    button.title = label;
  }

  function render() {
    layout = fit(workspace.clientWidth, prefs, { left: !phone.matches, right: !narrow.matches }, compact.matches);
    const { widths, max, collapsed } = layout;
    for (const side of sides) {
      workspace.style.setProperty("--" + side + "-track", widths[side] + "px");
      workspace.toggleAttribute("data-" + side + "-collapsed", collapsed[side]);
      setButton(panels[side].button, !collapsed[side], side === "left" ? "инструменты" : "свойства и стоимость");
      const handle = panels[side].handle;
      handle.setAttribute("aria-valuemin", String(minimum[side]));
      handle.setAttribute("aria-valuemax", String(max[side]));
      handle.setAttribute("aria-valuenow", String(Math.max(minimum[side], widths[side])));
    }
    setButton(sharedRight, false, "свойства и стоимость");
  }

  function save() { EPPrefs.set(prefKey, prefs); }

  function toggle(side, source) {
    prefs[side].collapsed = !prefs[side].collapsed;
    render();
    save();
    if (side === "right") {
      const bothClosed = layout.collapsed.left && layout.collapsed.right;
      if (bothClosed) sharedRight.focus();
      else if (source === sharedRight) panels.right.button.focus();
    }
  }

  function resize(side, width) {
    prefs.priority = side;
    prefs[side].width = clamp(width, minimum[side], layout.max[side]);
    render();
  }

  for (const side of sides) {
    const { button, handle } = panels[side];
    const direction = side === "left" ? 1 : -1;
    button.addEventListener("click", () => {
      if (side === "left" && phone.matches) closeLeftDrawer();
      else toggle(side, button);
    });
    let drag;
    handle.addEventListener("pointerdown", event => {
      if (event.button !== 0 || drag) return;
      event.preventDefault();
      handle.focus();
      drag = {
        id: event.pointerId, x: event.clientX, width: layout.widths[side],
        savedWidth: prefs[side].width, savedPriority: prefs.priority
      };
      handle.setPointerCapture(event.pointerId);
      workspace.classList.add("sizing-panels");
    });
    handle.addEventListener("pointermove", event => {
      if (drag?.id === event.pointerId) resize(side, drag.width + direction * (event.clientX - drag.x));
    });
    function finish(event, cancel) {
      if (drag?.id !== event.pointerId) return;
      if (cancel) {
        prefs[side].width = drag.savedWidth;
        prefs.priority = drag.savedPriority;
        render();
      } else {
        save();
      }
      drag = null;
      workspace.classList.remove("sizing-panels");
    }
    handle.addEventListener("pointerup", event => finish(event, false));
    handle.addEventListener("pointercancel", event => finish(event, true));
    handle.addEventListener("lostpointercapture", event => finish(event, true));
    handle.addEventListener("keydown", event => {
      const step = event.shiftKey ? 30 : 10;
      const targets = {
        ArrowLeft: layout.widths[side] - direction * step,
        ArrowRight: layout.widths[side] + direction * step,
        Home: minimum[side],
        End: layout.max[side]
      };
      if (!Object.hasOwn(targets, event.key)) return;
      event.preventDefault();
      event.stopPropagation();
      resize(side, targets[event.key]);
      save();
    });
  }
  sharedRight.addEventListener("click", () => toggle("right", sharedRight));

  function setLeftDrawer(open) {
    leftPanel.classList.toggle("open", open);
    phoneToggle.setAttribute("aria-expanded", String(open));
  }
  function closeLeftDrawer(returnFocus = true) {
    if (!phone.matches || !leftPanel.classList.contains("open")) return false;
    setLeftDrawer(false);
    if (returnFocus) phoneToggle.focus();
    return true;
  }
  phoneToggle.addEventListener("click", () => setLeftDrawer(!leftPanel.classList.contains("open")));
  document.addEventListener("click", event => {
    if (!leftPanel.contains(event.target) && !phoneToggle.contains(event.target)) closeLeftDrawer(false);
  }, true);
  phone.addEventListener("change", () => { setLeftDrawer(false); render(); });
  narrow.addEventListener("change", render);
  compact.addEventListener("change", render);
  new ResizeObserver(render).observe(workspace);
  render();
  return { closeLeftDrawer };
}

const api = { attach, normalize, fit };
if (typeof window !== "undefined") window.EPWorkspacePanels = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

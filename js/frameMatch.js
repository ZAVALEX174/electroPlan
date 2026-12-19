/* Подбор рамки после механизмов (Блок 4.2) — ЧИСТАЯ доменная логика без DOM, state и EP_DATA.
   Заказчик (Вадим, 30.11): сначала набрать нужные механизмы, не упираясь в стартовые 3М, затем
   получить список подходящих рамок и выбрать нужную.
   Владелец (19.12): строго ТОЧНОЕ заполнение (dist.valid && dist.full через EPPosts.distributePosts),
   только активные рамки для новых подборов, строгая проверка серий через EPSeriesMatch.seriesCompatible
   (без фолбэка «показать всё» из compatibleMechanisms).

   Двойной экспорт: браузеру — window.EPFrameMatch, Node — module.exports. */
(() => {
"use strict";

const EPSeriesMatch = (typeof module !== "undefined" && module.exports)
  ? require("./seriesMatch.js")
  : (typeof window !== "undefined" ? window.EPSeriesMatch : null);
const EPPosts = (typeof module !== "undefined" && module.exports)
  ? require("./posts.js")
  : (typeof window !== "undefined" ? window.EPPosts : null);
const EPFrameOrientation = (typeof module !== "undefined" && module.exports)
  ? require("./frameOrientation.js")
  : (typeof window !== "undefined" ? window.EPFrameOrientation : null);

function isActive(item) {
  return !!item && item.active !== false;
}

function defaultSeriesOf(item) {
  const raw = item && (item.series != null
    ? item.series
    : (item.properties && item.properties.series != null ? item.properties.series : item.compatibility));
  if (Array.isArray(raw)) return raw.map(String).filter(Boolean);
  return String(raw || "").split(/[,;|]/).map(s => s.trim()).filter(Boolean);
}

function defaultMechanismSpan(item) {
  if (!item) return 0;
  const explicit = Number(item.moduleSpan ?? item.module_span ?? item.modules ?? item.moduleCount ?? (item.properties && item.properties.moduleSpan));
  if (Number.isInteger(explicit) && explicit >= 1 && explicit <= 8) return explicit;
  const match = String(item.name || "").match(/(?:^|[\s,(])([1-8])(?:\s*(?:модул|modules?|mod\b)|[мm](?![a-zа-яё0-9]))/i);
  return match ? Number(match[1]) : 1;
}

function defaultFrameSlotCount(frame) {
  if (!frame) return null;
  const explicit = Number(frame.slotCount ?? frame.slots ?? frame.placeCount);
  if (Number.isInteger(explicit) && explicit >= 1 && explicit <= 21) return explicit;
  const text = [frame.name, frame.compatibility, frame.properties && frame.properties.compatibility].filter(Boolean).join(" ");
  const match = text.match(/(?:на|для)?\s*\b(21|20|1\d|[1-9])\s*(?:модул|мест|пост|module|slot|[mf]\b)/i);
  return match ? Number(match[1]) : null;
}

/* Приводит входной список (id, слоты {id,...} или объекты товаров) к единым записям { id, item }. */
function resolveMechanismEntries(mechanismItems, product) {
  const list = Array.isArray(mechanismItems) ? mechanismItems : [];
  return list.map((entry, idx) => {
    if (entry && typeof entry === "object") {
      const looksLikeProduct = "kind" in entry || "code" in entry || "name" in entry || "series" in entry || "compatibility" in entry;
      const rawId = entry.id != null ? entry.id : ("mechId" in entry ? entry.mechId : idx);
      const item = looksLikeProduct ? entry : (typeof product === "function" ? product(rawId) : null);
      return { id: rawId, item: item || null };
    }
    const item = typeof product === "function" ? product(entry) : null;
    return { id: entry, item: item || null };
  });
}

function defaultModuleWord(n) {
  const num = Math.abs(Number(n)) || 0;
  const mod100 = num % 100;
  const mod10 = num % 10;
  if (mod100 >= 11 && mod100 <= 14) return `${num} модулей`;
  if (mod10 === 1) return `${num} модуль`;
  if (mod10 >= 2 && mod10 <= 4) return `${num} модуля`;
  return `${num} модулей`;
}

function frameCountWord(n) {
  const num = Math.abs(Number(n)) || 0;
  const mod100 = num % 100;
  const mod10 = num % 10;
  if (mod100 >= 11 && mod100 <= 14) return `${num} рамок`;
  if (mod10 === 1) return `${num} рамка`;
  if (mod10 >= 2 && mod10 <= 4) return `${num} рамки`;
  return `${num} рамок`;
}

/* Проверяет, подходит ли конкретная рамка набору механизмов по серии и физической укладке.
   deps = { seriesOf, spanForFrame, product, mechanismSpan }.
   НЕ использует фолбэк compatibleMechanisms: если серия механизма несовместима с рамкой — false. */
function frameFitsMechs(frame, mechanismItems, deps) {
  if (!frame) return { compatible: false, fits: false, exact: false, dist: null };
  const d = deps || {};
  const seriesOf = typeof d.seriesOf === "function" ? d.seriesOf : defaultSeriesOf;
  const baseSpan = typeof d.mechanismSpan === "function" ? d.mechanismSpan : defaultMechanismSpan;
  const frameSpan = typeof d.spanForFrame === "function" ? d.spanForFrame(frame) : baseSpan;
  const entries = resolveMechanismEntries(mechanismItems, d.product);

  const frameSeries = seriesOf(frame);
  let compatible = true;
  for (let i = 0; i < entries.length; i++) {
    const item = entries[i].item;
    if (!item) continue;
    const mechSeries = seriesOf(item);
    if (mechSeries.length && EPSeriesMatch && !EPSeriesMatch.seriesCompatible(frameSeries, mechSeries)) {
      compatible = false;
      break;
    }
  }

  /* Укладываем через токены-индексы, чтобы одинаковые id и анонимные объекты без product() работали одинаково. */
  const tokens = entries.map((_, i) => i);
  const dist = EPPosts.distributePosts(tokens, frame, {
    product: idx => (entries[idx] ? entries[idx].item : null),
    mechanismSpan: frameSpan
  });
  const fits = compatible && !!dist.valid;
  const exact = fits && !!dist.full;
  return { compatible, fits, exact, dist };
}

/* Отбирает из poolFrames (только активные!) рамки, совместимые по серии со всеми набранными slots,
   и рамки с точным заполнением (exact). Возвращает также occupied, maxCapacity и availableSizes. */
function matchingFrames(poolFrames, slots, deps) {
  const d = deps || {};
  const slotCountOf = typeof d.frameSlotCount === "function" ? d.frameSlotCount : defaultFrameSlotCount;
  const baseSpan = typeof d.mechanismSpan === "function" ? d.mechanismSpan : defaultMechanismSpan;
  const activePool = (Array.isArray(poolFrames) ? poolFrames : []).filter(isActive);
  const entries = resolveMechanismEntries(slots, d.product);

  const collectSizes = list => {
    const set = new Set();
    list.forEach(f => {
      const n = slotCountOf(f);
      if (Number.isInteger(n) && n > 0) set.add(n);
    });
    return [...set].sort((a, b) => a - b);
  };

  if (!entries.length) {
    const availableSizes = collectSizes(activePool);
    const maxCapacity = availableSizes.length ? availableSizes[availableSizes.length - 1] : 0;
    return { exact: [], occupied: 0, maxCapacity, availableSizes, compatibleFrames: activePool };
  }

  const occupied = entries.reduce((sum, e) => sum + (e.item ? (Number(baseSpan(e.item)) || 1) : 1), 0);
  const compatibleFrames = [];
  const exact = [];
  for (let i = 0; i < activePool.length; i++) {
    const frame = activePool[i];
    const check = frameFitsMechs(frame, entries.map(e => e.item || e.id), d);
    if (check.compatible) {
      compatibleFrames.push(frame);
      if (check.exact) exact.push(frame);
    }
  }
  const availableSizes = collectSizes(compatibleFrames);
  const maxCapacity = availableSizes.length ? availableSizes[availableSizes.length - 1] : 0;
  return { exact, occupied, maxCapacity, availableSizes, compatibleFrames };
}

/* Максимальная ширина одного физического гнезда (поста) среди переданных рамок.
   В немецких рамках (2+2, 2+2+2, 2+2+2+2) гнездо не шире 2М — 3М-механизм никуда не влезет. */
function maxPostCapacityOf(frames, fallbackMax) {
  let maxPost = 0;
  for (let i = 0; i < frames.length; i++) {
    const layout = EPPosts ? EPPosts.frameLayout(frames[i]) : null;
    const posts = (layout && layout.posts) || [];
    for (let j = 0; j < posts.length; j++) {
      if (posts[j].capacity > maxPost) maxPost = posts[j].capacity;
    }
  }
  return maxPost || fallbackMax || 0;
}

/* Доступный каталог механизмов в режиме «Сначала механизмы»:
   оставляем только активные механизмы, для которых в compatibleFrames (из poolFrames, совместимых
   с уже набранными slots) существует хотя бы одна рамка совместимой серии.
   При replaceIndex != null совместимые рамки и maxReplaceSpan считаются по slots БЕЗ заменяемого
   слота (чтобы при замене единственного слота можно было сменить серию).
   maxAddSpan и maxReplaceSpan ограничены также максимальной шириной одного гнезда (maxPostCap),
   чтобы в DE-комнате (2+2+2+2) не предлагались 3М-механизмы. */
function catalogPoolForMechs(allMechanisms, poolFrames, slots, deps) {
  const d = deps || {};
  const seriesOf = typeof d.seriesOf === "function" ? d.seriesOf : defaultSeriesOf;
  const listSlots = Array.isArray(slots) ? slots : [];
  const hasReplaceIndex = d.replaceIndex != null && Number.isInteger(Number(d.replaceIndex))
    && Number(d.replaceIndex) >= 0 && Number(d.replaceIndex) < listSlots.length;

  const fullMatch = matchingFrames(poolFrames, listSlots, d);
  const occupied = fullMatch.occupied;
  const replaceIdx = hasReplaceIndex ? Number(d.replaceIndex) : -1;
  const effectiveMatch = hasReplaceIndex
    ? matchingFrames(poolFrames, listSlots.filter((_, i) => i !== replaceIdx), d)
    : fullMatch;

  const compatibleFrames = effectiveMatch.compatibleFrames;
  const maxCapacity = fullMatch.maxCapacity;
  const replaceSlotSpan = Number(d.replaceSlotSpan) || 0;

  if (!compatibleFrames.length) {
    return { mechanisms: [], maxAddSpan: 0, maxReplaceSpan: 0, maxCapacity: 0, occupied };
  }

  /* Собираем уникальные сигнатуры серий совместимых рамок — быстрее на каталоге из 1046×1627. */
  const frameSeriesList = [];
  const seenKeys = new Set();
  for (let i = 0; i < compatibleFrames.length; i++) {
    const s = seriesOf(compatibleFrames[i]);
    const key = s.map(x => x.trim().toLowerCase()).sort().join("|");
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      frameSeriesList.push(s);
    }
  }

  const mechanisms = (Array.isArray(allMechanisms) ? allMechanisms : []).filter(item => {
    if (!isActive(item)) return false;
    const mechSeries = seriesOf(item);
    if (!mechSeries.length) return true;
    return frameSeriesList.some(fs => !EPSeriesMatch || EPSeriesMatch.seriesCompatible(fs, mechSeries));
  });

  const fullPostCap = maxPostCapacityOf(fullMatch.compatibleFrames, fullMatch.maxCapacity);
  const effPostCap = hasReplaceIndex
    ? maxPostCapacityOf(effectiveMatch.compatibleFrames, effectiveMatch.maxCapacity)
    : fullPostCap;

  const maxAddSpan = Math.min(Math.max(0, fullMatch.maxCapacity - occupied), fullPostCap);
  const maxReplaceSpan = hasReplaceIndex
    ? Math.min(Math.max(0, effectiveMatch.maxCapacity - effectiveMatch.occupied), effPostCap)
    : Math.min(Math.max(0, fullMatch.maxCapacity - Math.max(0, occupied - replaceSlotSpan)), fullPostCap);
  return { mechanisms, maxAddSpan, maxReplaceSpan, maxCapacity, occupied };
}

/* Выбор лучшей рамки из exactFrames:
   1) если текущая выбранная рамка (currentFrameId) уже входит в exactFrames — удерживаем её;
   2) иначе предпочитаем обычные рамки (ordinaryFrame: без спец-principle);
   3) при наличии preferOwnFrame/ownCriteria сохраняем серию/цвет/стандарт предыдущей рамки;
   4) учитываем ориентацию verticalFrame (oriented) в пределах exactFrames. */
function pickBestExactFrame(exactFrames, opts) {
  const list = Array.isArray(exactFrames) ? exactFrames : [];
  if (!list.length) return null;
  const o = opts || {};

  if (o.currentFrameId != null && String(o.currentFrameId) !== "") {
    const current = list.find(f => f && Number(f.id) === Number(o.currentFrameId));
    if (current) return current;
  }

  const isOrdinary = typeof o.ordinaryFrame === "function" ? o.ordinaryFrame : (f => !!f && !f.principle);
  const ordinary = list.filter(isOrdinary);
  const base = ordinary.length ? ordinary : list;
  const pickFirst = pool => (Array.isArray(pool) && pool.length ? pool[0] : null);

  let picked = (typeof o.preferOwnFrame === "function" && o.ownCriteria)
    ? (o.preferOwnFrame(base, o.ownCriteria, pickFirst) || pickFirst(base))
    : pickFirst(base);

  const orientFn = typeof o.oriented === "function"
    ? o.oriented
    : (EPFrameOrientation ? EPFrameOrientation.oriented : null);
  if (picked && orientFn) {
    const oriented = orientFn(picked, list, !!o.verticalFrame);
    if (oriented && list.some(f => f && Number(f.id) === Number(oriented.id))) {
      picked = oriented;
    }
  }
  return picked;
}

/* Короткие честные статусы для блока подбора рамки в конструкторе. */
function statusHint(params) {
  const p = params || {};
  const slots = Array.isArray(p.slots) ? p.slots : [];
  const occupied = Number(p.occupied) || 0;
  const exact = Array.isArray(p.exact) ? p.exact : [];
  const sizes = Array.isArray(p.availableSizes) ? p.availableSizes : [];
  const modWord = typeof p.moduleWord === "function" ? p.moduleWord : defaultModuleWord;

  if (p.poolEmpty) {
    return {
      kind: "pool-empty",
      title: "Под эту комнату накладок нет",
      text: "Измените отбор в свойствах комнаты или откройте пост в другой комнате."
    };
  }
  if (!slots.length) {
    return {
      kind: "empty",
      title: "Добавьте механизмы справа",
      text: sizes.length
        ? `Подберём подходящие рамки с точным заполнением (доступны: ${sizes.map(s => s + "М").join(", ")}).`
        : "Выберите механизмы в каталоге справа — подберём подходящую рамку."
    };
  }
  if (exact.length > 0) {
    return {
      kind: "matched",
      title: `Подходит ${frameCountWord(exact.length)} · ${modWord(occupied)}`,
      text: "Выберите нужную накладку из быстрых вариантов ниже или в списке «Накладка»."
    };
  }
  /* Точных рамок нет: различаем несовместимость раскладки по постам (напр. 3М+1М в DE 2+2)
     и отсутствие рамки такой модульности (напр. 5М в каталоге VIMAR). */
  if (sizes.includes(occupied)) {
    return {
      kind: "no-exact",
      title: `Под ${modWord(occupied)} в таком сочетании точных рамок нет`,
      text: "Механизмы не раскладываются по постам без разрыва через импост — измените состав или переключите стандарт."
    };
  }
  if (!sizes.length) {
    return {
      kind: "no-exact",
      title: "Под выбранные механизмы совместимых рамок нет",
      text: "Проверьте серии механизмов или отбор комнаты — измените состав слева."
    };
  }
  const lower = sizes.filter(s => s < occupied).slice(-1);
  const upper = sizes.filter(s => s > occupied).slice(0, 2);
  const nearest = lower.concat(upper);
  const nearestText = nearest.length ? ` Доступные размеры: ${nearest.map(s => s + "М").join(", ")}.` : "";
  if (upper.length) {
    return {
      kind: "no-exact",
      title: `Под ${modWord(occupied)} точных рамок нет`,
      text: `Измените состав или добавьте механизм/заглушку.${nearestText}`
    };
  }
  return {
    kind: "no-exact",
    title: `Под ${modWord(occupied)} точных рамок нет`,
    text: `Уберите лишние механизмы.${nearestText}`
  };
}

const api = {
  frameFitsMechs,
  matchingFrames,
  catalogPoolForMechs,
  pickBestExactFrame,
  statusHint
};
if (typeof window !== "undefined") window.EPFrameMatch = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

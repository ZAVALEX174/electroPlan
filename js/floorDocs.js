/* Многоэтажные документы (КП и лист монтажника): чистая логика отбора этажей,
   сводки оборудования по этажам и таблицы межэтажных проходных связей.
   Без DOM, без глобального state и без EP_DATA — все зависимости приходят аргументами.
   Интерфейс приложению — window.EPFloorDocs (и module.exports для node-тестов). */
(() => {
"use strict";

function lightingApi(deps) {
  if (deps && deps.EPLightingGroups) return deps.EPLightingGroups;
  if (typeof window !== "undefined" && window.EPLightingGroups) return window.EPLightingGroups;
  if (typeof require !== "undefined") return require("./lightingGroups.js");
  return null;
}

function estimateApi(deps) {
  if (deps && deps.EPEstimate) return deps.EPEstimate;
  if (typeof window !== "undefined" && window.EPEstimate) return window.EPEstimate;
  if (typeof require !== "undefined") return require("./estimate.js");
  return null;
}

/* Надёжный резолв floorId для поста, устройства или комнаты:
   явный entity.floorId → floorId комнаты → первый этаж проекта.
   Защита от устаревших/невалидных floorId при переданном списке этажей. */
function entityFloorId(entity, roomsById, floors) {
  const list = Array.isArray(floors) ? floors.filter(f => f && f.id) : [];
  const valid = new Set(list.map(f => f.id));
  const direct = entity && entity.floorId ? String(entity.floorId) : "";
  if (direct && (!valid.size || valid.has(direct))) return direct;
  const roomId = entity && entity.roomId;
  const room = roomId && roomsById
    ? (roomsById instanceof Map ? roomsById.get(roomId) : roomsById[roomId])
    : null;
  const fromRoom = room && room.floorId ? String(room.floorId) : "";
  if (fromRoom && (!valid.size || valid.has(fromRoom))) return fromRoom;
  return list.length ? list[0].id : null;
}

/* Фильтрация выбранных этажей с сохранением исходного порядка проекта.
   selectedIds == null означает «все этажи». */
function selectedFloors(floors, selectedIds) {
  const list = Array.isArray(floors) ? floors.filter(f => f && f.id) : [];
  if (selectedIds == null) return list.slice();
  const picked = new Set(Array.isArray(selectedIds) ? selectedIds.map(String) : []);
  return list.filter(f => picked.has(String(f.id)));
}

/* Охват объектов документа для выбранных этажей.
   Для одноэтажного / старого проекта (floors.length <= 1) работает прозрачно:
   отдаёт все объекты без фильтрации и allSelected: true. */
function filterScope(stateLike, selectedFloorIds) {
  const src = stateLike || {};
  const allFloors = Array.isArray(src.floors) ? src.floors.filter(f => f && f.id) : [];
  const allPosts = Array.isArray(src.posts) ? src.posts : [];
  const allRooms = Array.isArray(src.rooms) ? src.rooms : [];
  const allDevices = Array.isArray(src.devices) ? src.devices : [];

  if (allFloors.length <= 1) {
    return {
      floors: allFloors.slice(),
      posts: allPosts.slice(),
      rooms: allRooms.slice(),
      devices: allDevices.slice(),
      allSelected: true
    };
  }

  const floors = selectedFloors(allFloors, selectedFloorIds);
  const picked = new Set(floors.map(f => String(f.id)));
  const allSelected = floors.length === allFloors.length;
  const roomsById = new Map(allRooms.map(r => [r.id, r]));

  const rooms = allSelected
    ? allRooms.slice()
    : allRooms.filter(r => picked.has(String(entityFloorId(r, null, allFloors))));
  const posts = allSelected
    ? allPosts.slice()
    : allPosts.filter(p => picked.has(String(entityFloorId(p, roomsById, allFloors))));
  const devices = allSelected
    ? allDevices.slice()
    : allDevices.filter(d => picked.has(String(entityFloorId(d, roomsById, allFloors))));

  return { floors, posts, rooms, devices, allSelected };
}

/* Строки таблицы «Итого по этажам» для КП.
   Считает стоимость оборудования каждого выбранного этажа тем же EPEstimate.build
   и тем же расчётом групп света lightingOf (вычисленным по ВСЕМУ проекту),
   без добора упаковок (добор считается один раз на весь КП). */
function floorSummaryRows(floors, posts, devices, rooms, deps) {
  const list = Array.isArray(floors) ? floors.filter(f => f && f.id) : [];
  if (!list.length) return [];
  const d = deps || {};
  const estimate = estimateApi(d);
  if (!estimate) return [];
  const allFloors = Array.isArray(d.allFloors) && d.allFloors.length ? d.allFloors : list;
  const allPosts = Array.isArray(posts) ? posts : [];
  const allDevices = Array.isArray(devices) ? devices : [];
  const allRooms = Array.isArray(rooms) ? rooms : [];
  const roomsById = new Map(allRooms.map(r => [r.id, r]));
  const rate = Number(d.rate) > 0 ? Number(d.rate) : 1;
  const currency = d.currency || "EUR";

  return list.map(f => {
    const fid = String(f.id);
    const floorPosts = allPosts.filter(p => String(entityFloorId(p, roomsById, allFloors)) === fid);
    const floorDevices = allDevices.filter(dev => String(entityFloorId(dev, roomsById, allFloors)) === fid);
    const est = estimate.build({
      devices: floorDevices,
      posts: floorPosts,
      product: d.product,
      frameProduct: d.frameProduct,
      postCost: d.postCost,
      postComposition: d.postComposition,
      lightingOf: d.lightingOf,
      settings: d.settings,
      packMultiple: false
    });
    const spec = estimate.specShown(est, rate, currency);
    return {
      id: f.id,
      name: f.name || "",
      postCount: floorPosts.length,
      deviceCount: floorDevices.length,
      equipment: est.equipment,
      equipmentShown: spec.equipment
    };
  });
}

/* HTML таблицы «Итого по этажам» перед общим блоком итогов в КП.
   При выключенных ценах (deps.prices === false) не печатается. */
function floorSummaryHtml(rows, deps) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return "";
  const d = deps || {};
  if (d.prices === false) return "";
  const esc = typeof d.esc === "function" ? d.esc : (v => String(v == null ? "" : v));
  const fmt = typeof d.moneyShown === "function" ? d.moneyShown
    : (typeof d.money === "function" ? d.money : (v => String(v)));
  const body = list.map(r => {
    const amount = r.equipmentShown != null ? r.equipmentShown : r.equipment;
    return `<tr><td>${esc(r.name)}</td><td class="right">${Number(r.postCount) || 0}</td><td class="right">${fmt(Number(amount) || 0)}</td></tr>`;
  }).join("");
  return `<h2 class="section-title">Итого по этажам</h2>`
    + `<table class="floor-summary"><thead><tr><th>Этаж</th><th class="right">Постов</th><th class="right">Оборудование</th></tr></thead>`
    + `<tbody>${body}</tbody></table>`;
}

/* Сбор межэтажных проходных связей для листа монтажника.
   Использует тот же EPLightingGroups.crossGroupKey, что расчёт механизмов и связи на плане.
   Включает только группы, связывающие >= 2 разных этажей проекта.
   Опциональный opts.selectedFloorIds оставляет только группы, затрагивающие выбранные этажи. */
function interFloorLinks(posts, rooms, floors, lightingOf, opts) {
  const floorList = Array.isArray(floors) ? floors.filter(f => f && f.id) : [];
  if (floorList.length < 2) return [];
  const lighting = lightingApi(opts);
  if (!lighting) return [];

  const floorOrder = new Map(floorList.map((f, i) => [String(f.id), i]));
  const floorById = new Map(floorList.map(f => [String(f.id), f]));
  const roomsById = new Map((Array.isArray(rooms) ? rooms : []).map(r => [r.id, r]));
  const selectedSet = opts && Array.isArray(opts.selectedFloorIds)
    ? new Set(opts.selectedFloorIds.map(String))
    : null;

  const groups = new Map();
  (Array.isArray(posts) ? posts : []).forEach(p => {
    if (!p) return;
    const crosses = Array.isArray(p.keyCrossNumbers) ? p.keyCrossNumbers : [];
    if (!crosses.length) return;
    const names = Array.isArray(p.keyGroups) ? p.keyGroups : [];
    const floorId = entityFloorId(p, roomsById, floorList);
    if (!floorId) return;
    const floor = floorById.get(String(floorId));
    const room = p.roomId ? roomsById.get(p.roomId) : null;
    const lightRows = typeof lightingOf === "function" ? (lightingOf(p) || []) : [];
    const lightByKey = new Map(lightRows.map(r => [Number(r.keyIndex), r]));

    crosses.forEach((rawCross, keyIndex) => {
      const key = lighting.crossGroupKey(rawCross);
      if (!key) return;
      const cross = lighting.normalizeGroup(rawCross);
      const row = lightByKey.get(keyIndex) || null;
      const groupLabel = (row && row.groupLabel) || lighting.normalizeGroup(names[keyIndex]) || "";
      if (!groups.has(key)) {
        groups.set(key, { key, cross, groupLabels: new Set(), entries: [] });
      }
      const g = groups.get(key);
      if (groupLabel) g.groupLabels.add(groupLabel);
      const isDimmer = !!(row && row.kind === "dimmer");
      g.entries.push({
        floorId: String(floorId),
        floorName: (floor && floor.name) || "",
        roomName: (room && room.name) || "",
        postId: p.id,
        postNumber: p.number,
        keyIndex,
        roleLabel: row ? (row.missing ? (row.missingText || "механизм не подобран") : (isDimmer ? "Диммер" : (row.roleLabel || ""))) : "",
        code: row && !row.missing ? (isDimmer ? (row.keyCode || row.code || "") : (row.code || "")) : "",
        name: row && !row.missing ? (isDimmer ? (row.keyName || row.name || "") : (row.name || "")) : "",
        missing: !!(row && row.missing)
      });
    });
  });

  const out = [];
  groups.forEach(g => {
    const distinctFloors = new Set(g.entries.map(e => e.floorId));
    if (distinctFloors.size < 2) return;
    if (selectedSet && !g.entries.some(e => selectedSet.has(e.floorId))) return;
    g.entries.sort((a, b) => {
      const fa = floorOrder.has(a.floorId) ? floorOrder.get(a.floorId) : 9999;
      const fb = floorOrder.has(b.floorId) ? floorOrder.get(b.floorId) : 9999;
      if (fa !== fb) return fa - fb;
      const na = Number(a.postNumber) || 0, nb = Number(b.postNumber) || 0;
      if (na !== nb) return na - nb;
      return (a.keyIndex || 0) - (b.keyIndex || 0);
    });
    out.push({
      key: g.key,
      cross: g.cross,
      groupLabel: [...g.groupLabels].join(" / "),
      places: g.entries.map(e => ({
        floorId: e.floorId,
        floorName: e.floorName,
        roomName: e.roomName,
        postNumber: e.postNumber,
        roleLabel: e.roleLabel,
        code: e.code,
        name: e.name,
        missing: e.missing
      }))
    });
  });

  return out;
}

/* HTML таблицы межэтажных связей для листа монтажника.
   Уважает showArticles (при false скрывает артикулы) и экранирует все поля через esc(). */
function interFloorLinksHtml(rows, deps) {
  const list = Array.isArray(rows) ? rows : [];
  if (!list.length) return "";
  const d = deps || {};
  const esc = typeof d.esc === "function" ? d.esc : (v => String(v == null ? "" : v));
  const showArticles = d.showArticles !== false;

  const body = list.map(r => {
    const placesHtml = (r.places || []).map(pl => {
      const parts = [pl.floorName, pl.roomName, `Пост № ${pl.postNumber}`].filter(Boolean);
      return esc(parts.join(" · "));
    }).join("<br>");
    const mechsHtml = (r.places || []).map(pl => {
      const role = pl.roleLabel || "—";
      const art = showArticles && pl.code ? ` [${pl.code}]` : "";
      return esc(`Пост № ${pl.postNumber}: ${role}${art}`);
    }).join("<br>");
    return `<tr>`
      + `<td><b>${esc(r.cross)}</b></td>`
      + `<td>${esc(r.groupLabel || "—")}</td>`
      + `<td>${placesHtml}</td>`
      + `<td>${mechsHtml}</td>`
      + `</tr>`;
  }).join("");

  return `<section class="interfloor-links">`
    + `<h2 class="room-heading">Межэтажные связи (проходные)</h2>`
    + `<table class="interfloor-table"><thead><tr>`
    + `<th>№ проходной</th><th>Группа света</th><th>Этажи и посты</th><th>Механизмы</th>`
    + `</tr></thead><tbody>${body}</tbody></table></section>`;
}

/* Ключ адреса поста — тем же правилом, что EPLightingPlan.addressKey / postKey,
   чтобы фильтрация light.rows и light.plan.places совпадала с расчётом 1-в-1. */
function placeAddressKey(p) {
  if (!p) return "";
  if (p.postId !== null && p.postId !== undefined && String(p.postId).trim() !== "") {
    return "p:" + String(p.postId).replace(/\s+/g, " ").trim();
  }
  if (p.postNumber !== null && p.postNumber !== undefined && String(p.postNumber).trim() !== "") {
    return "n:" + String(p.postNumber).replace(/\s+/g, " ").trim();
  }
  return "";
}

function postAddressKey(p) {
  return p ? placeAddressKey({ postId: p.id, postNumber: p.number }) : "";
}

/* Фильтрация уже посчитанного общепроектного расчёта групп света (light) под выбранные этажи.
   Роли/механизмы межэтажных проходных НЕ пересчитываются — берутся готовыми из light.plan,
   а группы, места, реле, пробелы и итоги оставляются строго по постам выбранных этажей. */
function filterLighting(light, allowedPosts, allowedRooms) {
  if (!light || !light.plan) return light;
  const origPlan = light.plan;
  const posts = Array.isArray(allowedPosts) ? allowedPosts : [];
  const allowedPostIds = new Set(
    posts.filter(p => p && p.id !== null && p.id !== undefined && String(p.id).trim() !== "")
      .map(p => String(p.id).trim())
  );
  const allowedPostKeys = new Set(posts.map(postAddressKey).filter(Boolean));
  const isPlaceAllowed = pl => {
    if (!pl) return false;
    if (pl.postId !== null && pl.postId !== undefined && String(pl.postId).trim() !== "") {
      return allowedPostIds.has(String(pl.postId).trim());
    }
    const k = placeAddressKey(pl);
    return !!k && allowedPostKeys.has(k);
  };

  const origPlaces = Array.isArray(origPlan.places) ? origPlan.places : [];
  const filteredPlaces = [];
  const oldToNew = new Map();
  for (let i = 0; i < origPlaces.length; i++) {
    const pl = origPlaces[i];
    if (!isPlaceAllowed(pl)) continue;
    const nextIdx = filteredPlaces.length;
    oldToNew.set(i, nextIdx);
    filteredPlaces.push(Object.assign({}, pl, { index: nextIdx }));
  }

  const origGroups = Array.isArray(origPlan.groups) ? origPlan.groups : [];
  const origRelays = Array.isArray(origPlan.relays) ? origPlan.relays : [];
  const lighting = lightingApi();
  const filteredGroups = [];
  const filteredRelays = [];
  let relayCursor = 0;

  origGroups.forEach(g => {
    if (!g) return;
    const rawIdx = Array.isArray(g.places) ? g.places : [];
    const hasDimmer = rawIdx.some(i => {
      const pl = typeof i === "number" ? origPlaces[i] : i;
      return !!(pl && pl.kind === "dimmer");
    });
    /* Сопоставляем реле с исходной группой в порядке партиций, чтобы одноимённые
       комнаты и группы на разных этажах не перепутали свои реле.
       Диммерные группы пропускаем: на них реле не начисляется, иначе при одноимённых
       комнатах реле обычной группы привязалось бы к группе с диммером. */
    let matchedRelay = null;
    if (!hasDimmer && relayCursor < origRelays.length) {
      const cand = origRelays[relayCursor];
      if (cand && cand.groupKey === g.key && (cand.roomLabel || "") === (g.roomLabel || "")) {
        matchedRelay = cand;
        relayCursor++;
      }
    }

    const keptOld = rawIdx.filter(i => oldToNew.has(i));
    if (!keptOld.length) return;

    const roles = {};
    const rolesRequired = {};
    let missing = 0;
    keptOld.forEach(oldIdx => {
      const p = origPlaces[oldIdx];
      if (!p) return;
      if (p.role) {
        rolesRequired[p.role] = (rolesRequired[p.role] || 0) + 1;
        if (p.product) roles[p.role] = (roles[p.role] || 0) + 1;
      }
      if (p.missing) missing++;
    });

    const keptPosts = Array.isArray(g.posts)
      ? g.posts.filter(po => po && (
        po.id !== null && po.id !== undefined && String(po.id).trim() !== ""
          ? allowedPostIds.has(String(po.id).trim())
          : allowedPostKeys.has(placeAddressKey({ postId: po.id, postNumber: po.number }))
      ))
      : [];
    const allGroupPlacesKept = keptOld.length === rawIdx.length;
    /* Для проходной группы (g.cross) каждая клавиша — отдельное место управления (в том числе две
       разные клавиши одного поста), поэтому при выборе части этажей считаем по оставшимся местам. */
    const placeCount = allGroupPlacesKept ? g.placeCount : (g.cross ? keptOld.length : (keptPosts.length || keptOld.length));

    filteredGroups.push(Object.assign({}, g, {
      placeCount,
      places: keptOld.map(i => oldToNew.get(i)),
      posts: keptPosts,
      roles,
      rolesRequired,
      missing
    }));

    if (matchedRelay) {
      if (allGroupPlacesKept) {
        filteredRelays.push(Object.assign({}, matchedRelay));
      } else {
        const count = lighting && typeof lighting.relayCount === "function"
          ? lighting.relayCount(keptOld.length)
          : matchedRelay.count;
        filteredRelays.push(Object.assign({}, matchedRelay, { buttonCount: keptOld.length, count }));
      }
    }
  });

  const totals = {};
  const totalsRequired = {};
  let missingTotal = 0;
  filteredPlaces.forEach(p => {
    if (!p) return;
    if (p.role) {
      totalsRequired[p.role] = (totalsRequired[p.role] || 0) + 1;
      if (p.product) totals[p.role] = (totals[p.role] || 0) + 1;
    }
    if (p.missing) missingTotal++;
  });

  const relayTotal = filteredRelays.reduce((sum, r) => sum + (Number(r.count) || 0), 0);

  const relayArticleKind = (lighting && lighting.GAPS && lighting.GAPS.RELAY_ARTICLE) || "relay-article-unknown";
  const dimmerMultipleKind = (lighting && lighting.GAPS && lighting.GAPS.DIMMER_MULTIPLE) || "dimmer-multiple-masters";
  const origGaps = Array.isArray(origPlan.gaps) ? origPlan.gaps : [];
  const filteredGaps = [];
  origGaps.forEach(g => {
    if (!g) return;
    const rawIdx = Array.isArray(g.places) ? g.places : [];
    /* Конфликт нескольких ведущих диммеров относится ко всей группе проекта: сохраняем его,
       если на выбранных этажах остался хотя бы один член исходной группы (даже только кнопка).
       В places кладём только индексы действительно выбранных ведущих (кнопки не выдаём за ведущих). */
    if (g.kind === dimmerMultipleKind) {
      const srcGroup = origGroups.find(og => {
        if (!og || og.key !== g.groupKey) return false;
        const ogIdx = Array.isArray(og.places) ? og.places : [];
        if (rawIdx.length) return rawIdx.some(i => ogIdx.includes(i));
        return (og.roomLabel || "") === (g.roomLabel || "");
      });
      const groupKept = srcGroup
        ? (Array.isArray(srcGroup.places) ? srcGroup.places : []).some(i => oldToNew.has(i))
        : rawIdx.some(i => oldToNew.has(i));
      if (!groupKept) return;
      const keptLeaders = rawIdx.filter(i => oldToNew.has(i)).map(i => oldToNew.get(i));
      const partial = rawIdx.length > 0 && keptLeaders.length < rawIdx.length;
      const nextText = partial
        ? `В группе света указано несколько диммеров (конфликт в полном проекте: ведущих диммеров — ${rawIdx.length}) — оставьте один ведущий диммер, остальные замените кнопками`
        : (g.text || "");
      filteredGaps.push(Object.assign({}, g, { places: keptLeaders, text: nextText }));
      return;
    }
    if (rawIdx.length) {
      const kept = rawIdx.filter(i => oldToNew.has(i)).map(i => oldToNew.get(i));
      if (!kept.length) return;
      filteredGaps.push(Object.assign({}, g, { places: kept }));
      return;
    }
    if (g.kind === relayArticleKind) {
      if (relayTotal > 0) filteredGaps.push(Object.assign({}, g, { places: [] }));
      return;
    }
    if (filteredPlaces.length > 0) {
      filteredGaps.push(Object.assign({}, g, { places: [] }));
    }
  });

  const filteredOrder = (Array.isArray(origPlan.order) ? origPlan.order : [])
    .filter(i => oldToNew.has(i)).map(i => oldToNew.get(i));
  const filteredDuplicates = (Array.isArray(origPlan.duplicates) ? origPlan.duplicates : [])
    .filter(i => oldToNew.has(i)).map(i => oldToNew.get(i));

  const nextPlan = Object.assign({}, origPlan, {
    places: filteredPlaces,
    order: filteredOrder,
    groups: filteredGroups,
    duplicates: filteredDuplicates,
    totals,
    totalsRequired,
    missingTotal,
    relays: filteredRelays,
    relayTotal,
    gaps: filteredGaps
  });

  const filterRowMap = srcMap => {
    if (!(srcMap instanceof Map)) return srcMap;
    const next = new Map();
    srcMap.forEach((val, key) => {
      if (allowedPostKeys.has(key)) next.set(key, val);
    });
    return next;
  };

  const nextLight = Object.assign({}, light, { plan: nextPlan });
  if (Array.isArray(light.places)) {
    nextLight.places = [];
    oldToNew.forEach((newIdx, oldIdx) => { nextLight.places[newIdx] = light.places[oldIdx]; });
  }
  if (light.rows instanceof Map) nextLight.rows = filterRowMap(light.rows);
  if (light.byPost instanceof Map) nextLight.byPost = filterRowMap(light.byPost);
  if (Array.isArray(light.ambiguous)) {
    nextLight.ambiguous = filteredPlaces.length ? light.ambiguous.slice() : [];
  }
  if (light.bareDuplicates && Array.isArray(light.bareDuplicates.posts)) {
    const bd = typeof EPBareDuplicate !== "undefined" ? EPBareDuplicate : (typeof window !== "undefined" ? window.EPBareDuplicate : null);
    if (bd && typeof bd.filterProjectResult === "function") {
      nextLight.bareDuplicates = bd.filterProjectResult(light.bareDuplicates, allowedPostKeys);
    } else {
      const kept = light.bareDuplicates.posts.filter(h => allowedPostKeys.has(String(h.postKey)));
      const totalExtraEur = Math.round(kept.reduce((s, h) => s + (h.analysis ? h.analysis.extraEur : 0), 0) * 100) / 100;
      nextLight.bareDuplicates = { posts: kept, totalExtraEur };
    }
  }
  return nextLight;
}

const api = {
  entityFloorId,
  selectedFloors,
  filterScope,
  filterLighting,
  floorSummaryRows,
  floorSummaryHtml,
  interFloorLinks,
  interFloorLinksHtml
};
if (typeof window !== "undefined") window.EPFloorDocs = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

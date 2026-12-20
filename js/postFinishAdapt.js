/* Блок 4.3: адаптация отделки поста (накладка + механизмы) при размещении, вставке, переносе
   в другую комнату и пересчёте комнаты; формирование предупреждения «Требует внимания» при
   отсутствии однозначного аналога.

   ЧИСТЫЙ МОДУЛЬ (без state, DOM и EP_DATA — все данные и каталожные хелперы приходят аргументами
   или из подключённых чистых модулей EP*). Единое правило на все точки входа: размещение из
   библиотеки, Ctrl+V, перенос мышью/стрелками, массовый пересчёт комнаты и перепроверка после
   ручной правки в конструкторе.

   Решения заказчика (встреча 30.11) и владельца (19.12):
   - адаптируем И накладку, И механизмы (включая Linea .B/.C/.G и однозначные аналоги между
     стандартными модульными сериями Eikon ↔ Arke ↔ Plana ↔ Neve Up ↔ Linea);
   - всё неоднозначное или отсутствующее (Eikon Flat, Eikon Vintage, Eikon Tactil, Eikon Tondo,
     спецрозетки .A/.R/.V, полумодульные 30040.*, отсутствие цвета/позиции) НЕ угадываем;
   - при невозможности подобрать эквивалентный состав исходный пост НЕ блокируем и НЕ портим:
     оставляем исходный состав и помечаем предупреждением finishWarning («Требует внимания»).

   Интерфейс: window.EPPostFinishAdapt / module.exports. */
(() => {
"use strict";

const resolveMod = (winName, relPath) => {
  if (typeof module !== "undefined" && module.exports) {
    try { return require(relPath); } catch (_) { /* опциональный модуль */ }
  }
  return (typeof window !== "undefined" && window[winName]) ? window[winName] : null;
};

const _SeriesMatch = resolveMod("EPSeriesMatch", "./seriesMatch.js");
const _Catalog = resolveMod("EPCatalog", "./catalog.js");
const _MechColor = resolveMod("EPMechColor", "./mechColor.js");
const _Posts = resolveMod("EPPosts", "./posts.js");
const _RoomVariants = resolveMod("EPRoomVariants", "./roomVariants.js");
const _FrameOrientation = resolveMod("EPFrameOrientation", "./frameOrientation.js");
const _PostStandard = resolveMod("EPPostStandard", "./postStandard.js");
const _ButtonFrame = resolveMod("EPButtonFrame", "./buttonFrame.js");
const _LightingPlan = resolveMod("EPLightingPlan", "./lightingPlan.js");
const _ThermoSensor = resolveMod("EPThermoSensor", "./thermoSensor.js");
const _Room = resolveMod("EPRoom", "./room.js");

/* Специализированные немодульные подсерии Eikon: их накладки имеют нестандартные вырезы
   (тумблеры Vintage, плоские кнопки Flat, круглые Tondo, сенсорные панели Tactil) и НЕ
   принимают обычные модульные розетки/клавиши; переводить их механизмы в чужие серии нельзя. */
const SPECIAL_EIKON_SERIES = new Set([
  "eikon vintage",
  "eikon flat",
  "eikon tondo",
  "eikon tactil"
]);

/* Стандартные модульные серии, между которыми допустим однозначный межсерийный подбор. */
const STANDARD_MODULAR_SERIES = new Set(["Eikon", "Arke", "Plana", "Neve Up", "Linea"]);

const normStr = s => String(s == null ? "" : s).trim().toLocaleLowerCase("ru-RU");

function getDeps(deps) {
  const d = deps || {};
  const Cat = d.EPCatalog || _Catalog;
  const SM = d.EPSeriesMatch || _SeriesMatch;
  const MC = d.EPMechColor || _MechColor;
  const Posts = d.EPPosts || _Posts;
  const RV = d.EPRoomVariants || _RoomVariants;
  const FO = d.EPFrameOrientation || _FrameOrientation;
  const PS = d.EPPostStandard || _PostStandard;
  const BF = d.EPButtonFrame || _ButtonFrame;
  const LP = d.EPLightingPlan || _LightingPlan;
  const TS = d.EPThermoSensor || _ThermoSensor;
  const Room = d.EPRoom || _Room;
  return {
    Cat, SM, MC, Posts, RV, FO, PS, BF, LP, TS, Room,
    facingColorKey: d.facingColorKey || (Cat && Cat.facingColorKey) || (s => normStr(s)),
    productSeries: d.productSeries || (Cat && Cat.productSeries) || (it => Array.isArray(it && it.series) ? it.series : []),
    mechanismSpan: d.mechanismSpan || (Cat && Cat.mechanismSpan) || (it => Number(it && it.moduleSpan) || 1),
    frameSlotCount: d.frameSlotCount || (Cat && Cat.frameSlotCount) || (f => Number(f && f.slotCount) || 0),
    isAxialItem: d.isAxialItem || (LP && LP.isAxialItem) || (() => false),
    isSensorMechanism: d.isSensorMechanism || (TS && TS.isSensorMechanism) || (() => false),
    product: d.product,
    frameProduct: d.frameProduct || d.product,
    byKind: d.byKind,
    roomCatalogFilter: d.roomCatalogFilter,
    preferOwnFrame: d.preferOwnFrame,
    spanForFrame: d.spanForFrame
  };
}

function isSpecialSeriesList(seriesList) {
  return (seriesList || []).some(s => SPECIAL_EIKON_SERIES.has(normStr(s)));
}

/* Специальные цветовые коды декоративных подсерий Eikon Vintage / Flat / Tondo:
   .12 и .91 обе носят в прайсе цвет «Бронза», но физически это разные отделки, а у .89/.90
   цвет в attrs пуст — разделяем их синтетическими ключами, чтобы не было ложных совпадений. */
const VINTAGE_EXACT_SUFFIX = new Set(["89", "90", "12", "91"]);

/* Сопоставление цифрового суффикса .xx в 22xxx (Eikon Flat/Vintage/Tondo), когда в каталоге
   цвет не заполнен (например 22751.RN.* / 22761.RN.*). */
const VINTAGE_FALLBACK_COLORS = {
  "01": "Белый матовый",
  "03": "Антрацит",
  "11": "Никель матовый",
  "82": "Золото",
  "87": "Сатинированная античная бронза",
  "88": "Сатинированное золото"
};

/* Ключ цвета механизма для сравнения и подбора аналога. */
function mechColorKey(item, deps) {
  if (!item) return "";
  const D = getDeps(deps);
  const keyOf = D.facingColorKey;
  const code = String(item.code || "").trim();
  const series = D.productSeries(item);

  // 1. Eikon Flat / Eikon Vintage / Eikon Tondo — сначала различаем .89/.90/.12/.91 по суффиксу,
  //    иначе .12 и .91 схлопнутся в одинаковую «Бронзу» через EPMechColor.colorKey.
  const isSpecial22 = series.some(s => /^eikon (flat|vintage|tondo)$/i.test(String(s))) || /^22\d/.test(code);
  if (isSpecial22) {
    const mv = code.match(/\.(\d{2})$/);
    if (mv) {
      if (VINTAGE_EXACT_SUFFIX.has(mv[1])) return "__vintage_" + mv[1];
      const baseSpecial = D.MC ? D.MC.colorKey(item, { keyOf }) : "";
      if (baseSpecial) return baseSpecial;
      if (VINTAGE_FALLBACK_COLORS[mv[1]]) return keyOf(VINTAGE_FALLBACK_COLORS[mv[1]]);
    }
  }

  // 2. Известные аномалии прайса Plana/Neve Up:
  //    - 14257 и 14257.SL обе помечены «Серебристый» в attrs, различаем по суффиксу .SL;
  //    - 09015 и 09015.CM обе помечены «Белый» в attrs, .CM — карбон матовый (чёрный).
  if (/^14257\.SL$/i.test(code)) return keyOf("Серебристый");
  if (/^14257$/i.test(code)) return "__plana_base_14257";
  if (/^09015\.CM$/i.test(code)) return keyOf("Чёрный");

  // 3. Штатное правило каталога (elementColor || nameColor || articleColor).
  const base = D.MC ? D.MC.colorKey(item, { keyOf }) : "";
  if (base) return base;

  // 4. Linea (30xxx / 31xxx): в прайсе цвет в столбце пуст, кодируется последней буквой суффикса
  //    B (белый), C (конопляный), G (чёрный). Исключаем защитные крышки суппортов 306xx (.C = Cover).
  const isLinea = series.includes("Linea") || /^3[01]\d/.test(code);
  if (isLinea && !/^306/.test(code) && item.partRole !== "bare_mechanism") {
    const ml = code.match(/^3[01]\d{3}[A-Z]?\.[A-Za-z0-9]*([BCG])$/);
    if (ml) {
      if (ml[1] === "B") return keyOf("Белый");
      if (ml[1] === "C") return keyOf("Конопляный");
      if (ml[1] === "G") return keyOf("Чёрный");
    }
  }

  // 5. Универсальные поворотные термостаты 0297x (02972/02974 без цвета в attrs): различаем по суффиксу.
  if (/^0297\d(?:\.[BMN])?$/.test(code)) {
    if (/\.B$/.test(code)) return keyOf("Белый");
    if (/\.M$/.test(code)) return keyOf("Металлик");
    if (/\.N$/.test(code)) return keyOf("Серебристый");
    return keyOf("Чёрный");
  }

  return "";
}

/* Вывод цвета механизмов Linea из названия цвета рамки (включая Reflex белая/конопляная/чёрная). */
function lineaColorKeyFromFrameColor(frameColor, keyOf) {
  const fc = normStr(frameColor);
  if (!fc) return "";
  if (/бел/.test(fc)) return keyOf("Белый");
  if (/коноплян/.test(fc)) return keyOf("Конопляный");
  if (/черн|чёрн/.test(fc)) return keyOf("Чёрный");
  return "";
}

/* Целевой ключ цвета механизмов для варианта отделки комнаты и (опционально) целевой накладки. */
function targetMechColorKey(variant, targetFrame, deps) {
  const D = getDeps(deps);
  const keyOf = D.facingColorKey;
  const v = variant || {};
  const frameCode = targetFrame ? String(targetFrame.code || "").trim() : "";
  const frameSeries = targetFrame ? D.productSeries(targetFrame) : [];

  // Если у варианта явно задан цвет механизмов — он главный; для Flat/Vintage уточняем суффикс
  // .12/.91/.89/.90 по целевой рамке, чтобы не смешать две разные «Бронзы».
  if (typeof v.mechColor === "string" && v.mechColor.trim()) {
    const isSpecialFrame = frameSeries.some(s => /^eikon (flat|vintage|tondo)$/i.test(String(s))) || /^22\d/.test(frameCode);
    if (isSpecialFrame) {
      const mv = frameCode.match(/\.(\d{2})$/);
      if (mv && VINTAGE_EXACT_SUFFIX.has(mv[1])) {
        const vk = keyOf(v.mechColor);
        const fk = targetFrame && targetFrame.frameColor ? keyOf(targetFrame.frameColor) : "";
        if (!fk || vk === fk) return "__vintage_" + mv[1];
      }
    }
    return keyOf(v.mechColor) || "";
  }

  // Без явного mechColor: для Linea цвет механизмов задаётся цветом рамки (.B/.C/.G).
  const isLineaTarget = normStr(v.collection) === "linea" || frameSeries.includes("Linea");
  if (isLineaTarget) {
    const fc = (typeof v.frameColor === "string" && v.frameColor.trim())
      ? v.frameColor
      : (targetFrame && targetFrame.frameColor ? targetFrame.frameColor : "");
    return lineaColorKeyFromFrameColor(fc, keyOf);
  }

  // Для остальных серий без mechColor комната цвет механизма не навязывает.
  return "";
}

/* Семейство и внутрисерийный «ствол» артикула (без цветового суффикса). */
function stemAndFamilyOf(item, deps) {
  const D = getDeps(deps);
  const code = String(item && item.code || "").trim();
  const series = D.productSeries(item);
  const familySeries = series.length === 1 ? series[0] : series.join("|");
  let stem = code;

  if (/^3[01]\d/.test(code) && !/^306/.test(code)) {
    const ml = code.match(/^(3[01]\d{3}[A-Z]?)\.([A-Za-z0-9]*)([BCG])$/);
    if (ml) stem = ml[2] ? (ml[1] + "." + ml[2]) : ml[1];
  } else if (/^22\d/.test(code)) {
    stem = code.replace(/\.\d{2}$/, "");
  } else if (/^20\d/.test(code)) {
    if (!/\.[ARV]$/.test(code)) stem = code.replace(/\.(B|N)$/, "");
  } else if (/^19\d/.test(code)) {
    if (!/\.[ARV]$/.test(code)) stem = code.replace(/\.(B|M)$/, "");
  } else if (/^14\d/.test(code)) {
    if (!/\.[ARV]$/.test(code)) stem = code.replace(/\.SL$/, "");
  } else if (/^09\d/.test(code)) {
    if (!/\.[ARV]$/.test(code)) stem = code.replace(/\.CM$/, "");
  } else if (/^0297\d/.test(code)) {
    stem = code.replace(/\.(B|M|N)$/, "");
  }

  return { familySeries, stem };
}

/* Межсерийный функциональный ключ для однозначного перевода между стандартными модульными
   сериями (Eikon ↔ Arke ↔ Plana ↔ Neve Up ↔ Linea). Всё специализированное, спецрозетки .A/.R/.V
   и полумодульные заглушки *040 возвращают "" — их между сериями не переводим. */
function crossKeyOf(item, deps) {
  if (!item) return "";
  const D = getDeps(deps);
  const code = String(item.code || "").trim();
  const series = D.productSeries(item);
  if (series.length !== 1 || !STANDARD_MODULAR_SERIES.has(series[0])) return "";
  if (/\.[ARV]$/.test(code)) return "";                       // спецрозетки (оранжевые/красные/зелёные)
  if (/^(09|14|19|20|30)040(?:\.|$)/.test(code)) return "";   // полумодульные заглушки 0.5М
  if (/^306/.test(code)) return "";                           // защитные крышки суппортов Linea
  if (/^(21|22)\d/.test(code)) return "";                     // Tactil/Flat/Vintage/Tondo

  const { stem } = stemAndFamilyOf(item, D);

  // Клавиши 1М и 2М: 09021.N / 14021 / 19021 / 20021 ↔ 31000; 2М ↔ 31000.2
  if (/^(09021\.N|14021|19021|20021|31000)$/.test(stem)) return "KEY:1M";
  if (/^(09022\.N|14022|19022|20022|31000\.2)$/.test(stem)) return "KEY:2M";

  // Символьные клавиши .C / .L / .P (звонок / лампа / ключ) 1М и 2М
  let mk = stem.match(/^(?:09|14|19|20)021\.([CLP])$/) || stem.match(/^31000\.([CLP])$/);
  if (mk) return "KEY:1M:" + mk[1];
  mk = stem.match(/^(?:09|14|19|20)022\.([CLP])$/) || stem.match(/^31000\.2([CLP])$/);
  if (mk) return "KEY:2M:" + mk[1];

  // Универсальный диммер: xx135.1 ↔ 30135
  if (/^(?:09|14|19|20)135\.1$/.test(stem) || stem === "30135") return "STD:135";

  // USB-зарядки с опущенной точкой в Linea: xx292.AC.15 ↔ 30292.AC15, xx292.C.25 ↔ 30292.C25
  if (/^(?:09|14|19|20)292\.AC\.15$/.test(stem) || stem === "30292.AC15") return "STD:292.AC15";
  if (/^(?:09|14|19|20)292\.C\.25$/.test(stem) || stem === "30292.C25") return "STD:292.C25";

  // Общий 2-значный префикс стандартных модульных серий (20/19/14/09/30)
  if (/^(09|14|19|20|30)/.test(stem)) return "STD:" + stem.slice(2);
  return "";
}

/* Совместимость механизма с конкретной накладкой с учётом специализированных подсерий Eikon:
   обычная розетка Eikon (20208.B) НЕ встаёт в Eikon Vintage / Flat / Tondo / Tactil. */
function isMechCompatibleWithFrame(mech, frame, deps) {
  if (!mech || !frame) return false;
  const D = getDeps(deps);
  const fSeries = D.productSeries(frame);
  const mSeries = D.productSeries(mech);
  if (!D.SM) return true;
  if (isSpecialSeriesList(fSeries)) {
    return D.SM.matchLevel(mSeries, fSeries) === "exact";
  }
  if (isSpecialSeriesList(mSeries)) {
    return D.SM.matchLevel(mSeries, fSeries) === "exact";
  }
  return D.SM.seriesCompatible(mSeries, fSeries);
}

/* Активный механизм-кандидат для подбора аналогов (исключаем голые механизмы, 03992, термодатчики). */
function isEligibleAnalog(item, D) {
  if (!item || item.kind !== "mechanism" || item.active === false) return false;
  if (item.partRole === "bare_mechanism") return false;
  if (String(item.code || "").trim() === "03992") return false;
  if (D.isSensorMechanism(item)) return false;
  return true;
}

/* Есть ли у механизма цветные «братья» в той же серии и с тем же стволом. */
function hasColoredSiblings(srcMech, allMechanisms, D) {
  const srcSF = stemAndFamilyOf(srcMech, D);
  const srcSpan = D.mechanismSpan(srcMech);
  const srcAxial = !!D.isAxialItem(srcMech);
  return (allMechanisms || []).some(m => {
    if (!isEligibleAnalog(m, D)) return false;
    const sf = stemAndFamilyOf(m, D);
    if (sf.familySeries !== srcSF.familySeries || sf.stem !== srcSF.stem) return false;
    if (D.mechanismSpan(m) !== srcSpan) return false;
    if ((m.partRole || "") !== (srcMech.partRole || "")) return false;
    if ((m.controlRole || "") !== (srcMech.controlRole || "")) return false;
    if (!!D.isAxialItem(m) !== srcAxial) return false;
    return mechColorKey(m, D) !== "";
  });
}

function sameShapeAndRole(a, b, D) {
  return D.mechanismSpan(a) === D.mechanismSpan(b)
    && (a.partRole || "") === (b.partRole || "")
    && (a.controlRole || "") === (b.controlRole || "")
    && !!D.isAxialItem(a) === !!D.isAxialItem(b);
}

/* Однозначный подбор аналога одного механизма под целевую накладку и целевой ключ цвета. */
function findMechanismAnalog(srcMech, targetFrame, targetColorKey, allMechanisms, deps) {
  const D = getDeps(deps);
  if (!srcMech) {
    return { ok: false, reason: "Механизм отсутствует в каталоге" };
  }
  const srcCode = String(srcMech.code || srcMech.name || srcMech.id || "?");
  const targetColor = targetColorKey || "";
  const srcColor = mechColorKey(srcMech, D);

  // 1. Сам исходный механизм уже совместим с целевой накладкой и подходит по цвету.
  if (isMechCompatibleWithFrame(srcMech, targetFrame, D)) {
    const colorOk = !targetColor
      || srcColor === targetColor
      || (!srcColor && !hasColoredSiblings(srcMech, allMechanisms, D));
    if (colorOk) {
      return { ok: true, product: srcMech, changed: false };
    }
  }

  // Пул активных кандидатов, совместимых с целевой накладкой.
  const compatPool = (allMechanisms || []).filter(m =>
    isEligibleAnalog(m, D)
    && isMechCompatibleWithFrame(m, targetFrame, D)
    && sameShapeAndRole(srcMech, m, D)
  );

  // 2. Внутри той же серии и того же ствола (смена цвета внутри серии).
  const srcSF = stemAndFamilyOf(srcMech, D);
  const sameStemPool = compatPool.filter(m => {
    const sf = stemAndFamilyOf(m, D);
    return sf.familySeries === srcSF.familySeries && sf.stem === srcSF.stem;
  });

  if (sameStemPool.length) {
    const wantColor = targetColor || srcColor;
    let picked = wantColor
      ? sameStemPool.filter(m => mechColorKey(m, D) === wantColor)
      : sameStemPool;
    // Фолбэк на единственный вариант допустим ТОЛЬКО если целевой цвет не навязан комнатой.
    if (!picked.length && !targetColor && sameStemPool.length === 1) {
      picked = sameStemPool;
    }
    if (picked.length === 1) {
      return { ok: true, product: picked[0], changed: Number(picked[0].id) !== Number(srcMech.id) };
    }
    if (picked.length > 1) {
      return { ok: false, reason: `Неоднозначный аналог для ${srcCode}` };
    }
    return { ok: false, reason: `Нет аналога для ${srcCode} в нужной серии/цвете` };
  }

  // 3. Межсерийный подбор по функциональному ключу (только для стандартных модульных серий).
  const ck = crossKeyOf(srcMech, D);
  if (!ck) {
    return { ok: false, reason: `Нет аналога для ${srcCode} в нужной серии/цвете` };
  }
  const crossPool = compatPool.filter(m => crossKeyOf(m, D) === ck);
  if (!crossPool.length) {
    return { ok: false, reason: `Нет аналога для ${srcCode} в нужной серии/цвете` };
  }

  const wantColor = targetColor || srcColor;
  let picked = wantColor
    ? crossPool.filter(m => mechColorKey(m, D) === wantColor)
    : crossPool;
  // Если целевой цвет не задан комнатой и в целевой серии ровно 1 вариант этого механизма — берём его.
  if (!picked.length && !targetColor && crossPool.length === 1) {
    picked = crossPool;
  }

  if (picked.length === 1) {
    return { ok: true, product: picked[0], changed: Number(picked[0].id) !== Number(srcMech.id) };
  }
  if (picked.length > 1) {
    return { ok: false, reason: `Неоднозначный аналог для ${srcCode}` };
  }
  return { ok: false, reason: `Нет аналога для ${srcCode} в нужной серии/цвете` };
}

/* Построить критерий отбора рамок для варианта отделки (с учётом ручного standardChoice поста). */
function criteriaForVariant(variant, post, D) {
  let crit;
  if (typeof D.roomCatalogFilter === "function") {
    crit = D.roomCatalogFilter(variant);
  } else {
    const frames = typeof D.byKind === "function" ? D.byKind("frame") : [];
    const colls = D.Cat ? D.Cat.productCollections(frames) : [];
    const stds = D.Cat ? D.Cat.productStandards(frames) : [];
    const mats = D.Cat ? D.Cat.productFacingValues(frames, "frameMaterial") : [];
    const shapes = D.Cat ? D.Cat.productFacingValues(frames, "frameShape") : [];
    const colors = D.Cat ? D.Cat.productFacingValues(frames, "frameColor") : [];
    crit = D.Room ? {
      standard: D.Room.roomFrameFacing(variant, "standard", stds),
      collection: D.Room.roomCollection(variant, colls),
      frameMaterial: D.Room.roomFrameFacing(variant, "frameMaterial", mats),
      frameShape: D.Room.roomFrameFacing(variant, "frameShape", shapes),
      frameColor: D.Room.roomFrameFacing(variant, "frameColor", colors)
    } : {
      standard: variant && variant.standard || null,
      collection: variant && variant.collection || null,
      frameMaterial: variant && variant.frameMaterial || null,
      frameShape: variant && variant.frameShape || null,
      frameColor: variant && variant.frameColor || null
    };
  }
  const stdChoice = (post && (post.standardChoice === "IT" || post.standardChoice === "DE")) ? post.standardChoice : null;
  return (D.PS && typeof D.PS.criteriaForChoice === "function")
    ? D.PS.criteriaForChoice(crit, stdChoice)
    : crit;
}

function variantHasConstraints(variant, crit) {
  return !!(
    (crit && (crit.standard || crit.collection || crit.frameMaterial || crit.frameShape || crit.frameColor))
    || (variant && typeof variant.mechColor === "string" && variant.mechColor.trim())
  );
}

/* Задана ли у комнаты хоть какая-то отделка (хотя бы в одном варианте). */
function roomHasFinish(room, deps) {
  if (!room) return false;
  const D = getDeps(deps);
  const variants = D.RV ? D.RV.list(room) : [room];
  return variants.some(v => variantHasConstraints(v, criteriaForVariant(v, null, D)));
}

/* Проверяет, подходит ли пост конкретному варианту отделки комнаты (накладка + совместимость
   всех механизмов с накладкой + цвет механизмов, если он задан вариантом или Linea). */
function postFitsVariant(post, variant, deps) {
  if (!post) return true;
  const D = getDeps(deps);
  const crit = criteriaForVariant(variant, post, D);
  if (!variantHasConstraints(variant, crit)) return true;

  const frame = D.frameProduct ? D.frameProduct(post.frameId) : null;
  const frameConstrained = !!(crit.collection || crit.frameMaterial || crit.frameShape || crit.frameColor || crit.standard);
  if (frameConstrained) {
    if (!frame || !D.Cat || !D.Cat.productsForRoom([frame], crit).length) return false;
  }

  const mechIds = Array.isArray(post.mechanismIds) ? post.mechanismIds : [];
  if (!mechIds.length) return true;

  const allMechanisms = typeof D.byKind === "function" ? D.byKind("mechanism") : [];
  const targetColor = targetMechColorKey(variant, frame, D);

  for (let i = 0; i < mechIds.length; i++) {
    const m = D.product ? D.product(mechIds[i]) : null;
    if (!m) return false;
    if (frame && !isMechCompatibleWithFrame(m, frame, D)) return false;
    if (targetColor) {
      const mColor = mechColorKey(m, D);
      if (mColor) {
        if (mColor !== targetColor) return false;
      } else if (hasColoredSiblings(m, allMechanisms, D)) {
        return false;
      }
    }
  }
  return true;
}

/* Группировка пула рамок по основной серии с приоритетом собственной серии поста. */
function groupFramesBySeries(pool, ownSeriesList, D) {
  const groups = new Map();
  (pool || []).forEach(f => {
    const key = D.productSeries(f)[0] || "";
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(f);
  });
  const ownSet = new Set((ownSeriesList || []).map(normStr));
  const entries = [...groups.entries()];
  entries.sort((a, b) => {
    const aOwn = ownSet.has(normStr(a[0])) ? 0 : 1;
    const bOwn = ownSet.has(normStr(b[0])) ? 0 : 1;
    return aOwn - bOwn;
  });
  return entries.map(([, list]) => list);
}

/* Выбрать репрезентативную рамку серии для подбора механизмов: если у варианта не задан
   собственный цвет рамки, предпочитаем рамку в цвет исходного поста/механизма. */
function pickRepresentativeFrame(subPool, ownColorKey, D) {
  if (!subPool || !subPool.length) return null;
  if (ownColorKey) {
    const match = subPool.find(f => f.frameColor && D.facingColorKey(f.frameColor) === ownColorKey);
    if (match) return match;
  }
  return subPool[0];
}

/* Главная функция адаптации поста к комнате (размещение, вставка, перенос, пересчёт комнаты).
   НИКОГДА не мутирует исходный post — возвращает план изменений или warning. */
function adaptPostToRoom(post, room, deps) {
  if (!post) return { ok: true, changed: false, warning: null };
  if (!room) return { ok: true, changed: false, warning: null };

  const D = getDeps(deps);
  const variants = D.RV ? D.RV.list(room) : [room];
  if (!variants.length) return { ok: true, changed: false, warning: null };

  // Если хотя бы один вариант пуст (нет ограничений) или пост уже подходит — ничего не меняем.
  for (let i = 0; i < variants.length; i++) {
    if (postFitsVariant(post, variants[i], D)) {
      return { ok: true, changed: false, warning: null };
    }
  }

  const allFrames = typeof D.byKind === "function" ? D.byKind("frame") : [];
  const allMechanisms = typeof D.byKind === "function" ? D.byKind("mechanism") : [];
  const srcFrame = D.frameProduct ? D.frameProduct(post.frameId) : null;
  const srcSeries = srcFrame ? D.productSeries(srcFrame) : [];
  const mechIds = Array.isArray(post.mechanismIds) ? post.mechanismIds : [];
  const ownColor = D.Posts ? D.Posts.templateFrameColor(post, { frameProduct: D.frameProduct }) : (srcFrame && srcFrame.frameColor || null);
  const ownColorKey = ownColor ? D.facingColorKey(ownColor) : "";
  const ownCriteria = { collection: srcSeries[0], frameColor: ownColor };
  const preferOwn = typeof D.preferOwnFrame === "function"
    ? D.preferOwnFrame
    : ((pool, own, pick) => {
        if (!own || !D.Cat) return pick(pool);
        const byBoth = own.collection && own.frameColor ? D.Cat.productsForRoom(pool, own) : [];
        const hit1 = byBoth.length ? pick(byBoth) : null;
        if (hit1) return hit1;
        const byColl = own.collection ? D.Cat.productsForRoom(pool, { collection: own.collection }) : [];
        const hit2 = byColl.length ? pick(byColl) : null;
        if (hit2) return hit2;
        const byCol = own.frameColor ? D.Cat.productsForRoom(pool, { frameColor: own.frameColor }) : [];
        const hit3 = byCol.length ? pick(byCol) : null;
        return hit3 || pick(pool);
      });
  const spanOfFrame = f => (typeof D.spanForFrame === "function" ? D.spanForFrame(f) : D.mechanismSpan);
  const reasons = [];
  const addReason = msg => { if (msg && !reasons.includes(msg)) reasons.push(msg); };

  for (let vi = 0; vi < variants.length; vi++) {
    const variant = variants[vi];
    const crit = criteriaForVariant(variant, post, D);
    const pool = D.Cat ? D.Cat.productsForRoom(allFrames, crit) : [];
    if (!pool.length) {
      addReason("Нет подходящей накладки в отделке комнаты");
      continue;
    }

    const seriesGroups = groupFramesBySeries(pool, srcSeries, D);
    for (let gi = 0; gi < seriesGroups.length; gi++) {
      // У центральных накладок число клавиш не определяет размер коробки.
      // При смене отделки внутри серии сохраняем способ монтажа и размер.
      const subPool = seriesGroups[gi].filter(f => {
        if (!srcFrame || srcFrame.standard !== "IT" || f.standard !== "IT"
            || !(Number(srcFrame.boxModularity) > 0) || !/CENTRAL/.test(srcFrame.principle || "")
            || !D.productSeries(f).some(series => srcSeries.includes(series))) return true;
        return f.principle === srcFrame.principle && Number(f.boxModularity) === Number(srcFrame.boxModularity);
      });
      if (!subPool.length) {
        addReason("Нет накладки под исходную монтажную коробку в отделке комнаты");
        continue;
      }
      // Одинаковое название цвета может соответствовать нескольким разным артикулам.
      const original = subPool.find(f => Number(f.id) === Number(post.frameId));
      const repFrame = original || pickRepresentativeFrame(subPool, ownColorKey, D);
      if (!repFrame) continue;

      // Если у варианта не задан frameColor (например, только collection:"Linea"),
      // targetMechColorKey по repFrame с ownColorKey сохранит цвет исходных механизмов.
      const targetColor = targetMechColorKey(variant, repFrame, D);
      const newMechIds = [];
      let mechsOk = true;
      const groupReasons = [];

      for (let mi = 0; mi < mechIds.length; mi++) {
        const srcMech = D.product ? D.product(mechIds[mi]) : null;
        if (!srcMech) {
          mechsOk = false;
          groupReasons.push(`Артикул механизма (id ${mechIds[mi]}) отсутствует в каталоге`);
          continue;
        }
        const res = findMechanismAnalog(srcMech, repFrame, targetColor, allMechanisms, D);
        if (!res.ok) {
          mechsOk = false;
          groupReasons.push(res.reason);
        } else {
          newMechIds.push(res.product.id);
        }
      }

      if (!mechsOk) {
        groupReasons.forEach(addReason);
        continue;
      }

      // Все механизмы подобраны — ищем точную накладку в пуле этой серии с проверкой раскладки.
      const fitsMechs = f => {
        const allCompat = newMechIds.every(id => {
          const m = D.product ? D.product(id) : null;
          return m && isMechCompatibleWithFrame(m, f, D);
        });
        if (!allCompat) return false;
        if (!D.Posts) return true;
        const dist = D.Posts.distributePosts(newMechIds, f, { product: D.product, mechanismSpan: spanOfFrame(f) });
        return !!(dist && dist.valid && dist.full);
      };

      const pickDeps = {
        frameProduct: D.frameProduct,
        frameSlotCount: D.frameSlotCount,
        frameFitsMechs: fitsMechs
      };
      const swap = original && fitsMechs(original) ? original : D.Posts
        ? preferOwn(subPool, ownCriteria, p => D.Posts.pickRoomFrame(post.frameId, p, pickDeps))
        : subPool.find(fitsMechs) || null;

      if (swap) {
        const vertical = !!(D.FO && D.FO.isVerticalPost(srcFrame, post.verticalLayout === true));
        let oriented = (D.FO && D.FO.oriented(swap, allFrames, vertical)) || swap;
        if (oriented !== swap && !fitsMechs(oriented)) oriented = swap;

        const keepFlat = Array.isArray(post.flatHalves) && D.BF && D.BF.appliesTo(oriented);
        const flatHalves = keepFlat ? post.flatHalves.slice() : undefined;

        const frameChanged = Number(oriented.id) !== Number(post.frameId);
        const mechsChanged = newMechIds.length !== mechIds.length
          || newMechIds.some((id, idx) => Number(id) !== Number(mechIds[idx]));
        const flatChanged = !!post.flatHalves !== !!flatHalves;

        return {
          ok: true,
          changed: frameChanged || mechsChanged || flatChanged,
          frameId: oriented.id,
          mechanismIds: newMechIds,
          flatHalves,
          warning: null
        };
      }

      const mods = srcFrame ? D.frameSlotCount(srcFrame) : 0;
      addReason(mods
        ? `Нет накладки на ${mods}М под состав поста в отделке комнаты`
        : "Нет накладки под состав поста в отделке комнаты");
    }
  }

  const trimmed = reasons.slice(0, 6);
  const summary = trimmed.length
    ? ("Требует внимания: " + trimmed[0])
    : "Требует внимания: не удалось подобрать аналог под отделку комнаты";

  return {
    ok: false,
    changed: false,
    warning: {
      roomId: room.id,
      roomName: room.name || "",
      summary,
      reasons: trimmed.length ? trimmed : ["Не удалось подобрать отделку комнаты"]
    }
  };
}

/* Перепроверка предупреждения поста (после ручной правки в конструкторе или смены комнаты):
   если пост вне комнат, у комнаты нет отделки или пост соответствует хотя бы одному варианту —
   возвращает null (предупреждение снимается). Иначе сохраняет/обновляет finishWarning. */
function recheckPostWarning(post, room, deps) {
  if (!post || !room) return null;
  const D = getDeps(deps);
  const variants = D.RV ? D.RV.list(room) : [room];
  if (!variants.length) return null;
  if (variants.some(v => postFitsVariant(post, v, D))) return null;
  if (post.finishWarning && typeof post.finishWarning === "object") {
    return Object.assign({}, post.finishWarning, {
      roomId: room.id,
      roomName: room.name || "",
      reasons: Array.isArray(post.finishWarning.reasons) ? post.finishWarning.reasons.slice(0, 6) : []
    });
  }
  return null;
}

/* Фильтрация каталога механизмов в конструкторе по галочке «в цвет накладки»:
   сохраняет штатный отбор EPCatalog.productsForRoom({ elementColor }) для всех серий и
   дополнительно подключает разбор суффиксов Linea .B/.C/.G (у Linea столбец цвета в прайсе пуст). */
function filterMechsByFrameColor(mechs, frameColor, deps) {
  const list = Array.isArray(mechs) ? mechs : [];
  if (!frameColor) return list.slice();
  const D = getDeps(deps);
  const std = D.Cat ? D.Cat.productsForRoom(list, { elementColor: frameColor }) : [];
  const lineaTarget = lineaColorKeyFromFrameColor(frameColor, D.facingColorKey);
  if (!lineaTarget) return std;
  const seen = new Set(std.map(m => m && m.id));
  const extra = list.filter(m => {
    if (!m || seen.has(m.id)) return false;
    const series = D.productSeries(m);
    const code = String(m.code || "").trim();
    const isLinea = series.includes("Linea") || /^3[01]\d/.test(code);
    if (!isLinea) return false;
    return mechColorKey(m, D) === lineaTarget;
  });
  return extra.length ? std.concat(extra) : std;
}

const api = {
  mechColorKey,
  targetMechColorKey,
  stemAndFamilyOf,
  crossKeyOf,
  isMechCompatibleWithFrame,
  findMechanismAnalog,
  postFitsVariant,
  adaptPostToRoom,
  recheckPostWarning,
  roomHasFinish,
  filterMechsByFrameColor
};
if (typeof window !== "undefined") window.EPPostFinishAdapt = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

/* Конструктор поста (окно #postModal) — вынесен из app.js по разделу И docs/ОСТАТОК-РАБОТ (И1, шаг 3).
   Здесь ВСЁ окно поста: подбор накладки по умолчанию под комнату, отрисовка слотов/каталога/состава,
   смена числа модулей и комнаты, сохранение поста/шаблона, закрытие с подтверждением, лист монтажника
   из окна и провязка кнопок #postModal. Перенос ДОСЛОВНЫЙ — поведение не менялось (решение владельца
   «на экране ничего не меняется»).

   УСТРОЙСТВО — фабрика (не просто namespace, как posts.js): app.js вызывает EPPostBuilder.attach(ctx)
   ОДИН раз и получает назад функции, которые всё ещё зовёт сам (openPostBuilder — из renderTemplates/
   renderPosts/renderProperties/keydown; renderPostSlotCountSelect — из init; requestClosePostBuilder —
   из keydown). Зависимости приходят объектом ctx: state, DOM-доступ ($/canvas), деньги/экранирование,
   каталожные хелперы app.js и соседние рендеры. Так модуль не знает про глобальную лексику app.js, а
   поведенческий стенд (tests/helpers/appStand.js) режет отсюда НАСТОЯЩИЙ текст функций и исполняет его
   в vm, подавая те же имена контекстом (SOURCE_FILES включает этот файл).

   Модули EP* и EP_DATA — window-глобалы (сборщика нет, PLAN 2.2): их не прокидываем, они доступны в
   браузере напрямую. Функции внутри attach объявлены `function имя(` С НАЧАЛА СТРОКИ намеренно — по ним
   стенд находит и вырезает тело; порядок функций и соседних const (builderDirty за builderSignature,
   ESC_CONFIRM_MS между closePostBuilder и requestClosePostBuilder) сохранён из app.js — на смежность
   опираются вырезки стенда.

   Общий код (WALL_STEP_LABEL/STANDARD_LABEL/STANDARD_GENITIVE, roomCatalogFilter, preferOwnFrame,
   frameFacing*, askWallScope, «Подобрать накладку») остался в app.js и приходит сюда через ctx.

   Интерфейс приложению — window.EPPostBuilder.attach(ctx) → { openPostBuilder, renderPostSlotCountSelect, requestClosePostBuilder, builderRoomFilter }. */
(() => {
"use strict";

/* Правило совместимости коллекций — единый модуль js/seriesMatch.js (шаг 3 К2). Браузер берёт
   из window.EPSeriesMatch (подключён до этого файла), Node (тесты) — через require. */
const EPSeriesMatch = (typeof module !== "undefined" && module.exports)
  ? require("./seriesMatch.js") : (typeof window !== "undefined" ? window.EPSeriesMatch : undefined);

/* Фабрика окна поста: раскладывает зависимости из ctx, поднимает все функции конструктора и провязку
   #postModal, возвращает то, что app.js продолжает звать по имени. Вызывается один раз из app.js. */
function attach(ctx){
const {
  $,STANDARD_GENITIVE,STANDARD_LABEL,WALL_STEP_LABEL,askWallScope,assembledPostHtml,
  backlightCatalogOptions,backlightRowSummary,bindProductPictureFallbacks,buildPostSheet,byKind,canvas,
  compatibleMechanisms,controlPlaceKind,defaultPostName,displayCurrency,displayRate,enhancePicker,esc,findByExactCode,frameFacingEmptyText,
  frameFacingHintText,frameFacingLabels,frameFacingList,frameFacingSelectionLabels,frameOptions,frameProduct,
  frameSlotCount,frameSlotOptions,innardsEmptyText,installSheetOptions,isBareMechanism,isControlPlaceItem,keySlotKind,
  lightingFor,lightingHtml,lightingRowSummary,lightingRowsFor,mechanismModulesTotal,mechanismSpan,
  moduleWord,money,moneyShown,openInstallSheet,openInstallSheetWindow,postComposition,postTotalCost,preferOwnFrame,
  product,productMoney,productPicture,productSeries,renderAll,renderLightingSchemeSelect,
  renderProperties,renderSummary,renderTemplates,roomCatalogFilter,socketBox,spanForFrame,state,
  toast,uid,updateStatus
}=ctx;
/* spanForFrame (ширина С УЧЁТОМ накладки, К12 ч.4) приходит из ctx через деструктуризацию выше — это
   шов из app.js (EPButtonFrame.spanIn). В точках вызова ниже он берётся через typeof-страховку: стенд
   appStand вырезает функции по одной, деструктуризация в вырезку не попадает, и без шва (старые тесты,
   кнопочных накладок у них нет) остаётся «голый» mechanismSpan — прежнее поведение. */

/* Пустой поиск накладки: артикул есть в каталоге, но отсеян фильтром. filter — отбор ВЫБРАННОГО
   варианта комнаты (roomCatalogFilter), не только коллекция. null — артикула нет или он и так подходит.
   ⚠️ ДВЕ ПРИЧИНЫ (К8г): несовместимость с вариантом (стандарт/серия/отделка) судим ПЕРВОЙ тем же
   EPPostVariant.placementFits, что размещение и окно (§7.1), и «переключить» НЕ даём — отбор меняют в
   свойствах комнаты; отсев лишь по числу модулей остаётся с «переключить» (размер — свойство поста). */
function resolveMissingFrame(query,currentCount,frameSelect,filter){
  const item=findByExactCode(byKind("frame"),query);
  if(!item)return null;
  if(!EPPostVariant.placementFits(item,filter||{})){
    const labels=frameFacingSelectionLabels(filter||{});
    return{
      lead:"Артикул есть в каталоге, но не подходит этой комнате.",
      code:item.code||"без артикула",
      name:item.name||"Без названия",
      note:`коллекция ${productSeries(item).join(", ")||"—"}`,
      reason:`не подходит отбору этой комнаты${labels.length?`: ${labels.join(", ")}`:""}. Изменить отбор можно в свойствах комнаты.`
    };
  }
  const target=frameSlotCount(item);
  if(target===currentCount)return null;   /* уже подходит под текущий размер — подсказка не нужна */
  return{
    lead:"Артикул есть в каталоге, но скрыт фильтром по числу модулей.",
    code:item.code||"без артикула",
    name:item.name||"Без названия",
    note:target?moduleWord(target):"число модулей не указано",
    actionLabel:target?`Переключить на ${moduleWord(target)}`:null,
    onAction:target?()=>{
      /* Человек ВЫБРАЛ накладку (кнопкой «Переключить» в пустом поиске) — это ручной выбор: снимаем
         frameAuto ДО changePostSlotCount, иначе applyAutoDefaultFrame внутри перетёр бы выбранную
         накладку авто-умолчанием комнаты (§7.1, «первое действие человека снимает флаг»). */
      state.builder.frameAuto=false;
      $("postSlotCount").value=String(target);
      frameSelect.dataset.preferredFrameId=String(item.id);   /* renderBuilder выберет именно её */
      changePostSlotCount();
      toast(`Число модулей: ${target} · выбрана накладка ${item.code||""}`.trim());
    }:null
  };
}
/* Пустой поиск механизма: артикул есть в каталоге, но не подходит к текущей накладке.
   Объясняем ПРИЧИНУ (другая серия / шире свободного места), а не молчим. Действия не
   даём: смена серии или размера накладки — отдельный осознанный выбор пользователя. */
function resolveMissingMechanism(query,selectedFrame){
  const all=byKind("mechanism");
  const item=findByExactCode(all,query);
  if(!item)return null;
  /* тот же совместимый набор, что показывается в слотах: если механизма в нём нет —
     он несовместим по серии; если есть, но не виден — он шире свободного места */
  const seriesOk=compatibleMechanisms(selectedFrame,all).includes(item);
  const reason=seriesOk
    ?`занимает ${moduleWord(mechanismSpan(item))} — это шире свободного места в накладке.`
    :`другая серия: механизм серии «${productSeries(item).join(", ")||"—"}», а накладка серии «${productSeries(selectedFrame).join(", ")||"—"}».`;
  return{
    lead:"Артикул есть в каталоге, но не подходит к текущей накладке.",
    code:item.code||"без артикула",
    name:item.name||"Без названия",
    note:moduleWord(mechanismSpan(item)),
    reason
  };
}
/* Подсветка клавиш ПОСТА в конструкторе — орган управления ЧЕРНОВИКОМ переопределения
   (state.builder.backlight): «как в проекте» (null), «своя подсветка» (объект enabled:true) и
   «выключить у поста» (объект enabled:false). Синхронизирует UI из черновика — активную кнопку
   режима, значения и доступность селекторов, подсказку.
   ⚠️ Показываем орган ТОЛЬКО у поста НА ПЛАНЕ (editingPlacedId): переопределение — свойство места,
   а не заготовки, как и группа света («один шаблон в трёх комнатах это три разные подсветки»). У
   шаблона/нового поста вместо органа — объяснение (postBacklightTemplateNote), той же логикой, что
   у поля группы в renderBuilderSlots.
   Варианты цвета и напряжения — ИЗ КАТАЛОГА (backlightCatalogOptions), тем же способом и из того
   же источника, что панель «Спецификация»: матчинг в подборе строгий (===), хардкод «Зеленая» без ё
   молча дал бы пустой подбор. Одна точка синхронизации доступности: цвет/напряжение недоступны, пока
   выбран не режим «своя подсветка», чтобы человек не крутил настройку, которая ни на что не влияет. */
function renderPostBacklight(){
  const step=$("postBacklightStep");
  if(!step)return;
  const placed=!!state.builder.editingPlacedId;
  const control=$("postBacklightControl"),note=$("postBacklightTemplateNote");
  if(control)control.hidden=!placed;
  if(note)note.hidden=placed;
  if(!placed)return;
  const draft=state.builder.backlight;
  const mode=draft==null?"project":(draft.enabled?"on":"off");
  document.querySelectorAll("#postBacklightMode .wall-type-option").forEach(b=>{
    const on=b.dataset.backlight===mode;
    b.classList.toggle("active",on);
    b.setAttribute("aria-checked",on?"true":"false");
  });
  const {colors,volts}=backlightCatalogOptions(draft||undefined);
  const own=mode==="on";
  const fill=(sel,values,current)=>{
    if(!sel)return;
    sel.innerHTML=values.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join("");
    /* Присвоение value отсутствующей опции снимает выбор ("") — сохранённое переопределение с
       цветом, которого в каталоге уже нет, честно покажет пусто, а не подставит соседний. */
    if(current!=null)sel.value=current;
    sel.disabled=!own;
  };
  fill($("postBacklightColor"),colors,draft&&draft.color);
  fill($("postBacklightVoltage"),volts,draft&&draft.voltage);
  const hint=$("postBacklightHint");
  if(hint)hint.textContent=mode==="project"
    ?"Пост следует настройке подсветки всего проекта (панель «Спецификация»). Меняется вместе с ней."
    :mode==="off"
      ?"У этого поста подсветка выключена — даже если в проекте она включена."
      :"У этого поста своя подсветка: цвет и напряжение из каталога, независимо от проекта.";
}
/* Решение «термодатчик: с датчиком / без датчика» ПОСТА в конструкторе (К5б, вариант C). Орган виден
   ТОЛЬКО когда в посту есть терморегулятор «с датчиком» (есть что включать/выключать) — иначе кнопки
   бессмысленны. Показываем и у нового поста, и у размещённого (в отличие от подсветки: датчик — не
   переопределение проектной настройки, а свойство конкретного поста, и решать его можно сразу).
   Признак «терморегулятор с датчиком» — EPThermoSensor.sensorCodeFor по механизмам поста; синхрон
   кнопок — тем же видом (wall-type-option), что тип стены и подсветка. Правит ТОЛЬКО черновик окна
   (state.builder.thermoSensor), применяет сохранение. */
function renderPostThermoSensor(){
  const step=$("postThermoStep");
  if(!step)return;
  const ids=EPBuilderSlots.toPost(state.builder.slots).mechanismIds;
  const hasSensor=ids.some(id=>EPThermoSensor.sensorCodeFor(product(id)));
  step.hidden=!hasSensor;
  if(!hasSensor)return;
  const mode=state.builder.thermoSensor==="off"?"off":"on";
  document.querySelectorAll("#postThermoMode .wall-type-option").forEach(b=>{
    const on=b.dataset.thermo===mode;
    b.classList.toggle("active",on);
    b.setAttribute("aria-checked",on?"true":"false");
  });
  const hint=$("postThermoHint");
  if(hint)hint.textContent=mode==="off"
    ?"У этого поста термодатчик отключён — в состав и цену не входит."
    :"Терморегулятор требует выносной термодатчик 02965.1 — он добавлен в состав и цену. Можно отключить.";
}
/* Синхронизация отметки «Расположить вертикально» (Б8) с ВЫБРАННОЙ накладкой. Единая точка показа
   состояния отметки: у накладки с парой отметка строго отражает ориентацию самой накладки (связь в
   обе стороны — выбрал вертикальную руками, отметка загорелась; горизонтальную — погасла), у накладки
   без пары хранится свободный флаг черновика. Правило — чистая EPFrameOrientation.checkboxChecked,
   второй копии нет. Пишем обратно в черновик (verticalFrame), чтобы сохранение положило в пост именно
   то, что видно. frame=null (накладка не разрешилась) → отметка = флаг. */
function renderFrameOrientation(frame,frames){
  const box=$("verticalFrameCheck");
  if(!box)return;
  const checked=EPFrameOrientation.checkboxChecked(frame,state.builder.verticalFrame,frames);
  state.builder.verticalFrame=checked;
  box.checked=checked;
}
/* Переключение отметки «Расположить вертикально» (Б8). У накладки С ПАРОЙ переписываем frameId на
   двойник нужной ориентации (EPFrameOrientation.oriented) — документы читают накладку из frameId, и
   это ПЕРЕЗАПИСЬ, а не вычисление на лету (иначе прямые чтения post.frameId разошлись бы с КП). У накладки
   БЕЗ пары frameId не трогаем — отметка просто сохранится у поста (renderBuilder удержит её по флагу).
   ⚠️ frameAuto НЕ ТРОГАЕМ (владелец 09.11): отметка меняет ТОЛЬКО ориентацию той же накладки, это НЕ
   ручной выбор накладки. Иначе у нового поста смена комнаты/варианта (applyAutoDefaultFrame — no-op при
   frameAuto=false) переставала бы давать вертикальный двойник ЦВЕТА НОВОЙ комнаты. Ручной выбор в поле
   «Накладка» (postFrameSelect.onchange) frameAuto по-прежнему снимает — там действительно выбор изделия. */
function toggleFrameOrientation(checked){
  /* Д2 (состязательная проверка Б8-д): клик по УЖЕ АКТИВНОЙ позиции — no-op. Иначе повторный клик по
     подсвеченной «Вертикально» на старом посте {30654, verticalLayout:true} молча конвертировал
     накладку в 30645 и выставлял standardChoice="DE" — изменение состава и цены размещённого поста на
     контроле, который выглядит «уже выбран». Реальное переключение (checked ≠ текущий флаг) идёт
     ниже как прежде; no-op не трогает ни накладку, ни standardChoice, ни dirty-снимок. */
  if(checked===state.builder.verticalFrame)return;
  state.builder.verticalFrame=checked;
  const cur=frameProduct($("postFrameSelect").value);
  /* Б8-д ч.3 (ответ заказчика — вариант «а», владелец 13.11): при ВКЛЮЧЕНИИ отметки правило «добыть
     вертикальную накладку» живёт в ЕДИНОМ чистом месте — EPPostStandard.frameForVerticalOn: сначала
     пара ориентации (30643→30645), при её отсутствии у итальянской накладки — смена стандарта
     (30654.*→30645.* + standardChoice="DE": пост переходит на немецкий стандарт, с двумя коробками и
     двумя суппортами; состав/цена пересчитаются из новой накладки сами). Ни пары, ни DE-двойника
     (Reflex, 7М 30657, не-LINEA) → null → прежнее поведение: отметка просто хранится, накладку и
     стандарт не трогаем. СНЯТИЕ отметки — прежний путь pairOf (30645→30643), обратно на 30654
     сознательно НЕ возвращаем. frameAuto по-прежнему НЕ трогаем (владелец 09.11, см. выше). */
  let target;
  if(checked&&typeof EPPostStandard!=="undefined"&&EPPostStandard){
    const sw=EPPostStandard.frameForVerticalOn(cur,byKind("frame"));
    /* Блок 4.2 (находка #4): если смена IT→DE двойника (напр. 30654→30645) не вмещает
       текущие механизмы (напр. [3М, 1М] не лезет в DE 2+2), НЕ переводим standardChoice
       на DE и НЕ подменяем накладку — оставляем cur со свободным флагом verticalFrame=true. */
    const frameSpanOf=typeof spanForFrame==="function"?spanForFrame:(()=>mechanismSpan);
    const slotsFitSw=!sw||!sw.frame||!(state.builder.slots&&state.builder.slots.length)
      ||(typeof EPFrameMatch!=="undefined"&&EPFrameMatch
        ?EPFrameMatch.frameFitsMechs(sw.frame,state.builder.slots,{product,seriesOf:productSeries,mechanismSpan,spanForFrame:frameSpanOf}).fits
        :EPPosts.distributePosts(EPBuilderSlots.toPost(state.builder.slots).mechanismIds,sw.frame,{product,mechanismSpan:frameSpanOf(sw.frame)}).valid);
    if(sw&&slotsFitSw){
      target=sw.frame;
      if(sw.standardChoice)state.builder.standardChoice=sw.standardChoice;
    }else{
      target=sw&&!slotsFitSw?cur:EPFrameOrientation.oriented(cur,byKind("frame"),true);
    }
  }else{
    target=EPFrameOrientation.oriented(cur,byKind("frame"),checked);
  }
  if(target&&cur&&Number(target.id)!==Number(cur.id)){
    $("postFrameSelect").dataset.preferredFrameId=String(target.id);
  }
  renderBuilder();
}
/* Текст «почему позиция стандарта недоступна» (Б8-д). BOTH — обе позиции недоступны (годна обоим); иначе
   у текущего IT/DE нет двойника противоположного стандарта в этой отделке. Родительный падеж «итальянской/
   немецкой» отличается от именительного standardLabel («итальянский/немецкий») — поэтому отдельная мини-
   карта форм; это ЕДИНСТВЕННОЕ место фразы, число модулей — moduleWord (§7.1). Накладки нет → пусто. */
/* Отдельная мини-карта: STANDARD_GENITIVE из ctx (app.js) — родительный к слову «стандарт»
   («итальянского»); здесь нужна форма к слову «накладка» («итальянской»), и имя у ctx-поля уже занято
   (деструктуризация в attach выше) — поэтому своя константа с другим именем. */
const STANDARD_GENITIVE_FRAME={IT:"итальянской",DE:"немецкой"};
function standardUnavailableText(frame,standard,cur){
  if(!frame)return"";
  if(cur==="BOTH")return"Накладка подходит для обоих стандартов.";
  return `В этой отделке нет ${STANDARD_GENITIVE_FRAME[standard]||standardLabel(standard)} накладки на ${moduleWord(frameSlotCount(frame))}.`;
}
/* Переключатели расположения И монтажного стандарта (Б8-д). Орган показа состояния — ЕДИНАЯ точка:
   расположение берём из state.builder.verticalFrame (его уже привёл к ориентации накладки
   renderFrameOrientation выше в renderBuilder), стандарт и доступность позиций — из чистой EPPostStandard.
   Вызывается из renderBuilderComposition (как wall-type/подсветка), поэтому document здесь уместен. */
function renderPostStandard(frame,frames){
  if(typeof EPPostStandard==="undefined")return;
  const vertical=!!state.builder.verticalFrame;
  document.querySelectorAll("#postOrientMode .wall-type-option").forEach(b=>{
    const on=(b.dataset.orient==="vertical")===vertical;   /* обе позиции всегда доступны: свободный флаг у накладки без пары */
    b.classList.toggle("active",on);
    b.setAttribute("aria-checked",on?"true":"false");
  });
  const cur=EPPostStandard.currentStandard(frame,frames);
  /* Блок 4.2 (находки #2 и #3): в режиме «Сначала механизмы» без выбранной рамки (0 слотов,
     5М или [3М, 1М] в DE) НЕ сбрасываем standardChoice — иначе проход через 5М теряет ручной
     стандарт, а кнопки IT/DE обязаны оставаться доступными, если в соответствующем стандарте
     комнаты есть совместимые рамки (так на [3М, 1М] в DE можно нажать «Итальянский»). */
  if(state.builder.buildMode==="mechs"&&!frame){
    const roomCrit=typeof builderFilterRoom==="function"&&typeof roomCatalogFilter==="function"?roomCatalogFilter(builderFilterRoom()):{};
    const activeStd=state.builder.standardChoice||(roomCrit.standard||null);
    const frameSpanOf=typeof spanForFrame==="function"?spanForFrame:(()=>mechanismSpan);
    const matchDeps={product,seriesOf:productSeries,mechanismSpan,spanForFrame:frameSpanOf,frameSlotCount};
    let reason="";
    document.querySelectorAll("#postStandardMode .wall-type-option").forEach(b=>{
      const std=b.dataset.standard;
      const active=std===activeStd;
      const stdPool=EPCatalog.productsForRoom(frames,EPPostStandard.criteriaForChoice(roomCrit,std));
      const reachable=stdPool.length>0&&(!(state.builder.slots&&state.builder.slots.length)
        ||typeof EPFrameMatch==="undefined"||!EPFrameMatch
        ||EPFrameMatch.matchingFrames(stdPool,state.builder.slots,matchDeps).compatibleFrames.length>0);
      b.classList.toggle("active",active);
      b.setAttribute("aria-checked",active?"true":"false");
      b.disabled=!reachable;
      if(!reachable&&!reason)reason=`В этой отделке нет ${STANDARD_GENITIVE_FRAME[std]||std} накладок для выбранных механизмов.`;
    });
    const hint=$("postStandardHint");
    if(hint)hint.textContent=reason;
    return;
  }
  /* Связь в обе стороны, как у расположения: если человек УЖЕ в режиме выбранного стандарта
     (standardChoice задан) и выбрал накладку руками — переключатель следует её стандарту, и пул
     остаётся согласован с ней. Пока не нажимал (null) — НЕ трогаем: старый пост поля не получает.
     Д1 (состязательная проверка): накладка БЕЗ стандарта IT/DE (универсальная BOTH, напр. Plana
     09661.01, или стандарт не определён) — выбор стандарта ей не нужен, черновик СБРАСЫВАЕМ в null.
     В режиме «Сначала механизмы» на универсальной BOTH-накладке (напр. 2М Linea 30652.*) ручной
     standardChoice сохраняем, чтобы проход 2М → 4М не терял выбранный стандарт. */
  if(cur==="IT"||cur==="DE"){
    if(state.builder.standardChoice!=null)state.builder.standardChoice=cur;
  }else if(state.builder.buildMode!=="mechs"){
    state.builder.standardChoice=null;
  }
  let reason="";
  document.querySelectorAll("#postStandardMode .wall-type-option").forEach(b=>{
    const std=b.dataset.standard;
    const active=std===cur;
    const reachable=active||!!EPPostStandard.frameForStandard(frame,std,frames,vertical);
    b.classList.toggle("active",active);
    b.setAttribute("aria-checked",active?"true":"false");
    b.disabled=!reachable;
    if(!reachable&&!reason)reason=standardUnavailableText(frame,std,cur);
  });
  const hint=$("postStandardHint");
  if(hint)hint.textContent=reason;
}
/* Нажатие на позицию монтажного стандарта (Б8-д). Переписываем frameId на двойник нужного стандарта той
   же отделки с текущим расположением (EPPostStandard.frameForStandard — одно правило двойника, §7.1).
   Явный выбор стандарта = ручной выбор накладки → снимаем frameAuto (как postFrameSelect.onchange), иначе
   смена комнаты/числа модулей пере-подобрала бы накладку по стандарту КОМНАТЫ и затёрла выбор. standardChoice
   запоминаем в черновике — он задаёт пул окна и при сохранении уедет полем поста. Недоступная позиция
   (двойника нет) → target null, ничего не меняем. */
function toggleStandard(std){
  if(std!=="IT"&&std!=="DE")return;
  const cur=frameProduct($("postFrameSelect").value);
  /* Блок 4.2 (находка #3): в режиме «Сначала механизмы» при отсутствии текущей рамки (0 слотов,
     5М или [3М, 1М] в DE) переключатель стандарта меняет standardChoice для пула комнаты и
     перезапускает подбор (на [3М, 1М] переход DE→IT сразу подберёт IT 4М рамку). */
  if(!cur&&state.builder.buildMode==="mechs"&&typeof EPPostStandard!=="undefined"&&EPPostStandard){
    const roomCrit=typeof builderFilterRoom==="function"&&typeof roomCatalogFilter==="function"?roomCatalogFilter(builderFilterRoom()):{};
    const stdPool=EPCatalog.productsForRoom(byKind("frame"),EPPostStandard.criteriaForChoice(roomCrit,std));
    if(!stdPool.length)return;
    state.builder.standardChoice=std;
    state.builder.frameAuto=false;
    $("postFrameSelect").dataset.preferredFrameId="";
    renderBuilder();
    return;
  }
  const target=EPPostStandard.frameForStandard(cur,std,byKind("frame"),!!state.builder.verticalFrame);
  if(!target)return;
  state.builder.standardChoice=std;
  state.builder.frameAuto=false;
  if(cur&&Number(target.id)!==Number(cur.id))$("postFrameSelect").dataset.preferredFrameId=String(target.id);
  renderBuilder();
}
/* Селектор «Количество модулей рамки» — НЕ константа в разметке, а производная модульностей
   накладок (EPCatalog.frameSlotOptions). ⚠️ СЧИТАЕМ ОТ ТОГО ЖЕ ПУЛА, ЧТО renderBuilder ФИЛЬТРУЕТ
   (collectionFramePool), а не от всего каталога: коллекция комнаты (E13) сужает список накладок
   первым шагом, и селектор обязан предлагать только те модульности, что в этом пуле реально есть.
   Иначе (баг E13) селектор строился от полного каталога и предлагал модульность, которой у
   коллекции нет; выбор такой модульности давал пустой matchingFrames, renderBuilder проваливался
   в фолбэк `matchingFrames.length?…:poolFrames` и показывал ВЕСЬ пул коллекции под видом фильтра
   (Eikon Tactil, «8 модулей» → 33 накладки на 2/3/4). Пул зависит от editingPlacedId → комнаты
   поста; на init и для нового поста/шаблона комнаты нет → пул = весь каталог (совместимо со старым
   проектом без коллекции). extra — фактическая ёмкость открываемого поста: её добавляем отдельным
   вариантом, чтобы сохранённый пост с исчезнувшей у коллекции модульностью не показал чужое
   значение (см. openPostBuilder и frameSlotOptions). */
function renderPostSlotCountSelect(extra){
  const sel=$("postSlotCount");
  if(!sel)return;
  sel.innerHTML=frameSlotOptions(collectionFramePool(byKind("frame")),extra)
    .map(n=>`<option value="${n}">${n}</option>`).join("");
}

/* Блок 4.2: порядок сборки поста («От рамки» по умолчанию / «Сначала механизмы»).
   Синхронизирует кнопки #postBuildMode, блокировку #postSlotCount и видимость #builderFrameMatchBox. */
function renderBuildMode(){
  const mode=state.builder.buildMode==="mechs"&&typeof EPFrameMatch!=="undefined"&&EPFrameMatch?"mechs":"frame";
  if(typeof document!=="undefined"&&typeof document.querySelectorAll==="function"){
    document.querySelectorAll("#postBuildMode .wall-type-option").forEach(b=>{
      const on=b.dataset.buildMode===mode;
      b.classList.toggle("active",on);
      b.setAttribute("aria-checked",on?"true":"false");
    });
  }
  const sc=$("postSlotCount");
  if(sc)sc.disabled=mode==="mechs";
  const box=$("builderFrameMatchBox");
  if(box)box.hidden=mode!=="mechs";
}
/* До limit быстрых вариантов точных рамок: выбранная рамка всегда на виду первой,
   дальше сначала обычные рамки (без спец-principle), затем остальные. */
function matchChipFrames(exact,selectedFrame,limit=8){
  const list=Array.isArray(exact)?exact:[];
  if(!list.length)return [];
  const ord=list.filter(ordinaryFrame);
  const rest=list.filter(f=>!ordinaryFrame(f));
  const ordered=ord.concat(rest);
  const out=[];
  const pushUnique=f=>{if(f&&!out.some(x=>Number(x.id)===Number(f.id)))out.push(f)};
  if(selectedFrame&&list.some(f=>Number(f.id)===Number(selectedFrame.id)))pushUnique(selectedFrame);
  for(const f of ordered){if(out.length>=limit)break;pushUnique(f)}
  return out;
}
/* Отрисовка компактного блока #builderFrameMatchBox в режиме «Сначала механизмы»:
   статус подбора и до 8 быстрых чипсов точных рамок (или честная подсказка при пустом подборе). */
function renderFrameMatchBox(hint,exact,selectedFrame){
  const box=$("builderFrameMatchBox");
  if(!box)return;
  box.hidden=false;
  box.classList.toggle("is-warn",hint.kind==="no-exact");
  box.classList.toggle("is-error",hint.kind==="pool-empty");
  const chips=matchChipFrames(exact,selectedFrame,8);
  const chipsHtml=chips.length
    ? `<div class="frame-match-chips">${chips.map(f=>{
        const active=selectedFrame&&Number(f.id)===Number(selectedFrame.id);
        const label=f.frameColor||f.name||"";
        return `<button type="button" class="frame-match-chip${active?" active":""}" data-match-frame="${f.id}" title="${esc(f.name||"")}">`
          +`<span class="frame-match-chip-code">${esc(f.code||"—")}</span>`
          +`<span class="frame-match-chip-label">${esc(label)}</span>`
          +`<span class="frame-match-chip-price">${productMoney(f)}</span></button>`;
      }).join("")}</div>`
      +(exact.length>chips.length?`<div class="frame-match-more">Показаны ${chips.length} из ${exact.length} — все варианты в списке «Накладка» ниже.</div>`:"")
    : "";
  box.innerHTML=`<div class="frame-match-status"><strong>${esc(hint.title||"")}</strong><span>${esc(hint.text||"")}</span></div>${chipsHtml}`;
  box.querySelectorAll("[data-match-frame]").forEach(btn=>btn.onclick=()=>{
    state.builder.frameAuto=false;
    $("postFrameSelect").dataset.preferredFrameId=String(btn.dataset.matchFrame);
    renderBuilder();
  });
}
/* Переключение режима сборки «От рамки» ↔ «Сначала механизмы». Запоминает выбор в EPPrefs,
   сохраняет набранные слоты без сброса. При переходе «От рамки» → «Сначала механизмы» помнит
   исходную накладку (prevFrameId / prevFrameRawId), чтобы возврат в «От рамки» не терял
   накладку чужой серии, снятую/пропавшую накладку и группы света. Если при возврате в «От рамки»
   ни одна рамка комнаты не вмещает текущие слоты — просит подтверждение перед переключением. */
function setBuildMode(nextMode){
  const mode=nextMode==="mechs"&&typeof EPFrameMatch!=="undefined"&&EPFrameMatch?"mechs":"frame";
  const prev=state.builder.buildMode==="mechs"?"mechs":"frame";
  if(mode===prev)return;
  const frameSelect=$("postFrameSelect");
  const rawFrameVal=String(frameSelect.value||"");
  const cur=frameProduct(rawFrameVal);
  if(mode==="mechs"){
    const curInfo=EPPosts.frameAvailability(rawFrameVal,cur);
    state.builder.prevFrameId=cur?Number(cur.id):null;
    state.builder.prevFrameRawId=curInfo.missing?rawFrameVal:null;
    state.builder.prevFrameSlotsSig=EPBuilderSlots.signature(state.builder.slots);
    if(typeof EPPrefs!=="undefined"&&EPPrefs&&typeof EPPrefs.set==="function")EPPrefs.set("builderMode",mode);
    state.builder.buildMode=mode;
    if(cur)frameSelect.dataset.preferredFrameId=String(cur.id);
    else frameSelect.dataset.preferredFrameId="";
    renderBuilder();
    return;
  }
  /* Переход «Сначала механизмы» → «От рамки»: сначала проверяем, можно ли удержать текущую
     накладку или исходную (prevFrameId / prevFrameRawId), либо подобрать совместимую рамку
     с реальной укладкой (fits). Если ни одна рамка не вмещает слоты — спрашиваем подтверждение. */
  const frameSpanOf=typeof spanForFrame==="function"?spanForFrame:(()=>mechanismSpan);
  const fitDeps={product,seriesOf:productSeries,mechanismSpan,spanForFrame:frameSpanOf,frameSlotCount};
  const fitsCurrentSlots=f=>!!f&&(!state.builder.slots.length
    ||typeof EPFrameMatch==="undefined"||!EPFrameMatch
    ||EPFrameMatch.frameFitsMechs(f,state.builder.slots,fitDeps).fits);

  let target=null,restoreRawMissing=null;
  if(cur&&fitsCurrentSlots(cur)){
    target=cur;
  }else if(state.builder.prevFrameRawId&&EPBuilderSlots.signature(state.builder.slots)===state.builder.prevFrameSlotsSig){
    restoreRawMissing=state.builder.prevFrameRawId;
  }else if(state.builder.prevFrameId!=null){
    const prevFrame=frameProduct(state.builder.prevFrameId);
    if(prevFrame&&fitsCurrentSlots(prevFrame))target=prevFrame;
  }

  if(!target&&!restoreRawMissing){
    const pool=collectionFramePool(byKind("frame"));
    if(state.builder.slots.length&&typeof EPFrameMatch!=="undefined"&&EPFrameMatch){
      const match=EPFrameMatch.matchingFrames(pool,state.builder.slots,fitDeps);
      const fitting=match.compatibleFrames.filter(f=>(frameSlotCount(f)||0)>=match.occupied&&EPFrameMatch.frameFitsMechs(f,state.builder.slots,fitDeps).fits);
      const ord=fitting.filter(ordinaryFrame);
      const base=ord.length?ord:fitting;
      base.sort((a,b)=>(frameSlotCount(a)||99)-(frameSlotCount(b)||99));
      target=base[0]||null;
      if(!target){
        const ok=typeof confirm==="function"
          ?confirm("В режиме «От рамки» часть механизмов не подходит к рамкам выбранной комнаты и будет удалена. Переключить?")
          :true;
        if(!ok)return;
        target=defaultFrameForRoom(builderFilterRoom());
      }
    }else{
      target=defaultFrameForRoom(builderFilterRoom());
    }
    if(target&&typeof EPFrameOrientation!=="undefined"&&EPFrameOrientation){
      target=EPFrameOrientation.oriented(target,byKind("frame"),!!state.builder.verticalFrame)||target;
    }
  }

  if(typeof EPPrefs!=="undefined"&&EPPrefs&&typeof EPPrefs.set==="function")EPPrefs.set("builderMode",mode);
  state.builder.buildMode=mode;
  if(restoreRawMissing){
    frameSelect.dataset.preferredFrameId=String(restoreRawMissing);
  }else{
    const cap=target?(frameSlotCount(target)||3):3;
    renderPostSlotCountSelect(cap);
    $("postSlotCount").value=String(cap);
    if(target&&!cur&&Number(target.id)!==Number(state.builder.prevFrameId))syncAutoPostName(cap);
    frameSelect.dataset.preferredFrameId=String(target?target.id:"");
  }
  renderBuilder();
}

/* «Обычная» накладка — без специального принципа сборки (principle в catalog-vimar-attrs.js):
   переходные «на N модулей центрально/по бокам для коробки на M» и защитные крышки IP несут
   непустой principle (1M_CENTRAL, 2M_CENTRAL, 1M_CENTRAL_3, 2_OFFSET, «NO_SUPPORT, AQUAPLATE»),
   у рядовой накладки поле пусто. По умолчанию НОВОМУ посту такие изделия не навязываем — человек
   выберет их из списка сам; признак берём ИЗ ДАННЫХ каталога (principle), а не из названия. */
function ordinaryFrame(frame){return !!frame&&!frame.principle;}
/* Ближайшая к 3 модулям накладка списка: историческое умолчание нового поста — 3-модульная; нет
   её в пуле — берём НАИБЛИЖАЙШУЮ по числу модулей (а не первую в каталоге, п.4). Равная близость →
   меньшая модульность (детерминированно). Накладки без известной модульности — в конец. */
function nearestToThreeFrame(list){
  const withCount=list.filter(frame=>frameSlotCount(frame)!=null);
  if(!withCount.length)return list[0]||null;
  return withCount.slice().sort((a,b)=>
    Math.abs(frameSlotCount(a)-3)-Math.abs(frameSlotCount(b)-3)||frameSlotCount(a)-frameSlotCount(b))[0];
}
/* Накладка по умолчанию ИЗ ГОТОВОГО ПУЛА: обычные (ordinaryFrame) предпочитаем спец-изделиям, и
   лишь если обычных в пуле нет — берём любую. count задан (человек выбрал число модулей в
   селекторе) → ровно эта модульность; не задан (открытие/смена комнаты) → ближайшая к 3. */
function pickDefaultFrame(pool,count){
  const ordinary=pool.filter(ordinaryFrame);
  const base=ordinary.length?ordinary:pool;
  if(count!=null)return base.find(frame=>frameSlotCount(frame)===count)||pool.find(frame=>frameSlotCount(frame)===count)||null;
  return nearestToThreeFrame(base);
}
/* Признаки текущей накладки, которые пере-подбор нетронутого поста сохраняет при смене числа
   модулей: серия, цвет и монтажный стандарт (только IT/DE — «универсальную» BOTH отбор не сужает).
   При смене комнаты цвет задаёт НОВАЯ комната: preserveColor=false оставляет серию и стандарт,
   чтобы комната «только цвет» не подменила LINEA на первую белую Neve Up (Б8-е).
   productsForRoom по стандарту "IT"/"DE" пропускает и BOTH-накладки, поэтому доужение по стандарту
   образца не теряет универсальные. */
function ownFrameCriteria(frame,preserveColor=true){
  return {
    collection:productSeries(frame)[0],
    frameColor:preserveColor?frame.frameColor||null:null,
    standard:frame.standard==="IT"||frame.standard==="DE"?frame.standard:null
  };
}
/* Накладка по умолчанию НОВОГО поста — ИЗ ПУЛА ЕГО КОМНАТЫ (тот же EPCatalog.productsForRoom +
   roomCatalogFilter, что сужает список накладок в конструкторе; §7.1 — второй копии правил нет).
   count задан — ровно эта модульность, иначе ближайшая к 3 (pickDefaultFrame). sample — текущая
   накладка: при смене ЧИСЛА МОДУЛЕЙ у нетронутого поста сохраняем её серию/цвет/стандарт
   (preferOwnFrame), чтобы 3→4 у белой итальянской Neve Up дало 09674.01 (IT), а не 09664.01 (DE).
   Открытие образца не передаёт. Смена комнаты у вертикального поста передаёт образец без старого
   цвета: сохраняются серия/стандарт и модульность, а цвет берётся из нового пула. Комнаты нет →
   roomCatalogFilter(null) даёт пустой критерий → пул = весь каталог → прежнее умолчание. Пул ПУСТ
   (сочетания стандарт/серия/цвет в каталоге нет) → null: чужую накладку НЕ подставляем — пост
   откроется без накладки (frameUnset), renderBuilder объяснит словами, чего не хватает. */
function defaultFrameForRoom(room,count,sample,preserveSampleColor=true){
  const pool=EPCatalog.productsForRoom(byKind("frame"),roomCatalogFilter(room));
  const pick=p=>pickDefaultFrame(p,count);
  return sample?preferOwnFrame(pool,ownFrameCriteria(sample,preserveSampleColor),pick):pick(pool);
}
/* Проставить НОВОМУ посту накладку по умолчанию из пула ЕГО комнаты — ЕДИНАЯ точка для мест, где новый
   пост получает накладку, не спросив комнату: смена «Комнаты поста» и смена числа модулей (открытие
   нового поста зовёт defaultFrameForRoom напрямую — ему нужен объект накладки для ёмкости/имени). §7.1 —
   чтобы у правила не было краёв. Работает ТОЛЬКО пока накладка АВТОМАТИЧЕСКАЯ (state.builder.frameAuto):
   первое действие человека (ручной выбор накладки любым путём — поле, «переключить» в пустом поиске; ИЛИ
   добавление механизма в рамку) снимает флаг навсегда для этого открытия, и дальше конструктор ведёт
   себя как раньше. Пост на плане и шаблон сюда не заходят — у них frameAuto=false, своя накладка. sample
   — текущая накладка для сохранения её серии/цвета/стандарта при смене числа модулей (см.
   defaultFrameForRoom); при смене комнаты у вертикального поста сохраняем серию и стандарт
   образца, но берём цвет новой комнаты (Б8-б/е). Накладку отдаём renderBuilder через
   dataset.preferredFrameId (он главнее остатка value), поэтому саму отрисовку не трогаем. Возвращает
   выбранную накладку или null (пустой пул) — вызывающему для пересчёта ёмкости. */
function applyAutoDefaultFrame(count,sample,preserveSampleColor=true){
  if(!state.builder.frameAuto)return null;
  const frame=defaultFrameForRoom(builderFilterRoom(),count,sample,preserveSampleColor);
  /* Б8: пост с отметкой «Расположить вертикально» получает ВЕРТИКАЛЬНЫЙ двойник подобранной накладки —
     то же единственное правило ориентации EPFrameOrientation.oriented; двойника нет → та же накладка.
     typeof-страховка, как у spanForFrame: стенд без модуля ориентации сохраняет прежнее поведение. */
  const target=frame&&typeof EPFrameOrientation!=="undefined"
    ?(EPFrameOrientation.oriented(frame,byKind("frame"),!!state.builder.verticalFrame)||frame):frame;
  $("postFrameSelect").dataset.preferredFrameId=String(target?target.id:"");
  return target;
}
/* Признак «имя поста человек не менял» (то же автоимя, что ставит defaultPostName) — ОДНА точка
   правила (§7.1), чтобы синхронизация имени при открытии, смене комнаты и смене числа модулей не
   разошлась копиями регэкспа. */
function isAutoPostName(name){return /^Пост (?:на )?\d+ (?:мест|место|места|модул)/i.test(String(name==null?"":name).trim());}
/* Автоимя поста следует за модульностью выбранной накладки: если человек имя не менял, переписываем
   его под mods. Ручное имя не трогаем. */
function syncAutoPostName(mods){
  if(isAutoPostName($("postName").value))$("postName").value=defaultPostName(mods);
}
/* Комната НОВОГО поста — ЕДИНАЯ точка правила (§7.1): и накладка по умолчанию (defaultFrameForRoom),
   и селектор «Комната поста» (state.builder.roomId → от него модульности и фильтр механизмов) берут
   её ОТСЮДА. Двух копий «первой комнаты» в openPostBuilder больше нет: разойдись они — накладка была
   бы одной комнаты, а отбор и модульности другой.
   ПРАВИЛО (владелец 24.10, вариант 1): выделена комната на плане (state.selected.kind==="room" —
   «выбрал помещение, собираю для него пост», порядок работ владельца) → собираем для НЕЁ. Выделено
   иное (стена, пост, линия) или ничего, либо комнату успели удалить из-под устаревшего выделения →
   первая комната проекта, как было. Комнат в проекте нет → null (отбор не сужаем, прежнее поведение). */
function newPostRoom(){
  const sel=state.selected;
  if(sel&&sel.kind==="room"){
    const r=state.rooms.find(x=>x.id===sel.id);
    if(r)return r;
  }
  return state.rooms[0]||null;
}
function openPostBuilder({templateId=null,placedId=null}={}){
  /* ВЗВЕДЁННОЕ «Разместить» СНИМАЕМ. Человек нажал «Разместить» у шаблона, передумал и пошёл
     редактировать — двойным кликом по посту на плане, кнопкой «✎» у шаблона или «Новый пост».
     Режим размещения переживал открытие окна, и первый же клик по плану после закрытия
     конструктора ставил объект, которого никто уже не ждал. Снимаем здесь, в ЕДИНОЙ точке
     входа в конструктор, а не в обработчике двойного клика: тот же капкан был у всех трёх
     путей открытия. */
  if(state.pending){state.pending=null;canvas.classList.remove("placing");updateStatus()}
  state.builder.editingTemplateId=templateId;state.builder.editingPlacedId=placedId;
  /* «Накладка автоматическая» — только у НОВОГО поста (ни placedId, ни templateId): её выбрал за человека
     defaultFrameForRoom из пула комнаты, и смена комнаты/числа модулей вправе её пере-подобрать. У поста
     на плане и шаблона накладка своя (frameAuto=false) — applyAutoDefaultFrame их не трогает. */
  state.builder.frameAuto=!placedId&&!templateId;
  /* Блок 4.2: существующий пост/шаблон открывается в «От рамки» (переключить можно вручную);
     новый пост берёт запомненный в EPPrefs режим builderMode (по умолчанию «От рамки»). */
  const canMechsMode=typeof EPFrameMatch!=="undefined"&&!!EPFrameMatch;
  const savedBuildMode=canMechsMode&&typeof EPPrefs!=="undefined"&&EPPrefs&&typeof EPPrefs.get==="function"
    ?EPPrefs.get("builderMode","frame"):"frame";
  state.builder.buildMode=(!placedId&&!templateId&&savedBuildMode==="mechs")?"mechs":"frame";
  state.builder.prevFrameId=null;state.builder.prevFrameRawId=null;state.builder.prevFrameSlotsSig=null;
  /* Каждое открытие начинается с чистого выбора: цель «добавить», пустой поиск и ВСЕ разделы
     каталога свёрнуты — «разделы могут быть изначально не раскрыты» (заказчик, 24.08). */
  state.builder.target={mode:"add"};state.builder.query="";state.builder.openSections=new Set();
  let src;
  if(placedId){src=state.posts.find(x=>x.id===placedId);$("postModalTitle").textContent="Редактирование поста на плане"}
  else if(templateId){src=state.templates.find(x=>x.id===templateId);$("postModalTitle").textContent="Редактирование шаблона поста"}
  else{
    /* НОВЫЙ ПОСТ: накладку по умолчанию берём ИЗ ПУЛА КОМНАТЫ, в которой его открыли (defaultFrameForRoom),
       а НЕ из начала всего каталога. Комната нового поста — newPostRoom() (та же, что назначается
       state.builder.roomId ниже, одной функцией — «выбираем комнату, для которой собираем пост»): выделена
       комната на плане → она, иначе первая комната проекта. Пул под комнату пуст → накладки нет (frameId
       null): пост откроется с честным объяснением, чем сузили, вместо чужой белой Neve Up (09673.01) из
       начала каталога. Комнат в проекте нет → пул = весь каталог → прежний дефолт. */
    const defaultFrame=defaultFrameForRoom(newPostRoom());
    /* Имя и число модулей нового поста — ПО ВЫБРАННОЙ НАКЛАДКЕ, а не жёстко 3 (п.1): в немецкой
       комнате дефолт 2-модульный, имя «Пост на 3 модуля» разошлось бы с накладкой. Пул пуст
       (накладки нет) → 3 как прежнее умолчание имени; накладки всё равно нет (frameUnset). */
    const defaultMods=defaultFrame?frameSlotCount(defaultFrame):3;
    src={name:defaultPostName(defaultMods),frameId:state.builder.buildMode==="mechs"?null:(defaultFrame?defaultFrame.id:null),mechanismIds:[]};
    $("postModalTitle").textContent="Новый электрический пост";
  }
  const sourceMechanismIds=Array.isArray(src.mechanismIds)?src.mechanismIds:[];
  const capacity=frameSlotCount(frameProduct(src.frameId))||Math.max(1,Math.min(21,mechanismModulesTotal(sourceMechanismIds)||3));
  /* ⚠️ КОМНАТА ИЗВЕСТНА ДО СБОРКИ СЕЛЕКТОРА (ОТДЕЛКА-ПОРЯДОК, п.3; п.1). Три случая:
     • пост на плане (placedId) — своя комната (roomId поста);
     • ШАБЛОН (templateId) — первая комната проекта, КАК БЫЛО: редактирование шаблона не меняется
       (владелец 24.10), выделение на плане на него не влияет;
     • НОВЫЙ пост — newPostRoom() (выделенная на плане комната, иначе первая) — ТА ЖЕ, из которой взята
       накладка по умолчанию выше, чтобы отбор, модульности и накладка не разошлись.
     Человек меняет комнату селектором «Комната». Комнат нет → null: отбор не сужаем, поведение прежнее.
     roomId задаём ДО renderPostSlotCountSelect — тот строит модульности из пула ИМЕННО этой комнаты
     (collectionFramePool→builderFilterRoom→roomId); иначе в немецкой комнате предложил бы 3/7/14/21,
     которых в её пуле нет. */
  state.builder.roomId=placedId?(src.roomId??null)
    :templateId?(state.rooms[0]?state.rooms[0].id:null)
    :(newPostRoom()?.id??null);
  /* Вариант отделки окна (К8а): новый пост → 0; существующий/шаблон → первый вариант, которому годится
     накладка (EPRoomVariantsUi.builderInitialIndex), иначе 0; в проект НЕ пишется. ДО модульностей. */
  /* Б8-д: начальный вариант отделки существующего поста выбираем ПО ВЫБРАННОМУ руками стандарту поста
     (src.standardChoice — state.builder.standardChoice ещё не присвоен, он читается ниже) — тем же
     criteriaForChoice, что builderVariantSwitch/пул окна/подмена при размещении (§7.1). Пост без стандарта
     (src.standardChoice пуст) → критерий комнаты как прежде, начальный вариант байт-в-байт. */
  state.builder.variantIndex=EPRoomVariantsUi.builderInitialIndex(state.rooms.find(r=>r.id===state.builder.roomId),frameProduct(src.frameId),!!(placedId||templateId),(v,f)=>EPPostVariant.placementFits(f,(typeof EPPostStandard!=="undefined"&&EPPostStandard)?EPPostStandard.criteriaForChoice(roomCatalogFilter(v),src.standardChoice):roomCatalogFilter(v)));
  /* Наполняем селектор ДО присвоения value: варианты — модульности каталога плюс фактическая
     ёмкость этого поста. Иначе пост с исчезнувшей модульностью не нашёл бы своей опции и
     показал бы чужое значение (см. frameSlotOptions). Многорядные 14/21 теперь входят в
     обычный каталог модульностей через frameSlotCount. */
  renderPostSlotCountSelect(capacity);
  $("postName").value=src.name;$("postSlotCount").value=String(capacity);
  /* Слоты несут группу света ВМЕСТЕ с механизмом (js/builderSlots.js). Пост, сохранённый до
     появления групп, просто отдаёт пустые — это и есть верное поведение: пробел «группа не
     указана» честнее молчаливой подстановки.
     У ШАБЛОНА групп нет по определению (группа — свойство поста на плане, см.
     EPPosts.placementFields): шаблон, сохранённый до этого правила, отдаёт свои группы, и мы
     их здесь снимаем — иначе они уехали бы обратно в шаблон при следующем сохранении.
     keySlotKind — миграция старых данных ПРИ ЧТЕНИИ: группа, оставшаяся на не-клавише (розетка,
     фальшблок), снимается здесь же. Раньше она переживала цикл «открыть → Сохранить» и оживала
     фантомным местом управления после перезаливки прайса — см. EPBuilderSlots.fromPost. */
  state.builder.slots=placedId?EPBuilderSlots.fromPost(src,keySlotKind):EPBuilderSlots.clearGroups(EPBuilderSlots.fromPost(src,keySlotKind));
  /* Тип стены открываемого объекта: СВОЙ, если он задан (у поста на плане ИЛИ у шаблона —
     шаблон тоже несёт свой тип стены), иначе общий дефолт «бетон» (К4б: настройки стены проекта
     больше нет). Правило то же, по которому тип стены читает подбор коробки (postWallType),
     второй копии не заводим. Новый пост своего типа стены не имеет и открывается с «бетон». */
  state.builder.wallType=EPPosts.postWallType(src,"solid");
  /* Подсветка поста — ЧЕРНОВИК окна, как тип стены: у поста своё переопределение (src.backlight,
     если это объект — та же трактовка «валидности», что у EPPosts.postBacklight), иначе null =
     «как в проекте». Копируем ОБЪЕКТ, а не ссылку: правка черновика до «Сохранить» не должна
     менять сам пост (иначе «Отмена» уже ничего не откатила бы). У шаблона/нового поста
     переопределения нет — src.backlight отсутствует → null. */
  state.builder.backlight=(src.backlight&&typeof src.backlight==="object")
    ?{enabled:!!src.backlight.enabled,color:src.backlight.color||null,voltage:src.backlight.voltage||null}
    :null;
  /* Галочка «ограничить цветом» — свойство поста, переживает сохранение. По умолчанию ВЫКЛЮЧЕНА
     (начинка любого цвета). Старый пост без поля читается как «ограничение выключено».
     ⚠️ К12 ч.3 (решение владельца 31.10): если у КОМНАТЫ задан цвет механизмов — при ОТКРЫТИИ окно
     сразу показывает только этот цвет, поэтому галочка включается (снять можно вручную). Состав уже
     собранного поста это не меняет: placed-механизмы держит keepMechs, сужается лишь каталог карточек.
     Снимок «как было» берётся ПОСЛЕ renderBuilder (ниже), поэтому ложным «есть что терять» не станет. */
  state.builder.restrictInnardsColor=!!src.restrictInnardsColor||!!((builderFilterRoom()||{}).mechColor);
  /* Отметка «Расположить вертикально» (Б8) — ЧЕРНОВИК окна, сохранённый у поста флаг. Старый пост,
     собранный вертикальной накладкой РУКАМИ до Б8, поля не несёт (→ false), но renderFrameOrientation
     ниже всё равно зажжёт отметку: у накладки с парой отметка строго следует ориентации самой
     накладки (checkboxChecked), поэтому вертикальный frameId → горящая отметка без миграции. */
  state.builder.verticalFrame=!!src.verticalLayout;
  /* Выбранный РУКАМИ монтажный стандарт (Б8-д) — ЧЕРНОВИК окна. Поле есть ТОЛЬКО если человек нажимал
     переключатель (savePostBuilder пишет его условно); у старых постов поля нет → null, и пул/поведение
     как прежде (по стандарту комнаты). Пока null — переключатель лишь ОТРАЖАЕТ стандарт накладки. */
  state.builder.standardChoice=(src.standardChoice==="IT"||src.standardChoice==="DE")?src.standardChoice:null;
  /* Решение «термодатчик: с датчиком / без датчика» (К5б) — ЧЕРНОВИК окна. У поста хранится ТОЛЬКО
     явное «off» (src.thermoSensor==="off"); отсутствие поля = «с датчиком» (расчёт добавляет сам,
     EPThermoSensor.sensorsEnabled). Шаблон/новый пост поля не несут → "on". Второй трактовки
     «валидности» нет: ровно как sensorsEnabled, гасит только строка "off". */
  state.builder.thermoSensor=src.thermoSensor==="off"?"off":"on";
  renderBuilderRoomSelect();
  $("builderRestrictColor").checked=state.builder.restrictInnardsColor;
  $("postFrameSelect").dataset.preferredFrameId=String(src.frameId??"");
  $("builderSearch").value="";
  renderLightingSchemeSelect();
  renderBuilder();$("postModal").classList.add("open");
  /* Снимок «как было при открытии» — по нему закрытие понимает, есть ли что терять (см.
     builderDirty). Берём ПОСЛЕ renderBuilder: он мог отфильтровать чужие механизмы и
     переупаковать порядок, и снимок «до» объявил бы нетронутый пост изменённым. */
  state.builder.snapshot=builderSignature();
  state.builder.escArmed=null;
  /* Фокус уводим ВНУТРЬ окна: без этого первый Tab уходит на элементы под модалкой (ловушка
     фокуса ниже держит его внутри, но начальную точку задать надо). */
  setTimeout(()=>{const el=$("builderSearch");if(el)el.focus()},0);
}

/* Контекст текущей отрисовки конструктора. Нужен обработчикам каталога: они перерисовывают
   ТОЛЬКО список карточек (renderBuilderCatalog) и не имеют права пересчитывать раскладку
   заново — иначе поиск и раскрытие раздела дёргали бы упаковку по постам. Пишется в одном
   месте, в renderBuilder. */
let builderCtx={mechs:[],addMax:0,maxPostCap:0,remaining:0,frame:null,errorHtml:""};

/* id осевых изделий-представителей текущей выдачи каталога (К14 ч.3): их карточка получает подпись
   «Осевой …». Считается в renderBuilderCatalog (зависит от поиска), читается productCardHtml — обе в
   этом модуле, поэтому держим локальной переменной, а не в builderCtx (тот пишется только renderBuilder). */
let builderAxialReps=new Set();

/* Тип стены, с которым конструктор СЕЙЧАС считает состав поста: черновик окна. Пока окно
   закрыто (черновика нет), отвечает общим дефолтом «бетон» (К4б: настройки стены проекта
   больше нет) — так вызывающему не нужно знать, открыт ли конструктор. */
const builderWallType=()=>state.builder.wallType||"solid";

/* Подпись текущего состояния конструктора: имя, накладка, тип стены и набор слотов с группами.
   Нужна ровно для одного вопроса — «есть ли что терять при закрытии» (см. builderDirty). Слоты
   кодирует чистая EPBuilderSlots.signature (JSON, а не склейка через разделитель: имя группы
   вводит человек, и запятая в нём законна).
   ТИП СТЕНЫ, ПОДСВЕТКА, РЕШЕНИЕ ПО ТЕРМОДАТЧИКУ И ГАЛОЧКА «ограничить цветом накладки» В ПОДПИСИ
   ОБЯЗАТЕЛЬНЫ: все они — черновик окна и свойство поста, и без них закрытие по Esc считало бы пост
   нетронутым и молча выбрасывало бы правку, о которой человек не предупреждён. Подсветка — объект/null,
   кодируем JSON (как слоты), а не склейкой; термодатчик — строка "on"/"off"; галочка — булев флаг.
   ВЫБРАННЫЙ МОНТАЖНЫЙ СТАНДАРТ (Б8-д, standardChoice "IT"/"DE"/null) — тоже черновик и свойство поста:
   без него смена стандарта не грязнила бы подпись, и Esc молча выбросил бы выбор. Смена накладки через
   стандарт меняет и postFrameSelect.value выше, но прямой выбор той же позиции — нет, поэтому поле отдельно. */
function builderSignature(){
  return JSON.stringify([$("postName").value,String($("postFrameSelect").value||""),
    builderWallType(),state.builder.backlight,state.builder.thermoSensor,!!state.builder.restrictInnardsColor,!!state.builder.verticalFrame,state.builder.standardChoice||null,EPBuilderSlots.signature(state.builder.slots)]);
}
const builderDirty=()=>state.builder.snapshot!=null&&builderSignature()!==state.builder.snapshot;

/* Цель «Заменить» помнится НОМЕРОМ слота, а перерисовка умеет и выкидывать слоты (чужой для
   новой накладки механизм, не влезающий в новое число модулей), и переставлять их (упаковка по
   постам накладки). Номер обязан проехать через ту же перестановку, что и слоты, иначе пометка
   молча переезжает на слот, который человек не выбирал, и следующая карточка каталога заменяет
   ЧУЖОЙ механизм (проверено: пометка с двухмодульного выключателя переехала на клавишу).
   Слота больше нет — цель честно сбрасывается в «добавить». */
function retargetBuilderSlot(tokenList){
  const target=state.builder.target;
  if(!target||target.mode!=="replace")return;
  const next=EPBuilderSlots.reindex(tokenList,target.index);
  state.builder.target=next<0?{mode:"add"}:{mode:"replace",index:next};
}

/* Пост в том виде, в каком его сейчас собирают в конструкторе. Нужен для расчёта групп света:
   роль механизма зависит от числа мест группы ПО ВСЕМУ ПРОЕКТУ, поэтому черновик обязан
   участвовать в расчёте наравне с постами плана. */
function builderPostDraft(frame){
  const fields=EPBuilderSlots.toPost(state.builder.slots);
  const placed=state.builder.editingPlacedId?state.posts.find(x=>x.id===state.builder.editingPlacedId):null;
  return {id:placed?placed.id:"builder-draft",number:placed?placed.number:"—",
    name:$("postName").value,frameId:frame&&frame.id,roomId:placed?placed.roomId:null,
    mechanismIds:fields.mechanismIds,keyGroups:fields.keyGroups,
    /* Номер проходной и ручной механизм — из ЧЕРНОВИКА окна, как keyGroups: расчёт связи и цены
       в конструкторе обязан учитывать номер/выбор, которые человек ввёл прямо сейчас. */
    keyCrossNumbers:fields.keyCrossNumbers,keyMechanisms:fields.keyMechanisms,flatHalves:fields.flatHalves,
    /* Тип стены — из ЧЕРНОВИКА окна: состав и цена в конструкторе обязаны показывать ту
       коробку, которую человек только что выбрал кнопкой, а не ту, что записана в проекте. */
    wallType:builderWallType(),
    /* Подсветка — из ЧЕРНОВИКА окна по той же причине: состав и «Стоимость поста» обязаны
       показывать LED, который человек выбрал прямо сейчас. null → поля нет → postComposition
       (через EPPosts.postBacklight) читает проектную настройку, ровно как у сохранённого поста
       без переопределения. */
    backlight:state.builder.backlight,
    verticalLayout:!!state.builder.verticalFrame,
    /* Решение по термодатчику — из ЧЕРНОВИКА окна (К5б): «Стоимость поста» и состав обязаны показать
       выбор «без датчика» сразу, а не после сохранения. Поле несёт ТОЛЬКО явное "off" (как у поста);
       "on" → поля нет → sensorsEnabled по умолчанию добавляет датчик. */
    thermoSensor:state.builder.thermoSensor==="off"?"off":undefined};
}
/* Проект глазами расчёта: посты плана + черновик — но черновик участвует ТОЛЬКО тогда, когда
   в конструкторе открыт пост, СТОЯЩИЙ НА ПЛАНЕ. Тогда он ПОДМЕНЯЕТ свой пост (фильтр по id), а
   не добавляется: иначе его клавиши посчитались бы дважды и группа из двух мест выглядела бы
   группой из четырёх.
   ⚠️ ШАБЛОН И НОВЫЙ ПОСТ В ПРОЕКТ НЕ ВХОДЯТ. Шаблон в библиотеке — заготовка, а не место на
   плане: пока окно его редактирования было открыто, черновик доклеивался к постам проекта и
   число мест каждой группы завышалось на единицу — у уже размещённого шаблона место считалось
   и от поста, и от черновика. Расчёт при этом показывал не тот механизм (два места вместо
   одного — переключатели вместо выключателя), а закрытие окна «чинило» цифры само собой, что
   выглядело случайным сбоем. Групп у шаблона теперь нет вовсе (см. renderBuilderSlots), но
   правило важнее их отсутствия: в расчёт проекта идёт то, что на плане. */
function projectPostsWithBuilder(frame){
  if(!state.builder.editingPlacedId)return state.posts;
  const draft=builderPostDraft(frame);
  return state.posts.filter(p=>p.id!==draft.id).concat([draft]);
}

/* ⚠️ ЕДИНСТВЕННЫЙ ИСТОЧНИК ЁМКОСТИ ПОСТА — НАСТОЯЩАЯ выбранная накладка (frameSlotCount), а НЕ
   значение селектора. От накладки же считаются деньги, состав и раскладка по постам — значит она
   и есть истина. Селектор «Количество модулей» только фильтрует, какие накладки предлагать.
   Фолбэк на селектор (count) — для старого поста, чья накладка не выбрана либо недоступна:
   там ёмкость несёт count, восстановленный при открытии поста (openPostBuilder). Функция ОДНА
   на всё окно: renderBuilder и pickBuilderProduct обязаны считать ёмкость ею, второго источника
   быть не должно — раньше
   pickBuilderProduct фитил состав от count, и выбор карточки при накладке 09668.01 (8М) с
   селектором «5» уничтожал три механизма (§7.1 «правило в одном месте»). */
function builderCapacity(){
  return frameSlotCount(frameProduct($("postFrameSelect").value))||Number($("postSlotCount").value);
}
/* Критерий отбора накладок под помещение РЕДАКТИРУЕМОГО поста (E13 коллекция + E14 отделка). ОДНА
   точка сбора всех критериев комнаты — и renderBuilder, и селектор модульностей, и хинт «показано
   из скольких» ходят через неё, второго правила отбора нет (§7.1). Комнату берём у поста на плане
   (editingPlacedId → roomId → комната); шаблон и НОВЫЙ пост комнаты не имеют → все критерии null →
   фильтра нет (пост «вне комнат»). Валидируем по спискам каталога: мёртвое (снятое из прайса)
   значение → null → предикат не применяется. */
/* Отделка, ПОД КОТОРУЮ конструктор сужает каталог (ОТДЕЛКА-ПОРЯДОК п.3 + ВАРИАНТ К8а). ЕДИНАЯ точка:
   отсюда отделку читают и накладки, и начинка, и умолчание, и хинты — ВАРИАНТ выбирается ровно здесь,
   один раз (§7.1). Комната — из селектора «Комната» (roomId), фолбэк на комнату поста. Берём ВЫБРАННЫЙ
   вариант (state.builder.variantIndex, зажат EPRoomVariantsUi.builderIndex); одновариантная комната →
   вариант 0 = плоские поля = прежнее поведение байт-в-байт. Комнаты нет → null (каталог не сужаем). */
function builderFilterRoom(){
  const byId=state.builder.roomId!=null?state.rooms.find(x=>x.id===state.builder.roomId):null;
  const placed=!byId&&state.builder.editingPlacedId?state.posts.find(p=>p.id===state.builder.editingPlacedId):null;
  const room=byId||(placed?state.rooms.find(r=>r.id===placed.roomId)||null:null);
  return room?EPRoomVariants.list(room)[EPRoomVariantsUi.builderIndex(room,state.builder.variantIndex)]||null:null;
}
function builderRoomFilter(){
  const base=roomCatalogFilter(builderFilterRoom());
  /* Б8-д: человек нажал переключатель стандарта (state.builder.standardChoice) → пул накладок окна
     строится по ВЫБРАННОМУ стандарту вместо стандарта комнаты; остальные критерии комнаты (коллекция,
     цвет, материал/форма) — как были. Без выбора (null) — пул прежний. BOTH в пул попадает при любом
     выборе: productsForRoom пускает «универсальную» накладку под IT и под DE. Подмену стандарта делает
     ТА ЖЕ EPPostStandard.criteriaForChoice, что и подмена накладки при размещении/копировании
     (postVariant.frameForRoomPlacement) — одно правило, у него нет краёв (§7.1). В vm-вырезке стенда
     EPPostStandard может отсутствовать → пул по комнате, как прежде (standardChoice в тех тестах не задан). */
  return (typeof EPPostStandard!=="undefined"&&EPPostStandard)?EPPostStandard.criteriaForChoice(base,state.builder.standardChoice):base;
}
/* Критерий отбора НАЧИНКИ (клавиш/розеток/механизмов) под комнату — ПРОДОЛЖЕНИЕ того же
   productsForRoom, что сужает накладки (§7.1: правило «что подходит комнате» одно). У начинки
   ДРУГОЙ набор признаков, и это видно здесь, в одной точке: сужаем по цвету ЭЛЕМЕНТА, а значением
   критерия служит цвет НАКЛАДКИ комнаты (единственный цвет, заданный помещению) — их сводит
   EPCatalog.facingColorKey внутри productsForRoom. Серию начинке уже задаёт compatibleMechanisms по
   выбранной накладке, второй серийный фильтр не заводим.
   Галочка поста (restrictInnardsColor) ВКЛЮЧАЕТ цветовое ограничение начинки — накладку она не
   трогает (её сужает builderRoomFilter отдельно). По умолчанию ВЫКЛЮЧЕНА → критерий пуст → начинка
   не сужается по цвету (новый дефолт, решение владельца 16.09). Цвет комнаты не задан → критерий тоже пуст.
   ⚠️ К12 ч.3: если у КОМНАТЫ задан ЦВЕТ МЕХАНИЗМОВ (variant.mechColor), по цвету НАКЛАДКИ начинку
   здесь НЕ сужаем (возвращаем {}) — её сузит EPMechColor.filter в renderBuilder, где бесцветные видны
   всегда (решение владельца 31.10). Прежняя семантика «в цвет накладки» (бесцветные скрыты) остаётся
   ровно для случая «цвет механизмов не задан». */
function builderInnardsFilter(){
  if(!state.builder.restrictInnardsColor)return {};
  const v=builderFilterRoom();
  if(v&&typeof v.mechColor==="string"&&v.mechColor)return {};
  const color=EPRoom.roomFrameFacing(v,"frameColor",frameFacingList("frameColor"));
  return color?{elementColor:color}:{};
}
/* Селектор «Комната поста» в конструкторе. Комнат нет → поле скрыто (пост «вне комнат», отбор не
   сужаем). Для поста на плане комната фиксирована геометрией — селектор показываем, но отключаем:
   менять её здесь нельзя, привязка к помещению правится на плане. Значения — ЧЕЛОВЕЧЕСКИЕ имена
   комнат, id в value; экранируем имя (пользовательский ввод в HTML). */
function renderBuilderRoomSelect(){
  const wrap=$("builderRoomField"),sel=$("builderRoomSelect");
  if(!wrap||!sel)return;
  if(!state.rooms.length){wrap.hidden=true;sel.innerHTML="";return}
  wrap.hidden=false;
  const placed=!!state.builder.editingPlacedId;
  sel.disabled=placed;
  const cur=state.builder.roomId;
  sel.innerHTML=state.rooms.map((r,i)=>`<option value="${esc(String(r.id))}"${String(r.id)===String(cur)?" selected":""}>${esc(r.name||("Комната "+(i+1)))}</option>`).join("");
  sel.value=cur!=null?String(cur):"";
}
/* Накладки, ПОДХОДЯЩИЕ помещению поста по его отделке (коллекция E13 + материал/форма/цвет E14) —
   ЕДИНСТВЕННАЯ точка сужения каталога под комнату (второго правила для механизмов НЕ заводим: они
   наследуют серию ВЫБРАННОЙ накладки через compatibleMechanisms, а накладка уже из нужной коллекции).
   ⚠️ ПУСТОЙ ПУЛ ВОЗВРАЩАЕМ КАК ЕСТЬ, всем каталогом больше НЕ подменяем. При одной лишь коллекции пул
   был непуст по построению (roomCollection брала имя из того же productCollections), и прежний фолбэк
   «пусто→весь каталог» не исполнялся. С отделкой (E14) сочетание материал+цвет МОЖЕТ не иметь ни
   одной накладки — это законный результат, и подмена его каталогом показала бы 1631 накладку вместо
   честного «под это сочетание накладок нет». Пустоту объясняет словами renderBuilder (E14, п.6). */
function collectionFramePool(allFrames){
  return EPCatalog.productsForRoom(allFrames,builderRoomFilter());
}
/* Отрисовка конструктора в режиме «Сначала механизмы» (Блок 4.2): слоты НЕ обрезаются по старой
   рамке, подбираются только активные рамки с точным заполнением (EPFrameMatch.matchingFrames),
   каталог механизмов остаётся открытым до максимальной ёмкости совместимых рамок комнаты. */
function renderBuilderMechsMode(allFrames,allMechanisms){
  const frameSelect=$("postFrameSelect");
  if(state.builder.standardChoice!=null&&typeof renderPostStandard==="function"){
    const pendingId="preferredFrameId" in frameSelect.dataset?frameSelect.dataset.preferredFrameId:frameSelect.value;
    const pendingFrame=pendingId?frameProduct(pendingId):null;
    if(pendingFrame)renderPostStandard(pendingFrame,allFrames);
  }
  if(typeof EPRoomVariantsUi!=="undefined"&&EPRoomVariantsUi){
    EPRoomVariantsUi.renderBuilderVariantSelect({$,room:(state.rooms||[]).find(r=>r.id===state.builder.roomId),index:state.builder.variantIndex,onChange:i=>builderVariantSwitch((state.rooms||[]).find(r=>r.id===state.builder.roomId),i,()=>{state.builder.variantIndex=i;changeBuilderRoom(state.builder.roomId)},renderBuilder),variantHasNoFrames:v=>!EPCatalog.productsForRoom(allFrames,(typeof EPPostStandard!=="undefined"&&EPPostStandard)?EPPostStandard.criteriaForChoice(roomCatalogFilter(v),state.builder.standardChoice):roomCatalogFilter(v)).length});
  }
  const poolFrames=collectionFramePool(allFrames);
  {const fh=$("builderFrameFacingHint");if(fh){const t=frameFacingHintText(allFrames);fh.textContent=t;fh.classList.toggle("is-empty",t!==""&&poolFrames.length===0);}}
  const hasExplicitFrame="preferredFrameId" in frameSelect.dataset;
  const requestedFrameId=hasExplicitFrame?frameSelect.dataset.preferredFrameId:frameSelect.value;
  delete frameSelect.dataset.preferredFrameId;
  const requestedFrame=requestedFrameId?frameProduct(requestedFrameId):null;

  const frameSpanOf=typeof spanForFrame==="function"?spanForFrame:(()=>mechanismSpan);
  const matchDeps={product,seriesOf:productSeries,mechanismSpan,spanForFrame:frameSpanOf,frameSlotCount};
  const match=EPFrameMatch.matchingFrames(poolFrames,state.builder.slots,matchDeps);
  const poolEmpty=!poolFrames.length&&allFrames.length>0;

  let selectedFrame=null,frameDiscontinued=false,frameList=match.exact;
  if(requestedFrame&&requestedFrame.active===false&&state.builder.slots.length
      &&EPFrameMatch.frameFitsMechs(requestedFrame,state.builder.slots,matchDeps).exact){
    selectedFrame=requestedFrame;
    frameDiscontinued=true;
    frameList=[requestedFrame,...match.exact.filter(f=>Number(f.id)!==Number(requestedFrame.id))];
  }else if(match.exact.length){
    const currentFrameId=requestedFrameId&&!Number.isNaN(Number(requestedFrameId))?Number(requestedFrameId):null;
    selectedFrame=EPFrameMatch.pickBestExactFrame(match.exact,{
      currentFrameId,
      preferOwnFrame:typeof preferOwnFrame==="function"?preferOwnFrame:null,
      ownCriteria:requestedFrame&&typeof ownFrameCriteria==="function"?ownFrameCriteria(requestedFrame):null,
      ordinaryFrame:typeof ordinaryFrame==="function"?ordinaryFrame:null,
      verticalFrame:!!state.builder.verticalFrame,
      oriented:typeof EPFrameOrientation!=="undefined"&&EPFrameOrientation?EPFrameOrientation.oriented:null
    });
  }

  const slotSel=$("postSlotCount");
  if(selectedFrame){
    const cap=frameSlotCount(selectedFrame)||match.occupied;
    if(typeof renderPostSlotCountSelect==="function")renderPostSlotCountSelect(cap);
    if(slotSel)slotSel.value=String(cap);
    if(typeof syncAutoPostName==="function")syncAutoPostName(cap);
  }else{
    if(typeof renderPostSlotCountSelect==="function")renderPostSlotCountSelect(match.occupied>0?match.occupied:null);
    if(slotSel&&match.occupied>0)slotSel.value=String(match.occupied);
  }
  if(slotSel)slotSel.disabled=true;

  if(selectedFrame){
    frameSelect.innerHTML=frameOptions(frameList,selectedFrame.id);
    frameSelect.value=String(selectedFrame.id);
  }else{
    const ph=poolEmpty?"Под эту комнату накладок нет"
      :(!state.builder.slots.length?"Сначала выберите механизмы справа":`Под ${moduleWord(match.occupied)} точных рамок нет`);
    frameSelect.innerHTML=`<option value="">${esc(ph)}</option>`;
    frameSelect.value="";
  }
  enhancePicker(frameSelect,{
    emptyContext:()=>"подходящих накладок под выбранные механизмы",
    resolveMissing:q=>{
      /* Блок 4.2 (находка #10): в режиме «Сначала механизмы» не предлагаем кнопку
         «Переключить на N модулей» — только честную причину, почему артикул не подходит. */
      const item=findByExactCode(byKind("frame"),q);
      if(!item)return null;
      const filter=builderRoomFilter();
      if(!EPPostVariant.placementFits(item,filter||{})){
        const labels=frameFacingSelectionLabels(filter||{});
        return{
          lead:"Артикул есть в каталоге, но не подходит этой комнате.",
          code:item.code||"без артикула",
          name:item.name||"Без названия",
          note:`коллекция ${productSeries(item).join(", ")||"—"}`,
          reason:`не подходит отбору этой комнаты${labels.length?`: ${labels.join(", ")}`:""}. Изменить отбор можно в свойствах комнаты.`
        };
      }
      const targetMods=frameSlotCount(item);
      if(!state.builder.slots.length){
        return{
          lead:"Сначала выберите механизмы справа.",
          code:item.code||"без артикула",
          name:item.name||"Без названия",
          note:targetMods?moduleWord(targetMods):"число модулей не указано",
          reason:"В режиме «Сначала механизмы» рамка подбирается после добавления механизмов."
        };
      }
      const check=EPFrameMatch.frameFitsMechs(item,state.builder.slots,matchDeps);
      if(check.exact)return null;
      const reason=!check.compatible
        ?`другая серия: накладка серии «${productSeries(item).join(", ")||"—"}» не совместима с выбранными механизмами.`
        :!check.fits
          ?`выбранные механизмы (${moduleWord(match.occupied)}) не укладываются в эту накладку по постам/импостам.`
          :`ёмкость накладки — ${targetMods?moduleWord(targetMods):"не указана"}, а набрано ${moduleWord(match.occupied)} (нужно точное заполнение).`;
      return{
        lead:"Артикул есть в каталоге, но не подходит текущему набору механизмов.",
        code:item.code||"без артикула",
        name:item.name||"Без названия",
        note:targetMods?moduleWord(targetMods):"число модулей не указано",
        reason
      };
    }
  });

  const hint=EPFrameMatch.statusHint({slots:state.builder.slots,occupied:match.occupied,exact:match.exact,availableSizes:match.availableSizes,poolEmpty,moduleWord});
  if(typeof renderFrameMatchBox==="function")renderFrameMatchBox(hint,match.exact,selectedFrame);

  const rawIds=EPBuilderSlots.toPost(state.builder.slots).mechanismIds;
  const placedDiscontinued=[...new Map(rawIds.map(id=>product(id))
    .filter(item=>item&&item.active===false&&item.kind==="mechanism")
    .map(item=>[Number(item.id),item])).values()];
  const missingMechIds=[...new Set(rawIds.map(Number).filter(id=>!product(id)))];

  const target=state.builder.target;
  const replacingSlot=target&&target.mode==="replace"?state.builder.slots[target.index]:null;
  const replaceSlotSpan=replacingSlot?(mechanismSpan(product(replacingSlot.id))||1):0;
  const replaceIndex=replacingSlot?Number(target.index):null;
  const poolRes=EPFrameMatch.catalogPoolForMechs(allMechanisms,poolFrames,state.builder.slots,Object.assign({},matchDeps,{replaceSlotSpan,replaceIndex}));
  const innardsFilter=builderInnardsFilter();
  const colorFiltered=(innardsFilter.elementColor&&typeof EPPostFinishAdapt!=="undefined"&&EPPostFinishAdapt&&typeof EPPostFinishAdapt.filterMechsByFrameColor==="function")
    ?EPPostFinishAdapt.filterMechsByFrameColor(poolRes.mechanisms,innardsFilter.elementColor)
    :EPCatalog.productsForRoom(poolRes.mechanisms,innardsFilter);
  const roomMechColor=state.builder.restrictInnardsColor?((builderFilterRoom()||{}).mechColor||null):null;
  const byMechanismColor=roomMechColor
    ?EPMechColor.filter(colorFiltered,roomMechColor,{colorOf:EPMechColor.colorOf,keyOf:EPCatalog.facingColorKey})
    :colorFiltered;
  const catalogMechs=byMechanismColor.filter(m=>m.code!=="03992"&&!EPThermoSensor.isSensorMechanism(m));
  const innardsColor=roomMechColor||(state.builder.restrictInnardsColor?EPRoom.roomFrameFacing(builderFilterRoom(),"frameColor",frameFacingList("frameColor")):null);
  {const lbl=$("builderRestrictColorLabel");if(lbl){const labelColor=(builderFilterRoom()||{}).mechColor||null;lbl.textContent=labelColor?EPMechColor.checkboxLabel(labelColor):"Только клавиши, розетки и механизмы в цвет накладки";}}

  const finishWarnPlaced=state.builder.editingPlacedId?(state.posts||[]).find(x=>x.id===state.builder.editingPlacedId):null;
  const finishWarnData=finishWarnPlaced&&finishWarnPlaced.finishWarning;
  const finishWarnHtml=finishWarnData
    ?`<div class="builder-notice builder-finish-warn" role="status"><strong>Требует внимания — отделка комнаты</strong><span>${(Array.isArray(finishWarnData.reasons)&&finishWarnData.reasons.length?finishWarnData.reasons:[finishWarnData.summary||"Не удалось подобрать отделку комнаты"]).map(r=>esc(r)).join(" · ")}</span></div>`
    :"";
  const formatBareDupExtra=data=>{
    if(!data||!data.hasDuplicate)return "";
    if(typeof EPBareDuplicate!=="undefined"&&EPBareDuplicate&&typeof EPBareDuplicate.extraShown==="function"
      &&typeof displayRate==="function"&&typeof displayCurrency==="function"&&typeof moneyShown==="function"){
      const v=EPBareDuplicate.extraShown(data.duplicates,{rate:displayRate(),currency:displayCurrency(),EPEstimate:typeof EPEstimate!=="undefined"?EPEstimate:null});
      if(v>0)return ` (+${esc(moneyShown(v))})`;
    }
    return data.extraEur>0?` (+${esc(money(data.extraEur))})`:"";
  };
  const bareDupData=(typeof EPBareDuplicate!=="undefined"&&EPBareDuplicate&&typeof EPBareDuplicate.analyzePost==="function")
    ? EPBareDuplicate.analyzePost(draft,{product,lightingRows:lightingRowsFor(draft,light)})
    : {hasDuplicate:false};
  const bareDupHtml=bareDupData.hasDuplicate
    ? `<div class="builder-notice builder-finish-warn" role="alert"><strong>Возможна двойная оплата голого механизма</strong><span>${esc(bareDupData.reason)}${formatBareDupExtra(bareDupData)}</span><div style="margin-top:6px"><button type="button" class="btn small" id="builderStripBareDupBtn">Убрать лишние голые механизмы</button></div></div>`
    : "";
  const mechNoticeHtml=placedDiscontinued.length
    ?`<div class="builder-notice" role="status"><strong>Механизм снят с производства</strong><span>${esc(placedDiscontinued.map(m=>m.code||"без артикула").join(", "))} — больше не выпускается и новым постам не предлагается. В этом посте механизм оставлен — смета считается по нему.</span></div>`
    :"";
  const missingMechErrorHtml=missingMechIds.length
    ?`<div class="builder-error" role="alert"><strong>Артикул механизма пропал из каталога</strong><span>${esc(missingMechIds.map(id=>EPPosts.mechanismAvailability(id,null).displayName).join(", "))} — этих артикулов больше нет в прайсе. Пока пробел в посте, сохранение и лист монтажника заблокированы.</span></div>`
    :"";

  if(!selectedFrame){
    if(typeof renderFrameOrientation==="function")renderFrameOrientation(null,allFrames);
    const light=lightingFor(projectPostsWithBuilder(undefined));
    const draft=builderPostDraft(undefined);
    const layout=EPPosts.moduleLayout(rawIds,{product,mechanismSpan});
    $("postPreview").innerHTML=!rawIds.length
      ? '<div class="builder-preview-placeholder"><strong>Сборка от механизмов</strong><span>Добавьте механизмы справа — подберём подходящую рамку</span></div>'
      : `<div class="builder-preview-placeholder is-warn"><strong>${esc(hint.title)}</strong><span>${esc(hint.text)}</span></div>`;
    $("builderCapacity").innerHTML=!rawIds.length
      ? '<div class="builder-capacity-head"><strong>Набрано механизмов</strong><span>0 модулей · выберите первый механизм справа</span></div>'
      : `<div class="builder-capacity-head"><strong>Набрано механизмов</strong><span>Занято ${esc(moduleWord(match.occupied))}${match.maxCapacity?` · макс. рамка ${match.maxCapacity}М`:""}</span></div>`;
    renderBuilderSlots(layout,0,lightingRowsFor(draft,light),null);
    let noFrameHtml="";
    if(poolEmpty){
      const roomFilterLabels=frameFacingSelectionLabels(builderRoomFilter());
      const openElsewhere=" или откройте пост в другой комнате";
      const mechSaved=rawIds.length?" Механизмы поста сохранены.":"";
      noFrameHtml=`<div class="builder-error" role="alert"><strong>Под эту комнату накладок нет</strong><span>${esc(roomFilterLabels.length?frameFacingEmptyText(roomFilterLabels.join(", "),openElsewhere):"Под выбранную комнату в каталоге накладок нет — измените отбор в свойствах комнаты"+openElsewhere+".")}${mechSaved}</span></div>`;
    }else if(rawIds.length){
      noFrameHtml=`<div class="builder-notice" role="status"><strong>${esc(hint.title)}</strong><span>${esc(hint.text)}</span></div>`;
    }
    const bareDupNoFrame=(typeof EPBareDuplicate!=="undefined"&&EPBareDuplicate&&typeof EPBareDuplicate.analyzePost==="function")
      ? EPBareDuplicate.analyzePost(draft,{product,lightingRows:lightingRowsFor(draft,light)})
      : {hasDuplicate:false};
    const bareDupNoFrameHtml=bareDupNoFrame.hasDuplicate
      ? `<div class="builder-notice builder-finish-warn" role="alert"><strong>Возможна двойная оплата голого механизма</strong><span>${esc(bareDupNoFrame.reason)}${formatBareDupExtra(bareDupNoFrame)}</span><div style="margin-top:6px"><button type="button" class="btn small" id="builderStripBareDupBtn">Убрать лишние голые механизмы</button></div></div>`
      : "";
    const err=finishWarnHtml+bareDupNoFrameHtml+noFrameHtml+mechNoticeHtml+missingMechErrorHtml;
    builderCtx=poolEmpty
      ? {mechs:[],seriesCount:0,keepMechs:[],missingMechIds,addMax:0,maxPostCap:0,remaining:0,occupied:match.occupied,maxCapacity:0,mechsMode:true,frame:null,errorHtml:err,frameMissing:true,framePoolEmpty:true}
      : {mechs:catalogMechs,seriesCount:poolRes.mechanisms.length,innardsColor,mechColorMode:!!roomMechColor,keepMechs:allMechanisms.concat(placedDiscontinued),missingMechIds,addMax:poolRes.maxAddSpan,maxPostCap:poolRes.maxReplaceSpan,remaining:poolRes.maxAddSpan,occupied:match.occupied,maxCapacity:poolRes.maxCapacity,mechsMode:true,frame:null,errorHtml:err,frameMissing:false,framePoolEmpty:false};
    renderBuilderCatalog();
    renderBuilderComposition(null,builderCtx.errorHtml,light,draft);
    $("savePost").disabled=true;
    $("builderInstallSheet").disabled=true;
    return;
  }

  $("builderInstallSheet").disabled=false;
  if(typeof renderFrameOrientation==="function")renderFrameOrientation(selectedFrame,allFrames);
  const frameSpan=frameSpanOf(selectedFrame);
  const capacity=frameSlotCount(selectedFrame)||match.occupied;
  const packDeps=EPBuilderSlots.tokenDeps(state.builder.slots,{product,mechanismSpan:frameSpan});
  const dist=EPPosts.distributePosts(EPBuilderSlots.tokens(state.builder.slots),selectedFrame,packDeps);
  if(dist.valid){
    const packedOrder=dist.posts.reduce((all,p)=>all.concat(p.mechanismIds),[]);
    if(packedOrder.length===state.builder.slots.length){
      state.builder.slots=EPBuilderSlots.pick(state.builder.slots,packedOrder);
      retargetBuilderSlot(packedOrder);
    }
  }
  const mechanismIds=EPBuilderSlots.toPost(state.builder.slots).mechanismIds;
  const light=lightingFor(projectPostsWithBuilder(selectedFrame));
  const draft=builderPostDraft(selectedFrame);
  $("postPreview").innerHTML=assembledPostHtml(draft,{size:"lg"},light);
  $("builderCapacity").innerHTML=`<div class="builder-capacity-head"><strong>Заполнение рамки</strong><span>Занято ${match.occupied} из ${capacity} · рамка заполнена</span></div>
    <div class="module-meter" style="--module-count:${capacity}" aria-label="Занято ${match.occupied} из ${capacity} модулей">${Array.from({length:capacity},(_,index)=>`<span class="${index<match.occupied?"occupied":""}"></span>`).join("")}</div>`;
  const layout=EPPosts.moduleLayout(mechanismIds,{product,mechanismSpan:frameSpan});
  renderBuilderSlots(layout,0,lightingRowsFor(draft,light),selectedFrame);
  const frameNoticeHtml=frameDiscontinued
    ?`<div class="builder-notice" role="status"><strong>Накладка снята с производства</strong><span>Артикул ${esc(selectedFrame.code||"")} больше не выпускается и новым постам не предлагается. В этом посте накладка оставлена — при желании выберите активную замену выше.</span></div>`
    :"";
  const err=finishWarnHtml+frameNoticeHtml+mechNoticeHtml+missingMechErrorHtml+builderErrorHtml(dist,selectedFrame);
  builderCtx={mechs:catalogMechs,seriesCount:poolRes.mechanisms.length,innardsColor,mechColorMode:!!roomMechColor,keepMechs:allMechanisms.concat(placedDiscontinued),missingMechIds,addMax:poolRes.maxAddSpan,maxPostCap:poolRes.maxReplaceSpan,remaining:poolRes.maxAddSpan,occupied:match.occupied,maxCapacity:poolRes.maxCapacity,mechsMode:true,frame:selectedFrame,errorHtml:err};
  renderBuilderCatalog();
  renderBuilderComposition(selectedFrame,builderCtx.errorHtml,light,draft);
  const mechMissing=missingMechIds.length>0;
  $("savePost").disabled=mechMissing||!(dist.valid&&dist.full);
  if(mechMissing)$("builderInstallSheet").disabled=true;
}
function renderBuilder(){
  if(typeof renderBuildMode==="function")renderBuildMode();
  if(state.builder.buildMode==="mechs"&&typeof EPFrameMatch!=="undefined"&&EPFrameMatch&&typeof renderBuilderMechsMode==="function"){
    renderBuilderMechsMode(byKind("frame"),byKind("mechanism"));
    return;
  }
  const count=Number($("postSlotCount").value),allMechanisms=byKind("mechanism");
  const frameSelect=$("postFrameSelect"),allFrames=byKind("frame");
  /* Выбор BOTH-накладки снимает прежний ручной IT/DE-стандарт в renderPostStandard. Делаем
     эту синхронизацию ДО отбора пула, иначе текущий кадр выпадающего списка ещё сужен старым
     стандартом. Приоритет явного preferredFrameId тот же, что ниже у выбора накладки;
     нет ручного выбора — обычный render не получает дополнительной работы. */
  if(state.builder.standardChoice!=null&&typeof renderPostStandard==="function"){
    const pendingId="preferredFrameId" in frameSelect.dataset?frameSelect.dataset.preferredFrameId:frameSelect.value;
    const pendingFrame=pendingId?frameProduct(pendingId):null;
    if(pendingFrame)renderPostStandard(pendingFrame,allFrames);
  }
  /* Селектор «Вариант отделки» (К8а): виден при >1 варианте; смена варианта идёт через
     builderVariantSwitch (К8г(2): подтверждение, если накладка не подходит новому варианту). */
  EPRoomVariantsUi.renderBuilderVariantSelect({$,room:(state.rooms||[]).find(r=>r.id===state.builder.roomId),index:state.builder.variantIndex,onChange:i=>builderVariantSwitch((state.rooms||[]).find(r=>r.id===state.builder.roomId),i,()=>{state.builder.variantIndex=i;changeBuilderRoom(state.builder.roomId)},renderBuilder),variantHasNoFrames:v=>!EPCatalog.productsForRoom(allFrames,(typeof EPPostStandard!=="undefined"&&EPPostStandard)?EPPostStandard.criteriaForChoice(roomCatalogFilter(v),state.builder.standardChoice):roomCatalogFilter(v)).length});
  /* ⚠️ ОТДЕЛКА КОМНАТЫ СУЖАЕТ СПИСОК НАКЛАДОК ПЕРВЫМ ШАГОМ (E13/E14, collectionFramePool); фильтр по
     числу модулей идёт уже по этому пулу. Стоящая в посте накладка добавляется в frameList отдельно
     (requestedFrame) — даже чужой коллекции из поста не пропадёт, состав/цена не изменятся молча. */
  const poolFrames=collectionFramePool(allFrames);
  const matchingFrames=poolFrames.filter(frame=>frameSlotCount(frame)===count);
  const frames=matchingFrames.length?matchingFrames:poolFrames;
  /* Хинт отделки (E14, п.5–6): «показано из скольких» и что сузило — либо словами про пустое сочетание.
     Ставим на КАЖДЫЙ render (в т.ч. frameMissing/frameUnset ниже), до ранних выходов. Пусто → текст пуст. */
  {const fh=$("builderFrameFacingHint");if(fh){const t=frameFacingHintText(allFrames);fh.textContent=t;fh.classList.toggle("is-empty",t!==""&&poolFrames.length===0);}}
  /* ⚠️ dataset.preferredFrameId ГЛАВНЕЕ ТЕКУЩЕГО ЗНАЧЕНИЯ СЕЛЕКТА, а не наоборот.
     Тут был баг «двойной клик по посту на плане сбрасывает редактирование» (заказчик, 24.08:
     «вообще редактирование на плане у меня всё сбросилось… хотя причём при наведении показывает
     правильно»). Условие читалось `frameSelect.value||dataset` — а <select> живёт в разметке
     ПОСТОЯННО, и закрытие конструктора его не чистит. Со второго открытия в сессии в value
     лежала накладка ПРОШЛОГО поста и побеждала накладку открываемого: если её нет среди рамок
     нужной модульности, молча бралась frames[0] — первая накладка каталога, — механизмы поста
     отсеивались по чужой серии, и окно показывало «Занято 0 из N» с пустыми слотами. Подсказка
     на плане при этом читает сам пост и показывает верный состав, отсюда и «при наведении
     показывает правильно». Двойной клик здесь ни при чём: тот же сброс давала кнопка
     «Редактировать» в панели свойств.
     dataset ставится ровно там, где накладка задана ЯВНО (openPostBuilder — накладка
     открываемого поста; resolveMissingFrame — накладка, выбранная человеком в пустом поиске),
     и снимается сразу после применения. Значит его присутствие — это «выбор сделан здесь и
     сейчас», и спорить с ним остатку прошлой сессии нельзя. */
  /* Пустая строка в dataset — это тоже ЯВНОЕ «накладки нет» (пост без накладки), а не «нечего
     сказать»: подменять её остатком прошлой сессии так же неверно, как и настоящий артикул.
     Поэтому смотрим на НАЛИЧИЕ атрибута, а не на истинность его значения. */
  const hasExplicitFrame="preferredFrameId" in frameSelect.dataset;
  const explicitFrameId=hasExplicitFrame?frameSelect.dataset.preferredFrameId:"";
  const preferredFrameId=Number(hasExplicitFrame?explicitFrameId:frameSelect.value);
  /* Накладка поста может не пройти фильтр по числу модулей (старые/повреждённые данные) или НЕ
     попасть в список byKind("frame") как неактивная (снята с производства). Раньше её в таком
     случае молча подменяла frames[0] — и
     «Сохранить» переписывал post.frameId на первую попавшуюся накладку каталога, если она
     случайно оказалась совместимой. Поэтому накладку, СЕЙЧАС стоящую в посте, ДОБАВЛЯЕМ в список:
     пусть человек видит в поле ту накладку, которая у поста на самом деле, и меняет её сам, если
     захочет. */
  const requestedFrameId=hasExplicitFrame?explicitFrameId:frameSelect.value;
  /* Накладка, СЕЙЧАС стоящая в посте, разрешённая из ТОГО ЖЕ приоритетного источника, что и
     requestedFrameId (dataset важнее остатка value). Раньше эту роль играла explicitFrame,
     разрешавшаяся ТОЛЬКО из dataset — то есть только на ПЕРВОМ render. Со второго render (dataset
     снят) накладки, которой нет в byKind("frame") (неактивная или многорядная), в frameList уже
     не было, selectedFrameId падал на frames[0], и цена молча менялась (27,48 → 9,35 EUR на
     09666.21→09666.01). Берём requestedFrameId — он держит верный приоритет на ЛЮБОМ render. */
  const requestedFrame=requestedFrameId?frameProduct(requestedFrameId):null;
  const requestedFrameInfo=EPPosts.frameAvailability(requestedFrameId,requestedFrame);
  /* ⚠️ НАКЛАДКУ, НЕ РАЗРЕШИВШУЮСЯ В ТОВАР, МОЛЧА НЕ ПОДМЕНЯЕМ НИКОГДА.
     Артикул рамки поста мог уйти из перезалитого прайса (рабочий сценарий проекта) —
     frameProduct(frameId) вернул undefined. Раньше в этом случае бралась frames[0] — первая
     накладка каталога, — и «Сохранить» оставалось активным: пост записывался на чужую накладку
     с составом, урезанным под её ёмкость (проверено: 09666.01/6М с пятью механизмами →
     09661.01/1М, четыре механизма исчезали). Теперь держим накладку «недоступной»: в поле —
     плейсхолдер, ниже — причина человеческим текстом (конвенция «объясняем ПРИЧИНУ, а не молчим»,
     см. resolveMissingMechanism), сохранение заблокировано, механизмы поста сохранены (ёмкость
     берём от открытия, не от чужой накладки). Смотрим И dataset (первый render), И остаток value:
     dataset живёт один render, а состояние «недоступна» обязано пережить любую перерисовку до
     явного выбора замены человеком. */
  const frameMissing=requestedFrameInfo.missing;
  /* ⚠️ ТРЕТЬЕ СОСТОЯНИЕ — НАКЛАДКА НЕ ВЫБРАНА ВОВСЕ (пост без накладки). Смета уже различает три
     случая (js/estimate.js): накладка разрешилась в товар (норма), артикул ЗАДАН, но пропал из
     каталога (frameMissing — перезалит прайс) и накладки НЕТ (frameId пуст — «называть нечего»).
     Конструктор различал только два: `!!requestedFrameId` в frameMissing отсекал пустую строку,
     и пустой requestedFrameId проваливался в общий else ниже, где selectedFrameId молча брал
     frames[0] — та же выдуманная подмена, от которой защищались сверху, только со стороны нижней
     границы (шаблон с frameId:null → в поле появлялась первая накладка каталога, «Сохранить»
     писало её id). Пустой requestedFrameId ловим И на первом render (dataset=""), И на повторном
     (value="", dataset уже снят) — состояние обязано пережить перерисовку до выбора человеком.
     НОВЫЙ пост сюда попадает ТОЛЬКО когда под его комнату накладок нет вовсе (defaultFrameForRoom дал
     null: сочетания стандарт/серия/цвет в каталоге не существует) — это ЗАКОННОЕ «чего не хватает»,
     ради него задача и заведена: честный frameUnset вместо чужой накладки из начала каталога. При
     непустом пуле у нового поста накладка по умолчанию есть, и «создание с нуля» по-прежнему исключено. */
  const frameUnset=requestedFrameInfo.unset;
  /* ⚠️ ЧЕТВЁРТОЕ СОСТОЯНИЕ — НАКЛАДКА СНЯТА С ПРОИЗВОДСТВА (active:false), но остаётся выбранной.
     Решение владельца 02.09: проект мог быть сделан до снятия позиции, изделие физически
     существует и может лежать на складе — смета обязана считаться ПО НЕЙ, без сюрпризов. Поэтому,
     в отличие от frameMissing/frameUnset, сохранение РАЗРЕШАЕМ и идём нормальным путём (ёмкость,
     механизмы, деньги — всё от настоящей накладки). Отличие от нормы одно: помечаем «снята с
     производства» (в опции поля через frameOptions и приглушённым баннером в составе), чтобы
     человек видел, почему эта накладка не предлагается новым постам — её нет в byKind("frame").
     requestedFrame здесь заведомо разрешён в товар, поэтому с frameMissing/frameUnset это
     состояние не пересекается. Новым постам она не грозит: defaultFrameForRoom берёт накладку из
     EPCatalog.productsForRoom(byKind("frame"),…) (active), а в списке выбора неактивных нет — они
     попадают в frameList только как УЖЕ стоящая в посте накладка. */
  const frameDiscontinued=requestedFrameInfo.discontinued;
  const frameList=requestedFrame&&!frames.some(frame=>Number(frame.id)===Number(requestedFrame.id))
    ?[requestedFrame,...frames]:frames;
  const selectedFrameId=frameList.some(frame=>Number(frame.id)===preferredFrameId)?preferredFrameId:frameList[0]?.id;
  if(frameMissing){
    /* Плейсхолдер несёт недоступный id значением, чтобы следующий render снова увидел
       «недоступна» через value (dataset к тому моменту уже снят); список рабочих накладок ниже
       остаётся — человек выбирает замену прямо здесь, и тогда frameMissing гаснет сам. */
    frameSelect.innerHTML=`<option value="${esc(String(requestedFrameId))}">Накладка недоступна — выберите замену</option>`
      +frameOptions(frameList,null);
    frameSelect.value=String(requestedFrameId);
  }else if(frameUnset&&frameList.length){
    /* Накладка не выбрана: плейсхолдер с ПУСТЫМ value (следующий render снова увидит «не выбрана»
       через value) и список рабочих накладок — человек выбирает сам, frames[0] молча НЕ ставим. */
    frameSelect.innerHTML=`<option value="">Накладка не выбрана — выберите накладку</option>`
      +frameOptions(frameList,null);
    frameSelect.value="";
  }else{
    /* Список пуст по ДВУМ разным причинам, и человеку они говорят разное: каталог накладок вообще не
       загружен (byKind("frame") пуст — прайс не подключён) ЛИБО под ЭТУ комнату накладок нет (пул сузила
       комната, п.5). Второе — «Рамки не загружены» врало бы: каталог на месте, просто ничего не подходит
       под стандарт/серию/цвет комнаты; направляем в свойства комнаты. */
    frameSelect.innerHTML=frameList.length
      ?frameOptions(frameList,selectedFrameId)
      :(allFrames.length
        /* В12: поле лишь КОНСТАТИРУЕТ «накладок нет» — без совета «измените отбор»: совет звучит
           РОВНО раз, в красной плашке; повтор в поле/подсказке/правой колонке убран. */
        ?'<option value="">Под эту комнату накладок нет</option>'
        :'<option value="">Рамки не загружены</option>');
    frameSelect.value=selectedFrameId==null?"":String(selectedFrameId);
  }
  delete frameSelect.dataset.preferredFrameId;
  /* Накладка остаётся выпадающим списком EPPicker: их 1631, и разделами по функциональной
     группе они не режутся (группировка накладок — по СЕРИИ), а без поиска по артикулу с таким
     объёмом не жить. Пустой поиск объясняет, среди чего искали, и предлагает переключить
     размер, если артикул отсеян фильтром модулей.
     ⚠️ emptyContext ОБЯЗАН НАЗЫВАТЬ РЕАЛЬНО ИСКОМОЕ МНОЖЕСТВО. Коллекция комнаты (E13) сужает
     список ПЕРВЫМ шагом (collectionFramePool), поэтому её имя тоже идёт в контекст — иначе в
     комнате Eikon Tactil с «8 модулей» пустой поиск врал «среди загруженных накладок», хотя
     искали по 33 из 1631, и о коллекции не говорил ни слова (правку E13 применили к соседнему
     resolveMissing и забыли здесь). emptyContext даём ФУНКЦИЕЙ (picker её поддерживает): коллекцию
     вычисляем лениво, в момент показа пустого сообщения, ровно как это делает соседний
     resolveMissing — так renderBuilder не зовёт builderRoomFilter на каждый render зря. */
  enhancePicker(frameSelect,{
    emptyContext:()=>{
      /* Пустой поиск обязан назвать РЕАЛЬНО искомое множество: не только коллекцию (E13), но и
         отделку комнаты (E14) — иначе в комнате с материалом «Металл» поиск врал бы «среди накладок
         коллекции X», хотя искали по её металлическим накладкам. Ту же формулировку «что сузило»
         берём из frameFacingLabels, второй копии текста нет. */
      const filter=builderRoomFilter();
      const collection=filter.collection;
      const collSuffix=collection?` коллекции «${collection}»`:"";
      const facing=frameFacingLabels(filter);
      const facingSuffix=facing.length?` с отделкой: ${facing.join(", ")}`:"";
      const base=matchingFrames.length
        ?`накладок на ${moduleWord(count)}${collSuffix}`
        :(collection?`накладок${collSuffix}`:(facing.length?"накладок":"загруженных накладок"));
      return base+facingSuffix;
    },
    resolveMissing:q=>resolveMissingFrame(q,count,frameSelect,builderRoomFilter())
  });
  /* ⚠️ НАКЛАДКИ НЕТ — СЧИТАТЬ НЕЧЕГО. Это состояние (`selectedFrame` не разрешился в товар)
     появилось, когда перестали молча подменять недоступную накладку. Ёмкость, раскладка по
     постам, список совместимых механизмов и превью — ВСЁ считается ОТ накладки; без неё их
     не «ноль ограничений», а «нет исходных данных». Раньше отсутствие накладки утекало в
     builderCapacity (фолбэк на селектор → фантомная ёмкость), compatibleMechanisms(undefined)
     (весь каталог без фильтра серии), distributePosts(undefined) (фантомный пост на 1 модуль)
     и в превью — окно печатало ВТОРУЮ, вымышленную ошибку «Несовместимое сочетание… по 1
     модуль», обещало «Свободно N» при нуле карточек и рисовало 1 модуль из пяти.
     Поэтому в этом состоянии НЕ считаем ничего от накладки и НЕ трогаем механизмы поста (ни
     фита, ни упаковки — их сохранность главнее): окно называет РОВНО одну причину (баннер),
     сохранение заблокировано, слева живой список слотов с настоящими механизмами. */
  if(frameMissing||frameUnset){
    const mechanismIds=EPBuilderSlots.toPost(state.builder.slots).mechanismIds;
    /* Группы света от накладки не зависят (считаются по местам управления проекта) — строки
       подстановки в слотах остаются осмысленными и без рамки. */
    const light=lightingFor(projectPostsWithBuilder(undefined));
    const draft=builderPostDraft(undefined);
    const layout=EPPosts.moduleLayout(mechanismIds,{product,mechanismSpan});
    /* Превью без накладки НЕ рисуем: фантомная рамка на 1 модуль противоречила бы списку
       слотов рядом (их пять). Пусто честнее числа, которого нет. */
    $("postPreview").innerHTML="";
    $("builderCapacity").innerHTML="";
    /* remaining=0 → строки «+ свободно N» в слотах не будет: добавлять некуда, пока накладки нет. */
    renderBuilderSlots(layout,0,lightingRowsFor(draft,light));
    /* ТРИ РАЗНЫЕ причины — как их различает смета, так и человеку они говорят разное:
       frameMissing — артикул рамки ЗАДАН, но пропал из каталога (перезалит прайс), это сбой данных;
       пустой пул комнаты — накладок ПОД ЭТУ КОМНАТУ нет вовсе (стандарт/серия/цвет ничего не оставили),
       и совет «выберите накладку в поле» был бы ложью — выбирать не из чего, идти надо в свойства
       комнаты (п.5); frameUnset при непустом пуле — накладку человек просто ещё не выбрал. Все три —
       РОВНО одной строкой (одна причина на экране), тем же путём через composition-хост. Для пустого
       пула перечисляем ВСЁ, чем сузили (frameFacingSelectionLabels — стандарт+серия+отделка), одной
       формулировкой frameFacingEmptyText (§7.1, та же, что у хинта и мастера). */
    const roomFilterLabels=frameUnset&&!poolFrames.length&&allFrames.length?frameFacingSelectionLabels(builderRoomFilter()):null;
    /* Совет звучит РОВНО раз: «…в каталоге накладок нет — измените отбор в свойствах комнаты или
       откройте пост в другой комнате». Первую половину даёт frameFacingEmptyText (общая с хинтом),
       вторую — openElsewhere (только у окна поста); прежний вариант печатал совет дважды. */
    const openElsewhere=" или откройте пост в другой комнате";
    /* «Механизмы поста сохранены» — правда лишь когда в черновике поста реально есть механизмы
       (mechanismIds непуст; у нового пустого поста слотов нет). Одно выражение на обе плашки ниже —
       без второй копии условия; плашку «Накладка поста недоступна» это не касается (там речь о сбое
       данных, а не о пустом наборе). */
    const mechSaved=mechanismIds.length?" Механизмы поста сохранены.":"";
    const frameErrorHtml=frameMissing
      ?`<div class="builder-error" role="alert"><strong>Накладка поста недоступна</strong><span>Артикул рамки этого поста пропал из каталога — вероятно, перезалит прайс. Чтобы не подставить чужую накладку и не потерять механизмы, сохранение заблокировано: выберите накладку в поле «Накладка» вручную.</span></div>`
      :roomFilterLabels!==null
        ?`<div class="builder-error" role="alert"><strong>Под эту комнату накладок нет</strong><span>${esc(roomFilterLabels.length?frameFacingEmptyText(roomFilterLabels.join(", "),openElsewhere):"Под выбранную комнату в каталоге накладок нет — измените отбор в свойствах комнаты"+openElsewhere+".")}${mechSaved}</span></div>`
        :`<div class="builder-error" role="alert"><strong>Накладка поста не выбрана</strong><span>У этого поста нет накладки. Чтобы собрать и сохранить пост, выберите накладку в поле «Накладка» — без неё не определить ни ёмкость рамки, ни совместимые механизмы.${mechSaved}</span></div>`;
    /* frameMissing:true — внутренний флаг «накладка непригодна» (артикула нет ИЛИ не выбрана):
       по нему renderBuilderCatalog не фильтрует каталог и не обещает свободное место. */
    builderCtx={mechs:[],keepMechs:[],addMax:0,maxPostCap:0,remaining:0,frame:null,errorHtml:frameErrorHtml,frameMissing:true,framePoolEmpty:roomFilterLabels!==null};
    renderBuilderCatalog();
    /* Причину печатает composition-хост из builderCtx.errorHtml — тем же путём, что и ошибки
       раскладки в нормальной ветке: refreshBuilderLighting перерисует состав, не потеряв её. */
    renderBuilderComposition(null,builderCtx.errorHtml,light,draft);
    /* Накладка не разрешилась — отметку держим по сохранённому флагу (§7.1, та же точка показа). */
    if(typeof renderFrameOrientation==="function")renderFrameOrientation(null,allFrames);
    $("savePost").disabled=true;
    $("builderInstallSheet").disabled=true;
    return;
  }
  /* Монтажный документ доступен только когда накладка реально разрешилась в товар.
     Неполный набор механизмов по-прежнему можно распечатать как черновик, но документ
     без самой накладки был бы заведомо ложным. Ранний выход выше ставит disabled=true;
     здесь обязательно снимаем его после осознанного выбора замены. */
  $("builderInstallSheet").disabled=false;
  const selectedFrame=frameProduct(frameSelect.value);
  /* Отметка «Расположить вертикально» (Б8) синхронизируется с выбранной накладкой. typeof-страховка —
     как у spanForFrame ниже: стенд вырезает функции по одной, renderFrameOrientation в вырезку
     renderBuilder не попадает, и старые тесты без неё отметку не трогают. */
  if(typeof renderFrameOrientation==="function")renderFrameOrientation(selectedFrame,allFrames);
  /* Ширина С УЧЁТОМ накладки для ёмкости/раскладки (К12 ч.4): spanForFrame — шов из app.js. typeof-
     страховка на случай стенда/теста без шва (его там нет → «голый» mechanismSpan, прежнее поведение):
     appStand вырезает функции по одной, модульный const сюда не попадает. */
  const frameSpan=(typeof spanForFrame==="function"?spanForFrame:(()=>mechanismSpan))(selectedFrame);
  /* Ёмкость — единой функцией builderCapacity (тот же источник, что у pickBuilderProduct): от
     НАСТОЯЩЕЙ выбранной накладки, а не от значения селектора. Раньше заполнение считалось от count
     (селектор), а фильтр каталога — от накладки: выбор «5 модулей» при 3-модульной накладке давал
     «свободно 2» рядом с «свободно 0 модулей». */
  const capacity=builderCapacity();
  /* mechs — начинка, совместимая с накладкой ПО СЕРИИ (физическая совместимость): идёт в fit/упаковку
     и в keepMechs, её галочка/цвет НЕ сужают — уже стоящий в посте механизм цвет не выкидывает.
     catalogMechs — то же, но ДОПОЛНИТЕЛЬНО суженное под цвет комнаты (ОТДЕЛКА-ПОРЯДОК, п.4) через
     ТОТ ЖЕ productsForRoom, что сужает накладки: сужаем только то, что ПРЕДЛАГАЕМ карточками. */
  const mechs=compatibleMechanisms(selectedFrame,allMechanisms);
  /* ⚠️ ВЫНОСНОЙ ТЕРМОДАТЧИК (02965.1) НЕ ПРЕДЛАГАЕМ КАРТОЧКОЙ (К5а, решение владельца 21.10): его
     добавляет расчёт по одному на терморегулятор, а в слот рамки он не ставится (это провод с датчиком,
     а не механизм на суппорте). Признак — EPThermoSensor.isSensorMechanism (группа «Термодатчик» из
     данных). Убираем ТОЛЬКО из каталога карточек; mechs/keepMechs (fit/упаковка) не трогаем — если
     датчик уже стоит в слоте старого поста руками, он остаётся и считается как есть (реальных таких нет). */
  const innardsFilter=builderInnardsFilter();
  const colorFiltered=(innardsFilter.elementColor&&typeof EPPostFinishAdapt!=="undefined"&&EPPostFinishAdapt&&typeof EPPostFinishAdapt.filterMechsByFrameColor==="function")
    ?EPPostFinishAdapt.filterMechsByFrameColor(mechs,innardsFilter.elementColor)
    :EPCatalog.productsForRoom(mechs,innardsFilter);
  /* К12 ч.3: цвет механизмов комнаты сужает начинку ОТДЕЛЬНО — бесцветные видны всегда (EPMechColor.filter,
     §7.1). К EPMechColor обращаемся только при заданном цвете, чтобы окна без него его не требовали. */
  const roomMechColor=state.builder.restrictInnardsColor?((builderFilterRoom()||{}).mechColor||null):null;
  const byMechanismColor=roomMechColor
    ?EPMechColor.filter(colorFiltered,roomMechColor,{colorOf:EPMechColor.colorOf,keyOf:EPCatalog.facingColorKey})
    :colorFiltered;
  /* 03992 относится к группе света. Исключаем его из выбора в прорезь,
     сохраняя ранее записанный слот до ручного исправления поста. */
  const catalogMechs=byMechanismColor.filter(m=>m.code!=="03992"&&!EPThermoSensor.isSensorMechanism(m));
  const innardsColor=roomMechColor||(state.builder.restrictInnardsColor?EPRoom.roomFrameFacing(builderFilterRoom(),"frameColor",frameFacingList("frameColor")):null);
  /* Подпись галочки: с цветом механизмов, если задан у комнаты (решение владельца 31.10), иначе прежняя. */
  /* Подпись НЕ зависит от галочки (решение владельца 01.11): задан цвет механизмов у комнаты — всегда
     «Только механизмы цвета «<цвет>»», и при включённой, и при снятой галочке. Поэтому берём цвет прямо
     у комнаты, а не roomMechColor (тот гаснет при снятой галочке — это нужно фильтру, но не подписи). */
  {const lbl=$("builderRestrictColorLabel");if(lbl){const labelColor=(builderFilterRoom()||{}).mechColor||null;lbl.textContent=labelColor?EPMechColor.checkboxLabel(labelColor):"Только клавиши, розетки и механизмы в цвет накладки";}}
  /* ⚠️ МЕХАНИЗМ, УЖЕ СТОЯЩИЙ В ПОСТЕ И СНЯТЫЙ С ПРОИЗВОДСТВА (active:false), УДЕРЖИВАЕМ — то же
     правило владельца, что для накладки (4456bd0): изделие могло быть заложено в проект до снятия
     позиции и физически существует, смета обязана считаться по нему. byKind фильтрует active,
     поэтому снятый механизм не попадает в allMechanisms → compatibleMechanisms его не видит →
     allowedTokens не пускает его токен → fitMechanismIds выбрасывал его молча вместе со
     стоимостью (тот же класс дефекта, что подмена накладки на frames[0]).
     Слоты разрешаем через product() (active НЕ фильтрует, в отличие от byKind), берём снятые
     механизмы поста и пропускаем их через ТОТ ЖЕ фильтр серии compatibleMechanisms, что и
     активные. Так две причины отсева НЕ смешиваются: снятый механизм СВОЕЙ серии удерживается, а
     механизм ЧУЖОЙ серии (человек сменил накладку на другую серию) законно выпадает — это правило
     compatibleMechanisms, его не трогаем. keepMechs идёт ТОЛЬКО в fit/упаковку; каталог (mechs →
     builderCtx.mechs ниже) остаётся из активных, поэтому снятый механизм не предлагается новым. */
  /* Дедуп по id: в посте бывают два одинаковых механизма, а для keepMechs важен НАБОР товаров. */
  const placedDiscontinued=[...new Map(state.builder.slots
    .map(s=>product(s.id)).filter(item=>item&&item.active===false&&item.kind==="mechanism")
    .map(item=>[Number(item.id),item])).values()];
  const keepMechs=placedDiscontinued.length
    ?compatibleMechanisms(selectedFrame,allMechanisms.concat(placedDiscontinued))
    :mechs;
  /* ⚠️ ВТОРОЕ, ОТДЕЛЬНОЕ ОТ keepMechs СОСТОЯНИЕ: АРТИКУЛ МЕХАНИЗМА ПРОПАЛ ИЗ КАТАЛОГА (product не
     разрешается вовсе). Снятый механизм (keepMechs выше) товар имеет и держится своей ценой; у
     пропавшего товара нет — считать нечего, но слот обязан остаться ЯВНЫМ ПРОБЕЛОМ. Иначе он молча
     выпал бы из состава (allowedTokens его токен не пускает, а mechanismSpan(null)=0 — fit роняет
     по `!span`), пост «похудел» бы на механизм, цена упала, а адреса соседних модулей сдвинулись —
     лист монтажника получил бы неверную нумерацию (место «3» встало бы на физически 4-е). Два
     состояния НЕ смешиваем (как у накладки): keepMechs — снятые, missingMechIds — пропавшие. */
  const missingMechIds=[...new Set(state.builder.slots.map(s=>Number(s.id)).filter(id=>!product(id)))];
  /* ⚠️ ФИЛЬТРАЦИЯ И УПАКОВКА ИДУТ НАД ТОКЕНАМИ-ПОЗИЦИЯМИ СЛОТОВ, а не над id механизмов.
     Правила остаются те же самые (EPPosts.fitMechanismIds / distributePosts — второй копии
     раскладки не появляется), но вместе с механизмом переезжает и его группа света: id для
     этого не годится, в посте бывают два одинаковых механизма (см. js/builderSlots.js). */
  const fitDeps=EPBuilderSlots.tokenDeps(state.builder.slots,{product,mechanismSpan});
  const fitOrder=EPPosts.fitMechanismIds(EPBuilderSlots.tokens(state.builder.slots),
    EPBuilderSlots.allowedTokens(state.builder.slots,keepMechs,missingMechIds),capacity,fitDeps);
  state.builder.slots=EPBuilderSlots.pick(state.builder.slots,fitOrder);
  retargetBuilderSlot(fitOrder);
  /* Занятость считаем по EPPosts.moduleLayout, а не mechanismModulesTotal: у пропавшего артикула
     span тут оценивается в 1 модуль (пробел физически занимает место), а не 0 — иначе метка
     «Занято N» и строка «+ свободно» предложили бы поставить механизм в модуль, занятый пробелом,
     и переполнили бы пост. Реордер ниже только переставляет слоты, сумма модулей от него не
     зависит, поэтому считать здесь безопасно. */
  const occupied=EPPosts.moduleLayout(EPBuilderSlots.toPost(state.builder.slots).mechanismIds,{product,mechanismSpan:frameSpan}).reduce((sum,m)=>sum+m.span,0);
  const remaining=Math.max(0,capacity-occupied);
  /* Распределение механизмов по постам накладки (EPPosts.distributePosts): даёт превью с
     импостами/рядами, ограничивает ширину подбираемого механизма ёмкостью ПОСТА (не всей
     накладки) и ловит несовместимые сочетания — механизм шире поста или «размазанный»
     через импост. maxPostCap — самый широкий пост; addMax — наибольшее свободное место
     среди ВСЕХ постов: механизм такой ширины ещё влезает хоть в какой-то пост (напр. 2М
     идёт во второй пост немецкой 2+2, когда в первом занят один модуль). */
  const packDeps=EPBuilderSlots.tokenDeps(state.builder.slots,{product,mechanismSpan:frameSpan});
  const dist=EPPosts.distributePosts(EPBuilderSlots.tokens(state.builder.slots),selectedFrame,packDeps);
  /* Авто-раскладка: когда набор укладывается по постам без разрыва через импост, принимаем
     ПОРЯДОК из распределения (dist.posts, пост за постом) — так многомодульный механизм встаёт
     в слоты ВНУТРИ своего поста, а не верхом на импост, и нумерация слотов совпадает с превью
     и листом монтажника. Раньше порядок слотов не менялся, и 2М-механизм мог оказаться на
     границе постов, давая ложную «Несовместимое сочетание». Реордер идемпотентен (перепаковка
     уже упакованного даёт тот же порядок), поэтому цикла ре-рендеров не создаёт.
     dist посчитан по токенам, поэтому перестановка переносит и группы света. */
  if(dist.valid){
    const packedOrder=dist.posts.reduce((all,p)=>all.concat(p.mechanismIds),[]);
    if(packedOrder.length===state.builder.slots.length){
      state.builder.slots=EPBuilderSlots.pick(state.builder.slots,packedOrder);
      retargetBuilderSlot(packedOrder);
    }
  }
  const mechanismIds=EPBuilderSlots.toPost(state.builder.slots).mechanismIds;
  const maxPostCap=dist.maxCapacity||capacity;
  const addMax=EPPosts.maxFreeSpan(dist);
  /* Расчёт групп света — по всему проекту ВМЕСТЕ с черновиком поста (см. projectPostsWithBuilder).
     Считаем ДО превью: собранное изображение показывает цельное изделие ЗАМЕНОЙ (09001→09005), а
     замена берётся из этого же расчёта (assembledPostSpec ← lightRows черновика). Иначе превью
     печатало бы исходный артикул, пока смета рядом уже показывает подмену. */
  const light=lightingFor(projectPostsWithBuilder(selectedFrame));
  const draft=builderPostDraft(selectedFrame);
  /* Единое изображение собранного поста (крупно) — та же EPPostImage, что в библиотеке,
     подсказке, КП и листе монтажника; черновик и его расчёт передаём явно, чтобы подмена в
     конструкторе была честной ещё до сохранения поста. */
  $("postPreview").innerHTML=assembledPostHtml(draft,{size:"lg"},light);
  $("builderCapacity").innerHTML=`<div class="builder-capacity-head"><strong>Заполнение рамки</strong><span>Занято ${occupied} из ${capacity} · ${remaining?`свободно ${moduleWord(remaining)}`:"рамка заполнена"}</span></div>
    <div class="module-meter" style="--module-count:${capacity}" aria-label="Занято ${occupied} из ${capacity} модулей">${Array.from({length:capacity},(_,index)=>`<span class="${index<occupied?"occupied":""}"></span>`).join("")}</div>`;
  /* Нумерация модулей слота (одномодульный «2», двухмодульный «2–3») — общая чистая
     функция EPPosts.moduleLayout: тот же код считает позиции для листа монтажника,
     чтобы номера в конструкторе и в документе не разошлись. */
  const layout=EPPosts.moduleLayout(mechanismIds,{product,mechanismSpan:frameSpan});
  renderBuilderSlots(layout,remaining,lightingRowsFor(draft,light),selectedFrame);
  /* errorHtml лежит в контексте, чтобы точечное обновление групп света (refreshBuilderLighting)
     могло перерисовать состав, не потеряв причину несовместимости: набор механизмов оно не
     меняет, значит и ошибка раскладки та же самая. Состояние «накладки нет» сюда не доходит —
     оно обработано выше отдельной веткой (frameMissing), где считать от накладки нечего. */
  /* Накладка снята с производства — приглушённый баннер (не ошибка: сохранять разрешено).
     Кладём в тот же errorHtml-слот composition-хоста, что и несовместимость раскладки, поэтому
     refreshBuilderLighting сохранит его при точечной перерисовке групп света; если вдобавок есть
     ошибка раскладки, обе строки показываются вместе. Класс .builder-notice отличает пометку от
     красной .builder-error. */
  const finishWarnPlaced=state.builder.editingPlacedId?(state.posts||[]).find(x=>x.id===state.builder.editingPlacedId):null;
  const finishWarnData=finishWarnPlaced&&finishWarnPlaced.finishWarning;
  const finishWarnHtml=finishWarnData
    ?`<div class="builder-notice builder-finish-warn" role="status"><strong>Требует внимания — отделка комнаты</strong><span>${(Array.isArray(finishWarnData.reasons)&&finishWarnData.reasons.length?finishWarnData.reasons:[finishWarnData.summary||"Не удалось подобрать отделку комнаты"]).map(r=>esc(r)).join(" · ")}</span></div>`
    :"";
  const formatBareDupExtra=data=>{
    if(!data||!data.hasDuplicate)return "";
    if(typeof EPBareDuplicate!=="undefined"&&EPBareDuplicate&&typeof EPBareDuplicate.extraShown==="function"
      &&typeof displayRate==="function"&&typeof displayCurrency==="function"&&typeof moneyShown==="function"){
      const v=EPBareDuplicate.extraShown(data.duplicates,{rate:displayRate(),currency:displayCurrency(),EPEstimate:typeof EPEstimate!=="undefined"?EPEstimate:null});
      if(v>0)return ` (+${esc(moneyShown(v))})`;
    }
    return data.extraEur>0?` (+${esc(money(data.extraEur))})`:"";
  };
  const bareDupData=(typeof EPBareDuplicate!=="undefined"&&EPBareDuplicate&&typeof EPBareDuplicate.analyzePost==="function")
    ? EPBareDuplicate.analyzePost(draft,{product,lightingRows:lightingRowsFor(draft,light)})
    : {hasDuplicate:false};
  const bareDupHtml=bareDupData.hasDuplicate
    ? `<div class="builder-notice builder-finish-warn" role="alert"><strong>Возможна двойная оплата голого механизма</strong><span>${esc(bareDupData.reason)}${formatBareDupExtra(bareDupData)}</span><div style="margin-top:6px"><button type="button" class="btn small" id="builderStripBareDupBtn">Убрать лишние голые механизмы</button></div></div>`
    : "";
  const frameNoticeHtml=frameDiscontinued
    ?`<div class="builder-notice" role="status"><strong>Накладка снята с производства</strong><span>Артикул ${esc(selectedFrame.code||"")} больше не выпускается и новым постам не предлагается. В этом посте накладка оставлена: изделие могло быть заложено в проект до снятия и физически существует — смета считается по ней. При желании выберите замену в поле «Накладка».</span></div>`
    :"";
  /* ⚠️ МЕХАНИЗМ СНЯТ С ПРОИЗВОДСТВА — та же приглушённая пометка, что у накладки (решение владельца
     02.09), но своим текстом: причина другая, чем «артикул пропал из каталога» (там product не
     разрешается вовсе и считать нечего). Здесь механизм разрешён в товар, удержан в посте и
     посчитан по своей цене — сообщаем, а не блокируем; сохранение остаётся по dist.valid/full.
     Перечисляем сами артикулы: снятых механизмов в посте может быть несколько. */
  const mechNoticeHtml=placedDiscontinued.length
    ?`<div class="builder-notice" role="status"><strong>Механизм снят с производства</strong><span>${esc(placedDiscontinued.map(m=>m.code||"без артикула").join(", "))} — больше не выпускается и новым постам не предлагается. В этом посте механизм оставлен: изделие могло быть заложено в проект до снятия и физически существует — смета считается по нему. При желании замените его карточкой в каталоге.</span></div>`
    :"";
  /* ⚠️ АРТИКУЛ МЕХАНИЗМА ПРОПАЛ ИЗ КАТАЛОГА — своя пометка, ОТЛИЧНАЯ от «снят с производства»
     (там товар есть и посчитан по цене). Здесь товара нет вовсе: слот удержан явным пробелом,
     чтобы не сдвинуть адреса модулей, но цену по нему взять неоткуда. Формулировку берём из
     единого состояния EPPosts.mechanismAvailability — той же, что называет позицию в смете, своде,
     КП и листе монтажника. Красная .builder-error, а не приглушённая .builder-notice: владелец
     выбрал ОБА варианта — позицию НАЗЫВАЕМ И блокируем сохранение/лист монтажника, пока пробел не
     заменён (та же форма, что у недоступной накладки frameMissing выше: по пробелу считать нечего,
     монтажный документ был бы с дырой). Снятый механизм (mechNoticeHtml) под блокировку НЕ
     подпадает — там товар и цена есть, это осознанное решение владельца от 02.09. */
  const missingMechErrorHtml=missingMechIds.length
    ?`<div class="builder-error" role="alert"><strong>Артикул механизма пропал из каталога</strong><span>${esc(missingMechIds.map(id=>EPPosts.mechanismAvailability(id,null).displayName).join(", "))} — этих артикулов больше нет в прайсе (вероятно, перезалит). Позиция оставлена явным пробелом и названа во всех документах, чтобы номера модулей не сдвинулись; цена по ней неизвестна. Пока пробел в посте, сохранение и лист монтажника заблокированы: замените позицию карточкой в каталоге или уточните артикул у поставщика.</span></div>`
    :"";
  /* mechs каталога = catalogMechs (суженное под цвет комнаты); seriesCount — сколько было ДО цвета,
     чтобы renderBuilderCatalog отличил «начинка обнулилась цветом» от «каталог не загружен».
     innardsColor — цвет накладки комнаты, которым сузили (для объяснения словами). */
  builderCtx={mechs:catalogMechs,seriesCount:mechs.length,innardsColor,mechColorMode:!!roomMechColor,keepMechs,missingMechIds,addMax,maxPostCap,remaining,frame:selectedFrame,errorHtml:finishWarnHtml+bareDupHtml+frameNoticeHtml+mechNoticeHtml+missingMechErrorHtml+builderErrorHtml(dist,selectedFrame)};
  renderBuilderCatalog();
  renderBuilderComposition(selectedFrame,builderCtx.errorHtml,light,draft);
  /* Сохранять можно, только когда сборка физически собирается (никакой механизм не шире поста
     и не «размазан» через импост) и все посты заполнены целиком. Недоступную накладку сюда не
     пускает ранний выход выше.
     ⚠️ ПРОПАВШИЙ АРТИКУЛ МЕХАНИЗМА блокирует так же, как недоступная накладка (frameMissing):
     по пробелу цену взять неоткуда, а монтажный документ был бы с дырой. Владелец выбрал ОБА
     варианта — позицию называем (баннер выше) И не даём сохранить/распечатать, пока пробел не
     заменён. Снятый с производства сюда НЕ входит: missingMechIds — только пропавшие артикулы
     (product не разрешается), keepMechs — снятые (товар и цена есть). */
  const mechMissing=missingMechIds.length>0;
  $("savePost").disabled=mechMissing||!(dist.valid&&dist.full);
  /* Лист монтажника выше уже включён (disabled=false) для разрешившейся накладки — при пропавшем
     механизме гасим обратно тем же образом, что и ветка frameMissing глушит его при недоступной
     накладке. */
  if(mechMissing)$("builderInstallSheet").disabled=true;
}

/* Выбранные модули поста. Товар выбирается КАРТОЧКОЙ в каталоге справа, поэтому строка слота
   показывает выбранное, действия («заменить» / «убрать»), поле группы света у клавиши и
   подставленный расчётом механизм. lightRows — строки групп света ЭТОГО поста (по keyIndex). */
function flatHalfPicker(item,frame,index,current){
  const photo=EPCatalog.productImage(item,{detail:true});
  const face=EPCatalog.moduleFace(item);
  const options=[["top","Верхняя"],["bottom","Нижняя"]].map(([value,label])=>{
    const [part]=EPButtonFrame.cellSlots(item,frame,1,face,value);
    const crop=photo&&EPPostImage.faceSprite(part.face);
    const thumb=crop?`<span class="slot-flat-photo" aria-hidden="true"><img src="${esc(photo)}" alt="" style="width:${crop.width}%;height:${crop.height}%;left:${crop.left}%;top:${crop.top}%"></span>`:"";
    const checked=value===(current==="bottom"?"bottom":"top");
    return `<label class="slot-flat-option"><input type="radio" name="flat-half-${index}" data-slot-flat-half="${index}" value="${value}"${checked?" checked":""}>${thumb}<span>${label}</span></label>`;
  }).join("");
  return `<fieldset class="slot-flat-picker"><legend>Половина клавиши</legend>${options}</fieldset>`;
}
function renderBuilderSlots(layout,remaining,lightRows,frame){
  const GROUP_NAME_MAX=EPBuilderSlots.GROUP_NAME_MAX;
  const byKey=new Map((lightRows||[]).map(r=>[Number(r.keyIndex),r]));
  const target=state.builder.target;
  const allowsFlatHalf=frame&&EPButtonFrame.appliesTo(frame);
  const rows=layout.map((slot,index)=>{
    const item=slot.item;
    const isTarget=target.mode==="replace"&&Number(target.index)===index;
    const row=byKey.get(index);
    const flatHalfField=allowsFlatHalf&&EPButtonFrame.buttonsOf(item)===2
      ? flatHalfPicker(item,frame,index,state.builder.slots[index]?.flatHalf) : "";
    /* Голый механизм в посте руками — законно (пост, собранный до появления расчёта), но
       предупреждаем: расчёт по группе света подставит механизм САМ, и второй такой же в
       соседнем слоте оплатится дважды. */
    const bareNote=isBareMechanism(item)
      ? `<div class="slot-bare">Голый механизм выбран вручную. Механизм за клавишей подставляет расчёт групп света — проверьте, что он не оплачен дважды.</div>` : "";
    /* Поле группы света есть ТОЛЬКО у поста, стоящего на плане. Группа — свойство места, а не
       заготовки: один шаблон ставится в три комнаты, и это три разные группы (см.
       EPPosts.placementFields). Пока поле было и у шаблона, человек заполнял его там, а
       размещение разносило одну группу по N постам — вместо N выключателей получалась проходная
       схема. Вместо поля — строка-объяснение: молча убрать ввод значило бы оставить человека
       гадать, куда он делся. */
    const placeKind=typeof controlPlaceKind==="function"?controlPlaceKind(item):(isControlPlaceItem(item)?"key":null);
    const groupField=!placeKind?""
      : state.builder.editingPlacedId
        /* maxlength — не украшение: имя группы печатается ЦЕЛИКОМ в блоке «Группы света» КП,
           листа монтажника и панели проекта, и без ограничения одно поле выдавливало соседнюю
           колонку документа. 40 знаков с запасом хватает и «Кухне», и «4.1», и «Спальня,
           бра у кровати» — а длиннее это уже не имя группы, а примечание.
           ⚠️ РЯДОМ — НОМЕР ПРОХОДНОЙ И ВЫБОР МЕХАНИЗМА (владелец 13.09). Имя — для документов, номер —
           для связи: одинаковый номер у клавиш РАЗНЫХ постов = одна проходная. Поле «Механизм» —
           ВАРИАНТ C: по умолчанию «как посчитано», но выбор руками главнее расчёта (у ведущего диммера
           селектор скрыт: сам диммер уже является силовым управляющим модулем). Оба поля тоже
           только у поста на плане (у шаблона своей проходной/механизма быть не может). Номер строго
           текстовый, как имя: <input type="number"> склеил бы «4.10» и «4.1». */
        ? `<div class="slot-keyfields"><label class="slot-group">Группа света<input type="text" data-slot-group="${index}" value="${esc(state.builder.slots[index]?.group||"")}" maxlength="${GROUP_NAME_MAX}" placeholder="например «Кухня» или «4.1»" autocomplete="off"></label>`
          +`<label class="slot-cross">№&nbsp;проходной<input type="text" data-slot-cross="${index}" value="${esc(state.builder.slots[index]?.cross||"")}" maxlength="${GROUP_NAME_MAX}" placeholder="напр. 5" autocomplete="off"></label>`
          +(placeKind==="dimmer"?"":`<label class="slot-mech">Механизм<select data-slot-mech="${index}">${mechOverrideOptions(state.builder.slots[index]?.mech||"")}</select></label>`)+`</div>`
        : `<div class="slot-group-note">Группа света и проходная задаются у поста на плане: разместите пост и укажите их там. У шаблона их нет намеренно — один шаблон в трёх комнатах это три разные группы, а не одна на три места.</div>`;
    return `<div class="builder-slot${isTarget?" is-target":""}">
      <div class="slot-number" title="${esc(moduleWord(slot.span))}">${esc(slot.label)}</div>
      <div class="slot-body">${productPicture(item,{label:item?item.name:"Элемент"})}
        <span class="slot-text"><span class="slot-code">${esc(item?.code||"без артикула")}</span>
          <span class="slot-name" title="${esc(item?.name||"")}">${esc(item?.name||`Механизм не найден (арт. ${slot.id})`)}</span>${item&&item.active===false?'<span class="slot-off">снят с производства</span>':""}${!item?'<span class="slot-gap">нет в каталоге</span>':""}
          <span class="slot-meta">${esc(moduleWord(slot.span))} · ${item?productMoney(item):"цена неизвестна"}</span></span>
        <span class="slot-actions">
          <button type="button" data-slot-replace="${index}">${isTarget?"Отменить":"Заменить"}</button>
          <button type="button" data-slot-remove="${index}" aria-label="Убрать элемент из модуля ${esc(slot.label)}">×</button>
        </span>
      </div>${flatHalfField}${groupField}<div data-light-host="${index}">${lightSlotHtml(row)}</div>${bareNote}
    </div>`;
  }).join("");
  const addRow=remaining
    ? `<div class="builder-slot is-empty"><div class="slot-number">+</div>
        <div class="slot-hint">Свободно ${esc(moduleWord(remaining))} — выберите товар карточкой в каталоге справа.</div></div>` : "";
  const host=$("builderSlots");
  host.innerHTML=rows+addRow||'<div class="slot-hint">Пост пуст — выберите первый элемент в каталоге справа.</div>';
  bindProductPictureFallbacks(host);
  host.querySelectorAll("[data-slot-remove]").forEach(button=>button.onclick=()=>{
    state.builder.slots=EPBuilderSlots.removeAt(state.builder.slots,Number(button.dataset.slotRemove));
    state.builder.target={mode:"add"};renderBuilder();
  });
  host.querySelectorAll("[data-slot-replace]").forEach(button=>button.onclick=()=>{
    const index=Number(button.dataset.slotReplace),current=state.builder.target;
    state.builder.target=(current.mode==="replace"&&Number(current.index)===index)?{mode:"add"}:{mode:"replace",index};
    renderBuilder();
  });
  /* Группа света. На ввод только ЗАПОМИНАЕМ: перерисовка на каждом символе увела бы фокус из
     поля. На change (потеря фокуса или Enter) — ТОЧЕЧНОЕ обновление того, что от группы
     зависит: подставленный механизм в строках слотов и блок состава. Набор механизмов, ёмкость
     рамки и каталог от имени группы не зависят вовсе.
     ⚠️ ПОЧЕМУ НЕ renderBuilder(). Он перерисовывал ВЕСЬ конструктор вместе с каталогом, а
     change у поля срабатывает В МОМЕНТ НАЖАТИЯ на карточку товара (mousedown уводит фокус из
     поля). Карточка, получившая mousedown, к моменту mouseup была уже выброшена из DOM —
     браузеру не на чем породить click, и ПЕРВЫЙ клик после ввода группы пропадал: человек жал
     второй раз, не понимая, почему первый не сработал. Точечное обновление ничего под курсором
     не разрушает. Заодно перестал теряться и фокус: Tab из поля группы уходил на соседний
     слот, который тут же уничтожался, и фокус падал на body.
     Поле строго текстовое: <input type="number"> превратил бы «4.10» в 4.1 и склеил бы две
     разные группы плана заказчика в одну. */
  host.querySelectorAll("[data-slot-group]").forEach(input=>{
    const index=Number(input.dataset.slotGroup);
    input.oninput=()=>{state.builder.slots=EPBuilderSlots.setGroup(state.builder.slots,index,input.value)};
    input.onchange=()=>{state.builder.slots=EPBuilderSlots.setGroup(state.builder.slots,index,input.value);refreshBuilderLighting()};
    input.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();input.blur()}};
  });
  /* Номер проходной — тем же приёмом, что имя группы: на ввод запоминаем (без перерисовки, иначе
     уводится фокус), на change точечно пересчитываем связь и подставленный механизм. Смена номера
     меняет N проходной у ДРУГИХ постов, но refreshBuilderLighting считает полный расчёт по проекту. */
  host.querySelectorAll("[data-slot-cross]").forEach(input=>{
    const index=Number(input.dataset.slotCross);
    input.oninput=()=>{state.builder.slots=EPBuilderSlots.setCross(state.builder.slots,index,input.value)};
    input.onchange=()=>{state.builder.slots=EPBuilderSlots.setCross(state.builder.slots,index,input.value);refreshBuilderLighting()};
    input.onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();input.blur()}};
  });
  /* Ручной выбор механизма (ВАРИАНТ C): select меняет значение сразу — пересчитываем связь и цену. */
  host.querySelectorAll("[data-slot-mech]").forEach(sel=>{
    const index=Number(sel.dataset.slotMech);
    sel.onchange=()=>{state.builder.slots=EPBuilderSlots.setMech(state.builder.slots,index,sel.value);refreshBuilderLighting()};
  });
  host.querySelectorAll("[data-slot-flat-half]").forEach(input=>input.onchange=()=>{
    if(!input.checked)return;
    state.builder.slots=EPBuilderSlots.setFlatHalf(state.builder.slots,Number(input.dataset.slotFlatHalf),input.value);
    const draft=builderPostDraft(frame);
    const light=lightingFor(projectPostsWithBuilder(frame));
    $("postPreview").innerHTML=assembledPostHtml(draft,{size:"lg"},light);
  });
}
/* Опции селектора ВАРИАНТА C. Значения — те же строки-роли, что принимает EPLightingGroups.roleOverrideOf
   ("" = «как посчитано»), подписи — из ROLE_LABELS расчёта (второй копии терминологии заказчика нет:
   «Инвертор», а не «перекрёстный переключатель»). «Проходной» в словах владельца = переключатель. */
function mechOverrideOptions(current){
  const L=EPLightingGroups.ROLE_LABELS,R=EPLightingGroups.ROLES;
  const choices=[["","Как посчитано"],[R.SWITCH,L[R.SWITCH]],[R.CHANGEOVER,L[R.CHANGEOVER]],[R.INVERTER,L[R.INVERTER]],[R.BUTTON,"Звонковая кнопка"]];
  const cur=String(current||"").trim().toLowerCase();
  return choices.map(([v,label])=>`<option value="${esc(v)}"${v===cur?" selected":""}>${esc(label)}</option>`).join("");
}
/* Пересчёт ТОЛЬКО групп света: строки «что подставил расчёт» в слотах и блок состава поста.
   Роль механизма зависит от числа мест группы ПО ВСЕМУ ПРОЕКТУ, поэтому считаем полный расчёт
   — но в DOM трогаем ровно два места и ни одного элемента с обработчиком. Каталог, превью,
   заполнение рамки и кнопка «Сохранить» от имени группы не зависят и остаются как есть. */
function refreshBuilderLighting(){
  if(!$("postModal").classList.contains("open"))return;
  const frame=frameProduct($("postFrameSelect").value);
  const light=lightingFor(projectPostsWithBuilder(frame));
  const draft=builderPostDraft(frame);
  const byKey=new Map((lightingRowsFor(draft,light)||[]).map(r=>[Number(r.keyIndex),r]));
  $("builderSlots").querySelectorAll("[data-light-host]").forEach(hostEl=>{
    hostEl.innerHTML=lightSlotHtml(byKey.get(Number(hostEl.dataset.lightHost)));
  });
  renderBuilderComposition(frame,builderCtx.errorHtml,light,draft);
}
/* Что расчёт подставил за клавишу — или почему не подставил. Формулировка пробела берётся из
   EPLightingGroups.GAP_TEXTS (через lightingRowsFor), своего словаря у интерфейса нет. */
function lightSlotHtml(row){
  if(!row)return"";
  if(row.missing)return `<div class="slot-light is-missing">${esc(row.missingText||"механизм не подобран")}</div>`;
  const place=row.placeCount>1?` · место ${row.placeNo} из ${row.placeCount}`:"";
  if(row.kind==="dimmer")
    return `<div class="slot-light">Ведущий диммер (управляющий модуль)${esc(place)}</div>`;
  /* Цельное изделие: расчёт МЕНЯЕТ сам артикул поста (09001→09005), отдельной цены нет — она уже в
     механизме. Показываем «в смету пойдёт …» без цены, чтобы читатель не принял замену за вторую
     позицию. Клавиша: голый механизм ЗА ней — отдельная позиция со своей ценой (как было). */
  if(row.kind==="integrated")
    return `<div class="slot-light">в смету: ${esc(row.roleLabel)} · ${esc(row.code)} · ${esc(row.name)}${esc(place)}</div>`;
  return `<div class="slot-light">${esc(row.roleLabel)} · ${esc(row.code)} · ${esc(row.name)} · ${money(row.price)}${esc(place)}</div>`;
}

/* Каталог механизмов крупными карточками, разделами по «Функциональной группе» номенклатуры.
   Перерисовывается ОТДЕЛЬНО от остального конструктора: поиск и раскрытие раздела не должны
   пересчитывать раскладку по постам (и не должны ронять фокус из поля поиска — оно снаружи). */
function renderBuilderCatalog(){
  const host=$("builderCatalog");if(!host)return;
  /* Накладки нет — фильтровать каталог не по чему. Раньше сюда доходил фантомный контекст:
     шапка обещала «Свободно N модулей», а список падал в «Каталог механизмов не загружен»
     (mechs пусты) — обещание при нуле карточек и ложная причина одновременно. Причина одна и
     та же — недоступная накладка — и она уже названа баннером в composition-хосте; здесь лишь
     тихо разъясняем, почему добавлять нечего, без вымышленных чисел. */
  if(builderCtx.frameMissing){
    /* В12: под эту комнату накладок нет ВОВСЕ (framePoolEmpty) — выбирать не из чего, поэтому «выберите
       накладку» было бы ложью; совет «измените отбор» уже звучит РОВНО раз в красной плашке, здесь лишь
       нейтрально поясняем, что добавлять некуда. frameMissing без пустого пула (артикул пропал ЛИБО
       накладку просто не выбрали) — прежнее «выберите накладку в поле»: выбор там реально есть. */
    if(builderCtx.framePoolEmpty){
      $("builderTarget").innerHTML=`Накладок под эту комнату нет<small>Добавлять механизмы некуда, пока в каталоге нет накладки под отбор комнаты.</small>`;
      host.innerHTML='<div class="catalog-empty">Под эту комнату накладок нет — добавлять механизмы некуда.</div>';
      return;
    }
    $("builderTarget").innerHTML=`Накладка не выбрана<small>Выберите накладку в поле «Накладка» — без неё каталог механизмов не отфильтровать.</small>`;
    host.innerHTML='<div class="catalog-empty">Пока накладка поста не выбрана, добавлять механизмы некуда — выберите накладку.</div>';
    return;
  }
  const target=state.builder.target;
  const replacing=target.mode==="replace"?state.builder.slots[target.index]:null;
  /* ⚠️ ДВА ПРЕДЕЛА ШИРИНЫ — РОВНО ТЕ ЖЕ, что раньше стояли на <select> слота и строке
     «добавить»: при ЗАМЕНЕ слот освобождается, поэтому предел — ёмкость поста (maxPostCap);
     при ДОБАВЛЕНИИ — наибольшее свободное место среди всех постов накладки (addMax). Без
     второго двухмодульный механизм предлагался бы там, где свободен один модуль. */
  const maxSpan=replacing?builderCtx.maxPostCap:builderCtx.addMax;
  const replaceItem=replacing?product(replacing.id):null;
  if(builderCtx.mechsMode){
    $("builderTarget").innerHTML=replacing
      ? `Заменить выбранный модуль<small>Сейчас: ${esc(replaceItem?.name||"—")}. Карточка заменит его.</small>`
      : (!builderCtx.mechs.length&&!builderCtx.framePoolEmpty)
        ? `Нет совместимых механизмов<small>Под текущие механизмы и отделку комнаты нет совместимых позиций.</small>`
        : builderCtx.addMax>0
          ? (builderCtx.occupied
            ? `Добавить механизм в пост<small>Набрано ${esc(moduleWord(builderCtx.occupied))} · можно добавить ещё до ${esc(moduleWord(builderCtx.addMax))} (макс. рамка ${builderCtx.maxCapacity}М).</small>`
            : `Выберите механизмы для поста<small>Нажмите карточку — подберём подходящую рамку (до ${builderCtx.maxCapacity}М).</small>`)
          : `Достигнут максимальный размер рамки (${builderCtx.maxCapacity}М)<small>Уберите или замените элемент слева.</small>`;
  }else{
    $("builderTarget").innerHTML=replacing
      ? `Заменить выбранный модуль<small>Сейчас: ${esc(replaceItem?.name||"—")}. Карточка заменит его.</small>`
      : builderCtx.remaining
        ? `Добавить элемент в пост<small>Свободно ${esc(moduleWord(builderCtx.remaining))}. Нажмите карточку.</small>`
        : `Рамка заполнена<small>Уберите элемент или увеличьте число модулей.</small>`;
  }
  if(!builderCtx.mechs.length){
    /* Различаем причины пустого каталога: цвет комнаты обнулил начинку, в режиме «Сначала механизмы»
       нет совместимых позиций под текущий набор/отделку комнаты (#7), либо прайс не подключён. */
    if(builderCtx.innardsColor&&builderCtx.seriesCount>0){
      host.innerHTML=`<div class="catalog-empty">${esc(builderCtx.mechColorMode?EPMechColor.emptyCatalogText(builderCtx.innardsColor):innardsEmptyText(builderCtx.innardsColor))}</div>`;
    }else if(builderCtx.mechsMode&&!builderCtx.framePoolEmpty&&byKind("mechanism").length>0){
      host.innerHTML='<div class="catalog-empty">Под текущие механизмы и отделку комнаты нет совместимых позиций.</div>';
    }else{
      host.innerHTML='<div class="catalog-empty">Каталог механизмов не загружен — проверьте, что прайс подключён.</div>';
    }
    return;
  }
  /* К14 ч.2: раздел «Клавиша» режем на простые клавиши (узкую/широкую/3М на цвет — остаются в
     «Клавиша») и клавиши с символами/диффузором (уходят в свёрнутый «Клавиши с символами» сразу
     после «Клавиша», порядок задан в EPCatalogSections.DEFAULT_ORDER). Признак «простая ли» — один,
     в EPKeyKind.isSimpleKey; нормализацию имени группы берём у EPCatalogSections.keyOf (§7.1 —
     единственный держатель ё→е/регистра), чтобы «Клавиша»/«клавиша» сошлись. */
  const keyGroupKey=EPCatalogSections.keyOf(EPKeyKind.KEY_GROUP_LABEL);
  /* К14 ч.3: осевые цельные изделия ролей switch/changeover/инвертор одной серии+цвета+ширины
     сворачиваем в одну карточку-представитель (EPAxialCard.collapse) — заказчик: «зачем это изобилие
     картинок». Признак «осевой» и «роль» берём ТЕ ЖЕ, что у resolveReplacement (EPLightingPlan.isAxialItem,
     controlRole), группу — по тем же трём признакам взаимозаменяемости, что у замены цельного изделия.
     Щелчок ставит артикул представителя, а конкретную роль по схеме подставит существующий расчёт.
     При ПОИСКЕ не сворачиваем: человек ищет конкретный артикул (19104 и т. п.) и должен его найти. */
  const axial=state.builder.query
    ?{items:builderCtx.mechs,repIds:new Set()}
    :EPAxialCard.collapse(builderCtx.mechs,{
      partOf:item=>item&&item.partRole,
      roleOf:item=>item&&item.controlRole,
      axialOf:EPLightingPlan.isAxialItem,
      spanOf:mechanismSpan,
      colorKeyOf:item=>EPMechColor.colorKey(item,{keyOf:EPCatalog.facingColorKey}),
      seriesKeyOf:item=>productSeries(item).map(s=>s.toLowerCase().trim()).sort().join("|"),
      idOf:item=>item&&item.id
    });
  builderAxialReps=axial.repIds;
  const spanOf=(typeof spanForFrame==="function"?spanForFrame:(()=>mechanismSpan))(builderCtx.frame);
  const result=EPCatalogSections.build(axial.items,{
    query:state.builder.query,
    /* Клавиша с символом/диффузором → отдельный раздел; простая и все прочие товары — по своей группе. */
    groupOf:item=>{
      const g=item&&item.functionalGroup;
      return g&&EPCatalogSections.keyOf(g)===keyGroupKey&&!EPKeyKind.isSimpleKey(item)
        ?EPKeyKind.SYMBOL_GROUP_LABEL:g;
    },
    /* Голые механизмы — отдельным разделом в самом конце: их подставляет расчёт групп света,
       вручную они нужны редко, а рядом с готовыми изделиями провоцируют двойную оплату. */
    asideOf:item=>isBareMechanism(item)?"Голые механизмы — подставляются расчётом":null
  });
  /* Поиск раскрывает разделы сам: иначе человек ищет артикул и видит свёрнутые заголовки. */
  const openAll=!!state.builder.query;
  if(!result.sections.length){
    host.innerHTML=`<div class="catalog-empty">${emptyCatalogHtml()}</div>`;return;
  }
  host.innerHTML=result.sections.map(section=>{
    const open=openAll||state.builder.openSections.has(section.key);
    const body=open
      ? `<div class="catalog-grid">${section.items.map(item=>productCardHtml(item,spanOf(item)>maxSpan)).join("")}</div>`
      : "";
    return `<section class="catalog-section">
      <button type="button" class="catalog-section-head" aria-expanded="${open?"true":"false"}" data-section="${esc(section.key)}">
        <span><span class="caret" aria-hidden="true">${open?"▾":"▸"}</span>${esc(section.label)}</span>
        <span class="catalog-section-count">${section.items.length}</span>
      </button>${body}</section>`;
  }).join("");
  bindProductPictureFallbacks(host);
  host.querySelectorAll("[data-section]").forEach(button=>button.onclick=()=>{
    const key=button.dataset.section;
    if(state.builder.openSections.has(key))state.builder.openSections.delete(key);else state.builder.openSections.add(key);
    renderBuilderCatalog();
  });
  host.querySelectorAll("[data-pick]:enabled").forEach(button=>button.onclick=()=>pickBuilderProduct(Number(button.dataset.pick)));
}
/* Карточка товара: крупное фото (detail — тот же кадр, что во взрыв-схеме), артикул, название,
   модульность и цена. Фото есть у 296 механизмов из 435 — у остальных productPicture рисует
   значок-фолбэк, высота бокса задана в CSS, поэтому сетка не рвётся. */
function productCardHtml(item,unavailable=false){
  /* Карточка-представитель свёрнутой осевой группы (К14 ч.3) несёт подпись: роль выберет схема. */
  const badge=isBareMechanism(item)?'<span class="product-card-badge">подставляется расчётом</span>'
    :builderAxialReps.has(item.id)?`<span class="product-card-badge product-card-axial">${esc(EPAxialCard.CAPTION)}</span>`:"";
  return `<button type="button" class="product-card" data-pick="${item.id}"${unavailable?" disabled":""} title="${esc(item.name||"")}${unavailable?" · Не хватает места в накладке":""}">
    ${productPicture(item,{detail:true,label:item.name})}
    <span class="product-card-code">${esc(item.code||"без артикула")}</span>
    <span class="product-card-name">${esc(item.name||"Без названия")}</span>${badge}
    <span class="product-card-meta"><span>${esc(moduleWord(mechanismSpan(item)))}</span><b>${productMoney(item)}</b></span>
  </button>`;
}
/* Пустой результат поиска объясняет причину несовместимости через resolveMissingMechanism. */
function emptyCatalogHtml(){
  const query=state.builder.query;
  if(builderCtx.mechsMode&&!builderCtx.frame){
    if(!query)return "В каталоге нет механизмов, подходящих под выбранную комнату и состав.";
    const item=findByExactCode(byKind("mechanism"),query);
    const base=`По запросу «${esc(query)}» среди доступных механизмов ничего не найдено.`;
    if(!item)return base;
    return `${base}<div class="epk-empty-found"><div class="epk-empty-lead">Артикул есть в каталоге, но не подходит к выбранной комнате или уже добавленным механизмам.</div>`
      +`<div class="epk-empty-item">${esc(item.code||"без артикула")} — ${esc(item.name||"Без названия")}</div>`
      +`<div class="epk-empty-reason">серия «${esc(productSeries(item).join(", ")||"—")}» · ${esc(moduleWord(mechanismSpan(item)))}</div></div>`;
  }
  if(!query)return "В каталоге нет механизмов, подходящих к этой накладке.";
  const reason=resolveMissingMechanism(query,builderCtx.frame);
  const base=`По запросу «${esc(query)}» среди механизмов, совместимых с этой накладкой, ничего не найдено.`;
  return reason
    ? `${base}<div class="epk-empty-found"><div class="epk-empty-lead">${esc(reason.lead)}</div>`
      +`<div class="epk-empty-item">${esc(reason.code)} — ${esc(reason.name)}</div>`
      +`<div class="epk-empty-reason">${esc(reason.reason)}</div></div>`
    : base;
}
/* Выбор карточки: заменить помеченный слот либо добавить в конец. Группа света при ЗАМЕНЕ
   сохраняется (человек меняет клавишу на другую в том же месте той же группы) — но ТОЛЬКО
   если новый механизм сам является местом управления: чем клавиша стала розеткой или
   фальшблоком, там группе стоять не на чем (см. EPBuilderSlots.replaceAt). Признак клавиши
   даёт каталог, поэтому предикат подставляет оркестратор. */
function pickBuilderProduct(id){
  /* Блок 4.2: в режиме «Сначала механизмы» слоты не обрезаются по старой рамке — проверяем лимит
     только по максимальной ёмкости совместимых рамок (addMax / maxPostCap из catalogPoolForMechs). */
  if(state.builder.buildMode==="mechs"&&typeof EPFrameMatch!=="undefined"&&EPFrameMatch){
    state.builder.frameAuto=false;
    const target=state.builder.target;
    const addSpan=mechanismSpan(product(id))||1;
    if(target.mode==="replace"&&state.builder.slots[target.index]){
      const index=Number(target.index);
      if(typeof builderCtx!=="undefined"&&builderCtx&&builderCtx.maxPostCap!=null&&addSpan>builderCtx.maxPostCap){
        toast("Этот механизм не помещается ни в одну доступную рамку");return;
      }
      state.builder.slots=EPBuilderSlots.replaceAt(state.builder.slots,index,id,keySlotKind);
    }else{
      if(typeof builderCtx!=="undefined"&&builderCtx&&builderCtx.addMax!=null&&addSpan>builderCtx.addMax){
        toast("Достигнут максимальный размер доступных рамок");return;
      }
      state.builder.slots=EPBuilderSlots.add(state.builder.slots,id);
    }
    state.builder.target={mode:"add"};
    renderBuilder();
    return;
  }
  /* Человек НАПОЛНИЛ рамку (добавил/заменил механизм) — пост больше не «нетронут»: снимаем frameAuto,
     чтобы последующая смена комнаты/числа модулей не пере-подбирала накладку под другую серию и не
     выкидывала уже добавленные механизмы (§7.1, «первое действие человека снимает флаг»). */
  state.builder.frameAuto=false;
  /* Ёмкость — ТОЙ ЖЕ функцией builderCapacity, что и в renderBuilder: от настоящей накладки, а
     не от значения селектора. Раньше здесь был второй источник (count = селектор), и при накладке
     шире селектора (09668.01/8М, селектор «5») выбор карточки фитил состав до 5 — три механизма
     уничтожались одним кликом. Второго источника ёмкости в окне быть не должно (§7.1). */
  const target=state.builder.target,capacity=builderCapacity();
  if(target.mode==="replace"&&state.builder.slots[target.index]){
    const index=Number(target.index);
    state.builder.slots=EPBuilderSlots.replaceAt(state.builder.slots,index,id,keySlotKind);
    /* Та же защита от переполнения, что стояла на смене значения слота: лишние выкидываются
       с конца, только что выбранный остаётся (EPPosts.fitMechanismIdsPreserving). */
    const deps=EPBuilderSlots.tokenDeps(state.builder.slots,{product,mechanismSpan});
    /* keepMechs — снятые механизмы, missingMechIds — пропавшие артикулы: и те и другие держим
       пробелом, иначе замена ОДНОГО слота молча уронила бы соседний удержанный (тот же дефект,
       что в renderBuilder). missingMechIds пересчитываем от актуальных слотов, а не берём из
       builderCtx: replaceAt мог только что заменить пропавший артикул реальным товаром. */
    const keepMissing=[...new Set(state.builder.slots.map(s=>Number(s.id)).filter(id=>!product(id)))];
    state.builder.slots=EPBuilderSlots.pick(state.builder.slots,
      EPPosts.fitMechanismIdsPreserving(EPBuilderSlots.tokens(state.builder.slots),
        EPBuilderSlots.allowedTokens(state.builder.slots,builderCtx.keepMechs,keepMissing),capacity,index,deps));
  }else{
    /* ДОБАВЛЕНИЕ ограничиваем оставшимся местом С УЧЁТОМ накладки (К12 ч.4): клавиша занимает свои
       прорези по spanForFrame, и добавить сверх свободных прорезей нельзя (в 22684.4 встают четыре
       клавиши 22751, пятая уже нет). Её карточка уже отключена в каталоге, но
       прямой вызов (тест/горячая клавиша) не должен переполнять пост. Старые посты этим НЕ режутся: сюда
       приходит только НОВОЕ добавление, а загрузка старого поста идёт мимо pickBuilderProduct (fromPost →
       renderBuilder). remaining не посчитан (прямой тест без builderCtx) → гейт пропускаем, прежнее поведение. */
    if(typeof builderCtx!=="undefined"&&builderCtx&&builderCtx.remaining!=null){
      const addSpan=(typeof spanForFrame==="function"?spanForFrame:(()=>mechanismSpan))(frameProduct($("postFrameSelect").value))(product(id));
      if(addSpan>builderCtx.remaining){toast("В накладке не хватает прорезей для этой клавиши");return;}
    }
    state.builder.slots=EPBuilderSlots.add(state.builder.slots,id);
  }
  state.builder.target={mode:"add"};
  renderBuilder();
}

/* Ошибка несовместимости в конструкторе (требование заказчика 3.2: показывать ПРИЧИНУ,
   не блокировать молча). Причины — из EPPosts.distributePosts: механизм шире поста либо
   сборка не делится по постам без разрыва через импост. */
function builderErrorHtml(dist,frame){
  if(!dist||dist.valid)return"";
  const parts=[];
  dist.errors.filter(e=>e.type==="too-wide").forEach(e=>
    parts.push(`Механизм «${esc(e.item?.name||"—")}» занимает ${esc(moduleWord(e.span))} — это шире поста накладки (${esc(moduleWord(e.maxCapacity))}); в такую накладку он не встанет.`));
  /* Переполнение КНОПОЧНОЙ накладки (К12 ч.4) — свой текст: прорезей меньше, чем стоящих клавиш
     (например, после замены накладки на меньшую — клавиш больше, чем прорезей). «Не делятся по постам
     через импост» тут ложь — пост один, импостов нет; говорим про прорези. */
  if(dist.errors.some(e=>e.type==="overflow")){
    if(typeof EPButtonFrame!=="undefined"&&EPButtonFrame.isButtonFrame(frame))
      parts.push("В накладке не хватает прорезей: клавиш больше, чем помещается — уберите лишние или выберите накладку больше.");
    else
      parts.push(`Механизмы не делятся по постам без разрыва через импост. Каждый пост (по ${esc(moduleWord(dist.maxCapacity))}) заполняется целиком — переставьте механизмы или смените накладку.`);
  }
  if(!parts.length)return"";
  return `<div class="builder-error" role="alert"><strong>Несовместимое сочетание</strong>${parts.map(p=>`<span>${p}</span>`).join("")}</div>`;
}
function renderBuilderComposition(selectedFrame,errorHtml="",light=null,draft=null){
  /* Тип стены берём из ЧЕРНОВИКА окна, а не из настроек проекта: кнопки теперь правят
     черновик, и подсветка активной кнопки обязана показывать выбор человека, иначе он жмёт
     «ГКЛ», а подсвеченным остаётся «бетон». */
  const wall=builderWallType();
  /* Кнопки «Тип стены» активны ВЕЗДЕ — и у поста на плане, и у шаблона/нового поста: владелец
     решил, что шаблон несёт СВОЙ тип стены и передаёт его посту при размещении. Разница только
     в подсказке: у поста на плане свой тип, у шаблона выбор доедет до будущего поста.
     ⚠️ Кнопки пишут только черновик окна (state.builder.wallType), а он при сохранении доезжает
     до поста/шаблона (см. savePostBuilder). Общей настройки стены проекта больше нет (К4б). */
  const placed=!!state.builder.editingPlacedId;
  document.querySelectorAll("#postWallType .wall-type-option").forEach(b=>{
    const on=b.dataset.wall===wall;
    b.classList.toggle("active",on);
    b.setAttribute("aria-checked",on?"true":"false");
    b.disabled=false;
  });
  const wallHint=$("postWallTypeHint");
  if(wallHint)wallHint.textContent=placed
    ?"Влияет на подбор монтажной коробки. У поста на плане — свой; при сохранении спросим, менять только в нём или во всех однотипных."
    :"Влияет на подбор монтажной коробки. Тип стены сохранится в шаблоне и перейдёт посту при размещении на плане.";
  /* Подсветка поста синхронизируется рядом с типом стены (тот же класс «настройка поста»):
     draft.backlight уже участвует в comp/цене через builderPostDraft, здесь — только UI органа. */
  renderPostBacklight();
  /* Орган «термодатчик с датчиком / без» синхронизируется рядом с подсветкой (К5б): решение уже
     участвует в comp/цене через builderPostDraft, здесь — только UI. */
  renderPostThermoSensor();
  /* Переключатели расположения и монтажного стандарта (Б8-д). typeof-страховка — как у остальных:
     стенд, вырезающий функции по одной, renderPostStandard в вырезку renderBuilderComposition не берёт. */
  if(typeof renderPostStandard==="function")renderPostStandard(selectedFrame,byKind("frame"));
  const host=$("builderComposition");if(!host)return;
  if(!selectedFrame){host.innerHTML=errorHtml||"";return;}
  const post=draft||{frameId:Number($("postFrameSelect").value),
    mechanismIds:EPBuilderSlots.toPost(state.builder.slots).mechanismIds,wallType:wall};
  const comp=postComposition(post);
  /* Суппорт, три исхода: не нужен по номенклатуре → «не требуется»; подобран → количество +
     артикул с ценой; не нашёлся → «не подобран» + отдельная приглушённая строка с причиной
     (никакой подстановки чужого суппорта). Первые два — норма, третий — пробел. Количество
     показываем так же, как у коробки ниже («N × имя · цена»): у немецко-французской
     накладки планок столько же, сколько постов, и пользователь должен видеть это в
     составе, а не только в итоговой сумме. Пустой пост (supportCount 0) — прочерк,
     как и у коробки: пока механизмов нет, обвязка не нужна. */
  const frameSeriesLabel=productSeries(selectedFrame).join(", ")||"этой серии";
  const frameMods=frameSlotCount(selectedFrame)||comp.modulesTotal||0;
  const supportRow=comp.supportNotRequired
    /* «Не требуется» — не пробел подбора, а свойство изделия (крышки IP55 садятся прямо
       в коробку): показываем обычной строкой, без пометки is-missing. */
    ? `<div class="composition-row"><span>Суппорт (планка для модулей)</span><b>не требуется</b></div>`
      +`<div class="composition-note">по номенклатуре изделие монтируется в коробку без суппорта</div>`
    : !comp.support
    ? `<div class="composition-row is-missing"><span>Суппорт (планка для модулей)</span><b>не подобран</b></div>`
      +`<div class="composition-note">подходящего суппорта серии «${esc(frameSeriesLabel)}» на ${(comp.frame&&Number(comp.frame.boxModularity))||frameMods} мод. нет в каталоге</div>`
    : !comp.supportCount
      ? `<div class="composition-row"><span>Суппорт (планка для модулей)</span><b>—</b></div>`
      /* Подобран, но заказчиком НЕ подтверждён (comp.supportAssumed): в номенклатуре у накладки
         монтажное правило есть, а артикула планки под него нет — мы взяли планку той же серии
         и модульности. Пометка «(предположительно)» стоит вплотную к артикулу и повторяет
         формулировку сметы и листа монтажника; приглушённой строкой ниже — почему так.
         Это НЕ пробел подбора (is-missing не ставим): деталь в расчёте есть, под вопросом
         только её артикул. */
      : `<div class="composition-row"><span>Суппорт (планка для модулей)</span><b>${comp.supportCount} × ${esc(comp.support.name)}${comp.supportAssumed?" (предположительно)":""} · ${money(comp.support.price)}</b></div>`
        +(comp.supportAssumed?`<div class="composition-note">артикул не подтверждён заказчиком: в номенклатуре для этой накладки указан только тип коробки и суппорта, без артикула — планка подобрана по серии и модульности</div>`:"");
  /* Коробка: количество и подпись разнесены. Точная (comp.box) → артикул с ценой.
     Стандартно-совместимый фолбэк (comp.boxFallback) → «подобрана по стандарту» + причина
     и цена приглушённой строкой. Ничего совместимого со стандартом → «не подобрана» БЕЗ
     цены (в стоимость коробка не входит), чтобы фолбэк не противоречил стандарту. */
  let boxRow;
  if(!comp.boxCount){
    boxRow=`<div class="composition-row"><span>Монтажная коробка · ${esc(WALL_STEP_LABEL[wall])}</span><b>—</b></div>`;
  }else if(comp.box){
    boxRow=`<div class="composition-row"><span>Монтажная коробка · ${esc(WALL_STEP_LABEL[wall])}</span><b>${comp.boxCount} × ${esc(comp.box.name)} · ${money(comp.box.price)}</b></div>`;
  }else if(comp.boxFallback){
    boxRow=`<div class="composition-row"><span>Монтажная коробка · ${esc(WALL_STEP_LABEL[wall])} · ${comp.boxCount} шт.</span><b>подобрана по стандарту</b></div>`
      +`<div class="composition-note">точная коробка под тип стены не найдена — в цене ${esc(comp.boxFallback.name)} · ${money(comp.boxFallback.price)}</div>`;
  }else{
    boxRow=`<div class="composition-row is-missing"><span>Монтажная коробка · ${esc(WALL_STEP_LABEL[wall])} · ${comp.boxCount} шт.</span><b>не подобрана</b></div>`
      +`<div class="composition-note">подходящей коробки для ${esc(STANDARD_GENITIVE[comp.standard]||"выбранного")} стандарта нет в каталоге</div>`;
  }
  const note=comp.approximate
    ? `<div class="composition-note">Стандарт накладки не распознан — состав приблизительный (считаем по правилу «одна коробка на накладку»).</div>`
    : "";
  /* Механизмы групп света — ОТДЕЛЬНАЯ строка состава и ОТДЕЛЬНОЕ слагаемое цены, ровно как в
     смете (estimate.js): в post.mechanismIds они не входят и входить не могут (удвоили бы
     modulesTotal и сменили бы коробку с суппортом). Что именно идёт в деньги, решает тот же
     EPEstimate.billableLighting, что и в смете, а итог — postTotalCost: «Стоимость поста» на
     этом экране обязана совпадать и со строкой сметы, и с подсказкой на плане.
     Формулировку строки собирает та же lightingRowSummary, что и карточка поста на плане: обе
     панели обязаны называть и НУЖНО, и ПОДОБРАНО — иначе пост с неподобранным механизмом
     показывает число, не совпадающее с числом мест управления. Пробел помечаем is-missing,
     как и остальные пробелы подбора в этом же составе (суппорт, коробка). */
  const lightSummary=lightingRowSummary(lightingRowsFor(post,light));
  const lightRow=lightSummary
    ? `<div class="composition-row${lightSummary.gaps?" is-missing":""}"><span>Механизмы групп света</span><b>${esc(lightSummary.text)}</b></div>`
    : "";
  /* Подсветка клавиш — ОТДЕЛЬНАЯ строка состава СРАЗУ ЗА группами света: LED читается рядом с
     механизмом, в который вставлен, и входит в ту же «Стоимость поста» ниже. Формулировку (счёт,
     цену за штуку, слова пробела) собирает та же backlightRowSummary, что и карточка с подсказкой —
     второй копии правила нет. Пробел помечаем is-missing, как суппорт/коробку/группы света. */
  const backSummary=backlightRowSummary(comp.backlight);
  const backRow=backSummary
    ? `<div class="composition-row${backSummary.gaps?" is-missing":""}"><span>Подсветка клавиш</span><b>${esc(backSummary.text)}</b></div>`
    : "";
  /* Термодатчик терморегулятора (К5а) — ОТДЕЛЬНАЯ строка состава рядом с подсветкой: датчик входит в
     «Стоимость поста» ниже и обязан быть назван, иначе цена «за датчик» без строки — тот же дефект
     «денег больше, чем позиций». Формулировку (счёт, цена, слова пробела) даёт та же
     EPThermoSensor.rowSummary, что подсказка и карточка (§7.1). Пробел («датчик нужен, а в каталоге
     нет») помечаем is-missing, как суппорт/коробку/подсветку. Гейт по comp.sensors — старый рукотворный
     состав без плана датчиков не падает. */
  const sensorSummary=comp.sensors&&(comp.sensors.items.length||comp.sensors.gaps.length)?EPThermoSensor.rowSummary(comp.sensors,{money}):null;
  const sensorRow=sensorSummary
    ? `<div class="composition-row${sensorSummary.gaps?" is-missing":""}"><span>Термодатчик</span><b>${esc(sensorSummary.text)}</b></div>`
    : "";
  /* Тот же блок «Группы света», что печатается в КП и листе монтажника: подставленные
     механизмы, реле и пробелы с причинами. Один источник — расхождению между конструктором
     и документами взяться неоткуда. */
  const lightBlock=light?lightingHtml(light,"Группы света в проекте"):"";
  host.innerHTML=`${errorHtml||""}<div class="composition-head"><strong>Состав поста</strong><span>Стандарт: ${esc(STANDARD_LABEL[comp.standard]||comp.standard)}</span></div>
    ${supportRow}${boxRow}${lightRow}${backRow}${sensorRow}
    <div class="composition-row total"><span>Стоимость поста</span><b>${moneyShown(postTotalCost(post,light))}</b></div>${note}${lightBlock}`;
  const stripBtn=$("builderStripBareDupBtn");
  if(stripBtn&&typeof EPBareDuplicate!=="undefined"&&EPBareDuplicate){
    stripBtn.onclick=()=>{
      const curDup=EPBareDuplicate.analyzePost(post,{product,lightingRows:lightingRowsFor(post,light)});
      if(!curDup.hasDuplicate)return;
      const drop=new Set(curDup.duplicates.map(d=>d.index));
      state.builder.slots=state.builder.slots.filter((_,idx)=>!drop.has(idx));
      state.builder.targetSlot=null;
      renderBuilder();
      toast(`Убрано лишних голых механизмов: ${drop.size}`);
    };
  }
}
function changePostSlotCount(){
  const count=Number($("postSlotCount").value);
  syncAutoPostName(count);   /* автоимя следует за числом модулей (isAutoPostName — одна точка, §7.1) */
  /* НОВЫЙ пост с автоматической накладкой: под новое число модулей берём накладку ТОЙ ЖЕ серии, цвета и
     стандарта, что текущая (applyAutoDefaultFrame с образцом — та же одна точка правила, §7.1), а не
     оставляем модульность открытия приклеенной сверху списка через requestedFrame. 3→4 у белой
     итальянской Neve Up даёт 09674.01 (IT), а не 09664.01 (DE). Ручной выбор человека (frameAuto=false)
     и пост на плане/шаблон не трогаются — applyAutoDefaultFrame на них no-op. */
  const cur=frameProduct($("postFrameSelect").value);
  const auto=applyAutoDefaultFrame(count,cur);
  /* Б8-к: нажатие переключателя IT/DE сняло frameAuto, но ручной СТАНДАРТ должен пережить
     смену числа модулей. Ищем только ту же серию/отделку в допустимом пуле комнаты и
     выбранном стандарте; произвольную накладку другой серии/цены не подставляем. Для
     обычной ручной накладки без standardChoice прежнее правило остаётся ниже. */
  if(!auto&&cur&&(state.builder.standardChoice==="IT"||state.builder.standardChoice==="DE")
      &&!(state.builder.verticalFrame&&typeof EPFrameOrientation!=="undefined"&&EPFrameOrientation.hasPair(cur,byKind("frame")))){
    const pool=EPCatalog.productsForRoom(byKind("frame"),builderRoomFilter());
    const same=EPCatalog.productsForRoom(pool,{
      collection:productSeries(cur)[0],frameColor:cur.frameColor||null,
      frameMaterial:cur.frameMaterial||null,frameShape:cur.frameShape||null,
      standard:state.builder.standardChoice
    });
    /* productsForRoom включает BOTH при IT/DE; универсальная накладка сбросила бы ручной
       standardChoice при renderPostStandard. Здесь нужен именно выбранный стандарт. */
    const target=same.find(f=>frameSlotCount(f)===count&&f.standard===state.builder.standardChoice);
    if(target)$("postFrameSelect").dataset.preferredFrameId=String(target.id);
    else {
      /* Нет точной накладки — возвращаем весь видимый выбор к прежней ёмкости, включая
         автоимя; extra держит её в селекторе даже при чужой серии комнаты. */
      renderPostSlotCountSelect(frameSlotCount(cur));
      $("postSlotCount").value=String(frameSlotCount(cur));
      syncAutoPostName(frameSlotCount(cur));
    }
    renderBuilder();
    return;
  }
  /* Б8: пост С ОТМЕТКОЙ «Расположить вертикально», где накладка выбрана РУКАМИ (отметка не трогает frameAuto,
     но ручной выбор поля его снял → applyAutoDefaultFrame выше no-op, auto==null), держит ориентацию и при
     смене числа модулей: под новый count берём накладку ТОЙ ЖЕ СЕРИИ и ОТДЕЛКИ, что текущая, той же
     ориентации (EPFrameOrientation.sameFacingAtCount — одно правило «та же накладка на другое число
     модулей»). Ищем по серии НАКЛАДКИ, а не по пулу КОМНАТЫ: ручную накладку могли выбрать «чужую» комнате
     (LINEA-накладка в комнате Arke), и defaultFrameForRoom дал бы 6М чужой серии — другой состав и цена.
     Сужено до накладок С ПАРОЙ (hasPair): обычную ручную накладку смена числа модулей НЕ трогает — прежнее
     поведение (ручной выбор главнее, §7.1). Нет такой накладки или кандидат не единственный → sameFacingAtCount
     даёт null, накладку не трогаем. */
  if(!auto&&cur&&state.builder.verticalFrame&&typeof EPFrameOrientation!=="undefined"&&EPFrameOrientation.hasPair(cur,byKind("frame"))){
    const target=EPFrameOrientation.sameFacingAtCount(cur,count,byKind("frame"));
    if(target)$("postFrameSelect").dataset.preferredFrameId=String(target.id);
  }
  renderBuilder();
}
/* Смена «Комнаты поста» в конструкторе (ОТДЕЛКА-ПОРЯДОК, п.3) — вынесено ФУНКЦИЕЙ, чтобы связку можно
   было проверить поведенчески (§7.2 «связки дают почти все дефекты»). Под новую комнату меняются пул
   накладок, цветовой отбор начинки и селектор модульностей (тот же collectionFramePool). У нетронутого
   поста накладку по умолчанию берём РОВНО как при открытии — БЕЗ образца и БЕЗ текущего числа модулей
   (applyAutoDefaultFrame(null,null), ближайшая к 3): смена комнаты даёт то же, что открытие сразу в этой
   комнате (п.2). Ручной выбор/шаблон/пост на плане — applyAutoDefaultFrame no-op. Ёмкость и автоимя —
   у новой накладки; пул пуст → прежняя ёмкость, имя не трогаем. */
/* К8г(2): смена варианта/комнаты у НОВОГО поста с выбранной руками накладкой, НЕ подходящей новому
   варианту → подтверждение (сброс накладки к умолчанию и ВСЕХ механизмов). Развилку (ОК/Отмена/
   подходит) держит EPRoomVariantsUi.applyBuilderVariantChange (одно правило на оба селектора, §7.1). */
function builderVariantSwitch(room,index,apply,restore){
  const nv=EPRoomVariants.list(room||{})[EPRoomVariantsUi.builderIndex(room||{},index)]||{},frame=frameProduct($("postFrameSelect").value);
  /* Б8-д: «подходит ли накладка новому варианту» судим по ВЫБРАННОМУ руками стандарту (standardChoice
     главнее стандарта комнаты) — ТЕМ ЖЕ EPPostStandard.criteriaForChoice, что и пул окна (builderRoomFilter)
     и подмена накладки при размещении (§7.1, одно правило). Иначе DE-пост в IT-варианте ТОГО ЖЕ цвета
     получал ложное подтверждение сброса механизмов. Без выбора (null) критерий комнаты как прежде → пост
     без стандарта ведёт себя байт-в-байт. EPPostStandard — window-глобал; в vm-вырезке стенда его может не
     быть → критерий комнаты, как раньше (у постов без стандарта это тождественно). */
  const crit=(typeof EPPostStandard!=="undefined"&&EPPostStandard)?EPPostStandard.criteriaForChoice(roomCatalogFilter(nv),state.builder.standardChoice):roomCatalogFilter(nv);
  /* Блок 4.2 (находка #5): в режиме «Сначала механизмы» смена комнаты/варианта не сбрасывает
     слоты и не просит лишний confirm (напр. смена цвета Linea Белая → Linea Конопляная);
     очищаем preferredFrameId, чтобы подобралась рамка новой комнаты/цвета. */
  if(state.builder.buildMode==="mechs"&&typeof EPFrameMatch!=="undefined"&&EPFrameMatch){
    $("postFrameSelect").dataset.preferredFrameId="";
    apply();
    return;
  }
  EPRoomVariantsUi.applyBuilderVariantChange({applicable:!state.builder.editingPlacedId&&!state.builder.editingTemplateId&&!state.builder.frameAuto&&!!frame,fits:EPPostVariant.placementFits(frame,crit),message:EPRoomVariantsUi.builderVariantResetMessage(frameFacingSelectionLabels(crit)),confirm:m=>confirm(m),reset:()=>{state.builder.frameAuto=true;state.builder.slots=EPBuilderSlots.fromPost({},keySlotKind)},apply,restore});
}
function changeBuilderRoom(roomId){
  state.builder.roomId=roomId;
  if(state.builder.buildMode==="mechs"&&typeof EPFrameMatch!=="undefined"&&EPFrameMatch){
    renderBuilder();
    return;
  }
  /* Б8-б: пост С ОТМЕТКОЙ держит число модулей при последовательной смене комнат, даже если
     текущая накладка промежуточной комнаты не имеет вертикальной пары (например Neve Up 4М).
     При возврате в LINEA applyAutoDefaultFrame снова найдёт вертикальную пару нужной ёмкости.
     Без отметки сохраняем прежний дефолт новой комнаты — ближайшую к 3. */
  const cur=state.builder.verticalFrame&&typeof EPFrameOrientation!=="undefined"?frameProduct($("postFrameSelect").value):null;
  /* Б8 D3: если у новой комнаты накладки ТОЙ ЖЕ модульности нет (пост на 6М переносят в Eikon Tactil, где
     только 2/3/4М), подбор с сохранением модульности даёт null и поле «Накладка» осталось бы пустым. Тогда
     идём обычным путём поста БЕЗ отметки — дефолт комнаты, ближайший к 3 (applyAutoDefaultFrame(null,null)). */
  const auto=(cur&&applyAutoDefaultFrame(frameSlotCount(cur),cur,false))||applyAutoDefaultFrame(null,null);
  const capacity=auto?frameSlotCount(auto):builderCapacity();
  renderPostSlotCountSelect(capacity);
  $("postSlotCount").value=String(capacity);
  if(auto)syncAutoPostName(frameSlotCount(auto));   /* автоимя следует за модульностью накладки новой комнаты (п.1) */
  renderBuilder();
}
async function savePostBuilder(){
  /* Проверяем сборку ПО ПОСТАМ: механизм не должен быть шире поста или «размазан» через
     импост (dist.valid), и все посты должны быть заполнены целиком (dist.full). Для
     итальянской однорядной накладки это ровно прежнее «заполните все модули». */
  const fields=EPBuilderSlots.toPost(state.builder.slots);
  const saveFrame=frameProduct($("postFrameSelect").value);
  if(!saveFrame){toast("Подберите подходящую рамку перед сохранением");return}
  const dist=EPPosts.distributePosts(fields.mechanismIds,saveFrame,{product,mechanismSpan:(typeof spanForFrame==="function"?spanForFrame:(()=>mechanismSpan))(saveFrame)});
  if(!dist.valid){toast("Несовместимое сочетание — см. причину над составом поста");return}
  if(!dist.full){toast("Заполните все модули рамки");return}
  /* Поля поста перечислены ПОИМЁННО (белый список). keyGroups/keyCrossNumbers/keyMechanisms обязаны
     быть здесь: забыть любой — значит молча потерять при сохранении группы света, связь проходной по
     номеру или ручной выбор механизма, без единой ошибки в консоли. Все три всегда той же длины, что
     mechanismIds (EPBuilderSlots.toPost), и соответствие идёт по индексу — это и есть keyIndex
     контракта модуля групп света. */
  const base={name:$("postName").value.trim()||"Пост",frameId:Number($("postFrameSelect").value),
    mechanismIds:[...fields.mechanismIds],keyGroups:[...fields.keyGroups],
    keyCrossNumbers:[...fields.keyCrossNumbers],keyMechanisms:[...fields.keyMechanisms],
    socketBoxProductId:socketBox()?.id,
    /* Галочка «ограничить начинку цветом накладки» — свойство поста (решение владельца: именно у
       поста). В белом списке base, поэтому переживает сохранение и у поста на плане
       (Object.assign(post,base)), и у шаблона (template={...base}). Старый пост без поля читается
       как «ограничение выключено» (новый дефолт) — см. openPostBuilder. */
    restrictInnardsColor:!!state.builder.restrictInnardsColor,
    /* Отметка «Расположить вертикально» (Б8) — свойство поста в белом списке base: переживает
       сохранение и у поста на плане (Object.assign(post,base)), и у шаблона (template={...base}).
       У LINEA frameId уже указывает на вертикальный двойник (toggleFrameOrientation переписал его),
       флаг хранится для ЧАСТИ 2 (перевыбор пары при смене модульности/комнаты/копировании). Старый
       пост без поля читается как «не отмечено». */
    verticalLayout:!!state.builder.verticalFrame};
  if(fields.flatHalves)base.flatHalves=fields.flatHalves;
  /* Выбранный РУКАМИ монтажный стандарт (Б8-д) — в белый список ТОЛЬКО если человек нажимал переключатель
     (standardChoice "IT"/"DE"). У старого поста и у поста, где стандарт не трогали, поля нет → пул и
     поведение по стандарту КОМНАТЫ, как прежде (openPostBuilder читает его обратно). Пишем условно, чтобы
     не навешивать поле на посты, которых правка не касалась. frameId уже указывает на накладку нужного
     стандарта (toggleStandard переписал его); standardChoice хранит сам выбор для пула окна при повторном
     открытии и для частей 2 (перенос при размещении/копировании/смене комнаты). */
  if(state.builder.standardChoice==="IT"||state.builder.standardChoice==="DE")base.standardChoice=state.builder.standardChoice;
  if(state.builder.editingPlacedId){
    const post=state.posts.find(x=>x.id===state.builder.editingPlacedId);
    /* ⚠️ ОХВАТ ПРАВКИ ТИПА СТЕНЫ СПРАШИВАЕМ ДО ЛЮБЫХ ЗАПИСЕЙ. Иначе отказ от вопроса (Esc,
       крестик, клик мимо) оставил бы пост наполовину сохранённым: имя и механизмы уже
       записаны, а стена — нет. Вопрос задаётся по посту В ТОМ ВИДЕ, КАКИМ ОН СТАНЕТ после
       сохранения (base уже применён к копии): «однотипные» — это блоки, похожие на тот, что
       человек только что собрал, а не на тот, что был до правки. */
    const next=Object.assign({},post,base);
    const wall=builderWallType();
    const wallChanged=wall!==EPPosts.postWallType(post,"solid");
    let scope="self";
    if(wallChanged){
      /* Вопрос — только когда есть из чего выбирать. Единственный в проекте блок такого
         состава менять «во всех однотипных» не из чего, и лишний диалог на самом обычном
         действии был бы чистым шумом (см. ту же логику у подтверждений повтором). */
      const twins=EPPosts.wallTypeTargets(state.posts,next,"sameType");
      if(twins.length>1){
        scope=await askWallScope(twins.length,wall);
        if(!scope)return;   /* вопрос закрыт без ответа — не сохраняем ничего, окно остаётся */
      }
    }
    Object.assign(post,base);
    if(!base.flatHalves)delete post.flatHalves;
    /* При переходе с IT/DE на универсальную накладку renderPostStandard снимает ручной выбор.
       Object.assign не удаляет старое поле: без этой строки размещённый пост продолжит
       фильтровать комнату по прежнему стандарту после сохранения. У нового/нетронутого
       поста поле по-прежнему отсутствует; явный IT/DE уже записан в base. */
    if(!Object.prototype.hasOwnProperty.call(base,"standardChoice"))delete post.standardChoice;
    /* Тип стены записываем ЯВНО каждому адресату, даже если он совпал с настройкой проекта:
       «я выбрал для этого поста бетон» — это решение о посте, и оно не должно потом уехать
       вслед за изменившимся значением проекта. Посты, у которых поля нет, продолжают читать
       проект (EPPosts.postWallType) — старые проекты этим не задеты. */
    if(wallChanged)EPPosts.wallTypeTargets(state.posts,post,scope).forEach(p=>{p.wallType=wall});
    /* ⚠️ ПОДСВЕТКА ПОСТА — из ЧЕРНОВИКА окна, ПОИМЁННО, как keyGroups: base её не несёт, а
       Object.assign(post,base) чужих полей не трогает — без этой записи черновик молча не
       доезжал бы до поста (тот самый капкан белого списка). Объект → своё переопределение
       (нормализуем, чтобы форма поля совпала с EPPosts.postBacklight). null (режим «как в
       проекте») → поле УДАЛЯЕМ: оставить старый объект значило бы, что «как в проекте» ничего
       не сбросил и пост по-прежнему переопределяет проект. Нет поля → пост следует проекту. */
    const bl=state.builder.backlight;
    if(bl&&typeof bl==="object")post.backlight={enabled:!!bl.enabled,color:bl.color||null,voltage:bl.voltage||null};
    else delete post.backlight;
    /* ⚠️ РЕШЕНИЕ ПО ТЕРМОДАТЧИКУ (К5б) — из ЧЕРНОВИКА окна, ПОИМЁННО, как подсветка: base его не несёт,
       пишем отдельно и у поста на плане (здесь), и у шаблона (ветка else — владелец 22.10 велел шаблону
       ЗАПОМИНАТЬ «без датчика»). «без датчика» → пишем "off"; «с датчиком» (режим по умолчанию) → поле
       УДАЛЯЕМ: отсутствие поля = «считать сам» (sensorsEnabled), а не застрявшее старое "off". Falsy как
       «без» не используем — пишем/читаем ровно строку "off". */
    if(state.builder.thermoSensor==="off")post.thermoSensor="off";
    else delete post.thermoSensor;
    /* Блок 4.3: перепроверяем предупреждение отделки после ручной правки — если пост теперь
       соответствует отделке комнаты (или комнаты нет), снимаем finishWarning. */
    if(typeof EPPostFinishAdapt!=="undefined"&&EPPostFinishAdapt&&typeof EPPostFinishAdapt.recheckPostWarning==="function"){
      const placedRoom=post.roomId!=null?(state.rooms||[]).find(r=>r.id===post.roomId):null;
      const nextWarn=EPPostFinishAdapt.recheckPostWarning(post,placedRoom,{
        product,frameProduct,byKind,roomCatalogFilter,
        productSeries,frameSlotCount,mechanismSpan,
        spanForFrame:typeof spanForFrame==="function"?spanForFrame:undefined
      });
      if(nextWarn)post.finishWarning=nextWarn;
      else delete post.finishWarning;
    }
    renderAll();renderProperties();renderSummary();
    toast(wallChanged&&scope==="sameType"?"Обновлён пост и все однотипные посты":"Пост на плане обновлён");
  }else{
    /* ⚠️ ШАБЛОН НЕСЁТ СВОЙ тип стены и передаёт его посту при размещении (EPPosts.placementFields).
       Общей настройки стены проекта больше нет (К4б) — остался общий дефолт «бетон» (solid).
       В шаблон пишем тип стены ТОЛЬКО как ЯВНЫЙ выбор — отличный от дефолта «бетон»; совпал с
       дефолтом — поле не пишем, тогда шаблон (и пост из него) открывается с «бетон» («нет поля =
       дефолт», то же правило, что у размещённого поста). Если шаблон уже нёс свой тип и
       пользователь его не менял — сохраняем как было. Мусор/пустое значение как отсутствие
       трактует сама placementFields при размещении. */
    const existing=state.builder.editingTemplateId;
    const prev=existing?state.templates.find(x=>x.id===existing):null;
    const template={id:existing||uid("tpl_"),...base};
    /* ⚠️ ЦВЕТ НАКЛАДКИ, ПОД КОТОРЫЙ СОБРАН ШАБЛОН (ОТДЕЛКА-ПОРЯДОК, п.5). Запоминаем ЯВНО, а не
       выводим потом каждый раз из frameId: после перезаливки прайса артикул может перестать
       разрешаться, а «под какой цвет собирали» должно пережить это и перезагрузку проекта. Пишем
       из товара по выбранной накладке; накладки без цвета в каталоге нет, но если её вдруг нет —
       поле не выдумываем (templateFrameColor тогда попробует вывести цвет из frameId). */
    const templateFrameColor=frameProduct(template.frameId)?.frameColor;
    if(templateFrameColor)template.frameColor=templateFrameColor;
    const wall=builderWallType();
    /* Общий дефолт типа стены — «бетон» (solid). С ним сравниваем, что выбор человека —
       осознанное расхождение, которое стоит запомнить в шаблоне. */
    const projectWall="solid";
    const ownWall=(wall==="solid"||wall==="hollow")&&wall!==projectWall
      ? wall
      : (prev&&(prev.wallType==="solid"||prev.wallType==="hollow")&&prev.wallType===wall?prev.wallType:null);
    if(ownWall)template.wallType=ownWall;
    /* ⚠️ РЕШЕНИЕ «без датчика» ЗАПОМИНАЕТ ШАБЛОН (владелец 22.10, вариант Б): каждый пост, поставленный
       из него на план, приходит «без датчика» (EPPosts.placementFields переносит thermoSensor, как
       wallType), а на плане его можно переключить у каждого поста отдельно. Правка шаблона уже
       размещённые посты не трогает — ровно как с типом стены (размещение одноразово копирует поле).
       Пишем ТОЛЬКО явное "off"; «с датчиком» (режим по умолчанию) — поля нет: отсутствие = «считать сам»
       (sensorsEnabled), то же правило «нет поля = дефолт», что у типа стены. Черновик при редактировании
       существующего шаблона уже несёт его thermoSensor (openPostBuilder читает src.thermoSensor), поэтому
       отдельной ветки prev, как у wallType, не нужно. */
    if(state.builder.thermoSensor==="off")template.thermoSensor="off";
    await DataService.savePost(template);state.templates=await DataService.getSavedPosts();renderTemplates();toast(existing?"Шаблон обновлён":"Пост сохранён в библиотеку");
  }
  closePostBuilder();
}
function closePostBuilder(){
  $("postModal").classList.remove("open");
  state.builder={editingTemplateId:null,editingPlacedId:null,slots:[],target:{mode:"add"},query:"",openSections:new Set(),
    snapshot:null,escArmed:null,wallType:null,backlight:null,thermoSensor:"on",roomId:null,restrictInnardsColor:false,verticalFrame:false,standardChoice:null,buildMode:"frame",prevFrameId:null,prevFrameRawId:null,prevFrameSlotsSig:null};
}
/* СЛУЧАЙНОЕ закрытие (Esc, клик мимо окна) с потерей несохранённой работы просит подтверждения
   — повтором того же действия, а не системным confirm(): своих модальных диалогов в приложении
   нет, а окно конструктора и так модальное. Нетронутый пост закрывается сразу — лишний вопрос
   на выходе из просмотра раздражал бы. Подтверждение живёт 4 секунды: «ещё раз» через минуту
   это уже не то же действие. Кнопки «Отмена» и «×» — ОСОЗНАННЫЙ отказ, они закрывают сразу.
   Возвращает true, если закрыли.
   ⚠️ ГРАНИЦЫ ОКНА СЧИТАЕТ ОБЩИЙ EPConfirmRepeat, а не эта функция. Здесь была своя копия
   «запомнили время — сравнили с окном», и вместе с копией в renumberPosts она несла один и тот
   же дефект: верхняя граница есть, НИЖНЕЙ нет. Два Esc подряд (автоповтор зажатой клавиши даёт
   их через ~30 мс) закрывали окно, пока предупреждение ещё висело на экране, — несохранённый
   пост пропадал молча. Подписи (subject) у этого действия нет намеренно: показывать здесь
   нечего, вопрос всегда один и тот же. */
const ESC_CONFIRM_MS=4000;
function requestClosePostBuilder(){
  if(!builderDirty()){closePostBuilder();return true}
  const step=EPConfirmRepeat.press(state.builder.escArmed,{now:Date.now(),maxMs:ESC_CONFIRM_MS});
  state.builder.escArmed=step.armed;
  if(step.action==="confirm"){closePostBuilder();return true}
  /* «wait» — нажатие из потока (зажатый Esc, дребезг): говорим прямо, чего ждём, иначе человек
     продолжает стучать по клавише и не понимает, почему окно не закрывается. */
  toast(step.action==="wait"
    ? "Есть несохранённые изменения — слишком быстро, нажмите Esc ещё раз, не спеша"
    : "Есть несохранённые изменения — повторите, чтобы закрыть без сохранения");
  return false;
}
/* Лист монтажника для поста в конструкторе: если правим размещённый пост — берём его
   номер/помещение, иначе пост ещё без номера («—»). */
function installSheetForBuilder(){
  const selectedFrameId=$("postFrameSelect").value;
  const selectedFrameInfo=EPPosts.frameAvailability(selectedFrameId,frameProduct(selectedFrameId));
  if(selectedFrameInfo.blocksDocuments){
    toast(`Лист монтажника недоступен: накладка ${selectedFrameInfo.statusText}. Выберите накладку.`);
    return;
  }
  const placed=state.builder.editingPlacedId?state.posts.find(x=>x.id===state.builder.editingPlacedId):null;
  const post={...builderPostDraft(selectedFrameInfo.frame),height:placed?.height,purpose:placed?.purpose};
  if(!post.mechanismIds.length){toast("Добавьте механизмы в пост");return}
  /* Группы света считаем по ПРОЕКТУ вместе с этим постом: роль механизма зависит от числа
     мест группы во всём проекте, и лист монтажника обязан показать ту же роль, что видно в
     конструкторе и в смете. */
  const light=lightingFor(projectPostsWithBuilder(selectedFrameInfo.frame));
  /* Галочки листа (К11-3в) — те же, что у листа на проект: один accessor installSheetOptions() (§7.1).
     Передаём их и в buildPostSheet (гасит артикулы), и в openInstallSheet/lightingHtml (гасит цены),
     чтобы лист одного поста слушался окна ровно так же, как лист проекта. «План с номерами» у листа
     одного поста нет (planBlockHtml не передаём), поэтому галочка plan здесь ни на что не влияет. */
  const options=installSheetOptions();
  openInstallSheet({posts:[buildPostSheet(post,light,options)],subtitle:"Помодульная раскладка поста",
    options,lightingHtml:lightingHtml(light,"Группы света в проекте",options)});
}
$("newPostBtn").onclick=()=>openPostBuilder();
$("closePostModal").onclick=$("cancelPost").onclick=closePostBuilder;
$("savePost").onclick=savePostBuilder;$("postSlotCount").onchange=changePostSlotCount;
/* Человек выбрал накладку руками (через EPPicker — он ставит value и шлёт change) → накладка больше НЕ
   автоматическая: смена комнаты/числа модулей её не перетрёт (applyAutoDefaultFrame, §7.1, требование
   «ручной выбор, годный для комнаты, не перетирать»). */
$("postFrameSelect").onchange=()=>{state.builder.frameAuto=false;renderBuilder()};
/* Смена «Комнаты поста» — вся логика в changeBuilderRoom (вынесена, чтобы связку проверял тест). */
$("builderRoomSelect").onchange=e=>{const roomId=e.target.value||null;builderVariantSwitch((state.rooms||[]).find(r=>r.id===roomId),0,()=>{state.builder.variantIndex=0;changeBuilderRoom(roomId)},renderBuilderRoomSelect)};
/* Галочка «ограничить цветом накладки» (решение владельца 16.09): меняет только цветовой отбор
   начинки — накладка и раскладка те же, достаточно перерисовать конструктор (renderBuilder
   пересчитает catalogMechs). */
$("builderRestrictColor").onchange=e=>{state.builder.restrictInnardsColor=e.target.checked;renderBuilder()};
/* Отметка «Расположить вертикально» (Б8) — вся логика в toggleFrameOrientation (переписывает frameId
   на двойник нужной ориентации у накладки с парой; у остальных просто хранит флаг). Вынесена функцией,
   чтобы связку проверял поведенческий тест (§7.2 «связки дают почти все дефекты»). */
$("verticalFrameCheck").onchange=e=>toggleFrameOrientation(e.target.checked);
/* Переключатель РАСПОЛОЖЕНИЯ (Б8-д, заказчик 11.11) — видимый орган вместо скрытого #verticalFrameCheck.
   Обе кнопки зовут ту же toggleFrameOrientation (логика Б8, §7.1 — одно место правила), «Вертикально» =
   checked. Позиции расположения всегда доступны (свободный флаг у накладки без пары), поэтому disabled не
   проверяем. */
document.querySelectorAll("#postOrientMode .wall-type-option").forEach(b=>b.onclick=()=>{
  toggleFrameOrientation(b.dataset.orient==="vertical");
});
/* Переключатель МОНТАЖНОГО СТАНДАРТА (Б8-д) — заменяет накладку на двойник другого стандарта той же
   отделки (toggleStandard → EPPostStandard.frameForStandard, одно правило двойника). Недоступную позицию
   (двойника в этой отделке нет, или накладка BOTH/не выбрана) renderPostStandard гасит через disabled —
   нажатие по ней браузер не доставит, и toggleStandard к тому же сам выходит, если target null. */
document.querySelectorAll("#postStandardMode .wall-type-option").forEach(b=>b.onclick=()=>{
  toggleStandard(b.dataset.standard);
});
/* Блок 4.2: переключатель порядка сборки («От рамки» / «Сначала механизмы»). */
document.querySelectorAll("#postBuildMode .wall-type-option").forEach(b=>b.onclick=()=>{
  setBuildMode(b.dataset.buildMode);
});
/* Поиск по каталогу конструктора перерисовывает ТОЛЬКО карточки: поле ввода лежит снаружи
   #builderCatalog, поэтому фокус и каретка на месте, а раскладка по постам не пересчитывается. */
$("builderSearch").oninput=e=>{state.builder.query=e.target.value;renderBuilderCatalog()};
/* Тип стены ПОСТА — ЧЕРНОВИК ОКНА, а не мгновенная правка проекта. Кнопка писала прямо в
   EP_DATA.settings.wallType и тут же звала scheduleSave(): человек открывал ОДИН пост, менял
   стену — и подбор коробки уезжал у ВСЕХ постов проекта, включая посты другой накладки и
   другого состава; «Отмена» это не откатывала, потому что проект уже был сохранён.
   Теперь кнопка меняет только черновик; куда правку применить — решает сохранение
   (savePostBuilder → askWallScope у поста на плане, запись в шаблон у шаблона/нового поста).
   Смету отсюда не пересчитываем и проект не сохраняем: пока не нажато «Сохранить», в проекте
   ничего не изменилось. У шаблона и нового поста черновик тоже правится (владелец: шаблон
   несёт свой тип стены) — прежнего запрета «только у поста на плане» здесь больше нет. */
document.querySelectorAll("#postWallType .wall-type-option").forEach(b=>b.onclick=()=>{
  state.builder.wallType=b.dataset.wall;renderBuilder();
});
/* Подсветка ПОСТА — ЧЕРНОВИК окна, ровно как тип стены: кнопки правят только
   state.builder.backlight, применяет — сохранение (savePostBuilder). Проект отсюда не трогаем.
   Три режима: «как в проекте» (null — переопределения нет), «выключить у поста» (объект
   enabled:false) и «своя подсветка» (объект enabled:true). Для «своей» цвет/напряжение сеем из
   уже выбранного черновика → проектной настройки → первого варианта КАТАЛОГА
   (backlightCatalogOptions), чтобы переопределение сразу было осмысленным, а не пустым. */
document.querySelectorAll("#postBacklightMode .wall-type-option").forEach(b=>b.onclick=()=>{
  const mode=b.dataset.backlight;
  if(mode==="project")state.builder.backlight=null;
  else if(mode==="off")state.builder.backlight={enabled:false,color:null,voltage:null};
  else{
    const cur=state.builder.backlight,proj=EP_DATA.settings.backlight||{},{colors,volts}=backlightCatalogOptions();
    state.builder.backlight={enabled:true,
      color:(cur&&cur.color)||proj.color||colors[0]||null,
      voltage:(cur&&cur.voltage)||proj.voltage||volts[0]||null};
  }
  renderBuilder();
});
/* Цвет/напряжение переопределения — пишем в черновик только когда действует режим «своя
   подсветка»; renderBuilder пересчитывает состав и «Стоимость поста» с новым LED. */
$("postBacklightColor").onchange=e=>{
  if(state.builder.backlight&&state.builder.backlight.enabled)state.builder.backlight.color=e.target.value||null;
  renderBuilder();
};
$("postBacklightVoltage").onchange=e=>{
  if(state.builder.backlight&&state.builder.backlight.enabled)state.builder.backlight.voltage=e.target.value||null;
  renderBuilder();
};
/* Термодатчик ПОСТА (К5б) — ЧЕРНОВИК окна, как подсветка: кнопки правят только
   state.builder.thermoSensor ("on"/"off"), применяет сохранение (savePostBuilder). renderBuilder
   пересчитывает состав и «Стоимость поста» с учётом решения (через builderPostDraft → comp.sensors). */
document.querySelectorAll("#postThermoMode .wall-type-option").forEach(b=>b.onclick=()=>{
  state.builder.thermoSensor=b.dataset.thermo==="off"?"off":"on";
  renderBuilder();
});
/* Клик мимо окна — такое же СЛУЧАЙНОЕ закрытие, как Esc: с несохранёнными правками просит
   повтора (см. requestClosePostBuilder), а не выбрасывает собранный пост молча. */
$("postModal").onclick=e=>{if(e.target===$("postModal"))requestClosePostBuilder()};
/* «Лист монтажника» в окне поста (К11-3в) ОТКРЫВАЕТ то же окно выбора галочек, что кнопка в шапке;
   печатает — «Открыть лист» в окне (здесь — один этот пост). Кнопка в состоянии disabled (накладка не
   разрешилась, п.7) onclick не шлёт — окно не откроется. */
$("builderInstallSheet").onclick=()=>openInstallSheetWindow({target:"post",print:installSheetForBuilder});

/* builderRoomFilter возвращаем не для прямого вызова из app.js, а потому что общий frameFacingHintText
   остался в app.js (его зовёт и «Подобрать накладку», см. раздел про общий код выше) и обращается к
   builderRoomFilter — переехавшему сюда. Без возврата у app.js его нет: ReferenceError на открытии поста. */
return {openPostBuilder,renderPostSlotCountSelect,requestClosePostBuilder,builderRoomFilter};
}

/* Двойной экспорт: браузеру — namespace (сборщика нет, PLAN 2.2), Node — module.exports для автотестов. */
const api = { attach };
if (typeof window !== "undefined") window.EPPostBuilder = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})();

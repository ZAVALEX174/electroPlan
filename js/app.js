(() => {
"use strict";
const $=id=>document.getElementById(id);
const canvas=$("canvas"), hover=$("hoverCard"), props=$("properties");
const canvasScroll=document.querySelector(".canvas-scroll");
const projectDefaults=structuredClone(EP_DATA.settings);
const state={
  /* Вид холста (бесконечное поле): scale — масштаб, panX/panY — смещение вида в
     пикселях экрана. Мировые координаты объектов = прежние координаты холста, поэтому
     старые проекты открываются без пересчёта. Экран↔мир — через EPViewport. */
  tool:"select",scale:1,panX:0,panY:0,pending:null,selected:null,
  products:[],baseProducts:[],catalogSnapshot:null,templates:[],devices:[],posts:[],rooms:[],walls:[],autoWalls:[],wallPoints:[],planLoaded:false,
  /* «поколение подложки»: счётчик меняется при КАЖДОЙ смене фона — загрузке нового
     чертежа (applyImportedPlan) и сбросе (clearPlan). Долгая операция запоминает его
     до первого await и сверяется после — так гонка «убрал/сменил план во время
     распознавания» не портит комнаты/стены и не включает кнопки мимо updatePlanUi. */
  planToken:0,
  /* линии разметки помещений — отдельный слой (решение владельца): не смешиваются
     ни с ручными стенами (walls), ни с автообрисовкой (autoWalls). roomLinePoints —
     точки текущей рисуемой цепочки, roomLineIds — id её сегментов (для Backspace),
     roomLineHover — подсвеченная точка притяжения курсора. */
  roomLines:[],roomLinePoints:[],roomLineIds:[],roomLineHover:null,
  /* Память полей исчезнувших авто-комнат (В15): удалили стену — комната исчезла вместе с введёнными
     полями, перерисовали — вернулась с ними же. Правило жизни памяти — в EPRoomCarry.reconcile, а
     хранится она здесь (и в снимке проекта: переживает автосейв/перезагрузку между удалением и
     перерисовкой). [{polygon, fields}]. Сбрасывается при «Очистить всё» и «Очистить разметку». */
  roomFieldMemory:[],
  /* режимы разметки (решение владельца): переключатели в панели инструментов.
     orthoMode — рисовать строго ортогонально (Shift временно инвертирует режим);
     snapGrid  — привязывать точки к узлам сетки (магниты к линиям работают всегда);
     gridStep  — шаг сетки, px: влияет и на привязку, и на фоновую сетку холста. */
  orthoMode:true,snapGrid:true,gridStep:EPConfig.gridDefault,
  planVisibility:"show",   /* видимость подложки: show | dim | hide (Этап 1) */
  floors:[],planBox:null,
  planRotation:0,          /* угол поворота подложки, градусы [0,360) (Б3, ч.1): вращается только фон */
  /* ВИД-подход к повороту всего плана (Б3, ч.2а): мировые координаты стен/комнат/постов/разметки
     НЕ меняются никогда — вращается только ВИД холста. worldAngle — скаляр угла мира, градусы
     [0,360); applyView домножает CSS-трансформацию #canvas на rotate(worldAngle). rotateTarget —
     что вращают органы поворота: "image" (только чертёж-фон, поведение части 1) | "world" (весь
     план). Старый проект без полей → worldAngle 0, rotateTarget "image" (обратная совместимость). */
  worldAngle:0,rotateTarget:"image",
  pxPerMeter:null,scaleSegment:null,scalePoints:[],
  /* Конструктор поста. slots — механизм ВМЕСТЕ с группой света клавиши (js/builderSlots.js):
     параллельный массив групп разъехался бы на первой же перестановке или фильтрации набора.
     target — что сделает следующая выбранная карточка каталога (добавить / заменить слот N),
     query — строка поиска, openSections — какие разделы каталога раскрыты (по умолчанию все
     свёрнуты — прямая просьба заказчика 24.08).
     snapshot — подпись поста на момент открытия окна (есть ли что терять при закрытии),
     escArmed — взвод подтверждения на закрытие (EPConfirmRepeat): закрытие с несохранёнными
     правками требует ВТОРОГО, осознанного нажатия — см. requestClosePostBuilder.
     wallType — ЧЕРНОВИК типа стены редактируемого поста. Раньше кнопки «Тип стены» писали
     прямо в EP_DATA.settings.wallType и тут же сохраняли проект: правка у одного поста
     меняла подбор коробки у ВСЕХ постов проекта и не откатывалась «Отменой». Теперь правка
     живёт в черновике до «Сохранить» — как имя, накладка и слоты. */
  builder:{editingTemplateId:null,editingPlacedId:null,slots:[],target:{mode:"add"},query:"",openSections:new Set(),
    /* roomId — КОМНАТА, ПОД КОТОРУЮ собираем пост (ОТДЕЛКА-ПОРЯДОК, п.3): её задают ДО сборки, и по
       ней сужаются и накладки, и начинка. Для нового поста — выбор в селекторе «Комната»; для поста
       на плане — комната поста. restrictInnardsColor — галочка поста (решение владельца 16.09):
       ВКЛЮЧАЕТ ограничение начинки цветом накладки. По умолчанию ВЫКЛЮЧЕНА — начинка любого цвета
       (у 169 из 181 цвета накладок начинки того же цвета не существует, поэтому дефолт — без
       ограничения). Накладку галочка не трогает; это свойство поста, переживает сохранение. */
    snapshot:null,escArmed:null,wallType:null,backlight:null,roomId:null,restrictInnardsColor:false,verticalFrame:false,standardChoice:null,buildMode:"frame",prevFrameId:null,prevFrameRawId:null,prevFrameSlotsSig:null}
};
const uid=p=>p+Date.now().toString(36)+Math.random().toString(36).slice(2,7);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
/* Все суммы в приложении хранятся в базовой валюте каталога (евро прайса VIMAR).
   money() отвечает только за ПРЕДСТАВЛЕНИЕ: если выбраны рубли и известен курс,
   сумма пересчитывается на лету. Сами цены товаров не переписываются никогда —
   иначе повторная конвертация после смены курса накапливала бы ошибку. */
const baseCurrency=()=>EP_DATA.settings.currency||"EUR";
function displayCurrency(){
  const d=EP_DATA.settings.displayCurrency||baseCurrency();
  /* без курса показывать рубли нечестно — откатываемся на евро */
  return (d==="RUB"&&!(EP_DATA.settings.eurRate>0))?baseCurrency():d;
}
function displayRate(){
  if(displayCurrency()===baseCurrency())return 1;
  /* пересчёт в рубли идёт по ЭФФЕКТИВНОМУ курсу (курс ЦБ + надбавка) — единая
     формула в EPRates.effectiveRate, а не копия здесь. ||1 — страховка на случай
     нулевого курса (displayCurrency сюда с RUB без курса не пустит). */
  return EPRates.effectiveRate(EP_DATA.settings)||1;
}
/* moneyShown форматирует число, УЖЕ переведённое в валюту показа (курс не применяет повторно).
   money() переводит базовую цену в валюту показа и форматирует. Нужны оба: суммы каталога хранятся
   в евро и идут через money(), а числа итогов/НДС (EPEstimate.totalsShown/vatShown) приходят уже в
   валюте показа и округлёнными — их форматирует moneyShown, иначе курс умножился бы дважды.
   ⚠️ Правило округления ЗДЕСЬ НЕ ДУБЛИРУЕТСЯ — одна точка EPEstimate.roundShown (К7, решение
   владельца 20.10): рубли — ЦЕЛЫЕ, без копеек (формат без «,00», сырая цена каталога — ВВЕРХ до
   рубля; числа итогов приходят уже целыми); евро — round2 до копейки, формат с 2 знаками, как было. */
const moneyShown=(n)=>{
  const cur=displayCurrency(),rub=cur==="RUB";
  return new Intl.NumberFormat("ru-RU",{
    style:"currency",currency:cur,
    minimumFractionDigits:rub?0:2,maximumFractionDigits:rub?0:2
  }).format(EPEstimate.roundShown(n,cur,"up"));
};
const money=(n)=>moneyShown((Number(n)||0)*displayRate());
/* Курс печатаем с 4 знаками, но дробную часть — через ЗАПЯТУЮ: в русском документе
   «92,5000 ₽», а не «92.5000 ₽» (интерфейс и КП идут заказчику). */
const rubRate=n=>(Number(n)||0).toFixed(4).replace(".",",");
const product=id=>state.products.find(x=>Number(x.id)===Number(id));
const byKind=kind=>state.products.filter(x=>x.kind===kind&&x.active);
/* Снятые с производства позиции вида (active===false) — ЗАПАС для автоподбора детали поста (Д2):
   их видит только двухпроходный EPCatalogPool.pick (сначала активные, снятые — если активной нет),
   а в списки ВЫБОРА (byKind) они не попадают — новым постам снятое не предлагаем. */
const byKindOff=kind=>state.products.filter(x=>x.kind===kind&&x.active===false);
/* Разумный фолбэк-подрозетник (для хранения socketBoxProductId и крайних случаев):
   самая универсальная коробка. Логика — в чистом EPPostFit (js/postfit.js). */
const socketBox=()=>EPPostFit.socketBox(byKind("socket_box"));
const frameProduct=id=>product(id);
/* Чистая доменная логика каталога (модули/серии/совместимость/рамки/картинки)
   вынесена в js/catalog.js (EPCatalog) — PLAN 2.1; берём её алиасами. Accessor'ы
   product/byKind над state и генерация HTML/DOM остаются в этом файле. */
const {moduleWord,mechanismSpan,productSeries,compatibleMechanisms,frameSlotCount,frameSlotOptions,defaultPostName,productImage,frameOpening,frameOpenings,moduleFace}=EPCatalog;
const productMoney=item=>money(item?.price);
const productOptionLabel=item=>`[${item?.code||"без артикула"}] ${item?.name||"Без названия"} — ${productMoney(item)}`;
const mechanismModulesTotal=ids=>ids.reduce((sum,id)=>sum+mechanismSpan(product(id)),0);
/* Разделы механизмов в конструкторе строит EPCatalogSections по «Функциональной группе»
   номенклатуры. Прежний mechanismOptions группировал <option> по categoryId, а его ставит
   эвристика classify() по названию — её разделы расходятся с теми, которыми думает заказчик
   («управление светом» размазано по пяти категориям). Вместе с <select> в слотах убран и он. */
function frameOptions(items,selectedId){
  const groups=new Map();
  items.forEach(item=>{
    const label=productSeries(item).join(", ")||"Другие серии";
    if(!groups.has(label))groups.set(label,[]);
    groups.get(label).push(item);
  });
  /* Неактивную (снятую с производства) накладку помечаем прямо в подписи опции: в списке она
     оказывается только как УЖЕ стоящая в посте (byKind её отфильтровал), и человек должен видеть,
     что предлагать её новым постам нельзя. Состояние и формулировка — из того же
     EPPosts.frameAvailability, что кормит документы. */
  return [...groups].map(([label,products])=>`<optgroup label="${esc(label)}">${products.map(item=>{
    const availability=EPPosts.frameAvailability(item.id,item);
    return `<option value="${item.id}" ${Number(item.id)===Number(selectedId)?"selected":""}>${esc(productOptionLabel(item))}${availability.discontinued?` — ${esc(availability.statusText)}`:""}</option>`;
  }).join("")}</optgroup>`).join("");
}
/* Логика сборки поста (стоимость, упаковка механизмов в рамку) вынесена в
   js/posts.js (EPPosts) — PLAN 2.1; здесь тонкие обёртки с доступом к каталогу,
   как buildEstimate() над EPEstimate. */
const fitMechanismIds=(ids,items,capacity)=>EPPosts.fitMechanismIds(ids,items,capacity,{product,mechanismSpan});
const fitMechanismIdsPreserving=(ids,items,capacity,pinnedIndex)=>EPPosts.fitMechanismIdsPreserving(ids,items,capacity,pinnedIndex,{product,mechanismSpan});
/* Ширина механизма С УЧЁТОМ накладки — ОДИН шов (К12 ч.4). После переделки по словам заказчика (15.10)
   клавиша 22751 в кнопочной накладке Flat НЕ раздувается: одна клавиша = одна прорезь, как любой
   1-модульный механизм, поэтому EPButtonFrame.spanIn сейчас тождествен базовой ширине. Шов сохранён
   осознанно — ширина с учётом накладки идёт через ОДНО место (эту обёртку над spanIn и mechanismSpan):
   станет правило снова нетривиальным, менять придётся только spanIn, а не потребителей ёмкости/раскладки.
   Смета поста (postDeps ниже) намеренно на «голом» mechanismSpan: число мест/механизмов и цена по
   решению владельца не меняются. */
const spanForFrame=frame=>item=>(typeof EPButtonFrame!=="undefined"?EPButtonFrame.spanIn(item,frame,mechanismSpan(item)):mechanismSpan(item));
/* Единственная формулировка «фото нет» — одна на карточку каталога и на плитку мастера подбора
   отделки (§7.1). Держим её ЗДЕСЬ, а не копией в каждой разметке: раньше карточка писала «Нет
   фото», а мастер — «без фото», и владелец видел две разные фразы про одно и то же. */
const NO_PHOTO_LABEL="Нет фото";
function productPicture(item,{className="",detail=false,label="",eager=false,style=""}={}){
  const imageUrl=productImage(item,{detail});
  /* Нет фото → рисуем значок товара (item.icon) и подпись NO_PHOTO_LABEL, чтобы отсутствие снимка
     читалось как «фото просто нет», а не «картинка сломалась» (владелец принял голубой квадрат
     с крохотным значком за баг). Подпись даём ТОЛЬКО когда фото реально нет: иначе она осталась
     бы в разметке товаров с фото (пусть и скрытая CSS) — а тест «у товара с фото надписи нет»
     и есть страховка от этого. В тесных местах (слоты сборки, список накладок) подпись прячется
     через CSS, значок остаётся, а title даёт ту же подсказку по наведению. */
  const noPhoto=!imageUrl;
  return `<span class="product-picture ${className}${imageUrl?" has-image":""}"${noPhoto?` title="${NO_PHOTO_LABEL}"`:""}${style?` style="${esc(style)}"`:""}>
    ${imageUrl?`<img src="${esc(imageUrl)}" alt="${esc(label||item?.name||"Изображение товара")}" loading="${eager?"eager":"lazy"}" decoding="async" data-product-picture>`:""}
    <span class="product-picture-fallback" aria-hidden="true"><span class="product-picture-glyph">${esc(item?.icon||"?")}</span>${noPhoto?`<span class="product-picture-nophoto">${NO_PHOTO_LABEL}</span>`:""}</span>
  </span>`;
}
/* Плитка-миниатюра мастера подбора отделки. Своя вёрстка (плитка узкая, каталожный глиф не нужен),
   но подпись «фото нет» — общая с карточкой (NO_PHOTO_LABEL, §7.1), чтобы формулировки не разошлись.
   Ошибку загрузки картинки ловит bindProductPictureFallbacks (снимает has-image → показывает фолбэк),
   как у карточек каталога. */
function framePickThumb(imageUrl,alt){
  return imageUrl
    ?`<span class="product-picture frame-pick-thumb has-image"><img src="${esc(imageUrl)}" alt="${esc(alt)}" loading="lazy" decoding="async" data-product-picture><span class="product-picture-fallback" aria-hidden="true">${NO_PHOTO_LABEL}</span></span>`
    :`<span class="product-picture frame-pick-thumb"><span class="product-picture-fallback" aria-hidden="true">${NO_PHOTO_LABEL}</span></span>`;
}
function bindProductPictureFallbacks(root){
  root.querySelectorAll("img[data-product-picture]").forEach(img=>{
    img.addEventListener("error",()=>img.closest(".product-picture")?.classList.remove("has-image"),{once:true});
  });
}
/* Кастомный список EPPicker (js/picker.js) заменяет нативные <select> накладки и слотов
   на строки с миниатюрой товара. Виджет — надстройка над скрытым <select> (носитель
   значения), поэтому логику выбора менять не пришлось. Данные строки готовит оркестратор:
   money()/esc()/productPicture() остаются здесь (конвенции 3–5), виджет лишь размещает
   готовые куски. meta возвращает null для пустой опции («Убрать элемент»/плейсхолдер) —
   её виджет рисует простой строкой без картинки. */
function pickerMeta(value){
  const item=product(value);if(!item)return null;
  /* Снятую с производства позицию помечаем ТЕМ ЖЕ правилом EPPosts.frameAvailability, что кормит документы и поле «Накладка»: текст пометки готовит оркестратор, виджет про каталог не знает. Активный товар — discontinued:false, строка/кнопка прежние. */
  const av=EPPosts.frameAvailability(item.id,item);return{
    picture:productPicture(item,{label:item.name}),
    code:item.code||"без артикула",
    name:item.name||"Без названия",
    priceText:productMoney(item),
    metaText:item.kind==="mechanism"?moduleWord(mechanismSpan(item)):"",
    searchText:`${item.code||""} ${item.name||""}`,discontinued:av.discontinued,statusText:av.discontinued?av.statusText:""
  };
}
/* opts = {emptyContext, resolveMissing} — доменный контекст пустого поиска (что искали
   и как объяснить отсеянный артикул). Виджет про каталог не знает, поэтому строки и
   действие готовит оркестратор (renderBuilder передаёт свой контекст на каждый select). */
function enhancePicker(selectEl,opts={}){
  EPPicker.enhance(selectEl,{
    esc,meta:pickerMeta,
    searchPlaceholder:"Поиск по артикулу или названию",
    onRender:root=>bindProductPictureFallbacks(root),
    emptyContext:opts.emptyContext,
    resolveMissing:opts.resolveMissing
  });
}
/* Точное совпадение с артикулом (регистронезависимо, без крайних пробелов). Точность
   важна: подсказку про отсеянный товар показываем ТОЛЬКО на полный артикул, иначе она
   лезла бы на любой частичный ввод названия. null — если такого артикула нет вовсе. */
function findByExactCode(items,query){
  const q=String(query==null?"":query).trim().toLocaleLowerCase("ru-RU");
  if(!q)return null;
  return items.find(it=>String(it.code||"").trim().toLocaleLowerCase("ru-RU")===q)||null;
}

function toast(text){const e=$("toast");e.textContent=text;e.classList.add("show");setTimeout(()=>e.classList.remove("show"),1800)}
/* Подбор коробки/суппорта — тонкие обёртки над чистым EPPostFit (js/postfit.js):
   даём ему активные коробки/суппорты из state, ёмкость накладки и тип стены проекта.
   findBox — точная коробка (стандарт + тип стены + типоразмер); fallbackBox —
   стандартно-совместимый фолбэк (тип стены как приоритет); оба не противоречат стандарту.
   Хелперы модуля берут стандарт накладки из поля товара (проставлено при загрузке
   каталога из колонки standard прайса) и серию через productSeries. */
/* Тип стены по умолчанию для поста, которому его не задавали. Раньше это была настройка ПРОЕКТА
   (EP_DATA.settings.wallType); с К4б её из панели убрали — стена живёт только у поста, а общий
   дефолт для поста без своей стены всегда «бетон» (solid). Старые проекты от этого не страдают:
   при открытии их постам стену проекта проставляет EPPosts.applyProjectWallToPosts. */
const wantedWall=()=>"solid";
/* Все автоподборы детали идут через EPCatalogPool.pick: активные главнее, снятые — запас (Д2). */
const findBox=({frame,standard,modules,wallType}={})=>EPCatalogPool.pick(boxes=>EPPostFit.findBox({
  boxes,frame,standard,modules,frameModules:frameSlotCount(frame),wantedWall:wallType||wantedWall()}),byKind("socket_box"),byKindOff("socket_box"),b=>!!b);
const fallbackBox=({frame,standard,modules,wallType}={})=>EPCatalogPool.pick(boxes=>EPPostFit.fallbackBox({
  boxes,frame,standard,modules,frameModules:frameSlotCount(frame),wantedWall:wallType||wantedWall()}),byKind("socket_box"),byKindOff("socket_box"),b=>!!b);
/* box — подобранная коробка поста: по правилу заказчика её артикул (71001/71701) задаёт
   тип суппорта (602/603). Пробрасываем в чистый EPPostFit.findSupport. */
/* isFound суппорта: подбор «состоялся», если есть планка ИЛИ она посту НЕ нужна (крышки IP55 —
   NONE означает «не требуется», а не «не нашли»; иначе запас из снятых подставил бы лишнюю планку). */
const supportFound=(r,frame)=>!!(r&&r.support)||!EPPostFit.supportRequired(frame);
const findSupport=({frame,standard,modules,box}={})=>EPCatalogPool.pick(supports=>EPPostFit.findSupport({
  supports,frame,standard,modules,frameModules:frameSlotCount(frame),seriesOf:productSeries,box}),byKind("support"),byKindOff("support"),s=>supportFound({support:s},frame));
/* resolveSupport — тот же подбор, но с признаком «артикул подобран нами, заказчиком не
   подтверждён» (assumed): состав поста несёт его дальше в смету, лист монтажника и панель
   состава, где он печатается пометкой «(предположительно)». */
const resolveSupport=({frame,standard,modules,box}={})=>EPCatalogPool.pick(supports=>EPPostFit.resolveSupport({
  supports,frame,standard,modules,frameModules:frameSlotCount(frame),seriesOf:productSeries,box}),byKind("support"),byKindOff("support"),r=>supportFound(r,frame));
/* Подбор аксессуара-подсветки под механизм — чистое правило ПО ТИПУ КЛАВИШИ
   (EPBacklightPick.pick, ОЗ-1): класс клавиши + напряжение + цвет → артикул светодиода.
   Активные аксессуары главнее, снятые — запас (Д2). */
const findBacklight=(opts)=>EPCatalogPool.pick(accessories=>EPBacklightPick.pick(Object.assign({accessories},opts||{})),byKind("accessory"),byKindOff("accessory"),a=>!!a);
/* Подбор выносного термодатчика терморегулятора по артикулу (К5а): датчик — обычный механизм каталога,
   поэтому пул тот же, что у механизмов (byKind("mechanism")), активные главнее снятых (Д2), как
   findBacklight/findSupport. План датчиков поста считает EPThermoSensor.plan — ему отдаём и каталог, и
   этот подбор. */
const findSensor=code=>EPCatalogPool.pick(pool=>pool.find(p=>p&&String(p.code)===String(code))||null,byKind("mechanism"),byKindOff("mechanism"),s=>!!s);
/* Единый набор зависимостей для чистой логики поста (EPPosts): каталог, подбор
   суппорта/коробки (точный findBox + стандартно-совместимый фолбэк fallbackBox), признак
   «суппорт вообще не нужен» (крышки IP55 по номенклатуре монтируются без планки), дефолт
   типа стены для поста без своей (всегда solid, см. wantedWall) и подсветка клавиш.
   Настройка подсветки (enabled/color/voltage) пока НЕ существует в проекте — её заводит
   задача B1b (UI + EP_DATA.settings). До тех пор подсветка ВЫКЛЮЧЕНА: фолбэк {enabled:false}
   при отсутствии settings.backlight — состав и цена остаются прежними. */
const postDeps=()=>({product,frameProduct,socketBox,mechanismSpan,findBox,fallbackBox,findSupport,resolveSupport,
  supportRequired:EPPostFit.supportRequired,wallType:"solid",
  /* acceptsBacklight — тот же EPBacklightPick, что и подбор: признак «клавиша принимает подсветку»
     даёт класс клавиши, а не поле askBacklight каталога (у новых клавиш оно неверное — см. модуль). */
  findBacklight,acceptsBacklight:EPBacklightPick.accepts,backlight:EP_DATA.settings.backlight||{enabled:false},
  /* Термодатчики терморегуляторов (К5а/К5б): план датчиков поста — EPThermoSensor.plan по механизмам
     поста, с подбором товара-датчика через findSensor. Решение поста «с датчиком / без датчика»
     (К5б) разрешает EPThermoSensor.sensorsEnabled по переданному посту — своё у поста главнее расчёта;
     при «без датчика» plan отдаёт пустой набор, и датчик гаснет во всех потребителях через comp.sensors.
     Чистые правила живут в модуле, здесь только подстановка зависимостей — как findBacklight у подсветки. */
  sensorPlan:(mechIds,post)=>EPThermoSensor.plan(mechIds,{product,findSensor,enabled:EPThermoSensor.sensorsEnabled(post)})});
const postCost=p=>EPPosts.postCost(p,postDeps());
const postComposition=p=>EPPosts.postComposition(p,postDeps());
/* Единое изображение собранного поста (EPPostImage): собираем spec из каталога — накладка,
   ряды/посты (EPPosts.distributePosts показывает разделение на посты и импосты, включая
   двухрядные «4+4»), в ячейках — только признаки функциональной группы (categoryId + символ)
   для значка на клавише. ФОТО МЕХАНИЗМОВ ВНУТРЬ СБОРКИ НЕ КЛАДЁМ (владелец дважды отверг
   коллаж; ориентир — каталожные сборки VIMAR): EPPostImage рисует ровные клавиши в цвет
   накладки. ПОДЛОЖКА — фотография накладки (правка владельца 01.08): передаём её imageUrl,
   стандарт (DE/FR → деление окна на посты) и окно в % (EPCatalog.frameOpening). Нет фото —
   EPPostImage сам рисует схему-фолбэк. Одна функция кормит превью конструктора, карточку
   библиотеки, подсказку на плане, раскладку КП и лист монтажника (в т.ч. печать — инлайн-стили). */
function assembledPostSpec(post,{size="md",articles=true,rotatable=false}={},light){
  const frame=frameProduct(post.frameId);
  /* ⚠️ ЦЕЛЬНОЕ ИЗДЕЛИЕ ПОКАЗЫВАЕМ ЗАМЕНОЙ, ТОЙ ЖЕ, ЧТО УХОДИТ В СМЕТУ. 09001 физически
     заменяется подобранным по числу мест управления (09005), и картинка собранного поста,
     раскладка КП и лист монтажника обязаны показывать то же изделие, что оплачено, — иначе
     монтажник ставит одно, а в смете другое. Правило подмены ОДНО (EPEstimate.effectiveMechanismIds
     по строкам групп света), второй копии здесь нет: строки берём тем же lightingRowsFor, что цена
     поста (postTotalCost). Пробел (замены нет) оставляет исходный артикул — он физически стоит, а
     недостачу называет блок «Группы света»; клавиша (partRole="key") и обычный механизм не
     "integrated" и подмене не подлежат — effectiveMechanismIds их не трогает.
     light передаёт тот, у кого расчёт на руках (КП, лист монтажника, конструктор с ЧЕРНОВИКОМ —
     там расчёт включает ещё не сохранённый пост); размещённый пост на плане и подсказка берут
     проектный (projectLighting). Модульность замены та же (строгий отбор), поэтому раскладка по
     постам/коробкам не меняется — меняется только показанный артикул. */
  const lightRows=lightingRowsFor(post,light===undefined?projectLighting():light);
  const effIds=EPEstimate.effectiveMechanismIds(post.mechanismIds||[],lightRows);
  /* Ширина С УЧЁТОМ накладки (К12 ч.4): раскладка и номера модулей картинки — тем же spanForFrame,
     что ёмкость окна поста. После переделки по словам заказчика (15.10) клавиша 22751 в кнопочной
     накладке Flat занимает одну прорезь, как любой 1-модульный механизм, а spanForFrame сейчас равен
     mechanismSpan для всех накладок (spanIn тождествен базовой ширине) — картинка не меняется ни на байт.
     frameSpan здесь — ОДИН шов для distributePosts и для span ячейки ниже. typeof-guard: стенды,
     извлекающие эту функцию в песочницу без spanForFrame, падают на mechanismSpan — поведение прежнее. */
  const frameSpan=(typeof spanForFrame==="function"?spanForFrame:(()=>mechanismSpan))(frame);
  /* Кнопочная накладка Flat с ≥2 прорезями — только тогда у ячеек появляется раскладка по прорезям
     (cell.slots): у клавиши 22751 одна прорезь, но в ней не всё лицо, а выбранная кнопка; у
     остального по одной прорези на модуль. EPButtonFrame.appliesTo — тот же гейт, что в spanIn, второй
     копии нет (§7.1). Вне кнопочных накладок slots не ставим — postImage идёт прежним путём. */
  const btn=typeof EPButtonFrame!=="undefined"&&EPButtonFrame.appliesTo(frame);
  /* Половина относится к отдельному вхождению клавиши в исходный состав. distributePosts может
     переупорядочить изделия при упаковке — очереди по effective id сохраняют выбор у повторов. */
  const flatHalvesById=new Map();
  if(btn)effIds.forEach((id,index)=>{
    if(!flatHalvesById.has(id))flatHalvesById.set(id,[]);
    flatHalvesById.get(id).push(post.flatHalves&&post.flatHalves[index]);
  });
  const dist=EPPosts.distributePosts(effIds,frame,{product,mechanismSpan:frameSpan});
  const rowsMap=new Map();   /* группируем посты по физическому ряду накладки */
  dist.posts.forEach(p=>{
    if(!rowsMap.has(p.row))rowsMap.set(p.row,[]);
    let occ=0;const cells=[];
    p.mechanismIds.forEach(id=>{
      const item=product(id);
      const flatHalf=btn?flatHalvesById.get(id)?.shift():undefined;
      /* Артикул механизма пропал из каталога — рисуем ЯВНЫЙ пробел в 1 модуль (та же оценка
         ширины, что у distributePosts/moduleLayout), помеченный missing, чтобы не слиться со
         свободным модулем: место занято, но чем — неизвестно. Ноль-модульная ячейка (span у
         product(null) равен 0) схлопнулась бы в ничто и сдвинула бы номера соседних модулей. */
      if(!item){
        const miss={span:1,missing:true,name:articles?`Механизм не найден (арт. ${id})`:"Механизм не найден",num:String(occ+1)};
        if(btn)miss.slots=[{face:null,fill:false}];   /* пробел — одна прорезь, долей лица нет */
        cells.push(miss);
        occ+=1;
        return;
      }
      const span=frameSpan(item);
      const start=occ+1,end=occ+span;
      /* Модуль показываем НАСТОЯЩИМ фото механизма, обрезанным по лицу: imageUrl — детальное фото,
         face — лицевой прямоугольник в % фото (moduleFace, снят детектором). Нет фото/лица →
         postImage рисует нарисованную клавишу-фолбэк, и тогда работают признаки функц. группы
         (categoryId + символ icon → значок pickIcon) и цвет клавиши: color — ЯВНЫЙ цвет, иначе
         цвет из name самого механизма (лицевая панель — отдельный товар: VIMAR даёт белую накладку
         с серебр. клавишами). */
      const face=moduleFace(item);
      const cell={span,imageUrl:productImage(item,{detail:true}),face,color:item?.properties?.color||item?.color||"",categoryId:item?.categoryId,icon:item?.icon,name:item?.name||"",num:start===end?String(start):`${start}–${end}`};
      /* Раскладка по прорезям (у клавиши 22751 — одна прорезь с выбранной половиной лица) — правило в
         EPButtonFrame.cellSlots, здесь только вызов. baseSpan берём «голый» mechanismSpan: число и доли
         прорезей внутри решает cellSlots. */
      if(btn)cell.slots=EPButtonFrame.cellSlots(item,frame,mechanismSpan(item),face,flatHalf);
      if(!articles)cell.name=EPOfferOptions.itemText(item.name,false,item.code);
      cells.push(cell);
      occ+=span;
    });
    /* свободные модули поста — пустые ячейки с номером слота (место, а не поломка) */
    for(let i=occ;i<p.capacity;i++){
      const free={span:1,empty:true,num:String(i+1)};
      if(btn)free.slots=[{face:null,fill:false}];   /* пустая прорезь — одна прорезь без лица */
      cells.push(free);
    }
    rowsMap.get(p.row).push({capacity:p.capacity,cells});
  });
  const rows=[...rowsMap.keys()].sort((a,b)=>a-b).map(r=>({posts:rowsMap.get(r)}));
  /* Накладка: ДЕТАЛЬНОЕ фото (detail:true — превью это квадратный кроп 100×100, в него влезает
     лишь средняя треть широкой накладки; заглушки no_photo отсеяны в productImage), стандарт,
     ИЗМЕРЕННЫЕ монтажные окна с фото (frameOpenings → mountRect/mountRects) и запасное окно-догадка
     (frameOpening) на случай, когда измерений нет. Нет фото — EPPostImage возьмёт цвет схемы-фолбэка
     из name (у рамок VIMAR цвет — в названии). */
  /* Поворот картинки на 90° (Б8-д ч.2): РЕШАЕМ в одном месте — пост вертикален И накладка не вертикальная
     (EPPostRotation.shouldRotate, зовёт правило ориентации EPFrameOrientation; второй копии нет, §7.1).
     rotatable — гейт «можно ли тут поворачивать»: его ставят ТОЛЬКО окно поста и лист монтажника, значок
     на плане/миниатюры/подсказка/КП остаются как есть (владелец их не утверждал). Флаг поста —
     post.verticalLayout (savePostBuilder). spec.rotate уходит в EPPostImage.buildHtml и, через docs.js, во
     взрыв-схему. */
  const rotate=!!rotatable&&typeof EPPostRotation!=="undefined"&&EPPostRotation.shouldRotate(frame,post&&post.verticalLayout);
  const count=frameSlotCount(frame)||dist.totalCapacity;
  const frameSpec=frame?{
    name:articles?frame.name:EPOfferOptions.itemText(frame.name,false,frame.code),code:articles?frame.code:"",imageUrl:productImage(frame,{detail:true}),standard:frame.standard,
    /* У кнопочной накладки прорези упорядочиваем правилом раскладки (ряд → слева направо, ряды → сверху
       вниз), чтобы слоты ячеек ложились в прорези по порядку. У прочих накладок — окна как есть. */
    vertical:typeof EPFrameOrientation!=="undefined"&&EPFrameOrientation.isVertical(frame),
    opening:frameOpening(frame,count),windows:btn?EPButtonFrame.orderWindows(frameOpenings(frame,count)):frameOpenings(frame,count)
  }:null;
  return {size,frame:frameSpec,rows,rotate};
}
const assembledPostHtml=(post,opts={},light)=>EPPostImage.buildHtml(assembledPostSpec(post,opts,light),{esc});
/* Превью окна поста разрешает поворот. Для вызова без флага берём ориентацию из черновика. */
const builderAssembledPostHtml=(post,opts={},light)=>assembledPostHtml(
  Object.assign({},post,{verticalLayout:post&&post.verticalLayout!==undefined?post.verticalLayout:state.builder.verticalFrame}),
  Object.assign({rotatable:true},opts),light);
/* Размещённый пост опознаётся сквозным НОМЕРОМ (решение владельца 01.08): номер —
   основной идентификатор вместо имени. Номер закрепляется за постом при создании и не
   переиспользуется (удаление не сдвигает чужие номера), привести к 1..N — команда
   «Перенумеровать». Шаблоны в библиотеке остаются с именами — там номера смысла не имеют. */
const postNumberLabel=p=>`Пост № ${p&&p.number!=null?p.number:"—"}`;
function setTool(tool){
  state.tool=tool;state.pending=null;state.wallPoints=[];canvas.classList.remove("placing");
  /* выход из режима разметки сбрасывает незавершённую цепочку и подсветку */
  state.roomLinePoints=[];state.roomLineIds=[];state.roomLineHover=null;
  if(tool!=="scale")state.scalePoints=[];
  document.querySelectorAll("[data-tool]").forEach(b=>b.classList.toggle("active",b.dataset.tool===tool));
  canvas.classList.toggle("measuring",tool==="scale");
  canvas.classList.toggle("drawing",tool==="roomline");
  canvasScroll.classList.toggle("pan-ready",tool==="pan");
  drawWalls();drawRoomLines();renderRooms();renderScaleRuler();
  updateStatus(tool==="pan"?"Режим «Рука»: тяните поле левой кнопкой · ПКМ двигает поле в любом режиме · V или Esc — выход":undefined);
  if(tool==="roomline")updateStatus("Разметка: клик — точка · Shift — временно инвертировать ортогональность · клик по первой точке замыкает контур · Backspace — отмена точки");
  if(tool==="vertex"){
    const room=state.selected?.kind==="room"?state.rooms.find(r=>r.id===state.selected.id):null;
    updateStatus(room?.polygon?.length>2
      ?"Правка контура: тяните вершины · синие точки добавляют · Alt+клик удаляет"
      :"Правка контура: выберите комнату с автоматическим контуром");
  }
  if(tool==="scale")updateStatus("Отметьте две точки отрезка известной длины");
}
/* Счётчики над планом. Одиночные элементы больше не размещаются (реш. заказчика 24.08 §4.8 —
   всё ставится постами), поэтому «Элементов: 0» на чистом проекте только зашумляет строку. Но в
   старых проектах одиночные элементы остаются в смете — тогда счётчик показываем, чтобы их было
   видно. Чистая функция от чисел: без state/DOM, тестируется без шима. */
const statusCountsText=(devices,posts,rooms)=>`${devices>0?`Элементов: ${devices} · `:""}Постов: ${posts} · Комнат: ${rooms}`;
/* Подсказка по умолчанию для #status, когда инструмент ничего своего не пишет (Редизайн, ч.3): прежние
   две строки из футера, теперь живут одним каналом. */
const DEFAULT_STATUS_HINT="Объекты отображаются компактными пиктограммами · наведите курсор, чтобы увидеть полный состав";
/* Строка под холстом разведена на ТРИ узла (Редизайн, ч.3): #status — подсказка инструмента (или
   подсказка по умолчанию), #statusCounts — счётчики «Постов · Комнат» (раньше делили один узел со
   статусом), #footerTotal — зеркало тёмного «Итого» #grandTotal для узких экранов (CSS показывает его
   только <1100px, где правая панель уезжает). Счётчик и «Итого» пишем ОТСЮДА на каждый updateStatus —
   их значения уже посчитаны (statusCountsText / renderSummary), второго расчёта нет. */
function updateStatus(text){
  $("status").textContent=text||DEFAULT_STATUS_HINT;
  const counts=$("statusCounts");if(counts)counts.textContent=statusCountsText(state.devices.length,state.posts.length,state.rooms.length);
  const gt=$("grandTotal"),ft=$("footerTotal");if(gt&&ft)ft.textContent=gt.textContent;
}
/* Надпись «Выделено: N» над планом (Б5, ч.1). ОТДЕЛЬНЫЙ узел, НЕ через updateStatus: строку статуса
   перетирают десятки вызовов (renderSummary всегда зовёт updateStatus()), и счётчик выделения в ней
   не удержался бы. Канал — как у #outsideRoomsStatus: свой узел, скрыт когда пусто. Текст и порог N≥2
   считает чистый EPSelection.countText — одно правило на весь проект. */
function updateSelectionCount(){
  const el=$("selectionCount"),text=EPSelection.countText(state.selected);
  el.textContent=text;el.hidden=!text;
}
function markCanvasUsed(){$("canvasEmpty").style.display="none"}

/* Загрузка проекта из ProjectStore в интерфейс: восстановление снимка плюс ВЕСЬ хвост рендера (курс,
   шапка документов, вид, история). Вынесено из init одной функцией, чтобы «Открыть проект из файла»
   (EPProjectFile) шло ТЕМ ЖЕ путём — положил объект в ProjectStore, позвал loadProjectIntoUi, — а не
   повторял хвост своей копией (иначе у копии появятся края: §7.1). Возвращает восстановленный снимок
   (или null). Порядок вызовов и их набор — дословно прежний init: restore → курс → документы → рендер
   → вид → _autosaveOn → базовая точка истории. */
async function loadProjectIntoUi(){
  state.templates=await DataService.getSavedPosts();
  renderOfferOptions();   /* restoreProject синхронизирует уже существующие чекбоксы */
  renderRequisitesInputs();   /* поля блоков «Мои реквизиты»/«Реквизиты заказчика» из EPDocRequisites */
  const restored=await restoreProject();
  loadCachedRate();
  fillDocHeaderInputs();   /* реквизиты КП: заполнить поля (и дату «сегодня» на чистом старте) */
  renderDocImage("logo");renderDocImage("signature");renderDocImage("stamp"); /* картинки бланка из EPPrefs (общие для всех проектов) — предпросмотр в панели */
  renderCompanyTerms();    /* условия сделки из EPPrefs (общие для всех проектов) — в поле подвала КП */
  renderTemplates();renderAll();renderSummary();updateScaleUi();updateRateUi();applyPlanVisibility();applyPlanRotation();
  renderLightingSchemeSelect();   /* селектор схемы в панели проекта: заполняем и на чистом старте */
  renderProjectBacklight();       /* подсветка клавиш — галочка и оба селектора из каталога */
  renderPostSlotCountSelect();    /* модульности рамки строим из каталога (разметка отдаёт пустой select) */
  syncMarkupControls();updateZoomUi();applyView();   /* сетка/переключатели/зум/вид — из state (в т.ч. восстановленного) */
  syncRotateModeUi();   /* режим/поле/подсказка/гейт органов поворота — из восстановленного rotateTarget (Б3, ч.2а) */
  const storeWarn=(typeof ProjectStore!=="undefined"&&ProjectStore&&ProjectStore.warning)||null;
  _autosaveOn=!storeWarn;   /* включаем ПОСЛЕ восстановления, иначе пустой старт затрёт сохранённое или битое */
  if(storeWarn&&typeof setStorageStatus==="function")setStorageStatus(storeWarn);
  if(typeof syncExternalMediaNotice==="function")syncExternalMediaNotice();
  /* Базовая точка истории — восстановленный (или пустой) план. История НЕ переживает перезагрузку
     (решение владельца): отсчёт «Отменить» начинается здесь, с открытого состояния. ВАЖНО для «Открыть
     из файла»: после подмены проекта стек обнуляется этим снимком, иначе Ctrl+Z откатил бы в прошлый
     проект (разведка). */
  floorUI.render();
  _history.reset(projectSnapshot());syncHistoryUi();
  /* Базовая точка автосворачивания «Исходного плана» (Редизайн, ч.4): фиксируем состояние уже
     восстановленного проекта как исходное и взводим слежение. На самом открытии секцию не трогаем —
     сохранённое человеком состояние уважаем; свернётся она только на последующем переходе в «загружен ·
     масштаб задан» (новый план + масштаб). */
  leftPanel.primePlanSection();
  return restored;
}

async function init(){
  state.baseProducts=await DataService.getProducts();
  state.products=state.baseProducts;
  const restored=await loadProjectIntoUi();
  /* Если статический выпуск недоступен, новый/старый без снимка проект считает по встроенному
     каталогу. Проект со своим снимком не затронут, поэтому предупреждение ему не нужно. */
  if(DataService.catalogStatus?.source==="embedded"&&DataService.catalogStatus.error&&!restored?.catalogSnapshot)
    setTimeout(()=>toast("Общий прайс недоступен — используется встроенный каталог"),250);
  /* Чистый старт (проекта в браузере нет) считаем «скачанным»: терять нечего, «Новый проект» не должен
     переспрашивать на пустом холсте. Непустой восстановленный проект опорную подпись НЕ трогает — её
     держит localStorage с прошлого скачивания; не скачан ни разу → подписи нет → «Новый проект»
     предупредит (решение владельца 3). */
  const storeWarn=(typeof ProjectStore!=="undefined"&&ProjectStore&&ProjectStore.warning)||null;
  if(!restored&&storeWarn!=="corrupt")setCleanBaseline(projectSnapshot());
  /* Окно «Данные проекта и КП» открывается само только на чистом старте — новый/первый запуск (решение
     владельца 20.10). «Открыть из файла» этот путь не проходит (loadProjectIntoUi без init), поэтому
     своё окно сам не поднимает. При повреждённом сохранении не перекрываем баннер восстановления. */
  if(storeWarn!=="corrupt")maybeOpenKpSetup(restored);
  if(restored){
    const objects=state.devices.length+state.posts.length;
    const when=restored.savedAt?new Date(restored.savedAt).toLocaleString("ru-RU",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"}):"";
    updateStatus(`Восстановлено: объектов ${objects}, комнат ${state.rooms.length}`);
    /* с задержкой: иначе всплывашку затирают тосты, которые могли уйти в очередь при старте */
    setTimeout(()=>toast(restored.planTooBig
      ?"Проект восстановлен, но план не поместился — загрузите его заново"
      :`Проект восстановлен${when?" от "+when:""}`),120);
  }
}
function renderTemplates(){
  const list=$("postLibrary");
  const tplWarn=typeof DataService!=="undefined"&&DataService&&DataService.templateWarning;
  const tplWarnHtml=tplWarn==="corrupt"
    ?'<div class="library-warn" role="alert"><span>Библиотека готовых постов повреждена.</span> <button type="button" class="btn small" id="resetDamagedTemplatesBtn">Сбросить библиотеку</button></div>'
    :(tplWarn==="unavailable"?'<div class="library-warn" role="alert">Хранилище шаблонов недоступно в браузере.</div>':"");
  if(!state.templates.length){
    list.innerHTML=tplWarnHtml+'<div class="library-empty">Сохранённых постов пока нет</div>';
    const resetBtn=list.querySelector&&list.querySelector("#resetDamagedTemplatesBtn");
    if(resetBtn)resetBtn.onclick=()=>{
      if(DataService.resetDamagedTemplates&&DataService.resetDamagedTemplates()){
        state.templates=[];renderTemplates();toast("Повреждённая библиотека шаблонов сброшена");
      }
    };
    return;
  }
  /* ГОТОВЫЕ ПОСТЫ ВСЕГДА ДОСТУПНЫ И ПЕРЕКРАШИВАЮТСЯ ПОД ВЫДЕЛЕННУЮ КОМНАТУ (слова Вадима 30.11 +
     решение владельца 19.12, вариант 2): шаблон в памяти остаётся один, но при выделении комнаты
     с отделкой карточка слева сразу показывается в отделке этой комнаты (и группа получает её
     «Серия · Цвет»), через ту же EPPostFinishAdapt.adaptPostToRoom без мутации state.templates. */
  const selRoom=state.selected&&state.selected.kind==="room"?state.rooms.find(r=>r.id===state.selected.id):null;
  const selVariants=selRoom?EPRoomVariants.list(selRoom):null;
  const variantColors=selVariants?selVariants.map(v=>EPRoom.roomFrameFacing(v,"frameColor",frameFacingList("frameColor"))):null;
  const roomColors=variantColors&&variantColors.every(Boolean)?variantColors:null;
  const canPreviewAdapt=!!(selRoom
    &&typeof EPPostLibrary!=="undefined"&&EPPostLibrary&&typeof EPPostLibrary.previewForRoom==="function"
    &&typeof EPPostFinishAdapt!=="undefined"&&EPPostFinishAdapt&&typeof finishAdaptDeps==="function");
  const adaptRoom=canPreviewAdapt&&typeof EPPostLibrary.previewTargetRoom==="function"
    ?EPPostLibrary.previewTargetRoom(
      selRoom,
      typeof EPRoomVariantsUi!=="undefined"&&EPRoomVariantsUi&&typeof EPRoomVariantsUi.activeIndex==="function"?EPRoomVariantsUi.activeIndex(selRoom):0,
      selVariants
    ):selRoom;
  const adaptDeps=canPreviewAdapt?finishAdaptDeps():null;
  const previewById=new Map();
  const viewTemplates=state.templates.map(t=>{
    if(!canPreviewAdapt)return t;
    const p=EPPostLibrary.previewForRoom(t,adaptRoom,{adaptPostToRoom:(tpl,rm)=>EPPostFinishAdapt.adaptPostToRoom(tpl,rm,adaptDeps)});
    previewById.set(t.id,p);
    return p.template;
  });
  const preferRoom=roomColors?(t=>EPPosts.templateFitsRoomColors(t,roomColors,{frameProduct,facingColorKey:EPCatalog.facingColorKey})):null;
  const templates=preferRoom?[...viewTemplates.filter(preferRoom),...viewTemplates.filter(t=>!preferRoom(t))]:viewTemplates;
  /* Миниатюра — то же собранное изделие, что в конструкторе (единая EPPostImage): рамка,
     разделение на посты/импосты и модули. Раньше здесь была россыпь иконок механизмов —
     по замечанию владельца «нет получившегося полного изображения рамки и модулей». */
  const cardHtml=t=>{
    const cap=frameSlotCount(frameProduct(t.frameId));
    const used=mechanismModulesTotal(t.mechanismIds);
    const badge=cap?`Занято ${used} из ${cap}`:(used?moduleWord(used):"пустой пост");
    const pv=previewById.get(t.id);
    const warnText=pv&&pv.warning?(pv.warning.reasons&&pv.warning.reasons[0]||pv.warning.summary||"Нет аналога для этой комнаты"):"";
    const warnHtml=warnText?`<div class="library-card-warn" title="${esc(warnText)}">⚠ ${esc(warnText)}</div>`:"";
    return `<div class="library-card${warnHtml?" has-room-warn":""}">
    <div class="library-title"><strong>${esc(t.name)}</strong><span>${esc(badge)}</span></div>
    <div class="library-thumb">${assembledPostHtml(t,{size:"sm"})}</div>
    ${warnHtml}
    <div class="library-actions"><button class="place" data-place-template="${t.id}" title="Клик на плане — 1 пост · Shift+клик — серия · Esc — выход">Разместить</button><button data-edit-template="${t.id}" title="Редактировать шаблон">✎</button><button data-delete-template="${t.id}" title="Удалить шаблон">×</button></div>
  </div>`;
  };
  if(typeof EPPostLibrary!=="undefined"&&EPPostLibrary){
    const groups=EPPostLibrary.groupTemplates(viewTemplates,{frameProduct,productSeries:EPCatalog.productSeries,productFacingValues:EPCatalog.productFacingValues,prefer:preferRoom});
    const collapsed=EPPostLibrary.readCollapsed(typeof EPPrefs!=="undefined"?EPPrefs:null);
    list.innerHTML=EPPostLibrary.renderGroupsHtml(groups,{collapsed,renderCard:cardHtml,esc});
    document.querySelectorAll("[data-lib-toggle]").forEach(b=>b.onclick=()=>{
      EPPostLibrary.toggleCollapsed(typeof EPPrefs!=="undefined"?EPPrefs:null,b.dataset.libToggle);
      renderTemplates();
    });
  }else{
    list.innerHTML=templates.map(cardHtml).join("");
  }
  document.querySelectorAll("[data-place-template]").forEach(b=>b.onclick=()=>{
    state.pending={type:"post",templateId:b.dataset.placeTemplate};canvas.classList.add("placing");
    updateStatus("Клик на плане — 1 пост · Shift+клик — серия · Esc — выход");
  });
  document.querySelectorAll("[data-edit-template]").forEach(b=>b.onclick=()=>openPostBuilder({templateId:b.dataset.editTemplate}));
  document.querySelectorAll("[data-delete-template]").forEach(b=>b.onclick=async()=>{
    try{
      await DataService.deletePost(b.dataset.deleteTemplate);
      state.templates=await DataService.getSavedPosts();renderTemplates();
    }catch(e){toast(e&&e.message?e.message:"Не удалось удалить шаблон")}
  });
}

function compactIcon(entity,kind){
  const el=document.createElement("div");
  el.className="plan-icon "+(kind==="post"?"post ":"")+(EPSelection.isSelected(state.selected,kind,entity.id)?"selected":"");
  /* kind/id на узле — чтобы выделение и клавиатура находили этот элемент точечно,
     без пересоздания сцены (корневой дефект: renderAll на нажатии) */
  el.dataset.kind=kind;el.dataset.id=entity.id;
  /* Объект, не попавший ни в одну комнату, помечаем ВИДИМО — раньше об этом говорила только
     строка статуса при перетаскивании, и пост, выпавший из комнаты из-за
     перетрассировки контуров, оставался незамеченным (а теперь это решает деньги: другая схема
     проводки). Помечаем только когда комнаты в проекте вообще есть — иначе «без комнаты» у всего
     подряд было бы шумом. Критерий — общий EPRoomAssign.isOutsideRooms (§7.1), тот же вызов в
     syncNoRoomClass. roomId уже пересчитан recalculateRoomAssignments перед этим рендером. */
  if(EPRoomAssign.isOutsideRooms(entity.roomId,state.rooms.length))el.classList.add("no-room");
  el.style.left=entity.x+"px";el.style.top=entity.y+"px";
  if(kind==="device") el.textContent=product(entity.productId)?.icon||"?";
  /* метка поста = его сквозной номер (раньше рисовали «P» + число мест) — чтобы номер
     на плане совпадал с раскладкой постов, листом монтажника и КП */
  if(kind==="post"){
    el.textContent=entity.number!=null?String(entity.number):"?";
    const bareDup=typeof bareDuplicateForPost==="function"?bareDuplicateForPost(entity):{hasDuplicate:false};
    if(entity.finishWarning||bareDup.hasDuplicate){
      el.classList.add("finish-warn");
      const badge=document.createElement("span");
      badge.className="post-warn-badge";
      badge.setAttribute("aria-label","Требует внимания");
      const tips=[];
      if(entity.finishWarning)tips.push(entity.finishWarning.summary||"Требует внимания");
      if(bareDup.hasDuplicate)tips.push(bareDup.summary+(bareDup.extraEur>0?` (+${money(bareDup.extraEur)})`:""));
      badge.title=tips.join(" · ");
      badge.textContent="!";
      el.appendChild(badge);
    }
  }
  /* выделение/удаление/перенос — единый указательный обработчик (makeDraggable):
     клик и перенос разводятся порогом, сцена на нажатии не перерисовывается */
  el.onmouseenter=e=>showHover(kind,entity,e);el.onmousemove=positionHover;el.onmouseleave=hideHover;
  /* Вне размещения клик по объекту не должен доходить до canvas.onclick (выделение уже сделал
     makeDraggable, иначе canvas.onclick его ещё и снял бы). В РЕЖИМЕ размещения (В11) — наоборот:
     пропускаем click к canvas.onclick, чтобы единое правило placePendingAtEvent поставило НОВЫЙ пост
     в точку клика, а эта иконка осталась нетронутой (не удалена, не выделена, не перенесена).
     В19: запоминаем, что клик размещения пришёлся на иконку СТОЯЩЕГО поста, — addPending ниже это
     заметит и пометит постановку, чтобы двойной клик (второй клик + dblclick по новому посту) её
     откатил и открыл старый пост (см. _placeOnPostIcon/openPostOnDblClick). Только для постов:
     у устройств открытия по двойному клику нет. */
  el.onclick=e=>{if(state.pending){if(kind==="post")_placeOnPostIcon=entity.id;return}e.stopPropagation()};
  makeDraggable(el,entity,kind);return el;
}
function renderDevices(){canvas.querySelectorAll(".plan-icon.device-only").forEach(e=>e.remove());state.devices.forEach(d=>{const el=compactIcon(d,"device");el.classList.add("device-only");canvas.appendChild(el)})}
function renderPosts(){canvas.querySelectorAll(".plan-icon.post").forEach(e=>e.remove());state.posts.forEach(p=>{const el=compactIcon(p,"post");el.ondblclick=e=>{e.stopPropagation();openPostOnDblClick(p.id,e.ctrlKey||e.metaKey)};canvas.appendChild(el)})}
/* В19: двойной клик по иконке поста. Обычно — открыть ЭТОТ пост (как и было). Но если это тот
   самый новый пост, что первый клик двойного только что поставил ПОВЕРХ старого в режиме
   «Разместить» (см. _placeOnPostIcon/_lastIconPlacement в addPending), — откатываем постановку и
   открываем СТАРЫЙ пост: жест сохраняет прежний смысл «открыть этот пост», а не плодит дубль.
   Решение «это ли продолжение того двойного клика» — чистый EPPlaceDblClick.resolve (окно по
   времени отделяет его от осознанного двойного клика по новому посту много позже). */
function openPostOnDblClick(postId,isCtrl){
  const d=EPPlaceDblClick.resolve(_lastIconPlacement,postId,Date.now());
  if(d.undo){
    _lastIconPlacement=null;
    /* Новый пост убираем ЦЕЛИКОМ тем же путём, что «Удалить» (state.posts, выделение, смета,
       автосохранение). Номер не «сгорает»: nextPostNumber считает максимум+1, снятие последнего
       поста возвращает тот же номер следующему. Групп у нового поста нет (placementFields их
       очищает) — осиротевших связей не остаётся.
       В ИСТОРИИ ЭТОГО «НЕ БЫЛО» (Б4, решение владельца): первый клик уже записал шаг «поставил»;
       снимаем его (dropHead) и глушим запись шага «убрал» замком применения — иначе двойной клик
       оставил бы в истории пару мусорных шагов «поставил»/«убрал». */
    _applyingSnapshot=true;
    try{removeEntity("post",d.removeId);persistProject()}finally{_applyingSnapshot=false}
    _history.dropHead();syncHistoryUi();
    /* Тост «Объект добавлен…», показанный первым кликом, теперь вводил бы в заблуждение (ничего не
       добавили) — гасим до открытия конструктора старого поста. */
    const t=$("toast");if(t){t.classList.remove("show");t.textContent=""}
  }
  /* Ctrl(⌘)+двойной клик окно поста НЕ открывает (решение владельца: модификатор занят групповым
     выделением). Но откат постановки В19 выше (ветка d.undo) выполняется ВСЕГДА — иначе Ctrl+двойной
     клик в режиме «Разместить» оставил бы лишний пост в смете (деньги): дубль снимается как и без Ctrl.
     Вне размещения (d.undo=false) при Ctrl просто выходим, не открывая конструктор. */
  if(isCtrl&&!d.undo)return;
  openPostBuilder({placedId:d.openId});
}
/* СВЯЗИ ГРУПП СВЕТА НА РАБОЧЕМ ХОЛСТЕ. Владелец хотел видеть связи между постами не только в
   КП, но и прямо в окне приложения: между постами общей группы — синий пунктир, у постов —
   мелкая подпись группы. Рисуем в отдельном SVG #linksSvg внутри #canvas, поэтому связи живут
   в МИРОВЫХ координатах и едут вместе с планом при зуме/панораме (та же CSS-трансформация
   #canvas, что у контуров комнат и стен) — компенсировать вид вручную не нужно.
   КТО с кем и в каком порядке считает чистый EPPlanLabels.groupChains — ТА ЖЕ функция, что
   строит связи для документа (§7.1: правило в одной функции). Здесь только отрисовка. SVG
   pointer-events:none и z-index под иконками постов — связи не перехватывают клик и перенос.
   Подпись у бирки повторяет КП: имя(имена) групп поста через « · ». */
function renderGroupLinks(){
  const svg=$("linksSvg");if(!svg)return;
  svg.innerHTML="";
  const posts=postsForGroupLinks();
  EPPlanLabels.groupChains(posts).forEach(ln=>{
    const line=document.createElementNS(SVG_NS,"line");
    line.setAttribute("x1",ln.x1);line.setAttribute("y1",ln.y1);
    line.setAttribute("x2",ln.x2);line.setAttribute("y2",ln.y2);
    line.setAttribute("class","group-link");
    svg.appendChild(line);
  });
  /* Подпись группы у поста — как в КП: у всех постов с назначенной группой, независимо от того,
     есть ли пара (одиночная группа линии не даёт, но имя показать надо). Ниже иконки (y+половина
     +отступ), центр по X. SVG-текст масштабируется вместе с планом — как контуры комнат. */
  const a=state.worldAngle||0,rad=a*Math.PI/180,off=POST_ICON_HALF+11;
  posts.forEach(p=>{
    const groups=p.groups||[];   /* пост без групп поле groups не несёт (см. postsForGroupLinks) */
    if(!groups.length)return;
    /* Якорь подписи — «под иконкой НА ЭКРАНЕ» при любом угле (§ DoD п.4). Смещение off задаём в
       направлении, которое поворот холста R(θ)·scale превратит ровно в «вниз на экране»: это
       R(−θ)·(0,off) = (sinθ·off, cosθ·off). При θ=0 — прежние (0, off), подпись под иконкой. */
    const ax=p.x+Math.sin(rad)*off, ay=p.y+Math.cos(rad)*off;
    const t=document.createElementNS(SVG_NS,"text");
    t.setAttribute("x",ax);t.setAttribute("y",ay);
    t.setAttribute("class","group-link-label");
    /* контр-поворот вокруг якоря — подпись остаётся прямой, не встаёт боком/вверх ногами */
    if(a)t.setAttribute("transform","rotate("+(-a)+" "+ax+" "+ay+")");
    t.textContent=groups.map(g=>g.label).join(" · ");
    svg.appendChild(t);
  });
}
/* Отрисовка комнат (таблички + контуры) и правка их вершин вынесены в js/rooms.js (EPRooms.attach,
   И1 кусок 2). renderRooms/relabelContourRooms/updateRoomLabelText берём назад из attach (см. низ файла).
   SVG-namespace остаётся здесь: он общий для нескольких отрисовщиков (renderGroupLinks/renderScaleRuler/
   разметка линий), а слою комнат приходит через ctx. */
const SVG_NS="http://www.w3.org/2000/svg";
/* Распознавание и разметка помещений (инструмент «Разметка», сборка помещений по линиям, авто-
   определение комнат OpenCV/нейросетью, перенос ручных полей carryUserRoomFields) вынесены в
   js/roomDetect.js (EPRoomDetect.attach, И1). drawRoomLines/addRoomLinePoint/finishRoomLineChain/
   removeLastRoomLinePoint/buildRoomsFromLines берём назад из attach (см. низ файла). */
/* Всё, что делит пространство на связные области: автообрисовка, ручные стены и
   линии разметки помещений. Линии разметки участвуют в делении сразу (требование
   Этапа 2), поэтому нарисованная перегородка тут же меняет привязку оборудования.
   Точное построение полигонов помещений по этим линиям — задача Этапа 3. */
function allWalls(){
  return [...state.autoWalls,...state.walls,...state.roomLines];
}
function makeWall(a,b,auto){return {id:uid("wall_"),a:{x:a.x,y:a.y},b:{x:b.x,y:b.y},auto:!!auto}}
function selectWall(id){state.selected={kind:"wall",id};renderAll();renderProperties()}
function removeWall(id){
  state.walls=state.walls.filter(w=>w.id!==id);
  state.autoWalls=state.autoWalls.filter(w=>w.id!==id);
  if(state.selected?.kind==="wall")state.selected=null;
  refreshAfterRoomAssignments(renderAll);
}

/* ---- Определение комнат (OpenCV.js, ленивая загрузка) ----
   Чистая геометрия (полигоны, площади, флуд-фолл свободного пространства) вынесена
   в js/geometry.js (EPGeom) — см. PLAN 2.1; здесь берём её через алиасы, а привязка
   к state/DOM остаётся в этом файле. */
const {polygonCentroid,polygonAreaPx,pointInPolygon,componentAt,roomContourProbe,segmentsIntersection,distancePointToSegment,roomLabelPoint,roomNamePoint,tightestRoomAtPoint}=EPGeom;
/* площадь комнаты в м² — только если задан масштаб плана */
function roomAreaM2(room){
  if(!room?.polygon||room.polygon.length<3)return null;
  const ppm=state.floors?.length?EPFloorSettings.roomScale(state,room):state.pxPerMeter;
  return ppm?polygonAreaPx(room.polygon)/(ppm*ppm):null;
}
const formatArea=m2=>m2.toFixed(1).replace(".",",")+" м²";
function roomAutoAreaText(room){const m2=roomAreaM2(room);return m2?formatArea(m2):""}
/* что показывать: ручное значение приоритетнее авторасчёта */
function roomDisplayArea(room){const a=room.area==null?"":String(room.area).trim();return a?a:roomAutoAreaText(room)}
/* ---- Курс евро: работа с сетью и кэшем вынесена в js/rates.js (EPRates),
   здесь остаётся только применение курса к настройкам и интерфейс ---- */
function applyRateEntry(entry){
  if(!entry)return null;
  EP_DATA.settings.eurRate=entry.rate;
  EP_DATA.settings.rateDate=entry.date;
  EP_DATA.settings.rateSource=entry.source;
  return entry;
}
function loadCachedRate(){return applyRateEntry(EPRates.startupRate(EP_DATA.settings,EPRates.loadCached()))}
function updateRateUi(){
  const s=EP_DATA.settings,info=$("rateInfo");
  $("currencySelect").value=s.displayCurrency||"EUR";
  const rubMode=(s.displayCurrency==="RUB");
  $("rateBox").hidden=!rubMode;
  if(!info)return;
  if(s.eurRate>0){
    const d=s.rateDate?new Date(s.rateDate).toLocaleDateString("ru-RU"):"";
    const isManual=s.rateSource===EPRates.SRC_MANUAL;
    const pct=Number(s.rateSurchargePercent)||0;
    let txt=`1 € = ${rubRate(s.eurRate)} ₽ · ${s.rateSource||"вручную"}${d?" от "+d:""}`;
    /* показываем обе величины: официальный курс ЦБ и итоговый с надбавкой.
       Для ручного курса надбавка не применяется — сообщаем об этом явно, чтобы
       пользователь понимал, почему +% не влияет на пересчёт. textContent —
       экранирование не требуется (не innerHTML), значения свои. */
    if(!isManual&&pct>0)txt+=` + ${pct}% = ${rubRate(EPRates.effectiveRate(s))} ₽`;
    else if(isManual&&pct>0)txt+=` · надбавка +${pct}% к ручному курсу не применяется`;
    info.textContent=txt;
    info.classList.add("is-set");
    if(document.activeElement!==$("rateInput"))$("rateInput").value=s.eurRate;
  }else{
    info.textContent="Курс не загружен — нажмите «Курс ЦБ» или введите вручную";
    info.classList.remove("is-set");
  }
}
async function refreshRate(){
  const btn=$("rateRefreshBtn");
  btn.disabled=true;const prev=btn.textContent;btn.textContent="Загрузка…";
  try{
    const e=applyRateEntry(await EPRates.fetchFresh());
    /* Курс — настройка проекта: пересчитывается КАЖДОЕ число с ценой, включая карточку
       выбранного объекта. Перечисления потребителей здесь нет намеренно (applyProjectSettings). */
    applyProjectSettings();
    toast(`Курс ЦБ РФ: 1 € = ${rubRate(e.rate)} ₽`);
  }catch(err){
    console.error(err);
    toast("Не удалось получить курс ЦБ РФ — введите вручную");
  }finally{btn.disabled=false;btn.textContent=prev}
}

/* ---- Масштаб плана в реальных единицах (px/м) ---- */
function renderScaleRuler(){
  const svg=$("scaleSvg");if(!svg)return;
  svg.innerHTML="";
  const pts=state.scalePoints;
  if($("floorScaleHelp"))EPFloorSettings.showScaleStep($,state,state.floors?.length&&floorUI.allVisible());
  /* точка, уже поставленная в режиме измерения */
  if(state.tool==="scale"&&pts.length===1){
    const dot=document.createElementNS(SVG_NS,"circle");
    dot.setAttribute("cx",pts[0].x);dot.setAttribute("cy",pts[0].y);dot.setAttribute("r",5/state.scale);
    const guide=document.createElementNS(SVG_NS,"line");
    for(const axis of ["x","y"])for(const end of [1,2])guide.setAttribute(axis+end,pts[0][axis]);
    guide.setAttribute("class","scale-line scale-guide");svg.appendChild(guide);
    dot.setAttribute("class","scale-dot");svg.appendChild(dot);
    return;
  }
  const seg=state.floors?.length?EPFloorSettings.settings(state).scaleSegment:state.scaleSegment;
  if(!seg)return;
  const line=document.createElementNS(SVG_NS,"line");
  line.setAttribute("x1",seg.a.x);line.setAttribute("y1",seg.a.y);
  line.setAttribute("x2",seg.b.x);line.setAttribute("y2",seg.b.y);
  line.setAttribute("class","scale-line");svg.appendChild(line);
  /* засечки на концах, перпендикулярно отрезку */
  const dx=seg.b.x-seg.a.x,dy=seg.b.y-seg.a.y,len=Math.hypot(dx,dy)||1;
  const nx=-dy/len*6,ny=dx/len*6;
  [seg.a,seg.b].forEach(p=>{
    const cap=document.createElementNS(SVG_NS,"line");
    cap.setAttribute("x1",p.x-nx);cap.setAttribute("y1",p.y-ny);
    cap.setAttribute("x2",p.x+nx);cap.setAttribute("y2",p.y+ny);
    cap.setAttribute("class","scale-cap");svg.appendChild(cap);
  });
  const label=document.createElementNS(SVG_NS,"text");
  const lx=(seg.a.x+seg.b.x)/2,ly=(seg.a.y+seg.b.y)/2-9;
  label.setAttribute("x",lx);label.setAttribute("y",ly);
  label.setAttribute("text-anchor","middle");label.setAttribute("class","scale-text");
  /* подпись масштаба остаётся прямой при повороте всего плана — контр-поворот вокруг её якоря (Б3, ч.2а) */
  const a=state.worldAngle||0;if(a)label.setAttribute("transform","rotate("+(-a)+" "+lx+" "+ly+")");
  label.textContent=`${String(seg.meters).replace(".",",")} м`;
  svg.appendChild(label);
}
function updateScaleUi(){
  const hint=$("scaleHint"),btn=$("scaleBtn"),clear=$("clearScaleBtn");
  const ppm=state.floors?.length?EPFloorSettings.settings(state).pxPerMeter:state.pxPerMeter;
  if(ppm){
    hint.textContent=`1 м = ${ppm.toFixed(1)} px · площадь комнат считается в м²`;
    hint.classList.add("is-set");btn.textContent="Задать масштаб заново";clear.hidden=false;
  }else{
    hint.textContent="Масштаб не задан — площадь считается в пикселях";
    hint.classList.remove("is-set");btn.textContent="Задать масштаб";clear.hidden=true;
  }
  renderScaleRuler();
  leftPanel.syncPlanSection();   /* масштаб задали/сбросили — статус секции «Исходный план» + возможное автосворачивание (Редизайн, ч.4) */
}
let scaleResolve=null;
function askScaleLength(pixels){
  $("scaleModalTitle").textContent=(EPFloorSettings.current(state)?.name||"План")+" · Длина отрезка";
  $("scaleLengthInput").value="";
  $("scaleSegmentInfo").textContent=`Длина отрезка на холсте: ${Math.round(pixels)} px. Укажите, скольким метрам он соответствует.`;
  $("scaleModal").classList.add("open");
  setTimeout(()=>{const input=$("scaleLengthInput");input.focus();input.select()},0);
  return new Promise(resolve=>{scaleResolve=resolve});
}
function finishScaleInput(meters){
  if(!scaleResolve)return;
  const resolve=scaleResolve;scaleResolve=null;
  $("scaleModal").classList.remove("open");resolve(meters);
}
async function addScalePoint(x,y){
  if(state.floors?.length){
    const floor=EPFloorSettings.scaleFloor(state,x,y,floorUI.allVisible());
    if(!floor&&!state.scalePoints.length&&floorUI.allVisible()){toast("Нажмите внутри плана нужного этажа");return}
    if(!floor){
      toast("Обе точки должны быть на выбранном этаже «"+EPFloorSettings.current(state).name+"»");return;
    }
    if(!state.scalePoints.length&&floorUI.allVisible())floorUI.highlight(floor.id);
  }
  const target=state.floors?.length?EPFloorSettings.settings(state):state;
  state.scalePoints.push({x,y});
  if(state.scalePoints.length===1){
    renderScaleRuler();
    updateStatus("Отметьте вторую точку эталонного отрезка");
    return;
  }
  const [a,b]=state.scalePoints;
  state.scalePoints=[];
  const pixels=Math.hypot(b.x-a.x,b.y-a.y);
  if(pixels<12){renderScaleRuler();toast("Отрезок слишком короткий — отметьте точки дальше друг от друга");return}
  const guide=$("scaleSvg").querySelector(".scale-guide");
  if(guide){guide.setAttribute("x2",b.x);guide.setAttribute("y2",b.y)}
  const meters=await askScaleLength(pixels);
  if(!meters){renderScaleRuler();setTool("select");updateStatus("Задание масштаба отменено");return}
  target.pxPerMeter=pixels/meters;
  target.scaleSegment={a,b,meters};
  setTool("select");
  updateScaleUi();renderRooms();renderProperties();
  persistProject();
  toast(`${EPFloorSettings.current(state)?.name||"План"} · 1 м = ${target.pxPerMeter.toFixed(1)} px`);
  updateStatus(`Масштаб задан · площади комнат пересчитаны`);
}
function clearScale(){
  const target=state.floors?.length?EPFloorSettings.settings(state):state;
  target.pxPerMeter=null;target.scaleSegment=null;state.scalePoints=[];
  updateScaleUi();renderRooms();renderProperties();
  persistProject();
  toast("Масштаб сброшен");
}

/* ---- Авторазметка плана нейросетью (детекция стен/дверей/окон) ---- */
const ANNOT_STYLE={
  "Wall":{color:"#1e5fd0",ru:"Стены"},
  "Curtain Wall":{color:"#0f9b9b",ru:"Витражные стены"},
  "Window":{color:"#17b3d6",ru:"Окна"},
  "Door":{color:"#e23b3b",ru:"Двери"},
  "Sliding Door":{color:"#f08a24",ru:"Раздв. двери"},
  "Column":{color:"#8b46c8",ru:"Колонны"},
  "Stair Case":{color:"#2fa050",ru:"Лестницы"},
  "Railing":{color:"#a9702f",ru:"Ограждения"},
  "Dimension":{color:"#9aa7b4",ru:"Размеры",hidden:true}
};
function underlayBox(){
  return state.planBox||EPPlanUnderlay.resolve(null,canvas.clientWidth,canvas.clientHeight);
}
function clearAnnotations(){
  const svg=$("detectSvg");if(svg)svg.innerHTML="";
  const lg=$("detectLegend");if(lg){lg.hidden=true;lg.innerHTML=""}
  $("clearAnnotateBtn").hidden=true;
  state.detections=null;
}
function renderAnnotations(){
  const svg=$("detectSvg");if(!svg)return;svg.innerHTML="";
  if(!state.detections||!state.detections.list.length)return;
  const {list,natW,natH}=state.detections;
  const image=EPPlanUnderlay.contain(underlayBox(),natW,natH),counts={};
  list.forEach(d=>{
    const st=ANNOT_STYLE[d.name]||{color:"#20b040"};
    counts[d.name]=(counts[d.name]||0)+1;
    if(st.hidden)return;
    const [x1,y1,x2,y2]=d.box;
    const r=document.createElementNS("http://www.w3.org/2000/svg","rect");
    r.setAttribute("x",image.x+x1/natW*image.width);
    r.setAttribute("y",image.y+y1/natH*image.height);
    r.setAttribute("width",Math.max(1,(x2-x1)/natW*image.width));
    r.setAttribute("height",Math.max(1,(y2-y1)/natH*image.height));
    r.setAttribute("class","detect-box");r.setAttribute("stroke",st.color);r.setAttribute("fill",st.color);
    svg.appendChild(r);
  });
  const lg=$("detectLegend");
  lg.innerHTML=Object.keys(counts).sort((a,b)=>counts[b]-counts[a]).map(name=>{
    const st=ANNOT_STYLE[name]||{color:"#20b040",ru:name};
    const dim=st.hidden?' style="opacity:.5"':'';
    return `<span class="lg-item"${dim}><span class="lg-swatch" style="background:${st.color}"></span>${esc(st.ru||name)} <span class="lg-count">${counts[name]}</span></span>`;
  }).join("");
  lg.hidden=false;
}
async function annotatePlan(){
  const img=$("planImage");
  if(!state.planLoaded||!img.naturalWidth){toast("Сначала загрузите план");return}
  const token=state.planToken;   /* запоминаем поколение подложки ДО первого await */
  const btn=$("annotateBtn");btn.disabled=true;
  showTraceProgress(true,"Распознавание (нейросеть)","Подготовка модели…");
  try{
    await EPFloorplanML.ensureReady({onProgress:msg=>showTraceProgress(true,"Распознавание (нейросеть)",msg)});
    showTraceProgress(true,"Распознавание (нейросеть)","Анализ плана…");
    await new Promise(r=>setTimeout(r,40));
    const res=await EPFloorplanML.detect(img,{conf:0.22,onProgress:msg=>showTraceProgress(true,"Распознавание (нейросеть)",msg)});
    if(planLostDuringOp(token))return;   /* подложку убрали/сменили — не пишем detections и не показываем «Убрать разметку» */
    state.detections={list:res.detections,natW:res.natW,natH:res.natH};
    renderAnnotations();
    $("clearAnnotateBtn").hidden=false;
    showTraceProgress(false);
    const shown=res.detections.filter(d=>!(ANNOT_STYLE[d.name]||{}).hidden).length;
    toast(shown?`Распознано элементов: ${shown} (${EPFloorplanML.backend||"—"})`:"Элементы не распознаны");
    updateStatus(`Распознано элементов: ${shown}`);
  }catch(e){console.error(e);showTraceProgress(false);toast(e.message||"Не удалось распознать план")}
  /* приводим кнопки к нынешнему состоянию подложки, а не «включаем annotateBtn всегда»:
     при живой подложке updatePlanUi вернёт его активным, при убранной — оставит выключенным */
  finally{updatePlanUi()}
}

/* Точки, задающие границы сетки свободного пространства: концы всех линий, центры и
   углы объектов, seed'ы и вершины комнат. Берём ТОЛЬКО реально нарисованное (без
   привязки к блоку) — топология областей между стенами зависит от самих стен, а не
   от пустого поля вокруг, поэтому привязка объектов к комнатам сохраняется. Подложку
   сюда НЕ включаем: пиксели чертежа на деление пространства не влияют. */
function spaceContentPoints(){
  const pts=[];
  allWalls().forEach(w=>{pts.push(w.a,w.b)});
  [...state.devices,...state.posts].forEach(o=>{pts.push({x:o.x,y:o.y},{x:o.x+24,y:o.y+24})});
  state.rooms.forEach(r=>{
    if(r.seedX!=null)pts.push({x:r.seedX,y:r.seedY});
    if(r.polygon)r.polygon.forEach(p=>pts.push(p));
  });
  return pts;
}
/* Радиус «засветки» ячейки стеной. Пока сетка обычной плотности (cell = spaceCell)
   отдаём прежние 7 px — поведение существующих проектов не меняется. Если же
   предохранитель УКРУПНИЛ cell (гигантское содержимое), радиус тянем до ~0.71·cell,
   иначе центры клеток окажутся дальше 7 px от стены и стена «протечёт», слив комнаты. */
function wallRadiusFor(cell){
  return cell>EPConfig.spaceCell?Math.max(EPConfig.wallCellRadius,cell*0.71):EPConfig.wallCellRadius;
}
/* строит карту связных «свободных» областей плана; сам флуд-фолл — в EPGeom.
   На бесконечном холсте размер берём НЕ по блоку, а по bounding box нарисованного
   (EPViewport.spaceGrid: запас + предохранитель на число клеток) — иначе сетка либо
   не накроет объекты за краем листа, либо разрастётся и подвесит интерфейс (пункт 6). */
function buildSpaceComponents(){
  const g=EPViewport.spaceGrid(EPViewport.bounds(spaceContentPoints()),
    {cell:EPConfig.spaceCell,margin:EPConfig.spaceMargin,maxCells:EPConfig.spaceMaxCells});
  return EPGeom.buildSpaceComponents(g.width,g.height,allWalls(),g.cell,wallRadiusFor(g.cell),g.originX,g.originY);
}

/* Контекст привязки: комнаты, разделённые на контурные (polygon) и grid-комнаты (без контура,
   привязка по компоненту связности), и одна карта пространства на всех. Готовит его вызывающий
   ОДИН раз — recalculateRoomAssignments не должен строить карту на каждый объект. prebuiltMap —
   карта, снятая на старте перетаскивания (переиспользуется в getRoomForPoint при подсветке). */
function roomResolveContext(prebuiltMap=null){
  const polyRooms=state.rooms.filter(r=>r.polygon&&r.polygon.length>2);
  const gridRooms=state.rooms.filter(r=>!(r.polygon&&r.polygon.length>2));
  const walls=allWalls();
  let map=prebuiltMap;
  if(gridRooms.length){
    map=map||buildSpaceComponents();
    gridRooms.forEach(r=>{if(r.seedX==null){r.seedX=r.x+55;r.seedY=r.y+18}r.componentId=componentAt(map,r.seedX,r.seedY)});
  }
  if(state.floors?.length){
    EPFloorGeometry.assign(state,state.floors);
    return {polyRooms,gridRooms,map,walls,byFloor:new Map()};
  }
  return {polyRooms,gridRooms,map,walls};
}

/* ⚠️ ЕДИНОЕ ПРАВИЛО «В КАКОЙ КОМНАТЕ ТОЧКА». Раньше оно жило в ДВУХ местах (getRoomForPoint для
   подсветки при перетаскивании и отдельная копия в recalculateRoomAssignments для фактической
   привязки) — расхождение показало бы одну комнату под курсором, а записало бы другую. Сведено
   сюда, потребители лишь готовят контекст.

   Свидетельства — от сильнейшего к слабейшему. Ветви:
     1) настоящее попадание в КОНТУР комнаты (pointInPolygon) — прямое доказательство «точка внутри»;
     2) доступный КОНТУР в пределах roomEdgeTolerance — зонд до нутра комнаты не должен пересечь
        стену. Это чинит объект ровно на границе/в дверном проёме, но не протягивает его через
        глухую стену. Компонента связности здесь намеренно не используется: для точки на стене
        componentAt выбирает сторону порядком обхода клеток и меняет ответ от сдвига сетки;
     3) GRID-комната по компоненту связности — для комнат без контура (ручная подпись без полигона).

   При равном расстоянии до нескольких доступных контуров не выбираем по roomId: автоопределение
   создаёт эти id заново, и без изменения геометрии объект переехал бы в другую комнату. Неоднозначный
   кандидат передаём grid-ветке; если она не разрешает ситуацию — честно оставляем объект без комнаты
   и с видимой меткой, а не меняем схему и деньги молча. */
function resolveRoomForPoint(cx,cy,ctx,floorId){
  if(ctx.byFloor)ctx=EPFloorScope.context(ctx,floorId||EPFloorScope.at(state,cx,cy)||state.floorTarget);
  /* Точку могут накрывать НЕСКОЛЬКО контуров сразу: «комната в комнате» (санузел/чулан посреди зала)
     и поправленная руками комната, оставшаяся на всю площадь ПОВЕРХ дорисованной части (В18). Берём
     САМУЮ ТЕСНУЮ — контур НАИМЕНЬШЕЙ площади: пост/прибор по смыслу относится к тому помещению, что
     его плотнее всего окружает (решение владельца 03.10: «пост в чулане — по чулану, не по залу»).
     Правило «точка → теснейшая накрывающая» ЕДИНО с кликом выбора/удаления на холсте — одна чистая
     функция EPGeom.tightestRoomAtPoint (§7.1), второй копии нет (раньше клик жил своим find по порядку
     массива, и под курсором подсвечивалась одна комната, а удалялась первая — В20 п.2). */
  const hit=tightestRoomAtPoint(cx,cy,ctx.polyRooms);
  if(hit)return hit;
  const tolerance=EPConfig.roomEdgeTolerance;
  if(Number.isFinite(tolerance)&&tolerance>=0){
    const EPS=1e-9;
    let near=null,bestDist=Infinity,nearA=Infinity,ambiguous=false;
    for(const room of ctx.polyRooms){
      const probe=roomContourProbe(cx,cy,room.polygon,ctx.walls||[],EPConfig.roomProbeInset);
      if(probe.blocked||probe.dist>tolerance)continue;
      const a=polygonAreaPx(room.polygon);
      /* Строго ближе — безусловный кандидат. На РАВНОМ расстоянии до нескольких ДОСТУПНЫХ контуров
         выбираем ТЕСНЕЙШИЙ (как ветвь прямого попадания): пост ровно на ОБЩЕЙ наружной кромке чулана
         и зала — pointInPolygon относит кромку наружу, ветвь попадания промахивается и управление
         приходит сюда — относится к чулану, а не остаётся «вне помещений» со схемой и ценой проекта
         (В20 п.1, ДЕНЬГИ). Если же площади ТОЖЕ равны — это не «теснее», а честная двусмысленность
         (объект в зазоре между двумя РАВНЫМИ раздельными комнатами): оставляем видимой сиротой, а не
         выбираем по порядку массива / нестабильному id (§7.1, regress — roomResolveRule). */
      if(probe.dist<bestDist-EPS){near=room;bestDist=probe.dist;nearA=a;ambiguous=false;continue}
      if(Math.abs(probe.dist-bestDist)<=EPS){
        if(a<nearA-EPS){near=room;nearA=a;ambiguous=false}
        else if(a<=nearA+EPS)ambiguous=true;
      }
    }
    if(near&&!ambiguous)return near;
  }
  if(ctx.map&&ctx.gridRooms.length){
    const component=componentAt(ctx.map,cx,cy);
    /* ⚠️ guard component>=0 НЕ случайный. В main правило жило двумя копиями: подсветка
       (getRoomForPoint) отсекала component<0, а фактическая привязка в recalculateRoomAssignments —
       нет. На замурованной точке componentAt даёт -1 и ей, и seed'у grid-комнаты в том же блоке, и
       незащищённая копия делала find(-1===-1), приписывая объект комнате с заблокированным seed'ом.
       Объединение выбрало защищённый вариант. Это МЕНЯЕТ привязку (а значит смету) на входах, где
       componentAt возвращает -1: снимешь guard — вернёшь баг main. Регресс — roomResolveRule.test.js. */
    if(component>=0){
      const inComp=ctx.gridRooms.filter(r=>r.componentId===component);
      /* Одна подпись в компоненте — она и есть ответ (поведение прежнее). НЕСКОЛЬКО подписей в одной
         компоненте (стен между ними нет — обычный случай ручной расстановки) больше НЕ разрешаем
         порядком в массиве: раньше find брал ПЕРВУЮ по списку, и любой объект молча уходил в первую
         комнату — с её отделкой и в её раздел сметы. Различаем настоящим свидетельством: ближайший
         ДОСТИЖИМЫЙ якорь (seedX/seedY). Достижимость — тем же зондом «есть ли стена между», что и во
         второй ветви (segmentsIntersection; стену через сам объект не считаем преградой, как SKIP в
         roomContourProbe): объект не тянем сквозь глухую стену. Ближайших поровну или все перекрыты —
         честный null, объект остаётся «вне помещений» с меткой, а не выбор по нестабильному id/порядку. */
      if(inComp.length===1)return inComp[0];
      if(inComp.length>1){
        const EPS=1e-9,SKIP=1e-6;
        const anchorBlocked=(sx,sy)=>{
          const p1={x:cx,y:cy},p2={x:sx,y:sy};
          for(const w of (ctx.walls||[])){
            if(!w?.a||!w?.b)continue;
            if(distancePointToSegment(cx,cy,w.a.x,w.a.y,w.b.x,w.b.y)<=SKIP)continue;
            if(segmentsIntersection(p1,p2,w.a,w.b))return true;
          }
          return false;
        };
        let near=null,bestDist=Infinity,ambiguous=false;
        for(const room of inComp){
          if(room.seedX==null||anchorBlocked(room.seedX,room.seedY))continue;
          const d=Math.hypot(cx-room.seedX,cy-room.seedY);
          if(d<bestDist-EPS){near=room;bestDist=d;ambiguous=false}
          else if(Math.abs(d-bestDist)<=EPS){ambiguous=true}
        }
        if(near&&!ambiguous)return near;
      }
    }
  }
  return null;
}

function getRoomForPoint(x,y,map=null){
  if(!state.rooms.length)return null;
  return resolveRoomForPoint(x,y,roomResolveContext(map));
}

/* Точечная синхронизация метки «вне помещений» с DOM — по образцу applySelectionClasses.
   Метку пишем ТАМ ЖЕ, где меняется roomId (updateObjectRoom / recalculateRoomAssignments),
   а не в рендере: roomId правится и по путям, которые renderAll не зовут (перенос объекта,
   правка вершин контура), — при простановке только в compactIcon метка расходилась с фактом
   (пост уехал из комнаты, а «!» не появился; вернулся — «!» остался). Критерий «объект вне
   помещений» один на оба потребителя — EPRoomAssign.isOutsideRooms (§7.1), тот же вызов и в
   compactIcon. Узел ищем по глобально уникальному
   data-id (uid с префиксом) — сам класс переключаем без пересоздания сцены. */
function syncNoRoomClass(entity){
  const el=canvas.querySelector('.plan-icon[data-id="'+entity.id+'"]');
  if(el)el.classList.toggle("no-room",EPRoomAssign.isOutsideRooms(entity.roomId,state.rooms.length));
}

function updateObjectRoom(entity){
  const room=getRoomForPoint(entity.x+12,entity.y+12);
  entity.roomId=room?.id||null;
  syncNoRoomClass(entity);   /* метка «вне помещений» — там же, где пишется roomId, а не в рендере */
  return room;
}

function recalculateRoomAssignments(){
  const ctx=roomResolveContext();   /* карта пространства строится один раз на весь пересчёт */
  [...state.devices,...state.posts].forEach(obj=>{
    obj.roomId=resolveRoomForPoint(obj.x+12,obj.y+12,ctx,obj.floorId)?.id||null;
    syncNoRoomClass(obj);   /* метка синхронна с только что записанным roomId; при renderAll иконки затем пересоздаст compactIcon из того же roomId — результат тот же */
  });
}

/* ⚠️ ЕДИНАЯ ТОЧКА «ПРИВЯЗКА ОБЪЕКТОВ К КОМНАТАМ ИЗМЕНИЛАСЬ». Любая правка геометрии
   (стена, линия разметки, перенос комнаты, авто-трассировка) сдвигает объекты между
   помещениями — обновиться обязаны ВСЕ, кто это показывает: план, панель свойств
   выбранного поста (там комната и цена) и сводка. Пока каждый потребитель перечислял
   вызовы сам, контракт из пяти-шести вызовов невозможно было помнить, и его копировали
   неполно — в пяти местах выпал renderProperties: кольцо на плане горит, а карточка
   поста показывает прежнюю комнату. Правило живёт здесь одно, у правки нет краёв.

   paint — чем места различаются в рисовании: renderAll (сам рисует комнаты и планирует
   сохранение) либо колбэк вида ()=>{drawWalls();renderRooms()} / ()=>{drawRoomLines();
   renderRooms()} / renderRooms. save — способ сохранения: scheduleSave, persistProject
   или ничего; scheduleSave и persistProject НЕ взаимозаменяемы, передаётся именно тот,
   что был в месте. Автопересчёт помещений (scheduleRoomsFromLines) сюда не входит —
   это отдельная механика, остаётся на месте вызова. */
function refreshAfterRoomAssignments(paint, save){
  recalculateRoomAssignments();
  paint();
  /* Связи групп зависят от комнаты поста (покомнатное разбиение): пересчёт привязки мог сдвинуть
     пост в другую комнату и переклеить цепочки. Обновляем их здесь единой точкой — не в каждом
     paint-колбэке (когда paint===renderAll, тот тоже зовёт renderGroupLinks; лишний прогон
     идемпотентен и дешёв). */
  renderGroupLinks();
  renderProperties();
  renderSummary();
  if(save)save();
}

function getObjectsInRoom(roomId){
  const result=[];
  state.devices.forEach(d=>{if(d.roomId===roomId)result.push({kind:"device",entity:d,name:product(d.productId)?.name||"Элемент"})});
  state.posts.forEach(p=>{if(p.roomId===roomId)result.push({kind:"post",entity:p,name:postNumberLabel(p)})});
  return result;
}

function renderAll(){
  recalculateRoomAssignments();
  renderDevices();renderPosts();renderRooms();drawWalls();drawRoomLines();renderGroupLinks();renderFloorLighting();
  if(typeof postCompare!=="undefined"&&postCompare)postCompare.render();
  scheduleSave();   /* renderAll идёт после каждой правки состояния — точка автосохранения */
}
/* ⚠️ ЕДИНАЯ ТОЧКА «НАСТРОЙКА ПРОЕКТА ИЗМЕНИЛАСЬ». Обработчик настройки пишет значение
   в EP_DATA.settings и зовёт ТОЛЬКО applyProjectSettings() — россыпь render* по обработчикам
   больше не пишем.

   ЗАЧЕМ. Настройка проекта (схема электрики, тип стены, валюта, курс, надбавка, условия
   сделки) по определению касается ВСЕГО проекта, а не одного объекта: обновиться обязаны все,
   кто её показывает. Пока каждый обработчик перечислял потребителей сам, каждый забывал
   своего — и это был не единичный промах, а один класс дефекта, повторявшийся на каждой
   новой настройке:
     · смена схемы электрики не звала renderProperties — карточка выбранного поста держала
       старый состав и старую стоимость, пока человек не переключится на другой объект;
     · загрузка курса ЦБ (refreshRate) и ручной ввод курса — тот же пропуск renderProperties:
       каталог и смета пересчитывались в рубли, а цена в карточке оставалась в евро;
     · смена типа стены не трогала каталог/шаблоны, хотя подбор коробки у них тот же.
   Расстановка недостающих вызовов по обработчикам этот класс НЕ лечит: следующая добавленная
   настройка заводит его заново — ровно так он и появился здесь трижды.

   ПОЧЕМУ ТАК. Список потребителей должен существовать в ОДНОМ месте — тогда у правки
   физически нет краёв (то же правило, что у EPPosts.boxCount и EPEstimate.postPrice: правило
   в чистой функции, а не размноженное по вызывающим). Новый обработчик настройки не обязан
   помнить, кто ещё её показывает; новый потребитель дописывается сюда один раз и появляется
   во всех обработчиках сразу.

   ПЕРЕРИСОВЫВАЕМ ВСЁ, без разбора «эта настройка влияет только на смету». Такой разбор и есть
   тот самый список, который каждый раз забывают: тип стены влияет на подбор коробки, схема —
   на подстановку механизмов, курс и надбавка — на любое число с ценой, а цены живут и в
   каталоге, и в шаблонах, и в карточке объекта, и в смете. Цена полной перерисовки мала:
   смена настройки — редкое осознанное действие человека, а не кадр анимации.

   ПОРЯДОК. Сперва органы самих настроек (селектор обязан показать записанное значение — иначе
   панель уверяет одно, а расчёт идёт по другому), затем всё, что от настроек считается.
   Сохранение — тоже здесь: изменённая настройка всегда часть проекта, отдельно помнить об
   этом обработчику не нужно.

   ГРАНИЦА. Сюда идёт всякая настройка, от которой зависит хоть что-то ПОКАЗАННОЕ НА ЭКРАНЕ —
   состав, цена, сумма (это все поля EP_DATA.settings, уезжающие в снимок проекта как terms:
   схема, тип стены, валюта, курс, надбавка, работы, материалы, скидка, НДС). Решение тут
   двоичное («видно ли это где-то сейчас?»), а не список потребителей, и при сомнении верный
   ответ — звать applyProjectSettings: лишняя перерисовка безвредна, пропущенная — дефект.
   Снаружи остаются ровно две группы, и у обеих потребитель ровно один:
     · режимы разметки (orthoMode, snapGrid, gridStep, planVisibility) — они в state, а не в
       settings, и их читает только холст (snapPlanPoint / applyGridStyle / applyPlanVisibility);
     · реквизиты КП (settings.docHeader) — их не показывает никто, кроме собственных полей
       ввода; в документ они попадают в момент печати (docHeader() → offerPdf/installSheet). */
function applyProjectSettings(){
  /* 1) органы настроек — показывают ровно то, что записано в EP_DATA.settings */
  updateRateUi();                  /* валюта, курс, надбавка */
  renderLightingSchemeSelect();    /* схема: селектор в панели проекта + строка для чтения в конструкторе */
  renderProjectBacklight();        /* подсветка клавиш: галочка/цвет/напряжение + их доступность */
  /* 2) потребители: от настроек зависят состав постов, цены и суммы */
  renderAll();                     /* объекты плана: подбор коробки и механизмов мог измениться */
  renderTemplates();
  renderProperties();              /* карточка выбранного объекта — тот самый забываемый потребитель */
  renderSummary();
  scheduleSave();                  /* renderAll его уже зовёт, но здесь это явная часть контракта */
}
function showHover(kind,obj,e){
  if(kind==="device"){
    const p=product(obj.productId);
    hover.innerHTML=`<h4>${esc(p.name)}</h4><dl><dt>Артикул</dt><dd>${esc(p.code)}</dd><dt>Цена</dt><dd>${productMoney(p)}</dd><dt>Высота</dt><dd>${esc(obj.height||"не указана")}</dd></dl>`;
  }else{
    const comp=postComposition(obj),frameInfo=comp.frameAvailability,boxUnit=comp.box||comp.boxFallback;
    /* Коробки в подсказке: цена подобранной/фолбэк-коробки × число; если совместимой со
       стандартом коробки нет — честно «не подобрана», без цены (как в составе поста). */
    const boxCell=boxUnit?`${comp.boxCount} × ${money(boxUnit.price)}`:(comp.boxCount?`${comp.boxCount} шт. — не подобрана`:"—");
    /* Подсветка клавиш в подсказке — та же backlightRowSummary, что состав и карточка: «Стоимость
       поста» ниже включает LED, значит подсказка обязана его назвать (или пробел). Нет подсветки → null,
       строки нет, подсказка байт в байт как раньше. */
    const backSummary=backlightRowSummary(comp.backlight);
    const backRow=backSummary?`<dt>Подсветка</dt><dd>${esc(backSummary.text)}</dd>`:"";
    /* Термодатчик терморегулятора (К5а) в подсказке — та же EPThermoSensor.rowSummary, что состав и
       карточка (одна формулировка, §7.1): датчик входит в «Стоимость поста» ниже, значит подсказка
       обязана его назвать. Гейт по comp.sensors: нет плана датчиков (старый рукотворный состав) →
       строки нет, подсказка как раньше. */
    const sensorSummary=comp.sensors&&(comp.sensors.items.length||comp.sensors.gaps.length)?EPThermoSensor.rowSummary(comp.sensors,{money}):null;
    const sensorRow=sensorSummary?`<dt>Термодатчик</dt><dd>${esc(sensorSummary.text)}</dd>`:"";
    const bareDup=typeof bareDuplicateForPost==="function"?bareDuplicateForPost(obj):{hasDuplicate:false};
    const warnReasons=obj.finishWarning?(Array.isArray(obj.finishWarning.reasons)&&obj.finishWarning.reasons.length?obj.finishWarning.reasons:[obj.finishWarning.summary||"Не удалось подобрать отделку комнаты"]):[];
    if(bareDup.hasDuplicate)warnReasons.push(bareDup.reason+(bareDup.extraEur>0?` (+${money(bareDup.extraEur)})`:""));
    const warnHtml=warnReasons.length?`<div class="finish-warn-box finish-warn-hover"><strong>Требует внимания</strong><ul>${warnReasons.map(r=>`<li>${esc(r)}</li>`).join("")}</ul></div>`:"";
    /* Миниатюра собранного поста (та же EPPostImage, что в конструкторе) вместо простыни
       названий — сразу видно рамку, посты и импосты. */
    hover.innerHTML=`<h4>${esc(postNumberLabel(obj))}</h4><div class="hover-thumb">${assembledPostHtml(obj,{size:"sm"})}</div>
    <dl><dt>Накладка</dt><dd>${esc(frameInfo.displayName)}</dd><dt>Коробки</dt><dd>${boxCell}</dd>${backRow}${sensorRow}<dt>Стоимость поста</dt><dd>${moneyShown(postTotalCost(obj))}</dd></dl>${warnHtml}`;
  }
  hover.classList.add("show");positionHover(e);
}
function positionHover(e){const w=clientToWorld(e.clientX,e.clientY);hover.style.left=Math.min(canvas.clientWidth-280,w.x+18)+"px";hover.style.top=Math.max(8,w.y-20)+"px"}
function hideHover(){hover.classList.remove("show")}

/* Точечная синхронизация ВЫДЕЛЕНИЯ с DOM — без пересоздания объектов (корневой дефект:
   раньше любое выделение шло через renderAll, который сносил и заново создавал все
   иконки; узел под указателем оказывался вне документа, и перенос «не работал»).
   Переключаем классы на уже существующих узлах; слой стен перерисовываем отдельно
   (он рисуется инлайн-атрибутами по state.selected — это дёшево, не пересоздание сцены). */
function applySelectionClasses(){
  const sel=state.selected;
  /* §7.1: тот же предикат isSelected, что в compactIcon — одно правило «выделен ли объект», в т.ч.
     член группы постов {kind:"posts"}, а не вторая копия сравнения kind+id. */
  const isSel=(kind,id)=>EPSelection.isSelected(sel,kind,id);
  canvas.querySelectorAll(".plan-icon").forEach(el=>el.classList.toggle("selected",isSel(el.dataset.kind,el.dataset.id)));
  canvas.querySelectorAll(".room-label").forEach(el=>el.classList.toggle("selected",isSel("room",el.dataset.id)));
  const rsvg=$("roomsSvg");
  if(rsvg)rsvg.querySelectorAll(".room-poly").forEach(pg=>{
    /* editing (правка вершин) ставит renderRooms — его не трогаем, только selected */
    if(!pg.classList.contains("editing"))pg.classList.toggle("selected",isSel("room",pg.dataset.roomId));
  });
  if(rsvg)rsvg.querySelectorAll(".room-edge-hit").forEach(el=>{
    el.classList.toggle("is-active",isSel("room",el.dataset.roomId));
  });
  drawWalls();   /* прежняя выделенная стена должна погаснуть; иконки/подписи не трогаются */
}
/* Тихий переход в инструмент «select» на время захвата объекта: меняет состояние и
   активную кнопку, НО не вызывает renderRooms (тот пересоздал бы подпись комнаты, которую
   мы, возможно, сейчас тащим). Слои превью-разметки/линейки перерисовываем — они узлы
   объектов не пересоздают. Возвращает true, если инструмент реально сменился. */
function ensureSelectTool(){
  if(state.tool==="select")return false;
  state.tool="select";state.pending=null;state.wallPoints=[];
  state.roomLinePoints=[];state.roomLineIds=[];state.roomLineHover=null;state.scalePoints=[];
  canvas.classList.remove("placing","measuring","drawing");
  document.querySelectorAll("[data-tool]").forEach(b=>b.classList.toggle("active",b.dataset.tool==="select"));
  drawWalls();drawRoomLines();renderScaleRuler();updateStatus();
  return true;
}
/* Выделение объекта точечно: классы на существующих узлах + панель свойств. НЕ renderAll —
   иначе на каждый клик пересоздавались бы все иконки (см. applySelectionClasses). Выделение
   в снимок проекта не входит, поэтому автосохранение здесь не нужно. */
function selectEntity(kind,id){state.selected={kind,id};applySelectionClasses();renderProperties()}
/* Найти существующий узел объекта (для клавиатурного сдвига — двигаем узел, не пересоздаём). */
function findEntityNode(kind,id){
  let found=null;
  canvas.querySelectorAll(".plan-icon,.room-label").forEach(el=>{if(el.dataset.kind===kind&&el.dataset.id===String(id))found=el});
  return found;
}
/* Сдвиг выделенного объекта клавиатурой (PLAN 4): узел двигаем точечно, привязку к
   помещению и счётчики пересчитываем на каждом шаге (шаги дискретные — не жест, полная
   перерисовка комнат допустима). Полигональные комнаты стрелками не двигаем: у них своя
   правка вершин. Возвращает true, если что-то сдвинули (чтобы погасить прокрутку страницы). */
function moveSelectedBy(dx,dy){
  const sel=state.selected;if(!sel)return false;
  if(sel.kind==="device"||sel.kind==="post"){
    const obj=state[sel.kind==="device"?"devices":"posts"].find(x=>x.id===sel.id);if(!obj)return false;
    const beforeRoom=obj.roomId??null;
    obj.x+=dx;obj.y+=dy;
    const node=findEntityNode(sel.kind,sel.id);if(node){node.style.left=obj.x+"px";node.style.top=obj.y+"px"}
    updateObjectRoom(obj);
    if(sel.kind==="post"&&typeof finishPostMove==="function")finishPostMove([obj],(obj.roomId??null)!==beforeRoom?[obj]:[]);
    renderRooms();renderProperties();renderSummary();scheduleSave();
    return true;
  }
  if(sel.kind==="room"){
    const obj=state.rooms.find(x=>x.id===sel.id);if(!obj||(obj.polygon&&obj.polygon.length>2))return false;
    obj.x+=dx;obj.y+=dy;obj.seedX=obj.x+55;obj.seedY=obj.y+18;
    refreshAfterRoomAssignments(renderRooms, scheduleSave);
    return true;
  }
  /* Группа постов (Б5 ч.2): двигаем ВСЕ выделенные посты на одну и ту же мировую дельту (экранное
     направление в мировую уже перевёл moveSelectedByKey — сигнатуру (dx,dy) не трогаем, она общая с
     одиночным сдвигом). Узлы иконок сдвигаем точечно, как у одиночного поста, затем ЕДИНОЙ точкой
     контракта пересчитываем привязку к комнатам, связи групп, карточку и смету и сохраняем — так
     каждый пост попадает в ту комнату, куда переехал его центр, а сумма сметы ей соответствует.
     Шаг истории один на нажатие; удержание дополняет его через _historyAmend (как у одиночного —
     флаг ставит moveSelectedByKey). Карточка группы в renderProperties заново подсветит членов
     (applySelectionClasses), поэтому выделение на холсте сохраняется. */
  if(sel.kind==="posts"){
    const ids=new Set(sel.ids.map(String));
    const moved=state.posts.filter(p=>ids.has(String(p.id)));
    if(!moved.length)return false;
    const beforeRooms=new Map(moved.map(p=>[p.id,p.roomId??null]));
    moved.forEach(p=>{
      p.x+=dx;p.y+=dy;
      const node=findEntityNode("post",p.id);if(node){node.style.left=p.x+"px";node.style.top=p.y+"px"}
    });
    refreshAfterRoomAssignments(renderRooms);
    const changed=moved.filter(p=>(p.roomId??null)!==beforeRooms.get(p.id));
    if(typeof finishPostMove==="function")finishPostMove(moved,changed);
    scheduleSave();
    return true;
  }
  return false;
}
/* Сдвиг выделенного стрелкой (PLAN 4). Вынесен из document.onkeydown ОТДЕЛЬНОЙ функцией, чтобы правило
   истории при удержании проверялось автотестом (тело onkeydown стенд не режет). Возвращает true, если
   сдвиг произошёл (handler тогда гасит стрелку preventDefault).
   УДЕРЖАНИЕ = ОДИН ШАГ (решение владельца 06.10): первое нажатие (e.repeat=false) открывает шаг,
   автоповторы (e.repeat=true) дополняют его через _historyAmend. Отдельные нажатия без удержания
   приходят с e.repeat=false и остаются отдельными шагами; отпускание клавиши ничего не закрывает —
   следующее обычное нажатие снова push. */
function moveSelectedByKey(e){
  const step=e.shiftKey?1:state.gridStep;
  const nudge={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]}[e.key];
  if(!nudge)return false;
  /* Стрелки двигают объект в ЭКРАННЫХ направлениях (влево на экране = влево при любом угле мира):
     экранное направление переводим в мировую дельту обратной матрицей R(−worldAngle). Длина шага —
     шаг сетки в мире (поворот длину сохраняет). При worldAngle=0 — прежние (dx,dy) без изменений. */
  const a=(state.worldAngle||0)*Math.PI/180,c=Math.cos(a),s=Math.sin(a);
  const wx=nudge[0]*c+nudge[1]*s,wy=-nudge[0]*s+nudge[1]*c;
  _historyAmend=e.repeat;
  try{return moveSelectedBy(wx,wy)}finally{_historyAmend=false}
}
function removeEntity(kind,id){
  if(kind==="wall"){removeWall(id);return}
  const key={device:"devices",post:"posts",room:"rooms"}[kind];state[key]=state[key].filter(x=>x.id!==id);state.selected=null;renderAll();renderProperties();renderSummary();
}
/* Удалить НАБОР выделенных постов (Б5 ч.2) — ОДНА точка правила «удалить посты»: и клавиша Delete по
   группе, и кнопка карточки зовут её. ОДИН фильтр по множеству id → один renderAll → ОДИН шаг истории
   (Ctrl+Z возвращает все разом); цикл removeEntity дал бы N шагов. Снимаем выделение, renderAll
   пересчитывает привязку к комнатам и планирует сохранение, карточка и смета — следом (как у removeEntity).
   Одиночное удаление поста (removeEntity) не трогаем: у него своя ветка и свой одиночный шаг. */
function removePosts(ids){
  const kill=new Set((ids||[]).map(String));
  if(!kill.size)return;
  state.posts=state.posts.filter(p=>!kill.has(String(p.id)));
  state.selected=null;renderAll();renderProperties();renderSummary();
}
/* Удаление выделенного клавишей Delete. Вынесено из document.onkeydown ОТДЕЛЬНОЙ функцией (как
   moveSelectedByKey), чтобы правило проверялось поведенческим стендом — тело onkeydown стенд не режет.
   Группа {kind:"posts"} (поля id у неё нет) — одним removePosts (один шаг истории, Ctrl+Z вернёт все);
   одиночное выделение (.id есть) — прежним removeEntity (свой одиночный шаг). Возвращает true, если
   что-то удалено. */
function deleteSelectedEntity(){
  const sel=state.selected;if(!sel)return false;
  if(sel.kind==="posts"){removePosts(sel.ids);return true}
  if(sel.id!=null){removeEntity(sel.kind,sel.id);return true}
  return false;
}
/* Какой комнате принадлежат СМОНТИРОВАННЫЕ сейчас поля #roomName/#roomArea. Нужен flushRoomDraft:
   поля читаются из DOM, но по одному DOM не понять, чью комнату они правят, — а панель может уже
   перерисовываться для ДРУГОЙ комнаты, и коммит обязан уйти в ту, чьи поля стоят на экране.
   Пишется в ветке комнаты (см. ниже) там же, где монтируются поля; переживает смену выделения. */
let mountedRoomId=null;
/* Коммит незавершённого черновика комнаты ДО замены props.innerHTML (см. EPRoomDraft — там
   зачем и почему). Решение о коммите — в чистой функции; здесь только чтение полей из DOM и
   применение результата (updateRoomLabelText/persistProject, как при blur/Enter, БЕЗ renderProperties —
   рекурсии между ними нет). */
/* updateRoomLabelText (точечное обновление подписи комнаты без пересоздания слоя .room-label)
   вынесено в js/rooms.js — почему без renderRooms см. комментарий там; сюда приходит через attach. */
function flushRoomDraft(){
  const nameEl=$("roomName"),areaEl=$("roomArea");
  if(!nameEl||!areaEl)return;                          /* ветка комнаты не смонтирована → но-оп */
  const room=state.rooms.find(x=>x.id===mountedRoomId);   /* нет → комнату удалили, не воскрешаем */
  const res=EPRoomDraft.commit({name:nameEl.value,area:areaEl.value},room||null);
  if(!res.commit)return;
  room.name=res.name;room.area=res.area;
  updateRoomLabelText(room);   /* точечно, без renderRooms — flush идёт из beginPress (см. выше) */
  const ftEl=props.querySelector(".room-facing-title");if(ftEl)ftEl.innerHTML=EPRoomVariantsUi.facingTitle(room);   /* К8б: тот же приём для заголовка блока отделки — назван новым именем сразу, без renderProperties */
  persistProject();
}
/* §7.1: где живёт выделенная сущность — ОДНА карта kind→поиск на входе панели свойств. Ветки
   берут готовый объект отсюда и второй способ его искать не заводят. Стена лежит в двух
   списках (ручные + автообрисовка) — склейка та же, что в applySelectionClasses/removeWall. */
function findSelectedEntity(kind,id){
  if(kind==="device")return state.devices.find(x=>x.id===id);
  if(kind==="post")return state.posts.find(x=>x.id===id);
  if(kind==="wall")return [...state.walls,...state.autoWalls].find(x=>x.id===id);
  if(kind==="room")return state.rooms.find(x=>x.id===id);
  return null;
}
/* Состояние групп света РАЗМЕЩЁННОГО поста для панели свойств. ЗАЧЕМ ОТДЕЛЬНЫЙ БЛОК: поле группы
   живёт в конструкторе у слота клавиши и появляется лишь после «Редактировать» — из панели поста
   не было видно даже, что группы существуют, узнавали только по строке в готовом КП. Показываем
   явно: у клавиши с именем группы — это имя (может связывать её в проходную с одноимённой клавишей
   другого поста), у клавиши без имени — что это ОТДЕЛЬНЫЙ ВЫКЛЮЧАТЕЛЬ (см. правило resolveGroup в
   модуле групп: имя пусто = самостоятельный свет, механизм и цена считаются молча, это не пробел).
   Клавиш в посте нет вовсе → задавать негде.
   ⚠️ Слоты и «что такое место управления» — те же, что у конструктора (EPBuilderSlots.fromPost +
   keySlotKind), имя нормализуем тем же normalizeGroup, которым оно печатается везде: второй копии
   разбора поста, предиката места и правила написания имени не заводим (§7.1). keySlotKind(id)===true —
   ровно тот случай, когда конструктор рисует поле ввода группы (isControlPlaceItem: клавиша ИЛИ
   цельное изделие), поэтому и здесь считаем местами только его: «потерянное место» (артикул выпал,
   keySlotKind===null) — забота расчёта групп, а не этой подсказки. */
function postGroupsPropHtml(post){
  const keys=EPBuilderSlots.fromPost(post,keySlotKind).filter(s=>keySlotKind(s.id)===true);
  if(!keys.length)
    return `<div class="post-groups"><div class="post-groups-head">Группы света</div>`
      +`<small class="prop-hint">В посте нет мест управления — группы света задавать негде.</small></div>`;
  const rows=keys.map((s,i)=>{
    const isDimmer=controlPlaceKind(product(s.id))==="dimmer";
    const name=EPLightingGroups.normalizeGroup(s.group);
    const cross=EPLightingGroups.normalizeGroup(s.cross);
    const mech=isDimmer?null:EPLightingGroups.roleOverrideOf({roleOverride:s.mech});
    const mechLabel=mech?EPLightingGroups.ROLE_LABELS[mech]:"";
    /* Связывает клавишу НОМЕР (проходная); имя — подпись для документов; без того и другого клавиша
       это отдельный выключатель (а ведущий диммер — сам себе силовой модуль). Ручной механизм
       (ВАРИАНТ C) — отдельной пометкой, только когда выбран и слот не ведущий диммер. */
    const main=cross?`проходная № ${esc(cross)}${name?` «${esc(name)}»`:""}`:(name?esc(name):(isDimmer?"ведущий диммер":"отдельный выключатель"));
    const extra=mechLabel?`<em>механизм: ${esc(mechLabel)} (вручную)</em>`:"";
    return `<div class="post-group-row ${cross||name?"has-group":"no-group"}"><span>Место ${i+1}</span>`
      +`<b>${main}</b>${extra}</div>`;
  }).join("");
  return `<div class="post-groups"><div class="post-groups-head">Группы света</div>${rows}`
    +`<small class="prop-hint">Проходную задаёт № проходной: одинаковый номер связывает клавиши по всему проекту — в одной рамке, разных комнатах и на разных этажах. `
    +`Название («Группа света») используется только для подписи и документов. Без номера клавиша — обычный выключатель (если механизм не выбран вручную).</small></div>`;
}
function renderFloorLighting(){
  EPFloorLighting.render({state,nav:$("floorLightNav"),canvas,keySlotKind,
    jump:id=>EPFloorLighting.focus(id,{state,floorUI,selectEntity,view,viewportCenter,setView,
      updateZoomUi,scheduleSave,half:POST_ICON_HALF})});
}
function renderProperties(){
  flushRoomDraft();   /* §7.1: правило «сначала закоммить черновик» в одной точке — покрывает все ~25 вызовов */
  /* Список готовых постов сужается по цвету накладки ВЫБРАННОЙ комнаты (ОТДЕЛКА-ПОРЯДОК, п.5). Держим
     его синхронным с выделением ОДНОЙ точкой — здесь: renderProperties и так зовётся на каждой смене
     выделения и правке цвета комнаты (§7.1 «правило в одном месте»), рассыпать renderTemplates по всем
     этим местам значило бы снова забыть одно из них. Стоит ДО ранних return — иначе снятие выделения
     (пустой selected / удалённая сущность) не сбросило бы фильтр обратно на «показать всё». */
  renderTemplates();
  /* Группа постов (Б5, ч.1). СНАЧАЛА нормализуем: пост мог быть удалён пересчётом контуров, пока
     группа выбрана, — EPSelection.normalize отсевает мёртвые id и схлопывает набор до одного поста
     ({kind:"post"}) или до null. Поэтому ниже обычные ветки получают уже действительное выделение.
     updateSelectionCount стоит ПОСЛЕ нормализации и ДО ранних return — надпись показывает итоговое N. */
  if(state.selected&&state.selected.kind==="posts")
    state.selected=EPSelection.normalize(state.selected.ids,state.posts.map(p=>p.id));
  updateSelectionCount();
  if(state.floors?.length>1)renderFloorLighting();
  /* Краткий статус секции «Свойства» (Редизайн 2): что выбрано. По умолчанию пусто — ветки ниже
     ставят подпись выбранного (№ поста / имя комнаты / имя элемента / «Стена» / «Постов: N»). Это
     ОТРАЖЕНИЕ выделения, логику свойств не трогает. */
  $("propsStatus").textContent="";
  if(state.selected&&state.selected.kind==="posts"){
    applySelectionClasses();   /* подсветить членов группы точечно, без пересоздания сцены */
    /* Карточка группы: заголовок «Выделено постов: N» и СУММАРНАЯ стоимость = Σ напечатанных цен постов
       (та же postTotalCost; цена уже в валюте показа — moneyShown без повторного ×курс). Без «Редактировать»
       (правка нескольких постов разом смысла не имеет). «Удалить выделенные (N)» (Б5 ч.2) зовёт ту же
       removePosts, что и клавиша Delete, — одно правило удаления набора и один шаг истории. */
    const ids=state.selected.ids.slice();   /* фиксируем состав ДО возможной перерисовки — для обработчика кнопки */
    $("propsStatus").textContent="Постов: "+ids.length;
    const light=projectLighting();
    const total=ids.reduce((s,id)=>{const p=state.posts.find(x=>x.id===id);return p?s+postTotalCost(p,light):s},0);
    props.className="";
    props.innerHTML=`<label>Выделено постов<input value="${esc(String(ids.length))}" disabled></label>
    <label>Суммарная стоимость<input value="${esc(moneyShown(total))}" disabled></label>
    <small class="prop-hint">Выделено несколько постов. Их можно разом перетащить мышью, сдвинуть стрелками или удалить клавишей Delete; Ctrl+клик добавляет или убирает пост.</small>
    <div class="property-actions"><button class="btn ghost" id="removeSelectedPosts">Удалить выделенные (${esc(String(ids.length))})</button></div>`;
    $("removeSelectedPosts").onclick=()=>removePosts(ids);
    return;
  }
  if(!state.selected){props.className="empty-properties";props.innerHTML="Выберите объект на плане";return}
  const {kind,id}=state.selected;
  /* §7.1: одна проверка «выделенная сущность ещё жива» ДО входа в ветки. Пересчёт контуров
     (buildRoomsFromLines) удаляет авто-комнаты и создаёт заново с новым id, а state.selected
     на старую комнату никто не чистит — та же дыра во всех ветках (d/p/r читались без проверки).
     Нет объекта → выделение недействительно: снимаем его, гасим подсветку на холсте точечно
     (applySelectionClasses, без renderAll — инвариант beginPress), показываем то же пустое
     состояние, что при !state.selected, вместо TypeError. */
  const entity=findSelectedEntity(kind,id);
  if(!entity){state.selected=null;applySelectionClasses();props.className="empty-properties";props.innerHTML="Выберите объект на плане";return}
  props.className="";
  if(kind==="device"){
    const d=entity,p=product(d.productId);
    $("propsStatus").textContent=p.name;
    const room=state.rooms.find(r=>r.id===d.roomId);
    props.innerHTML=`<label>Элемент<input value="${esc(p.name)}" disabled></label>
    <label>Комната<input value="${esc(room?.name||"Не назначена")}" disabled></label>
    <label>Высота установки<input id="propHeight" value="${esc(d.height||"300 мм")}"></label>
    <label>Цена<input value="${productMoney(p)}" disabled></label>
    <div class="property-actions"><button class="btn ghost" id="removeSelected">Удалить</button></div>`;
    /* ⚠️ ПРАВКА В ПАНЕЛИ СВОЙСТВ ОБЯЗАНА СОХРАНЯТЬСЯ — то же правило, что у ветки комнаты ниже
       (commitRoomFields → flushRoomDraft → persistProject). Здесь высота писалась только в объект в памяти: она попадала
       в подсказку и в лист монтажника, но исчезала при перезагрузке страницы, если после неё
       ничего больше не двигали. Кнопки «Сохранить» у одиночного элемента нет — поле одно, —
       поэтому сохраняем отложенно, прямо по вводу (scheduleSave склеивает поток нажатий). */
    /* Поток ввода высоты — ОДИН шаг истории (решение владельца 06.10): fieldInputSave открывает шаг
       первым символом и дополняет его дальше, endFieldEdit (потеря фокуса) закрывает поток. */
    $("propHeight").oninput=e=>{d.height=e.target.value;fieldInputSave(e.target)};
    $("propHeight").onblur=endFieldEdit;
    $("removeSelected").onclick=()=>removeEntity(kind,id);
  }else if(kind==="post"){
    const p=entity;
    $("propsStatus").textContent=postNumberLabel(p);
    const room=state.rooms.find(r=>r.id===p.roomId);
    /* ⚠️ КАРТОЧКА ОБЯЗАНА БЫТЬ СОГЛАСОВАНА САМА С СОБОЙ. «Механизмов / коробок» считает состав
       ПОСТА (post.mechanismIds — то, что занимает модули рамки), а «Стоимость» — полная цена
       поста, в которую входят и механизмы групп света (EPEstimate.postPrice; они стоят ЗА
       клавишами и в mechanismIds не входят и войти не могут). Рядом стояли несогласованные
       число и цена: три механизма, а денег на четыре. Поэтому подставленные расчётом механизмы
       названы ОТДЕЛЬНОЙ строкой — теми же словами и тем же фильтром (billableLighting), что в
       панели «Состав поста» конструктора и в смете. Расчёт групп света берём ОДИН на карточку
       (он же уходит в цену), иначе панель считала бы его дважды на каждое выделение.
       ⚠️ Формулировку строки собирает ОДНА функция lightingRowSummary — она же в конструкторе:
       карточка была согласована ТОЛЬКО ПО НАЙДЕННЫМ и показывала «2 шт.» там, где мест
       управления три, — пробел подбора из неё было не видно. */
    const light=projectLighting();
    const comp=postComposition(p);   /* один расчёт состава на карточку: и число коробок, и подсветка */
    const lightSummary=lightingRowSummary(lightingRowsFor(p,light));
    /* Подсветка клавиш — тем же backlightRowSummary, что панель «Состав поста» и подсказка: LED в
       цене поста, значит карточка, показывающая эту цену, обязана его назвать (или пробел). */
    const backSummary=backlightRowSummary(comp.backlight);
    /* Термодатчик терморегулятора (К5а) — тем же EPThermoSensor.rowSummary, что подсказка и состав
       поста (одна формулировка, §7.1): датчик в цене поста, значит карточка, показывающая эту цену,
       обязана его назвать. Гейт по comp.sensors — старый рукотворный состав без плана датчиков не падает. */
    const sensorSummary=comp.sensors&&(comp.sensors.items.length||comp.sensors.gaps.length)?EPThermoSensor.rowSummary(comp.sensors,{money}):null;
    /* Тип стены поста прямо в панели свойств. Настройки стены проекта больше нет (К4б) — у поста
       всегда свой тип стены либо общий дефолт «бетон». ownWall различает, задан ли тип стены
       пользователем (для подписи «свой»); curWall — фактически действующий (свой либо solid). */
    const ownWall=p.wallType==="solid"||p.wallType==="hollow";
    const curWall=EPPosts.postWallType(p,"solid");
    const hasCompare=typeof postCompare!=="undefined"&&postCompare;
    const pinned=hasCompare&&postCompare.isPinned(p.id);
    const relatedIds=hasCompare?postCompare.getRelated(p):[];
    const compareRow=hasCompare?`<div class="property-compare-actions"><button class="btn ghost small" id="pinPostBtn" type="button" title="Закрепить или снять карточку для сравнения (или Shift+клик по посту)">${pinned?"Открепить":"Закрепить"}</button>${relatedIds.length>1?`<button class="btn ghost small" id="compareRelatedBtn" type="button" title="Закрепить карточки всех постов этой проходной группы">Сравнить связанные (${relatedIds.length})</button>`:""}</div>`:"";
    const bareDup=typeof bareDuplicateForPost==="function"?bareDuplicateForPost(p,light):{hasDuplicate:false};
    const warnReasons=p.finishWarning?(Array.isArray(p.finishWarning.reasons)&&p.finishWarning.reasons.length?p.finishWarning.reasons:[p.finishWarning.summary||"Не удалось подобрать отделку комнаты"]):[];
    if(bareDup.hasDuplicate){
      const extraSum=(typeof EPBareDuplicate!=="undefined"&&EPBareDuplicate&&typeof EPBareDuplicate.extraShown==="function")
        ?EPBareDuplicate.extraShown(bareDup.duplicates,{rate:displayRate(),currency:displayCurrency(),EPEstimate})
        :0;
      const extraText=extraSum>0?` (+${moneyShown(extraSum)})`:(bareDup.extraEur>0?` (+${money(bareDup.extraEur)})`:"");
      warnReasons.push(bareDup.reason+extraText);
    }
    const finishWarnHtml=warnReasons.length
      ?`<div class="finish-warn-box" role="alert"><strong>Требует внимания</strong><ul>${warnReasons.map(r=>`<li>${esc(r)}</li>`).join("")}</ul><div style="display:flex;gap:6px;flex-wrap:wrap">${bareDup.hasDuplicate?`<button type="button" class="btn small finish-warn-fix" id="stripBareDupBtn">Убрать лишний голый механизм</button>`:""}<button type="button" class="btn small finish-warn-fix" id="fixFinishWarnBtn">Исправить в конструкторе</button></div></div>`
      :"";
    props.innerHTML=`${finishWarnHtml}<label>Пост<input value="${esc(postNumberLabel(p))}" disabled></label>
    <label>Комната<input value="${esc(room?.name||"Не назначена")}" disabled></label>
    <label>Механизмов / коробок<input value="${p.mechanismIds.length} / ${comp.boxCount}" disabled></label>
    <label>Тип стены<select id="postWallSelect">
      <option value="solid"${curWall==="solid"?" selected":""}>Бетон, кирпич, сплошные стены</option>
      <option value="hollow"${curWall==="hollow"?" selected":""}>ГКЛ и полые стены</option>
    </select></label>
    <small class="prop-hint prop-wall-source${ownWall?" own":""}">${ownWall?"Свой тип стены поста":"По умолчанию: бетон"}</small>
    ${lightSummary?`<label>Механизмы групп света<input value="${esc(lightSummary.text)}" disabled></label>`:""}
    ${backSummary?`<label>Подсветка клавиш<input value="${esc(backSummary.text)}" disabled></label>`:""}
    ${sensorSummary?`<label>Термодатчик<input value="${esc(sensorSummary.text)}" disabled></label>`:""}
    ${postGroupsPropHtml(p)}
    <label>Стоимость<input value="${moneyShown(postTotalCost(p,light))}" disabled></label>
    <div class="property-actions"><button class="btn primary" id="editSelected">Редактировать</button><button class="btn ghost" id="removeSelected">Удалить</button></div>${compareRow}`;
    if($("stripBareDupBtn"))$("stripBareDupBtn").onclick=()=>{
      if(typeof EPBareDuplicate==="undefined"||!EPBareDuplicate)return;
      const curDup=bareDuplicateForPost(p);
      if(!curDup.hasDuplicate)return;
      const cleaned=EPBareDuplicate.stripDuplicates(p,curDup);
      if(!cleaned.removedCount)return;
      p.mechanismIds=cleaned.mechanismIds;
      if(cleaned.keyGroups)p.keyGroups=cleaned.keyGroups;
      if(cleaned.keyCrossNumbers)p.keyCrossNumbers=cleaned.keyCrossNumbers;
      if(cleaned.keyMechanisms)p.keyMechanisms=cleaned.keyMechanisms;
      if(cleaned.flatHalves)p.flatHalves=cleaned.flatHalves;
      renderAll();renderProperties();renderSummary();scheduleSave();
      toast(`Убрано лишних голых механизмов: ${cleaned.removedCount}`);
    };
    if($("fixFinishWarnBtn"))$("fixFinishWarnBtn").onclick=()=>openPostBuilder({placedId:id});
    $("editSelected").onclick=()=>openPostBuilder({placedId:id});$("removeSelected").onclick=()=>removeEntity(kind,id);
    if($("pinPostBtn"))$("pinPostBtn").onclick=()=>postCompare.togglePin(p.id);
    if($("compareRelatedBtn"))$("compareRelatedBtn").onclick=()=>postCompare.pinRelated(p);
    /* Правка типа стены поста — тем же механизмом охвата, что и конструктор (savePostBuilder →
       askWallScope): охват спрашиваем ДО любых записей, пишем ЯВНО каждому адресату из
       EPPosts.wallTypeTargets, а вопрос задаём только когда однотипных больше одного.
       Перерисовываем в обработчике по действию человека, а не в теле renderProperties,
       поэтому renderAll здесь допустим. */
    $("postWallSelect").onchange=async e=>{
      const wall=e.target.value==="hollow"?"hollow":"solid";
      /* Выбор уже действующего значения ничего не меняет и не «прибивает» дефолтный тип к
         посту — то же условие, что wallChanged в savePostBuilder. */
      if(wall===EPPosts.postWallType(p,"solid"))return;
      let scope="self";
      const twins=EPPosts.wallTypeTargets(state.posts,p,"sameType");
      if(twins.length>1){
        scope=await askWallScope(twins.length,wall);
        if(!scope){renderProperties();return}   /* отказ — ничего не пишем, select возвращаем к прежнему значению */
      }
      EPPosts.wallTypeTargets(state.posts,p,scope).forEach(x=>{x.wallType=wall});
      renderAll();renderProperties();renderSummary();persistProject();
      toast(scope==="sameType"?"Тип стены обновлён у поста и всех однотипных":"Тип стены поста обновлён");
    };
  }else if(kind==="wall"){
    const wobj=entity;
    $("propsStatus").textContent="Стена";
    const len=wobj?Math.round(Math.hypot(wobj.b.x-wobj.a.x,wobj.b.y-wobj.a.y)):0;
    const wallTypeHtml=(typeof EPWallSegments!=="undefined"&&EPWallSegments)?EPWallSegments.wallSegmentTypeHtml(wobj):"";
    props.innerHTML=`<label>Тип<input value="${wobj?.auto?"Стена (автообрисовка)":"Стена (вручную)"}" disabled></label>
    <label>Длина на холсте<input value="${len} px" disabled></label>
    ${wallTypeHtml}
    <div class="property-actions"><button class="btn ghost" id="removeSelected">Удалить линию</button></div>`;
    if(wallTypeHtml&&wobj){
      props.querySelectorAll("[data-wall-seg]").forEach(btn=>btn.onclick=()=>setWallSegmentType(wobj,btn.dataset.wallSeg||null));
    }
    $("removeSelected").onclick=()=>removeWall(id);
  }else{
    const r=entity;
    $("propsStatus").textContent=r.name||"Комната";
    const roomObjects=getObjectsInRoom(r.id);
    const isPoly=r.polygon&&r.polygon.length>2;
    const autoArea=roomAutoAreaText(r);
    const areaHint=!isPoly?"Контур не определён — площадь задаётся вручную"
      :autoArea?`Расчёт по контуру: ${autoArea}`
      :`Задайте масштаб плана, чтобы получить м². Сейчас контур: ${Math.round(polygonAreaPx(r.polygon)).toLocaleString("ru-RU")} px²`;
    /* Схема электрики комнаты. ⚠️ ОТСУТСТВИЕ r.lightingScheme — это «как в проекте», а не «своя»
       (EPRoom.roomLightingScheme): ownScheme различает наличие собственной валидной схемы у
       комнаты, curScheme — фактически действующую (свою либо проектную). Названия и пояснение
       (note) схемы берём из единого списка EPLightingGroups.SCHEMES — второй копии нет.
       В отличие от типа стены поста, у комнаты есть ЯВНЫЙ возврат к наследованию — пункт «Как в
       проекте»: он снимает поле (см. обработчик), а не пишет в него значение проекта. */
    const projScheme=lightingScheme();
    const projSchemeItem=EPLightingGroups.SCHEMES.find(s=>s.id===projScheme);
    const ownScheme=EPLightingGroups.SCHEMES.some(s=>s.id===r.lightingScheme)?r.lightingScheme:null;
    const curScheme=EPRoom.roomLightingScheme(r,projScheme,EPLightingGroups.SCHEMES);
    const curSchemeItem=EPLightingGroups.SCHEMES.find(s=>s.id===curScheme);
    const schemeLabel=item=>`${item.label}${item.supported?"":" — расчёт недоступен"}`;
    const schemeOptions=`<option value=""${ownScheme?"":" selected"}>Как в проекте${projSchemeItem?` (${esc(projSchemeItem.label)})`:""}</option>`
      +EPLightingGroups.SCHEMES.map(item=>`<option value="${esc(item.id)}"${item.id===ownScheme?" selected":""}>${esc(schemeLabel(item))}</option>`).join("");
    /* Монтажный стандарт комнаты — ПЕРВЫЙ критерий отделки (встреча 24.08 §4.1: «первое, что должны
       мы выбрать»): выбор стандарта сразу отсекает неподходящие серии и накладки. Тот же приём, что у
       коллекции: значения из каталога (frameStandardList), действующее — через EPRoom.roomFrameFacing
       (мёртвое → «не задан», r.standard не трогаем). Подпись человеку — словом (EPCatalog.standardLabel),
       а не кодом IT/DE. */
    /* Варианты отделки комнаты (К8а): до пяти наборов (вариант 1 = плоские поля, 2..5 — moreVariants;
       всё в EPRoomVariants). Поля отделки ниже строятся из ВЫБРАННОЙ вкладки (facingEntity) — EPRoom.*
       читают любой объект, вариант отдаётся им как «комната», второй трактовки списков нет (§7.1).
       Вкладка — состояние интерфейса: смена комнаты → Вариант 1. Посты пока по варианту 1 (часть 3). */
    const roomVariants=EPRoomVariants.list(r);
    const roomVariantIdx=EPRoomVariantsUi.activeIndex(r.id,roomVariants.length);
    const facingEntity=roomVariants[roomVariantIdx];
    /* К8г: одно валидирование поля отделки ВЫБРАННОГО варианта (мёртвое → null, не сужает), как в
       roomCatalogFilter у окна поста — один источник (§7.1). Опции каждого поля СУЖЕНЫ верхними полями
       варианта (правило «нельзя собрать несовместимое» в facingFieldOptionsHtml поверх того же
       productsForRoom, что у мастера): несовместимые скрыты, сохранённое несовместимое (А) — «(не подходит)». */
    const facingValidate=(v,p)=>p==="collection"?EPRoom.roomCollection(v,frameCollectionList()):EPRoom.roomFrameFacing(v,p,p==="standard"?frameStandardList():frameFacingList(p));
    /* В27: снятое значение показываем с пометкой; правило/текст — в EPRoomVariantsUi/EPRoom, здесь пул снятых (byKindOff) и проводка. roomCatalogFilter не трогаем: facingValidate → null, подбор не сужается. */
    const roomFrames=byKind("frame");
    const roomFramesOff=byKindOff("frame");
    const facingDisc=p=>EPRoomVariantsUi.facingDiscontinued(roomFrames,roomFramesOff,facingEntity,p);
    const roomStd=facingValidate(facingEntity,"standard"),roomStdDisc=facingDisc("standard");
    const standardOptions=EPRoomVariantsUi.facingFieldOptionsHtml(roomFrames,facingEntity,"standard","Не задан — накладки любого стандарта",facingValidate,roomFramesOff);
    const roomColl=facingValidate(facingEntity,"collection"),roomCollDisc=facingDisc("collection");
    const collectionOptions=EPRoomVariantsUi.facingFieldOptionsHtml(roomFrames,facingEntity,"collection","Не задана — предлагать все накладки",facingValidate,roomFramesOff);
    /* К12 ч.1: шаг отделки с одним значением в текущем отборе не показываем — то же правило, что в
       окне подбора (EPRoomVariantsUi.visibleFacingProps → EPFramePicker.visibleSteps, §7.1: одна
       функция «когда прятать»). Для каталога VIMAR это убирает «Форму» и из селекторов списка, и из
       сводки вида «С картинками» (facingChosen строится из этого же facingSpecs). Сохранённое
       frameShape в данных остаётся (поле не трогаем) и продолжает сужать отбор. */
    const visibleFacingProps=EPRoomVariantsUi.visibleFacingProps(roomFrames,facingEntity,facingValidate,roomFramesOff);   /* В27: признак со снятым значением показываем, даже если правило видимости его прячет */
    /* Отделка (E14): материал, форма, цвет. Плейсхолдер/подсказку держим ПОФИЛЬДНО из-за рода слова
       (материал «задан», форма «задана»). Опции — тот же facingFieldOptionsHtml. id room_<признак>Select. */
    const facingSpecs=[
      {prop:"frameMaterial",label:"Материал накладки",empty:"Не задан — любой материал",on:"Предлагаются накладки только этого материала",off:"Материал не задан — не сужается"},
      {prop:"frameShape",label:"Форма накладки",empty:"Не задана — любая форма",on:"Предлагаются накладки только этой формы",off:"Форма не задана — не сужается"},
      {prop:"frameColor",label:"Цвет накладки",empty:"Не задан — любой цвет",on:"Предлагаются накладки только этого цвета",off:"Цвет не задан — не сужается"}
    ].filter(spec=>visibleFacingProps.has(spec.prop)).map(spec=>{
      const cur=facingValidate(facingEntity,spec.prop);
      const disc=facingDisc(spec.prop);   /* В27: снятое значение — показать с пометкой, не «не задан» */
      const options=EPRoomVariantsUi.facingFieldOptionsHtml(roomFrames,facingEntity,spec.prop,spec.empty,facingValidate,roomFramesOff);
      return {...spec,cur,disc,options};
    });
    const facingFieldsHtml=facingSpecs.map(spec=>
      `<label class="room-facing-field">${esc(spec.label)}<select id="room_${spec.prop}Select">${spec.options}</select></label>`
      +EPRoomVariantsUi.facingHintHtml(spec.prop,spec.cur,spec.disc,spec.on,spec.off)).join("");
    /* К12 ч.3: шаг «Цвет механизмов» в списке — над МЕХАНИЗМАМИ (EPMechColor), видимость тем же правилом,
       что в окне подбора (§7.1). Значения/опции/видимость даёт EPRoomVariantsUi, app.js — только склейка. */
    const roomMechs=byKind("mechanism");
    const mechColorShow=EPRoomVariantsUi.mechColorVisible(roomMechs,facingEntity);
    const mechColorCur=EPRoomVariantsUi.mechColorValue(facingEntity);
    const mechColorFieldHtml=mechColorShow
      ?`<label class="room-facing-field">Цвет механизмов<select id="room_mechColorSelect">${EPRoomVariantsUi.mechColorFieldOptionsHtml(roomMechs,facingEntity,"Не задан — любой цвет механизмов")}</select></label>`
        +`<small class="prop-hint prop-collection-source${mechColorCur?" own":""}">${esc(mechColorCur?"В посте этой комнаты предлагаются механизмы только этого цвета":"Цвет механизмов не задан — в посте любой цвет")}</small>`
      :"";
    /* Отделка накладки — ДВА ВИДА одного и того же выбора (согласовано с владельцем 15.09): «Списком»
       (готовые селекторы E13/E14) и «С картинками» (шаговый мастер поверх ТОГО ЖЕ отбора). Вид —
       привычка человека (frameFacingView, EPPrefs), не свойство проекта. В виде «С картинками» на
       месте селекторов — сводка выбранного (чтобы «что выбрано в одном виде, видно в другом») и
       кнопка мастера. Значения сводки — те же валидированные roomColl/facingSpecs, что и у списка. */
    const facingView=frameFacingView();
    /* В27: подсказку под селектором (снятое → предупреждение, иначе задано/не задано) собирает модуль одним выражением (facingHintHtml), как поля материал/форма/цвет выше — в app.js только склейка. */
    const standardFieldHtml=`<label class="room-standard-field">Стандарт монтажа<select id="roomStandardSelect">${standardOptions}</select></label>`
      +EPRoomVariantsUi.facingHintHtml("standard",roomStd,roomStdDisc,"Конструктор поста в этой комнате предлагает накладки только этого монтажного стандарта","Стандарт не задан — предлагаются накладки любого стандарта");
    const collectionFieldHtml=`<label class="room-collection-field">Коллекция накладок<select id="roomCollectionSelect">${collectionOptions}</select></label>`
      +EPRoomVariantsUi.facingHintHtml("collection",roomColl,roomCollDisc,"Конструктор поста в этой комнате предлагает накладки только этой коллекции","Коллекция не задана — предлагаются все накладки каталога");
    /* Стандарт монтажа — первый критерий отделки, но пока он не выбран, сводка о нём молчала и человек
       не находил слово «Стандарт» (В3). Поэтому в виде «С картинками» у него СВОЯ строка над кнопкой
       мастера, видимая ВСЕГДА: «не задан» или название (тот же EPCatalog.standardLabel, что в селекторе
       списка). Значение — тот же валидированный roomStd (мёртвый → «не задан»). Из общей сводки
       стандарт убран, чтобы не показываться дважды; и пустой текст сводки зависит от него: при
       заданном стандарте «предлагаются все накладки каталога» было бы неправдой. */
    /* В27: снятое значение попадает и в сводку вида «С картинками» — с той же пометкой (facingValueMark), что в селекторе списка, иначе показал бы «не задано». */
    const facingChosen=[roomColl||roomCollDisc?`Серия: ${EPRoomVariantsUi.facingValueMark("collection",roomColl||roomCollDisc,!!roomCollDisc)}`:null]
      .concat(facingSpecs.filter(s=>s.cur||s.disc).map(s=>`${s.label}: ${EPRoomVariantsUi.facingValueMark(s.prop,s.cur||s.disc,!!s.disc)}`))
      .concat(mechColorCur?[`Цвет механизмов: ${mechColorCur}`]:[]).filter(Boolean);
    const facingBody=facingView==="list"
      ?standardFieldHtml+collectionFieldHtml+facingFieldsHtml+mechColorFieldHtml
      :`<div class="room-facing-summary room-facing-standard${roomStd?" own":""}">Стандарт: ${esc(roomStd?EPCatalog.standardLabel(roomStd):roomStdDisc?EPRoomVariantsUi.facingValueMark("standard",EPCatalog.standardLabel(roomStdDisc),true):"не задан")}</div>
        <div class="room-facing-summary${facingChosen.length?" own":""}">${facingChosen.length?esc(facingChosen.join(" · ")):(roomStd?"Серия, материал, форма и цвет не заданы":"Отделка не задана — предлагаются все накладки каталога")}</div>
        <button type="button" class="btn ghost room-facing-pick-btn" id="roomFramePickerBtn">Подобрать накладку</button>`;
    /* К8г, решение владельца (Б): под полями отделки ВЫБРАННОГО варианта — строка, когда под него нет
       ни одной накладки. Текст/условия — существующие frameFacingEmptyText/frameFacingSelectionLabels
       (та же формулировка, что у хинта окна поста; §7.1); функции — в ПРАВОЙ ветке тернарника. */
    const facingHiddenProps=EPRoomVariants.FIELDS.filter(p=>!visibleFacingProps.has(p));
    const facingEmptyNote=EPRoomVariantsUi.variantHasNoFrames(roomFrames,facingEntity,facingValidate)
      ?`<small class="prop-hint room-facing-none">${esc(frameFacingEmptyText(frameFacingSelectionLabels(roomCatalogFilter(facingEntity),facingHiddenProps).join(", ")))}</small>`
      :"";
    const roomPostsCount=(state.posts||[]).filter(p=>p.roomId===r.id).length;
    const roomHasFinishFlag=typeof EPPostFinishAdapt!=="undefined"&&EPPostFinishAdapt&&typeof finishAdaptDeps==="function"
      ?EPPostFinishAdapt.roomHasFinish(r,finishAdaptDeps()):false;
    const recalcRoomPostsBtnHtml=(roomHasFinishFlag&&roomPostsCount>0)
      ?`<button type="button" class="btn ghost small room-recalc-posts-btn" id="recalcRoomPostsBtn">Пересчитать посты комнаты (${roomPostsCount})</button>`
      :"";
    const facingBlockHtml=`<div class="room-facing-block">
      ${EPRoomVariantsUi.tabsHtml(roomVariants,roomVariantIdx)}
      <div class="room-facing-head"><span class="room-facing-title">${EPRoomVariantsUi.facingTitle(r)}</span>
        <div class="room-facing-view" role="group" aria-label="Вид выбора отделки">
          <button type="button" id="roomFacingViewList" class="room-facing-view-btn${facingView==="list"?" active":""}" aria-pressed="${facingView==="list"}">Списком</button>
          <button type="button" id="roomFacingViewPictures" class="room-facing-view-btn${facingView==="pictures"?" active":""}" aria-pressed="${facingView==="pictures"}">С картинками</button>
        </div>
      </div>
      ${facingBody}
      ${facingEmptyNote}
      ${recalcRoomPostsBtnHtml}
      ${EPRoomVariantsUi.removeBtnHtml(roomVariants)}
    </div>`;
    props.innerHTML=`<label>Название комнаты<input id="roomName" value="${esc(r.name)}" autocomplete="off"></label>
    <label>Площадь<input id="roomArea" value="${esc(r.area||"")}" placeholder="${esc(autoArea||"Например, 18,6 м²")}" autocomplete="off"></label>
    <small class="prop-hint">${esc(areaHint)}${r.area?.trim()?" · сейчас показано ручное значение":""}</small>
    ${isPoly?`<div class="prop-hint-row"><span>Вершин контура: <b>${r.polygon.length}</b>${r.edited?" · контур правился вручную":""}</span>
      <button class="link-btn" id="editRoomPolygon">Править контур</button></div>`:""}
    <div class="room-equipment-box"><div class="room-equipment-head"><span>Оборудование комнаты</span><b>${roomObjects.length}</b></div>
      ${roomObjects.length?roomObjects.map(o=>`<div class="room-equipment-row"><span>${esc(o.name)}</span><small>${o.kind==="post"?"Пост":"Элемент"}</small></div>`).join(""):'<div class="room-equipment-empty">В этой комнате пока нет оборудования</div>'}
    </div>
    <div class="property-save-state" id="roomSaveState">Сохраняется автоматически при выходе из поля</div>
    <label class="room-scheme-field">Схема электрики<select id="roomSchemeSelect">${schemeOptions}</select></label>
    <small class="prop-hint prop-scheme-source${ownScheme?" own":""}">${ownScheme?"Своя схема комнаты":`Унаследована от проекта: ${esc(projSchemeItem?projSchemeItem.label:projScheme)}`}</small>
    ${curSchemeItem&&curSchemeItem.note?`<small class="prop-hint prop-scheme-note">${esc(curSchemeItem.note)}</small>`:""}
    ${EPRoomWalls.wallKindsFieldHtml(r)}
    ${(typeof EPWallSegments!=="undefined"&&EPWallSegments)?EPWallSegments.roomEdgesFieldHtml(r,esc):""}
    ${facingBlockHtml}`;
    mountedRoomId=r.id;   /* этим полям принадлежит комната r — flushRoomDraft коммитит именно в неё */
    /* Владелец подтвердил автосохранение 03.09: кнопки «Сохранить изменения» больше нет.
       Blur, Enter и любая перерисовка панели сходятся в ОДИН flushRoomDraft — второго правила
       нормализации имени/площади и безусловного persistProject здесь не держим. */
    const commitRoomFields=()=>{
      flushRoomDraft();
      $("roomSaveState").textContent="Изменения сохранены";
    };
    const editPolygonBtn=$("editRoomPolygon");
    if(editPolygonBtn)editPolygonBtn.onclick=()=>setTool("vertex");
    ["roomName","roomArea"].forEach(field=>{
      $(field).onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();commitRoomFields()}};
      $(field).onblur=commitRoomFields;
    });
    /* Схема электрики применяется СРАЗУ по change (как тип стены поста и высота элемента), а не
       через черновик имени/площади: у неё свой орган и своё немедленное действие. «Как в проекте»
       (value="") СНИМАЕТ поле — так комната возвращается к наследованию, а не запоминает текущую
       схему проекта как свою (иначе смена настройки проекта её бы уже не двигала). Перерисовку
       зовём из обработчика по действию человека (инвариант beginPress не нарушается — он про тело
       renderProperties). Расчёт групп света здесь НЕ трогаем (часть 3) — только хранение и вид. */
    /* Коллекция накладок применяется СРАЗУ по change (свой орган, как схема и тип стены).
       «Не задана» (value="") СНИМАЕТ поле — комната возвращается к «предлагать все накладки».
       ⚠️ КОЛЛЕКЦИЯ — НЕ ДЕНЕЖНАЯ НАСТРОЙКА: это фильтр КАТАЛОГА в конструкторе, состав и цена
       существующих постов от неё не зависят (смета считает по товарам постов, коллекция в
       estimate.js не входит). Поэтому renderSummary/renderAll здесь НЕ нужны — сумма и
       спецификация не меняются; перерисовываем только карточку комнаты (обновить подпись
       «задана/не задана») и сохраняем. Так E13 не повторяет шесть закрытых входов «сумма
       поменялась молча»: она вообще ничего в деньгах и составе не двигает. */
    /* Переключатель вида отделки (списком / с картинками) — привычка человека: пишем в EPPrefs, а
       НЕ в проект, и перерисовываем карточку (тело блока меняется), без persistProject — проект от
       вида не зависит. Кнопка мастера открывает шаговый выбор для ЭТОЙ комнаты (r). Обе кнопки есть
       в любом виде, поэтому вешаем их до ветки «Списком». */
    const bindFacingView=(id,view)=>{const b=$(id);if(b)b.onclick=()=>{EPPrefs.set("frameFacingView",view);renderProperties();};};
    bindFacingView("roomFacingViewList","list");
    bindFacingView("roomFacingViewPictures","pictures");
    const framePickBtn=$("roomFramePickerBtn");
    if(framePickBtn)framePickBtn.onclick=()=>openFramePicker(r);
    const recalcRoomBtn=$("recalcRoomPostsBtn");
    if(recalcRoomBtn)recalcRoomBtn.onclick=()=>recalculateRoomPostsFinish(r.id);
    /* Селекторы коллекции и отделки существуют ТОЛЬКО в виде «Списком» — в виде «С картинками» их в
       разметке нет, обработчики на несуществующие узлы вешать нельзя (в браузере $() вернёт null). */
    if(facingView==="list"){
      /* Стандарт, коллекция и отделка применяются СРАЗУ по change и пишутся в ВЫБРАННЫЙ вариант
         (roomVariantIdx) через EPRoomVariantsUi.writeField — один каскад EPRoomVariants на все
         селекторы и на мастер (§7.1). Признаки НЕ денежные (в estimate.js не входят, посты пока по
         варианту 1): renderSummary/renderAll не нужны — только перерисовать карточку и сохранить.
         «Не задан» (value="") СНИМАЕТ признак. Один цикл на все селекторы — правило в одной точке. */
      [["roomStandardSelect","standard"],["roomCollectionSelect","collection"]]
        .concat(facingSpecs.map(spec=>["room_"+spec.prop+"Select",spec.prop]))
        .concat(mechColorShow?[["room_mechColorSelect","mechColor"]]:[])   /* К12 ч.3: шаг цвета механизмов, если виден */
        .forEach(([selId,prop])=>{
          $(selId).onchange=e=>{
            /* Сначала РУЧНОЕ поле тем же каскадом EPRoomVariants (стирает поля ниже), потом К12 ч.2 —
               единственный оставшийся вариант каждого пустого поля (кроме стандарта) подставляем сам,
               тем же EPFramePicker.autoFill, что в окне подбора (§7.1). sel берём из ВАРИАНТА (уже
               очищенного list): catalog-мёртвое значение в нём остаётся константой отбора и writeSelection
               его сохранит — автозаполнение не трогает заданных полей. Запись — тем же writeSelection, что
               у мастера: одно ручное действие + автозаполнение = один persistProject = один шаг истории. */
            EPRoomVariantsUi.writeField(r,roomVariantIdx,prop,e.target.value);
            const variant=EPRoomVariants.list(r)[roomVariantIdx];
            const filled=EPFramePicker.autoFill(roomFrames,variant,framePickerDeps,{skip:["standard"]});
            /* К12 ч.3: автозаполнение распространяется и на цвет механизмов (единственный вынужденный цвет
               серии), как в окне подбора — иная семантика, отдельным EPMechColor.autoValue. */
            if(!filled.mechColor){const only=EPMechColor.autoValue(roomMechs,filled,mechColorDeps);if(only)filled.mechColor=only;}
            EPRoomVariantsUi.writeSelection(r,roomVariantIdx,filled);
            renderProperties();persistProject();
            if(typeof notifyRoomFinishChanged==="function")notifyRoomFinishChanged(r);
          };
        });
    }
    $("roomSchemeSelect").onchange=e=>{
      const val=e.target.value;
      if(val)r.lightingScheme=val; else delete r.lightingScheme;
      /* ⚠️ СХЕМА КОМНАТЫ — ДЕНЕЖНАЯ НАСТРОЙКА (часть 3: расчёт групп света идёт по комнатам).
         renderSummary обязателен: #grandTotal/#specList/#lightingSummary/#outsideRoomsStatus
         пишутся ТОЛЬКО в нём,
         и без него панель показывала бы старую сумму, а кэш уже сброшен — следующий экспорт КП
         напечатал бы новую. Экран и документ об одном проекте противоречить не могут.
         Список потребителей тот же, что у схемы ПРОЕКТА (applyProjectSettings). */
      renderAll();renderProperties();renderSummary();persistProject();
    };
    EPRoomWalls.bindRoomFields(r,{$,persistProject});   /* К4в: привязка чекбоксов отметок стен — в модуле (разметка вставлена выше) */
    if(typeof EPWallSegments!=="undefined"&&EPWallSegments){
      props.querySelectorAll("[data-room-edge]").forEach(selEl=>{
        selEl.onchange=()=>setRoomEdgeWall(r,Number(selEl.dataset.roomEdge),selEl.value||null);
      });
    }
    EPRoomVariantsUi.bindTabs(r,{$,renderProperties,persistProject});   /* К8а: вкладки вариантов, «+ вариант», «Удалить вариант» — в модуле (разметка вставлена выше) */
  }
}
/* ---- Группы света и схема электрики проекта (C8) ------------------------------------
   Правила схемы («сколько мест управления группой → какие роли механизмов») живут в чистом
   EPLightingGroups, связка с проектом (места из постов, подбор по каталогу, печатный блок) —
   в чистом EPLightingPlan. Здесь, как и в buildEstimate, только подстановка зависимостей
   приложения: доступ к каталогу и к настройкам проекта. */
/* ЕДИНОЕ ОПРЕДЕЛЕНИЕ «МЕСТО УПРАВЛЕНИЯ» (§7.1). Клавиша (накладка на голый механизм, partRole="key")
   ИЛИ ЦЕЛЬНОЕ изделие с ролью управления светом — клавиша и механизм в одном артикуле (09001), у
   него нет partRole, а controlRole одна из ролей группы света (switch/changeover/inverter/button, те
   же строки, что EPLightingGroups.ROLES), ИЛИ ведущий диммер (23 артикула VIMAR — сам является силовым
   управляющим модулем, а связанные клавиши получают звонковые кнопки). Возвращает "key"|"integrated"|
   "dimmer"|null. Голый механизм, розетка, датчик движения (controlRole="sensor") и Bluetooth
   (controlRole="bluetooth") местами управления НЕ являются: они не встают в проходную и не заменяются
   по числу мест. Все, кому нужно «есть ли здесь место / поле группы», спрашивают ЭТУ функцию, а не
   заводят второй предикат. Однострочная стрелка и самодостаточная регулярка НЕ случайно: поведенческие
   тесты вырезают её из app.js по одной и запускают в пустом vm-контексте. */
const controlPlaceKind=item=>!item?null:item.partRole==="key"?"key":(!item.partRole&&(item.controlRole==="switch"||item.controlRole==="changeover"||item.controlRole==="inverter"||item.controlRole==="button")?"integrated":(item.kind==="mechanism"&&!item.partRole&&/^(?:09135\.1|14135\.1|14136|19135\.1|19136\.1|20135\.1|20136\.1|21134|30135)(?:\.|$)/i.test(String(item.code||"").trim())?"dimmer":null));
const isKeyProduct=item=>controlPlaceKind(item)==="key";
const isControlPlaceItem=item=>controlPlaceKind(item)!==null;
const isBareMechanism=item=>!!item&&item.partRole==="bare_mechanism";
/* Место ли управления механизм с таким артикулом — ОДИН предикат на все правки слотов (чтение поста,
   замена механизма, миграция старых проектов). Ответ ТРЁХЗНАЧНЫЙ, как того требует
   EPBuilderSlots.keepsGroup: true — место управления (клавиша ИЛИ цельное изделие), false — товар в
   каталоге есть и местом не является, null — товара в каталоге НЕТ. Третий ответ не равен второму:
   артикул мог выпасть из прайса, и снимать по этому поводу группу нельзя — это стёрло бы настоящее
   место управления, которое расчёт обязан показать пробелом «потерянная клавиша» (EPLightingPlan.collect). */
const keySlotKind=id=>{const item=product(id);return item?isControlPlaceItem(item):null};
/* Схема электрики — свойство ПРОЕКТА (лежит рядом с типом стены в EP_DATA.settings и едет в
   terms). Нераспознанный идентификатор откатываем на классическую: она же дефолт data.js и
   она же требуемое поведение для проектов, сохранённых до появления поля. */
function lightingScheme(){
  const id=EP_DATA.settings.lightingScheme;
  return EPLightingGroups.SCHEMES.some(s=>s.id===id)?id:"classic";
}
/* Расчёт групп света ПО КОМНАТАМ: роль механизма (выключатель / переключатель / инвертор) зависит
   от числа мест группы, а у каждой комнаты своя схема электрики и свои группы — «Кухня» в двух
   комнатах это ДВЕ независимые группы (ЧАСТЬ 3). Раскрой по комнатам и слияние обратно в один план
   делает чистый EPLightingByRoom.planByRooms; здесь только подстановка зависимостей приложения.
   posts обычно state.posts; конструктор подаёт проект вместе с редактируемым постом (см.
   builderPostDraft), иначе показал бы выключатель там, где в проекте уже второе место той же группы.
   ⚠️ КОМНАТУ МЕСТА берём из поста (post.roomId), а не из места: место её не несёт, а привязка
   пересчитывается recalculateRoomAssignments на каждый renderAll. Карту строим из ТЕХ ЖЕ posts,
   по которым собраны места, — тогда и черновик конструктора попадает в свою комнату. */
function lightingFor(posts){
  const places=EPLightingPlan.collect(posts,{product,seriesOf:productSeries,controlKind:controlPlaceKind});
  const mechs=byKind("mechanism");
  const mechsOff=byKindOff("mechanism");   // снятые механизмы — запас для сохранённых проектов (Д2)
  /* ⚠️ ПОДБОР — СВОЙ (EPLightingPlan.resolveMechanism), а НЕ EPCatalog.compatibleMechanisms:
     тот при отсутствии пересечения серий возвращает ВЕСЬ список («лучше показать всё, чем
     ничего»), и механизм чужой серии молча уехал бы в смету — клавиша Plana с механизмом
     Eikon это неверная цена и физически несобираемый пост. Контракт модуля требует строгий
     null и изделие обязательно с артикулом.
     Неоднозначность (в серии несколько кандидатов на роль, разобрать нечем) не решаем монетой:
     копим и показываем человеку — см. ambiguityHtml. findMechanism — ОДНА замыкающая функция на
     все партиции, поэтому ambiguous копится сквозь них (planByRooms отдаёт ей один и тот же deps). */
  const ambiguous=new Map();
  /* Зависимости строгого подбора ЗАМЕНЫ цельного изделия — читалки атрибутов каталога. Цвет
     сравниваем ТЕМ ЖЕ facingColorKey, что и отбор начинки под цвет комнаты (§7.1), модульность —
     тем же mechanismSpan, что раскладка поста; серия/семья — как у отбора товара. */
  const replacementDeps={
    seriesOf:productSeries,spanOf:mechanismSpan,
    /* Цвет для замены — ТЕМ ЖЕ colorOf (столбец‖название‖артикул), что окно поста (К14 ч.1): у
       «Управления светом» столбец цвета часто пуст, белый 19100.B несёт цвет только в названии. Правило
       живёт одним выражением в EPMechColor.colorKey, второй копии чтения цвета здесь нет. ОТЛИЧИЕ от
       сметы/автозамены/отбора начинки осознанно: те остаются на столбце (решение владельца 01.11). */
    colorKeyOf:item=>EPMechColor.colorKey(item,{keyOf:EPCatalog.facingColorKey}),
    fgOf:item=>(item&&item.functionalGroup)||null,fsgOf:item=>(item&&item.functionalSubgroup)||null
  };
  /* Пробный и окончательный подбор используют один каталог и критерии. Проба
     для распределения ролей не добавляет предупреждений о невыбранных вариантах. */
  const resolveLightingMechanism=({role,series,kind,source})=>{
    if(kind==="integrated")return EPLightingPlan.resolveReplacement({role,source},mechs,replacementDeps);
    /* Активные артикулы главнее. Снятые — запас для сохранённых проектов,
       когда в активных нет ни результата, ни неоднозначного выбора. */
    return EPCatalogPool.pick(pool=>EPLightingPlan.resolveMechanism({role,series,key:source},pool),mechs,mechsOff,r=>!!r.product||r.ambiguous);
  };
  const planDeps={
    seriesOf:productSeries,
    probeMechanism:query=>resolveLightingMechanism(query).product,
    findMechanism:query=>{
      const {role,series,kind,source}=query;
      const found=resolveLightingMechanism(query);
      if(found.ambiguous){
        const integrated=kind==="integrated";
        const key=integrated?"i|"+(source&&source.id)+"|"+role:role+"|"+series.join("|");
        ambiguous.set(key,{role,series:integrated?productSeries(source):series,candidates:found.candidates});
      }
      return found.product;
    }
  };
  const projScheme=lightingScheme();
  const roomById=new Map(state.rooms.map(r=>[r.id,r]));
  const roomOfPost=new Map((Array.isArray(posts)?posts:[]).map(p=>[p&&p.id, p&&p.roomId!=null?p.roomId:null]));
  /* Ранг комнаты для порядка блока групп света — тот же, что у листа монтажника (installSheetForProject):
     помещения в порядке state.rooms, «без комнаты» последним. Порядок задаётся здесь, а не в документе,
     чтобы он остался детерминированным (см. planByRooms). */
  const roomOrder=new Map(state.rooms.map((r,i)=>[r.id,i]));
  const plan=EPLightingByRoom.planByRooms({
    places,projectScheme:projScheme,
    projectSchemeLabel:(EPLightingGroups.SCHEMES.find(s=>s.id===projScheme)||{}).label||"",
    partitionKeyOf:place=>{const rid=roomOfPost.get(place.postId);return rid==null?null:rid;}, /* пост без комнаты → партиция схемы проекта */
    /* проходная (crossNo) СКВОЗНАЯ — её места в ОДНУ партицию, не по комнатам (В21); схема/предупреждение — см. lightingByRoom */
    crossKeyOf:place=>EPLightingGroups.crossGroupKey(place.crossNo),
    crossMixedGap:{kind:EPLightingGroups.GAPS.CROSS_MIXED_SCHEMES,text:EPLightingGroups.GAP_TEXTS[EPLightingGroups.GAPS.CROSS_MIXED_SCHEMES]},
    /* нераспознанный/отсутствующий id схемы у комнаты откатывается на проект — EPRoom.roomLightingScheme */
    schemeForPartition:key=>key==null?projScheme:EPRoom.roomLightingScheme(roomById.get(key),projScheme,EPLightingGroups.SCHEMES),
    /* подпись комнаты у группы/реле/пробела в документе; «без комнаты» — как в листе монтажника */
    labelForPartition:key=>key==null?"Без помещения":((roomById.get(key)||{}).name||""),
    /* порядок партиций = порядок помещений в листе монтажника; неизвестная/«без комнаты» — в конец */
    orderForPartition:key=>key==null?Infinity:(roomOrder.has(key)?roomOrder.get(key):Infinity),
    plan:EPLightingGroups.plan,planDeps
  });
  const rowsMap=EPLightingPlan.rowsByPost(plan,places,EPLightingGroups.GAP_TEXTS);
  const bareDuplicates=(typeof EPBareDuplicate!=="undefined"&&EPBareDuplicate&&typeof EPBareDuplicate.analyzeProject==="function")
    ? EPBareDuplicate.analyzeProject(posts,{product,lightingRowsOf:po=>rowsMap.get(EPLightingPlan.postKey(po))||[],postKey:EPLightingPlan.postKey})
    : {posts:[],totalExtraEur:0};
  return {plan,places,rows:rowsMap,ambiguous:[...ambiguous.values()],bareDuplicates};
}
function bareDuplicateForPost(post,light){
  if(!post||typeof EPBareDuplicate==="undefined"||!EPBareDuplicate||typeof EPBareDuplicate.analyzePost!=="function"){
    return {hasDuplicate:false,duplicates:[],extraEur:0,summary:"",reason:""};
  }
  const l=light===undefined?projectLighting():light;
  const rows=(l&&l.rows instanceof Map)?(l.rows.get(EPLightingPlan.postKey(post))||[]):[];
  return EPBareDuplicate.analyzePost(post,{product,lightingRows:rows});
}
/* Строки групп света ОДНОГО поста с номером модуля клавиши. Номер берём из той же
   EPPosts.moduleLayout, что рисует слоты конструктора: там сборка показана одним рядом слева
   направо, и «модуль 2» на экране обязан быть тем же модулем, что в строке группы света.
   ⚠️ ЛИСТ МОНТАЖНИКА ПЕРЕПИСЫВАЕТ ЭТОТ НОМЕР НА СВОЙ (см. buildPostSheet): в его карточке
   немецко-французская сборка разложена ПО ПОСТАМ-коробкам, и адрес модуля там «пост.модуль».
   Это не две нумерации одного экрана, а разные адреса разных представлений — внутри каждого
   документа адрес ровно один, и это то, что читает человек. */
function lightingRowsFor(post,light){
  if(!light)return[];
  const rows=light.rows.get(EPLightingPlan.postKey(post))||[];
  /* Номер модуля клавиши — тем же spanForFrame, что ёмкость/картинка (К12 ч.4): клавиша 22751 в
     кнопочной накладке Flat занимает одну прорезь (spanIn тождествен базовой ширине), как и прочие
     1-модульные механизмы, поэтому spanForFrame === mechanismSpan — номера прежние. */
  const layoutSpan=(typeof spanForFrame==="function"?spanForFrame:(()=>mechanismSpan))(frameProduct(post.frameId));
  const layout=EPPosts.moduleLayout(post.mechanismIds,{product,mechanismSpan:layoutSpan});
  return rows.map(r=>Object.assign({},r,
    {moduleLabel:layout[r.keyIndex]?layout[r.keyIndex].label:String(Number(r.keyIndex)+1)}));
}
/* СТРОКА «МЕХАНИЗМЫ ГРУПП СВЕТА» — ОДНА ФОРМУЛИРОВКА НА ВСЕ ЭКРАНЫ (карточка поста на плане и
   панель «Состав поста» в конструкторе).
   ⚠️ СОГЛАСОВАНО ПО МЕСТАМ, А НЕ ПО НАЙДЕННЫМ. Обе панели печатали число ПОДОБРАННЫХ механизмов
   («2 шт.»), и пост с тремя клавишами, у которого один механизм не подобрался (в Neve Up нет
   инвертора), показывал «3 механизма» и «2 механизма групп света» рядом — числа спорили друг с
   другом, а про пробел карточка молчала вовсе. Теперь строка называет и НУЖНО, и ПОДОБРАНО, и
   сам пробел — тем же способом, каким пробел называется в смете и в листе монтажника: словами,
   а не молчанием. Деньги при этом считаются по-прежнему только по подобранным (billableLighting
   — тот же фильтр, что в смете), пробел стоит 0 и цену не двигает.
   rows — строки мест ЭТОГО поста (lightingRowsFor). Мест нет вовсе → null: строки в панели не
   будет, как и раньше. */
function lightingRowSummary(rows){
  const c=EPEstimate.lightingCounts(rows);   /* счёт — в смете, рядом с billableLighting; здесь только слова */
  if(!c.need)return null;
  return Object.assign({},c,{
    text:c.gaps
      ? `${c.found} из ${c.need} · ${moneyShown(EPEstimate.lightingSumShown(rows,displayRate(),displayCurrency()))} · без механизма: ${c.gaps}`
      : `${c.found} шт. · ${moneyShown(EPEstimate.lightingSumShown(rows,displayRate(),displayCurrency()))}`});
}
/* СТРОКА «ПОДСВЕТКА КЛАВИШ» — ОДНА ФОРМУЛИРОВКА НА ВСЕ ЭКРАНЫ (панель «Состав поста»
   конструктора, карточка размещённого поста и подсказка на плане).
   ⚠️ СОСТАВ ОБЯЗАН ОБЪЯСНЯТЬ ЦЕНУ. LED вставлен в механизм и входит в цену поста (postCost по
   comp.backlight.items), а «Стоимость поста» на этих трёх экранах её показывает, — значит строки
   подсветки обязаны быть рядом, ровно как суппорт/коробка/группы света. Молча показанная цена «за
   четыре», когда на экране только три позиции, — тот же дефект «три механизма, а денег на четыре».
   Одинаковые LED сводим количеством («2 × …»), цену показываем ЗА ШТУКУ — как у суппорта и коробки
   в том же составе (там тоже «N × имя · цена за единицу»). Пробел (механизм подсветку принимает, а
   совместимой в каталоге нет) называем СЛОВАМИ — «подсветка не подобрана», дословно как в смете и
   остальных документах; в цену пробел не входит (postCost его не считает).
   back — comp.backlight. Выключена/не подобрана → items и gaps пусты → null: строки нет, экран байт
   в байт как раньше. У старого рукотворного состава вне приложения поля backlight может не быть
   (тот же защитный приём, что в смете и своде) → тоже null. */
function backlightRowSummary(back){
  if(!back||(!back.items.length&&!back.gaps.length))return null;
  /* аккумулируем одинаковые LED по артикулу: у одной настройки цвет+напряжение дают один и тот же
     аксессуар на однотипные механизмы — «2 × имя», а не две строки; цена у них одна (за штуку). */
  const agg=new Map();
  back.items.forEach(u=>{
    const a=u.accessory,k=a.code||a.name;
    const cur=agg.get(k)||{name:a.name,price:Number(a.price)||0,count:0};
    cur.count++;agg.set(k,cur);
  });
  const parts=[...agg.values()].map(g=>`${g.count>1?g.count+" × ":""}${g.name} · ${money(g.price)}`);
  const gaps=back.gaps.length;
  if(gaps)parts.push(gaps>1?`${gaps} × подсветка не подобрана`:"подсветка не подобрана");
  return {parts,text:parts.join(", "),gaps,count:back.items.length};
}
/* Сумма подставленных механизмов по проекту — подпись в блоке «Группы света». Считается по
   тем же place.product, что и цена в смете (estimate.js берёт их из lightingOf). */
const lightingSum=light=>(((light&&light.plan.places)||[]).reduce((sum,p)=>sum+(p&&p.product?(Number(p.product.price)||0):0),0));

/* ---- Цена поста: ОДНА функция на все экраны и документы --------------------------------
   Дефект, ради которого это здесь: панель свойств и подсказка на плане считали postCost БЕЗ
   механизмов групп света, а конструктор и строка сметы — с ними, и один и тот же пост стоил
   77,86 € на плане и 103,65 € в смете. Формула теперь ровно одна и лежит в EPEstimate.postPrice
   (рядом со сметой, которая ею же считает строку поста), а здесь только подстановка
   зависимостей приложения — как и везде в оркестраторе.

   РАСЧЁТ ГРУПП СВЕТА КЭШИРУЕТСЯ, потому что теперь его спрашивают и подсказка (на каждое
   наведение), и панель свойств (на каждое выделение). Подпись кэша — ВСЁ, от чего расчёт
   зависит: схема электрики проекта, адреса постов (номер решает канонический порядок ролей!),
   наборы клавиш, их группы, ПРИВЯЗКА ПОСТА К КОМНАТЕ и ДЕЙСТВУЮЩАЯ СХЕМА КАЖДОЙ КОМНАТЫ (расчёт
   теперь идёт по комнатам — ЧАСТЬ 3), и сам факт загруженности каталога. Без комнат в подписи
   смена схемы у одной комнаты или переезд поста в другую комнату кэш не сбрасывали бы, и расчёт
   молча остался бы старым. Саму подпись собирает чистый EPLightingByRoom.cacheSignature — она
   под тестом. Изменилось что-то — считаем заново; не изменилось — ответ обязан быть тем же.
   Кэш здесь именно оптимизация: убери его — поведение не изменится. */
let _lightCache={sig:null,products:null,value:null};
function projectLighting(){
  const projScheme=lightingScheme();
  const sig=EPLightingByRoom.cacheSignature({
    projectScheme:projScheme,productCount:state.products.length,
    posts:state.posts,rooms:state.rooms,
    schemeOf:r=>EPRoom.roomLightingScheme(r,projScheme,EPLightingGroups.SCHEMES)});
  if(_lightCache.sig!==sig||_lightCache.products!==state.products)_lightCache={sig,products:state.products,value:lightingFor(state.posts)};
  return _lightCache.value;
}
/* Полная цена поста = его состав + механизмы его групп света. light передают те, у кого расчёт
   уже на руках (конструктор, смета); остальные берут проектный (projectLighting).
   ⚠️ postCost — по ЭФФЕКТИВНЫМ механизмам (замена цельного изделия 09001→09005 приходит через
   mechanismIds, а не отдельной строкой): ровно как строка сметы (EPEstimate.build), иначе панель
   свойств и подсказка на плане показали бы цену исходного изделия, а смета — замены. Правило «что
   подменяется» — одно (EPEstimate.effectiveMechanismIds); postPrice сам не берёт цельные в отдельные. */
function postTotalCost(post,light){
  const l=light===undefined?projectLighting():light;
  /* Цена поста = «Цена» строки спецификации этого поста: тот же build на одном посте и то же ядро pricedUnit (EPEstimate.postPriceShown, §7.1), в валюте показа (displayRate). Здесь — только подстановка зависимостей приложения. */
  return EPEstimate.postPriceShown(post,{product,frameProduct,postCost,postComposition,lightingOf:po=>lightingRowsFor(po,l),settings:EP_DATA.settings},displayRate(),displayCurrency());
}
/* Неоднозначный подбор: в серии клавиши на нужную роль нашлось НЕСКОЛЬКО голых механизмов, и
   разобрать их данными нечем. Молча выбрать один нельзя — это деньги и монтаж, поэтому
   показываем кандидатов человеку отдельным блоком (в расчёт такое место не попадает). */
function ambiguityHtml(light,options){
  const list=(light&&light.ambiguous)||[];
  if(!list.length)return"";
  return `<div style="margin:10px 0;padding:9px 11px;border:1px solid #f0d8c2;border-radius:10px;background:#fdf6ee;font-family:Arial,sans-serif;font-size:10px;color:#8a5a2f">`
    +`<b>Подбор механизма неоднозначен — выбор за проектировщиком</b>`
    +list.map(a=>`<div style="margin-top:4px">Роль «${esc(a.role)}», серия ${esc(a.series.join(", "))}: `
      +esc(a.candidates.map(c=>options?.articles===false?EPOfferOptions.itemText(c.name,false,c.code):`${c.code||"без артикула"} — ${c.name}`).join("; "))+`</div>`).join("")
    +`</div>`;
}
/* Один блок «Группы света» на все документы и на панель проекта — по правилу «два документа об
   одном проекте не могут противоречить». Вёрстку собирает чистый EPLightingPlan.buildHtml,
   формулировки причин — из EPLightingGroups.GAP_TEXTS; своего словаря здесь нет намеренно. */
function bareDuplicateHtml(light,options){
  if(!light||!light.bareDuplicates||typeof EPBareDuplicate==="undefined"||!EPBareDuplicate||typeof EPBareDuplicate.buildHtml!=="function")return"";
  return EPBareDuplicate.buildHtml(light.bareDuplicates,{
    esc,money,moneyShown,
    shownSum:items=>EPEstimate.shownSum(items,displayRate(),displayCurrency()),
    showPrices:options?.prices!==false,
    showArticles:options?.articles!==false
  });
}
function lightingHtml(light,title,options){
  if(!light)return"";
  return EPLightingPlan.buildHtml(light.plan,{esc,money,moneyShown,title:title||"Группы света",total:options?.prices===false?0:EPEstimate.lightingPlanSumShown(light&&light.plan,displayRate(),displayCurrency())})
    +ambiguityHtml(light,options)
    +(typeof bareDuplicateHtml==="function"?bareDuplicateHtml(light,options):"");
}

/* Сам расчёт вынесен в js/estimate.js (EPEstimate) — чистая функция без state и DOM,
   чтобы её можно было накрыть автотестами (PLAN 7.1). Здесь остаётся только
   подстановка зависимостей приложения.
   light — готовый расчёт групп света (lightingFor). Передаётся аргументом, а не считается
   внутри, чтобы ОДИН и тот же расчёт ушёл и в смету, и в блок «Группы света» рядом: два
   независимых прохода могли бы разойтись между экраном и документом. */
function buildEstimate(light){
  const l=light||projectLighting();
  return EPEstimate.build({
    devices:state.devices,posts:state.posts,
    product,frameProduct,postCost,postComposition,
    /* Механизмы групп света — ОТДЕЛЬНЫЕ позиции состава, а не элементы поста: в
       post.mechanismIds они удвоили бы modulesTotal и сменили бы коробку с суппортом. */
    lightingOf:po=>lightingRowsFor(po,l),
    settings:EP_DATA.settings,
    /* Добор упаковок (К6б) включаем ТОЛЬКО здесь — явным входом; build на ОДНОМ посте
       (postPriceShown) его не получает, поэтому цена поста добора не содержит (риск 1 разведки). */
    packMultiple:!!EP_DATA.settings.packMultiple,
    packs:EPPackTopUp.buildPackMap(state.products)
  });
}
/* Явное предупреждение «часть объектов вне помещений» в строке статуса ПОД ПЛАНОМ.
   ЗАЧЕМ отдельной строкой, а не только суффиксом «· Без помещения» у групп: тот суффикс
   виден, лишь когда осиротевший пост участвует в группе света; розетка или пост без групп
   его не покажут — а пост без комнаты теперь считается по схеме проекта, а не по своей, и
   это деньги. Строку пишем ТОЛЬКО в #outsideRoomsStatus (renderSummary), не внутрь
   lightingHtml — иначе она уехала бы и в КП/лист монтажника. #status не используем: туда
   updateStatus пишет подсказки инструментов, и два независимых сообщения затирали бы друг друга.
   Показываем, лишь когда комнаты в проекте есть и кто-то реально выпал. */
function orphanObjectsWarningText(){
  /* Счёт идёт через ЕДИНЫЙ критерий EPRoomAssign.isOutsideRooms (§7.1) — тот же, что метит
     иконки на плане (compactIcon/syncNoRoomClass). Собственного условия у счётчика быть не должно:
     со своей проверкой без учёта числа комнат на плане без единой комнаты метки нет, а счётчик
     насчитал бы всё подряд и написал «отмечены на плане» — экран противоречил бы тексту.
     isOutsideRooms сам гасит случай «комнат нет» (roomCount>0), отдельный guard тут не нужен. */
  const rc=state.rooms.length;
  const posts=state.posts.filter(p=>EPRoomAssign.isOutsideRooms(p.roomId,rc)).length;
  const devices=state.devices.filter(d=>EPRoomAssign.isOutsideRooms(d.roomId,rc)).length;
  const total=posts+devices;
  if(!total)return "";
  /* «Отмечены на плане» относится ко ВСЕМ выпавшим объектам: метку no-room получают и посты, и
     устройства, поэтому общий счётчик обязан совпасть с числом колец на плане. А денежную оговорку
     «считается по схеме проекта» пишем ТОЛЬКО про посты и только когда выпал хоть один: roomId
     устройства не участвует ни в одном денежном пути (проверено по estimate/offerPdf/installSheet —
     привязка к комнате есть лишь у поста), поэтому розетки вне комнат смету не меняют и ложной
     денежной тревоги поднимать не должны. */
  const money=posts?` Из них постов: ${posts} — их схема электрики считается по проекту.`:"";
  return `⚠ Вне помещений: ${total} — отмечены на плане.${money} `
    +`Перетащите объект в комнату или подвиньте контур.`;
}
/* Строки спецификации текущей отрисовки — чтобы делегированный обработчик поля «скидка, %» нашёл
   объекты строки (g.members) по индексу поля (data-disc-row). Держит их оркестратор: сами объекты
   в разметку не положишь. */
let _specGroups=[];
let _pendingDiscTargetRow=null;
function renderSummary(){
  const light=projectLighting();
  const est=buildEstimate(light);
  /* ВЕСЬ блок итогов берём из ОДНОЙ функции EPEstimate.totalsShown (Б): оборудование, скидка,
     материалы, работы, НДС и итог приходят уже в валюте показа и округлёнными до копейки так, что
     столбец слагаемых сходится в «Итого». Форматируем moneyShown — курс учтён внутри totalsShown
     (displayRate), повторно умножать нельзя. */
  const rate=displayRate(),cur=displayCurrency(),totals=EPEstimate.totalsShown(est,rate,cur),spec=EPEstimate.specShown(est,rate,cur);
  $("equipmentTotal").textContent=moneyShown(totals.equipment);$("materialsTotal").textContent=moneyShown(totals.materials);
  $("workTotal").textContent=moneyShown(totals.work);$("grandTotal").textContent=moneyShown(totals.total);
  /* скидка и НДС показываются, только когда заданы — чтобы не мозолить нулями. Гейт строки скидки —
     по ПОКАЗАННОМУ (округлённому) значению, а не по сырому est.discount (К7б): в рублях скидка меньше
     рубля округляется вниз до 0, и по сырому est.discount строка выводила бы «Скидка −0 ₽». Правило
     «какая скидка показана» — одно, EPEstimate.discountShown (то же число, что печатаем ниже). */
  $("discountRow").hidden=!(EPEstimate.discountShown(est,rate,cur)>0);
  /* Подпись строки скидки в панели — ТА ЖЕ, что в КП: одна функция EPEstimate.discountLabel (§7.1),
     второй копии текста нет. При смеси она сама пояснит «(общая N%, у отмеченных позиций своя)».
     Подпись идёт в <span> (#discountLabel), сумма «−X €» — в #discountTotal, без «(N%)»: процент
     теперь живёт в подписи, иначе он задвоился бы (решение владельца, бывший «общий % всегда» отменён). */
  $("discountLabel").textContent=EPEstimate.discountLabel(est.discountMixed,est.discountPercent);
  $("discountTotal").textContent="−"+moneyShown(totals.discount);
  /* Строка НДС в панели стоит там же, где в КП (§7.1, одинаково в панели и в документе):
     «Начислить сверху» — НДС это слагаемое, идёт ДО «Итого» (#vatRow), и столбец сходится в сумму;
     «Выделить в стоимости» — НДС уже внутри итога, поэтому «в т.ч. НДС» идёт ПОД «Итого»
     (#vatIncludedRow): в столбце слагаемых он ломал бы видимую сумму (equipment+work+…≠итог).
     Подпись (est.vatLabel) и сумма — из расчёта; видима всегда ровно одна строка (est.vatIncluded),
     обе гейтятся по est.vat, «Не учитывать» прячет обе. */
  const vatOnTop=est.vat&&!est.vatIncluded, vatInside=est.vat&&est.vatIncluded;
  $("vatRow").hidden=!vatOnTop;
  $("vatRowLabel").textContent=est.vatLabel;
  $("vatTotal").textContent=moneyShown(totals.amount)+` (${est.vatPercent}%)`;
  $("vatIncludedRow").hidden=!vatInside;
  $("vatIncludedLabel").textContent=est.vatLabel;
  $("vatIncludedTotal").textContent=moneyShown(totals.amount)+` (${est.vatPercent}%)`;
  $("objectCount").textContent=state.devices.length+state.posts.length;
  /* У каждой строки — своё поле «скидка, %» (А2). Пусто → действует общая (её процент в
     placeholder), число → личная скидка (0 — «без скидки»). Скидка хранится НА ОБЪЕКТАХ строки
     (post.discount/device.discount), поэтому значение поля берём из g.discount — сырой своей
     скидки строки (undefined = нет своей, поле пустое; 0 — валидное «своя 0%»). g.members —
     сами объекты строки, поле правит их ЦЕЛИКОМ (см. onSpecDiscountChange). _specGroups держит
     строки текущей отрисовки, чтобы обработчик по индексу поля нашёл нужные members. */
  _specGroups=est.groups;
  /* Строки добора (g.topUp) рисует своим разделом EPPackTopUp.panelHtml; обычные строки отбирает
     EPPackTopUp.splitRows (одно правило «добор/не добор» на панель/КП/Excel, §7.1). i — исходный
     индекс в est.groups, он же индекс spec.rows и data-disc-row. */
  $("specList").innerHTML=est.groups.length
    ?EPPackTopUp.splitRows(est,spec).normal.map(({g,i})=>{
      const val=(g.discount!=null&&g.discount!=="")?esc(g.discount):"";
      return `<div class="spec-item"><div><strong>${esc(g.name)}${g.discontinuedText?` — ${esc(g.discontinuedText)}`:""}</strong><span>${g.count} ${esc(g.unit)}</span></div><b>${moneyShown(spec.rows[i].sum)}</b>`
        +`<label class="spec-disc" title="Своя скидка на позицию. Пусто — действует общая скидка ${est.discountPercent}%">`
        +`<input type="number" min="0" max="100" step="1" inputmode="numeric" data-disc-row="${i}" value="${val}" placeholder="${est.discountPercent}"><span>%</span></label></div>`;
    }).join("")+EPPackTopUp.panelHtml(est,spec,{esc,moneyShown})
    :'<div class="library-empty">Проект пока пуст</div>';
  /* Тот же блок, что печатается в КП и листе монтажника: подставленные механизмы, потребность
     в импульсных реле и пробелы с их причинами. */
  $("lightingSummary").innerHTML=lightingHtml(light,"Группы света");
  /* Позиции без цены (артикул пропал из прайса) — итог обязан их НАЗВАТЬ, а не тихо просуммировать
     остальное: est.missing собирает такие позиции по всему проекту (EPEstimate.build), их цена в
     сумму вошла нулём. Пишем постоянную строку под «Итого» (тост при экспорте гаснет и человек его
     пропустит), формулировка — про неполноту итога. */
  const pricelessNode=$("pricelessStatus");
  if(pricelessNode){
    /* Формулировка и условие «когда показывать» — в EPEstimate.pricelessNote, ОТТУДА же их
       берёт печатный КП (offerPdf): второй копии текста нет, экран и бумага не разойдутся. */
    const note=EPEstimate.pricelessNote(est);
    pricelessNode.textContent=note;
    pricelessNode.hidden=!note;
  }
  const outsideRoomsStatus=orphanObjectsWarningText();
  $("outsideRoomsStatus").textContent=outsideRoomsStatus;
  $("outsideRoomsStatus").hidden=!outsideRoomsStatus;
  if(typeof renderCatalogVersion==="function")renderCatalogVersion(est,totals,light);
  updateStatus();
}

function collectUsedCatalogIds(light){
  const ids=new Set();
  (state.devices||[]).forEach(d=>{if(d&&d.productId!=null)ids.add(d.productId)});
  (state.posts||[]).forEach(p=>{
    if(!p)return;
    if(p.frameId!=null)ids.add(p.frameId);
    (p.mechanismIds||[]).forEach(id=>{if(id!=null)ids.add(id)});
    const comp=typeof postComposition==="function"?postComposition(p):null;
    if(comp?.box?.id!=null)ids.add(comp.box.id);
    if(comp?.support?.id!=null)ids.add(comp.support.id);
    (comp?.backlight?.items||[]).forEach(u=>{if(u?.accessory?.id!=null)ids.add(u.accessory.id)});
    (comp?.sensors?.items||[]).forEach(u=>{if(u?.sensor?.id!=null)ids.add(u.sensor.id)});
    if(light&&typeof lightingRowsFor==="function"){
      (lightingRowsFor(p,light)||[]).forEach(r=>{if(r&&!r.missing&&r.product&&r.product.id!=null)ids.add(r.product.id)});
    }
  });
  return ids;
}
function renderCatalogVersion(est,totals,light){
  const box=typeof $==="function"?$("catalogVersionBox"):null;
  if(!box||typeof EPCatalogDiff==="undefined")return;
  // При изменении состава или условий требуется новый предварительный расчёт.
  $("catalogUpdateConfirmBox").hidden=true;
  if(!state.catalogSnapshot||!Array.isArray(state.baseProducts)||!state.baseProducts.length){
    box.hidden=true;return;
  }
  const diff=EPCatalogDiff.compare({
    snapshotProducts:state.products,
    currentProducts:state.baseProducts,
    usedIds:collectUsedCatalogIds(light)
  });
  if(!diff.hasDiff){
    box.hidden=true;
    const confirmBox=$("catalogUpdateConfirmBox");
    if(confirmBox)confirmBox.hidden=true;
    return;
  }
  box.hidden=false;
  const txt=$("catalogVersionText");
  if(txt)txt.textContent=diff.text;
}
function prepareCatalogUpdate(){
  const migration=EPCatalogDiff.migration(state.products,state.baseProducts,collectUsedCatalogIds(projectLighting()));
  const mapped=migration.plan(state);
  if(migration.missing.size){
    const codes=[...migration.missing].slice(0,4).join(", ");
    $("catalogUpdateConfirmBox").hidden=true;
    toast("Прайс сохранён без изменений. Проверьте соответствие товаров: "+codes);
    return null;
  }
  return {migration,mapped};
}
function previewCatalogUpdate(){
  const confirmBox=$("catalogUpdateConfirmBox"),previewEl=$("catalogUpdatePreview");
  if(!confirmBox||!state.baseProducts?.length)return;
  const change=prepareCatalogUpdate();
  if(!change)return;
  const rate=displayRate(),cur=displayCurrency();
  const total=()=>EPEstimate.totalsShown(buildEstimate(projectLighting()),rate,cur).total;
  const curTotal=total();
  const {products,posts,devices}=state;
  let nextTotal;
  try{
    Object.assign(state,change.mapped,{products:state.baseProducts});
    nextTotal=total();
  }finally{Object.assign(state,{products,posts,devices})}
  previewEl.textContent=curTotal===nextTotal
    ?`Итог проекта останется ${moneyShown(curTotal)}. Обновить прайс проекта на актуальный?`
    :`Итог проекта изменится: ${moneyShown(curTotal)} → ${moneyShown(nextTotal)}. Обновить цены?`;
  confirmBox.hidden=false;
}
function confirmCatalogUpdate(){
  if(!state.baseProducts?.length||$("catalogUpdateConfirmBox").hidden)return;
  const change=prepareCatalogUpdate();
  if(!change)return;
  const {migration,mapped}=change;
  const snapshot=EPProjectCatalog.pack(state.baseProducts);
  if(migration.changed){
    if(!_history.remapCatalog(migration)){
      toast("История содержит отсутствующие в новом прайсе товары. Цены не изменены.");
      return;
    }
    remapClipboard(migration);
    Object.assign(state,mapped);
  }
  state.products=state.baseProducts;
  state.catalogSnapshot=snapshot;
  $("catalogUpdateConfirmBox").hidden=true;
  renderTemplates();renderAll();renderProperties();renderSummary();
  Promise.resolve(persistProject()).then(result=>{
    if(result==="full")toast("Цены проекта обновлены по актуальному прайсу");
  });
  syncExternalMediaNotice();
}
function syncExternalMediaNotice(){
  const box=typeof $==="function"?$("externalMediaStatus"):null;
  if(!box||typeof EPExternalMedia==="undefined"||!EPExternalMedia)return;
  const count=EPExternalMedia.countExternalInProducts(state.products);
  if(!count||EPExternalMedia.isAllowed()){
    box.hidden=true;box.innerHTML="";return;
  }
  box.hidden=false;
  box.innerHTML=`<span>В каталоге проекта есть внешние фото товаров (${count} шт.). Автоматическая загрузка с внешних сайтов отключена.</span>`
    +`<button type="button" class="btn small canvas-storage-btn" data-ext-arm="1">Разрешить внешние фото</button>`
    +`<button type="button" class="btn primary small canvas-storage-btn" data-ext-confirm="1" hidden>Подтвердить загрузку с внешних сайтов</button>`;
  const arm=box.querySelector("[data-ext-arm]");
  const confirm=box.querySelector("[data-ext-confirm]");
  if(arm&&confirm){
    arm.onclick=()=>{arm.hidden=true;confirm.hidden=false;};
    confirm.onclick=()=>{
      EPExternalMedia.setAllowed(true);
      box.hidden=true;box.innerHTML="";
      renderTemplates();renderAll();renderProperties();
      toast("Загрузка внешних фотографий разрешена для текущей сессии");
    };
  }
}

/* Селектор схемы электрики: список строится ИЗ EPLightingGroups.SCHEMES, включая «Звонковые
   кнопки» с их пояснением (кнопка на каждом месте, как в «Реле», но реле не считаются). Второй
   копии названий и пояснений у интерфейса нет намеренно — она разошлась бы с расчётом. Суффикс
   « — расчёт недоступен» остаётся под возможную будущую схему с supported=false; у всех трёх
   штатных схем он не показывается.
   ⚠️ ОРГАН УПРАВЛЕНИЯ РОВНО ОДИН — в панели проекта. Схема электрики (как и тип стены) —
   настройка ВСЕГО проекта: её смена пересобирает механизмы групп света во всех постах разом.
   Раньше в конструкторе поста стоял ВТОРОЙ, полноценный select, писавший ту же настройку: человек
   менял схему «в этом посте» — и молча менял её всему проекту, ровно тот же дефект, что был у
   кнопок типа стены. Подтверждением его лечить неправильно: в окне конструктора КАЖДЫЙ орган —
   черновик, применяемый по «Сохранить» и откатываемый «Отменой», а этот один действовал бы
   мгновенно и необратимо; такой орган в этом окне — ловушка независимо от числа вопросов.
   Поэтому в конструкторе осталась строка ТОЛЬКО ДЛЯ ЧТЕНИЯ (#lightingSchemeValueBuilder):
   схема там нужна под рукой (в этом окне назначают группы клавишам), но не под правку.
   Название и пояснение и там, и там строятся из EPLightingGroups.SCHEMES — второй копии
   названий у интерфейса нет; отсутствующий в разметке узел просто пропускается. */
function renderLightingSchemeSelect(){
  const current=lightingScheme();
  const found=EPLightingGroups.SCHEMES.find(item=>item.id===current);
  const label=item=>`${item.label}${item.supported?"":" — расчёт недоступен"}`;
  const sel=$("lightingSchemeSelect");
  if(sel){
    sel.innerHTML=EPLightingGroups.SCHEMES.map(item=>
      `<option value="${esc(item.id)}"${item.id===current?" selected":""}>${esc(label(item))}</option>`).join("");
    sel.value=current;
  }
  /* Конструктор: то же значение, но текстом — правка отсюда невозможна по построению. */
  const view=$("lightingSchemeValueBuilder");
  if(view)view.textContent=found?label(found):(current||"—");
  ["lightingSchemeHint","lightingSchemeHintBuilder"].forEach(hintId=>{
    const hint=$(hintId);
    if(hint)hint.textContent=found?found.note:"";
  });
}
/* Подсветка клавиш ПРОЕКТА — галочка «считать» плюс цвет и напряжение. Варианты цвета и
   напряжения строим ИЗ КАТАЛОГА (аксессуары-LED с askBacklight), а НЕ хардкодом в разметке:
   матчинг в EPPostFit строгий (===), и «Зеленая» без ё молча дала бы null. Напряжение несёт
   семейство артикула — читаем его тем же EPPostFit.backlightVoltage, что и подбор, чтобы
   селектор и расчёт не разошлись. Порядок опций — как товары идут в каталоге (детерминирован).
   Доступность селекторов при выключенной галочке ведёт ЭТА функция (одна точка синхронизации):
   выключено → цвет/напряжение недоступны, чтобы человек не крутил настройку, которая ни на что
   не влияет. */
function backlightCatalogOptions(setting=EP_DATA.settings.backlight||{}){
  const colors=[],volts=[];
  byKind("accessory").forEach(a=>{
    if(!a||!a.askBacklight)return;
    if(a.backlightColor&&!colors.includes(a.backlightColor))colors.push(a.backlightColor);
    const v=EPPostFit.backlightVoltage(a.code);
    if(v&&!volts.includes(v))volts.push(v);
  });
  /* Вариант, которого среди активных уже нет, показываем только для текущей настройки поста или проекта:
     сохранённый проект на снятой подсветке 120 В обязан видеть свой вариант в списке (иначе он
     молча слетел бы на соседний), а новым проектам снятое не предлагаем. Запас — снятые аксессуары. */
  byKindOff("accessory").forEach(a=>{
    if(!a||!a.askBacklight)return;
    if(a.backlightColor&&a.backlightColor===setting.color&&!colors.includes(a.backlightColor))colors.push(a.backlightColor);
    const v=EPPostFit.backlightVoltage(a.code);
    if(v&&v===setting.voltage&&!volts.includes(v))volts.push(v);
  });
  return {colors,volts};
}
function renderProjectBacklight(){
  const setting=EP_DATA.settings.backlight||{enabled:false};
  const enabled=!!setting.enabled;
  const chk=$("backlightEnabled");
  if(chk)chk.checked=enabled;
  const {colors,volts}=backlightCatalogOptions();
  const fill=(sel,values,current)=>{
    if(!sel)return;
    sel.innerHTML=values.map(v=>`<option value="${esc(v)}">${esc(v)}</option>`).join("");
    /* Присвоение value отсутствующей опции снимает выбор ("") — сохранённый проект с цветом,
       которого в каталоге уже нет, честно покажет пусто, а не подставит соседний. */
    if(current!=null)sel.value=current;
    /* Селектор недоступен, пока подсветка выключена: настройка ни на что не влияет. */
    sel.disabled=!enabled;
  };
  fill($("backlightColorSelect"),colors,setting.color);
  fill($("backlightVoltageSelect"),volts,setting.voltage);
}
/* «Предпочесть своё»: сначала выбираем накладку из пула, ДОУЖЕННОГО признаками образца (то, чего
   комната не сузила, терять незачем), и лишь если такой нет — из всего пула. ЕДИНЫЙ приём (§7.1)
   для defaultFrameForRoom (пере-подбор нетронутого поста сохраняет серию/цвет/стандарт текущей
   накладки) и frameForRoomPlacement (сохраняет серию/цвет поста). Критерии образца у них разные —
   их задаёт вызывающий; общий тут порядок «своё → пул». pick — как выбрать из подпула. */
function preferOwnFrame(pool,ownCriteria,pick){
  return pick(EPCatalog.productsForRoom(pool,ownCriteria))||pick(pool);
}

/* Названия коллекций (серий) накладок каталога — из товаров, не константой в разметке.
   Один источник и для селектора «Коллекция комнаты», и для валидации room.collection. */
function frameCollectionList(){return EPCatalog.productCollections(byKind("frame"));}
/* Различные значения одного признака отделки накладки (E14) — из товаров, не константой в разметке.
   Один источник и для селекторов «Материал/Форма/Цвет накладки» в свойствах комнаты, и для валидации
   room.<признак> (EPRoom.roomFrameFacing). field — frameMaterial|frameShape|frameColor. */
function frameFacingList(field){return EPCatalog.productFacingValues(byKind("frame"),field);}
/* Селектируемые монтажные стандарты каталога (итальянский/немецкий) — из товаров, не константой в
   разметке. Один источник и для селектора «Стандарт монтажа» в свойствах комнаты, и для шага мастера,
   и для валидации room.standard (EPRoom.roomFrameFacing). Универсальные накладки (standard="BOTH")
   вариантом не приходят — раскрытие BOTH→{IT,DE} держит EPCatalog.productStandards. */
function frameStandardList(){return EPCatalog.productStandards(byKind("frame"));}
/* Критерий отбора накладок под ПРОИЗВОЛЬНУЮ комнату (E13 коллекция + E14 отделка) — ОДНА точка
   сборки (§7.1). Через неё ходят и конструктор (builderRoomFilter, комната редактируемого поста), и
   подмена накладки при размещении готового поста (frameForRoomPlacement, комната размещения). Валидация
   мёртвых (снятых из прайса) значений — в EPRoom: null → признак не сужает. */
function roomCatalogFilter(room){
  return {
    /* Монтажный стандарт — такой же критерий комнаты, как коллекция и отделка, и сужает пул ТЕМ ЖЕ
       productsForRoom (§7.1). Валидируется как отделка: мёртвое/отсутствующее значение → null → не
       сужает (старый проект без room.standard открывается как раньше — весь каталог). */
    standard:EPRoom.roomFrameFacing(room,"standard",frameStandardList()),
    collection:EPRoom.roomCollection(room,frameCollectionList()),
    frameMaterial:EPRoom.roomFrameFacing(room,"frameMaterial",frameFacingList("frameMaterial")),
    frameShape:EPRoom.roomFrameFacing(room,"frameShape",frameFacingList("frameShape")),
    frameColor:EPRoom.roomFrameFacing(room,"frameColor",frameFacingList("frameColor"))
  };
}
/* Подмена накладки готового поста под комнату размещения (ОТДЕЛКА-ПОРЯДОК п.5 + варианты отделки К8а)
   вынесена в js/postVariant.js (EPPostVariant.attach): frameForRoomPlacement и её помощники. Здесь —
   только `const {frameForRoomPlacement}=EPPostVariant.attach(...)` ниже, у остальных attach-вызовов. */
/* Текст хинта «сколько накладок показано из скольких и ЧТО сузило выбор» (E14, п.5–6). Считается ОТ
   ТОГО ЖЕ критерия и того же productsForRoom, что фильтрует renderBuilder, — второго правила отбора
   нет (§7.1). Показываем ТОЛЬКО когда задан хотя бы один признак ОТДЕЛКИ (материал/форма/цвет):
   пустая настройка = «не сужаем» → хинта нет (коллекция E13 своё сообщение уже несёт отдельно).
   base — пул до отделки (одна коллекция комнаты), shown — пул после отделки. Пустое сочетание (под
   него накладок нет) объясняем СЛОВАМИ, а не пустым списком. Значения приходят каноничными из
   каталога → в textContent без esc (не в HTML). */
/* Человеческие подписи активных признаков отделки комнаты — ОДИН источник формулировки «что сузило
   выбор» для хинта и для пустого контекста поиска (§7.1: не размножать текст по потребителям).
   filter — результат builderRoomFilter. Пустой массив, если отделка не задана. */
function frameFacingLabels(filter,hidden){
  /* hidden — признаки СКРЫТЫХ шагов (EPFramePicker.visibleSteps, К12 ч.1): их не поминаем как
     «сузившие выбор», ведь выбирать там нечего (например «Форма» у каталога с одной формой ничего не
     сужает). Без аргумента — поведение прежнее (все заданные признаки). */
  const skip=hidden?new Set(hidden):null;
  const show=p=>!skip||!skip.has(p);
  const parts=[];
  if(filter.frameMaterial&&show("frameMaterial"))parts.push(`материал «${filter.frameMaterial}»`);
  if(filter.frameShape&&show("frameShape"))parts.push(`форма «${filter.frameShape}»`);
  if(filter.frameColor&&show("frameColor"))parts.push(`цвет «${filter.frameColor}»`);
  return parts;
}
/* ОДНА формулировка «под это сочетание накладок нет» (E14) на всех потребителей: хинт конструктора
   и шаговый мастер отделки. §7.1 п.2: текст в одной точке, второй копии не заводим — иначе виды
   разошлись бы в объяснении одного и того же пустого пула. list — человеческие подписи «что сузило». */
function frameFacingEmptyText(list,extra,opts){
  /* list — ВСЕ условия комнаты (стандарт/серия/отделка): формулировка общая, какой критерий виноват
     не разбираем (п.5). extra — добавка к совету (окно поста: «открыть пост в другой комнате»), по
     умолчанию пусто → хинт/мастер не меняются (§7.1). opts.noAdvice (В12) — только факт, без совета:
     в окне совет звучит РОВНО раз (плашка), поле/подсказка не повторяют; отрезаем лишь хвост-совет. */
  const advice=opts&&opts.noAdvice?"":` — измените отбор в свойствах комнаты${extra||""}`;
  return `Под выбранные условия (${list}) в каталоге накладок нет${advice}.`;
}
/* ОДНА формулировка «под цвет комнаты начинки того же цвета нет» (ОТДЕЛКА-ПОРЯДОК, п.5). Параллельна
   frameFacingEmptyText, но про НАЧИНКУ и с выходом через галочку: у большинства декоративных цветов
   накладок (замер: 12 из 181) начинки того же цвета в каталоге не бывает — это законный пустой отбор.
   Достижимо ТОЛЬКО когда галочка ограничения включена, поэтому выход — СНЯТЬ её. color — цвет
   накладки комнаты, которым сузили. */
function innardsEmptyText(color){
  return `Под цвет накладки комнаты («${color}») клавиш, розеток и механизмов того же цвета в каталоге нет. Снимите галочку ограничения цвета над каталогом — тогда предложим совместимые изделия любого цвета.`;
}
/* Подписи ВСЕХ активных признаков выбора (серия + отделка) — для крошек и пустого сообщения мастера.
   Серию frameFacingLabels не несёт (её хинт конструктора показывает отдельно), поэтому добавляем
   здесь, но саму отделку берём из frameFacingLabels — не второй копией. */
function frameFacingSelectionLabels(sel,hidden){
  /* hidden — признаки скрытых шагов (К12 ч.1): их не поминаем, как и frameFacingLabels ниже. Стандарт
     и серию в каталоге VIMAR это не затрагивает (у них >1 значения), но правило одно на все признаки. */
  const skip=hidden?new Set(hidden):null;
  const show=p=>!skip||!skip.has(p);
  const parts=[];
  if(sel.standard&&show("standard"))parts.push(`стандарт «${EPCatalog.standardLabel(sel.standard)}»`);
  if(sel.collection&&show("collection"))parts.push(`серия «${sel.collection}»`);
  return parts.concat(frameFacingLabels(sel,hidden));
}
function frameFacingHintText(allFrames){
  const f=builderRoomFilter();
  /* К12 ч.1: скрытые шаги не поминаем в подсказке «сузили: …» — «Форма» у каталога с одной формой
     ничего не сужает и в окне подбора её нет, подсказка не должна её называть. Правило видимости одно
     с окном и селекторами комнаты (EPRoomVariantsUi.visibleFacingProps → EPFramePicker.visibleSteps,
     §7.1). f — уже готовый плоский фильтр, поэтому validate = (v,p)=>v[p]. */
  const visibleProps=EPRoomVariantsUi.visibleFacingProps(allFrames,f,(v,p)=>v[p]);
  const hidden=EPRoomVariants.FIELDS.filter(p=>!visibleProps.has(p));
  const pool=EPCatalog.productsForRoom(allFrames,f);
  if(!pool.length){
    /* Пул ПУСТ — перечисляем ВСЁ, чем сузили (стандарт+серия+отделка), а не только отделку: DE+Arke+
       «Бронза» пуста из-за СТАНДАРТА, совет «менять цвет» увёл бы не туда (п.5). В12: в ПОДСКАЗКЕ
       только факт (noAdvice) — совет звучит раз, в плашке. Одна формулировка (§7.1). */
    const all=frameFacingSelectionLabels(f,hidden);
    return all.length?frameFacingEmptyText(all.join(", "),"",{noAdvice:true}):"";
  }
  /* Непустой пул: «показано из скольких». Знаменатель «из N» — пул ОДНОЙ серии, поэтому «сузили»
     называет стандарт и отделку, но НЕ серию (она и есть база) — В4: прежде называли лишь отделку,
     и «101 из 258» по стандарту без отделки не объяснялось. Нечем сужать → хинта нет (§7.1). */
  const parts=frameFacingSelectionLabels(f,(hidden||[]).concat("collection"));
  if(!parts.length)return "";
  const base=EPCatalog.productsForRoom(allFrames,{collection:f.collection}).length;
  return `Показано ${pool.length} из ${base} ${EPCatalog.pluralRu(base,"накладки","накладок","накладок")} · сузили: ${parts.join(", ")}`;
}
/* Выбранный ЧЕЛОВЕКОМ вид выбора отделки (списком / с картинками). Это привычка, а НЕ свойство
   проекта — хранится в EPPrefs (ep_prefs), чтобы чужой проект вид не переключал. Нераспознанное
   значение откатываем на «списком»: он же поведение до появления второго вида. */
function frameFacingView(){
  return EPPrefs.get("frameFacingView","list")==="pictures"?"pictures":"list";
}

/* ---- Шаговый выбор отделки накладки (вид «С картинками») -------------------------------------
   Второй ВИД поверх готового отбора E13/E14, а не второе правило (§7.1). Мастер читает те же поля
   комнаты (collection/frameMaterial/frameShape/frameColor), пишет их же на «Применить», а «сколько
   накладок за вариантом» считает ЧЕРЕЗ EPCatalog.productsForRoom — тот же отбор, что фильтрует
   конструктор. Черновик выбора живёт в модульных переменных, в проект попадает только по «Применить».
   deps подставляют каталожные функции чистому EPFramePicker (своего фильтра/списка/счётчика у него
   нет). valuesOf различает стандарт (productStandards — BOTH раскрывается в оба варианта), серию
   (productCollections — серия у товара массив) и отделку (productFacingValues — скаляр). */
let framePickerRoomId=null,framePickerSel=null,framePickerStep=0,framePickerDisc={};
const framePickerDeps={
  match:(frames,criteria)=>EPCatalog.productsForRoom(frames,criteria),
  valuesOf:(pool,prop)=>prop==="standard"?EPCatalog.productStandards(pool):prop==="collection"?EPCatalog.productCollections(pool):EPCatalog.productFacingValues(pool,prop),
  imageOf:item=>productImage(item)
};
/* К12 ч.3: шаг «Цвет механизмов» ПОСЛЕ шагов накладки, над МЕХАНИЗМАМИ (EPMechColor — значения/видимость/
   автозаполнение/подпись, §7.1); здесь склейка в список шагов и deps. match=compatibleMechanisms (семейное
   правило = отбор начинки окна поста): серия комнаты — подсерия «Eikon Evo», цветные механизмы под базой
   «Eikon» → точное членство дало бы пусто, шаг не появлялся бы (дефект 31.10). */
const MECH_COLOR_STEP={prop:"mechColor",title:"Цвет механизмов"};
const mechColorDeps={match:(m,c)=>c&&c.collection?EPCatalog.compatibleMechanisms({series:[c.collection]},m):(m||[]).slice(),colorOf:item=>EPMechColor.colorOf(item)};
/* Видимые шаги окна: видимые шаги накладки + шаг цвета механизмов, если он виден в текущем отборе. */
function framePickerVisible(sel){
  const v=EPFramePicker.visibleSteps(byKind("frame"),sel,framePickerDeps);
  if(EPMechColor.visible(byKind("mechanism"),sel,mechColorDeps))v.push(MECH_COLOR_STEP);
  return v;
}
/* Варианты шага: для цвета механизмов — цвета серии (EPMechColor, счётчик = механизмы этого цвета в
   серии), для шагов накладки — прежний stepOptions. */
function framePickerStepOptions(step,sel){
  return step.prop==="mechColor"
    ?EPMechColor.colorsFor(byKind("mechanism"),sel,mechColorDeps).map(value=>({value,count:mechColorDeps.match(byKind("mechanism"),{collection:sel.collection}).filter(m=>{const c=EPMechColor.colorOf(m);return c&&EPCatalog.facingColorKey(c)===EPCatalog.facingColorKey(value);}).length,imageUrl:""}))
    :EPFramePicker.stepOptions(byKind("frame"),sel,step.prop,framePickerDeps);
}
const framePickerSteps=()=>EPFramePicker.STEPS.concat([MECH_COLOR_STEP]);
/* Подпись значения шага ЧЕЛОВЕКУ: стандарт показываем словом (EPCatalog.standardLabel — единственный
   перевод "IT"/"DE" в «итальянский»/«немецкий»), остальные признаки уже человеческие (серия, материал,
   форма, цвет каноничны из каталога). Хранимое значение (data-value, room.<prop>) остаётся кодом —
   переводим только на экран. */
function frameStepValueLabel(prop,value){return prop==="standard"?EPCatalog.standardLabel(value):value;}
function openFramePicker(room){
  framePickerRoomId=room.id;
  $("framePickerTitle").innerHTML="Подбор накладки — "+EPRoomVariantsUi.roomLabel(room);   /* К8б: для какой комнаты подбираем (room.name уже экранирован roomLabel) */
  /* Инициализация из ВЫБРАННОГО варианта отделки (К8а), а не из плоских полей: мастер читает тот же
     набор, что показывают селекторы-список над кнопкой. EPRoom.* валидируют мёртвые (снятые из прайса)
     значения и читают любой объект, поэтому вариант передаётся им как «комната». */
  const variants=EPRoomVariants.list(room);
  const facingEntity=variants[EPRoomVariantsUi.activeIndex(room.id,variants.length)];
  const sel={};
  const std=EPRoom.roomFrameFacing(facingEntity,"standard",frameStandardList());
  if(std)sel.standard=std;
  const coll=EPRoom.roomCollection(facingEntity,frameCollectionList());
  if(coll)sel.collection=coll;
  ["frameMaterial","frameShape","frameColor"].forEach(prop=>{
    const v=EPRoom.roomFrameFacing(facingEntity,prop,frameFacingList(prop));
    if(v)sel[prop]=v;
  });
  /* Цвет механизмов (К12 ч.3) — канонический из каталога, читаем из варианта как есть (мёртвый/
     несовместимый renderFramePicker покажет видимым шагом для правки — stepVisible, край совместимости). */
  if(typeof facingEntity.mechColor==="string"&&facingEntity.mechColor)sel.mechColor=facingEntity.mechColor;
  framePickerSel=sel;
  framePickerDisc=EPRoomVariantsUi.facingPickerDisc(byKind("frame"),byKindOff("frame"),facingEntity);   /* В27 край2: снятые значения варианта — показать в крошке шага и не стереть при «Применить» без касания шага */
  /* Открываемся на первом НЕзаполненном шаге (продолжаем там, где человек остановился); всё задано —
     на первом, чтобы можно было пересмотреть с начала. Если шаг окажется скрытым (например «Форма»),
     renderFramePicker перескочит на ближайший видимый вперёд. */
  const firstUnset=EPFramePicker.STEPS.concat([{prop:"mechColor"}]).findIndex(s=>!sel[s.prop]);
  framePickerStep=firstUnset>=0?firstUnset:0;
  renderFramePicker();
  $("framePickerModal").classList.add("open");
  setTimeout(()=>{const b=$("framePickerBody").querySelector("button");if(b)b.focus();},0);
}
function renderFramePicker(){
  const steps=framePickerSteps();
  /* К12 ч.1/ч.3: показываем ТОЛЬКО видимые шаги (framePickerVisible) — шаг с одним значением в текущем
     отборе (например «Форма» у каталога с одной формой, или цвет механизмов у серии без цвета) скрыт и
     из крошек, и из переходов. Текущий шаг мог стать скрытым — перепрыгиваем на ближайший видимый
     вперёд, иначе на последний видимый. */
  const visible=framePickerVisible(framePickerSel);
  if(visible.length&&!visible.some(s=>steps.indexOf(s)===framePickerStep)){
    const fwd=steps.findIndex((s,i)=>i>=framePickerStep&&visible.indexOf(s)>=0);
    framePickerStep=fwd>=0?fwd:steps.indexOf(visible[visible.length-1]);
  }
  /* Крошки: что уже выбрано и возврат на любой шаг (data-step — индекс в steps). Значения каноничны
     из каталога, но через esc — они уходят в HTML. */
  $("framePickerCrumbs").innerHTML=visible.map(s=>{
    const i=steps.indexOf(s),val=framePickerSel[s.prop],disc=val?null:framePickerDisc[s.prop];   /* В27 край2: снятое показываем, только пока шаг не переопределён живым выбором */
    const crumbVal=val?esc(frameStepValueLabel(s.prop,val)):disc?esc(EPRoomVariantsUi.facingValueMark(s.prop,frameStepValueLabel(s.prop,disc),true)):"—";
    return `<button type="button" class="frame-picker-crumb${i===framePickerStep?" active":""}${val||disc?" is-set":""}" data-step="${i}">
      <span class="frame-picker-crumb-title">${esc(s.title)}</span>
      <span class="frame-picker-crumb-value">${crumbVal}</span>
    </button>`;
  }).join("");
  const step=steps[framePickerStep];
  const options=framePickerStepOptions(step,framePickerSel);
  const body=$("framePickerBody");
  if(options.length){
    /* Цвет механизмов — не товар-накладка: без фото-плитки и счётчик в «механизмах». */
    const isMech=step.prop==="mechColor";
    body.innerHTML=`<div class="frame-picker-grid">`+options.map(o=>{
      const active=framePickerSel[step.prop]===o.value;
      /* Плитка с фото или, у ~40% накладок без фото, достойный фолбэк (название + счётчик + общая
         подпись «фото нет») вместо пустой дыры. Разметку и подпись даёт framePickThumb — та же
         формулировка NO_PHOTO_LABEL, что и у карточки каталога (§7.1). */
      const thumb=isMech?"":framePickThumb(o.imageUrl,o.value);
      const word=isMech?EPCatalog.pluralRu(o.count,"механизм","механизма","механизмов"):EPCatalog.pluralRu(o.count,"накладка","накладки","накладок");
      return `<button type="button" class="frame-pick-tile${active?" active":""}" data-value="${esc(o.value)}" aria-pressed="${active}">
        ${thumb}
        <span class="frame-pick-name">${esc(frameStepValueLabel(step.prop,o.value))}</span>
        <span class="frame-pick-count">${o.count} ${word}</span>
      </button>`;
    }).join("")+`</div>`;
    bindProductPictureFallbacks(body);
  }else{
    /* Пусто → базовый пул (выбор без текущего шага) не даёт накладок: пустое сочетание. Объясняем
       ТОЙ ЖЕ формулировкой E14, что и хинт конструктора (frameFacingEmptyText), плюс подсказка
       вернуться — шаг не тупик, крошки позволяют исправить выбор. */
    const base=Object.assign({},framePickerSel);delete base[step.prop];
    /* В пустом сообщении тоже не поминаем скрытые шаги (например «Форму») — тот же набор видимых. */
    const hidden=steps.filter(s=>visible.indexOf(s)<0).map(s=>s.prop);
    const labels=frameFacingSelectionLabels(base,hidden);
    body.innerHTML=`<p class="frame-picker-empty">${esc(frameFacingEmptyText(labels.join(", ")))}</p>
      <p class="frame-picker-empty-hint">Вернитесь на предыдущий шаг и измените выбор.</p>`;
  }
  $("framePickerCrumbs").querySelectorAll("[data-step]").forEach(b=>b.onclick=()=>{framePickerStep=Number(b.dataset.step);renderFramePicker();});
  body.querySelectorAll("[data-value]").forEach(b=>b.onclick=()=>pickFrameStep(b.dataset.value));
}
function pickFrameStep(value){
  const steps=framePickerSteps(),step=steps[framePickerStep];
  framePickerSel[step.prop]=value;
  /* Каскад — ЕДИНОЕ правило EPRoomVariants.dependentFields (§7.1): смена признака накладки стирает
     нижележащие признаки накладки; смена стандарта/серии стирает и цвет механизмов, смена самого цвета
     механизмов не стирает ничего. Сначала РУЧНОЕ поле (с каскадом), потом автозаполнение — порядок
     важен, иначе автоподстановка цеплялась бы за уже снятые поля. */
  EPRoomVariants.dependentFields(step.prop).forEach(p=>{delete framePickerSel[p];delete framePickerDisc[p];});   /* В27 край2: смена шага инвалидирует снятые нижележащих — их не сохраняем */
  /* К12 ч.2: единственный оставшийся вариант каждого пустого шага НАКЛАДКИ (кроме стандарта) подставляем
     сам (слова заказчика 15.10: «Eikon Flat → „Металл“ встал сам»). */
  framePickerSel=EPFramePicker.autoFill(byKind("frame"),framePickerSel,framePickerDeps,{skip:["standard"]});
  /* К12 ч.3: автозаполнение распространяется и на цвет механизмов — единственный вынужденный цвет серии
     подставляем сам (иная семантика, над механизмами, поэтому отдельным вызовом EPMechColor.autoValue). */
  if(!framePickerSel.mechColor){const only=EPMechColor.autoValue(byKind("mechanism"),framePickerSel,mechColorDeps);if(only)framePickerSel.mechColor=only;}
  /* Текущим делаем первый ещё НЕ выбранный ВИДИМЫЙ шаг (Flat → материал встал сам → сразу «Цвет»);
     скрытые шаги (например «Форму») пропускаем; всё заполнено — остаёмся на последнем видимом, где
     «Применить» доступно. */
  const visible=framePickerVisible(framePickerSel);
  const nextUnset=visible.find(s=>!framePickerSel[s.prop]);
  framePickerStep=steps.indexOf(nextUnset||visible[visible.length-1]||step);
  renderFramePicker();
}
function applyFramePicker(){
  /* «Применить» записывает выбор в ВЫБРАННЫЙ вариант (К8а) тем же каскадом (writeSelection), что и
     список-вид; пустой признак СНИМАЕТ его. Вкладка не меняется, пока открыт мастер, — индекс тот же
     activeIndex, что и в openFramePicker. Отделка не денежная — persistProject без renderSummary/
     renderAll, renderProperties обновит карточку и сводку. */
  const room=state.rooms.find(r=>r.id===framePickerRoomId);
  if(room){
    const variants=EPRoomVariants.list(room);
    const idx=EPRoomVariantsUi.activeIndex(room.id,variants.length);
    EPRoomVariantsUi.writeSelection(room,idx,framePickerSel,framePickerDisc);
    persistProject();
  }
  closeFramePicker();
  renderProperties();
  if(room&&typeof notifyRoomFinishChanged==="function")notifyRoomFinishChanged(room);
}
function closeFramePicker(){
  $("framePickerModal").classList.remove("open");
  framePickerRoomId=null;framePickerSel=null;framePickerStep=0;
}

/* Видимый состав поста (PLAN — задача по конструктору): суппорт, монтажная коробка
   с числом по стандарту накладки и типу стены, итоговая цена. Всё, что попадает в
   разметку, — через esc(); суммы — через money(). Стандарт/подбор считает EPPosts. */
const WALL_STEP_LABEL={solid:"кирпич / бетон / сплошная",hollow:"полая стена / ГКЛ"};
const STANDARD_LABEL={IT:"итальянский · одна коробка на сборку",IT_ROUND:"итальянский · круглая коробка",DE:"немецко-французский · коробка на каждый пост",FR:"французский 57 мм · коробка на каждый пост",US:"американский",BOTH:"универсальный · одна коробка на накладку",UNKNOWN:"не подтверждён"};
/* Родительный падеж стандарта для пояснений «нет коробки для … стандарта». */
const STANDARD_GENITIVE={IT:"итальянского",IT_ROUND:"итальянского (круглая коробка)",DE:"немецко-французского",FR:"французского 57 мм",US:"американского",BOTH:"универсального",UNKNOWN:"не подтверждённого"};
/* «Изменить в данном блоке или для всех однотипных блоков» — промис-модалка охвата правки типа
   стены вынесена в js/wallScope.js (И1, разбиение app.js): там текст вопроса, состояние «висящего»
   промиса и провязка кнопок #wallScopeModal. Здесь — тонкое подключение. Экземпляр один на страницу;
   создаём ЛЕНИВО при первом обращении, чтобы эта связка не выполняла EPWallScope.create в момент
   загрузки — её текст попадает в вырезку соседней функции у поведенческого стенда, а тот исполняет
   функции app.js в vm без модулей (ровно поэтому прежде тут стоял «пустой» let-резолв). askWallScope/
   finishWallScope сохраняют имена — вызовы в savePostBuilder/renderProperties/обработчике Esc не меняются. */
let _wallScope=null;
function wallScope(){return _wallScope||(_wallScope=EPWallScope.create({$,WALL_STEP_LABEL}))}
function askWallScope(sameTypeCount,wall){return wallScope().askWallScope(sameTypeCount,wall)}
function finishWallScope(scope){return wallScope().finishWallScope(scope)}


/* В19: связь между кликом по иконке стоящего поста и последующим двойным кликом.
   _placeOnPostIcon — id поста, по чьей иконке пришёлся ТЕКУЩИЙ клик размещения (ставит compactIcon,
   читает и сразу гасит addPending в том же цикле события). _lastIconPlacement — постановка, которую
   такой клик породил: {newId,overId,t}; по ней openPostOnDblClick понимает, что новый пост надо
   откатить и открыть старый. Храним в переменных модуля, а НЕ полем на посте: маркер не должен
   пережить автосохранение/перезагрузку, иначе двойной клик по восстановленному посту откатывал бы
   его. */
let _placeOnPostIcon=null;
let _lastIconPlacement=null;
function addPending(x,y,opts){
  if(state.pending?.type!=="post")return;
  const keepPending=!!(opts&&opts.keepPending);
  /* Снимаем «клик пришёлся на иконку поста» в локальную ДО любых выходов (блокировка накладки
     ниже делает return) и сбрасываем прошлую постановку: валидной её сделает только успешная
     постановка кликом по иконке. */
  const overPostIcon=_placeOnPostIcon;_placeOnPostIcon=null;_lastIconPlacement=null;
  markCanvasUsed();
  const t=state.templates.find(v=>v.id===state.pending.templateId);
  if(!t){toast("Шаблон не найден");return}
  /* номер закрепляется за постом при создании = максимум существующих + 1 (стабилен,
     удаление не сдвигает чужие номера) */
  /* Поля копируются ПОИМЁННО чистой EPPosts.placementFields — там же под автотестом живёт
     правило «группы света из шаблона не копируются»: шаблон с заполненной группой,
     размещённый трижды, дал бы вместо трёх выключателей проходную схему из переключателей
     и инвертора (см. комментарий у самой функции). Каждое размещение начинает с пустых
     групп — честный пробел «группа не указана», а не молчаливое размножение чужой группы. */
  const created=Object.assign({id:uid("post_"),x:x-12,y:y-12,number:EPPosts.nextPostNumber(state.posts),roomId:null},
    EPPosts.placementFields(t));
  /* ⚠️ НАКЛАДКА МЕНЯЕТСЯ НА СЕРИЮ КОМНАТЫ РАЗМЕЩЕНИЯ (ОТДЕЛКА-ПОРЯДОК, п.5) — ДО добавления поста
     в проект. Комнату берём ту, куда реально ложится центр поста: тот же getRoomForPoint(x,y), что
     ниже определит roomId (created.x+12===x). Подмена честно доезжает до денег: цена накладки во
     всех документах читается из frameId (postComposition), отдельной копии цены нет — меняем id,
     и смета/свод/лист монтажника/КП берут новую. Замены нет (в серии комнаты накладки нужной
     модульности не оказалось) — пост НЕ ставим с чужой накладкой, говорим человеку почему. */
  const swap=frameForRoomPlacement(t,getRoomForPoint(x,y));
  if(swap.blocked){toast(swap.message);return}
  if(swap.frameId!=null)created.frameId=swap.frameId;
  if(Array.isArray(swap.mechanismIds))created.mechanismIds=swap.mechanismIds.slice();
  if(swap.hasFlatHalves){
    if(Array.isArray(swap.flatHalves))created.flatHalves=swap.flatHalves.slice();
    else delete created.flatHalves;
  }
  if(swap.finishWarning)created.finishWarning=swap.finishWarning;
  else delete created.finishWarning;
  state.posts.push(created);
  /* В19: постановка пришлась на иконку СТОЯЩЕГО поста — запоминаем её, чтобы двойной клик
     (второй клик + dblclick по этому новому посту) откатил её и открыл старый. */
  if(overPostIcon!=null)_lastIconPlacement={newId:created.id,overId:overPostIcon,t:Date.now()};
  updateObjectRoom(created);
  const segHits=typeof applySegmentWallToPosts==="function"?applySegmentWallToPosts([created],{silent:true}):[];
  const room=state.rooms.find(r=>r.id===created.roomId);
  /* Toast обязан судить тем же правилом, что метка на плане и счётчик: без единой
     комнаты null-room — нормальное исходное состояние, а не предупреждение на каждый
     добавленный объект. Комната есть и объект остался снаружи — предупреждение нужно. */
  const outside=EPRoomAssign.isOutsideRooms(created.roomId,state.rooms.length);
  if(!keepPending)setTool("select");
  renderAll();renderSummary();
  if(keepPending){
    canvas.classList.add("placing");
    updateStatus("Серия: Shift+клик — следующий пост · обычный клик — последний · Esc — выход");
  }
  if(created.finishWarning){
    if(typeof warnFinishMismatch==="function")warnFinishMismatch([created]);
    else toast(created.finishWarning.summary||"Требует внимания");
  }
  if(segHits.length){
    const wWord=EPWallSegments.WALL_LABEL[segHits[0].wallType]||segHits[0].wallType;
    toast(room?`Пост № ${created.number} в «${room.name}»: стена ${wWord}`:`Пост № ${created.number}: стена ${wWord}`);
  }else if(room)toast(`Объект добавлен в комнату «${room.name}»`);
  else if(outside)toast("Объект размещён вне комнаты");
  if(created.roomId!=null&&typeof warnWallMismatch==="function")warnWallMismatch([created]);   /* К4в: пост в комнату с чужой стеной → предупреждение (только пост; typeof-гейт — для поведенческого стенда) */
}
/* ---- Блок 4.4: автоподхват типа стены от размеченных участков контура и отдельных стен ---- */
function applySegmentWallToPosts(postsList,opts){
  if(typeof EPWallSegments==="undefined"||!EPWallSegments)return [];
  const list=Array.isArray(postsList)?postsList:[];
  if(!list.length)return [];
  const walls=[...(state.walls||[]),...(state.autoWalls||[])];
  const changed=[];
  list.forEach(p=>{
    if(!p||!Number.isFinite(p.x)||!Number.isFinite(p.y))return;
    const room=(state.rooms||[]).find(r=>r.id===p.roomId)||null;
    const hit=EPWallSegments.detectSegmentWall({x:p.x+12,y:p.y+12},room,walls,{floorId:p.floorId});
    if(!hit)return;
    const cur=EPPosts.postWallType(p,"solid");
    if(cur!==hit.wallType){
      p.wallType=hit.wallType;
      changed.push({post:p,wallType:hit.wallType,hit});
    }
  });
  if(changed.length&&!(opts&&opts.silent)){
    if(changed.length===1){
      const c=changed[0];
      const wWord=EPWallSegments.WALL_LABEL[c.wallType]||c.wallType;
      toast(`Пост № ${c.post.number}: стена ${wWord} (по участку стены)`);
    }else{
      toast(`Обновлён тип стены по участкам: постов ${changed.length}`);
    }
  }
  return changed;
}
function notifyPostsNearWallSegment(a,b,targetWall,opts){
  if(typeof EPWallSegments==="undefined"||!EPWallSegments||!targetWall||!notices)return;
  const o=opts||{};
  const kind="segWall:"+(o.noticeKey||"wall");
  notices.dismiss(kind);
  const nearby=(start,end)=>EPWallSegments.postsNearSegment(state.posts||[],start,end,{
    roomId:o.roomId,floorId:o.floorId,targetWall,
    postWallType:p=>EPPosts.postWallType(p,"solid")
  });
  const near=nearby(a,b);
  if(!near.length)return;
  const postIds=new Set(near.map(p=>String(p.id)));
  const wWord=EPRoomWalls.WALL_WORD[targetWall]||targetWall;
  const nums=near.map(p=>"№ "+p.number).join(", ");
  const text=`У отмеченной стены (${wWord}) ${near.length>1?"стоят посты "+nums:"стоит пост "+nums} с другим типом стены`;
  const live=()=>{
    const seg=EPWallSegments.currentSegment(state,o,targetWall);
    return seg?nearby(seg.a,seg.b).filter(p=>postIds.has(String(p.id))):[];
  };
  const pruneWhen=()=>live().length===0;
  notices.show(kind,text,pruneWhen,{
    label:`Перевести ${near.length>1?"посты ("+near.length+")":"пост"} на ${wWord}`,
    onClick:()=>{
      const cur=live();
      if(!cur.length)return;
      EPRoomWalls.applyWall(cur,targetWall);
      renderAll();renderSummary();renderProperties();persistProject();
      toast(`Переведено на ${wWord}: ${cur.length}`);
    }
  });
}
function setRoomEdgeWall(room,edgeIndex,type){
  if(!room||typeof EPWallSegments==="undefined"||!EPWallSegments)return;
  const next=EPWallSegments.setEdgeWall(room,edgeIndex,type);
  renderRooms();renderProperties();persistProject();
  const label=EPWallSegments.edgeLabel(room,edgeIndex);
  const word=next?(EPWallSegments.WALL_LABEL[next]||next):"как у комнаты";
  toast(`${room.name||"Комната"} · ${label}: ${word}`);
  if(!next&&notices)notices.dismiss("segWall:"+room.id+":"+edgeIndex);
  if(next&&Array.isArray(room.polygon)&&room.polygon.length>=3){
    const a=room.polygon[edgeIndex],b=room.polygon[(edgeIndex+1)%room.polygon.length];
    notifyPostsNearWallSegment(a,b,next,{roomId:room.id,floorId:room.floorId,edgeIndex,noticeKey:room.id+":"+edgeIndex});
  }
}
function toggleRoomEdgeWall(room,edgeIndex){
  if(!room||typeof EPWallSegments==="undefined"||!EPWallSegments)return;
  const cur=EPWallSegments.getEdgeWall(room,edgeIndex);
  setRoomEdgeWall(room,edgeIndex,EPWallSegments.cycleEdgeWall(cur));
}
function setWallSegmentType(wall,type){
  if(!wall||typeof EPWallSegments==="undefined"||!EPWallSegments)return;
  const wt=EPWallSegments.validWallType(type);
  if(wt)wall.wallType=wt; else delete wall.wallType;
  drawWalls();renderProperties();persistProject();
  const word=wt?(EPWallSegments.WALL_LABEL[wt]||wt):"не задан";
  toast(`Тип стены участка: ${word}`);
  if(!wt&&notices)notices.dismiss("segWall:w:"+wall.id);
  if(wt&&wall.a&&wall.b){
    notifyPostsNearWallSegment(wall.a,wall.b,wt,{floorId:wall.floorId,wallId:wall.id,noticeKey:"w:"+wall.id});
  }
}
/* ---- Блок 4.3: адаптация отделки при переносе, пересчёте комнаты и уведомление «Требует внимания» ---- */
function finishAdaptDeps(){
  return {
    product,frameProduct,byKind,roomCatalogFilter,preferOwnFrame,spanForFrame,
    productSeries:EPCatalog.productSeries,
    frameSlotCount:EPCatalog.frameSlotCount,
    mechanismSpan:EPCatalog.mechanismSpan
  };
}
function applyFinishAdaptResult(post,res){
  let touched=false,adapted=false,warned=false;
  if(!post||!res)return {adapted,warned,touched};
  if(res.ok){
    if(res.changed){
      if(res.frameId!=null&&Number(post.frameId)!==Number(res.frameId)){post.frameId=res.frameId;touched=true;adapted=true}
      if(Array.isArray(res.mechanismIds)){
        const prev=Array.isArray(post.mechanismIds)?post.mechanismIds:[];
        if(res.mechanismIds.length!==prev.length||res.mechanismIds.some((id,i)=>Number(id)!==Number(prev[i]))){
          post.mechanismIds=res.mechanismIds.slice();touched=true;adapted=true;
        }
      }
      if(Object.prototype.hasOwnProperty.call(res,"flatHalves")){
        if(Array.isArray(res.flatHalves)){post.flatHalves=res.flatHalves.slice();touched=true}
        else if(post.flatHalves){delete post.flatHalves;touched=true}
      }
    }
    if(post.finishWarning){delete post.finishWarning;touched=true}
  }else if(res.warning){
    post.finishWarning=res.warning;
    touched=true;warned=true;
  }
  return {adapted,warned,touched};
}
function warnFinishMismatch(postsList){
  const list=(Array.isArray(postsList)?postsList:[]).filter(p=>p&&p.finishWarning);
  if(!list.length||typeof notices==="undefined"||!notices)return;
  const ids=list.map(p=>String(p.id));
  const firstId=list[0].id;
  const pruneWhen=()=>!ids.some(id=>{
    const live=state.posts.find(p=>String(p.id)===id);
    return !!(live&&live.finishWarning);
  });
  const text=list.length===1
    ?`Пост № ${list[0].number!=null?list[0].number:"?"} — ${list[0].finishWarning.summary||"требует внимания"}`
    :`Требует внимания (${list.length} постов: № ${list.map(p=>p.number!=null?p.number:"?").join(", ")}). ${list[0].finishWarning.summary||""}`;
  const action=list.length===1
    ?{label:"Открыть пост",onClick:()=>{selectEntity("post",firstId);openPostBuilder({placedId:firstId})}}
    :{label:"Показать",onClick:()=>selectEntity("post",firstId)};
  notices.show("finishWarning",text.trim(),pruneWhen,action);
}
/* Перенос мышью и стрелками. Сначала определяем коробки у всех постов,
   затем обновляем отделку сменивших комнату и показываем окончательную цену. */
function finishPostMove(moved,changed){
  const walls=applySegmentWallToPosts(moved);
  const adapted=changed.length&&adaptPostsForRoomChange(changed);
  if(walls.length&&!adapted){renderProperties();renderSummary()}
  if(walls.length||changed.length)postCompare.render();
}
function adaptPostsForRoomChange(postsList){
  if(typeof EPPostFinishAdapt==="undefined"||!EPPostFinishAdapt)return;
  const list=Array.isArray(postsList)?postsList:[];
  if(!list.length)return;
  const deps=finishAdaptDeps();
  const warned=[];
  let adaptedCount=0,touched=false;
  list.forEach(p=>{
    if(!p)return;
    const room=p.roomId!=null?state.rooms.find(r=>r.id===p.roomId):null;
    const res=EPPostFinishAdapt.adaptPostToRoom(p,room,deps);
    const applied=applyFinishAdaptResult(p,res);
    if(applied.touched)touched=true;
    if(applied.adapted)adaptedCount++;
    if(applied.warned)warned.push(p);
  });
  if(touched){
    renderPosts();renderGroupLinks();renderProperties();renderSummary();
  }
  if(warned.length)warnFinishMismatch(warned);
  else if(adaptedCount>0)toast(adaptedCount===1?"Отделка поста адаптирована под комнату":`Отделка постов адаптирована под комнату: ${adaptedCount}`);
  return touched;
}
function roomPostsNeedingFinishAdapt(room){
  if(!room||typeof EPPostFinishAdapt==="undefined"||!EPPostFinishAdapt)return [];
  const deps=finishAdaptDeps();
  if(!EPPostFinishAdapt.roomHasFinish(room,deps))return [];
  const variants=EPRoomVariants.list(room);
  return state.posts.filter(p=>p.roomId===room.id&&!variants.some(v=>EPPostFinishAdapt.postFitsVariant(p,v,deps)));
}
function notifyRoomFinishChanged(room){
  if(!room||typeof notices==="undefined"||!notices||typeof EPPostFinishAdapt==="undefined"||!EPPostFinishAdapt)return;
  const mismatched=roomPostsNeedingFinishAdapt(room);
  if(!mismatched.length){notices.dismiss("roomFinishChanged");return}
  const roomId=room.id;
  const pruneWhen=()=>{
    const liveRoom=state.rooms.find(x=>x.id===roomId);
    return !liveRoom||roomPostsNeedingFinishAdapt(liveRoom).length===0;
  };
  notices.show(
    "roomFinishChanged",
    `Отделка комнаты «${room.name||"Комната"}» изменена. Постов, не подходящих новой отделке: ${mismatched.length}.`,
    pruneWhen,
    {label:"Пересчитать",onClick:()=>recalculateRoomPostsFinish(roomId)}
  );
}
function recalculateRoomPostsFinish(roomId){
  if(typeof EPPostFinishAdapt==="undefined"||!EPPostFinishAdapt)return;
  const room=state.rooms.find(r=>r.id===roomId);
  if(!room)return;
  const roomPosts=state.posts.filter(p=>p.roomId===room.id);
  if(!roomPosts.length){toast("В этой комнате нет постов для пересчёта");return}
  const deps=finishAdaptDeps();
  const warned=[];
  let adaptedCount=0;
  roomPosts.forEach(p=>{
    const res=EPPostFinishAdapt.adaptPostToRoom(p,room,deps);
    const applied=applyFinishAdaptResult(p,res);
    if(applied.adapted)adaptedCount++;
    if(applied.warned)warned.push(p);
  });
  if(typeof notices!=="undefined"&&notices)notices.dismiss("roomFinishChanged");
  renderAll();renderProperties();renderSummary();
  if(typeof postCompare!=="undefined"&&postCompare)postCompare.render();
  if(typeof persistProject==="function")persistProject();
  else if(typeof scheduleSave==="function")scheduleSave();
  if(adaptedCount>0&&warned.length>0)toast(`Обновлено постов: ${adaptedCount} · Требует внимания: ${warned.length}`);
  else if(adaptedCount>0)toast(`Обновлено постов: ${adaptedCount}`);
  else if(warned.length>0)toast(`Требует внимания: ${warned.length}`);
  else toast("Все посты комнаты уже соответствуют выбранной отделке");
  if(warned.length)warnFinishMismatch(warned);
}
/* Шаг сетки теперь настройка проекта (state.gridStep), а не константа: владелец
   просил уметь менять его. Фолбэк на дефолт — для устойчивости, если поле пустое. */
function snapToGrid(v){const g=state.gridStep||EPConfig.gridDefault;return Math.round(v/g)*g}
function addWallPoint(e){
  const w=clientToWorld(e.clientX,e.clientY);
  if(state.floors?.length){
    const id=EPFloorScope.at(state,w.x,w.y);
    if(id&&id!==state.floorTarget){
      if(state.wallPoints.length){toast("Завершите стену клавишей Enter");return}
      floorUI.highlight(id);
    }
  }
  let x=snapToGrid(w.x),y=snapToGrid(w.y);
  if(state.wallPoints.length){
    const a=state.wallPoints.at(-1);
    // ортогональность: выравниваем короткую ось, если сегмент почти горизонтальный/вертикальный
    if(Math.abs(x-a.x)<=Math.abs(y-a.y))x=a.x;else y=a.y;
  }
  const p={x,y};state.wallPoints.push(p);
  if(state.wallPoints.length>1){
    const wall=makeWall(state.wallPoints.at(-2),p,false);
    if(state.floors?.length)wall.floorId=state.floorTarget;
    state.walls.push(wall);
    /* renderSummary обязателен: новая стена-перегородка могла вывести объект из комнаты. Метку на
       плане ставит recalculateRoomAssignments, а строку «Вне помещений» — только renderSummary
       (#outsideRoomsStatus пишется ТОЛЬКО в нём). Без него кольцо на плане загорается, а счётчик
       молчит
       — экран противоречит сам себе. scheduleSave обязателен тоже: без него нарисованная стена
       живёт только в памяти и пропадает от F5, пока пользователь не запустит сохранение чем-то
       ещё. Тот же контракт, что у addRoomLinePoint (стены и линии разметки одинаково двигают
       привязку к комнате и одинаково сохраняются). */
    refreshAfterRoomAssignments(()=>{drawWalls();renderRooms()}, scheduleSave)
  }
}
function drawWalls(){
  const svg=$("wallsSvg");svg.innerHTML="";
  const interactive=state.tool==="select"||state.tool==="delete";
  const appendLine=(w)=>{
    const auto=w.auto,sel=state.selected?.kind==="wall"&&state.selected.id===w.id;
    if(interactive){
      const hit=document.createElementNS("http://www.w3.org/2000/svg","line");
      hit.setAttribute("x1",w.a.x);hit.setAttribute("y1",w.a.y);hit.setAttribute("x2",w.b.x);hit.setAttribute("y2",w.b.y);
      hit.setAttribute("stroke","transparent");hit.setAttribute("stroke-width","14");
      hit.style.pointerEvents="stroke";hit.style.cursor="pointer";
      /* В11: в размещении клик по стене её НЕ удаляет и НЕ выделяет — пропускаем событие к
         canvas.onclick, где placePendingAtEvent поставит пост в точку клика у самой стены. */
      hit.onclick=e=>{if(state.pending)return;e.stopPropagation();state.tool==="delete"?removeWall(w.id):selectWall(w.id)};
      svg.appendChild(hit);
    }
    const l=document.createElementNS("http://www.w3.org/2000/svg","line");
    l.setAttribute("x1",w.a.x);l.setAttribute("y1",w.a.y);l.setAttribute("x2",w.b.x);l.setAttribute("y2",w.b.y);
    const wt=typeof EPWallSegments!=="undefined"&&EPWallSegments?EPWallSegments.validWallType(w.wallType):null;
    const stroke=sel?"#bf3f4e":(wt==="hollow"?"#d97706":(wt==="solid"?"#1d4ed8":(auto?"#1872ad":"#102a43")));
    l.setAttribute("stroke",stroke);
    l.setAttribute("stroke-width",sel?"6":(auto?"3":"5"));
    l.setAttribute("stroke-linecap","round");
    if(wt==="hollow")l.setAttribute("stroke-dasharray","10 5");
    if(auto&&!sel)l.classList.add("auto-wall");
    l.style.pointerEvents="none";
    svg.appendChild(l);
    if(wt&&Math.hypot(w.b.x-w.a.x,w.b.y-w.a.y)>=28){
      const tag=document.createElementNS("http://www.w3.org/2000/svg","text");
      tag.setAttribute("x",(w.a.x+w.b.x)/2);tag.setAttribute("y",(w.a.y+w.b.y)/2-6);
      tag.setAttribute("text-anchor","middle");
      tag.setAttribute("class","room-edge-tag is-"+wt);
      tag.style.pointerEvents="none";
      tag.textContent=EPWallSegments.WALL_LABEL[wt]||wt;
      svg.appendChild(tag);
    }
  };
  state.autoWalls.forEach(appendLine);
  state.walls.forEach(appendLine);
}

/* Автопересчёт с задержкой после правки линий (решение владельца №3: «по кнопке +
   авто, чтобы не мешало рисовать»). Гейт _autosaveOn — тот же, что у scheduleSave:
   не дёргаем во время восстановления проекта. Авто-режим молчалив. */
var _roomsTimer=null;
/* Пометка «последний зафиксированный шаг — правка линий разметки» (Б4 п.1-2). Правку линий ВСЕГДА
   сопровождает scheduleRoomsFromLines ПЕРЕД её scheduleSave (порядок в addRoomLinePoint и соседях):
   флаг говорит captureHistory НЕ выполнять ожидающую пересборку прямо сейчас — её дополнит таймер,
   когда рисование остановится, и дополнит ИМЕННО этот шаг-линию. Любое ДРУГОЕ действие флага не
   ставит, поэтому его captureHistory сначала флашит пересборку (дополняя предыдущий шаг-линию), а
   уже потом фиксирует себя. Флаг одноразовый: captureHistory снимает его на первом же шаге. */
var _roomsJustScheduled=false;
function scheduleRoomsFromLines(){
  if(!_autosaveOn)return;
  clearTimeout(_roomsTimer);
  /* таймер зовёт flushPendingRoomBuild, а НЕ buildRoomsFromLines напрямую: пересборка обязана
     дополнить шаг-источник (amend), а _roomsTimer — обнулиться при срабатывании, иначе
     flushPendingRoomBuild сочтёт пересборку всё ещё ждущей и повторит её на текущей голове при
     первом же Ctrl+Z/Ctrl+Y (Б4 п.2). */
  state.pendingRoomFloor=state.floorTarget;
  _roomsTimer=setTimeout(flushPendingRoomBuild,EPConfig.roomAutoDelay);
  _roomsJustScheduled=true;
}

/* ---- Видимость подложки (Этап 1): показать → бледная → скрыть.
   Меняется только прозрачность #planImage — линии, комнаты, посты, подписи и
   масштабная линейка остаются на месте. Уровень «бледности» — из EPConfig. ---- */
const PLAN_VIS_MODES=["show","dim","hide"];
const PLAN_VIS_LABEL={show:"Подложка: показана",dim:"Подложка: бледная",hide:"Подложка: скрыта"};
const PLAN_VIS_NEXT={show:"Нажмите, чтобы сделать бледной",dim:"Нажмите, чтобы скрыть",hide:"Нажмите, чтобы показать"};
function applyPlanVisibility(){
  const target=state.floors?.length?EPFloorSettings.settings(state):state;
  const img=$("planImage"),mainMode=state.planVisibility||"show";
  const mode=target===state?mainMode:target.visibility||"show",loaded=target===state?state.planLoaded:!!target.plan;
  /* show — прежняя прозрачность из CSS (.58); dim — из конфига; hide — 0 */
  img.style.opacity=mainMode==="hide"?"0":mainMode==="dim"?String(EPConfig.planDimOpacity):"";
  const btn=$("planVisibilityBtn");
  if(btn){btn.textContent=PLAN_VIS_LABEL[mode];btn.title=PLAN_VIS_NEXT[mode];btn.disabled=!loaded}
  /* Иконка подложки в тулбаре холста (Редизайн, ч.3): подпись-подсказка из того же PLAN_VIS_LABEL/NEXT,
     активность — от наличия плана, класс .active подсвечивает нестандартный режим (бледная/скрыта). */
  const tbtn=$("planVisibilityToolBtn");
  if(tbtn){tbtn.title=PLAN_VIS_LABEL[mode]+". "+PLAN_VIS_NEXT[mode]+" (B)";tbtn.disabled=!loaded;tbtn.classList.toggle("active",mode!=="show")}
}
/* ---- Поворот подложки (Б3, ч.1): вращается ТОЛЬКО #planImage; стены/комнаты/посты живут в
   мировых координатах и не трогаются. Готовую CSS-трансформацию (rotate+вписывающий scale) считает
   чистый EPPlanRotate — ОДНО правило на экран и на документ (planLabels.js зовёт тот же расчёт).
   object-fit:contain вписывает картинку в сохранённый бокс. Поворот чертежа происходит вокруг
   центра этого бокса, а зум и панорама холста применяются ко всем слоям одновременно. ---- */
function applyPlanRotation(){
  const img=$("planImage");if(!img)return;
  /* нормализуем в самом state: ↺/↻ и восстановление кладут уже нормализованное, но страховка
     от битого значения держит state.planRotation всегда числом в [0,360) */
  const a=EPPlanRotate.normalizeAngle(state.planRotation);state.planRotation=a==null?0:a;
  const box=state.planBox;
  for(const [css,field] of [["left","x"],["top","y"],["width","width"],["height","height"]]){
    img.style[css]=box?`${box[field]}px`:"";
  }
  img.style.transform=EPPlanRotate.cssTransform(state.planRotation,img.naturalWidth,img.naturalHeight,box?.width??canvas.clientWidth,box?.height??canvas.clientHeight);
  syncRotationUi();
}
/* Поле угла отражает УГОЛ ТЕКУЩЕГО РЕЖИМА (чертёж → planRotation, весь план → worldAngle). Не
   трогаем, пока оно в фокусе: иначе переписали бы ввод под пальцами (нормализация к [0,360) —
   после потери фокуса/Enter, а не на каждый символ). */
function currentRotationAngle(){
  if(state.rotateTarget==="world")return state.worldAngle||0;
  const target=state.floors?.length?EPFloorSettings.settings(state):state;
  return target===state?state.planRotation:target.rotation||0;
}
function syncRotationUi(){
  const inp=$("planRotateInput");
  if(inp&&inp!==document.activeElement)inp.value=EPPlanRotate.formatAngle(currentRotationAngle());
}
/* ЕДИНАЯ синхронизация UI подложки по state.planLoaded (образец — updateScaleUi): что дизейплить
   и что показывать, решает ОДНО место, а не каждый потребитель своей копией. Загрузка плана,
   восстановление проекта и сброс подложки зовут его же — правило «эти органы живут, пока есть
   чертёж» физически не размножается по вызывающим (HANDOFF §7.1 п.2: на копиях правил проект
   спотыкался трижды). Кнопки трассировки/определения комнат/разметки, статус-точка «ready» и
   «Убрать план» завязаны на наличие подложки; видимость подложки дизейблит и applyPlanVisibility
   (там — под свой режим), правило одно: без плана управлять нечем. */
function updatePlanUi(){
  const target=state.floors?.length?EPFloorSettings.settings(state):state;
  const loaded=target===state?!!state.planLoaded:!!target.plan;
  const image=$("planImage");
  if(image)image.hidden=!state.planLoaded;   /* Пустой img с заданными размерами рисует рамку в Chrome. */
  if(state.floors?.length)floorUI.syncUnderlay();
  else planUnderlayControls.sync(loaded?state.planBox:null,image?.naturalWidth,image?.naturalHeight);
  ["autoTraceBtn","detectRoomsBtn","detectRoomsMlBtn","annotateBtn"].forEach(id=>{$(id).disabled=!loaded});
  $("planStatusDot").classList.toggle("ready",loaded);
  const clear=$("clearPlanBtn");if(clear)clear.hidden=!loaded;
  /* Вторая кнопка «Точно убрать план?» не переживает исчезновение подложки: нет плана — нечего
     убирать, и она не должна остаться висеть одна, когда «Убрать план» уже скрыта. Условие «плана
     нет» решает ЭТО место (§7.1: копий условия по коду не плодим), поэтому и вторую кнопку прячем
     здесь же. Взвод при этом обесточен: он привязан к planToken (см. clearPlanSubject) — сброс его
     сменил, так что даже уцелей armed, подтверждение дало бы cancel, а не удаление. */
  const clearConfirm=$("clearPlanConfirmBtn");if(clearConfirm&&!loaded)clearConfirm.hidden=true;
  const vis=$("planVisibilityBtn");if(vis)vis.disabled=!loaded;
  const visTool=$("planVisibilityToolBtn");if(visTool)visTool.disabled=!loaded;   /* иконка подложки в тулбаре — тот же гейт «есть план» */
  /* Органы поворота (Б3, ч.2а — гейт в ОДНОМ месте, §7.1 п.2). В режиме «весь план» вращать есть что
     всегда (сам холст с нарисованным) — живут и без подложки. В режиме «только чертёж» — как в части 1:
     без фона вращать нечего. Переключатель режима активен ВСЕГДА (иначе из «только чертёж» без плана
     не выбраться в «весь план»). */
  const rotEnabled=state.rotateTarget==="world"||loaded;
  ["planRotateLeftBtn","planRotateRightBtn","planRotateInput"].forEach(id=>{const e=$(id);if(e)e.disabled=!rotEnabled});
  leftPanel.syncPlanSection();   /* статус секции «Исходный план» + автосворачивание при загрузке/сбросе плана (Редизайн, ч.4) */
}
/* ЕДИНЫЙ предикат «подложка та же, что была в начале операции». Копий условия по коду
   быть не должно (HANDOFF §7.1 п.2). Меняет поколение только bumpPlanToken. */
function planUnchanged(token){return state.planToken===token}
function bumpPlanToken(){state.planToken=(state.planToken||0)+1}
/* Единая реакция долгой операции на смену подложки: гасим прогресс и ПРИВОДИМ кнопки к
   нынешнему состоянию через updatePlanUi (не включаем их сами — иначе всплывут при
   отсутствующем плане). Ничего не пишем в state и ничего не удаляем. true = прекратить. */
function planLostDuringOp(token){
  if(planUnchanged(token))return false;
  showTraceProgress(false);updatePlanUi();
  toast("Подложка изменилась — распознавание отменено");
  return true;
}
/* Сброс подложки (ПЛАН-В-ДОКУМЕНТЕ, часть 2). Подложка — лишь фон для обводки: убираем её и с
   холста, и из снимка проекта (persistProject увидит planLoaded=false → plan:null, см.
   projectSnapshot), не трогая ничего нарисованного — комнаты/стены/разметка/посты/масштаб живут
   в мировых координатах и от картинки не зависят. src снимаем removeAttribute, а НЕ ="": пустая
   строка резолвится браузером в URL страницы и уходит лишним запросом с onerror. planVisibility→
   "show", чтобы следующая загрузка не открылась «скрытой». Симметрично applyImportedPlan. */
function clearPlan(){
  const target=state.floors?.length?EPFloorSettings.settings(state):state;
  if(target!==state){
    Object.assign(target,{plan:null,label:"",planBox:null,rotation:0,visibility:"show"});
    floorUI.render();persistProject();toast("Подложка убрана");return;
  }
  const img=$("planImage");if(img)img.removeAttribute("src");
  bumpPlanToken();   /* подложка сменилась — идущие распознавания должны прекратиться */
  state.planLoaded=false;state.planLabel="";state.planVisibility="show";state.planRotation=0;state.planBox=null;
  clearAnnotations();
  updatePlanUi();applyPlanVisibility();applyPlanRotation();
  persistProject();
  updateStatus("План убран");toast("План убран");
}

/* ПОДТВЕРЖДЕНИЕ СБРОСА ПОДЛОЖКИ — ДВА ОРГАНА УПРАВЛЕНИЯ (тот же EPConfirmRepeat, образец —
   перенумерация постов). clearPlan необратим: undo в приложении нет, а persistProject внутри него
   сразу затирает картинку в снимке localStorage — растр выбранной страницы PDF больше нигде не
   хранится. Кнопка «Убрать план» лежит вплотную к «Определить комнаты», промах стоит дорого.
   Подтверждать повтором того же нажатия здесь неуместно (место под вторую кнопку в панели есть):
   любая граница по времени поток срабатываний лишь ЗАДЕРЖИВАЕТ — нетерпеливые клики и зажатый
   Enter рано или поздно попадут в окно и удалят план за человека. Осознанность даёт ДРУГОЙ ЖЕСТ:
   «Убрать план» только задаёт вопрос (via:"arm" не удаляет НИКОГДА), удаляет отдельная кнопка
   «Точно убрать план?» (via:"confirm"), в которую поток по первой не попадает. */
const CLEAR_PLAN_CONFIRM_MS=12000;
let _clearPlanArmed=null,_clearPlanHideTimer=null;
/* Кнопка подтверждения живёт ровно столько же, сколько вопрос: истекло окно — снят взвод и
   спрятана кнопка (иначе обещала бы удаление, которого уже нет). Второй способ снять её —
   исчезновение плана — решает updatePlanUi. */
function showClearPlanConfirm(on){
  const btn=$("clearPlanConfirmBtn");if(!btn)return;
  btn.hidden=!on;
  clearTimeout(_clearPlanHideTimer);
  if(on)_clearPlanHideTimer=setTimeout(()=>{_clearPlanArmed=null;showClearPlanConfirm(false)},CLEAR_PLAN_CONFIRM_MS+200);
}
/* Подпись ПОКАЗАННОГО: подтверждают ровно ту подложку, что висела при вопросе. planToken меняется
   и при загрузке нового чертежа, и при сбросе (bumpPlanToken), planLabel — имя файла. Загрузил
   другой чертёж, пока висел вопрос → подпись другая → EPConfirmRepeat вернёт cancel, а не молчаливо
   удалит новый план. */
const clearPlanSubject=()=>JSON.stringify([state.planToken||0,state.planLabel||"",state.floorTarget]);
/* Нажатие на САМУ команду «Убрать план». via:"arm" НЕ удаляет НИКОГДА, сколько бы нажатий ни
   пришло — только взводит вопрос и показывает вторую кнопку. */
function askClearPlan(){
  const target=state.floors?.length?EPFloorSettings.settings(state):state;
  if(target===state?!state.planLoaded:!target.plan)return;
  const step=EPConfirmRepeat.press(_clearPlanArmed,{now:Date.now(),maxMs:CLEAR_PLAN_CONFIRM_MS,
    subject:clearPlanSubject(),via:"arm"});
  _clearPlanArmed=step.armed;
  showClearPlanConfirm(true);
  toast(`Убрать подложку «${(target===state?state.planLabel:target.label)||"план"}»? Нажмите «Точно убрать план?»`);
}
/* Нажатие на кнопку подтверждения — ДРУГОЙ орган управления: поток по «Убрать план» сюда не
   попадает, поэтому ни паузы, ни повторов не требуется. Остаются подпись (та же подложка) и окно. */
function confirmClearPlan(){
  const step=EPConfirmRepeat.press(_clearPlanArmed,{now:Date.now(),maxMs:CLEAR_PLAN_CONFIRM_MS,
    subject:clearPlanSubject(),via:"confirm"});
  _clearPlanArmed=step.armed;
  /* «wait» — нажатие в тот же миг, когда кнопка появилась: промах по соседней команде из-за сдвига
     разметки, а не подтверждение. Вопрос остаётся на экране. */
  if(step.action==="wait")return;
  if(step.action!=="confirm"){
    showClearPlanConfirm(false);
    toast("Подложка сменилась — нажмите «Убрать план» ещё раз");
    return;
  }
  showClearPlanConfirm(false);
  clearPlan();
}

/* Сетка использует мировые координаты и тот же шаг, что привязка. */
function applyGridStyle(){
  const step=state.gridStep||EPConfig.gridDefault;
  const grid=EPViewportGrid.cover(view(),canvasScroll.clientWidth,canvasScroll.clientHeight,step);
  for(const [key,value] of Object.entries(grid))canvas.style.setProperty("--grid-"+key,value+"px");
}
/* Синхронизация переключателей панели с состоянием (при старте/восстановлении).
   Значения ставим программно — это не вызывает onchange, лишнего сохранения нет. */
function syncMarkupControls(){
  const o=$("orthoToggle"),s=$("snapGridToggle"),g=$("gridStepSelect");
  if(o)o.checked=state.orthoMode!==false;
  if(s)s.checked=state.snapGrid!==false;
  if(g)g.value=String(state.gridStep||EPConfig.gridDefault);
}
function cyclePlanVisibility(){
  const target=state.floors?.length?EPFloorSettings.settings(state):state;
  if(target!==state){
    if(!target.plan)return;
    target.visibility=PLAN_VIS_MODES[(PLAN_VIS_MODES.indexOf(target.visibility||"show")+1)%PLAN_VIS_MODES.length];
    floorUI.render();persistProject();return;
  }
  if(!state.planLoaded){toast("Сначала загрузите план");return}
  const i=PLAN_VIS_MODES.indexOf(state.planVisibility||"show");
  state.planVisibility=PLAN_VIS_MODES[(i+1)%PLAN_VIS_MODES.length];
  applyPlanVisibility();persistProject();
  toast(PLAN_VIS_LABEL[state.planVisibility]);
}

function projectSnapshot(){
  if(state.floors?.length)EPFloorGeometry.assign(state,state.floors);
  const img=$("planImage");
  /* Снимаем версию каталога при первом товаре проекта и дальше не заменяем её при автосохранениях.
     Ключи/значения упакованы EPProjectCatalog; снимок входит и в файл проекта. */
  if(((state.devices&&state.devices.length)||(state.posts&&state.posts.length))
    &&!state.catalogSnapshot&&Array.isArray(state.products)&&typeof EPProjectCatalog!=="undefined")
    state.catalogSnapshot=EPProjectCatalog.pack(state.products);
  return{name:"Проект электроснабжения",savedAt:new Date().toISOString(),
    catalogSnapshot:state.catalogSnapshot||undefined,
    devices:state.devices,posts:state.posts,rooms:state.rooms,walls:state.walls,autoWalls:state.autoWalls,
    floors:state.floors?.length?state.floors:undefined,
    roomLines:state.roomLines,planVisibility:state.planVisibility,
    /* угол поворота подложки (Б3, ч.1) — часть проекта: переживает автосейв/перезагрузку.
       Старый проект без поля откроется с 0 (restoreProject), поворот — чисто визуальный,
       координаты объектов он не трогает, смету не меняет. */
    planRotation:state.planRotation,
    planBox:state.planLoaded?state.planBox||undefined:undefined,
    /* угол поворота ВСЕГО плана и режим органов поворота (Б3, ч.2а) — часть проекта. worldAngle
       вращает лишь ВИД: координаты нарисованного не трогает (инвариант части 1 верен и для него),
       в КП план выйдет повёрнутым. Старый проект без полей → worldAngle 0, rotateTarget "image". */
    worldAngle:state.worldAngle,rotateTarget:state.rotateTarget,
    /* память полей исчезнувших комнат (В15) — часть проекта: без неё удалить стену, сохраниться и
       перезагрузиться значило бы навсегда потерять поля комнаты, которую ещё собирались вернуть */
    roomFieldMemory:state.roomFieldMemory,
    /* вид холста (смещение и масштаб) — чтобы вернуться туда, где работали.
       Старые проекты без view открываются с видом по умолчанию (см. restoreProject). */
    view:{panX:state.panX,panY:state.panY,scale:state.scale},
    /* режимы разметки — часть проекта: восстанавливаются вместе с ним */
    orthoMode:state.orthoMode,snapGrid:state.snapGrid,gridStep:state.gridStep,
    pxPerMeter:state.pxPerMeter,scaleSegment:state.scaleSegment,
    /* план кладём data-URL'ом — иначе после перезагрузки объекты повиснут над пустым холстом */
    plan:(state.planLoaded&&/^data:/.test(img.src||""))?img.src:null,
    planLabel:state.planLabel||"",
    /* реквизиты документа (проект/клиент/адрес/разработчик/дата/номер КП) — часть проекта */
    docHeader:EP_DATA.settings.docHeader||{},
    offerOptions:EPOfferOptions.normalize(EP_DATA.settings.offerOptions),
    /* вид поста в листе монтажника — отдельное поле проекта (не внутри offerOptions, см. Б2) */
    assemblyView:EPOfferOptions.assemblyView(EP_DATA.settings.assemblyView),
    /* галочки листа монтажника (К11-3в) — поле проекта, рядом с offerOptions. Пишем ТОЛЬКО если человек
       уже выбирал их в окне: нет поля → при загрузке migrate (лист байт-в-байт как сегодня), поэтому
       undefined JSON отбросит, а не запишет полный набор задним числом. */
    installSheetOptions:EP_DATA.settings.installSheetOptions?EPInstallSheetOptions.normalize(EP_DATA.settings.installSheetOptions):undefined,
    /* галка «рассчитать кратно упаковке» (К6) — свойство проекта, как assemblyView: отдельное
       поле снимка, переживает перезагрузку и файл проекта. По умолчанию снята (старый проект поля
       не несёт → восстановится в false). */
    packMultiple:!!EP_DATA.settings.packMultiple,
    /* условия сделки и валюта — часть проекта, а не глобальная настройка приложения */
    /* vatMode пишем ЧЕРЕЗ vatModeOf, а не сырым полем: у старого проекта (или свежего дефолта
       data.js) поля vatMode ещё нет, сырой пик дал бы undefined, JSON бы его выбросил — и в
       сохранении не осталось бы НИ vatMode, НИ vatEnabled, а следующее открытие откатило бы
       режим на дефолт (денежный дефект). Снапшот обязан записать эффективный режим единым
       источником, чтобы «открыть → сохранить → открыть» не меняло итог. */
    terms:(({workPercent,materialsPercent,discountPercent,vatPercent,rateSurchargePercent,lightingScheme,backlight,displayCurrency,eurRate,rateDate,rateSource})=>
      ({workPercent,materialsPercent,discountPercent,vatPercent,vatMode:EPEstimate.vatModeOf(EP_DATA.settings),rateSurchargePercent,lightingScheme,backlight,displayCurrency,eurRate,rateDate,rateSource}))(EP_DATA.settings)};
}
/* План может не влезть в LocalStorage (лимит ~5 МБ). Тогда сохраняем всё остальное,
   пометив, что чертёж придётся загрузить заново, — это лучше полной потери работы. */
// Предупреждение о незаписанных правках не зависит от видимости баннера.
let incompleteSave=false;
function setStorageStatus(mode,restored=false){
  incompleteSave=!restored&&(mode==="failed"||mode==="noplan"||mode==="conflict"||mode==="unavailable");
  if(typeof EPStorageHealth==="undefined"||!EPStorageHealth||typeof $!=="function")return;
  const node=$("storageStatus");
  if(!node)return;
  EPStorageHealth.render(node,mode,{
    esc,
    onDownload:()=>{const b=$("downloadProjectBtn");if(b)b.click();},
    onReload:()=>{if(typeof location!=="undefined"&&location.reload)location.reload();},
    onDownloadRaw:typeof ProjectStore!=="undefined"&&ProjectStore&&ProjectStore.recoveryRaw?()=>{
      const blob=new Blob([String(ProjectStore.recoveryRaw)],{type:"application/json"});
      const url=URL.createObjectURL(blob);
      const a=document.createElement("a");
      a.href=url;a.download="electroplan-recovery-"+new Date().toISOString().slice(0,10)+".damaged.json";
      document.body.appendChild(a);a.click();document.body.removeChild(a);
      setTimeout(()=>URL.revokeObjectURL(url),0);
    }:null,
    onResetCorrupt:()=>{
      if(typeof ProjectStore==="undefined"||!ProjectStore)return;
      const done=()=>{if(typeof location!=="undefined"&&location.reload)location.reload();};
      const p=ProjectStore.clear({replaceCorrupt:true,force:true});
      if(p&&typeof p.then==="function")p.then(done,done);else done();
    }
  });
}
if(typeof ProjectStore!=="undefined"&&ProjectStore){
  ProjectStore.validateSnapshot=p=>{
    if(typeof EPProjectValidate!=="undefined"&&EPProjectValidate){
      const v=EPProjectValidate.validateProject(p,{strictCatalog:false});
      if(!v.ok)throw new Error(v.error);
    }
  };
  ProjectStore.onWarning=(mode)=>{
    if(mode==="conflict"||mode==="corrupt"||mode==="unavailable"){
      _autosaveOn=false;
      setStorageStatus(mode);
    }
  };
}
function persistProject(){
  if(typeof _saveTimer!=="undefined"&&_saveTimer){clearTimeout(_saveTimer);_saveTimer=null;}
  const snap=projectSnapshot();
  captureHistory(snap);   /* прямые сохранения (перенос, правка поста, поворот, очистка) — тоже шаги */
  const mark=m=>{if(typeof setStorageStatus==="function")setStorageStatus(m);};
  try{
    const saved=ProjectStore.save(snap);
    if(saved?.then)return saved.then(ok=>{
      if(ok===false)return null;
      mark("ok");
      return "full";
    },()=>{
      mark("failed");
      toast("Не удалось сохранить в браузере. Скачайте проект в файл.");return null;
    });
    mark("ok");
    return "full";
  }
  catch(e){
    const isQuota=!!(e&&(e.name==="QuotaExceededError"||e.code===22||e.code===1014));
    if(!isQuota){
      console.error(e);
      mark("failed");
      toast("Не удалось сохранить в браузере. Скачайте проект в файл.");
      return null;
    }
    if(snap.floors?.length || (snap.catalogSnapshot && snap.plan)){
      mark("failed");
      toast("Не хватает места для сохранения проекта с чертежом и прайсом. Скачайте проект в файл.");
      return null;
    }
    try{
      ProjectStore.save(Object.assign({},snap,{plan:null,planTooBig:true}));
      mark("noplan");
      toast("Чертёж не поместился в память браузера — сохранены посты и комнаты. Скачайте проект в файл.");
      return "noplan";
    }
    catch(e2){
      console.error(e2);
      mark("failed");
      toast("Не удалось сохранить в браузере. Скачайте проект в файл.");
      return null;
    }
  }
}
/* var, а не let: init() вызывается выше по файлу, чем это объявление, и обращение
   к let-переменной из scheduleSave() падало бы в temporal dead zone, обрывая renderAll */
var _saveTimer=null,_autosaveOn=false;
/* автосохранение с задержкой: правки идут пачками (перетаскивание, правка вершин) */
function scheduleSave(){
  if(!_autosaveOn)return;
  /* ШАГ ИСТОРИИ ФИКСИРУЕМ СРАЗУ, А СОХРАНЕНИЕ В localStorage — ПО-ПРЕЖНЕМУ С ЗАДЕРЖКОЙ. Решение
     владельца: «каждый клик — отдельный шаг», и дебаунс автосохранения (700 мс) НЕ должен склеивать
     две быстрые правки в один шаг. Поэтому запись в стек идёт в момент изменения (здесь), а запись
     на диск остаётся отложенной. captureHistory дедуплицирует по плану — вызовы без правки плана
     (зум, выделение, клик по пустому) шага не создают. */
  captureHistory();
  clearTimeout(_saveTimer);
  _saveTimer=setTimeout(()=>{_saveTimer=null;persistProject()},EPConfig.autosaveDelay);   /* задержка — из EPConfig (было 700 мс) */
}
function flushPendingSave(){
  if(!_autosaveOn||_applyingSnapshot||!_saveTimer)return;
  clearTimeout(_saveTimer);
  _saveTimer=null;
  persistProject();
}
/* ---- Отмена/Возврат изменений плана (Б4, ч.А) ----
   Стек истории — чистый EPHistory (лимит, сброс «Вернуть», amend, ключ сравнения без производных
   полей). app.js только снимает снимки (projectSnapshot) и применяет их (applyPlanSnapshot). Замки:
   _applyingSnapshot — «идёт применение»: промежуточные рендеры/сейвы во время отката не должны стать
   новыми шагами и стереть «Вернуть» (R4); _historyAmend — автопересборка комнат из разметки дополняет
   текущий шаг, а не плодит новый; _histBusy — защита undo/redo от повторного входа при удержании.
   var — те же причины, что у _saveTimer: эти имена читаются из scheduleSave/persistProject, объявленных
   выше по тексту, чем первый вызов из init. */
var _history=EPHistory.create(EPConfig.historyLimit);
var _applyingSnapshot=false,_historyAmend=false,_histBusy=false,_gestureActive=false;
/* ИДЁТ НЕПРЕРЫВНЫЙ ЖЕСТ (Б4 п.3): перенос поста/элемента/подписи или перетаскивание вершины. Объект
   мутируется ПО ХОДУ движения, а шаг истории должен зафиксироваться ОДИН — на отпускании. Пока флаг
   поднят, captureHistory не пишет шаг: это глушит и отложенный от предыдущего действия автосейв
   (дебаунс 700 мс), если он сработает посреди жеста и зафиксировал бы промежуточное положение.
   Фиксацию делает завершающий scheduleSave самого жеста (finishDrag / up), уже при снятом флаге. */
function beginGesture(){_gestureActive=true}
function endGesture(){_gestureActive=false}
/* ПОТОК ВВОДА В ОДНО ПОЛЕ — ОДИН ШАГ (решение владельца 06.10). oninput-поля, пишущие план (высота
   элемента и т.п.), зовут это вместо scheduleSave: первая правка открывает шаг (push), последующие
   символы его дополняют (amend), пока фокус в том же поле; смена поля или потеря фокуса (endFieldEdit)
   закрывает поток, и следующая правка снова будет отдельным шагом. */
var _fieldEditEl=null;
function fieldInputSave(el){
  _historyAmend=(_fieldEditEl===el);
  _fieldEditEl=el;
  try{scheduleSave()}finally{_historyAmend=false}
}
function endFieldEdit(){_fieldEditEl=null}
/* Зафиксировать шаг. snap необязателен — persistProject передаёт уже построенный, scheduleSave строит
   свой. Во время применения снимка (R4), идущего жеста (п.3) и до включения автосейва шага не пишем.
   Дедупликация по плану — внутри EPHistory.push (одинаковый план → не шаг). */
function captureHistory(snap){
  if(_applyingSnapshot)return;
  if(_gestureActive)return;   /* п.3: шаг фиксируется на отпускании, не в движении */
  if(!_autosaveOn)return;
  /* Ожидающая автопересборка комнат — следствие ПРЕДЫДУЩЕГО клика по разметке. Если текущий шаг сам
     является правкой линий (_roomsJustScheduled), пересборку НЕ трогаем — её дополнит таймер, когда
     рисование остановится (иначе она вписалась бы в соседний шаг, см. _roomsJustScheduled). Для любого
     другого действия выполняем пересборку СЕЙЧАС, ДО фиксации этого шага, чтобы она дополнила шаг-
     источник (клик по линии), а не текущее действие — иначе Ctrl+Z снял бы и его, и комнату (Б4 п.1).
     Под amend не флашим: мы и так внутри пересборки (flushPendingRoomBuild ставит _historyAmend). */
  if(!_historyAmend){
    if(_roomsJustScheduled)_roomsJustScheduled=false;
    else flushPendingRoomBuild();
  }
  const s=snap||projectSnapshot();
  if(_historyAmend)_history.amend(s);else _history.push(s);
  syncHistoryUi();
}
/* Доступность кнопок «Отменить»/«Вернуть» — одно место (§7.1), зовётся после каждого изменения стека. */
function syncHistoryUi(){
  const u=$("undoBtn"),r=$("redoBtn");
  if(u)u.disabled=!_history.canUndo();
  if(r)r.disabled=!_history.canRedo();
}
/* ПОДЛОЖКА В ОТКАТЕ/ВОЗВРАТЕ (Б4, ч.Б). ОДНО правило «та же ли подложка, что сейчас»: дешёвый отпечаток
   EPHistory.planFp (data-URL в десятки МБ целиком не сравниваем). НЕ изменилась → не трогаем ни img.src
   (лишняя перезагрузка растра и мигание), ни видимость (её переключение отдельным шагом не является —
   решение владельца). Изменилась → bumpPlanToken (гасит идущие распознавания, § planToken), подпись и
   видимость берём ИЗ шага: видимость восстанавливается ТОЛЬКО здесь, при смене подложки, поэтому откат
   «Убрать план» возвращает ту видимость, что была до удаления, а обычное переключение B не откатывается.
   Растр грузим/снимаем, НЕ блокируя откат: состояние применяется синхронно, а стартовавшую загрузку
   обезвреживает planToken — быстрый повторный откат/очистка сменят токен, и устаревший onload сам себя
   отменит (так undo не замирает на декодировании многомегабайтной картинки, и повторный Ctrl+Z
   безопасен). applyPlanRotation для нового растра зовём в onload: вписывающий угол считается от
   naturalWidth, доступного лишь ПОСЛЕ загрузки (как в restoreProject). */
function applyPlanUnderlay(plan){
  const img=$("planImage");if(!img)return;
  const targetSrc=plan.plan||null;
  const curSrc=(state.planLoaded&&/^data:/.test(img.src||""))?img.src:null;
  /* ПОДПИСЬ И ВИДИМОСТЬ — ЧАСТЬ ШАГА ПЛАНА: применяем ВСЕГДА, даже если растр совпал (тот же файл,
     загруженный повторно под другим именем, — «plan.png» и «plan (1).png»). Иначе подпись не
     откатилась бы, а отложенный автосейв через 700 мс увидел бы другой planLabel и стёр «Вернуть»
     (Б4 п.4). planVisibility тоже отсюда — её откат («Убрать план» → undo) живёт только здесь. */
  state.planLabel=plan.planLabel||"";
  state.planVisibility=plan.planVisibility||"show";
  state.planBox=targetSrc?EPPlanUnderlay.resolve(plan.planBox,canvas.clientWidth,canvas.clientHeight):null;
  if(EPHistory.planFp(targetSrc)===EPHistory.planFp(curSrc)){
    updatePlanUi();applyPlanVisibility();
    if(state.detections)renderAnnotations();
    return;
  }
  if(state.detections)clearAnnotations();
  bumpPlanToken();
  if(targetSrc){
    state.planLoaded=true;
    const token=state.planToken;
    img.onload=()=>{
      img.onload=null;img.onerror=null;
      if(state.planToken===token){applyPlanRotation();updatePlanUi()}
    };
    img.onerror=()=>{img.onload=null;img.onerror=null};
    img.src=targetSrc;
  }else{
    img.removeAttribute("src");   /* как clearPlan: пустая "" ушла бы лишним запросом на URL страницы */
    state.planLoaded=false;
  }
  updatePlanUi();applyPlanVisibility();
}
/* Применить снимок плана (откат/возврат). Пишем ТОЛЬКО поля плана (EPHistory.planOf); настройки и вид не
   трогаем — они не отменяются; подложку-чертёж восстанавливает applyPlanUnderlay (выше). worldAngle —
   через setWorldAngle (прямая запись оставила бы pan под старым углом и увела лист за край окна, см.
   §«Очистить холст»). Эфемерное состояние холста сбрасываем (R7): незаконченные стена/разметка/масштаб,
   режим размещения, маркер двойного клика. mountedRoomId гасим ДО перерисовки (R1): иначе
   renderProperties→flushRoomDraft прочитал бы старое имя комнаты из полей и записал бы его обратно,
   откатив откат. Всё под замком _applyingSnapshot, чтобы ни один промежуточный сейв не стал новым шагом;
   один persistProject в конце пишет результат на диск. */
function applyPlanSnapshot(snap){
  _applyingSnapshot=true;
  try{
    const plan=EPHistory.planOf(snap);
    state.devices=plan.devices;state.posts=plan.posts;state.rooms=plan.rooms;
    state.walls=plan.walls;state.autoWalls=plan.autoWalls;state.roomLines=plan.roomLines;
    state.floors=plan.floors||[];
    state.roomFieldMemory=plan.roomFieldMemory;
    state.pxPerMeter=plan.pxPerMeter;state.scaleSegment=plan.scaleSegment;
    state.planRotation=EPPlanRotate.normalizeAngle(plan.planRotation)||0;
    /* R7: эфемерное состояние холста — не часть снимка, но осталось бы висеть после отката */
    state.selected=null;state.pending=null;state.wallPoints=[];state.scalePoints=[];
    canvas.classList.remove("placing");
    finishRoomLineChain();            /* незаконченная цепочка разметки (roomLinePoints/ids/hover) */
    _lastIconPlacement=null;_placeOnPostIcon=null;
    mountedRoomId=null;               /* R1: flushRoomDraft не должен вернуть старое имя комнаты */
    setWorldAngle(plan.worldAngle);   /* угол мира — только так (подбирает pan, лист остаётся на экране) */
    applyPlanUnderlay(plan);          /* подложка: восстановить/снять растр и видимость при смене чертежа */
    floorUI.render();
    renderAll();renderProperties();renderSummary();updateScaleUi();applyPlanRotation();renderScaleRuler();
    persistProject();                 /* один сейв на диск; шаг не пишем — замок ещё держит */
  }finally{_applyingSnapshot=false}
  syncHistoryUi();
}
/* Перед откатом/возвратом: если ждёт отложенная автопересборка комнат из разметки — выполнить её СЕЙЧАС
   (дополнив текущий шаг), иначе таймер сработает уже ПОСЛЕ отката, на откаченных линиях, и сотрёт
   «Вернуть» (R). */
function flushPendingRoomBuild(){
  if(!_roomsTimer)return;
  /* ОБНУЛЯЕМ таймер ДО пересборки: buildRoomsFromLines сам идёт через renderAll/persistProject →
     captureHistory, и без обнуления вложенный вызов снова счёл бы пересборку ждущей (Б4 п.2). Флаг
     «шаг-линия» тоже снимаем — пересборка уже выполняется, откладывать нечего. */
  clearTimeout(_roomsTimer);_roomsTimer=null;_roomsJustScheduled=false;
  /* Пересборку (меняет ТОЛЬКО комнаты) проводим под замком применения, чтобы её внутренние
     renderAll/persistProject не записали собственный шаг. Затем дополняем шаг-источник amendRooms —
     ТОЛЬКО полями комнат: flush мог настать уже после того, как следующее действие вошло в состояние
     (пост поставлен <600 мс, s4), и полный снимок втянул бы пост в шаг-линию (Б4 п.1). */
  _applyingSnapshot=true;
  const floorId=state.pendingRoomFloor;state.pendingRoomFloor=null;
  try{buildRoomsFromLines({silent:true,floorId})}finally{_applyingSnapshot=false}
  _history.amendRooms(projectSnapshot());
  syncHistoryUi();
}
function undoPlan(){
  if(_histBusy)return;              /* повторный вход при удержании Ctrl+Z */
  flushPendingRoomBuild();
  if(!_history.canUndo()){syncHistoryUi();return}
  _histBusy=true;
  try{applyPlanSnapshot(_history.undo())}finally{_histBusy=false}
  notices.prune();                 /* отменённая вставка: её сообщения уходят сами — постов на плане уже нет (Б9/2б) */
  syncHistoryUi();
}
function redoPlan(){
  if(_histBusy)return;
  flushPendingRoomBuild();
  if(!_history.canRedo()){syncHistoryUi();return}
  _histBusy=true;
  try{applyPlanSnapshot(_history.redo())}finally{_histBusy=false}
  syncHistoryUi();
}
function saveProject(){
  const r=persistProject();
  if(r?.then){r.then(result=>{if(result)toast("Проект сохранён в браузере")});return}
  if(r==="full")toast("Проект сохранён в браузере");
  else if(r)toast("Проект сохранён, но план не поместился — загрузите его заново после перезагрузки");
}
/* МИГРАЦИЯ ОСИРОТЕВШИХ ГРУПП СВЕТА при открытии проекта. Правило одно и то же на всё
   приложение — EPBuilderSlots.fromPost (там же под тестом): группа остаётся только на клавише,
   с известного каталогу НЕ-места управления снимается, а с товара, которого в каталоге НЕТ, не
   снимается никогда (потерянная клавиша — честный пробел, а не мусор).
   Зачем на ЗАГРУЗКЕ, а не только в конструкторе: чинить фантомные места «когда человек случайно
   откроет этот пост» значит не чинить вовсе — в проекте их десятки, и оживают они все разом,
   при первой перезаливке прайса. Расчёт от миграции не меняется ни на копейку: группу на
   известной каталогу не-клавише EPLightingPlan.collect и сегодня не считает местом — меняются
   только сохранённые данные, которые завтра стали бы местом. Возвращает число вычищенных
   позиций (для отладки; молчаливая правка данных всё равно должна быть видна в консоли). */
function dropOrphanKeyGroups(posts){
  let cleaned=0;
  (Array.isArray(posts)?posts:[]).forEach(po=>{
    if(!po||!Array.isArray(po.keyGroups)||!po.keyGroups.some(g=>String(g??"").trim()!==""))return;
    const next=EPBuilderSlots.toPost(EPBuilderSlots.fromPost(po,keySlotKind)).keyGroups;
    next.forEach((g,i)=>{if(g!==String(po.keyGroups[i]??""))cleaned++});
    po.keyGroups=next;
  });
  if(cleaned)console.info(`Миграция: снято групп света с позиций, где стоит не клавиша — ${cleaned}`);
  return cleaned;
}
async function restoreProject(){
  let p=null;
  try{p=await ProjectStore.load()}catch(e){throw new Error("Не удалось прочитать сохранённый проект. Перезагрузите страницу перед продолжением.",{cause:e})}
  if(!p)return null;
  /* Для проекта с сохранённой версией ВСЕ расчёты и автоподбор читают тот же каталог.
     Старые проекты без версии получают текущий каталог и закрепят его при следующем сохранении. */
  state.catalogSnapshot=null;
  if(typeof EPExternalMedia!=="undefined"&&EPExternalMedia&&typeof EPExternalMedia.reset==="function")EPExternalMedia.reset();
  state.products=state.baseProducts&&state.baseProducts.length?state.baseProducts:state.products;
  if(p.catalogSnapshot){
    try{
      if(typeof EPProjectCatalog==="undefined")throw new Error("Модуль каталога недоступен");
      state.products=EPProjectCatalog.unpack(p.catalogSnapshot);
      state.catalogSnapshot=p.catalogSnapshot;
    }catch(e){
      /* Не подменяем повреждённую историческую версию текущими ценами молча. */
      state.products=[];state.catalogSnapshot=p.catalogSnapshot;
      console.error("Не удалось восстановить версию каталога проекта",e);
      if(typeof toast==="function")toast("Версия каталога проекта повреждена — цены не восстановлены");
    }
  }
  state.devices=p.devices||[];state.posts=p.posts||[];state.rooms=p.rooms||[];
  relabelContourRooms(state.rooms);   /* В10: у старых проектов подпись Г/П-комнаты могла лежать вне контура — вернуть внутрь */
  /* миграция старых проектов: они сохранялись без номеров постов — проставляем
     недостающие по порядку массива (существующие номера не трогаем), чтобы номер был
     стабильным идентификатором и на плане, и в документах */
  EPPosts.ensurePostNumbers(state.posts);
  dropOrphanKeyGroups(state.posts);
  /* К4б: настройку «тип стены проекта» из панели убрали — стена теперь только у поста. Чтобы
     старый проект при открытии не пересчитал цену (пост без своей стены раньше читал стену
     проекта, теперь общий дефолт — «бетон»), проставляем каждому такому посту ту стену, по
     которой он считался: тип стены проекта из снимка (terms.wallType; нет/мусор → solid).
     Идемпотентно — посты со своей стеной не трогаются (EPPosts.applyProjectWallToPosts). */
  EPPosts.applyProjectWallToPosts(state.posts,p.terms&&p.terms.wallType);
  state.walls=p.walls||[];state.autoWalls=p.autoWalls||[];
  /* старые проекты без разметки и без флага видимости открываются штатно:
     roomLines → [], planVisibility → "show" (обратная совместимость) */
  if(state.floors?.length)floorUI.reset();
  state.floors=p.floors?.length?EPFloors.restore(p.floors):[];
  state.roomLines=p.roomLines||[];
  if(state.roomLines.length)state.roomLines=EPRoomLineRepair.repair(state.rooms,state.roomLines);
  state.planVisibility=p.planVisibility||"show";
  /* угол поворота подложки (Б3, ч.1): старый проект поля не несёт → normalizeAngle(undefined)=null
     → 0 (подложка без поворота). Битое значение из ручной правки тоже свернётся к 0. */
  state.planRotation=EPPlanRotate.normalizeAngle(p.planRotation)||0;
  /* угол и режим поворота ВСЕГО плана (Б3, ч.2а): старый проект полей не несёт → worldAngle 0
     (normalizeAngle(undefined)=null→0), режим "image" (поведение части 1). Битое значение угла
     из ручной правки снимка тоже свернётся к 0. */
  state.worldAngle=EPPlanRotate.normalizeAngle(p.worldAngle)||0;
  state.rotateTarget=p.rotateTarget==="world"?"world":"image";
  /* память полей исчезнувших комнат (В15): старый проект её не несёт — открывается пустой */
  state.roomFieldMemory=Array.isArray(p.roomFieldMemory)&&p.roomFieldMemory.length
    ? EPRoomCarry.cleanMemory(p.roomFieldMemory) : [];
  /* режимы разметки с фолбэками: старый проект без этих полей открывается как
     ортогонально=вкл, привязка=вкл, шаг=умолчание (10 px). !==false даёт true для
     undefined; шаг валидируем по списку — чужое значение откатываем на дефолт. */
  state.orthoMode=p.orthoMode!==false;
  state.snapGrid=p.snapGrid!==false;
  state.gridStep=EPConfig.gridSteps.includes(p.gridStep)?p.gridStep:EPConfig.gridDefault;
  state.pxPerMeter=p.pxPerMeter??null;state.scaleSegment=p.scaleSegment||null;
  /* вид: восстанавливаем смещение и масштаб; старый проект без view — 100% и начало
     координат. Масштаб зажимаем в допустимые границы (чужое/битое значение не должно
     вывести холст за пределы разумного). */
  const v=p.view;
  if(v&&Number.isFinite(v.scale)&&v.scale>0){
    state.scale=EPViewport.clampScale(v.scale,EPConfig.viewMinScale,EPConfig.viewMaxScale);
    state.panX=Number.isFinite(v.panX)?v.panX:0;state.panY=Number.isFinite(v.panY)?v.panY:0;
  }else{state.scale=1;state.panX=0;state.panY=0}
  state.planLabel=p.planLabel||"";
  {
    const safeTerms=typeof projectDefaults!=="undefined"
      ?EPAmountLimits.restoreTerms(projectDefaults,p.terms)
      :Object.fromEntries(Object.entries(p.terms||{}).filter(([,v])=>v!=null&&v!==""));
    Object.assign(EP_DATA.settings,safeTerms);
    /* У старых проектов отсутствующая надбавка всегда равна нулю. */
    if(p.terms?.rateSurchargePercent==null)EP_DATA.settings.rateSurchargePercent=0;
    $("workInput").value=EP_DATA.settings.workPercent??18;
    $("materialsInput").value=EP_DATA.settings.materialsPercent??7;
    $("discountInput").value=EP_DATA.settings.discountPercent??0;
    $("vatInput").value=EP_DATA.settings.vatPercent??20;
    $("surchargeInput").value=EP_DATA.settings.rateSurchargePercent??0;
    /* Режим НДС восстанавливаем через EPEstimate.vatModeOf — ОДНО правило чтения настроек,
       оно же мигрирует старый проект (галочка vatEnabled → режим), см. §7.1 п.4. Поле «НДС, %»
       гасим на «Не учитывать», как и в applyTerms, — та же защита от противоречия на экране.
       ⚠️ МИГРИРОВАННЫЙ РЕЖИМ ОСЕДАЕТ В settings, а не только в селекторе: иначе следующее
       автосохранение (projectSnapshot) не нашло бы vatMode, потеряло бы его, и при повторном
       открытии проект откатился бы на дефолт data.js — старый КП с «не учитывать» задним числом
       дорожал бы на НДС. Пишем эффективный режим один раз, единым источником (vatModeOf). */
    const vatMode=EPEstimate.vatModeOf(EP_DATA.settings);
    EP_DATA.settings.vatMode=vatMode;
    $("vatMode").value=vatMode;
    $("vatInput").disabled=vatMode==="none";
    $("currencySelect").value=EP_DATA.settings.displayCurrency||"EUR";
    renderLightingSchemeSelect();
    renderProjectBacklight();
  }
  /* реквизиты документа: старый проект без них открывается с пустыми полями и датой
     «сегодня» (fillDocHeaderInputs подставит) — обратная совместимость */
  EP_DATA.settings.docHeader=p.docHeader||{};
  fillDocHeaderInputs();
  EP_DATA.settings.offerOptions=EPOfferOptions.normalize(p.offerOptions);
  /* Вид поста — отдельное поле проекта. Миграция: снимки, сохранённые ранним черновиком Б2, держали
     его ВНУТРИ offerOptions (p.offerOptions.assemblyView) — читаем оттуда, если своего поля ещё нет.
     Старый проект без обоих полей открывается со взрыв-схемой (assemblyView сведёт undefined к ней). */
  EP_DATA.settings.assemblyView=EPOfferOptions.assemblyView(
    p.assemblyView!==undefined?p.assemblyView:(p.offerOptions&&p.offerOptions.assemblyView));
  /* Галочки листа монтажника (К11-3в): поле несёт только проект, где их уже выбирали. Старый проект без
     поля → undefined, и installSheetOptions() сам отдаст migrate (лист как сегодня) — задним числом ничего
     не навязываем, печать остаётся байт-в-байт. */
  EP_DATA.settings.installSheetOptions=p.installSheetOptions?EPInstallSheetOptions.normalize(p.installSheetOptions):undefined;
  /* Галка «кратно упаковке» (К6): старый проект поля не несёт → false (не округляем задним числом).
     Отражаем в самой галке, чтобы экран не разошёлся с проектом. */
  EP_DATA.settings.packMultiple=!!p.packMultiple;
  syncPackMultiple();
  syncOfferOptions();
  const wasLoaded=state.planLoaded;
  state.planLoaded=false;state.planBox=null;
  if(p.plan&&typeof p.plan==="string"&&p.plan.trim().toLowerCase().startsWith("data:image/")){
    let planSrc=p.plan.trim();
    if(planSrc.toLowerCase().startsWith("data:image/svg+xml")&&typeof EPExternalMedia!=="undefined"&&EPExternalMedia&&typeof EPExternalMedia.sanitizeSvgDataUrl==="function"){
      try{planSrc=EPExternalMedia.sanitizeSvgDataUrl(planSrc);}catch{planSrc="";}
    }
    if(planSrc){
      await new Promise(done=>{
        const img=$("planImage");
        img.onload=()=>{img.onload=null;img.onerror=null;done()};
        img.onerror=()=>{img.onload=null;img.onerror=null;done()};
        img.src=planSrc;
      });
    }
    if($("planImage").naturalWidth){
      state.planLoaded=true;
      state.planBox=EPPlanUnderlay.resolve(p.planBox,canvas.clientWidth,canvas.clientHeight);
    }
    updatePlanUi();
  }else if(wasLoaded){
    $("planImage").removeAttribute("src");
    clearAnnotations();
    updatePlanUi();
  }
  if(state.planLoaded||state.devices.length||state.posts.length||state.rooms.length||state.walls.length)markCanvasUsed();
  if(typeof setStorageStatus==="function")setStorageStatus(p.planTooBig?"noplan":"ok",true);
  return p;
}
/* Реквизиты документа (PLAN 5): поля панели «Реквизиты КП». Хранятся в проекте
   (settings.docHeader, см. projectSnapshot/restoreProject). Возвращаем готовый к печати
   вид: дата форматируется ГГГГ-ММ-ДД → ДД.ММ.ГГГГ, пустая дата → сегодня. Пустые поля
   отдаём как есть — offerPdf/installSheet сами их не печатают. */
/* Б6: адрес объекта — структурированные поля (улица/дом/квартира/этаж); печатная строка address
   собирается из них одним правилом в docHeader() ниже. Старого единого docAddress/address больше
   нет: старые проекты перекладывает миграция EPDocRequisites.migrateDocHeader (address→addrStreet). */
const DOC_FIELDS={docProject:"project",docAddrStreet:"addrStreet",docAddrHouse:"addrHouse",docAddrFlat:"addrFlat",docAddrFloor:"addrFloor",docDeveloper:"developer",docDate:"date",docNumber:"number"};
function docHeader(){
  const d=EP_DATA.settings.docHeader||{};
  const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(d.date||"");
  /* «Мои реквизиты» — бланк человека (EPPrefs, ключ "myRequisites"). Читаем ЛИТЕРАЛОМ, а не через
     const/helper: docHeader исполняется в vm-стенде offerNumberWiring.test.js, куда top-level
     const и соседние функции не попадают (туда проброшен лишь EPPrefs). Тот же ключ — в панельных
     fill/apply ниже. «Реквизиты заказчика» — в проекте (d.customer), форма {values, show}. */
  const my=EPPrefs.get("myRequisites",{})||{};
  const cust=d.customer||{};
  /* Адрес объекта (Б6, хвост) — ОДНА собранная строка для печати: «ул. X, д. Y, кв. Z, этаж N»,
     пустые части пропускаются, а префикс рода не дублируется, если человек его уже написал (старый
     проект несёт весь адрес в addrStreet). Правило живёт ОДНО, в EPDocRequisites (§7.1); документы
     (КП/лист монтажника/экспликация) печатают address как раньше. EPDocRequisites проброшен в
     vm-стенд offerNumberWiring так же, как EPPrefs — docHeader туда соседние функции не видит. */
  const address=EPDocRequisites.addressLine(d);
  return {
    project:d.project||"",address,
    developer:d.developer||"",number:d.number||"",
    date:m?`${m[3]}.${m[2]}.${m[1]}`:(d.date||new Date().toLocaleDateString("ru-RU")),
    /* галочка «показывать Разработчика в шапке КП»: по умолчанию включена (undefined → true).
       Правило «печатать ли» живёт в offerPdf (developerShow!==false); здесь только сырое значение. */
    developerShow:d.developerShow!==false,
    my:{values:my.values||{},show:my.show||{}},
    customer:{values:cust.values||{},show:cust.show||{}}
  };
}
function applyDocHeader(){
  const dh=EP_DATA.settings.docHeader=EP_DATA.settings.docHeader||{};
  Object.entries(DOC_FIELDS).forEach(([id,key])=>{dh[key]=$(id).value});
  topbar.syncProjectName();   /* правка «Проект»/«Номер» видна в строке шапки сразу (один источник, §7.1) */
  rightPanel.syncKpNumber();  /* «КП № …» в нижнем блоке «Итого» — тот же источник docHeader (§7.1) */
  scheduleSave();
}
function fillDocHeaderInputs(){
  /* A5-миграция: старый проект нёс ФИО заказчика в поле «Клиент» (docHeader.client) — переносим в
     customer.fio, чтобы данные не потерялись и строка «Клиент» не осталась в шапке КП. Б6-миграция
     там же: старый единый «Адрес объекта» (address) перекладывается в addrStreet. Делаем здесь
     (а не в restoreProject): функция зовётся на ОБОИХ путях загрузки (init и restoreProject), а её
     vm-стенды restoreProject стабят — так EPDocRequisites не требуется им в контекст. Снимок проекта
     берёт settings.docHeader уже перенесённым. Идемпотентна. */
  EP_DATA.settings.docHeader=EPDocRequisites.migrateDocHeader(EP_DATA.settings.docHeader);
  const d=EP_DATA.settings.docHeader||{};
  $("docProject").value=d.project||"";
  /* Б6: четыре структурированных поля адреса вместо одного (DOC_FIELDS) */
  $("docAddrStreet").value=d.addrStreet||"";$("docAddrHouse").value=d.addrHouse||"";
  $("docAddrFlat").value=d.addrFlat||"";$("docAddrFloor").value=d.addrFloor||"";
  $("docDeveloper").value=d.developer||"";
  $("docNumber").value=d.number||"";
  /* дата по умолчанию — сегодня (ISO для input[type=date]); значение можно изменить */
  $("docDate").value=d.date||new Date().toISOString().slice(0,10);
  fillRequisitesInputs();   /* галочка «Разработчик» и оба блока реквизитов */
  /* Этот путь — загрузка (init), восстановление (restoreProject) и открытие из файла (loadProjectIntoUi):
     все они зовут fillDocHeaderInputs и МЕНЯЮТ project/number БЕЗ события input, поэтому строку шапки
     перечитываем здесь тем же единственным syncProjectName (§7.1). */
  topbar.syncProjectName();
  rightPanel.syncKpNumber();  /* и «КП № …» в нижнем блоке «Итого» — из того же docHeader (§7.1) */
}

/* Панель «Реквизиты КП», блоки «Мои реквизиты» (бланк человека, EPPrefs) и «Реквизиты заказчика»
   (свои у проекта). Поля и правило «обязательное/необязательное» берём из EPDocRequisites — ОДИН
   источник с печатью КП (§7.1), чтобы список полей и галочек не разошёлся с документом. Обязательные
   поля (ФИО, контакты) — галочка disabled checked: включена всегда, снять нельзя (решение владельца
   п.3). В HTML попадают только статичные подписи и ключи полей (экранируем их), значения идут в
   поля через .value, не через innerHTML. */
function requisiteBlockHtml(block,fields){
  return fields.map(f=>
    `<label class="doc-req-field"><span>${esc(f.label)}</span>`
    +`<input type="text" autocomplete="off" data-req-block="${esc(block)}" data-req-key="${esc(f.key)}"></label>`
    +`<label class="doc-req-check"><input type="checkbox" data-req-block="${esc(block)}" data-req-check="${esc(f.key)}"`
    +`${f.required?" disabled checked":""}>показывать в КП</label>`
  ).join("");
}
function renderRequisitesInputs(){
  $("myRequisites").innerHTML=requisiteBlockHtml("my",EPDocRequisites.MY_FIELDS);
  $("customerRequisites").innerHTML=requisiteBlockHtml("customer",EPDocRequisites.CUSTOMER_FIELDS);
}
function reqInput(block,key){return document.querySelector(`[data-req-block="${block}"][data-req-key="${key}"]`)}
function reqCheck(block,key){return document.querySelector(`[data-req-block="${block}"][data-req-check="${key}"]`)}
function fillReqBlock(block,fields,src){
  fields.forEach(f=>{
    const inp=reqInput(block,f.key),chk=reqCheck(block,f.key);
    if(inp)inp.value=(src.values||{})[f.key]||"";
    /* обязательные галочки оставляем disabled checked как в разметке; меняем только необязательные */
    if(chk&&!f.required)chk.checked=EPDocRequisites.isChecked(f,src.show);
  });
}
function fillRequisitesInputs(){
  const d=EP_DATA.settings.docHeader||{};
  $("docDeveloperShow").checked=d.developerShow!==false;
  const my=EPPrefs.get("myRequisites",{})||{};
  fillReqBlock("my",EPDocRequisites.MY_FIELDS,{values:my.values||{},show:my.show||{}});
  fillReqBlock("customer",EPDocRequisites.CUSTOMER_FIELDS,d.customer||{});
}
/* Чтение блока из полей: обязательные в show НЕ пишем — их печать от галочки не зависит, лишний
   ключ только засорял бы снимок/бланк. */
function readReqBlock(block,fields){
  const values={},show={};
  fields.forEach(f=>{
    const inp=reqInput(block,f.key),chk=reqCheck(block,f.key);
    if(inp)values[f.key]=inp.value;
    if(chk&&!f.required)show[f.key]=chk.checked;
  });
  return {values,show};
}
/* «Мои реквизиты» — в EPPrefs (бланк человека, общий на все проекты). Литерал "myRequisites" — тот
   же ключ, что в docHeader(); см. комментарий там о vm-стенде. */
function applyMyRequisites(){EPPrefs.set("myRequisites",readReqBlock("my",EPDocRequisites.MY_FIELDS))}
/* «Реквизиты заказчика» — в проект (settings.docHeader.customer). */
function applyCustomerRequisites(){
  const dh=EP_DATA.settings.docHeader=EP_DATA.settings.docHeader||{};
  dh.customer=readReqBlock("customer",EPDocRequisites.CUSTOMER_FIELDS);
  scheduleSave();
}
function applyDeveloperShow(){
  const dh=EP_DATA.settings.docHeader=EP_DATA.settings.docHeader||{};
  dh.developerShow=$("docDeveloperShow").checked;
  scheduleSave();
}

/* Картинки бланка компании — БЛАНК ЧЕЛОВЕКА, а не свойство проекта: загрузил один раз — стоят во
   ВСЕХ его проектах (та же доктрина, что у offerPresets/frameFacingView). Поэтому в EPPrefs
   (ep_prefs), а не в снимке проекта. Храним data-URL: документы открываются через window.open,
   внешние пути туда не доедут. Логотип идёт в шапку КП и листа монтажника; подпись и печать — в
   конец КП (в лист монтажника не идут: не коммерческий документ). Разметку <img> и проверку файла
   держит чистый EPDocImages — здесь только DOM-часть (выбор/чтение/ужатие/предпросмотр).
   Всё три картинки грузятся-показываются ОДНОЙ функцией с параметром kind (§7.1): выбор, проверка
   файла, чтение, ужатие и запись — в одном месте, а не три копии. Различия картинок (ключ EPPrefs,
   слово в сообщениях, узлы предпросмотра) — данными в DOC_IMAGES. */
const DOC_IMAGES={
  logo:{pref:"companyLogo",subject:"логотипа",alt:"Логотип компании",preview:"docLogoPreview",remove:"docLogoRemove",
        saved:"Логотип сохранён — он будет в шапке КП и листа монтажника во всех ваших проектах"},
  signature:{pref:"companySignature",subject:"подписи",alt:"Подпись",preview:"docSignaturePreview",remove:"docSignatureRemove",
        saved:"Подпись сохранена — она будет в конце ваших коммерческих предложений"},
  stamp:{pref:"companyStamp",subject:"печати",alt:"Печать",preview:"docStampPreview",remove:"docStampRemove",
        saved:"Печать сохранена — она будет в конце ваших коммерческих предложений"}
};
/* Растровая высота/ширина картинки при ужатии. Держим ВЫШЕ экранной (max-height в EPDocImages.imgHtml)
   с запасом: печать плотнее экрана, и без запаса картинка в PDF выходила бы мыльной. Шире DOC_IMAGE_MAX_W
   не растим — вес data-URL зря вырастет. Общие на все три картинки: печатная плотность у них одна. */
const DOC_IMAGE_PRINT_H=160,DOC_IMAGE_MAX_W=480;
function docImage(kind){const v=EPPrefs.get(DOC_IMAGES[kind].pref,"");return typeof v==="string"?v:"";}
function companyLogo(){return docImage("logo");}
function companySignature(){return docImage("signature");}
function companyStamp(){return docImage("stamp");}
function loadDocImage(file,kind){
  const cfg=DOC_IMAGES[kind];
  /* Рисуем картинку в canvas и ужимаем под печать → PNG (у логотипов/подписей обычно прозрачный фон).
     Размер считает общий чистый EPDocImages.fitSize (пропорции, без растяжения, SVG 0×0 → целевой
     бокс) — в оркестраторе остаётся только вызов (§7.1). */
  const toPng=dataUrl=>{
    const img=new Image();
    img.onerror=()=>toast("Не удалось разобрать картинку: "+cfg.subject);
    img.onload=()=>{
      const {width:w,height:h}=EPDocImages.fitSize(img.naturalWidth||img.width||0,img.naturalHeight||img.height||0,DOC_IMAGE_MAX_W,DOC_IMAGE_PRINT_H);
      const canvas=document.createElement("canvas");canvas.width=w;canvas.height=h;
      canvas.getContext("2d").drawImage(img,0,0,w,h);
      EPPrefs.set(cfg.pref,canvas.toDataURL("image/png"));
      renderDocImage(kind);
      toast(cfg.saved);
    };
    img.src=dataUrl;
  };
  /* Формат — по СОДЕРЖИМОМУ файла, ТЕМ ЖЕ правилом, что у плана (§7.1): читаем заголовок и решаем через
     EPDocImages (detect по сигнатуре). Иначе бланк судил по имени/типу и отвергал HEIC с именем .jpg,
     JPEG с именем .heic, JPEG без расширения — а план их брал. Не годен → словами, молча не сохраняем
     (п.3). HEIC перегоняем в JPEG тем же ОДНИМ местом, что и план (EPHeicImport); остальное читаем как
     есть, починив MIME (у .jfif file.type пуст — иначе Image не декодирует data-URL). */
  EPDocImages.readHeader(file).then(bytes=>{
    const check=EPDocImages.validateSource(file,cfg.subject,EPImageFormats,bytes);
    if(!check.ok){toast(check.reason);return;}
    if(check.mime==="image/heic"){EPHeicImport.toJpegDataUrl(file).then(toPng).catch(()=>toast("Не удалось открыть HEIC: "+cfg.subject));return;}
    const reader=new FileReader();
    reader.onerror=()=>toast("Не удалось прочитать файл: "+cfg.subject);
    reader.onload=()=>{
      let url=EPImageFormats.withMime(reader.result,check.mime);
      if(check.mime==="image/svg+xml"&&typeof EPExternalMedia!=="undefined"&&EPExternalMedia&&typeof EPExternalMedia.sanitizeSvgDataUrl==="function"){
        try{url=EPExternalMedia.sanitizeSvgDataUrl(url);}
        catch(e){toast("Недопустимый SVG: "+cfg.subject);return;}
      }
      toPng(url);
    };
    reader.readAsDataURL(file);
  }).catch(()=>toast("Не удалось прочитать файл: "+cfg.subject));
}
function clearDocImage(kind){EPPrefs.set(DOC_IMAGES[kind].pref,"");renderDocImage(kind);}
/* Предпросмотр загруженной картинки и видимость кнопки «Убрать». Есть картинка → показываем её и
   кнопку; нет — прячем оба, панель выглядит как без картинки. src экранируем (конвенция 4). */
function renderDocImage(kind){
  const cfg=DOC_IMAGES[kind],src=docImage(kind),preview=$(cfg.preview),removeBtn=$(cfg.remove);
  if(!preview)return;
  preview.innerHTML=src?`<img src="${esc(src)}" alt="${esc(cfg.alt)}">`:"";
  preview.hidden=!src;
  if(removeBtn)removeBtn.hidden=!src;
}

/* Условия сделки в подвале КП — тоже БЛАНК ЧЕЛОВЕКА (как логотип/наборы столбцов), а не свойство
   проекта: «Соглашение сторон» пишут один раз — оно стоит во всех его КП. Поэтому в EPPrefs (ep_prefs),
   не в снимке проекта. Разметку подвала и предел длины держит чистый EPOfferPdf — здесь только
   чтение/сохранение строки. Обрезаем по общему пределу (EPOfferPdf.MAX_TERMS_CHARS) — второй заслон к
   textarea maxlength на случай вставки/программной записи мимо поля. */
const TERMS_PREF="companyTerms";
function companyTerms(){const v=EPPrefs.get(TERMS_PREF,"");return typeof v==="string"?v:"";}
function saveCompanyTerms(text){
  EPPrefs.set(TERMS_PREF,String(text==null?"":text).slice(0,EPOfferPdf.MAX_TERMS_CHARS));
}
/* Заполнить поле условий из EPPrefs и задать maxlength из ОДНОГО источника (EPOfferPdf): предел
   поля и обрезка при сохранении не должны разойтись числом. */
function renderCompanyTerms(){
  const el=$("docTerms");if(!el)return;
  el.maxLength=EPOfferPdf.MAX_TERMS_CHARS;
  el.value=companyTerms();
}

/* Настройки пока только КП (D10, часть 1), отдельно от реквизитов и условий сделки.
   Переключение чекбокса не вызывает renderAll/пересчёт: меняется только будущая печать. */
function renderOfferOptions(){
  /* Подписи групп — из схемы (EPOfferOptions.groupLabels), не вторая копия здесь: новая группа
     полей получит подпись там же, где заведена, а не «undefined» в легенде. */
  $("offerOptionsFields").innerHTML=Object.entries(EPOfferOptions.fields).map(([group,fields])=>
    `<fieldset><legend>${esc(EPOfferOptions.groupLabels[group]||group)}</legend>${fields.map(([key,label])=>
      `<label><input type="checkbox" id="offer-${group}-${key}" data-offer-group="${group}" data-offer-key="${key}">${esc(label)}</label>`).join("")}</fieldset>`).join("");
  renderCustomOfferPresets();   /* кнопки своих наборов — из EPPrefs, их состав знает только приложение */
  syncOfferOptions();
}
function syncOfferOptions(){
  const o=EPOfferOptions.normalize(EP_DATA.settings.offerOptions);
  ["articles","prices"].forEach(key=>{$("offer-"+key).checked=o[key]});
  /* Вид поста листа монтажника (assembled/exploded) переехал в своё окно (К11-3в, п.6): селектора в
     окне КП больше нет. Поле settings.assemblyView остаётся — по нему migrate открывает старые проекты. */
  Object.entries(EPOfferOptions.fields).forEach(([group,fields])=>fields.forEach(([key])=>{
    const input=$("offer-"+group+"-"+key);
    input.checked=o[group][key];
    input.disabled=(group!=="sections"&&!o.sections[group])||(key==="article"&&!o.articles)
      ||(["price","sum","itemPrices"].includes(key)&&!o.prices);
  }));
  const supCol=$("offer-supplier-by-collection");
  if(supCol){
    supCol.checked=typeof EPPrefs!=="undefined"&&EPPrefs.get("supplierSpecByCollection",true)!==false;
    supCol.disabled=!o.sections.supplier;
  }
  highlightActiveOfferPreset();   /* после любого изменения — подсветить набор, совпадающий с текущим */
}
/* Свои наборы столбцов — ПРИВЫЧКА ЧЕЛОВЕКА (как вид отделки), поэтому хранятся в EPPrefs (ep_prefs),
   а не в снимке проекта: чужой проект их не должен переопределять. Чистые преобразования (ровно 3
   слота, валидация имени, сравнение наборов) — в EPOfferOptions; здесь только чтение/запись хранилища
   и связка с DOM. */
function customOfferPresets(){
  return EPOfferOptions.normalizeCustomPresets(EPPrefs.get("offerPresets",[]));
}
/* Кнопки своих наборов: заполненный слот — «применить» + «перезаписать текущим составом»; пустой —
   одна кнопка «＋ Свой набор N». Имя набора выводим через esc: его вводит человек. */
function renderCustomOfferPresets(){
  const list=customOfferPresets();
  $("offerCustomPresets").innerHTML=list.map((slot,i)=>slot
    ?`<span class="offer-custom"><button class="btn ghost small offer-custom-apply" type="button" data-custom-apply="${i}" title="Применить набор «${esc(slot.name)}»">${esc(slot.name)}</button>`
      +`<button class="btn ghost small offer-custom-save" type="button" data-custom-save="${i}" title="Перезаписать «${esc(slot.name)}» текущим составом">↻</button></span>`
    :`<button class="btn ghost small offer-custom-empty" type="button" data-custom-save="${i}" title="Сохранить текущий состав как свой набор">＋ Свой набор ${i+1}</button>`).join("");
  highlightActiveOfferPreset();
}
/* Активный набор — тот, чей состав совпадает с текущим (EPOfferOptions.sameOptions). Подсвечиваем и
   готовые кнопки, и свои: так человек видит, что выбрано сейчас. Вручную изменил галочку — ни одна
   кнопка не активна, и это честно. Функция только оформляет: без DOM (тесты) молча выходит. */
function highlightActiveOfferPreset(){
  if(typeof document==="undefined")return;
  const cur=EPOfferOptions.normalize(EP_DATA.settings.offerOptions);
  document.querySelectorAll("[data-offer-preset]").forEach(btn=>
    btn.classList.toggle("active",EPOfferOptions.sameOptions(cur,EPOfferOptions.preset(btn.dataset.offerPreset))));
  const list=customOfferPresets();
  document.querySelectorAll("[data-custom-apply]").forEach(btn=>{
    const slot=list[Number(btn.dataset.customApply)];
    btn.classList.toggle("active",!!slot&&EPOfferOptions.sameOptions(cur,slot.options));
  });
}
/* Применить свой набор — так же, как готовый: пишем состав в проект, синхроним галочки, сохраняем. */
function applyCustomOfferPreset(index){
  const slot=customOfferPresets()[index];
  if(!slot)return;
  EP_DATA.settings.offerOptions=EPOfferOptions.normalize(slot.options);
  syncOfferOptions();scheduleSave();
}
/* Сохранить текущий состав в слот index под именем, которое вводит человек. Пустое имя (отмена
   prompt или пробелы) — набор НЕ сохраняем, слот остаётся прежним: без названия его не выбрать. */
function saveCustomOfferPreset(index){
  const list=customOfferPresets();
  const name=(prompt("Название набора столбцов",list[index]?list[index].name:"")||"").trim();
  if(!name)return;
  EPPrefs.set("offerPresets",EPOfferOptions.saveCustomPreset(list,index,name,EP_DATA.settings.offerOptions));
  renderCustomOfferPresets();
}
function applyOfferOption(input){
  if(input&&input.id==="offer-supplier-by-collection"){
    EPPrefs.set("supplierSpecByCollection",!!input.checked);
    const sheetCb=$("installSheetSupplierByCollection");
    if(sheetCb)sheetCb.checked=!!input.checked;
    return;
  }
  const {offerGroup:group,offerKey:key}=input.dataset;
  const o=EPOfferOptions.normalize(EP_DATA.settings.offerOptions);
  if(group&&EPOfferOptions.fields[group]?.some(([k])=>k===key))o[group][key]=input.checked;
  else if(key==="articles"||key==="prices")o[key]=input.checked;
  else return;
  EP_DATA.settings.offerOptions=o;
  syncOfferOptions();scheduleSave();
}
function applyOfferPreset(name){
  EP_DATA.settings.offerOptions=EPOfferOptions.preset(name);
  syncOfferOptions();scheduleSave();
}

/* --- Галочки листа монтажника (К11-3в): свойство проекта, окно выбора — отдельный модуль --- */
/* ОДНА точка чтения галочек листа: поле проекта installSheetOptions, а нет его → migrate (лист как
   сегодня, байт-в-байт). Её зовут и окно выбора, и обе печати листа (docs/postBuilder) — §7.1. */
function installSheetOptions(){const o=EP_DATA.settings.installSheetOptions;
  return o?EPInstallSheetOptions.normalize(o):EPInstallSheetOptions.migrate(EP_DATA.settings);}
/* Запись галочек в проект + отметка к сохранению (scheduleSave), как у КП (applyOfferOption). */
function setInstallSheetOptions(o){EP_DATA.settings.installSheetOptions=EPInstallSheetOptions.normalize(o);scheduleSave();}
/* Окно выбора (EPInstallSheetWindow) создаём ЛЕНИВО при первом открытии — как EPWallScope: модуль
   трогает DOM окна в create, а app.js в тестах грузится в vm без этих узлов. */
let _installSheetWin=null;
function installSheetWin(){return _installSheetWin||(_installSheetWin=EPInstallSheetWindow.create(
  {$,esc,EPPrefs,EPInstallSheetOptions,readOptions:installSheetOptions,writeOptions:setInstallSheetOptions}));}
function openInstallSheetWindow(cfg){return installSheetWin().open(cfg);}

/* Раскладка постов и разбивка цены для КП (postPricedItems, buildPostLayout) вынесены в js/docs.js
   (EPDocs.attach) вместе со сборкой КП и листа монтажника — раздел И docs/ОСТАТОК-РАБОТ (И1, кусок 3). */

/* ---- План с бирками номеров постов для документов (D9) ----
   Заказчик сверяет номер поста в таблице с местом на чертеже: «дальше вот этот план
   обязательно нужен, чтобы было с чем сверяться». Секцию рисует чистый EPPlanLabels, здесь
   остаётся то, что знает только приложение: где живая подложка и в какой системе координат
   лежат посты. */

/* Полуразмер иконки поста на плане: .plan-icon — 24×24 px, и addPending кладёт пост
   как {x:клик-12, y:клик-12}, то есть post.x/post.y — ЛЕВЫЙ ВЕРХНИЙ угол иконки.
   Бирке нужна точка, которую пользователь видит как «место поста», — центр иконки. */
const POST_ICON_HALF=12;
/* Данные блока «план с бирками» для EPPlanLabels. Подложка — ЛИШЬ ФОН для обводки (замысел
   владельца): помещения штатно рисуются разметкой и без чертежа, и документ обязан их
   показать. Поэтому блок строится по контурам помещений и биркам постов, а подложка идёт
   фоном, только если она загружена И не скрыта (planVisibility!=="hide"). null — только когда
   печатать нечего совсем: ни помещений, ни постов.
   ПОДЛОЖКУ ЧИТАЕМ ЖИВУЮ ($("planImage")), а не из снимка проекта: проект мог быть восстановлен
   без плана (persistProject при переполнении localStorage сохраняет plan:null).
   Зум и панораму вида (state.scale/panX/panY) компенсировать НЕ надо: applyView — это одна
   CSS-трансформация #canvas, в мировые координаты постов и контуров она не входит. А вот
   леттербокс подложки (object-fit:contain внутри мирового бокса) снимает уже сам EPPlanLabels —
   для этого ему и передаются размеры бокса.
   Контуры/якоря подписей — в тех же МИРОВЫХ координатах, что и посты (r.polygon, seedX/seedY):
   пересчёт «мир → доли кадра» целиком лежит на чистом EPPlanLabels.layout. */
/* Посты в форме, которую понимает EPPlanLabels (groupChains/layout): сквозной номер, МИРОВОЙ
   ЦЕНТР иконки и группы света по клавишам с приведённым ключом. ОДНА сборка на обоих
   потребителей связей — печатный план документа (planLabelsSpec) и связи на рабочем холсте
   (renderGroupLinks): правило «ключ группы = groupKeyOf, комната = partitionNorm» не должно
   раздваиваться (§7.1). Само «кто с кем и в каком порядке» считает уже EPPlanLabels.groupChains. */
function postsForGroupLinks(){
  return state.posts.map(p=>{
    const room=EPLightingByRoom.partitionNorm(p.roomId);
    /* Линия соединяет посты по № проходной. Без номера печатаем только подпись.
       Несколько клавиш одной проходной дают на холсте одну точку на пост. */
    const crosses=Array.isArray(p.keyCrossNumbers)?p.keyCrossNumbers:[];
    const names=Array.isArray(p.keyGroups)?p.keyGroups:[];
    const seenCross=Object.create(null),seenLabel=Object.create(null),groups=[];
    const upto=Math.max(crosses.length,names.length);
    for(let i=0;i<upto;i++){
      const crossKey=EPLightingGroups.crossGroupKey(crosses[i]);
      const name=EPLightingGroups.normalizeGroup(names[i]);
      if(crossKey){
        if(seenCross[crossKey])continue;
        seenCross[crossKey]=1;groups.push({key:crossKey,label:name||("Проходная № "+EPLightingGroups.normalizeGroup(crosses[i])),global:true});
        continue;
      }
      /* Без № проходной связи-линии НЕТ (решение владельца 19.12): key пуст → groupChains линию
         не рисует, а label остаётся для подписи под биркой на холсте и печатном плане. */
      if(!name)continue;
      const lk=EPLightingGroups.groupKeyOf(name);
      if(!lk||seenLabel[lk])continue;
      seenLabel[lk]=1;groups.push({key:"",label:name});
    }
    const o={number:p.number,x:p.x+POST_ICON_HALF,y:p.y+POST_ICON_HALF,room};
    /* Поле groups кладём, только когда группы есть, — прежний контракт spec (пост без групп его
       не несёт); groupChains и renderGroupLinks трактуют отсутствие поля как «групп нет». */
    if(groups.length)o.groups=groups;
    return o;
  });
}
/* СБОРКА И ОТКРЫТИЕ ДОКУМЕНТОВ вынесены в js/docs.js (EPDocs.attach, И1 кусок 3): план с бирками
   (planLabelsSpec/planBlockHtml/planImageForDoc), свод поставщика (supplierSpec*), лист монтажника
   (buildExplodedSpec/buildPostSheet/openInstallSheet/installSheetForProject) и КП (generateCommercialOffer).
   postsForGroupLinks (выше) остаётся здесь — его делит с документами связь групп света на холсте. */
/* Осознанная перенумерация постов к 1..N по расположению на плане (сверху вниз, слева
   направо) — как обычно обходят точки на чертеже. Пока пользователь не нажал, номера
   закреплены и не прыгают при удалении (иначе распечатанные документы разошлись бы).

   ⚠️ ПЕРЕНУМЕРАЦИЯ МОЖЕТ ИЗМЕНИТЬ ПОДБОР МЕХАНИЗМОВ — И ЭТО НЕ ДЕФЕКТ, А СЛЕДСТВИЕ, О КОТОРОМ
   ОБЯЗАН ЗНАТЬ ЧЕЛОВЕК. В классической схеме переключатели достаются ПЕРВЫМ ДВУМ местам группы,
   а «первые» считаются в каноническом порядке EPLightingGroups.canonicalOrder — по номерам
   постов. Сменив номера, мы меняем и порядок: инвертор переезжает в другой пост, а если у
   клавиш разные серии, меняется и СУММА (в Neve Up инвертора нет вовсе — там, где он выпал,
   стоит честный пробел, а после перестановки он может выпасть у соседа или не выпасть совсем).

   ПОЧЕМУ МЫ ПРЕДУПРЕЖДАЕМ, А НЕ ОТВЯЗЫВАЕМ ПОРЯДОК ОТ НОМЕРОВ. Требование «один и тот же проект
   обязан давать один и тот же расчёт» не нарушено: номер поста — ЧАСТЬ ПРОЕКТА (он печатается
   на бирках плана, в КП и в листе монтажника), и перенумерация — это правка проекта, а не
   повторный расчёт того же. Отвязать роли от номеров можно было бы только привязав их к
   внутреннему id (порядку создания постов) — и тогда порядок мест в документах («место 2 из 3»)
   перестал бы совпадать с порядком, в котором монтажник обходит план: печатали бы одно, а
   считали по другому, причём невидимо. Порядок «как человек читает план» — осознанное правило
   модуля, и перенумерация как раз приводит план к этому порядку. Значит правильное поведение —
   не отменить пересчёт, а показать его цену ДО того, как он применён.

   ⚠️ ПОДТВЕРЖДАЕТ ОТДЕЛЬНАЯ КНОПКА, А НЕ ПОВТОРНОЕ НАЖАТИЕ ЭТОЙ. Сначала подтверждение было
   повтором того же действия (как у закрытия конструктора), и это оказалось нечестно: любая
   граница по времени поток срабатываний только ЗАДЕРЖИВАЕТ. Нетерпеливые клики и зажатый Enter
   на кнопке в фокусе сыплют нажатиями бесконечно, и одно из них рано или поздно попадает в
   разрешённое окно — команда применяется, хотя человек ничего не решал. Осознанность даёт не
   другое время, а ДРУГОЙ ЖЕСТ: нажатие на эту кнопку теперь ТОЛЬКО задаёт вопрос (сколько бы их
   ни пришло), а применяет его кнопка «Подтвердить перенумерацию», которой до вопроса на экране
   не было и в которую поток по этой кнопке физически не попадает. Заказчику это ничего не
   стоит: вопрос появляется, только когда расчёт правда меняется, а подтверждение — одно
   движение к соседней кнопке, без модалки и без ожидания.
   Оба режима считает ОБЩИЙ EPConfirmRepeat: здесь — «две кнопки», у закрытия конструктора
   (requestClosePostBuilder), где второй кнопке взяться неоткуда, — «повтор с паузой».
   Окно 12 с: надо прочитать сумму и дотянуться до кнопки. Если расчёт не меняется — не
   спрашиваем вовсе: лишний вопрос обесценивает предупреждение.

   ⚠️ ПОДТВЕРЖДАЮТ ИМЕННО ТО, ЧТО ПОКАЗАЛИ. Взвод несёт подпись посчитанного (renumberSubject):
   пару «до/после», обе суммы и саму раскладку номеров. Голая метка времени этого не знала — и
   если между нажатиями изменить проект (сдвинуть пост, поправить группу), второе нажатие
   применяло ДРУГУЮ перенумерацию, про которую человеку показали ДРУГИЕ числа. Изменилась
   подпись — это не подтверждение, а новый вопрос с новыми числами. */
const RENUMBER_CONFIRM_MS=12000;
let _renumberArmed=null,_renumberHideTimer=null;
/* Кнопка подтверждения живёт ровно столько же, сколько вопрос: пропал вопрос — пропала кнопка.
   Без таймера она осталась бы висеть после истечения окна и обещала бы то, чего уже нет. */
function showRenumberConfirm(on){
  const btn=$("renumberConfirmBtn");if(!btn)return;
  btn.hidden=!on;
  clearTimeout(_renumberHideTimer);
  if(on)_renumberHideTimer=setTimeout(()=>{_renumberArmed=null;showRenumberConfirm(false)},RENUMBER_CONFIRM_MS+200);
}
/* Подписи расчёта «до/после» считает чистый EPLightingPlan — там же они и под тестом.
   planSignature включает АДРЕС места («место N из M»), и это не украшение: пока подпись
   состояла из роли и артикула, перенумерация, меняющая ТОЛЬКО распределение мест внутри группы
   (артикулы те же, «место 1 из 2» уезжает в другой пост), считалась «ничего не изменилось» и
   применялась молча — хотя документы после неё другие. kitSignature (без адресов) нужна только
   чтобы назвать человеку ПРИЧИНУ вопроса верными словами. */
const lightingSignature=light=>EPLightingPlan.planSignature(light&&light.plan);
const lightingKitSignature=light=>EPLightingPlan.kitSignature(light&&light.plan);
/* Подпись ПОКАЗАННОГО: что именно применит подтверждение (раскладка номеров) и что человек про
   это прочитал (обе подписи подбора и обе суммы). Любая правка проекта между нажатиями меняет
   её — и подтверждение обязано спроситься заново. */
const renumberSubject=(numbers,before,after)=>JSON.stringify([[...numbers].map(([id,n])=>[String(id),n]),
  lightingSignature(before),lightingSignature(after),lightingSum(before),lightingSum(after)]);
/* Что именно изменит перенумерация — тремя разными новостями: сумма, состав, только адреса мест.
   Последний случай раньше вообще не спрашивал (см. lightingSignature). */
function renumberNews(before,after){
  const sumBefore=lightingSum(before),sumAfter=lightingSum(after);
  return Math.abs(sumBefore-sumAfter)>=0.005
    ? `Перенумерация пересоберёт механизмы групп света: ${moneyShown(EPEstimate.lightingPlanSumShown(before&&before.plan,displayRate(),displayCurrency()))} → ${moneyShown(EPEstimate.lightingPlanSumShown(after&&after.plan,displayRate(),displayCurrency()))}`
    : lightingKitSignature(before)!==lightingKitSignature(after)
      ? "Перенумерация переставит механизмы групп света между постами (сумма прежняя)"
      : "Перенумерация изменит адреса мест управления в группах («место N из M») — механизмы и сумма прежние, документы изменятся";
}
/* Раскладка «пост → новый номер» и оба расчёта. Считается ЗАНОВО и при вопросе, и при
   подтверждении: между ними проект можно изменить, и применять надо то, что посчитано сейчас, —
   а совпадает ли оно с показанным, решает подпись (subject). */
function renumberPlan(){
  const ordered=state.posts.slice().sort((a,b)=>(a.y-b.y)||(a.x-b.x));
  const numbers=new Map(ordered.map((p,i)=>[p.id,i+1]));
  /* Считаем будущий расчёт НА КОПИЯХ постов — состояние проекта до подтверждения не трогаем. */
  const before=projectLighting();
  const after=lightingFor(state.posts.map(p=>Object.assign({},p,{number:numbers.get(p.id)})));
  return {ordered,numbers,before,after,changed:lightingSignature(before)!==lightingSignature(after)};
}
function applyRenumber(plan){
  _renumberArmed=null;showRenumberConfirm(false);
  plan.ordered.forEach(p=>p.number=plan.numbers.get(p.id));
  renderAll();renderProperties();renderSummary();persistProject();
  toast(plan.changed?"Посты перенумерованы, группы света пересчитаны":"Посты перенумерованы по расположению на плане");
}
/* Нажатие на САМУ команду. Расчёт не меняется — делаем сразу; меняется — только задаём вопрос
   (via:"arm" не подтверждает никогда, сколько бы нажатий ни пришло) и показываем кнопку
   подтверждения. */
function renumberPosts(){
  if(!state.posts.length){toast("В проекте нет постов");return}
  const plan=renumberPlan();
  if(!plan.changed){applyRenumber(plan);return}
  const step=EPConfirmRepeat.press(_renumberArmed,{now:Date.now(),maxMs:RENUMBER_CONFIRM_MS,
    subject:renumberSubject(plan.numbers,plan.before,plan.after),via:"arm"});
  _renumberArmed=step.armed;
  showRenumberConfirm(true);
  toast(`${renumberNews(plan.before,plan.after)}. Нажмите «Подтвердить перенумерацию»`);
}
/* Нажатие на кнопку подтверждения — ДРУГОЙ орган управления, поэтому ни паузы, ни повторов не
   требуется: поток по кнопке «Перенумеровать посты» сюда не попадает. Остаются подпись
   («подтверждают именно то, что показали») и окно. */
function confirmRenumberPosts(){
  const plan=state.posts.length?renumberPlan():null;
  const step=EPConfirmRepeat.press(_renumberArmed,{now:Date.now(),maxMs:RENUMBER_CONFIRM_MS,
    /* Подпись считаем ВСЕГДА (пустая строка, если постов уже нет): её несовпадение — это и есть
       «показывали другое», и пропустить проверку, подав undefined, значило бы применить
       перенумерацию, про которую человеку показали другие числа. */
    subject:plan?renumberSubject(plan.numbers,plan.before,plan.after):"",via:"confirm"});
  _renumberArmed=step.armed;
  /* «wait» — нажатие пришло в тот же миг, когда кнопка появилась: это промах по соседней
     команде из-за сдвига разметки, а не подтверждение. Вопрос остаётся на экране как был. */
  if(step.action==="wait")return;
  if(step.action!=="confirm"){
    showRenumberConfirm(false);
    toast("Проект изменился — нажмите «Перенумеровать посты» ещё раз, чтобы увидеть новые числа");
    return;
  }
  applyRenumber(plan);
}

/* generateCommercialOffer (оркестратор КП) вынесен в js/docs.js (EPDocs.attach, И1 кусок 3). */


function showTraceProgress(show,message="Анализ линий плана",detail="Поиск горизонтальных и вертикальных стен…"){
  let overlay=document.getElementById("traceProgress");
  if(show){
    if(!overlay){
      overlay=document.createElement("div");overlay.id="traceProgress";overlay.className="trace-progress";
      canvas.appendChild(overlay);
    }
    overlay.innerHTML=`<div class="trace-progress-box"><strong>${esc(message)}</strong><span>${esc(detail)}</span></div>`;
  }else overlay?.remove();
}

/* ---- Автообрисовка: детекция стен по толщине (этапы 1–3).
   Алгоритмы (бинаризация, морфология, поиск и сшивка осевых линий) вынесены
   в js/planTrace.js (EPPlanTrace) — здесь остаётся только оркестратор: чтение
   канваса, привязка к отображаемому плану и отрисовка. ---- */
function autoTracePlan(){
  if(!state.planLoaded || !$("planImage").src){toast("Сначала загрузите изображение плана");return}
  const token=state.planToken;   /* запоминаем поколение подложки ДО отложенной обработки */
  showTraceProgress(true);
  setTimeout(()=>{
    try{
      if(planLostDuringOp(token))return;   /* подложку убрали/сменили за паузу — не перезаписываем autoWalls */
      const image=$("planImage"),analysis=$("analysisCanvas"),ctx=analysis.getContext("2d",{willReadFrequently:true});
      const ratio=Math.min(900/image.naturalWidth,650/image.naturalHeight,1);
      const w=Math.max(1,Math.round(image.naturalWidth*ratio)),h=Math.max(1,Math.round(image.naturalHeight*ratio));
      analysis.width=w;analysis.height=h;
      ctx.fillStyle="#fff";ctx.fillRect(0,0,w,h);
      ctx.drawImage(image,0,0,w,h);
      const data=ctx.getImageData(0,0,w,h).data;

      const sensitivity=Number($("traceSensitivity").value);
      const threshold=255-(sensitivity/100)*155;
      let dark=EPPlanTrace.binarize(data,w,h,threshold);

      const minDim=Math.min(w,h);
      const closeR=Math.max(3,Math.round(minDim*.010));      // этап 3: заполнение штриховки (склеивает две грани стены в полосу)
      dark=EPPlanTrace.closeBinary(dark,w,h,closeR);
      dark=EPPlanTrace.keepWallComponents(dark,w,h,.33,.004); // выделение сети стён: убирает текст/мебель/подписи

      const tMin=Math.max(4,Math.round(minDim*.006));        // толщина стены в px анализа
      const tMax=Math.max(tMin+4,Math.round(minDim*.05));
      const minRun=Math.max(18,Math.round(w*.035));
      // текст уже убран выделением компонентов — можно смелее сшивать обрывки осевых линий стен
      const gap=Math.max(6,Math.round(minRun*.6));

      const hCand=EPPlanTrace.horizontalCandidates(dark,w,h,tMin,tMax);  // этап 2: отбор по толщине
      const vCand=EPPlanTrace.verticalCandidates(dark,w,h,tMin,tMax);
      const mergedH=EPPlanTrace.mergeSegments(EPPlanTrace.runsAlongRows(hCand,w,h,minRun,gap),"h").filter(s=>s.x2-s.x1>=minRun);
      const mergedV=EPPlanTrace.mergeSegments(EPPlanTrace.runsAlongCols(vCand,w,h,minRun,gap),"v").filter(s=>s.y2-s.y1>=minRun);

      // этап 1: привязка к фактически отображаемому плану (object-fit:contain — единый масштаб + смещение)
      const rect=EPPlanUnderlay.contain(underlayBox(),image.naturalWidth,image.naturalHeight);
      const CX=ax=>rect.x+(ax/w)*rect.width,CY=ay=>rect.y+(ay/h)*rect.height;

      state.autoWalls=[
        ...mergedH.slice(0,260).map(s=>makeWall({x:CX(s.x1),y:CY(s.y)},{x:CX(s.x2),y:CY(s.y)},true)),
        ...mergedV.slice(0,260).map(s=>makeWall({x:CX(s.x),y:CY(s.y1)},{x:CX(s.x),y:CY(s.y2)},true))
      ];
      refreshAfterRoomAssignments(()=>{drawWalls();renderRooms()}, scheduleSave);showTraceProgress(false);
      toast(state.autoWalls.length?`Найдено стен: ${state.autoWalls.length}`:"Стены не найдены — измените чувствительность");
      updateStatus(`Автообрисовка: ${state.autoWalls.length} линий`);
    }catch(error){
      console.error(error);showTraceProgress(false);toast("Не удалось обработать изображение");
    }
  },60);
}

document.querySelectorAll("[data-tool]").forEach(b=>b.onclick=()=>setTool(b.dataset.tool));
/* Переключатели режимов разметки. Сохраняем сразу (как cyclePlanVisibility): это
   настройка проекта, а не пачка мелких правок — задержка автосейва тут не нужна. */
$("orthoToggle").onchange=e=>{state.orthoMode=e.target.checked;persistProject()};
$("snapGridToggle").onchange=e=>{state.snapGrid=e.target.checked;persistProject()};
$("gridStepSelect").onchange=e=>{
  const s=Number(e.target.value);
  state.gridStep=EPConfig.gridSteps.includes(s)?s:EPConfig.gridDefault;
  applyGridStyle();persistProject();   /* фоновая сетка должна сразу перерисоваться под новый шаг */
};
$("planVisibilityBtn").onclick=cyclePlanVisibility;
/* Кнопка подложки в тулбаре холста (Редизайн, ч.3) — та же команда, что клавиша B и кнопка в левой
   панели (одна логика, не дублируется). Активность/подпись синхронизируют updatePlanUi/applyPlanVisibility. */
{const t=$("planVisibilityToolBtn");if(t)t.onclick=cyclePlanVisibility;}
/* ПОВОРОТ ПОДЛОЖКИ (Б3, ч.1). ↺/↻ — шаг ±90° от текущего угла (EPPlanRotate.step нормализует).
   Поле «угол» принимает любое число (в т.ч. «3,5» с запятой); мусор — откатываем к текущему углу,
   а не сбрасываем в 0 (потеря работы). Каждое изменение угла — настройка проекта, сохраняем сразу,
   как cyclePlanVisibility. */
/* Поворот ВСЕГО плана (Б3, ч.2а): меняем УГОЛ МИРА вокруг центра окна холста, чтобы содержимое не
   улетело за край (по образцу zoomAt — EPViewport.rotateAt подбирает pan под новый угол). Координаты
   нарисованного НЕ трогаем — вращается только вид. Угол нормализуем (null→0), сохраняем в проект. */
function setWorldAngle(a){
  const n=EPPlanRotate.normalizeAngle(a),na=n==null?0:n;
  /* rotateAt читает СТАРЫЙ угол из view() — зовём ДО записи нового worldAngle */
  const nv=EPViewport.rotateAt(view(),viewportCenter(),na);
  state.worldAngle=na;state.panX=nv.panX;state.panY=nv.panY;
  applyView();syncRotationUi();
  /* SVG-подписи (связи групп, масштаб) пересобираем — их контр-поворот зависит от угла */
  renderGroupLinks();renderScaleRuler();
  persistProject();
}
function rotatePlanBy(delta){
  if(state.rotateTarget==="world"){setWorldAngle(EPPlanRotate.step(state.worldAngle,delta));return}
  const target=state.floors?.length?EPFloorSettings.settings(state):state;
  if(target!==state){target.rotation=EPPlanRotate.step(target.rotation||0,delta);floorUI.render();persistProject();return}
  if(!state.planLoaded){toast("Сначала загрузите план");return}
  state.planRotation=EPPlanRotate.step(state.planRotation,delta);
  applyPlanRotation();persistProject();
}
function applyRotationInput(){
  const a=EPPlanRotate.normalizeAngle($("planRotateInput").value);
  if(a==null){toast("Угол не распознан — введите число градусов");syncRotationUi();return}
  if(state.rotateTarget==="world"){setWorldAngle(a);return}
  const target=state.floors?.length?EPFloorSettings.settings(state):state;
  if(target!==state){target.rotation=a;floorUI.render();persistProject();return}
  if(!state.planLoaded)return;
  state.planRotation=a;applyPlanRotation();persistProject();
}
/* Переключение режима органов поворота (чертёж ↔ весь план). Поле показывает угол своего режима,
   подсказка и гейт (updatePlanUi) перестраиваются под режим. Сам режим — настройка проекта. */
function syncRotateModeUi(){
  const sel=$("rotateTargetSelect");if(sel&&sel.value!==state.rotateTarget)sel.value=state.rotateTarget;
  const hint=$("rotateModeHint");
  if(hint)hint.textContent=state.rotateTarget==="world"
    ?"Поворачивается весь план: чертёж, стены, комнаты, посты. Названия и значки остаются прямыми"
    :"Поворачивается только чертёж-фон. Стены, комнаты и посты остаются на месте";
  updatePlanUi();syncRotationUi();
}
$("rotateTargetSelect").onchange=e=>{
  state.rotateTarget=e.target.value==="world"?"world":"image";
  syncRotateModeUi();persistProject();
};
$("planRotateLeftBtn").onclick=()=>rotatePlanBy(-90);
$("planRotateRightBtn").onclick=()=>rotatePlanBy(90);
$("planRotateInput").onchange=applyRotationInput;
/* Вписывающий scale зависит от пропорций мирового бокса — на resize окна пересчитываем, иначе
   повёрнутую на 90° подложку обрезало бы окном холста. Угол/координаты не трогаем — чистая перерисовка. */
var _planRotResizeTimer=null;
window.addEventListener("resize",()=>{
  clearTimeout(_planRotResizeTimer);
  _planRotResizeTimer=setTimeout(()=>{if(state.planLoaded)applyPlanRotation()},150);
});
/* «Убрать план» больше НЕ зовёт clearPlan напрямую — оно только задаёт вопрос (via:"arm"); удаляет
   отдельная кнопка «Точно убрать план?» (см. askClearPlan/confirmClearPlan). */
$("clearPlanBtn").onclick=askClearPlan;
$("clearPlanConfirmBtn").onclick=confirmClearPlan;
/* АВТОПОВТОР НА КНОПКЕ В ФОКУСЕ — НЕ ВТОРОЕ ДЕЙСТВИЕ (как у перенумерации и Esc в конструкторе).
   Удержанные Enter/Пробел шлют поток click-событий; на кнопке подтверждения это применило бы
   удаление мгновенно после её появления. Гасим автоповтор в источнике. */
[$("clearPlanBtn"),$("clearPlanConfirmBtn")].forEach(b=>{
  b.onkeydown=e=>{if(e.repeat&&(e.key==="Enter"||e.key===" "))e.preventDefault()};
});
/* Схема электрики — настройка ВСЕГО проекта: меняет подстановку механизмов во ВСЕХ постах.
   Селектор ровно один — в панели проекта; в конструкторе осталась строка только для чтения
   (см. renderLightingSchemeSelect). Кого перерисовывать — не наше дело: обработчик пишет
   значение и зовёт applyProjectSettings(). Раньше здесь стоял свой список, в котором не было
   renderProperties, и карточка выбранного поста показывала старую схему и старую стоимость. */
$("lightingSchemeSelect").onchange=e=>{
  EP_DATA.settings.lightingScheme=e.target.value;
  applyProjectSettings();
};
/* Подсветка клавиш — настройка ВСЕГО проекта (галочка + цвет + напряжение). Как схема и тип
   стены, обработчик лишь пишет значение в EP_DATA.settings.backlight и зовёт
   applyProjectSettings(); кого перерисовывать — не его забота. renderProjectBacklight внутри
   applyProjectSettings синхронизирует и доступность селекторов (одна точка), поэтому здесь
   условий по галочке нет. */
function ensureBacklightSetting(){
  if(!EP_DATA.settings.backlight)EP_DATA.settings.backlight={enabled:false,color:null,voltage:null};
  return EP_DATA.settings.backlight;
}
$("backlightEnabled").onchange=e=>{
  ensureBacklightSetting().enabled=!!e.target.checked;
  applyProjectSettings();
};
$("backlightColorSelect").onchange=e=>{
  ensureBacklightSetting().color=e.target.value||null;
  applyProjectSettings();
};
$("backlightVoltageSelect").onchange=e=>{
  ensureBacklightSetting().voltage=e.target.value||null;
  applyProjectSettings();
};
/* ---- Вид холста: панорама, зум к курсору, «вписать в экран» (бесконечный холст).
   Мировые координаты объектов НЕ трогаем — двигаем/масштабируем сам ВИД через одну
   CSS-трансформацию единого родителя .canvas. Поэтому слои, объекты, подложка и
   линейка остаются на местах друг относительно друга (главный критерий приёмки).
   Все пересчёты — в чистом EPViewport. ---- */
function view(){return {panX:state.panX,panY:state.panY,scale:state.scale,angle:state.worldAngle||0}}
/* ЕДИНСТВЕННОЕ правило «точка курсора (clientX/clientY) → мировые координаты» с учётом угла мира.
   Все инструменты (клик размещения, стены, разметка, правка вершин, подсказка у курсора) зовут ЕГО —
   обратная матрица поворота живёт в EPViewport.screenToWorld, копий формулы по коду больше нет (§7.1).
   Отсчёт — от окна холста (.canvas-scroll): его rect НЕ вращается, в отличие от #canvas, у которого
   getBoundingClientRect при повороте вернул бы габарит повёрнутого прямоугольника (все 6 прежних копий
   формулы на этом бы сломались). */
function clientToWorld(clientX,clientY){
  const r=canvasScroll.getBoundingClientRect();
  return EPViewport.screenToWorld({x:clientX-r.left,y:clientY-r.top},view());
}
/* применить вид к DOM: одна дешёвая трансформация, без перерисовки слоёв и объектов —
   поэтому панорама и зум не грузят интерфейс на каждое движение мыши. rotate(worldAngle) вращает
   ВЕСЬ холст как один лист (Б3, ч.2а); порядок translate→rotate→scale совпадает с матрицей в
   EPViewport, иначе экран↔мир разошлись бы с картинкой. --world-rot — КОНТР-угол для прямых подписей
   комнат и значков постов: CSS-переменная наследуется детьми #canvas, те крутят себя обратно (§ DoD п.4). */
function applyView(){
  applyGridStyle();
  const a=state.worldAngle||0;
  canvas.style.transform=`translate(${state.panX}px,${state.panY}px) rotate(${a}deg) scale(${state.scale})`;
  canvas.style.setProperty("--world-rot",(-a)+"deg");
  canvas.style.setProperty("--floor-zoom",String(1/state.scale));
}
function setView(v){state.panX=v.panX;state.panY=v.panY;state.scale=v.scale;applyView()}
/* Единый апдейт индикаторов масштаба: подпись на кнопке #zoomReset и (по флагу)
   строка статуса. Раньше три обработчика писали число врозь, а кнопку не трогали
   вовсе — она вечно висела на «100%». Держим в одном месте, чтобы не разъезжались. */
function updateZoomUi(showInStatus){
  const pct=Math.round(state.scale*100);
  $("zoomReset").textContent=pct+"%";
  if(showInStatus)updateStatus(`Масштаб ${pct}%`);
}
const zoomBounds=()=>({min:EPConfig.viewMinScale,max:EPConfig.viewMaxScale});
/* центр окна вида в координатах, от которых отсчитывается pan (левый-верхний угол окна) */
function viewportCenter(){const r=canvasScroll.getBoundingClientRect();return {x:r.width/2,y:r.height/2}}
/* зум вокруг точки экрана (курсор/центр) — единый расчёт EPViewport.zoomAt держит
   мировую точку под этой точкой экрана на месте */
function zoomBy(factor,screenPt){setView(EPViewport.zoomAt(view(),screenPt,factor,zoomBounds()));updateZoomUi(true);scheduleSave()}
$("zoomIn").onclick=()=>zoomBy(1+EPConfig.viewZoomStep,viewportCenter());
$("zoomOut").onclick=()=>zoomBy(1/(1+EPConfig.viewZoomStep),viewportCenter());
/* сброс к 100% — вокруг центра окна, чтобы содержимое не «прыгнуло» в угол */
$("zoomReset").onclick=()=>zoomBy(1/state.scale,viewportCenter());
/* точки, ограничивающие «всё нарисованное» для вписывания: подложка (если есть),
   линии, объекты, комнаты. В отличие от сетки областей блок [0..clientW] НЕ добавляем
   без подложки — иначе пустой лист «вписывался» бы вместо реального содержимого. */
function fitContentPoints(){
  const pts=[];
  if(state.floors?.length)pts.push(...EPFloors.corners(state.floors));
  if(state.planLoaded){
    const box=underlayBox();
    pts.push({x:box.x,y:box.y},{x:box.x+box.width,y:box.y+box.height});
  }
  allWalls().forEach(w=>pts.push(w.a,w.b));
  [...state.devices,...state.posts].forEach(o=>pts.push({x:o.x,y:o.y},{x:o.x+24,y:o.y+24}));
  state.rooms.forEach(r=>{
    pts.push({x:r.x,y:r.y},{x:r.x+110,y:r.y+40});   /* габарит подписи комнаты */
    if(r.polygon)r.polygon.forEach(p=>pts.push(p));
  });
  return pts;
}
/* «Вписать в экран»: подгоняем вид под bbox всего нарисованного с полями; пусто —
   100% и начало координат (EPViewport.fitView сам возвращает вид по умолчанию). */
function fitToScreen(){
  const r=canvasScroll.getBoundingClientRect();
  setView(EPViewport.fitView(EPViewport.bounds(fitContentPoints()),r.width,r.height,
    {padding:EPConfig.viewFitPadding,minScale:EPConfig.viewMinScale,maxScale:EPConfig.viewMaxScale,angle:state.worldAngle||0}));
  updateZoomUi(true);scheduleSave();
}
$("zoomFit").onclick=fitToScreen;

const uploadHelp=$("planUploadHelp"),uploadPopover=$("planUploadPopover");
function setUploadPopover(open,returnFocus=false){
  uploadPopover.hidden=!open;uploadHelp.setAttribute("aria-expanded",String(open));
  if(open)$("closePlanUploadPopover").focus();else if(returnFocus)uploadHelp.focus();
}
uploadHelp.onclick=e=>{e.stopPropagation();setUploadPopover(uploadPopover.hidden)};
$("closePlanUploadPopover").onclick=()=>setUploadPopover(false,true);
document.addEventListener("click",e=>{if(!uploadPopover.hidden&&!e.target.closest(".upload-control"))setUploadPopover(false)});

let pdfPageResolve=null;
function finishPdfPageSelection(page){
  if(!pdfPageResolve)return;
  const resolve=pdfPageResolve;pdfPageResolve=null;
  $("pdfPageModal").classList.remove("open");resolve(page);
}
function choosePdfPage(total,fileName){
  if(pdfPageResolve)finishPdfPageSelection(null);
  $("pdfPageFileName").textContent=`${fileName} · страниц: ${total}`;
  $("pdfPageSelect").innerHTML=Array.from({length:total},(_,index)=>`<option value="${index+1}">Страница ${index+1}</option>`).join("");
  $("pdfPageModal").classList.add("open");
  setTimeout(()=>$("pdfPageSelect").focus(),0);
  return new Promise(resolve=>{pdfPageResolve=resolve});
}
$("confirmPdfPage").onclick=()=>finishPdfPageSelection(Number($("pdfPageSelect").value));
$("cancelPdfPage").onclick=$("closePdfPageModal").onclick=()=>finishPdfPageSelection(null);
$("pdfPageModal").onclick=e=>{if(e.target===$("pdfPageModal"))finishPdfPageSelection(null)};

function applyImportedPlan(file,result){
  return new Promise((resolve,reject)=>{
    const img=$("planImage"),previousSrc=img.src;
    img.onload=()=>{
      img.onload=null;img.onerror=null;
      bumpPlanToken();   /* новый чертёж — то же поколение, что и сброс: гонки прерываются */
      state.planLoaded=true;state.planLabel=file.name;
      state.planBox=EPPlanUnderlay.resolve(state.planBox||state.floors?.[0]?.box,canvas.clientWidth,canvas.clientHeight);
      updatePlanUi();clearAnnotations();
      /* новый чертёж показываем целиком, иначе после «скрыть» пользователь увидит пустоту */
      state.planVisibility="show";applyPlanVisibility();
      /* новый чертёж — без поворота: прежний угол к чужой картинке не относится (Б3, ч.1) */
      state.planRotation=0;applyPlanRotation();
      markCanvasUsed();
      /* Б4, ч.Б: загрузка чертежа — ОТДЕЛЬНЫЙ шаг отмены и СРАЗУ сохраняется (переживает F5). Раньше
         applyImportedPlan не звал ни persistProject, ни scheduleSave — чертёж пропадал при перезагрузке
         до следующего действия, а откат его не видел. Ошибочная загрузка сюда не доходит (onerror ниже
         восстанавливает прежний src и reject — шага нет). */
      persistProject();
      const suffix=result.detail?` · ${result.detail}`:"";
      updateStatus(`План загружен (${result.format}): ${file.name}${suffix}`);resolve();
    };
    img.onerror=()=>{
      img.onload=null;img.onerror=null;
      if(previousSrc)img.src=previousSrc;
      reject(new Error("Не удалось отобразить импортированный план"));
    };
    img.src=result.dataUrl;
  });
}

/* Общий путь загрузки плана: и кнопка «Загрузить план» (#planUpload), и перетаскивание файла на холст
   (EPPlanDrop ниже) зовут его — одно правило, без копии логики импорта (§7.1 HANDOFF). */
async function importPlanFile(f){
  if(!f)return;
  const target=EPFloorSettings.current(state);
  const ext=f.name.split(".").pop()?.toLowerCase()||"";setUploadPopover(false);
  /* Подпись прогресса — по СОДЕРЖИМОМУ (detect в модуле), не по расширению: HEIC с именем .jpg не «JPG». Нет модуля — откат на расширение, ошибку даст проверка в try; под-сообщение по расширению (о ходе процесса). */
  const label=window.EPPlanImport?await EPPlanImport.progressLabel(f):ext.toUpperCase();showTraceProgress(true,`Импорт ${label}`,ext==="pdf"?"Чтение страниц документа…":ext==="dwg"?"Преобразование DWG и подготовка геометрии…":ext==="dxf"?"Разбор векторной геометрии…":"Подготовка изображения…");
  try{
    if(!window.EPPlanImport)throw new Error("Модуль импорта не загружен");
    const result=await EPPlanImport.importFile(f,{selectPdfPage:choosePdfPage});
    showTraceProgress(true,`Импорт ${label}`,"Подготовка изображения плана…");
    if(target&&!state.floors.includes(target))return;
    if(target&&target!==state.floors[0]){
      const img=new Image();img.src=result.dataUrl;await img.decode();
      if(!state.floors.includes(target))return;
      Object.assign(target,{plan:result.dataUrl,label:f.name,rotation:0,visibility:"show"});
      floorUI.render();persistProject();
    }else await applyImportedPlan(f,result);
    toast(result.format+" импортирован");
  }catch(error){if(error?.name!=="AbortError"){console.error(error);toast(error?.message||"Не удалось импортировать план")}}
  finally{showTraceProgress(false)}
}
$("planUpload").onchange=e=>{const i=e.target;importPlanFile(i.files[0]).finally(()=>{i.value=""})};
/* Перетаскивание файла плана на холст — тот же importPlanFile. Рамка/надпись — класс drag-over на окне
   вида (css); Esc снимает рамку (вешаем на document). Новый план заменяет прежний так же, как кнопка. */
EPPlanDrop.attach({el:canvasScroll,escTarget:document,onFile:importPlanFile,show:()=>canvasScroll.classList.add("drag-over"),hide:()=>canvasScroll.classList.remove("drag-over")});
/* «Очистить холст» сносит всё нарисованное — а с ним теряет смысл и угол мира: сбрасываем worldAngle
   в 0 (Б3, ч.2а). Сброс — ТЕМ ЖЕ правилом, что поворот (setWorldAngle → EPViewport.rotateAt вокруг
   центра окна), а НЕ прямой записью worldAngle=0: прямая запись оставляла panX/panY подобранными под
   старый угол, и пустой лист #canvas уезжал за край окна (при 270° целиком ниже окна), клики переставали
   попадать в холст. setWorldAngle подбирает pan под угол 0, и лист остаётся на экране на месте.
   Режим органов (rotateTarget) — предпочтение пользователя, не трогаем. Угол ПОДЛОЖКИ (planRotation)
   сбросит clearPlan при «Убрать план», здесь плана не касаемся. setWorldAngle сам зовёт applyView/
   syncRotationUi/renderScaleRuler/persistProject — вызываем его ПОСЛЕ очистки, чтобы снимок сохранил
   уже пустой холст.
   Б4: очистка — ОДИН шаг отмены. Внутри два сохранения (renderAll→scheduleSave сносит нарисованное,
   setWorldAngle→persistProject сбрасывает угол) на РАЗНЫХ промежуточных состояниях плана — без защиты
   они дали бы два шага. Глушим обе записи замком применения и фиксируем ОДИН шаг завершающим
   persistProject: отмена возвращает и нарисованное, и угол разом. */
function clearCanvas(){_applyingSnapshot=true;try{state.devices=[];state.posts=[];state.rooms=[];state.walls=[];state.autoWalls=[];state.wallPoints=[];state.roomLines=[];state.roomFieldMemory=[];finishRoomLineChain();state.selected=null;clearAnnotations();renderAll();renderProperties();renderSummary();setWorldAngle(0)}finally{_applyingSnapshot=false}persistProject()}
$("clearBtn").onclick=clearCanvas;
$("undoBtn").onclick=undoPlan;   /* кнопки «Отменить»/«Вернуть» над планом (Б4, ч.А) */
$("redoBtn").onclick=redoPlan;
$("autoTraceBtn").onclick=autoTracePlan;
$("annotateBtn").onclick=annotatePlan;
$("clearAnnotateBtn").onclick=()=>{clearAnnotations();toast("Разметка убрана")};
$("scaleBtn").onclick=()=>{state.scalePoints=[];setTool("scale");toast("Выберите отрезок известной длины на плане")};
$("floorScaleBtn").onclick=()=>state.tool==="scale"?setTool("select"):$("scaleBtn").click();
canvasScroll.addEventListener("pointermove",e=>{
  if(state.tool!=="scale"||state.scalePoints.length!==1)return;
  const guide=$("scaleSvg").querySelector(".scale-guide");
  const point=clientToWorld(e.clientX,e.clientY);
  if(guide){guide.setAttribute("x2",point.x);guide.setAttribute("y2",point.y)}
});
$("clearScaleBtn").onclick=clearScale;
$("confirmScale").onclick=()=>{
  const meters=EPFloorSettings.meters($("scaleLengthInput").value);
  if(!(meters>0)){$("scaleSegmentInfo").textContent="Введите длину в метрах больше нуля, например 3,64";$("scaleLengthInput").focus();return}
  finishScaleInput(meters);
};
$("cancelScale").onclick=$("closeScaleModal").onclick=()=>finishScaleInput(null);
$("scaleModal").onclick=e=>{if(e.target===$("scaleModal"))finishScaleInput(null)};
$("scaleLengthInput").onkeydown=e=>{if(e.key==="Enter"){e.preventDefault();$("confirmScale").click()}};
/* Мастер отделки (вид «С картинками»). Закрытие — крестик, «Отмена», клик мимо и Esc (в глобальном
   onkeydown), как у #scaleModal/#pdfPageModal: черновик выбора отбрасывается, в проект ничего не
   пишется (запись только по «Применить»). */
$("closeFramePicker").onclick=$("cancelFramePicker").onclick=closeFramePicker;
$("applyFramePicker").onclick=applyFramePicker;
$("framePickerModal").onclick=e=>{if(e.target===$("framePickerModal"))closeFramePicker()};
$("clearAutoTraceBtn").onclick=()=>{state.autoWalls=[];refreshAfterRoomAssignments(()=>{drawWalls();renderRooms()}, scheduleSave);toast("Автоматические линии удалены")};
$("traceSensitivity").oninput=e=>$("traceSensitivityValue").textContent=e.target.value+"%";
$("saveProjectBtn").onclick=saveProject;
$("renumberPostsBtn").onclick=renumberPosts;
/* Подтверждение — С ДРУГОЙ КНОПКИ (см. renumberPosts): поток нажатий по кнопке слева сюда не
   попадает, а значит и применить перенумерацию за человека не может. */
$("renumberConfirmBtn").onclick=confirmRenumberPosts;
/* АВТОПОВТОР НА КНОПКЕ В ФОКУСЕ — НЕ ВТОРОЕ ДЕЙСТВИЕ. Удержанные Enter/Пробел на кнопке в фокусе
   шлют поток click-событий (у клавиатурного click detail = 0, от настоящего его не отличить).
   Кнопку подтверждения это касается напрямую: удержанный Enter на ней применил бы команду
   мгновенно после её появления. Гасим автоповтор в источнике — ровно как у Esc в конструкторе. */
[$("renumberPostsBtn"),$("renumberConfirmBtn")].forEach(b=>{
  b.onkeydown=e=>{if(e.repeat&&(e.key==="Enter"||e.key===" "))e.preventDefault()};
});
/* реквизиты КП: правки полей сохраняются в проект (settings.docHeader) */
Object.keys(DOC_FIELDS).forEach(id=>{$(id).oninput=applyDocHeader});
/* галочка «показывать Разработчика в шапке КП» — поле проекта (settings.docHeader.developerShow) */
$("docDeveloperShow").onchange=applyDeveloperShow;
/* блоки реквизитов строятся из EPDocRequisites — вешаем делегирование на контейнеры. input ловит
   ввод в текстовые поля, change — переключение галочек. «Мои» идут в EPPrefs (бланк человека),
   «заказчик» — в проект. */
$("myRequisites").oninput=applyMyRequisites;
$("myRequisites").onchange=applyMyRequisites;
$("customerRequisites").oninput=applyCustomerRequisites;
$("customerRequisites").onchange=applyCustomerRequisites;
/* Картинки бланка (логотип/подпись/печать): скрытый file-input открывается кнопкой; после выбора
   обнуляем value, чтобы тот же файл можно было выбрать повторно (change иначе не сработает).
   «Убрать» чистит EPPrefs. Все три — ОДИН загрузчик loadDocImage(file, kind), различие в kind. */
[["docLogoBtn","docLogoInput","docLogoRemove","logo"],
 ["docSignatureBtn","docSignatureInput","docSignatureRemove","signature"],
 ["docStampBtn","docStampInput","docStampRemove","stamp"]].forEach(([btn,input,remove,kind])=>{
  $(btn).onclick=()=>$(input).click();
  $(input).onchange=e=>{const f=e.target.files&&e.target.files[0];if(f)loadDocImage(f,kind);e.target.value="";};
  $(remove).onclick=()=>clearDocImage(kind);
});
/* Условия сделки в подвале КП — общий бланк компании (EPPrefs), не поле проекта: сохраняем в EPPrefs
   на каждый ввод, обрезая по общему пределу длины. */
$("docTerms").oninput=e=>saveCompanyTerms(e.target.value);
$("offerOptions").onchange=e=>applyOfferOption(e.target);
document.querySelectorAll("[data-offer-preset]").forEach(btn=>{
  btn.onclick=()=>applyOfferPreset(btn.dataset.offerPreset);
});
/* Свои наборы рисуются из EPPrefs уже после этого биндинга — вешаем делегирование на контейнер:
   «применить» берёт слот, «сохранить/перезаписать» кладёт в него текущий состав. */
$("offerCustomPresets").onclick=e=>{
  const apply=e.target.closest("[data-custom-apply]");
  if(apply){applyCustomOfferPreset(Number(apply.dataset.customApply));return;}
  const save=e.target.closest("[data-custom-save]");
  if(save)saveCustomOfferPreset(Number(save.dataset.customSave));
};
/* Условия сделки: работы, материалы, скидка, ставка НДС и его наличие в КП. Всё это —
   настройки проекта, поэтому потребителей не перечисляем (applyProjectSettings). Строка
   с disabled остаётся здесь: это состояние самого органа ввода, а не чужое представление. */
function applyTerms(){
  EP_DATA.settings.workPercent=Math.max(0,Math.min(200,Number($("workInput").value)||0));
  EP_DATA.settings.materialsPercent=Math.max(0,Math.min(200,Number($("materialsInput").value)||0));
  EP_DATA.settings.discountPercent=Math.max(0,Math.min(100,Number($("discountInput").value)||0));
  EP_DATA.settings.vatPercent=Math.max(0,Math.min(30,Number($("vatInput").value)||0));
  EP_DATA.settings.vatMode=$("vatMode").value;
  /* «НДС, %» не нужен, когда НДС «Не учитывать»: гасим поле, чтобы на экране не было
     противоречия «режим без НДС, но рядом активная ставка». Само правило «режим → суммы»
     живёт в EPEstimate.vatBreakdown — здесь только состояние органа ввода. */
  $("vatInput").disabled=EP_DATA.settings.vatMode==="none";
  applyProjectSettings();
}
["workInput","materialsInput","discountInput","vatInput"].forEach(id=>{$(id).oninput=applyTerms});
$("vatMode").onchange=applyTerms;
/* Записать личную скидку НА ОБЪЕКТЫ строки (А2): скидка живёт на самом посте/изделии
   (post.discount/device.discount), а не в карте по ключу строки — иначе перенумерация или смена
   стены уводили бы её на чужую позицию. members — все объекты строки (est.groups[].members); поле
   строки правит их ЦЕЛИКОМ. Пусто → УДАЛЯЕМ поле discount (строка считается по общей; 0 ≠ пусто —
   0 остаётся явной «скидкой 0%»). Иначе зажимаем 0..100 ровно как общую скидку (applyTerms). Пересчёт
   и сохранение — applyProjectSettings (та же дверь, что у прочих настроек проекта). */
function applyItemDiscount(members,rawValue){
  const raw=String(rawValue).trim();
  const val=raw===""?null:Math.max(0,Math.min(100,Number(raw)||0));
  (Array.isArray(members)?members:[]).forEach(o=>{if(!o)return;if(val==null)delete o.discount;else o.discount=val;});
  applyProjectSettings();
}
/* Обработчик изменения поля «скидка, %» строки. Нечисловой ввод (у <input type=number> при badInput
   .value === "") НЕ должен молча снимать заданную скидку — такой ввод игнорируем, оставляя прежнее.
   Пустое поле без badInput — это осознанное «убрать свою скидку» и доходит до applyItemDiscount.
   Перерисовка #specList (applyProjectSettings) уничтожает поле, куда браузер увёл фокус по Tab, —
   запоминаем следующий фокус ДО перерисовки и, если это тоже поле скидки, возвращаем его. */
function onSpecDiscountChange(input){
  if(!input)return;
  if(input.validity&&input.validity.badInput)return;
  const editedRow=Number(input.dataset.discRow);
  const oldGroups=_specGroups;
  const g=oldGroups[editedRow];
  if(!g)return;
  const active=(typeof document!=="undefined")?document.activeElement:null;
  const activeRow=active&&active.dataset&&active.dataset.discRow!=null?active.dataset.discRow:null;
  const pending=(typeof _pendingDiscTargetRow!=="undefined")?_pendingDiscTargetRow:null;
  if(typeof _pendingDiscTargetRow!=="undefined")_pendingDiscTargetRow=null;
  /* Приоритет у pending (Tab / Shift+Tab / mousedown / focusout): в Chrome событие change
     приходит до смены activeElement, когда activeElement всё ещё указывает на старое поле. */
  const viaTab=pending!=null&&typeof pending==="object"&&pending.viaTab===true;
  const targetRow=viaTab?pending.row:(pending!=null?pending:activeRow);
  applyItemDiscount(g.members,input.value);
  if(targetRow!=null){
    const nextRow=(typeof EPSpecFocus!=="undefined"&&EPSpecFocus&&typeof EPSpecFocus.resolveNextRow==="function")
      ?EPSpecFocus.resolveNextRow(oldGroups,_specGroups,editedRow,targetRow,{viaTab})
      :targetRow;
    if(nextRow!=null){
      const focusTarget=()=>{
        const list=$("specList");
        const back=list&&list.querySelector?list.querySelector('input[data-disc-row="'+nextRow+'"]'):null;
        if(back&&back.focus)back.focus();
      };
      focusTarget();
      /* В Chrome дефолтный переход Tab/click после синхронного change пытается сфокусировать
         удалённый DOM-узел и сбрасывает фокус в document.body — подстраховываемся на тике. */
      if(pending!=null&&typeof setTimeout==="function"){
        setTimeout(()=>{
          const cur=(typeof document!=="undefined")?document.activeElement:null;
          if(!cur||cur.tagName==="BODY")focusTarget();
        },0);
      }
    }
  }
}
/* Делегируем на контейнер — #specList перерисовывается в renderSummary, а слушатель на нём живёт.
   Событие change (не input): перерисовка на каждом символе сбивала бы набор.
   На keydown(Tab)/mousedown/focusout запоминаем целевую строку скидки до перерисовки (Блок 7, З4). */
if($("specList")&&$("specList").addEventListener){
  $("specList").addEventListener("keydown",e=>{
    if(e.key!=="Tab")return;
    const inp=e.target&&e.target.closest?e.target.closest("input[data-disc-row]"):null;
    if(!inp){_pendingDiscTargetRow=null;return}
    const all=Array.from($("specList").querySelectorAll("input[data-disc-row]"));
    const idx=all.indexOf(inp);
    const next=idx>=0?all[idx+(e.shiftKey?-1:1)]:null;
    _pendingDiscTargetRow=next?{row:next.dataset.discRow,viaTab:true}:null;
  });
  $("specList").addEventListener("mousedown",e=>{
    const inp=e.target&&e.target.closest?e.target.closest("input[data-disc-row]"):null;
    _pendingDiscTargetRow=inp?inp.dataset.discRow:null;
  });
  $("specList").addEventListener("focusout",e=>{
    const rel=e.relatedTarget&&e.relatedTarget.closest?e.relatedTarget.closest("input[data-disc-row]"):null;
    if(rel&&_pendingDiscTargetRow==null)_pendingDiscTargetRow=rel.dataset.discRow;
  });
  $("specList").addEventListener("focusin",()=>{
    _pendingDiscTargetRow=null;
  });
}
$("specList").onchange=e=>{
  const input=e.target&&e.target.closest?e.target.closest("input[data-disc-row]"):null;
  onSpecDiscountChange(input);
};
/* валюта отображения и курс */
function applyCurrency(){
  EP_DATA.settings.displayCurrency=$("currencySelect").value;
  applyProjectSettings();
  if(EP_DATA.settings.displayCurrency==="RUB"&&!(EP_DATA.settings.eurRate>0))refreshRate();
}
$("currencySelect").onchange=applyCurrency;
$("rateRefreshBtn").onclick=refreshRate;
/* Ручной курс: пустое/нечитаемое значение EPRates.manual отвергает — тогда настройка не
   изменилась и перерисовывать нечего. */
$("rateInput").oninput=()=>{
  if(!applyRateEntry(EPRates.manual($("rateInput").value)))return;
  applyProjectSettings();
};
/* Надбавка к курсу — часть условий сделки, но влияет и на рублёвое представление
   каталога/сметы/шаблонов/свойств (в EUR-режиме money() всё равно вернёт евро — перерисовка
   безвредна). Список потребителей — там же, где у всех настроек. */
function applySurcharge(){
  EP_DATA.settings.rateSurchargePercent=Math.max(0,Math.min(100,Number($("surchargeInput").value)||0));
  applyProjectSettings();
}
$("surchargeInput").oninput=applySurcharge;
if($("catalogUpdateBtn"))$("catalogUpdateBtn").onclick=previewCatalogUpdate;
if($("catalogUpdateConfirmBtn"))$("catalogUpdateConfirmBtn").onclick=confirmCatalogUpdate;
if($("catalogUpdateCancelBtn"))$("catalogUpdateCancelBtn").onclick=()=>{const b=$("catalogUpdateConfirmBox");if(b)b.hidden=true;};
/* Копирование и вставка постов (Ctrl+C/Ctrl+V, Б9) вынесены в js/postCopyUi.js (EPPostCopyUi.attach, И2):
   буфер в памяти страницы, copyPosts/pastePosts и ответ «буфер не пуст?». Чистые правила — в js/postCopy.js
   (EPPostCopy). attach поднимается ниже, рядом с EPCanvasInput (оттуда приходит canvasPointer). */
/* Ловушка фокуса полноэкранного конструктора: Tab обязан ходить ПО ОКНУ, а не уводить на
   элементы под ним (у окна role="dialog" aria-modal="true", и уехавший за него фокус — это и
   потерянная клавиатура, и правки холста вслепую). Список фокусируемых собираем на каждый
   Tab: содержимое окна перерисовывается целиком при любой правке поста. */
function trapBuilderFocus(e,modalId){
  const modal=$(modalId).querySelector(".modal");
  const items=[...modal.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])')]
    .filter(el=>el.offsetParent!==null);
  if(!items.length)return;
  const first=items[0],last=items[items.length-1];
  const active=document.activeElement;
  if(e.shiftKey&&(active===first||!modal.contains(active))){e.preventDefault();last.focus()}
  else if(!e.shiftKey&&(active===last||!modal.contains(active))){e.preventDefault();first.focus()}
}
document.onkeydown=e=>{
  /* горячие клавиши не должны срабатывать во время ввода в поля (имя комнаты и т.п.) */
  const typing=/^(input|textarea|select)$/i.test(e.target.tagName)||e.target.isContentEditable;
  /* Открытый конструктор — модальное окно на весь экран: горячие клавиши холста (Delete,
     пробел-«рука», B, Backspace) под ним работать не должны. Раньше это было неважно —
     окно занимало часть экрана и полей ввода в нём почти не было; теперь Delete в поле
     группы света удалил бы выделенный на плане объект, а пробел на карточке товара вместо
     нажатия включил бы панораму. */
  const inBuilder=$("postModal").classList.contains("open");
  /* Отмена/возврат плана (Б4, ч.А). Решение по нажатию — чистый EPHistory.hotkeyAction: он сам
     пропускает текстовые поля (там Ctrl+Z — браузерная отмена ввода), разбирает Ctrl/⌘+Z/Y/Shift+Z и
     молчит при открытой модалке. Модалки, при которых не работаем, — те же пять окон, что и везде. */
  const anyModalOpen=["postModal","framePickerModal","scaleModal","pdfPageModal","wallScopeModal","projectConfirmModal","kpSetupModal","priceCheckModal","installSheetWindowModal","lightingGroupsEditorModal","floorDialog","offerFloorsModal","userGuideModal"]
    .some(id=>{const m=$(id);return m&&m.classList.contains("open")});
  const histAction=EPHistory.hotkeyAction(e,{modalOpen:anyModalOpen});
  if(histAction){e.preventDefault();histAction==="undo"?undoPlan():redoPlan();return}
  /* Копирование/вставка постов (Б9). Решение «перехватывать ли» — чистый EPPostCopy.copyHotkey: модалка,
     поле ввода и выделенный на странице ТЕКСТ отдаются браузеру (родное копирование); пустой буфер и
     отсутствие выделения клавишу НЕ проглатывают. Работает при тех же условиях, что Delete/стрелки для
     группы — вне ввода и модалок, без привязки к инструменту. */
  const copyAction=EPPostCopy.copyHotkey(e,{modalOpen:anyModalOpen,inTextField:EPHistory.isTextTarget(e.target),
    hasTextSelection:!!(window.getSelection&&String(window.getSelection())),
    hasSelection:EPSelection.count(state.selected)>0,
    hasBuffer:copyBufferFilled()});
  if(copyAction){e.preventDefault();copyAction==="copy"?copyPosts():pastePosts();return}
  // Лист монтажника открывается и поверх конструктора, и самостоятельно.
  if(e.key==="Tab"){
    if($("wallScopeModal").classList.contains("open"))return;
    if($("installSheetWindowModal").classList.contains("open")){
      trapBuilderFocus(e,"installSheetWindowModal");
      return;
    }
    if(inBuilder){trapBuilderFocus(e,"postModal");return}
  }
  if(e.key==="Escape"){
    /* АВТОПОВТОР ЗАЖАТОЙ КЛАВИШИ — НЕ ВТОРОЕ ДЕЙСТВИЕ. Удержанный Esc сыплет срабатываниями
       каждые ~30 мс, и подтверждение «повторите, чтобы закрыть без сохранения» снималось
       собственным же первым нажатием: несобранный пост пропадал молча. Ни одному разбору Esc
       ниже автоповтор не нужен — гасим его сразу, до всех веток. Нижняя граница окна в
       EPConfirmRepeat страхует то же самое со стороны логики (человек может и постучать по
       клавише), но здесь дефект снимается в источнике. */
    if(e.repeat)return;
    /* Меню «Документы» в шапке (EPTopbar) — лёгкая выпадашка, не модальное окно: Esc просто закрывает
       её и дальше не идёт (иначе снялся бы инструмент/другое окно). Разбираем ПЕРВЫМ — оно живёт в
       шапке, поверх всего, модалки с ним одновременно не открываются. */
    if(topbar.isDocsMenuOpen()){topbar.closeDocsMenu();return}
    /* Мастер отделки — самостоятельная модалка (открыт из свойств комнаты, не поверх конструктора):
       Esc закрывает её, отбрасывая черновик, как у остальных простых окон. */
    if($("framePickerModal").classList.contains("open")){closeFramePicker();return}
    /* Окно подтверждения «проект в файл» (EPProjectFile) — самостоятельное: Esc = «Отмена», просто
       убираем .open; промисов за кнопками нет, действие идёт только по явному клику. */
    if($("projectConfirmModal").classList.contains("open")){$("projectConfirmModal").classList.remove("open");return}
    /* Окно «Данные проекта и КП» (EPProjectSetup) — самостоятельное: Esc = «Готово», просто скрываем.
       Значения уже записаны по ходу ввода, промисов за кнопками нет. */
    if($("kpSetupModal").classList.contains("open")){closeKpSetup();return}
    /* Окно «Прайс по шаблону» (EPPriceCheckUi) — самостоятельное: Esc = «Закрыть», просто скрываем.
       Отчёт — только показ, промисов за кнопками нет; const инициализирован к моменту нажатия клавиши. */
    if($("priceCheckModal").classList.contains("open")){closePriceCheck();return}
    if($("userGuideModal")&&$("userGuideModal").classList.contains("open")){userGuide.close();return}
    /* Окно состава листа монтажника (EPInstallSheetWindow, К11-3в) — самостоятельное: Esc закрывает
       без печати. Галочки уже записаны по ходу (writeOptions→scheduleSave), промисов за кнопками нет. */
    if($("installSheetWindowModal").classList.contains("open")){installSheetWin().close();return}
    if(lightingGroupsEditor.isOpen()){lightingGroupsEditor.close();return}
    if($("pdfPageModal").classList.contains("open")){finishPdfPageSelection(null);return}
    /* Вопрос об охвате правки типа стены висит ПОВЕРХ конструктора, поэтому разбирается
       раньше конструктора: иначе Esc закрыл бы окно поста из-под неразрешённого промиса. */
    if($("wallScopeModal").classList.contains("open")){finishWallScope(null);return}
    if(!uploadPopover.hidden)setUploadPopover(false,true);
    if(inBuilder){
      /* Esc В ПОЛЕ ВВОДА ВЫХОДИТ ИЗ ПОЛЯ, А НЕ ИЗ ОКНА. Человек набирает группу света и жмёт
         Esc, отменяя ввод, — а закрывался весь конструктор и вместе с ним пропадал весь
         несобранный пост: механизмы, накладка, имя. Первое нажатие возвращает фокус из поля,
         второе — уже разговор про окно (и с несохранёнными правками попросит подтверждения). */
      if(typing&&$("postModal").contains(e.target)){
        e.preventDefault();
        /* Фокус остаётся ВНУТРИ окна: уводим на ближайшую кнопку той же строки (а не на body,
           откуда клавиатура снова начинала бы с начала). Ловушка Tab и так держит фокус в
           окне, но «отпущенный в никуда» фокус — это потерянное место в форме. */
        const near=e.target.closest(".builder-slot")?.querySelector("[data-slot-replace]")||$("builderSearch");
        e.target.blur();if(near)near.focus();
        return;
      }
      e.preventDefault();requestClosePostBuilder();return;
    }
    /* Выезжающая правая панель (узкие экраны, EPRightPanel) — лёгкая выдвижная палитра: Esc закрывает
       её ПОСЛЕ всех модалок и конструктора (они перекрывают панель и разобраны выше), но ДО снятия
       инструмента. isOpen сам гейтит по ширине, на широком экране не срабатывает. */
    if(rightPanel.isOpen()){rightPanel.close();return}
    if(workspacePanels.closeLeftDrawer())return;
    setTool("select");
  }
  /* ПОКА ОТКРЫТО ЛЮБОЕ МОДАЛЬНОЕ ОКНО — КЛАВИШИ ХОЛСТА НИЖЕ НЕ СРАБАТЫВАЮТ (одним условием в одном
     месте, а не правкой каждой клавиши). Иначе из окна «Данные КП» (и прочих) стрелки двигали бы
     выделенный пост, Delete удалял его (потеря данных, под подложкой не видно), Enter открывал
     конструктор, пробел включал «руку», B переключал подложку. anyModalOpen уже включает postModal,
     поэтому это же условие покрывает и конструктор (прежние !inBuilder ниже стали подстраховкой).
     Закрытие окон и выход из режима — выше, в разборе Esc; Enter/пробел на кнопках и details ВНУТРИ
     окна остаются родными (мы их не трогаем — просто выходим из обработчика холста). */
  if(anyModalOpen)return;
  if(e.key==="Enter"&&(state.tool==="wall"||state.tool==="roomline"))setTool("select");
  /* Delete удаляет выделенное вне ввода и конструктора. Группа {kind:"posts"} (поля id у неё нет) —
     одним removePosts (один шаг истории, Ctrl+Z вернёт все); одиночное выделение (.id есть) — прежним
     removeEntity. Backspace здесь НЕ удаляет намеренно: в проекте одиночного удаления на Backspace нет,
     а в ветке «Разметка» ниже он снимает последнюю точку контура — поведение не меняем. */
  /* К13 ч.1: в режиме «Правка комнат» Delete удаляет ТОЛЬКО выделенную вершину и НИКОГДА комнату
     (решение владельца 01.11) — EPRooms.tryDeleteSelectedVertex в режиме vertex всегда вернёт true
     (обработано: вершину убрали, отказали по проверке или вершина не выделена). Вне режима правки
     вернёт false — удаляем выделенную сущность (пост/группа/комната). e.repeat (зажатая клавиша) —
     одно нажатие, как у Esc выше: иначе автоповтор после удаления вершины добивал бы комнату. */
  if(e.key==="Delete"&&!typing&&!inBuilder){
    if(e.repeat)return;
    if(!tryDeleteSelectedVertex())deleteSelectedEntity();
  }
  /* Клавиатура для выделенного объекта (PLAN 4): Enter — конструктор поста, стрелки —
     сдвиг на шаг сетки (Shift — на 1px). Если ничего не выделено — стрелки двигают само поле. */
  if(!typing&&!inBuilder){
    if(state.selected){
      if(e.key==="Enter"&&state.selected.kind==="post"){e.preventDefault();openPostBuilder({placedId:state.selected.id});return}
      if(moveSelectedByKey(e)){e.preventDefault();return}
    }else if(!e.ctrlKey&&!e.metaKey&&!e.altKey&&/^Arrow(Left|Right|Up|Down)$/.test(e.key)){
      e.preventDefault();
      const step=e.shiftKey?200:80;
      if(e.key==="ArrowLeft")state.panX+=step;
      else if(e.key==="ArrowRight")state.panX-=step;
      else if(e.key==="ArrowUp")state.panY+=step;
      else if(e.key==="ArrowDown")state.panY-=step;
      applyView();scheduleSave();
      return;
    }
  }
  /* Backspace во время рисования разметки — снять последнюю точку (Esc — выход из режима) */
  if(e.key==="Backspace"&&state.tool==="roomline"&&!typing&&!inBuilder&&state.roomLinePoints.length){e.preventDefault();removeLastRoomLinePoint()}
  /* B — переключение видимости подложки (независимо от раскладки, по физической клавише) */
  if(e.code==="KeyB"&&!typing&&!inBuilder&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();cyclePlanVisibility()}
  /* F8/F9 — режимы черчения Орто/Сетка (Редизайн, ч.3). Переключают те же чекбоксы в строке под холстом
     через EPCanvasBar (одна логика, край не размножается). Те же гейты, что у B: не в поле ввода и не
     при открытой модалке (anyModalOpen уже отсеян return'ом выше — здесь страхуемся !typing&&!inBuilder,
     как соседние клавиши). preventDefault — у F8/F9 нет полезного браузерного действия, гасим. */
  if(e.key==="F8"&&!typing&&!inBuilder){e.preventDefault();canvasBar.toggleOrtho()}
  if(e.key==="F9"&&!typing&&!inBuilder){e.preventDefault();canvasBar.toggleGrid()}
  /* Горячие клавиши инструментов V/W/L/R/E (Редизайн, ч.4): выбирают инструмент ТЕМ ЖЕ путём, что клик по
     кнопке (setTool(data-tool) — одно правило, §7.1). По физической клавише (e.code), чтобы работало и в
     русской раскладке, как B. Те же гейты, что у B: не в поле ввода, не в конструкторе (модалки отсеяны
     return'ом выше), без Ctrl/Alt/Meta — иначе перехватывали бы Ctrl+V (вставка постов) и т.п. */
  const toolKey=!typing&&!inBuilder&&!e.ctrlKey&&!e.metaKey&&!e.altKey?leftPanel.toolForCode(e.code):"";
  if(toolKey){e.preventDefault();setTool(toolKey);return}
  /* F — вписать в экран (тот же fitToScreen, что кнопка #zoomFit). Гейты как у клавиш инструментов. */
  if(e.code==="KeyF"&&!typing&&!inBuilder&&!e.ctrlKey&&!e.metaKey&&!e.altKey){e.preventDefault();fitToScreen();return}
  /* Ctrl+S / Cmd+S — сохранить проект (тот же saveProject, что иконка в шапке). preventDefault гасит
     браузерное «Сохранить страницу». Работает и в полях ввода (глобальное сохранение); при открытой
     модалке не срабатывает — anyModalOpen отсёк выше. Shift/Alt не наши — отдаём браузеру. */
  if(e.code==="KeyS"&&(e.ctrlKey||e.metaKey)&&!e.altKey&&!e.shiftKey){e.preventDefault();saveProject();return}
  /* Пробел — режим «рука» для панорамы (курсор-подсказка). preventDefault, чтобы
     пробел не прокручивал страницу и не «нажимал» сфокусированную кнопку. */
  if(e.code==="Space"&&!typing&&!inBuilder){e.preventDefault();onSpaceKeydown()}   /* режим «рука» держит js/canvasInput.js — spaceDown и все его писатели/читатели там */
};
/* ---- Общий перехват ошибок (PLAN 7.2) ----
   Сегодняшний разбор показал, что необработанное исключение внутри рендера или
   промиса обрывает работу молча: интерфейс просто замирает на полпути, а
   пользователь видит «ничего не произошло». Ловим оба вида и показываем факт
   сбоя, полную диагностику оставляем в консоли. */
let _lastErr=0;
function reportFailure(what,err){
  console.error(what,err);
  const now=Date.now();
  if(now-_lastErr<3000)return;   /* не заваливаем всплывашками при каскаде ошибок */
  _lastErr=now;
  const msg=(err&&(err.message||err.reason?.message))||"";
  toast(msg?`Сбой: ${String(msg).slice(0,90)}`:"Произошёл сбой — подробности в консоли браузера");
}
window.addEventListener("error",e=>reportFailure("Необработанная ошибка:",e.error||e));
window.addEventListener("unhandledrejection",e=>reportFailure("Необработанный промис:",e.reason||e));

/* Сборка и открытие документов — КП и лист монтажника — вынесены в js/docs.js (EPDocs.attach, И1 кусок 3).
   Поднимаем ОДИН раз здесь, на самом низу файла: к этому моменту определены все зависимости, которые
   документы берут из app.js (смета, реквизиты, бланк компании, расчёт групп света) — нет TDZ. attach сам
   провязывает кнопки «Сформировать КП» (#pdfBtn) и «Лист монтажника» (#installSheetBtn) — как postBuilder
   провязывает #postModal, — и возвращает buildPostSheet/openInstallSheet: их дальше берёт окно поста
   (EPPostBuilder.attach ниже), поэтому docs.attach ОБЯЗАН стоять ПЕРЕД ним, иначе чтение этих const до
   инициализации дало бы ReferenceError (TDZ) при загрузке страницы. Чистые построители HTML уже в модулях
   (EPOfferPdf/EPInstallSheet/EPPlanLabels/EPSupplierSpec/EPExplodedView) — сюда приходят готовыми. */
/* Шапка (P1-1, EPTopbar.attach): строит строку «проект · № КП» справа (syncProjectName — ОДНО место
   правила текста, зовут его applyDocHeader/fillDocHeaderInputs) и ведёт меню «Документы» (открытие,
   клик вне, стрелки, aria). Поднимаем ДО EPDocs.attach и обёртки #pdfBtn ниже: обе пользуются topbar.
   Зависимости ($ и docHeader) к этому моменту объявлены (docHeader — hoisted-функция), TDZ нет. */
const topbar=EPTopbar.attach({$,docHeader});
topbar.syncProjectName();   /* показать строку сразу на загрузке, до первой правки полей */

/* Правая панель (Редизайн 2, EPRightPanel.attach): память «открыто/закрыто» секций (EPPrefs), строка
   «КП № …» в нижнем блоке «Итого» (syncKpNumber — из того же docHeader, что строка шапки, §7.1) и выезд
   панели на узких экранах (кнопка #rpToggle, Esc/клик вне — закрытие). Зависимости ($/docHeader/EPPrefs)
   к этому моменту объявлены (docHeader — hoisted, EPPrefs — глобальный namespace), TDZ нет. */
let lightingGroupsBaseline=[];
const lightingGroupsEditor=EPLightingGroupsEditor.attach({
  $,fieldMax:EPBuilderSlots.GROUP_NAME_MAX,
  locations:()=>state.floors.length>1?EPFloorLighting.locations(state):null,
  read:()=> (lightingGroupsBaseline=EPLightingGroupEdits.rows(state.posts,state.rooms,{
    keySlotKind,
    moduleLayout:post=>EPPosts.moduleLayout(post.mechanismIds,{product,mechanismSpan:spanForFrame(frameProduct(post.frameId))}),
    roleLabel:(role,item)=>controlPlaceKind(item)==="dimmer"?"":(EPLightingGroups.ROLE_LABELS[EPLightingGroups.roleOverrideOf({roleOverride:role})]||"")
  })),
  apply:changes=>{
    const posts=EPLightingGroupEdits.apply(state.posts,lightingGroupsBaseline,changes,keySlotKind);
    if(!posts)return false;
    if(posts!==state.posts){
      state.posts=posts;
      hideHover();renderPosts();renderGroupLinks();renderProperties();renderSummary();
      // renderPosts заменяет значки. Восстанавливаем отметки и цены всех связанных постов.
      postCompare.render();
      // persistProject сам сообщает об ошибках и сохранении без подложки.
      Promise.resolve(persistProject()).then(result=>{
        if(result==="full")toast("Группы света сохранены");
      });
    }
    return true;
  }
});

const workspacePanels=EPWorkspacePanels.attach({$,EPPrefs});
const rightPanel=EPRightPanel.attach({$,docHeader,EPPrefs});
rightPanel.syncKpNumber();   /* показать «КП № …» сразу на загрузке, тем же путём, что и строку шапки */

/* Строка под холстом (Редизайн, ч.3, EPCanvasBar.attach): горячие клавиши F8/F9 переключают ТЕ ЖЕ
   чекбоксы режимов черчения (#orthoToggle/#snapGridToggle) и шлют 'change', чтобы сработал уже
   навешенный onchange (state + сохранение). Гейты «не в поле/не в модалке» остаются в keydown ниже —
   модуль их не дублирует. Зависит только от $, TDZ нет. */
const canvasBar=EPCanvasBar.attach({$});

/* Левая панель (Редизайн, ч.4, EPLeftPanel.attach): память «открыто/закрыто» секций (EPPrefs), статус
   «Исходного плана» справа в заголовке и его автосворачивание при «загружен · масштаб задан» (planState
   отдаёт текущее loaded/scaled/token из state). Горячие клавиши инструментов V/W/L/R/E разбирает keydown
   ниже через leftPanel.toolForCode. Зависит от $/EPPrefs/state — к этому моменту объявлены, TDZ нет. */
const leftPanel=EPLeftPanel.attach({$,EPPrefs,
  planState:()=>{
    const target=EPFloorSettings.settings(state);
    return {loaded:target===state?!!state.planLoaded:!!target.plan,scaled:!!target.pxPerMeter,token:state.planToken||0}
  }});

const {buildPostSheet,openInstallSheet}=EPDocs.attach({
  $,STANDARD_LABEL,assembledPostHtml,assembledPostSpec,buildEstimate,canvas,companyLogo,companySignature,
  companyStamp,companyTerms,displayCurrency,displayRate,docHeader,esc,frameProduct,installSheetOptions,
  keySlotKind,lightingHtml,lightingRowsFor,mechanismSpan,money,moneyShown,openInstallSheetWindow,postComposition,
  postCost,postTotalCost,postsForGroupLinks,product,productImage,projectLighting,roomDisplayArea,roomNamePoint,scheduleSave,spanForFrame,state,toast,
  onOfferGenerated:()=>{topbar.syncProjectName();rightPanel.syncKpNumber();}
});

/* Окно поста (конструктор) вынесено в js/postBuilder.js (И1, шаг 3). Поднимаем его ОДИН раз здесь, на
   самом низу файла, — к этому моменту определены все зависимости, которые окно берёт из app.js (нет TDZ),
   а init() ниже уже вправе звать renderPostSlotCountSelect. attach провязывает кнопки #postModal внутри
   себя (как EPWallScope.create) и возвращает функции, которые app.js зовёт сам: openPostBuilder
   (renderTemplates/renderPosts/renderProperties/keydown), renderPostSlotCountSelect (init),
   requestClosePostBuilder (keydown). Плюс builderRoomFilter — его app.js напрямую не зовёт, но передаёт
   в оставшийся здесь общий frameFacingHintText (тот же, что у «Подобрать накладку»), который обращается к
   builderRoomFilter; функция переехала в модуль, поэтому берём её обратно отсюда. */
const {openPostBuilder,renderPostSlotCountSelect,requestClosePostBuilder,builderRoomFilter}=EPPostBuilder.attach({
  $,STANDARD_GENITIVE,STANDARD_LABEL,WALL_STEP_LABEL,askWallScope,assembledPostHtml:builderAssembledPostHtml,
  backlightCatalogOptions,backlightRowSummary,bindProductPictureFallbacks,buildPostSheet,byKind,canvas,
  compatibleMechanisms,controlPlaceKind,defaultPostName,displayCurrency,displayRate,enhancePicker,esc,findByExactCode,frameFacingEmptyText,
  frameFacingHintText,frameFacingLabels,frameFacingList,frameFacingSelectionLabels,frameOptions,frameProduct,
  frameSlotCount,frameSlotOptions,innardsEmptyText,installSheetOptions,isBareMechanism,isControlPlaceItem,keySlotKind,
  lightingFor,lightingHtml,lightingRowSummary,lightingRowsFor,mechanismModulesTotal,mechanismSpan,spanForFrame,
  moduleWord,money,moneyShown,openInstallSheet,openInstallSheetWindow,postComposition,postTotalCost,preferOwnFrame,
  product,productMoney,productPicture,productSeries,renderAll,renderLightingSchemeSelect,
  renderProperties,renderSummary,renderTemplates,roomCatalogFilter,socketBox,state,
  toast,uid,updateStatus
});

/* Распознавание и разметка помещений вынесены в js/roomDetect.js (И1, последний кусок). Поднимаем
   ОДИН раз здесь и ОБЯЗАТЕЛЬНО ДО EPCanvasInput.attach: ввод на холсте берёт из ctx addRoomLinePoint
   (клик инструментом «Разметка»), а он теперь const из этого attach — окажись он позже, чтение имени
   при сборке ctx холста дало бы ReferenceError (TDZ) на загрузке. attach сам вешает превью-обработчик
   разметки (canvas pointermove) и кнопки распознавания/сборки и возвращает то, что app.js зовёт сам:
   drawRoomLines (renderAll/restoreProject), addRoomLinePoint (уходит в EPCanvasInput.attach),
   finishRoomLineChain (clearBtn), removeLastRoomLinePoint (keydown Backspace) и buildRoomsFromLines
   (его зовёт оставшийся в app.js scheduleRoomsFromLines: гейт автосейва _autosaveOn делит его со
   scheduleSave, поэтому scheduleRoomsFromLines остался в app.js). renderRooms передаём ЛЕНИВОЙ стрелкой:
   сам он — const из EPRooms.attach ниже, на момент вызова ещё не инициализирован; разметка зовёт его
   лишь при действии пользователя, когда const уже готов (TDZ нет). */
const {addRoomLinePoint,drawRoomLines,finishRoomLineChain,removeLastRoomLinePoint,buildRoomsFromLines}=EPRoomDetect.attach({
  flushPendingRoomBuild,selectFloor:id=>floorUI.highlight(id),
  $,SVG_NS,canvas,canvasScroll,clientToWorld,markCanvasUsed,persistProject,planLostDuringOp,refreshAfterRoomAssignments,
  renderAll,renderRooms:()=>renderRooms(),roomLabelPoint,roomNamePoint,scheduleRoomsFromLines,scheduleSave,
  showTraceProgress,state,toast,uid,updateStatus,wallRadiusFor
});

/* Сообщения с крестиком (EPNotices, Б9/2б) и оркестратор предупреждения о стене (К4в, весь в roomWalls.js).
   Нужны ДО EPCanvasInput.attach: warnWallMismatch пробрасывается в ctx трёх жестов (ниже и addPending). */
const notices=EPNotices.attach({host:$("notices"),doc:document});
const {warnWallMismatch}=EPRoomWalls.attach({state,notices,EPPosts,renderAll,renderSummary,renderProperties,persistProject});
/* Ввод на холсте (клики, перенос, панорама, зум) вынесен в js/canvasInput.js (И1, кусок 4). Поднимаем
   его ОДИН раз здесь и ОБЯЗАТЕЛЬНО ДО EPRooms.attach: слой комнат ниже берёт из ctx makeDraggable и
   placePendingAtEvent, а они теперь const из этого attach — окажись он позже, чтение этих имён при
   сборке ctx комнат дало бы ReferenceError (TDZ) на загрузке. attach сам провязывает обработчики холста
   (canvas.onclick, слушатели окна вида, keyup/blur пробела) и возвращает то, что app.js зовёт сам:
   makeDraggable (его зовёт compactIcon и передаёт дальше в EPRooms.attach), placePendingAtEvent
   (тоже уходит в EPRooms.attach — клик по табличке в размещении), onSpaceKeydown (его зовёт keydown-
   диспетчер на пробеле). renderRooms передаём ЛЕНИВОЙ стрелкой: сам он — const из EPRooms.attach ниже,
   на момент этого вызова ещё не инициализирован; makeDraggable зовёт его лишь при переносе (finishDrag),
   когда const уже готов, поэтому стрелка вычисляет ссылку в момент вызова, а не сборки ctx (TDZ нет). */
const {makeDraggable,placePendingAtEvent,onSpaceKeydown,canvasPointer}=EPCanvasInput.attach({
  $,finishPostMove,addPending,addRoomLinePoint,addScalePoint,addWallPoint,applySelectionClasses,applyView,beginGesture,
  buildSpaceComponents,canvas,canvasScroll,clientToWorld,endGesture,ensureSelectTool,getRoomForPoint,hideHover,markCanvasUsed,
  tightestRoomAtPoint,refreshAfterRoomAssignments,removeEntity,renderAll,renderGroupLinks,renderProperties,
  renderRooms:()=>renderRooms(),renderSummary,scheduleSave,selectEntity,setTool,state,toast,uid,
  updateObjectRoom,updateStatus,view,warnWallMismatch,zoomBy,
  onPostShiftClick:id=>{if(typeof postCompare!=="undefined"&&postCompare)postCompare.togglePin(id)}
});

/* Подмена накладки готового поста под варианты отделки комнаты (К8а, И2) — js/postVariant.js. Поднимаем
   ДО EPPostCopyUi.attach и addPending: обе зовут возвращённую frameForRoomPlacement (копирование и
   «Разместить» подменяют накладку ОДНИМ правилом, §7.1). Зависимости — общий с окном поста отбор, что
   остался в app.js (roomCatalogFilter/preferOwnFrame/подбор накладок); к низу файла все объявлены (TDZ нет). */
const {frameForRoomPlacement}=EPPostVariant.attach({
  byKind,compatibleMechanisms,frameFacingSelectionLabels,frameProduct,frameSlotCount,
  mechanismSpan,moduleWord,preferOwnFrame,product,productSeries,roomCatalogFilter,spanForFrame
});

/* Копирование/вставка постов (Б9, И2) вынесено в js/postCopyUi.js. Поднимаем ПОСЛЕ EPCanvasInput.attach:
   pastePosts берёт последнюю позицию курсора функцией canvasPointer() из его attach. Прочие зависимости —
   top-level app.js (frameForRoomPlacement/getRoomForPoint/clientToWorld/uid/state/toast/render*) — к этому
   моменту уже объявлены. Возвращённые copyPosts/pastePosts/copyBufferFilled зовёт document.onkeydown выше:
   он — отложенный обработчик, на момент его присваивания эти const ещё в TDZ, но вызывается он уже после. */
const {copyPosts,pastePosts,copyBufferFilled,remapClipboard}=EPPostCopyUi.attach({
  applySegmentWallToPosts,buildSpaceComponents,canvasPointer,clientToWorld,frameForRoomPlacement,getRoomForPoint,notices,renderAll,renderProperties,renderSummary,state,toast,uid,warnFinishMismatch,warnWallMismatch
});

/* Слой комнат (таблички, контуры, правка вершин) вынесен в js/rooms.js (И1, кусок 2). Поднимаем его
   ОДИН раз здесь, на самом низу файла, рядом с окном поста: к этому моменту определены все зависимости,
   которые слой берёт из app.js (нет TDZ), а init() ниже уже вправе звать renderRooms через renderAll.
   attach возвращает функции, которые app.js зовёт сам: renderRooms (init/renderAll и обработчики через
   refreshAfterRoomAssignments), relabelContourRooms (restoreProject — миграция открываемого проекта),
   updateRoomLabelText (flushRoomDraft). Правку вершин attach держит внутри — её зовёт только renderRooms. */
const {renderRooms,relabelContourRooms,updateRoomLabelText,tryDeleteSelectedVertex}=EPRooms.attach({
  drawRoomLines,
  $,SVG_NS,beginGesture,canvas,clientToWorld,endGesture,esc,formatArea,getObjectsInRoom,makeDraggable,onRoomEdgeClick:toggleRoomEdgeWall,persistProject,placePendingAtEvent,
  refreshAfterRoomAssignments,removeEntity,roomAreaM2,roomDisplayArea,roomLabelPoint,roomNamePoint,
  selectEntity,state,toast,updateStatus
});

/* Проект в файл — скачать/открыть/новый (EPProjectFile.attach). Поднимаем ОДИН раз здесь, на самом
   низу: к этому моменту определены projectSnapshot/loadProjectIntoUi/docHeader (нет TDZ), а init ниже
   уже вправе звать setCleanBaseline. attach сам провязывает три кнопки шапки и окно подтверждения;
   возвращает setCleanBaseline — его зовёт init на чистом старте. readTemplates/writeTemplates — та же
   память шаблонов, что у DataService (ep_post_templates): читаем из уже загруженного state.templates,
   пишем в тот же ключ (в прототипе DataService.mock держит шаблоны там). */
const {setCleanBaseline}=EPProjectFile.attach({
  $,projectSnapshot,loadProject:loadProjectIntoUi,docHeader,toast,
  beforeOpen:()=>{
    flushPendingRoomBuild();
    if(!_saveTimer)return;
    clearTimeout(_saveTimer);_saveTimer=null;
    return scheduleSave;
  },
  onCleared:()=>{incompleteSave=false;},
  readTemplates:()=>state.templates,
  writeTemplates:list=>{
    if(typeof DataService!=="undefined"&&DataService&&typeof DataService.importTemplates==="function")
      DataService.importTemplates(list);
    else{try{localStorage.setItem("ep_post_templates",JSON.stringify(list))}catch(e){/* квота */}}
  }
});

/* Окно «Данные проекта и КП» (EPProjectSetup.attach, решение владельца 20.10). Провязывает кнопку шапки
   «Данные КП», «Готово», крестик и клик мимо внутри себя; возвращает maybeOpenKpSetup (его зовёт init на
   чистом старте — окно открывается само только когда проекта нет) и closeKpSetup (его зовёт Esc-диспетчер
   выше: const инициализирован к моменту нажатия клавиши, TDZ нет). Поля окна читают/пишут прежние функции
   app.js по id — тут только показ/скрытие окна. */
const {close:closeKpSetup,maybeOpenOnLoad:maybeOpenKpSetup}=EPProjectSetup.attach({$});

/* Окно «Прайс по шаблону» (К9 ч.3, EPPriceCheckUi.attach). Строит окно, вешает кнопку шапки
   (#priceTemplateBtn), «Скачать шаблон» и «Проверить файл» (чтение .xls через SheetJS — внутри модуля);
   возвращает close для Esc-диспетчера выше. Каталог/проект модуль не трогает — он их не знает. */
const {close:closePriceCheck}=EPPriceCheckUi.attach({$,esc,openBtnId:"priceTemplateBtn"});
const userGuide=typeof EPUserGuide!=="undefined"?EPUserGuide.attach({$,esc,EPPrefs,toast}):{open(){},close(){},isOpen(){return false}};

/* Галка «рассчитать кратно упаковке» (К6, EPPackMultiple.attach). Поднимаем здесь, внизу: к этому
   моменту определены EP_DATA и scheduleSave (нет TDZ), а restoreProject (выше) зовёт возвращённую
   syncPackMultiple при загрузке проекта — к моменту вызова const уже инициализирован (init ниже).
   Логики округления тут нет — она в EPPackRound/specExcel; attach лишь связывает галку с настройкой. */
const {syncPackMultiple}=EPPackMultiple.attach({$,EP_DATA,scheduleSave,renderSummary});

/* Книга клиентов (А7, EPClientBook.attach). Запоминает заказчика (реквизиты + общая скидка) по ФИО в
   EPPrefs и при выборе из прошлых подставляет его данные. Логика — в модуле; сюда передаём прежние
   двери: applyTerms (скидка → поле+settings+смета) и fillCustomer (реквизиты заказчика из {values,show}),
   чтобы второй копии правил не завелось. */
EPClientBook.attach({$,EP_DATA,EPPrefs,applyTerms,esc,
  fillCustomer:src=>fillReqBlock("customer",EPDocRequisites.CUSTOMER_FIELDS,src)});

/* Сравнение закреплённых карточек постов (Блок 4.1, EPPostCompare.attach). */
const postCompare=EPPostCompare.attach({
  $,state,canvas,esc,money,moneyShown,
  postNumberLabel,postComposition,postTotalCost,
  projectLighting,lightingRowsFor,assembledPostHtml,
  selectEntity,openPostBuilder,
  crossKeyOf:raw=>EPLightingGroups.crossGroupKey(raw),
  onChange:()=>renderProperties()
});

const planUnderlayControls=EPPlanUnderlay.attach({$,apply:box=>{
  const target=EPFloorSettings.settings(state),placed=EPFloorSettings.worldBox(state,box);
  if(!placed){toast("Слишком большой сдвиг подложки");return}
  if(target!==state){
    if(!target.plan)return;
    target.planBox=placed;floorUI.render();persistProject();return;
  }
  if(!state.planLoaded)return;
  state.planBox=placed;
  floorUI.syncUnderlay(true);
  applyPlanRotation();
  renderAnnotations();
  persistProject();
}});

const floorUI=EPFloors.attach({$,state,canvas,canvasScroll,clientToWorld,setView,updateZoomUi,
  flushPendingRoomBuild,setTool,toast,markCanvasUsed,fitToScreen,scheduleSave,persistProject,updateStatus,
  controls:planUnderlayControls,renderScaleRuler,flushRoomDraft,finishRoomLineChain,drawRoomLines,drawWalls,
  promote:f=>{clearAnnotations();bumpPlanToken();EPFloorSettings.promote(state,f,applyPlanUnderlay)},
  syncSettings:force=>{
    floorUI.syncUnderlay(force);
    if(force){
      showClearPlanConfirm(false);
      if(state.floors.length)leftPanel.primePlanSection();
      updateScaleUi();updatePlanUi();applyPlanVisibility();syncRotationUi();
    }
  },
  finish:()=>{applyPlanRotation();updateScaleUi();renderAnnotations();updatePlanUi();
    renderAll();renderProperties();renderSummary();persistProject()}
});
new ResizeObserver(applyGridStyle).observe(canvasScroll);
if(typeof window!=="undefined"&&window.addEventListener){
  window.addEventListener("beforeunload",e=>{
    flushPendingSave();
    if(incompleteSave||ProjectStore.isPending()){
      e.preventDefault();
      e.returnValue="";
    }
  });
  window.addEventListener("pagehide",flushPendingSave);
}
if(typeof document!=="undefined"&&document.addEventListener){
  document.addEventListener("visibilitychange",()=>{if(document.visibilityState==="hidden")flushPendingSave()});
}
init().catch(e=>reportFailure("Инициализация не завершилась:",e));
})();

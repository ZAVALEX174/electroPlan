/* Добавление этажа. Черновик живёт в диалоге до подтверждения, импорт идёт через общий EPPlanImport. */
(function(){
"use strict";
let active=null;
function open(defaultName="Этаж 2"){
  if(active)active();
  const previous=document.activeElement;
  const dialog=document.createElement("dialog");
  dialog.id="floorDialog";
  dialog.className="ep-floor-dialog open";
  dialog.setAttribute("aria-labelledby","floorDialogTitle");
  dialog.setAttribute("aria-describedby","floorDialogDescription");
  dialog.innerHTML=`
    <form class="ep-floor-form" novalidate>
      <header class="ep-floor-header">
        <div><span class="eyebrow">Планы объекта</span><h2 id="floorDialogTitle">Добавить этаж</h2></div>
        <button type="button" class="modal-close" data-close aria-label="Закрыть">×</button>
      </header>
      <p class="ep-floor-description" id="floorDialogDescription">Новый этаж появится рядом с существующим планом. Подложку можно добавить сейчас или продолжить без неё.</p>
      <label class="ep-floor-name">Название этажа<input data-name type="text" maxlength="100" required autocomplete="off" placeholder="Например, Второй этаж"></label>
      <div class="ep-floor-drop" data-drop>
        <input data-file type="file" hidden>
        <div class="ep-floor-drop-icon" aria-hidden="true">＋</div>
        <strong>Перетащите файл плана сюда</strong>
        <span>или</span>
        <button class="btn" data-choose type="button">Выбрать файл</button>
        <small data-formats></small>
      </div>
      <figure class="ep-floor-preview" data-preview hidden>
        <img data-image alt="Предварительный просмотр подложки этажа">
        <figcaption><strong data-label></strong><span data-dimensions></span></figcaption>
      </figure>
      <div class="ep-floor-page" data-page hidden>
        <label>Страница PDF<select data-page-number></select></label>
        <button class="btn" type="button" data-page-confirm>Выбрать страницу</button>
        <button class="btn ghost" type="button" data-page-cancel>Отменить импорт</button>
      </div>
      <p class="ep-floor-status" data-status role="status" aria-live="polite"></p>
      <p class="ep-floor-error" data-error role="alert" hidden></p>
      <footer class="ep-floor-footer">
        <button class="btn ghost" data-close type="button">Отмена</button>
        <button class="btn" data-blank type="button">Создать без подложки</button>
        <button class="btn primary" data-add type="submit" disabled>Добавить</button>
      </footer>
    </form>`;
  const find=name=>dialog.querySelector(`[data-${name}]`);
  const nameInput=find("name"),fileInput=find("file"),drop=find("drop");
  const add=find("add"),blank=find("blank"),choose=find("choose"),status=find("status"),error=find("error");
  nameInput.value=String(defaultName||"Этаж 2").slice(0,100);
  const importer=window.EPPlanImport;
  fileInput.accept=importer?.acceptAttr||"image/*,.pdf,.dxf,.dwg";
  find("formats").textContent=importer?.formatsHint||"Изображение, PDF, DXF или DWG";
  let selected=null,busy=false,closed=false,generation=0,pdfResolve=null;
  const result=new Promise(resolve=>{
    const finish=value=>{
      if(closed)return;
      closed=true;generation++;
      if(pdfResolve){pdfResolve(null);pdfResolve=null}
      if(active===cancel)active=null;
      if(dialog.open)dialog.close();
      dialog.remove();
      if(previous?.isConnected)previous.focus({preventScroll:true});
      resolve(value);
    };
    function cancel(){finish(null)}
    active=cancel;
    const setError=message=>{error.textContent=message||"";error.hidden=!message};
    const setBusy=value=>{
      busy=value;choose.disabled=value;blank.disabled=value;fileInput.disabled=value;
      add.disabled=value||!selected;
      drop.setAttribute("aria-busy",String(value));
    };
    function validName(){
      const name=nameInput.value.trim();
      if(name)return name;
      setError("Укажите название этажа");nameInput.setAttribute("aria-invalid","true");nameInput.focus();return null;
    }
    function confirm(withPlan){
      if(busy)return;
      const name=validName();
      if(!name)return;
      if(withPlan&&!selected){setError("Выберите файл плана или создайте этаж без подложки");return}
      finish(withPlan?{name,...selected}:{name,plan:null,label:"",width:0,height:0});
    }
    function selectPdfPage(total){
      return new Promise(resolve=>{
        pdfResolve=resolve;
        const page=find("page"),select=find("page-number");
        select.replaceChildren();
        for(let i=1;i<=total;i++){
          const option=document.createElement("option");option.value=String(i);option.textContent="Страница "+i;select.appendChild(option);
        }
        page.hidden=false;status.textContent="Выберите страницу, на которой расположен этаж";
        const done=value=>{page.hidden=true;pdfResolve=null;resolve(value)};
        find("page-confirm").onclick=()=>done(Number(select.value));
        find("page-cancel").onclick=()=>done(null);
        select.focus();
      });
    }
    async function importFile(file){
      if(!file||busy)return;
      const token=++generation;
      selected=null;setError("");find("preview").hidden=true;
      find("image").removeAttribute("src");setBusy(true);status.textContent="Подготавливаем подложку…";
      try{
        if(!importer?.importFile)throw new Error("Импорт плана недоступен. Обновите страницу и повторите загрузку");
        const imported=await importer.importFile(file,{selectPdfPage});
        if(closed||token!==generation)return;
        if(typeof imported.dataUrl!=="string"||!/^data:image\//i.test(imported.dataUrl))throw new Error("Не удалось подготовить изображение плана");
        const image=new Image();
        await new Promise((ok,fail)=>{image.onload=ok;image.onerror=()=>fail(new Error("Не удалось отобразить подложку"));image.src=imported.dataUrl});
        if(closed||token!==generation)return;
        if(!image.naturalWidth||!image.naturalHeight)throw new Error("Размер изображения плана не определён");
        selected={plan:imported.dataUrl,label:file.name,width:image.naturalWidth,height:image.naturalHeight};
        find("image").src=selected.plan;
        find("label").textContent=selected.label;
        find("dimensions").textContent=`${selected.width} × ${selected.height} пикселей`;
        find("preview").hidden=false;status.textContent="Подложка готова к добавлению";
      }catch(reason){
        if(closed||token!==generation)return;
        if(reason?.name==="AbortError")status.textContent="Импорт отменён. Можно выбрать другой файл";
        else{status.textContent="";setError(reason?.message||"Не удалось загрузить план. Попробуйте другой файл")}
      }finally{
        if(!closed&&token===generation){setBusy(false);fileInput.value=""}
      }
    }
    dialog.querySelector("form").onsubmit=e=>{e.preventDefault();confirm(true)};
    dialog.querySelectorAll("[data-close]").forEach(button=>button.onclick=cancel);
    blank.onclick=()=>confirm(false);choose.onclick=()=>fileInput.click();
    fileInput.onchange=()=>importFile(fileInput.files?.[0]);
    nameInput.oninput=()=>{nameInput.removeAttribute("aria-invalid");setError("")};
    dialog.addEventListener("cancel",e=>{e.preventDefault();cancel()});
    dialog.addEventListener("keydown",e=>e.stopPropagation());
    dialog.addEventListener("close",()=>{if(!closed)cancel()});
    dialog.addEventListener("click",e=>{if(e.target===dialog){const rect=dialog.getBoundingClientRect();if(e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)cancel()}});
    drop.addEventListener("dragover",e=>{e.preventDefault();e.stopPropagation();if(!busy){drop.classList.add("dragging");if(e.dataTransfer)e.dataTransfer.dropEffect="copy"}});
    drop.addEventListener("dragleave",e=>{if(!drop.contains(e.relatedTarget))drop.classList.remove("dragging")});
    dialog.addEventListener("drop",e=>{
      e.preventDefault();e.stopPropagation();drop.classList.remove("dragging");
      if(busy)return;
      const files=e.dataTransfer?.files;
      if(files?.length!==1){setError("Для одного этажа выберите один файл плана");return}
      importFile(files[0]);
    });
    dialog.addEventListener("dragover",e=>{e.preventDefault();e.stopPropagation()});
  });
  document.body.appendChild(dialog);
  dialog.showModal();nameInput.focus();nameInput.select();
  return result;
}
window.EPFloorDialog={open};
})();

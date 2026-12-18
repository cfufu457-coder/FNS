/* Desktop extension manager, backed only by the trusted Rust module catalog. */
(() => {
  'use strict';
  if(!window.fnsWin.desktopSlim)return;
  const valid=id=>typeof id==='string'&&/^[a-z0-9_]{1,64}$/.test(id);
  const disabled=()=>Array.isArray(db?.settings?.disabledExtensions)?db.settings.disabledExtensions:[];
  window.fnsExtensions=Object.freeze({enabled:id=>!disabled().includes(id)});
  const copy={
    ru:['Расширения','Дополнительные инструменты для досок. Браузер и базовое рисование всегда доступны.','Закрыть','Загрузка…','Не удалось открыть список расширений. Закрой окно и попробуй снова.','Рисование со слоями','Окна отключённых расширений скрываются, но не удаляются.','Список расширений заполнен.','Нет установленных расширений.'],
    en:['Extensions','Optional board tools. Browser and basic drawing are always available.','Close','Loading…','Could not load extensions. Close and reopen this window to retry.','Layered drawing','Disabled extensions hide their windows without deleting their data.','The extension list is full.','No extensions installed.']
  };
  const labels=()=>copy[document.documentElement.lang]||copy.en;
  const make=(tag,cls)=>{const n=document.createElement(tag);if(cls)n.className=cls;return n;};
  function init(){
    const refs=[];
    const d=make('dialog');d.id='fnsExtensionsDialog';d.setAttribute('aria-labelledby','fnsExtensionsTitle');
    const header=make('header'),h=make('h2'),close=make('button','btn'),about=make('p'),help=make('p'),list=make('div'),status=make('p');
    h.id='fnsExtensionsTitle';close.type='button';close.addEventListener('click',()=>d.close());
    status.setAttribute('role','status');list.id='fnsExtensionsList';header.append(h,close);d.append(header,about,list,help,status);
    document.body.append(d);
    let kinds=null,reason=3,limitReached=false;
    const slot=(node,i)=>refs.push([node,i]);slot(h,0);slot(about,1);slot(close,2);slot(help,6);
    function paint(){
      const t=labels();
      for(const [node,i] of refs)node.textContent=t[i];
      status.textContent=reason!==null?t[reason]:limitReached?t[7]:'';
      list.replaceChildren();
      for(const kind of kinds||[]){
        const row=make('label','fns-extension-row'),title=make('span'),toggle=make('input');
        title.textContent=kind.kind==='raster_editor'?t[5]:kind.title;
        toggle.type='checkbox';toggle.checked=window.fnsExtensions.enabled(kind.kind);toggle.dataset.extension=kind.kind;
        toggle.addEventListener('change',()=>{
          if(!started||closing){toggle.checked=window.fnsExtensions.enabled(kind.kind);return;}
          const next=new Set(disabled());
          if(toggle.checked)next.delete(kind.kind);else next.add(kind.kind);
          limitReached=next.size>128;
          status.textContent=limitReached?t[7]:'';
          if(limitReached){toggle.checked=true;return;}
          if(next.size)db.settings.disabledExtensions=[...next];else delete db.settings.disabledExtensions;
          persistDb();
          window.fnsCanvasModules?.syncExtensions();
        });
        row.append(title,toggle);list.append(row);
      }
    }
    let opener;
    async function open(event){
      if(d.open)return;
      opener=event.currentTarget;kinds=null;reason=3;paint();d.showModal();
      try{
        const result=await window.fnsWin.canvas({op:'catalog'});
        if(!Array.isArray(result?.kinds))throw Error('catalog');
        kinds=result.kinds.filter(x=>valid(x?.kind)&&typeof x.title==='string');
        reason=kinds.length?null:8;
      }catch{reason=4;}
      paint();
    }
    d.addEventListener('close',()=>opener?.focus({preventScroll:true}));
    for(const [before,id] of [['themeBtnHub','fnsExtensionsHub'],['themeBtn','fnsExtensionsBoard']]){
      const target=document.getElementById(before);if(!target)continue;
      const button=make('button','btn fns-extensions-launch');
      button.type='button';button.id=id;button.setAttribute('aria-haspopup','dialog');button.addEventListener('click',open);
      target.before(button);slot(button,0);
    }
    new MutationObserver(paint).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});paint();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();

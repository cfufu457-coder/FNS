/* Desktop extension manager, backed only by the trusted Rust module catalog. */
(() => {
  'use strict';
  if(!window.fnsWin.desktopSlim)return;
  const valid=id=>typeof id==='string'&&/^[a-z0-9_]{1,64}$/.test(id);
  const disabled=()=>Array.isArray(db?.settings?.disabledExtensions)?db.settings.disabledExtensions:[];
  window.fnsExtensions=Object.freeze({enabled:id=>!disabled().includes(id)});
  const copy={
    ru:['Модули','Дополнительные инструменты для досок. Браузер и базовое рисование всегда доступны.','Закрыть','Загрузка…','Не удалось открыть список модулей. Закрой окно и попробуй снова.','Рисование со слоями','Окна отключённых модулей скрываются, но не удаляются.','Список модулей заполнен.','Нет установленных модулей.'],
    en:['Modules','Optional board tools. Browser and basic drawing are always available.','Close','Loading…','Could not load modules. Close and reopen this window to retry.','Layered drawing','Disabled modules hide their windows without deleting their data.','The module list is full.','No modules installed.']
  };
  const labels=()=>copy[document.documentElement.lang]||copy.en;
  const make=(tag,cls)=>{const n=document.createElement(tag);if(cls)n.className=cls;return n;};
  function init(){
    const panel=document.getElementById('navPanel'),items=document.getElementById('navItems');
    const settings=document.getElementById('navSettings'),settingsPanel=document.getElementById('themePanel');
    const extensions=make('button');extensions.type='button';extensions.id='fnsSidebarExtensions';
    const icon=make('span','nav-icon'),title=make('span');icon.setAttribute('aria-hidden','true');
    window.fnsIcons.set(icon,'grid');extensions.append(icon,title);items.append(extensions);
    const page=make('section');page.id='fnsSidebarExtensionPage';page.hidden=true;
    extensions.setAttribute('aria-controls',page.id);
    settings.setAttribute('aria-controls',settingsPanel.id);
    document.getElementById('fnsThemeLaunch')?.setAttribute('aria-controls','fnsThemeDialog');
    const about=make('p'),help=make('p'),list=make('div'),status=make('p');
    status.setAttribute('role','status');list.id='fnsExtensionsList';page.append(about,list,help,status);
    panel.append(settingsPanel,page);
    let kinds=null,reason=3,limitReached=false,loadId=0;
    function updateText(){
      const t=labels();
      title.textContent=t[0];about.textContent=t[1];help.textContent=t[6];
    }
    function paint(){
      const t=labels();updateText();
      status.textContent=reason!==null?t[reason]:limitReached?t[7]:'';
      list.replaceChildren();
      for(const kind of kinds||[]){
        const row=make('label','fns-extension-row'),name=make('span'),toggle=make('input');
        name.textContent=kind.kind==='raster_editor'?t[5]:kind.title;
        toggle.type='checkbox';toggle.checked=window.fnsExtensions.enabled(kind.kind);toggle.dataset.extension=kind.kind;
        toggle.addEventListener('change',()=>{
          if(!started||closing){toggle.checked=window.fnsExtensions.enabled(kind.kind);return;}
          const next=new Set(disabled());
          if(toggle.checked)next.delete(kind.kind);else next.add(kind.kind);
          limitReached=next.size>128;
          status.textContent=limitReached?t[7]:'';
          if(limitReached){toggle.checked=true;return;}
          if(next.size)db.settings.disabledExtensions=[...next];else delete db.settings.disabledExtensions;
          persistDb();window.fnsCanvasModules?.syncExtensions();
        });
        row.append(name,toggle);list.append(row);
      }
    }
    function hideExtensions(){
      page.hidden=true;loadId++;extensions.setAttribute('aria-expanded','false');
    }
    async function showExtensions(){
      closeTheme();
      if(!page.hidden){hideExtensions();return;}
      page.hidden=false;extensions.setAttribute('aria-expanded','true');
      const seq=++loadId;kinds=null;reason=3;limitReached=false;paint();
      try{
        const result=await window.fnsWin.canvas({op:'catalog'});
        if(seq!==loadId)return;
        if(!Array.isArray(result?.kinds))throw Error('catalog');
        kinds=result.kinds.filter(x=>valid(x?.kind)&&typeof x.title==='string');
        reason=kinds.length?null:8;
      }catch{if(seq!==loadId)return;reason=4;}
      paint();
    }
    function sync(){
      if(panel.hidden){closeTheme();hideExtensions();}
      settings.setAttribute('aria-expanded',String(!panel.hidden&&settingsPanel.classList.contains('show')));
    }
    extensions.addEventListener('click',e=>{e.stopPropagation();void showExtensions();});
    settings.addEventListener('click',()=>hideExtensions());
    new MutationObserver(sync).observe(panel,{attributes:true,attributeFilter:['hidden']});
    new MutationObserver(sync).observe(settingsPanel,{attributes:true,attributeFilter:['class']});
    new MutationObserver(paint).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    paint();sync();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();

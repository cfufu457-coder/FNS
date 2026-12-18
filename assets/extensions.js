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
    const sidebar=make('aside');sidebar.id='fnsDesktopSidebar';
    const handle=make('button');handle.type='button';handle.id='fnsSidebarHandle';
    handle.setAttribute('aria-controls','fnsSidebarDrawer');
    const drawer=make('div');drawer.id='fnsSidebarDrawer';
    const header=make('header','fns-sidebar-head'),title=make('strong'),close=make('button','btn');
    close.type='button';close.id='fnsSidebarClose';header.append(title,close);
    const actions=make('nav','fns-sidebar-actions'),action=(id,icon)=>{
      const b=make('button','btn');b.type='button';b.id=id;
      const glyph=make('span','fns-sidebar-icon');glyph.setAttribute('aria-hidden','true');
      window.fnsIcons?.set(glyph,icon);b.append(glyph,make('span'));actions.append(b);
      return b;
    };
    const browser=action('fnsSidebarBrowser','browser'),settings=action('fnsSidebarSettings','settings'),
      extensions=action('fnsSidebarExtensions','grid');
    const settingsPanel=document.getElementById('themePanel');
    settings.setAttribute('aria-controls','themePanel');
    const page=make('section');page.id='fnsSidebarExtensionPage';page.hidden=true;
    extensions.setAttribute('aria-controls',page.id);
    const about=make('p'),help=make('p'),list=make('div'),status=make('p');
    status.setAttribute('role','status');list.id='fnsExtensionsList';page.append(about,list,help,status);
    drawer.append(header,actions,settingsPanel,page);sidebar.append(handle,drawer);document.body.append(sidebar);
    let kinds=null,reason=3,limitReached=false,loadId=0,pinned=false,hover=false,suppressHover=false,view='';
    const common=()=>{
      const lang=document.documentElement.lang;
      return ({
        ru:['Меню','Браузер','Настройки'],
        be:['Меню','Браўзер','Налады'],de:['Menü','Browser','Einstellungen'],
        fr:['Menu','Navigateur','Réglages'],zh:['菜单','浏览器','设置'],hi:['मेनू','ब्राउज़र','सेटिंग्स'],ja:['メニュー','ブラウザー','設定']
      })[lang]||['Menu','Browser','Settings'];
    };
    function updateText(){
      const t=labels(),names=common();
      handle.textContent=title.textContent=names[0];drawer.setAttribute('aria-label',names[0]);
      close.textContent=t[2];about.textContent=t[1];help.textContent=t[6];
      browser.lastChild.textContent=names[1];settings.lastChild.textContent=names[2];extensions.lastChild.textContent=t[0];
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
    function sync(){
      const open=pinned||(hover&&!suppressHover);
      if(!open&&view){
        view='';loadId++;closeTheme();page.hidden=true;
      }
      sidebar.dataset.open=String(open);handle.setAttribute('aria-expanded',String(open));drawer.inert=!open;
      settings.setAttribute('aria-expanded',String(open&&view==='settings'&&settingsPanel.classList.contains('show')));
      extensions.setAttribute('aria-expanded',String(open&&view==='extensions'));
    }
    function hide(focus=false){
      if(focus||drawer.contains(document.activeElement))handle.focus({preventScroll:true});
      pinned=false;suppressHover=true;sync();
    }
    async function showExtensions(){
      closeTheme();
      if(view==='extensions'){view='';page.hidden=true;++loadId;sync();return;}
      pinned=true;view='extensions';page.hidden=false;sync();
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
    handle.addEventListener('pointerenter',e=>{
      if(e.pointerType==='mouse'&&!e.buttons){hover=true;suppressHover=false;sync();}
    });
    sidebar.addEventListener('pointerleave',e=>{
      if(e.pointerType!=='mouse')return;
      hover=false;suppressHover=false;sync();
    });
    handle.addEventListener('click',()=>{
      if(pinned){hide(true);return;}
      pinned=true;suppressHover=false;sync();
      if(!hover)browser.focus({preventScroll:true});
    });
    sidebar.addEventListener('click',e=>e.stopPropagation());
    close.addEventListener('click',()=>hide(true));
    browser.addEventListener('click',()=>{hide(true);void window.fnsBrowser?.open();});
    settings.addEventListener('click',()=>{
      pinned=true;page.hidden=true;++loadId;view='settings';toggleTheme(settings);sync();
    });
    extensions.addEventListener('click',()=>void showExtensions());
    new MutationObserver(sync).observe(settingsPanel,{attributes:true,attributeFilter:['class']});
    document.addEventListener('pointerdown',e=>{
      if(sidebar.dataset.open==='true'&&!sidebar.contains(e.target)&&!e.target.closest?.('dialog[open],#cpick.show'))hide();
    },true);
    document.addEventListener('keydown',e=>{
      if(e.key==='Escape'&&sidebar.dataset.open==='true'&&!document.querySelector('dialog[open],#cpick.show')){
        e.preventDefault();e.stopImmediatePropagation();hide(true);
      }
    },true);
    const modal=new MutationObserver(()=>{
      if(document.getElementById('fnsThemeDialog')?.open)hide();
    });
    modal.observe(document.body,{subtree:true,attributes:true,attributeFilter:['open']});
    new MutationObserver(paint).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    paint();sync();
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();

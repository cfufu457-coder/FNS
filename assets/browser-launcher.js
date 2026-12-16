/* Launch a separate native web surface. Website content is never loaded into
 * the FNS renderer and no URL or note content is passed to the launcher. */
(() => {
  'use strict';
  const labels={
    ru:['Браузер','Открыть отдельное окно браузера','Не удалось открыть встроенный браузер.','Браузер внутри FNS'],
    en:['Browser','Open a separate browser window','Could not open the built-in browser.','Browser inside FNS'],
    be:['Браўзер','Адкрыць асобнае акно браўзера','Не ўдалося адкрыць браўзер.','Браўзер у FNS'],
    de:['Browser','Separates Browserfenster öffnen','Browser konnte nicht geöffnet werden.','Browser in FNS'],
    fr:['Navigateur','Ouvrir une fenêtre de navigation séparée','Impossible d’ouvrir le navigateur.','Navigateur intégré à FNS'],
    zh:['浏览器','打开独立浏览器窗口','无法打开浏览器。','FNS 内置浏览器'],
    hi:['ब्राउज़र','अलग ब्राउज़र विंडो खोलें','ब्राउज़र नहीं खुल सका।','FNS के अंदर ब्राउज़र'],
    ja:['ブラウザー','別のブラウザーウィンドウを開く','ブラウザーを開けませんでした。','FNS 内のブラウザー']
  };
  const supported=()=>window.fnsWin?.native===true&&typeof window.fnsWin.openBrowser==='function';
  const local=()=>labels[document.documentElement.lang]||labels.en;
  let button,busy=false;
  async function open(){
    if(!started||closing||!supported()||busy)return false;
    busy=true;
    if(button)button.disabled=true;
    try{await window.fnsWin.openBrowser();return true;}
    catch(_){window.alert(local()[2]);return false;}
    finally{
      setTimeout(()=>{busy=false;if(button)button.disabled=false;},450);
    }
  }
  function update(){
    if(!button)return;
    const t=local();button.lastElementChild.textContent=t[0];
    button.title=['android','windows'].includes(window.fnsWin.platform)?t[3]:t[1];
  }
  if(supported()){
    const menu=document.getElementById('navItems');
    if(menu){
      button=document.createElement('button');button.id='fnsOpenBrowser';button.type='button';
      const glyph=document.createElement('span');glyph.className='nav-icon';window.fnsIcons.set(glyph,'browser');glyph.setAttribute('aria-hidden','true');
      button.append(glyph,document.createElement('span'));
      button.addEventListener('click',e=>{
        e.stopPropagation();
        window.fnsNavigator?.collapse(true);
        void open();
      });
      menu.insertBefore(button,document.getElementById('navSettings'));
      update();
      new MutationObserver(update).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    }
  }
  window.fnsBrowser=Object.freeze({open,supported});
})();

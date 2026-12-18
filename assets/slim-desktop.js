/* Desktop policy for chrome only. Do not edit the data or stored preferences. */
(() => {
  'use strict';
  const desktop=window.fnsWin?.native===true&&['windows','linux'].includes(window.fnsWin.platform);
  if(!desktop)return;
  const root=document.documentElement;
  root.classList.add('fns-slim-desktop');
  const words={
    ru:['Доски','Браузер','Экспорт доски','Настройки','Рисуй прямо на доске. Правый клик по фону добавляет модуль рисования.','Холст готов к работе.','Холст'],
    en:['Boards','Browser','Export board','Settings','Draw on the board. Right-click the background to add a drawing module.','The canvas is ready.','Canvas'],
    be:['Дошкі','Браўзер','Экспарт дошкі','Налады','Малюй на дошцы. Правы клік па фоне дадае модуль малявання.','Палатно гатовае.','Палатно'],
    de:['Boards','Browser','Board exportieren','Einstellungen','Zeichne auf dem Board. Per Rechtsklick auf den Hintergrund fügst du ein Zeichenmodul hinzu.','Die Leinwand ist bereit.','Leinwand'],
    fr:['Tableaux','Navigateur','Exporter le tableau','Réglages','Dessinez sur le tableau. Un clic droit sur le fond ajoute un module de dessin.','La toile est prête.','Toile'],
    zh:['看板','浏览器','导出看板','设置','在看板上绘画。右键单击背景可添加绘图模块。','画布已就绪。','画布'],
    hi:['बोर्ड','ब्राउज़र','बोर्ड निर्यात करें','सेटिंग्स','बोर्ड पर बनाएँ। ड्रॉइंग मॉड्यूल जोड़ने के लिए पृष्ठभूमि पर दायाँ क्लिक करें।','कैनवास तैयार है।','कैनवास'],
    ja:['ボード','ブラウザー','ボードをエクスポート','設定','ボードに描画できます。背景を右クリックすると描画モジュールを追加できます。','キャンバスの準備ができました。','キャンバス']
  };
  const id=k=>document.getElementById(k);
  function label(node,value,showText=false){
    if(!node)return;
    if(showText&&node.textContent!==value)node.textContent=value;
    if(node.getAttribute('aria-label')!==value)node.setAttribute('aria-label',value);
    if(node.title!==value)node.title=value;
  }
  function decorate(){
    const t=words[root.lang]||words.en;
    for(const [key,i] of [['home',0],['atlasBrowser',1],['atlasBoardBrowser',1],['shareBtn',2]])label(id(key),t[i],true);
    for(const key of ['themeBtn','themeBtnHub']){
      const b=id(key);if(!b)continue;b.hidden=false;label(b,t[3]);
    }
    const empty=id('atlasBlank')?.querySelector('p');if(empty&&empty.textContent!==t[4])empty.textContent=t[4];
    const hint=id('hint');
    if(hint&&typeof T==='function'&&[T('hint'),T('hintLink')].includes(hint.textContent))hint.textContent=t[4];
  }
  function ensureControls(){
    const settings=id('themePanel');
    id('langSeg')?.closest('.tp-row')?.classList.add('fns-slim-essential');
    if(settings&&!id('fnsSlimTransfer')){
      const save=id('workspaceExport'),load=id('workspaceImport');
      if(save&&load){
        const group=document.createElement('div');group.id='fnsSlimTransfer';group.append(save,load);
        settings.insertBefore(group,id('workspaceTransferStatus')||null);
      }
    }
    decorate();
  }
  // Existing translations update controls after this fragment; reconcile only
  // the named chrome nodes, never watch or rewrite note/drawing objects.
  const relabel=()=>queueMicrotask(ensureControls);
  function install(){
    ensureControls();
    new MutationObserver(relabel).observe(root,{attributes:true,attributeFilter:['lang']});
    for(const key of ['home','atlasBrowser','atlasBoardBrowser','shareBtn','atlasBlank','hint']){
      const node=id(key);if(node)new MutationObserver(relabel).observe(node,{childList:true,subtree:true});
    }
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',install,{once:true});else install();
})();

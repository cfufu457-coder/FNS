/* Touch editor: UI only, no duplicate contenteditable model or new storage.
   Existing notes open at the beginning, empty notes request the IME immediately. */
(() => {
  'use strict';
  if (!(document.body.classList.contains('fns-phone') || window.fnsWin.platform==='android')) return;
  const labels = {
    ru:['Текст','Вставить','Стиль','Бумага','Инструменты','Заметка'],
    be:['Тэкст','Уставіць','Стыль','Папера','Інструменты','Нататка'],
    en:['Text','Insert','Style','Paper','Tools','Note'],
    de:['Text','Einfügen','Stil','Papier','Werkzeuge','Notiz'],
    fr:['Texte','Insérer','Style','Papier','Outils','Note'],
    zh:['文本','插入','样式','纸张','工具','笔记'],
    hi:['टेक्स्ट','जोड़ें','शैली','कागज़','उपकरण','नोट'],
    ja:['文字','挿入','スタイル','用紙','ツール','ノート']
  };
  const names=['text','insert','style','paper'];
  const glyphs=['text','insert','style','paper','left','back','pin','export'];
  function icon(el,i){
    if(el)el.style.setProperty('--nf-icon',window.fnsIcons.url(glyphs[i]));
  }
  const byId=id=>document.getElementById(id);
  const dock=document.createElement('div'), scroll=byId('nfScroll');
  dock.id='nfDock';
  dock.setAttribute('role','group');
  const tabs=[...names,null].map((name,i)=>{
    const b=document.createElement('button');
    b.type='button';
    if(name){b.dataset.group=name;b.append(document.createElement('span'));}
    else b.id='nfFold';
    icon(b,i);
    b.addEventListener('click',()=>select(name));
    dock.append(b);return b;
  });
  noteFocus.append(dock);
  noteFocus.classList.add('pocket');
  nfEditor.setAttribute('role','textbox');
  nfEditor.setAttribute('aria-multiline','true');

  // Do not lose the Android selection when using a finger on a tool.
  dock.addEventListener('mousedown',e=>e.preventDefault());
  function select(name) {
    const keyboard=dock.contains(document.activeElement);
    const previous=noteFocus.dataset.palette;
    if(name)noteFocus.dataset.palette=name;
    else delete noteFocus.dataset.palette;
    tabs.forEach(b=>b.hidden=name ? b.id!=='nfFold' : b.id==='nfFold');
    const groups=nfTools.querySelectorAll('.nf-grp');
    groups.forEach((g,i)=>{g.hidden=names[i]!==name;if(!g.hidden)g.scrollLeft=0;});
    if(name==='paper')byId('nfTplPanel').scrollLeft=0;
    if(keyboard){
      const target=name ? tabs[4] : tabs[names.indexOf(previous)];
      target?.focus({preventScroll:true});
    }
    schedule();
  }
  function fold(){
    if(!focusNote || !noteFocus.dataset.palette || closing || transitioning ||
       document.querySelector('dialog[open],#cpick.show,#guide.show,#themePanel.show'))return false;
    select(null);return true;
  }
  window.fnsWin.onBack(fold);
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!e.isComposing&&fold()){
      e.stopImmediatePropagation();e.preventDefault();
    }
  },true);

  let frame=0;
  function schedule(){
    if(!frame&&focusNote)frame=requestAnimationFrame(reveal);
  }
  function reveal(){
    frame=0;
    if(!focusNote||document.activeElement!==nfEditor)return;
    const selection=getSelection();
    if(!selection?.rangeCount||!nfEditor.contains(selection.anchorNode))return;
    if(noteFocus.dataset.palette==='text'){
      const buttons=nfTools.querySelectorAll('.nf-grp:first-child .nfb');
      ['bold','italic','underline','strikeThrough'].forEach((cmd,i)=>{
        buttons[i]?.setAttribute('aria-pressed',String(document.queryCommandState(cmd)));
      });
    }
    if(!selection.isCollapsed)return;
    const range=selection.getRangeAt(0);
    let rect=range.getBoundingClientRect();
    // Empty paragraphs after Enter are <div><br></div> in Chromium.
    // The collapsed range can have no geometry even when the IME covers it.
    if(!rect.height){
      const host=range.startContainer;
      const br=host.childNodes[range.startOffset]||host.childNodes[range.startOffset-1];
      if(br?.nodeName==='BR')rect=br.getBoundingClientRect();
      if(!rect.height&&host!==nfEditor&&host.nodeType===1)rect=host.getBoundingClientRect();
      if(!rect.height||rect.height>64)return;
    }
    const area=scroll.getBoundingClientRect();
    const pad=Math.min(16,Math.max(0,(area.height-rect.height)/2));
    if(rect.bottom>area.bottom-pad)scroll.scrollTop+=rect.bottom-area.bottom+pad;
    else if(rect.top<area.top+pad)scroll.scrollTop+=rect.top-area.top-pad;
  }
  function resize(){
    if(!focusNote)return;
    const view=window.visualViewport;
    noteFocus.classList.toggle('nf-short',(view?.height || innerHeight)<310);
    noteFocus.style.setProperty('--nf-y',Math.max(0,Math.floor(view?.offsetTop||0))+'px');
    schedule();
  }
  window.visualViewport?.addEventListener('resize',resize);
  window.visualViewport?.addEventListener('scroll',resize);
  addEventListener('resize',resize);
  nfTools.addEventListener('click',schedule);
  nfEditor.addEventListener('input',schedule);
  nfEditor.addEventListener('focus',schedule);
  document.addEventListener('selectionchange',schedule);

  window.fnsMobileEditor=Object.freeze({
    open(){
      const words=labels[lang()]||labels.en;
      dock.setAttribute('aria-label',words[4]);
      tabs.forEach((btn,i)=>{
        btn.setAttribute('aria-label',words[i]);
        if(btn.firstElementChild)btn.firstElementChild.textContent=words[i];
      });
      nfTitle.textContent=state.name||words[5];
      nfEditor.setAttribute('aria-label',words[5]);
      nfMeta.textContent=fmtTs(focusNote.updated||focusNote.created);
      [nfBack,byId('planner-launch-nfTop'),byId('fnsDocNote')].forEach((b,i)=>icon(b,i+5));
      select(null);resize();scroll.scrollTop=0;
      if(nfEditor.textContent.trim()||nfEditor.querySelector('img,hr')){
        nfBack.focus({preventScroll:true});
      }else focusEnd(nfEditor);
      return true;
    }
  });
})();


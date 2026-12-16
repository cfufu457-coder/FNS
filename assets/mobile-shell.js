/* Compact, Android-only navigation. The same workspace, native actions and
   DOM cards power both the list and the original spatial map; no data copies. */
(() => {
  'use strict';
  const body=document.body, by=id=>document.getElementById(id);
  const mobile=window.fnsWin.platform==='android' ||
    (window.fnsWin.platform==='web' && matchMedia('(pointer:coarse) and (max-width:960px)').matches);
  if(!mobile||!by('fnsNavigator'))return;
  body.classList.add('fns-phone');
  const words={
    ru:['Доски','Заметки','Сегодня','Ещё','Поиск по доскам','Карта связей','К списку','Создать','Первая доска','Собери идеи, фотографии и планы в одном месте.','Переименовать','Готово','Ничего не найдено','Поиск','Закрыть'],
    be:['Дошкі','Нататкі','Сёння','Яшчэ','Пошук па дошках','Карта сувязяў','Да спіса','Стварыць','Першая дошка','Збірай ідэі, фота і планы ў адным месцы.','Перайменаваць','Гатова','Нічога не знойдзена','Пошук','Закрыць'],
    en:['Boards','Notes','Today','More','Search boards','Board map','List view','Create','Your first board','Bring ideas, photos and plans together.','Rename','Done','No results','Search','Close'],
    de:['Boards','Notizen','Heute','Mehr','Boards suchen','Karte','Liste','Neu','Dein erstes Board','Halte Ideen, Fotos und Pläne zusammen.','Umbenennen','Fertig','Keine Treffer','Suche','Schließen'],
    fr:['Tableaux','Notes','Jour','Plus','Chercher un tableau','Carte','Liste','Créer','Premier tableau','Réunis tes idées, photos et projets.','Renommer','Terminé','Aucun résultat','Recherche','Fermer'],
    zh:['看板','便签','今天','更多','搜索看板','关系图','列表','新建','首个看板','将想法、照片和计划集中在一起。','重命名','完成','没有结果','搜索','关闭'],
    hi:['बोर्ड','नोट','आज','और','बोर्ड खोजें','नक्शा','सूची','बनाएँ','पहला बोर्ड','विचार, चित्र और योजनाएँ एक जगह रखें।','नाम बदलें','हो गया','कोई परिणाम नहीं','खोजें','बंद करें'],
    ja:['ボード','メモ','今日','その他','ボードを検索','マップ','リスト','作成','最初のボード','アイデア、写真、予定を一か所に。','名前を変更','完了','結果なし','検索','閉じる']
  };
  const msg=i=>(words[lang()]||words.en)[i];
  // Keep the existing responsive CSS contract; use the same paths as desktop.
  const art={boards:'grid',add:'plus',menu:'dots',list:'view-list',find:'search',import:'download',share:'upload'};
  function icon(el,key){
    if(!el||el.dataset.fmIcon===key)return;
    el.style.setProperty('--fm-symbol',window.fnsIcons.url(art[key]||key));
    el.dataset.fmIcon=key;
  }
  function el(tag,id,cls){
    const e=document.createElement(tag);if(id)e.id=id;if(cls)e.className=cls;
    return e;
  }
  function btn(id,key,fn){
    const b=el('button',id,'fm-button');b.type='button';
    if(key)icon(b,key);
    b.addEventListener('click',e=>{e.stopPropagation();fn(e);});
    return b;
  }
  function title(button,text){
    button.setAttribute('aria-label',text);button.title=text;
  }
  const nav=by('fnsNavigator'),toggle=by('navToggle'),panel=by('navPanel');
  const shade=btn('fmShade',null,collapse);shade.tabIndex=-1;
  const tabs=[['boards','fmBoards'],['notes','fmNotes'],['today','fmToday']].map(([key,id])=>{
    const button=btn(id,key,()=>window.fnsNavigator.open(key));
    button.classList.add('fm-tab');
    nav.insertBefore(button,toggle);return button;
  });
  const quick=by('quickNoteHub');
  nav.insertBefore(quick,tabs[2]);icon(quick,'add');
  nav.insertBefore(shade,panel);
  toggle.classList.add('fm-tab');icon(toggle,'menu');
  const actionGroup=el('div','fmHubActions');
  actionGroup.append(hubLinkBtn,by('importBtn'),by('helpBtnHub'));
  panel.append(actionGroup,by('mobileActions'));
  const closeMenu=btn('fmCloseMenu','close',collapse);panel.prepend(closeMenu);
  function collapse(){
    if(toggle.getAttribute('aria-expanded')==='true')toggle.click();
  }
  panel.addEventListener('click',e=>{
    const target=e.target.closest('button');
    if(!target||target===closeMenu)return;
    if(target===hubLinkBtn&&!hub.classList.contains('fm-map'))mapView(true);
    if(target===wipeBtn&&!wipeBtn.dataset.arm)return;
    if(!target.id.startsWith('nav'))collapse();
  },true);
  const header=by('hubTop'),heading=el('div','fmHeading'),h2=el('h2','fmTitle');
  const total=el('span','fmTotal'),create=by('newBoard'),tools=el('div','fmFilter');
  heading.append(h2,total,create);
  const field=el('label','fmFind'),filter=el('input','fmFilterInput');
  filter.type='search';filter.autocomplete='off';filter.spellcheck=false;
  icon(field,'find');field.append(filter);
  const view=btn('fmView','map',()=>mapView(!hub.classList.contains('fm-map')));
  const link=btn('fmLink','map',()=>hubLinkBtn.click());
  const browser=btn('fmBrowser','browser',()=>window.fnsBrowser.open());
  browser.hidden=!window.fnsBrowser?.supported();
  const noMatches=el('p','fmNoResult');noMatches.setAttribute('role','status');
  header.append(browser);
  tools.append(field,link,view);header.after(heading,tools,noMatches);
  const blank=el('section','fmBlank'),intro=el('h3'),desc=el('p'),artwork=el('div','fmArt');
  artwork.setAttribute('aria-hidden','true');
  artwork.append(el('i'),el('i'),el('i'),el('i'));
  const load=btn('fmImport','import',()=>by('importBtn').click());
  blank.append(artwork,intro,desc,load);hub.insertBefore(blank,hubScroll);
  const boardSearch=btn('fmSearch','find',()=>setSearch(!toolbar.classList.contains('fm-searching')));
  const toolbar=by('toolbar');
  toolbar.insertBefore(boardSearch,by('add'));
  const stopLink=btn('fmStopLink','close',()=>linkBtn.click());
  toolbar.append(stopLink);
  // Keep the real search input focusable for keyboards/shortcuts even when folded.
  searchInput.type='search';
  searchInput.addEventListener('focus',()=>setSearch(true));
  function setSearch(open){
    toolbar.classList.toggle('fm-searching',open);
    boardSearch.setAttribute('aria-expanded',String(open));
    icon(boardSearch,open?'close':'find');
    title(boardSearch,msg(open?14:13));
    if(open){if(document.activeElement!==searchInput)searchInput.focus();}
    else if(searchInput.value){searchInput.value='';applySearch();}
  }
  function navState(){
    if(!started||!db)return;
    const onNotes=body.classList.contains('fns-notes'),workspace=body.classList.contains('inhub')||onNotes;
    nav.classList.toggle('fm-board',!workspace);
    tabs[1].hidden=by('navNotes').hidden;tabs[2].hidden=by('navToday').hidden;
    for(const [i,t] of tabs.entries()){
      if(i===(onNotes?1:0))t.setAttribute('aria-current','page');
      else t.removeAttribute('aria-current');
    }
    if(workspace&&toolbar.classList.contains('fm-searching'))setSearch(false);
    if(!workspace&&filter.value){filter.value='';filterBoards();}
  }
  function locale(){
    if(!started||!db)return;
    [...tabs,toggle].forEach((t,i)=>{t.textContent=msg(i);});
    h2.textContent=msg(0);title(filter,msg(4));filter.placeholder=msg(4);
    title(browser,by('fnsOpenBrowser')?.textContent||'Browser');
    title(shade,msg(14));title(closeMenu,msg(14));title(boardSearch,msg(toolbar.classList.contains('fm-searching')?14:13));
    title(view,msg(hub.classList.contains('fm-map')?6:5));
    title(by('helpBtnHub'),T('guideTitle'));title(by('helpBtn'),T('guideTitle'));
    title(link,T('linkBoards'));title(stopLink,T('linkModeB')+' · '+msg(14));
    intro.textContent=msg(8);desc.textContent=msg(9);noMatches.textContent=msg(12);
    load.textContent=strip(T('importBtn'));create.dataset.caption=msg(7);create.dataset.full=strip(T('newBoard'));
    for(const [id,k] of Object.entries({
      home:'back',add:'add',newBoard:'add',themeBtnHub:'settings','planner-launch-hubBtns':'calendar',
      linkBoards:'map',importBtn:'import',helpBtnHub:'help',navBoards:'boards',navNotes:'notes',
      navToday:'today',navCalendar:'calendar',navSettings:'settings',fnsOpenBrowser:'browser',
      quickNoteNav:'memo',link:'link',wipe:'trash',shareBtn:'share',themeBtn:'settings',
      helpBtn:'help',fnsDocBoard:'export',quickNoteBoard:'memo'
    }))icon(by(id),k);
    for(const ctrl of panel.querySelectorAll('#fmHubActions button,#mobileActions button,#quickNoteNav')){
      ctrl.dataset.text=strip(ctrl.id.startsWith('helpBtn')?T('guideTitle'):ctrl.id==='themeBtn'?T('settings'):ctrl.textContent);
    }
    navState();
  }
  function strip(s){return String(s).replace(/^[^\p{L}\p{N}]+/u,'');}
  function editable(row){
    const name=row.querySelector('h3');
    name.contentEditable=String(hub.classList.contains('fm-map')&&!hubLinkMode);
  }
  function mapView(on){
    if(!on&&hubLinkMode)hubLinkBtn.click();
    hub.classList.toggle('fm-map',on);icon(view,on?'list':'map');title(view,msg(on?6:5));
    view.setAttribute('aria-pressed',String(on));
    filter.value='';filterBoards();hubScroll.scrollTo(0,0);
    for(const row of hubCards.querySelectorAll('.bcard'))editable(row);
    if(on)queueHubLayout();
  }
  function filterBoards(){
    const q=filter.value.trim().toLocaleLowerCase(lang());
    let shown=0;
    for(const row of hubCards.querySelectorAll('.bcard')){
      row.hidden=!!q&&!row.querySelector('h3').textContent.toLocaleLowerCase(lang()).includes(q);
      if(!row.hidden)shown++;
    }
    noMatches.hidden=!q||shown>0;
    total.textContent=String(shown);
  }
  filter.addEventListener('input',()=>{filterBoards();hubScroll.scrollTop=0;});
  let previousTop=0;
  hubScroll.addEventListener('scroll',()=>{if(!hub.classList.contains('fm-map'))previousTop=hubScroll.scrollTop;},{passive:true});
  function decorate(){
    if(!db)return;
    const empty=!db.boards.length;
    hubLinkBtn.hidden=db.boards.length<2;
    hub.classList.toggle('fm-empty',empty);
    if(empty){
      if(hub.classList.contains('fm-map'))mapView(false);
      if(create.parentElement!==blank)blank.insertBefore(create,load);
    }else if(create.parentElement!==heading)heading.append(create);
    link.classList.toggle('fm-selected',hubLinkMode);
    link.textContent=hubLinkMode?msg(11):strip(T('linkBoards'));
    link.setAttribute('aria-pressed',String(hubLinkMode));
    const items=new Map(db.boards.map(b=>[String(b.id),b]));
    for(const row of hubCards.querySelectorAll('.bcard')){
      const b=items.get(row.dataset.id);
      if(!b)continue;
      const name=row.querySelector('h3'),meta=row.querySelector('.meta'),open=row.querySelector('.bopen'),del=row.querySelector('.bdel');
      editable(row);
      const count=b.notes.length;
      const c=['#c5adff','#86dacf','#ffbc8f','#87b8ff','#f4a8d1'][Array.from(row.dataset.id).reduce((a,c)=>a+c.charCodeAt(0),0)%5];
      row.style.setProperty('--fm-cover',c);
      const cover=el('span',null,'fm-cover');cover.setAttribute('aria-hidden','true');
      cover.append(el('i'),el('i'));
      row.append(cover);
      meta.dataset.fmCount=count+' '+T('notesW')(count);
      meta.dataset.fmDate='· '+fmtTs(b.updated||b.created);
      open.tabIndex=0;open.setAttribute('role','button');open.setAttribute('aria-label',T('open')+' '+name.textContent);
      open.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();cardClick(b);}});
      icon(del,'menu');title(del,msg(3)+' · '+name.textContent);
    }
    filterBoards();
    if(!hub.classList.contains('fm-map'))hubScroll.scrollTop=previousTop;
  }
  // Delegate list taps instead of the desktop drag handler. Spatial mode still
  // owns its original coordinates, including long-press dragging and linking.
  hubCards.addEventListener('pointerdown',e=>{
    if(!hub.classList.contains('fm-map')&&e.target.closest('.bcard'))e.stopPropagation();
  },true);
  hubCards.addEventListener('click',e=>{
    const row=e.target.closest('.bcard');if(!row)return;
    const b=db.boards.find(b=>String(b.id)===row.dataset.id);if(!b)return;
    if(e.target.closest('.bdel')&&!forwarding){
      e.stopPropagation();showOptions(row);return;
    }
    if(hub.classList.contains('fm-map')||e.target.closest('.bdel'))return;
    e.stopPropagation();cardClick(b);
  },true);
  const options=el('dialog','fmOptions'),itemTitle=el('h3','fmOptionTitle'),nameInput=el('input','fmName');
  options.setAttribute('aria-labelledby',itemTitle.id);
  const close=btn('fmCancel','close',()=>options.close()),rename=btn('fmRename',null,()=>{
    if(nameInput.hidden){nameInput.hidden=false;nameInput.focus();nameInput.select();rename.textContent=msg(11);return;}
    if(!selected?.isConnected){options.close();return;}
    const name=selected.querySelector('h3');
    name.textContent=nameInput.value;name.dispatchEvent(new Event('input'));
    options.close();renderHub();
  });
  const remove=btn('fmDelete','trash',()=>{
    if(!selected?.isConnected){options.close();return;}
    const del=selected.querySelector('.bdel');
    // Keep the original confirmation timeout and destructive action.
    forwarding=true;
    try{del.click();}finally{forwarding=false;}
    if(!selected.isConnected){options.close();return;}
    remove.textContent=T('sure');remove.classList.add('fm-armed');
    clearTimeout(timer);
    timer=setTimeout(()=>{remove.classList.remove('fm-armed');remove.textContent=T('delBoard');},2500);
  });
  let selected=null,timer,forwarding=false;
  nameInput.addEventListener('keydown',e=>{if(e.key==='Enter'&&!e.isComposing){e.preventDefault();rename.click();}});
  options.append(itemTitle,close,nameInput,rename,remove);body.append(options);
  options.addEventListener('close',()=>{clearTimeout(timer);selected=null;});
  options.addEventListener('click',e=>{
    if(e.target===options&&e.clientY<options.getBoundingClientRect().top)options.close();
  });
  function showOptions(row){
    if(options.open||!row.isConnected)return;
    selected=row;itemTitle.textContent=row.querySelector('h3').textContent;
    nameInput.value=itemTitle.textContent;nameInput.hidden=true;title(nameInput,msg(10));
    title(close,msg(14));rename.textContent=msg(10);remove.textContent=T('delBoard');
    remove.classList.remove('fm-armed');
    row.querySelector('.bdel').dataset.arm='';
    options.showModal();
  }
  function dismiss(){
    if(options.open){options.close();return true;}
    if(!panel.hidden||document.querySelector('dialog[open]')||focusNote||
       themePanel.classList.contains('show')||guide.classList.contains('show')||
       cpick.classList.contains('show')||trainAskEl.classList.contains('show')||
       body.classList.contains('fns-notes')||!started||closing)return false;
    if(toolbar.classList.contains('fm-searching')){setSearch(false);return true;}
    if(body.classList.contains('inhub')&&!hubLinkMode){
      if(filter.value){filter.value='';filterBoards();filter.blur();return true;}
      if(hub.classList.contains('fm-map')){mapView(false);return true;}
    }
    return false;
  }
  window.fnsWin.onBack(dismiss);
  new MutationObserver(()=>{wipeBtn.dataset.text=strip(wipeBtn.textContent);}).observe(wipeBtn,{childList:true});
  new MutationObserver(decorate).observe(hubCards,{childList:true});
  new MutationObserver(locale).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  new MutationObserver(locale).observe(body,{attributes:true,attributeFilter:['inert']});
  new MutationObserver(navState).observe(body,{attributes:true,attributeFilter:['class']});
  for(const id of ['navNotes','navToday'])new MutationObserver(navState).observe(by(id),{attributes:true,attributeFilter:['hidden']});
  new MutationObserver(()=>{toolbar.classList.toggle('fm-linking',linkMode);stopLink.textContent=strip(T('linkModeB'))+' · '+msg(11);}).observe(linkBtn,{attributes:true,attributeFilter:['class']});
  new MutationObserver(()=>nav.classList.toggle('fm-open',!panel.hidden)).observe(panel,{attributes:true,attributeFilter:['hidden']});
})();


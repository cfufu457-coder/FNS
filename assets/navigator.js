/* FNS 2.2 navigation; note cards are references to the original board data.
   All optional views are presentation choices, never storage deletions. */
(() => {
  'use strict';
  const vocabulary={
    ru:['Меню','Доски','Заметки','На сегодня','Календарь','Настройки','Закрепить меню','Открепить меню','Заметки со всех досок. Открой карточку, чтобы изменить оригинал.','Поиск по тексту и названиям досок','На досках пока нет заметок.','Ничего не найдено.','Пустая заметка','Показать ещё','Разделы и оформление','Показывать раздел «Заметки»','Показывать «На сегодня»','Показывать календарь','Стеклянная тема','Запускать при входе в систему','Не удалось изменить автозапуск.'],
    be:['Меню','Дошкі','Нататкі','На сёння','Каляндар','Налады','Замацаваць меню','Адмацаваць меню','Нататкі ўсіх дошак. Адкрый картку, каб змяніць арыгінал.','Пошук па тэксце і назвах дошак','На дошках пакуль няма нататак.','Нічога не знойдзена.','Пустая нататка','Паказаць яшчэ','Раздзелы і афармленне','Паказваць раздзел «Нататкі»','Паказваць «На сёння»','Паказваць каляндар','Шкляная тэма','Запускаць пры ўваходзе ў сістэму','Не ўдалося змяніць аўтазапуск.'],
    en:['Menu','Boards','Notes','Today','Calendar','Settings','Pin menu','Unpin menu','Notes from every board. Open a card to edit the original.','Search note text and board names','No notes on your boards yet.','No matching notes.','Empty note','Show more','Views and appearance','Show Notes','Show Today','Show Calendar','Frosted glass theme','Open on system sign-in','Could not update autostart.'],
    de:['Menü','Boards','Notizen','Heute','Kalender','Einstellungen','Menü anheften','Menü lösen','Notizen aller Boards. Öffne eine Karte, um das Original zu bearbeiten.','Text und Boardnamen suchen','Noch keine Notizen auf deinen Boards.','Keine passenden Notizen.','Leere Notiz','Mehr anzeigen','Ansichten und Design','Notizen anzeigen','Heute anzeigen','Kalender anzeigen','Milchglas-Design','Bei der Anmeldung öffnen','Autostart konnte nicht aktualisiert werden.'],
    fr:['Menu','Tableaux','Notes','Aujourd’hui','Calendrier','Réglages','Épingler le menu','Détacher le menu','Les notes de tous les tableaux. Ouvrez une carte pour modifier l’original.','Rechercher un texte ou un tableau','Aucune note pour le moment.','Aucun résultat.','Note vide','Afficher la suite','Vues et apparence','Afficher les notes','Afficher Aujourd’hui','Afficher le calendrier','Thème verre dépoli','Ouvrir à la connexion','Impossible de modifier le lancement automatique.'],
    zh:['菜单','看板','便签','今天','日历','设置','固定菜单','取消固定菜单','汇总所有看板的便签。打开卡片即可编辑原件。','搜索便签正文和看板名称','看板上还没有便签。','未找到匹配的便签。','空白便签','显示更多','视图与外观','显示便签','显示今天','显示日历','磨砂玻璃主题','登录系统时启动','无法更改自动启动设置。'],
    hi:['मेनू','बोर्ड','नोट','आज','कैलेंडर','सेटिंग्स','मेनू पिन करें','मेनू अनपिन करें','सभी बोर्ड के नोट। मूल नोट संपादित करने के लिए कार्ड खोलें।','नोट का टेक्स्ट और बोर्ड का नाम खोजें','बोर्ड पर अभी कोई नोट नहीं है।','मेल खाता नोट नहीं मिला।','खाली नोट','और दिखाएँ','दृश्य और रूप','नोट दिखाएँ','आज दिखाएँ','कैलेंडर दिखाएँ','धुँधला काँच थीम','लॉग इन करते ही खोलें','ऑटोस्टार्ट बदला नहीं जा सका।'],
    ja:['メニュー','ボード','メモ','今日','カレンダー','設定','メニューを固定','固定を解除','すべてのボードのメモです。カードを開くと元のメモを編集できます。','メモの本文とボード名を検索','ボードにメモがありません。','一致するメモはありません。','空のメモ','もっと表示','ビューと外観','メモを表示','今日を表示','カレンダーを表示','すりガラステーマ','ログイン時に起動','自動起動を変更できませんでした。']
  };
  const labels=()=>vocabulary[lang()]||vocabulary.en;
  const make=(tag,id=null,cls=null)=>{const el=document.createElement(tag);if(id)el.id=id;if(cls)el.className=cls;return el;};
  const btn=(id,fn,cls)=>{const b=make('button',id,cls);b.type='button';b.addEventListener('click',fn);return b;};
  const visible=()=>started&&!!db&&!closing;
  const fine=matchMedia('(min-width:900px) and (hover:hover) and (pointer:fine)');
  const hover=matchMedia('(any-hover:hover) and (any-pointer:fine)');
  let route='boards',limit=100,queue=null,wrapLayoutQueued=false,paper=null;
  let previousState=null;

  const nav=make('aside','fnsNavigator'),rail=make('span','navRail');
  nav.hidden=true;rail.setAttribute('aria-hidden','true');
  const burger=make('button','navToggle');burger.type='button';
  window.fnsIcons.set(burger,'menu');burger.setAttribute('aria-controls','navPanel');
  const panel=make('nav','navPanel');
  const navHead=make('div');navHead.setAttribute('role','heading');navHead.setAttribute('aria-level','2');
  const navItems=make('div','navItems');
  const targets={};
  for(const [key,icon] of [['boards','grid'],['notes','notes'],['today','today'],['calendar','calendar'],['settings','settings']]){
    const target=btn('nav'+key[0].toUpperCase()+key.slice(1),e=>{e.stopPropagation();open(key,e.currentTarget);});
    const glyph=make('span',null,'nav-icon'), label=make('span');
    window.fnsIcons.set(glyph,icon);glyph.setAttribute('aria-hidden','true');target.append(glyph,label);
    targets[key]={target,label};navItems.append(target);
  }
  const pin=btn('navPin',()=>togglePin());
  pin.setAttribute('aria-pressed','false');window.fnsIcons.set(pin,'pin');
  panel.append(navHead,navItems,pin);nav.append(rail,burger,panel);document.body.append(nav);

  const notes=make('section','fnsNotes'),h=make('h2','fnsNotesTitle');
  notes.hidden=true;notes.setAttribute('aria-labelledby','fnsNotesTitle');
  const sub=make('p',null,'fns-notes-sub'),search=make('input','fnsNoteSearch');
  search.type='search';search.autocomplete='off';search.spellcheck=false;
  const feedback=make('p','fnsNotesFeedback');feedback.setAttribute('role','status');
  const groups=make('div','fnsNoteGroups');
  const more=btn('notesMore',()=>{limit+=100;renderNotes(true);},'btn dim2');
  const newNote=window.fnsWin.desktopSlim?btn('notesNew',e=>window.fnsShortcuts?.openQuickNote(e.currentTarget),'btn'):null;
  if(newNote){
    const actions=make('div','fnsNotesActions');
    newNote.setAttribute('aria-haspopup','dialog');newNote.setAttribute('aria-controls','fnsQuickNote');
    window.fnsIcons.set(newNote,'plus');actions.append(search,newNote);
    notes.append(h,sub,actions,feedback,groups,more);
  }else notes.append(h,sub,search,feedback,groups,more);
  document.body.append(notes);

  const prefs=make('section','navPrefs'),prefsTitle=make('div',null,'tp-sec');
  prefs.append(prefsTitle);
  const keys=['showNotes','showToday','showCalendar'];
  const options=Object.fromEntries(keys.map((key,i)=>{
    const row=make('label',null,'tp-row'),label=make('span'),toggle=make('span',null,'switch');
    const input=make('input','navPref-'+key),mark=make('i');
    input.type='checkbox';input.addEventListener('change',()=>{
      if(!visible())return;
      db.settings[key]=input.checked;persistDb();sync();
    });
    toggle.append(input,mark);row.append(label,toggle);prefs.append(row);
    return [key,{label,input,i}];
  }));
  const autoRow=make('label','navAutoStartRow','tp-row'),autoLabel=make('span');
  const autoToggle=make('span',null,'switch'),autoStart=make('input','navAutoStart'),autoMark=make('i');
  const autoStatus=make('span','navAutoStatus');
  autoRow.hidden=true;autoStart.type='checkbox';autoStatus.setAttribute('role','status');
  autoToggle.append(autoStart,autoMark);autoRow.append(autoLabel,autoToggle);prefs.append(autoRow,autoStatus);
  themePanel.append(prefs);

  let autostartLoaded=false,autostartStatus=false,autoBusy=false;
  const movedTip={
    ru:'Приложение переместилось. Выключи и снова включи автозапуск, чтобы обновить путь.',
    be:'Праграма перамешчана. Выключы і ўключы аўтазапуск, каб абнавіць шлях.',
    en:'The app was moved. Turn autostart off and on to update its path.',
    de:'Die App wurde verschoben. Autostart aus- und wieder einschalten.',
    fr:'L’application a été déplacée. Désactivez puis réactivez le lancement automatique.',
    zh:'应用已移动。关闭再打开自动启动以更新路径。',
    hi:'ऐप की जगह बदली है। पथ अपडेट करने के लिए ऑटोस्टार्ट बंद करके फिर चालू करें।',
    ja:'アプリが移動しました。自動起動を一度オフにしてからオンにしてください。'
  };
  function showAutostart(data){
    autoRow.hidden=data?.supported!==true;autostartStatus=data?.enabled===true;autoStart.checked=autostartStatus;
    autoStatus.textContent=data?.moved===true?(movedTip[lang()]||movedTip.en):'';
  }
  async function loadAutostart(){
    if(autoBusy||autostartLoaded||!['windows','linux'].includes(window.fnsWin.platform)||
        typeof window.fnsWin.getAutostart!=='function')return;
    autoBusy=true;autoStart.disabled=true;
    try{
      const data=await window.fnsWin.getAutostart();
      autostartLoaded=true;
      showAutostart(data);
    }catch(_){autoRow.hidden=true;}
    finally{autoBusy=false;autoStart.disabled=false;}
  }
  autoStart.addEventListener('change',async()=>{
    if(!['windows','linux'].includes(window.fnsWin.platform)||autoRow.hidden||autoBusy||
        typeof window.fnsWin.setAutostart!=='function')return;
    autoBusy=true;autoStart.disabled=true;autoStatus.textContent='';
    try{
      const data=await window.fnsWin.setAutostart(autoStart.checked);
      showAutostart(data);
    }catch(e){autoStatus.textContent=labels()[20];console.warn('Autostart:', e.message);}
    finally{autoStart.checked=autostartStatus;autoStart.disabled=false;autoBusy=false;}
  });

  function permitted(key){return db?.settings?.[key]!==false;}
  const notesAvailable=()=>window.fnsWin.desktopSlim||permitted('showNotes');
  function pinned(){return !window.fnsWin.desktopSlim&&visible()&&fine.matches&&db.settings.navPinned===true;}
  function firstItem(){return navItems.querySelector('button:not([hidden]):not([disabled])');}
  // The edge is only a shortcut. Buttons remain available for keyboard,
  // touch and pen; hovering must never steal a selection from the editor.
  function sidePanel(edge,toggle,sheet,first,isPinned=()=>false,passiveEdge=false){
    const areas=passiveEdge?[toggle,sheet]:[toggle,edge,sheet];
    const inside=node=>node instanceof Node&&areas.some(area=>area.contains(node));
    const underPointer=()=>overEdge||areas.some(area=>area.matches(':hover'));
    let closeTimer,mode=null,pointer='',overEdge=false;
    const mayHover=e=>e.pointerType==='mouse'&&!e.buttons&&hover.matches&&!document.body.classList.contains('fns-phone');
    function enter(){
      clearTimeout(closeTimer);
      if(!mode&&visible()&&!obscured())show('hover');
    }
    function show(source){
      clearTimeout(closeTimer);
      mode=isPinned()?'pinned':source;
      sheet.hidden=!mode;toggle.setAttribute('aria-expanded',String(!!mode));
    }
    function close(restore=false){
      if(!mode||isPinned())return false;
      // A native dialog launched by this panel must be able to restore its
      // invoking control instead of focusing a now-hidden Paper palette.
      const id=document.querySelector('dialog[open]')?.id;
      if(id&&sheet.querySelector('[aria-controls="'+CSS.escape(id)+'"]'))return false;
      const returnFocus=restore&&inside(document.activeElement);
      show(null);
      if(returnFocus)toggle.focus({preventScroll:true});
      return true;
    }
    function leave(){
      clearTimeout(closeTimer);
      if(!mode||mode==='touch'||isPinned())return;
      // Allow crossing the small gap between a trigger and its panel.
      closeTimer=setTimeout(()=>{
        if(underPointer()||(mode==='keyboard'&&inside(document.activeElement)))return;
        close();
      },200);
    }
    for(const area of areas){
      area.addEventListener('pointerenter',e=>{
        if(mayHover(e))enter();
      });
      area.addEventListener('pointerleave',e=>{if(e.pointerType==='mouse')leave();});
      area.addEventListener('pointerdown',e=>{
        pointer=e.pointerType;
        if(area===sheet&&!isPinned())mode=pointer==='mouse'?'mouse':'touch';
      });
      area.addEventListener('focusin',e=>{
        if(area===sheet&&mode&&!isPinned()&&e.target.matches(':focus-visible'))mode='keyboard';
      });
      area.addEventListener('keydown',()=>{if(area===sheet&&mode&&!isPinned())mode='keyboard';});
      area.addEventListener('focusout',e=>{
        if(mode==='keyboard'&&!inside(e.relatedTarget))leave();
      });
    }
    if(passiveEdge){
      // A wide, transparent hit target would swallow canvas clicks, wheel and
      // pen input. Treat the strip as geometry, not an interactive overlay.
      const interactive='button,input,textarea,select,a,[contenteditable=true],[role=button],.note,.bcard,#wrap.sketch-engaged';
      function exitEdge(){
        if(overEdge){overEdge=false;leave();}
      }
      document.addEventListener('pointermove',e=>{
        if(e.clientX>=64||!mayHover(e)||edge.closest('[hidden]')||
            e.target.closest?.(interactive)){exitEdge();return;}
        const r=edge.getBoundingClientRect();
        const hit=e.clientX>=r.left&&e.clientX<r.right&&e.clientY>=r.top&&e.clientY<r.bottom;
        if(!hit){exitEdge();return;}
        if(!overEdge){overEdge=true;enter();}
      },{capture:true,passive:true});
      document.documentElement.addEventListener('pointerleave',e=>{
        if(e.pointerType==='mouse'){overEdge=false;leave();}
      });
      window.addEventListener('blur',()=>{
        overEdge=false;
        if(mode==='hover'||mode==='mouse')close();
      });
    }
    toggle.addEventListener('click',e=>{
      if(isPinned()){togglePin();return;}
      if(mode&&mode!=='hover'){close(true);return;}
      const keyboard=!e.detail;
      show(keyboard?'keyboard':pointer==='mouse'?'mouse':'touch');
      if(keyboard||document.body.classList.contains('fns-phone'))first()?.focus();
    });
    document.addEventListener('pointerdown',e=>{
      if(mode&&!inside(e.target))close();
    },true);
    show(null);
    return {close,sync(){if(isPinned()||mode==='pinned')show(null);}};
  }
  function obscured(){
    return document.querySelector('dialog[open],#nfToolOverflow:not([hidden])')||langPick.classList.contains('show')||(!window.fnsWin.desktopSlim&&themePanel.classList.contains('show'))||
      cpick.classList.contains('show')||guide.classList.contains('show')||trainAskEl.classList.contains('show');
  }
  const main=sidePanel(rail,burger,panel,firstItem,pinned,true);
  function setupPaper(){
    if(paper||window.fnsMobileEditor||document.body.classList.contains('fns-phone'))return;
    const edge=make('span','atlasPaperEdge'),toggle=make('button','atlasPaperToggle','atlas-button');
    const sheet=document.getElementById('nfTplPanel');
    edge.setAttribute('aria-hidden','true');
    toggle.type='button';toggle.setAttribute('aria-controls',sheet.id);
    toggle.setAttribute('aria-labelledby','nfTplLbl');
    sheet.setAttribute('role','group');sheet.setAttribute('aria-labelledby','nfTplLbl');
    window.fnsIcons.set(toggle,'paper');
    document.getElementById('nfTop').prepend(toggle);
    noteFocus.append(edge);
    paper=sidePanel(edge,toggle,sheet,()=>sheet.querySelector('.nf-tpl.on')||sheet.querySelector('button'));
  }
  function togglePin(){
    if(!visible()||!fine.matches)return;
    const was=pinned();
    db.settings.navPinned=!was;persistDb();sync();
    if(was)burger.focus();
  }
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!e.isComposing&&dismiss()){e.preventDefault();e.stopImmediatePropagation();}
  },true);
  window.fnsWin.onBack(()=>dismiss());

  function dismiss(){
    if(obscured())return false;
    if(focusNote)return !!paper?.close(true);
    if(main.close(true))return true;
    if(route==='notes'){leaveNotes(true);burger.focus({preventScroll:true});return true;}
    return false;
  }
  function didOpen(value){
    window.dispatchEvent(new CustomEvent('fns-panechange',{detail:{route:value}}));
  }
  function routeMark(){
    // Desktop Boards remains reachable from the Notes page without adding
    // a duplicate Boards entry to the ordinary home/board drawer.
    targets.boards.target.hidden=window.fnsWin.desktopSlim&&route!=='notes';
    for(const [key,{target}] of Object.entries(targets)){
      if(key===route)target.setAttribute('aria-current','page');
      else target.removeAttribute('aria-current');
    }
  }
  function sync(){
    if(!visible())return;
    nav.hidden=false;
    const L=labels(),currentPin=pinned();
    if(document.body.classList.contains('fns-nav-pinned')!==currentPin){
      document.body.classList.toggle('fns-nav-pinned',currentPin);
      if(!wrapLayoutQueued){wrapLayoutQueued=true;requestAnimationFrame(()=>{
        wrapLayoutQueued=false;window.dispatchEvent(new Event('resize'));
      });}
    }
    document.body.classList.add('fns-nav-ready');
    document.body.dataset.navHideCalendar=String(!permitted('showCalendar'));
    burger.setAttribute('aria-label',L[0]);burger.title=L[0];
    panel.setAttribute('aria-label',L[0]);navHead.textContent=L[0];
    Object.values(targets).forEach(({label},i)=>{label.textContent=L[i+1];});
    targets.notes.target.hidden=!notesAvailable();
    targets.today.target.hidden=window.fnsWin.desktopSlim||!permitted('showToday');
    targets.calendar.target.hidden=window.fnsWin.desktopSlim||!permitted('showCalendar');
    pin.hidden=window.fnsWin.desktopSlim||!fine.matches;pin.textContent=L[currentPin?7:6];pin.setAttribute('aria-pressed',String(currentPin));
    h.textContent=L[2];sub.textContent=L[8];search.placeholder=L[9];
    search.setAttribute('aria-label',L[9]);more.textContent=L[13];
    if(newNote)newNote.textContent=T('addNote');
    prefsTitle.textContent=L[14];autoLabel.textContent=L[19];
    for(const [key,{label,input,i}] of Object.entries(options)){
      label.textContent=L[15+i];input.checked=permitted(key);
    }
    if(!notesAvailable()&&route==='notes')leaveNotes(false);
    if(route==='notes')renderNotes(true);
    routeMark();main.sync();setupPaper();
    if(paper)document.getElementById('atlasPaperToggle').title=T('nfTpl');
  }

  function showNotes(){
    if(route!=='notes'){
      previousState={boardId:state.id};
      route='notes';notes.hidden=false;document.body.classList.add('fns-notes');
      limit=100;renderNotes();routeMark();didOpen('notes');h.setAttribute('tabindex','-1');h.focus({preventScroll:true});
    }
  }
  function leaveNotes(restore){
    if(route!=='notes')return;
    route='boards';notes.hidden=true;document.body.classList.remove('fns-notes');
    const original=previousState;
    previousState=null;routeMark();
    if(restore&&state.id!==original?.boardId){
      const b=db.boards.find(b=>b.id===original?.boardId);
      if(b)enterBoard(b);
      else if(state.id)goHome();
    }
    didOpen('boards');
  }
  function open(key,origin=document.activeElement){
    if(!visible()||!Object.hasOwn(targets,key))return false;
    if(window.fnsWin.desktopSlim&&key==='settings'){
      if(panel.hidden||origin!==targets.settings.target)return false;
      toggleTheme(origin);return true;
    }
    if(window.fnsWin.desktopSlim&&!['boards','notes'].includes(key))return false;
    if((key==='notes'&&!notesAvailable())||(key==='today'&&!permitted('showToday'))||
        (key==='calendar'&&!permitted('showCalendar')))return false;
    for (const [id,kind] of [['fnsDailyDialog','today'],['fnsPlannerDialog','calendar']]){
      const prior=document.getElementById(id);
      if(key!==kind&&prior?.hasAttribute('open'))prior.dispatchEvent(new Event('cancel',{cancelable:true}));
    }
    if(focusNote)closeNoteFocus(true);
    if(key!=='settings')themePanel.classList.remove('show');
    main.close(true);
    const returnTo=panel.contains(origin)&&!pinned()?burger:origin;
    if(key==='notes'){showNotes();return true;}
    if(key==='boards'){
      const wasNotes=route==='notes';
      leaveNotes(false);
      if(state.id)goHome();
      if(!wasNotes)didOpen(key);
      return true;
    }
    if(key==='settings'){
      if(!themePanel.classList.contains('show'))toggleTheme(origin);
      void loadAutostart();didOpen(key);return true;
    }
    if(key==='calendar'){
      window.fnsPlanner?.openCalendar(returnTo);
      didOpen(key);return true;
    }
    if(key==='today'&&typeof window.fnsDaily?.open==='function'){
      window.fnsDaily.open(undefined,returnTo);didOpen(key);return true;
    }
    return false;
  }

  function openNoteFromIndex(boardId,noteId){
    if(!visible())return;
    const selected=db.boards.find(b=>b.id===boardId),note=selected?.notes.find(n=>n.id===noteId);
    if(!note){renderNotes(true);return;}
    save();
    if(state.id!==boardId)enterBoard(selected);
    openNoteFocus(note,true);
  }
  function renderNotes(preserveScroll=false){
    if(route!=='notes'||!visible())return;
    const L=labels(),locale=lang(),q=search.value.trim().toLocaleLowerCase(locale);
    const prev=preserveScroll?notes.scrollTop:0;
    const frag=document.createDocumentFragment();
    let shown=0,hasMore=false;
    outer: for(const b of db.boards){
      const name=b.name.trim()||T('noname');
      const includeBoard=!q||name.toLocaleLowerCase(locale).includes(q);
      let stack;
      for(const n of b.notes){
        const copy=window.fnsNoteMode?.preview(n)??n.text??stripHtmlPreview(n.html);
        if(!includeBoard&&!copy.toLocaleLowerCase(locale).includes(q))continue;
        if(shown>=limit){hasMore=true;break outer;}
        if(!stack){
          const section=make('section',null,'fns-note-group'),title=make('h3');
          title.textContent=name;window.fnsIcons.set(title,'folder');stack=make('div',null,'fns-note-stack');
          section.append(title,stack);frag.append(section);
        }
        const card=btn(null,()=>openNoteFromIndex(b.id,n.id),'fns-note-preview');
        card.dataset.boardId=b.id;card.dataset.noteId=n.id;
        card.style.setProperty('--note-mark',n.flag||n.bg||'#9c69e7');
        if(n.bg)card.style.background=noteBgCss(n.bg);
        const excerpt=make('span',null,'fns-preview-copy'),date=make('span',null,'fns-preview-time');
        excerpt.textContent=copy.trim().slice(0,320);
        window.fnsFont?.apply(excerpt,n);
        date.textContent=fmtTs(n.updated||n.created);
        if(excerpt.textContent)card.append(excerpt);
        const thumb=window.fnsPhotoTransfer?.thumbnail(card,n);
        const video=window.fnsNoteVideo?.badge(card,n);
        if(!thumb&&!video&&!excerpt.textContent){excerpt.textContent=L[12];card.append(excerpt);}
        card.append(date);stack.append(card);shown++;
      }
    }
    groups.replaceChildren(frag);
    more.hidden=!hasMore;feedback.textContent=shown?'':L[q?11:10];
    notes.scrollTop=prev;
  }
  search.addEventListener('input',()=>{
    limit=100;clearTimeout(queue);queue=setTimeout(renderNotes,120);
  });
  const scene=new MutationObserver(()=>{
    if(focusNote)main.close();
    else {paper?.close();if(route==='notes')renderNotes(true);}
  });
  scene.observe(noteFocus,{attributes:true,attributeFilter:['class']});
  new MutationObserver(sync).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:['inert']});
  new MutationObserver(()=>{
    if(!window.fnsWin.desktopSlim&&themePanel.classList.contains('show')){autostartLoaded=false;void loadAutostart();}
  }).observe(themePanel,{attributes:true,attributeFilter:['class']});
  fine.addEventListener('change',sync);
  Object.defineProperty(window,'fnsNavigator',{value:Object.freeze({open,sync,collapse:main.close,collapsePaper:()=>paper?.close(true),current:()=>route})});
})();

/* Offline note capture. Runtime shortcuts are confined to FNS and never
   intercept an editor, IME session, native dialog, or AltGraph text input. */
(() => {
  'use strict';
  const actions=['quickNote','today','search','newBoard','browser'];
  const words={
    ru:['Быстрая заметка','На сегодня','Поиск','Новая доска','Открыть браузер','Сочетания клавиш','Только внутри FNS. Нажми Ctrl + Alt (можно с Shift) и латинскую букву или цифру, либо Ctrl + Shift и цифру 1–9.','Нажми сочетание…','Это сочетание уже назначено другому действию.','Системная или неподдерживаемая комбинация. Список доступных выше.','Отключить','Отключено','Сбросить сочетания','Текст заметки','Сохранить в','Быстрые заметки','Сохранить','Закрыть','Записано в','Открыть заметку','Запись осталась в памяти. Повтори сохранение.','Нет места для новой заметки в этой доске.'],
    be:['Хуткая нататка','На сёння','Пошук','Новая дошка','Адкрыць браўзер','Спалучэнні клавіш','Толькі ў FNS: Ctrl + Alt (можна з Shift) і лацінская літара або лічба, ці Ctrl + Shift і лічба 1–9.','Націсні спалучэнне…','Спалучэнне ўжо прызначана.','Сістэмнае або непадтрыманае спалучэнне.','Выключыць','Выключана','Скінуць спалучэнні','Тэкст нататкі','Захаваць у','Хуткія нататкі','Захаваць','Закрыць','Захавана ў','Адкрыць нататку','Нататка ў памяці. Паўтары захаванне.','На гэтай дошцы няма месца.'],
    en:['Quick note','Today','Search','New board','Open browser','Keyboard shortcuts','FNS only: use Ctrl + Alt (optionally with Shift) and a letter or digit, or Ctrl + Shift and a digit from 1 to 9.','Press a shortcut…','This shortcut belongs to another action.','This shortcut is reserved or not supported.','Disable','Disabled','Reset shortcuts','Note text','Save to','Quick notes','Save','Close','Saved to','Open note','The note is still in memory. Retry saving.','This board has no room for another note.'],
    de:['Schnellnotiz','Heute','Suchen','Neues Board','Browser öffnen','Tastenkürzel','Nur in FNS: Strg + Alt (optional Umschalt) und Taste A–Z oder 0–9, oder Strg + Umschalt und 1–9.','Tastenkürzel drücken…','Dieses Kürzel ist bereits belegt.','Dieses Tastenkürzel ist reserviert oder nicht verfügbar.','Deaktivieren','Deaktiviert','Kürzel zurücksetzen','Notiztext','Speichern in','Schnellnotizen','Speichern','Schließen','Gespeichert in','Notiz öffnen','Notiz im Speicher. Bitte erneut speichern.','Kein Platz für eine weitere Notiz.'],
    fr:['Note rapide','Aujourd’hui','Rechercher','Nouveau tableau','Ouvrir le navigateur','Raccourcis clavier','Dans FNS : Ctrl + Alt (Maj facultative) et une lettre ou un chiffre, ou Ctrl + Maj et un chiffre de 1 à 9.','Appuyez sur un raccourci…','Ce raccourci est déjà utilisé.','Ce raccourci est réservé ou incompatible.','Désactiver','Désactivé','Réinitialiser les raccourcis','Texte de la note','Enregistrer dans','Notes rapides','Enregistrer','Fermer','Enregistré dans','Ouvrir la note','Note en mémoire. Réessayez de l’enregistrer.','Ce tableau ne peut plus recevoir de note.'],
    zh:['快速便签','今天','搜索','新看板','打开浏览器','键盘快捷键','仅在 FNS 内有效：Ctrl + Alt（可另加 Shift）加字母或数字，或 Ctrl + Shift 加 1 至 9。','请按下快捷键…','此快捷键已用于其他操作。','此快捷键已保留或不受支持。','禁用','已禁用','重置快捷键','便签内容','保存到','快速便签','保存','关闭','已保存到','打开便签','便签仍在内存中，请重试保存。','该看板已无法添加便签。'],
    hi:['त्वरित नोट','आज','खोजें','नया बोर्ड','ब्राउज़र खोलें','कीबोर्ड शॉर्टकट','सिर्फ FNS में: Ctrl + Alt (चाहें तो Shift भी) और अक्षर या अंक, या Ctrl + Shift और 1 से 9 दबाएँ।','शॉर्टकट दबाएँ…','यह शॉर्टकट पहले से उपयोग में है।','यह शॉर्टकट सिस्टम के लिए आरक्षित है या समर्थित नहीं है।','बंद करें','बंद','शॉर्टकट रीसेट करें','नोट का टेक्स्ट','इसमें सहेजें','त्वरित नोट','सहेजें','बंद करें','इसमें सहेजा गया','नोट खोलें','नोट मेमोरी में है। फिर सहेजें।','बोर्ड पर एक और नोट के लिए जगह नहीं है।'],
    ja:['クイックメモ','今日','検索','新しいボード','ブラウザを開く','キーボードショートカット','FNS 内のみ有効：Ctrl + Alt（Shift も可）と英数字、または Ctrl + Shift と 1〜9。','ショートカットを入力…','このキーは別の操作に使用されています。','このショートカットは予約されているか、利用できません。','無効にする','無効','ショートカットを初期化','メモ本文','保存先','クイックメモ','保存','閉じる','保存先','メモを開く','メモはメモリにあります。保存し直してください。','このボードにはメモを追加できません。']
  };
  const labels=()=>words[lang()]||words.en;
  const make=(tag,id=null,cls=null)=>{const n=document.createElement(tag);if(id)n.id=id;if(cls)n.className=cls;return n;};
  const btn=(id,fn,cls)=>{const n=make('button',id,cls);n.type='button';n.addEventListener('click',fn);return n;};
  const ready=()=>started&&!!db&&!closing;
  const defaults=()=>window.fnsClean.hotkeyDefaults||{
    quickNote:'Ctrl+Alt+KeyN',today:'Ctrl+Alt+KeyT',search:'Ctrl+Alt+KeyF',newBoard:'Ctrl+Alt+KeyB',browser:'Ctrl+Alt+KeyO'
  };
  const options=()=>db?.settings?.hotkeys||{};
  const effective=(spec=options())=>({...defaults(),...spec});
  const readable=key=>key?.replace(/\b(?:Key|Digit)(?=[A-Z0-9])/g,'').split('+').join(' + ')||labels()[11];
  const code=e=>{
    if(!e.ctrlKey||e.metaKey||e.getModifierState?.('AltGraph')||
      !/^(?:Key[A-Z]|Digit[0-9])$/.test(e.code))return null;
    if(e.altKey&&e.shiftKey)return 'Ctrl+Alt+Shift+'+e.code;
    if(e.altKey&&!e.shiftKey&&e.code!=='KeyZ')return 'Ctrl+Alt+'+e.code;
    if(!e.altKey&&e.shiftKey&&/^Digit[1-9]$/.test(e.code))return 'Ctrl+Shift+'+e.code;
    return null;
  };
  let awaiting=null,preferenceStatus=null,newBoardPending=false;

  const section=make('section','shortcutPrefs'),heading=make('div',null,'tp-sec');
  const help=make('p','shortcutHelp'),status=make('p','shortcutStatus');status.setAttribute('role','status');
  section.append(heading,help);
  const rows=Object.fromEntries(actions.map((id,i)=>{
    const row=make('div',null,'shortcut-row'), label=make('label');
    const capture=btn('shortcut-'+id,()=>{
      awaiting=awaiting===id?null:id;preferenceStatus=null;sync();capture.focus();
    });
    const off=btn('shortcutOff-'+id,()=>setBinding(id,null));
    label.htmlFor=capture.id;
    capture.addEventListener('blur',()=>{if(awaiting===id){awaiting=null;sync();}});
    row.append(label,capture,off);section.append(row);
    return [id,{label,capture,off,i}];
  }));
  const reset=btn('shortcutReset',()=>{
    if(!ready())return;
    delete db.settings.hotkeys;awaiting=null;preferenceStatus=null;persistDb();sync();
  });
  section.append(status,reset);themePanel.append(section);

  function setBinding(id,binding){
    if(!ready()||!actions.includes(id))return false;
    const candidate={...options(),[id]:binding};
    if(binding&&Object.entries(effective(candidate)).some(([other,key])=>other!==id&&key===binding)){
      preferenceStatus=8;sync();return false;
    }
    try{db.settings.hotkeys=window.fnsClean.hotkeys?.(candidate)??candidate;}
    catch(_){preferenceStatus=9;sync();return false;}
    awaiting=null;preferenceStatus=null;persistDb();sync();return true;
  }

  const modal=make('dialog','fnsQuickNote');
  modal.setAttribute('aria-labelledby','quickTitle');
  const title=make('h2','quickTitle'),form=make('form');
  const textLabel=make('label'),destinationLabel=make('label');
  const area=make('textarea','quickText');area.maxLength=8000;area.required=true;area.rows=4;
  const destination=make('select','quickDestination');
  textLabel.htmlFor=area.id;destinationLabel.htmlFor=destination.id;
  const quickStatus=make('p','quickStatus');quickStatus.setAttribute('role','status');
  const actionsRow=make('div',null,'quick-actions');
  const cancel=btn('quickCancel',()=>dismiss(),'btn dim2');
  const saveButton=make('button','quickSave','btn');saveButton.type='submit';
  actionsRow.append(cancel,saveButton);
  form.append(textLabel,area,destinationLabel,destination,quickStatus,actionsRow);
  form.addEventListener('submit',e=>{e.preventDefault();void captureNote();});
  modal.append(title,form);document.body.append(modal);
  const toast=make('div','quickToast'),summary=make('span');
  toast.setAttribute('role','status');toast.hidden=true;
  const showNote=btn('quickOpen',()=>{
    if(!completed)return;
    const board=db.boards.find(b=>b.id===completed.boardId);
    const note=board?.notes.find(n=>n.id===completed.noteId);
    if(!note){toast.hidden=true;return;}
    if(focusNote)closeNoteFocus(true);
    save();
    if(state.id!==board.id)enterBoard(board);
    toast.hidden=true;
    openNoteFocus(note,true);
  },'btn dim2');
  toast.append(summary,showNote);document.body.append(toast);

  let busy=false,pending=null,draft='',savedTarget=null,completed=null,from=null,toastTimer=null;
  const hubButton=btn('quickNoteHub',e=>open(e.currentTarget),'btn blue');
  const boardButton=btn('quickNoteBoard',e=>open(e.currentTarget),'btn blue');
  const navButton=btn('quickNoteNav',e=>{
    e.stopPropagation();
    window.fnsNavigator?.collapse(true);
    const origin=e.currentTarget;
    open(origin.getClientRects().length?origin:document.getElementById('navToggle'));
  });
  document.getElementById('newBoard')?.after(hubButton);
  (document.getElementById('mobileActions')||document.getElementById('toolbar'))?.append(boardButton);
  document.getElementById('navItems')?.append(navButton);
  const special='@quick';
  function boardById(id){return db.boards.find(b=>b.id===id);}
  function open(origin=document.activeElement){
    if(!ready()||modal.open||document.querySelector('dialog[open]'))return false;
    from=origin;
    if(pending&&persisted>=pending.revision&&draft===pending.draft){pending=null;draft='';}
    if(pending&&!boardById(pending.boardId)?.notes.some(n=>n.id===pending.noteId))pending=null;
    const L=labels();
    const activeBoard=window.fnsNavigator?.current()!=='notes'&&hub.style.display==='none'?state.id:null;
    const quick=boardById(db.settings.quickBoardId);
    destination.replaceChildren(new Option(L[15]+(quick&&quick.name!==L[15]?' · '+quick.name:''),special));
    for(const b of db.boards){
      if(b.id===quick?.id)continue;
      destination.append(new Option(b.name.trim()||T('noname'),b.id));
    }
    const optionFor=id=>id===quick?.id?special:id;
    destination.value=pending?optionFor(pending.boardId):(draft&&savedTarget?savedTarget:optionFor(activeBoard)||special);
    if(!destination.value)destination.value=special;
    area.value=draft;quickStatus.textContent='';busy=false;
    destination.disabled=!!pending;saveButton.disabled=!area.value.trim();
    if(typeof modal.showModal==='function')modal.showModal();else modal.setAttribute('open','');
    area.focus();return true;
  }
  function dismiss(saved=false){
    if(busy||!modal.open)return false;
    draft=saved?'':area.value;
    savedTarget=saved?null:destination.value;
    if(typeof modal.close==='function')modal.close();else modal.removeAttribute('open');
    if(from?.isConnected&&from.getClientRects().length)from.focus({preventScroll:true});
    from=null;
    return true;
  }
  modal.addEventListener('cancel',e=>{e.preventDefault();dismiss();});
  modal.addEventListener('keydown',e=>{
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();dismiss();}
    if(e.key==='Enter'&&e.ctrlKey&&!e.altKey&&!e.metaKey&&!e.isComposing){
      e.preventDefault();e.stopPropagation();void captureNote();
    }
  });
  window.fnsWin.onBack(()=>{
    if(!modal.open)return false;
    dismiss();return true;
  });
  area.addEventListener('input',()=>{draft=area.value;saveButton.disabled=busy||!area.value.trim();});

  // Keep notes visible as separate cards. Allocate a row near the board origin
  // (or a neighbouring column for an unusually tall/full board).
  function notePosition(b){
    const tiles=b.notes.map(n=>[n.x,n.y,n.x+(n.w||240),n.y+(n.h||162)]);
    for(let i=0;i<24;i++){
      const delta=i%2?-(i+1)/2:i/2;
      const x=BOARD_CENTER-120+272*delta;
      let y=BOARD_CENTER-70;
      const blocked=tiles.filter(([l,t,r,bot])=>l<x+256&&r>x-16&&bot>=y)
        .sort((a,b)=>a[1]-b[1]);
      for(const [,top,,bottom] of blocked){
        if(top>y+185)break;
        y=Math.max(y,bottom+24);
      }
      if(y<9999700)return {x,y};
    }
    throw new RangeError(labels()[21]);
  }
  function captureTarget(selected){
    if(pending)return boardById(pending.boardId);
    if(selected!==special)return boardById(selected);
    return quickInbox();
  }
  function quickInbox(){
    let b=boardById(db.settings.quickBoardId);
    if(b)return b;
    if(db.boards.length>=4096)throw new RangeError(labels()[21]);
    const now=Date.now();
    b={id:freshId('b'),name:labels()[15],notes:[],links:[],created:now,updated:now,...hubPlacement(db.boards)()};
    db.boards.push(b);
    db.settings.quickBoardId=b.id;
    return b;
  }
  /* Trusted browser-queue consumer only. The caller validates ID and text,
     waits for flushDb() and acknowledges its native queue separately. */
  function stageBrowserNote(id,text){
    if(!ready()||window.fnsWin.platform!=='android'||
      !/^fns-browser-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)||
      typeof text!=='string'||!text.length||text.length>2000)return null;
    const count=db.boards.reduce((sum,b)=>sum+b.notes.length,0);
    const chosen=boardById(db.settings.quickBoardId);
    if(count>=50000||chosen?.notes.length>=10000)return null;
    const b=quickInbox(),now=Date.now();
    const n={id,...notePosition(b),w:240,rot:0,created:now,updated:now,imgs:[],
      marks:[],markLinks:[],tpl:'purple',paperLines:true,...window.fnsNoteMode?.defaults({documentOnly:true}),text,
      html:text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n/g,'<br>')};
    b.notes.push(n);
    b.updated=now;
    return b.id;
  }
  function toastSaved(b,n){
    completed={boardId:b.id,noteId:n.id};
    summary.textContent=labels()[18]+' «'+b.name+'»';
    toast.hidden=false;clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>{toast.hidden=true;},11000);
  }
  async function captureNote(){
    if(!ready()||busy||!modal.open||!area.value.trim())return;
    busy=true;area.disabled=true;cancel.disabled=true;saveButton.disabled=true;destination.disabled=true;quickStatus.textContent='';
    let success=false;
    try{
      const data=area.value.slice(0,8000).replace(/[\uD800-\uDFFF]/gu,'\uFFFD').replace(/\r\n?/g,'\n');
      if(!pending){
        const full=db.boards.reduce((sum,b)=>sum+b.notes.length,0)>=50000;
        const chosen=destination.value===special?boardById(db.settings.quickBoardId):boardById(destination.value);
        if(full||chosen?.notes.length>=10000)throw new RangeError(labels()[21]);
      }
      const b=captureTarget(destination.value);
      if(!b)throw new RangeError(labels()[21]);
      let n=pending?b.notes.find(n=>n.id===pending.noteId):null;
      const now=Date.now();
      if(!n){
        n={id:freshId('n'),...notePosition(b),w:240,rot:0,created:now,
          imgs:[],marks:[],markLinks:[],tpl:'purple',paperLines:true,...window.fnsNoteMode?.defaults({documentOnly:true})};
        b.notes.push(n);
      }
      n.text=data;
      n.html=data.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n/g,'<br>');
      n.updated=b.updated=now;
      persistDb();pending={boardId:b.id,noteId:n.id,revision,draft:area.value};
      if(hub.style.display!=='none')renderHub();
      else if(state.id===b.id&&!focusNote)render();
      if(window.fnsNavigator?.current()==='notes')window.fnsNavigator.sync();
      await progress(flushDb());
      pending=null;success=true;toastSaved(b,n);
    }catch(error){
      if(error instanceof RangeError)quickStatus.textContent=error.message;
      else {
        quickStatus.textContent=labels()[20];
        if(pending)showStorageError(error);
      }
    }finally{
      busy=false;area.disabled=false;cancel.disabled=false;destination.disabled=!!pending;
      saveButton.disabled=!area.value.trim();
      if(success)dismiss(true);
      else area.focus();
    }
  }

  function run(action){
    if(window.fnsWin.desktopSlim&&!['quickNote','search','newBoard','browser'].includes(action))return false;
    if(action==='quickNote')return open();
    if(action==='today')return window.fnsNavigator?.open('today')===true;
    if(action==='browser'&&typeof window.fnsBrowser?.open==='function'){window.fnsBrowser.open();return true;}
    if(action==='search'){
      if(window.fnsNavigator?.current()==='notes'){document.getElementById('fnsNoteSearch')?.focus();return true;}
      if(hub.style.display==='none'&&state.id){searchInput.focus();return true;}
      if(window.fnsNavigator?.open('notes')){document.getElementById('fnsNoteSearch')?.focus();return true;}
      return false;
    }
    if(action==='newBoard'){
      if(newBoardPending)return true;
      if(hub.style.display!=='none'&&window.fnsNavigator?.current()!=='notes'&&!transitioning){
        document.getElementById('newBoard').click();return true;
      }
      newBoardPending=true;
      window.fnsNavigator?.open('boards');
      const startedAt=Date.now();
      const mounted=()=>{
        if(!ready()||Date.now()-startedAt>2600){newBoardPending=false;return;}
        if(hub.style.display!=='none'&&!transitioning){
          newBoardPending=false;document.getElementById('newBoard').click();
        }else setTimeout(mounted,65);
      };
      mounted();return true;
    }
    return false;
  }
  window.addEventListener('keydown',e=>{
    if(!ready()||e.repeat||e.isComposing||e.keyCode===229||e.defaultPrevented)return;
    if(awaiting&&themePanel.classList.contains('show')){
      if(e.key==='Escape'){
        awaiting=null;preferenceStatus=null;sync();e.preventDefault();e.stopImmediatePropagation();return;
      }
      if(e.key==='Tab'||['Alt','Control','Meta','Shift','AltGraph'].includes(e.key))return;
      const k=code(e);
      if(k){e.preventDefault();e.stopImmediatePropagation();setBinding(awaiting,k);}
      else {
        preferenceStatus=9;sync();
        // Keep button keyboard activation from cancelling capture, but never
        // swallow a system/browser chord that wasn't accepted.
        if(!e.metaKey&&!e.ctrlKey&&!e.altKey){e.preventDefault();e.stopImmediatePropagation();}
      }
      return;
    }
    const editing=e.target?.closest?.('input,textarea,select,[contenteditable="true"],[contenteditable="plaintext-only"],[role="textbox"]');
    if((editing&&editing.getClientRects().length>0)||noteFocus.classList.contains('show')||
      document.querySelector('dialog[open]')||themePanel.classList.contains('show')||
      langPick.classList.contains('show')||trainAskEl.classList.contains('show')||
      cpick.classList.contains('show')||guide.classList.contains('show')||transitioning)return;
    const k=code(e);
    if(!k)return;
    const action=actions.find(a=>effective()[a]===k);
    if(action&&run(action)){e.preventDefault();e.stopImmediatePropagation();}
  },true);

  function sync(){
    if(!ready())return;
    const L=labels(),keys=effective();
    heading.textContent=L[5];help.textContent=L[6];reset.textContent=L[12];
    status.textContent=preferenceStatus!=null?L[preferenceStatus]:awaiting?L[7]:'';
    for(const [id,{label,capture,off,i}] of Object.entries(rows)){
      label.textContent=L[i];capture.textContent=awaiting===id?L[7]:readable(keys[id]);
      capture.setAttribute('aria-pressed',String(awaiting===id));
      off.textContent=L[10];off.disabled=keys[id]===null;
      off.setAttribute('aria-label',L[10]+' · '+L[i]);
    }
    for(const trigger of [hubButton,boardButton,navButton]){
      trigger.textContent=L[0];window.fnsIcons?.set(trigger,'memo');
      trigger.title=L[0]+(keys.quickNote?' · '+readable(keys.quickNote):'');
      if(keys.quickNote)trigger.setAttribute('aria-keyshortcuts',keys.quickNote.replace(/^Ctrl\b/,'Control').replace(/\b(?:Key|Digit)(?=[A-Z0-9])/g,''));
      else trigger.removeAttribute('aria-keyshortcuts');
      labelTrigger(trigger);
    }
    title.textContent=L[0];textLabel.textContent=L[13];destinationLabel.textContent=L[14];
    saveButton.textContent=L[16];cancel.textContent=L[17];showNote.textContent=L[19];
    area.setAttribute('aria-describedby','quickStatus');
  }
  function labelTrigger(trigger){
    trigger.setAttribute('aria-haspopup','dialog');
    trigger.setAttribute('aria-controls',modal.id);
  }
  new MutationObserver(sync).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:['inert']});
  new MutationObserver(()=>{
    if(!themePanel.classList.contains('show')){awaiting=null;preferenceStatus=null;}
    sync();
  }).observe(themePanel,{attributes:true,attributeFilter:['class']});
  Object.defineProperty(window,'fnsShortcuts',{value:Object.freeze({sync,openQuickNote:open,stageBrowserNote})});
})();

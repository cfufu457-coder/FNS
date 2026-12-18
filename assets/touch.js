/* Mobile interaction only. Mouse, wheel, toolbar structure, and the original
   drawing code still work as before on a desktop. No remote resource loads. */
(() => {
  const platform=window.fnsWin.platform;
  document.body.dataset.fnsPlatform=platform;
  const phone=platform==='android'||(platform==='web'&&matchMedia('(pointer:coarse) and (max-width:960px)').matches);
  if(phone)document.body.classList.add('fns-phone');
  window.fnsWin.onBack(()=>{
    if(closing)return true;
    const exportDialog=document.getElementById('fnsDocExport');
    if(exportDialog?.open){exportDialog.close();return true;}
    if(window.fnsDismissCutscene){window.fnsDismissCutscene();return true;}
    if(cpick.classList.contains('show')){closePicker();return true;}
    if(guide.classList.contains('show')){closeGuide();return true;}
    if(trainAskEl.classList.contains('show')){trainAskEl.classList.remove('show');return true;}
    if(themePanel.classList.contains('show')){themePanel.classList.remove('show');return true;}
    if(!started||langPick.classList.contains('show'))return false;
    if(transitioning)return true;
    if(focusNote){closeNoteFocus(true);return true;}
    if(exitPinMode())return true;
    if(linkMode){linkBtn.click();return true;}
    if(hubLinkMode){hubLinkBtn.click();return true;}
    if(state.id){goHome();return true;}
    return false;
  });
  for(const id of ['onTopToggle','blurToggle']){
    document.getElementById(id)?.closest('.tp-row')?.classList.add('desktop-window-setting');
  }

  const actions=document.createElement('div');
  actions.id='mobileActions';
  actions.setAttribute('role','group');
  const toolbar=document.getElementById('toolbar');
  toolbar.insertBefore(actions,document.getElementById('link'));
  for(const id of ['link','wipe','shareBtn','themeBtn','helpBtn'])actions.append(document.getElementById(id));

  if(window.visualViewport){
    const viewport=window.visualViewport;
    const update=()=>document.documentElement.style.setProperty('--fns-view-height',Math.floor(viewport.height)+'px');
    viewport.addEventListener('resize',update);
    update();
  }

  const points=new Map();
  let pinch=null, multi=false, tap=null, dragged=false, lastPinchEnd=-Infinity;
  function geometry(){
    const [a,b]=points.values(),rect=wrap.getBoundingClientRect();
    return {x:(a.x+b.x)/2-rect.left,y:(a.y+b.y)/2-rect.top,dist:Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))};
  }
  function stop(e){if(e.cancelable)e.preventDefault();e.stopImmediatePropagation();}
  const position=e=>({x:e.clientX,y:e.clientY});
  const isTouch=e=>e.pointerType==='touch'||e.pointerType==='pen';

  wrap.addEventListener('pointerdown',e=>{
    if(!isTouch(e)||window.fnsCanvasModules?.owns()||e.target.closest('#phoneBlank,#fnsSketchTools,.fns-canvas-module,.fns-canvas-popup'))return;
    points.set(e.pointerId,position(e));
    if(points.size===1&&!multi){
      // Remember the first contact for pinch, but a drawing gesture must
      // never also activate a note, link, pin or board pan.
      if(wrap.classList.contains('sketch-engaged')){tap=null;return;}
      const editor=e.target.closest('.note .editor');
      const pair=phone&&linkMode?e.target.closest('.note'):null;
      tap=(pair||editor&&!linkMode&&!editor.closest('.markmode'))?
        {id:e.pointerId,x:e.clientX,y:e.clientY,editor,pair,px:panX,py:panY}:null;
      dragged=false;
      // Do not change links on pointerdown: a second finger may start a pinch.
      if(pair)stop(e);
      return;
    }
    tap=null;
    multi=true;
    window.fnsSketch?.cancelGesture();
    if(heldPin)releasePin({pointerId:heldPin.id});
    cancelBoardMove();panDrag=null;
    const {x,y,dist}=geometry();
    pinch={dist,zoom,x:(x-panX)/zoom,y:(y-panY)/zoom};
    for(const id of points.keys())try{wrap.setPointerCapture(id);}catch(_){}
    stop(e);
  },{capture:true,passive:false});

  window.addEventListener('pointermove',e=>{
    if(!points.has(e.pointerId))return;
    points.set(e.pointerId,position(e));
    if(tap&&Math.hypot(tap.x-e.clientX,tap.y-e.clientY)>9){
      // A swipe on the preview pans the board; only the grip moves a card.
      if(phone)panDrag={sx:tap.x,sy:tap.y,px:tap.px,py:tap.py};
      tap=null;dragged=true;
    }
    if(!multi)return;
    if(pinch&&points.size>=2){
      const {x,y,dist}=geometry();
      zoom=Math.min(2.5,Math.max(.01,pinch.zoom*dist/pinch.dist));
      panX=x-pinch.x*zoom;panY=y-pinch.y*zoom;
      applyView();
    }
    stop(e);
  },{capture:true,passive:false});

  function release(e){
    if(!points.delete(e.pointerId))return;
    if(multi){
      pinch=null;
      if(points.size>=2){
        const {x,y,dist}=geometry();
        pinch={dist,zoom,x:(x-panX)/zoom,y:(y-panY)/zoom};
      }
      if(!points.size){multi=false;lastPinchEnd=performance.now();wrap.style.cursor='';fitBoard();}
      stop(e);
      return;
    }
    const selected=tap;
    tap=null;
    if(e.type==='pointerup'&&selected&&!dragged&&!focusNote&&!document.querySelector('dialog[open]')&&
      Math.hypot(selected.x-e.clientX,selected.y-e.clientY)<=9){
      if(selected.pair){
        if(linkMode&&selected.pair.isConnected)selected.pair.dispatchEvent(new PointerEvent('pointerdown',{
          bubbles:true,cancelable:true,pointerType:'mouse',button:0
        }));
        return;
      }
      const note=get(selected.editor.closest('.note')?.dataset.id);
      if(note&&selected.editor.isConnected)openNoteFocus(note,true);
    }
  }
  window.addEventListener('pointerup',release,{capture:true,passive:false});
  window.addEventListener('pointercancel',release,{capture:true,passive:false});
  wrap.addEventListener('dblclick',e=>{
    if(performance.now()-lastPinchEnd<350)stop(e);
  },{capture:true,passive:false});

  let heldPin=null;
  wrap.addEventListener('pointerdown',e=>{
    if(!isTouch(e)||heldPin||multi||linkMode||wrap.classList.contains('sketch-engaged'))return;
    const mark=e.target.closest('.mark');
    if(!mark||mark.closest('.markmode'))return;
    const {pointerId:id,clientX:x,clientY:y}=e;
    heldPin={id,x,y,timer:setTimeout(()=>{
      if(mark.isConnected)mark.dispatchEvent(new MouseEvent('contextmenu',{bubbles:true,cancelable:true}));
      heldPin=null;
    },600)};
  },true);
  function releasePin(e){
    if(heldPin?.id===e.pointerId){clearTimeout(heldPin.timer);heldPin=null;}
  }
  function resetTouches(){
    points.clear();multi=false;pinch=null;tap=null;
    if(heldPin)releasePin({pointerId:heldPin.id});
    panDrag=null;wrap.style.cursor='';endHubPan();
  }
  function suspend(){
    resetTouches();cancelBoardMove();window.fnsSketch?.cancelGesture();
  }
  window.fnsWin.onSuspend?.(suspend);
  window.fnsWin.onWindowBlur?.(suspend);
  window.addEventListener('blur',resetTouches);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)resetTouches();});
  window.addEventListener('pointerup',releasePin,true);
  window.addEventListener('pointercancel',releasePin,true);
  window.addEventListener('pointermove',e=>{
    if(heldPin?.id===e.pointerId&&Math.hypot(e.clientX-heldPin.x,e.clientY-heldPin.y)>8)releasePin(e);
  },true);
  // Enhance only transient preview nodes: nothing here is serialized into the document.
  if(!phone)return;
  const labels={
    ru:['Здесь появятся заметки','Создать заметку','Показать всю доску','Действия с заметкой','Метки','Разорвать связь','Перетащи за верх карточки'],
    en:['Your notes go here','Create a note','Fit all notes','Note actions','Pins','Unlink','Drag the top to move'],
    be:['Тут з’явяцца нататкі','Стварыць нататку','Паказаць усе','Дзеянні','Меткі','Разарваць сувязь','Цягніце за верх карткі'],
    de:['Hier erscheinen deine Notizen','Notiz erstellen','Alles anzeigen','Notizaktionen','Markierungen','Verknüpfung lösen','Karte oben ziehen'],
    fr:['Vos notes apparaîtront ici','Créer une note','Tout afficher','Actions','Repères','Dissocier','Faites glisser le haut'],
    zh:['便签将显示在这里','创建便签','显示全部','便签操作','标记','取消关联','拖动卡片顶部'],
    hi:['यहाँ आपके नोट दिखेंगे','नोट बनाएँ','सभी नोट दिखाएँ','नोट के विकल्प','पिन','लिंक हटाएँ','ऊपर से खींचें'],
    ja:['ここにメモが表示されます','メモを作成','全体を表示','メモの操作','ピン','リンクを解除','カード上部をドラッグ']
  };
  const msg=i=>(labels[lang()]||labels.en)[i];
  const el=(tag,cls)=>{const a=document.createElement(tag);if(cls)a.className=cls;return a;};
  const icon=window.fnsIcons.node;
  const button=(label,d,action)=>{
    const a=el('button');a.type='button';a.setAttribute('aria-label',label);
    if(d)a.append(icon(d));a.addEventListener('click',action);return a;
  };
  // Keep the current point under the centre of the viewport when the phone
  // rotates. A resize changes the camera only, never persisted note positions.
  let previous=null;
  function preserveCentre(){
    const w=wrap.clientWidth,h=wrap.clientHeight;
    if(!state.id||!w||!h){previous=null;return;}
    if(previous?.id===state.id){
      panX+=(w-previous.w)/2;
      panY+=(h-previous.h)/2;
      applyView();
    }
    previous={w,h,id:state.id};
  }
  if(window.ResizeObserver)new ResizeObserver(preserveCentre).observe(wrap);
  else window.addEventListener('resize',preserveCentre);
  const dock=document.getElementById('zoomer');
  const fit=button(msg(2),'fit',()=>{
    const rect=wrap.getBoundingClientRect(),dockTop=dock.getBoundingClientRect().top;
    const h=Math.min(rect.height,dockTop-rect.top);
    if(!state.id||!state.notes.length||h<50)return centerOnBoardCenter();
    let x1=Infinity,y1=Infinity,x2=-Infinity,y2=-Infinity;
    for(const node of board.querySelectorAll('.note')){
      const r=node.getBoundingClientRect();
      x1=Math.min(x1,r.left);y1=Math.min(y1,r.top);x2=Math.max(x2,r.right);y2=Math.max(y2,r.bottom);
    }
    if(!Number.isFinite(x1))return;
    const x=((x1+x2)/2-rect.left-panX)/zoom,y=((y1+y2)/2-rect.top-panY)/zoom;
    zoom=Math.max(.01,Math.min(1,(rect.width-36)*zoom/(x2-x1),(h-36)*zoom/(y2-y1)));
    panX=rect.width/2-x*zoom;panY=h/2-y*zoom;applyView();
  });
  fit.className='zbtn';fit.id='phoneFit';
  dock.lastElementChild.prepend(fit);
  const blank=el('div');blank.id='phoneBlank';blank.hidden=true;
  // Static artwork, never made from note text or a user's markup.
  blank.innerHTML='<svg aria-hidden="true" viewBox="0 0 144 90"><g fill="#302844" stroke="#8471a8" stroke-width="1.5"><rect x="11" y="12" width="57" height="59" rx="9" transform="rotate(-9 40 42)"/><rect x="79" y="24" width="51" height="56" rx="9" transform="rotate(8 104 52)"/></g><path d="M22 36l30-5m-28 15 21-4m47 9 26 4m-28 5 15 3" fill="none" stroke="#c2a9ff" stroke-width="3" stroke-linecap="round"/><path d="M36 15Q61 51 108 27" fill="none" stroke="#ffb389" stroke-width="2"/><g fill="#ffb389"><circle cx="36" cy="15" r="5"/><circle cx="108" cy="27" r="5"/></g></svg>';
  const title=el('strong'),create=button(msg(1),'',()=>document.getElementById('add').click());
  create.addEventListener('pointerdown',e=>e.stopPropagation());
  blank.append(title,create);wrap.append(blank);
  function translate(){
    title.textContent=msg(0);create.textContent=msg(1);window.fnsIcons.set(create,'plus');create.setAttribute('aria-label',msg(1));fit.title=msg(2);
    for(const b of dock.querySelectorAll('button'))if(b.title)b.setAttribute('aria-label',b.title);
  }
  new MutationObserver(translate).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  translate();

  const sheet=el('dialog');sheet.id='phoneNoteSheet';document.body.append(sheet);
  const close=()=>{if(!sheet.open)return false;sheet.close();sheet.replaceChildren();return true;};
  window.fnsWin.onBack(close);
  sheet.addEventListener('cancel',e=>{e.preventDefault();close();});
  sheet.addEventListener('click',e=>{if(e.target===sheet&&e.clientY<sheet.getBoundingClientRect().top)close();});
  function options(card){
    const n=get(card.dataset.id);if(!n||linkMode||focusNote||sheet.open)return;
    const flag=card.querySelector('.flag');
    const [photo,marks,open,del]=card.querySelectorAll('.mini');
    sheet.replaceChildren();sheet.setAttribute('aria-label',msg(3));
    const top=el('div','sheetHead'),name=el('strong');
    const label=note=>((note.text||'').trim().split('\n')[0]||T('noname'));
    name.textContent=label(n).slice(0,100);
    top.append(name,button(T('cancel'),'close',close));
    const colors=el('div','sheetColors');sheet.append(top,colors);
    const valid=()=>card.isConnected&&get(n.id)===n;
    for(const c of NOTE_FLAG_COLORS){
      const b=button(T('pick')+' '+c,'',()=>{close();if(valid())setNoteColor(n,card,c,flag);});
      b.style.setProperty('--sw',c);b.setAttribute('aria-pressed',String(n.flag===c));colors.append(b);
    }
    colors.append(button(T('resetC'),'clear',()=>{
      close();if(valid())clearNoteColor(n,card,flag);
    }));
    colors.lastChild.append(document.createTextNode(T('resetC')));
    function row(name,d,fn,confirm=false){
      const a=button(name,d,()=>{
        if(confirm&&!a.classList.contains('confirm')){
          a.classList.add('confirm');a.lastChild.textContent=T('sure')+' '+name;a.setAttribute('aria-label',T('sure')+' '+name);
          return;
        }
        close();if(valid())fn();
      });
      a.append(document.createTextNode(name));sheet.append(a);return a;
    }
    row(T('nfOpen'),'edit',()=>open.click());
    row(T('photo'),'photo',()=>photo.click());
    if(window.fnsCardColor)row(window.fnsCardColor.label(),'palette',()=>window.fnsCardColor.open(n,card.querySelector('.phoneOptions')));
    row(card.classList.contains('markmode')?T('ok'):msg(4),'pin',()=>marks.click());
    const links=state.links.filter(edge=>edge.includes(n.id));
    if(links.length){
      const peers=new Map(state.notes.map(x=>[x.id,x]));
      for(const edge of links){
        const peer=peers.get(edge.find(id=>id!==n.id));
        if(peer)row(msg(5)+': '+label(peer).slice(0,32),
          'unlink',
          ()=>{state.links=state.links.filter(pair=>pair!==edge);markDirty();save();drawLinks();},true);
      }
    }
    row(T('del'),'trash',()=>{
      // Use the canonical deletion path only after two explicit taps here.
      del.dataset.arm='1';del.click();
    },true).classList.add('sheetDelete');
    sheet.showModal();sheet.scrollTop=0;
  }
  function decorate(card){
    if(!card.matches('.note')||card.querySelector('.phoneOptions'))return;
    const head=card.querySelector('.head'),ed=card.querySelector('.editor'),flag=card.querySelector('.flag');
    head.title=msg(6);
    const more=button(msg(3),'dots',e=>{
      e.stopPropagation();
      if(card.classList.contains('markmode'))card.querySelector('.mini.active')?.click();else options(card);
    });
    more.className='phoneOptions';head.append(more);
    const dots=more.firstChild;
    card.querySelectorAll('.mini')[1].addEventListener('click',()=>{
      const active=card.classList.contains('markmode');
      more.replaceChildren(active?icon('check'):dots);
      more.setAttribute('aria-label',active?T('ok'):msg(3));
    });
    flag.addEventListener('click',e=>{stop(e);options(card);},true);
    ed.tabIndex=0;ed.setAttribute('role','button');
    ed.addEventListener('click',e=>{
      if(e.detail||linkMode||card.classList.contains('markmode'))return;
      const n=get(card.dataset.id);if(n)openNoteFocus(n,true);
    });
    ed.addEventListener('keydown',e=>{
      if(!['Enter',' '].includes(e.key)||linkMode||card.classList.contains('markmode'))return;
      const n=get(card.dataset.id);if(n){e.preventDefault();openNoteFocus(n,true);}
    });
  }
  function updateBoard(records){
    for(const rec of records)for(const card of rec.addedNodes)if(card.nodeType===1&&card.isConnected)decorate(card);
    blank.hidden=!state.id||!!state.notes.length;
    if(!state.id)previous=null;
    else if(previous?.id!==state.id)preserveCentre();
    dock.classList.toggle('noNotes',!state.notes.length);
  }
  const obs=new MutationObserver(updateBoard);
  obs.observe(board,{childList:true});
  obs.observe(document.body,{attributes:true,attributeFilter:['class']});
})();


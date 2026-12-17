/* Android pocket routes: project data remains owned by the shared renderer. */
(() => {
  'use strict';
  if(window.fnsWin.platform!=='android')return;
  const host=document.body,by=id=>document.getElementById(id);
  const toolbar=by('toolbar'),canvas=by('wrap'),search=by('search');
  const appNav=by('fnsNavigator'),icons=window.fnsIcons;
  if(!toolbar||!canvas||!appNav||!icons)return;
  host.classList.add('fns-pocket');

  const words={
    ru:['Список','Холст','Новая заметка','На доске пока пусто','Добавь заметку или открой холст, чтобы рисовать и связывать карточки.','Ничего не найдено','Показать ещё','Пустая заметка','Вид доски'],
    en:['List','Canvas','New note','Nothing on this board yet','Add a note or open the canvas to draw and connect cards.','No matches','Show more','Empty note','Board view'],
    be:['Спіс','Палатно','Новая нататка','Дошка пакуль пустая','Дадай нататку або адкрый палатно, каб маляваць і злучаць карткі.','Нічога не знойдзена','Паказаць яшчэ','Пустая нататка','Выгляд дошкі'],
    de:['Liste','Leinwand','Neue Notiz','Dieses Board ist noch leer','Erstelle eine Notiz oder öffne die Leinwand zum Zeichnen und Verbinden.','Keine Treffer','Mehr anzeigen','Leere Notiz','Boardansicht'],
    fr:['Liste','Canevas','Nouvelle note','Ce tableau est encore vide','Ajoute une note ou ouvre le canevas pour dessiner et relier des cartes.','Aucun résultat','Afficher la suite','Note vide','Vue du tableau'],
    zh:['列表','画布','新便签','此看板暂无内容','添加便签，或打开画布绘图和连接卡片。','未找到结果','显示更多','空便签','看板视图'],
    hi:['सूची','कैनवस','नया नोट','इस बोर्ड पर अभी कुछ नहीं है','नोट जोड़ें या चित्र बनाने और कार्ड जोड़ने के लिए कैनवस खोलें।','कोई परिणाम नहीं','और दिखाएँ','खाली नोट','बोर्ड दृश्य'],
    ja:['リスト','キャンバス','新規メモ','このボードは空です','メモを追加するか、キャンバスで描画やカードの接続ができます。','結果なし','さらに表示','空のメモ','ボードの表示']
  };
  const msg=i=>(words[document.documentElement.lang]||words.en)[i];
  function make(tag,id,text){
    const node=document.createElement(tag);if(id)node.id=id;if(text)node.textContent=text;return node;
  }
  function button(id,key,run){
    const b=make('button',id);b.type='button';
    if(key)icons.set(b,key);
    b.addEventListener('click',run);return b;
  }
  const modes=make('div','pocketBoardModes'),switcher=make('div','pocketBoardSwitcher');
  switcher.setAttribute('role','group');
  const asList=button('pocketList','view-list',()=>setMode(false));
  const asCanvas=button('pocketCanvas','board',()=>setMode(true));
  const add=button('pocketAdd','plus',()=>by('add').click());
  asList.setAttribute('aria-controls','pocketNoteList');
  asCanvas.setAttribute('aria-controls','wrap');
  switcher.append(asList,asCanvas);
  modes.append(switcher,add);toolbar.after(modes);

  const list=make('section','pocketNoteList'),rows=make('div','pocketNoteRows'),empty=make('div','pocketNoteEmpty');
  const graphic=make('span','pocketEmptyGraphic'),emptyTitle=make('h2','pocketEmptyTitle'),
    emptyCopy=make('p','pocketEmptyCopy'),addEmpty=button('pocketEmptyAdd','plus',()=>by('add').click());
  graphic.setAttribute('aria-hidden','true');icons.set(graphic,'notes');
  empty.append(graphic,emptyTitle,emptyCopy,addEmpty);
  const more=button('pocketBoardMore',null,()=>{limit+=60;updateList();});
  const noMatches=make('p','pocketNoteStatus');noMatches.setAttribute('role','status');
  list.append(rows,empty,noMatches,more);canvas.before(list);
  let current=null, spatial=false, limit=60, updateRequested=false;

  function setMode(next){
    if(spatial===next||(!next&&linkMode))return;
    if(!next){
      const sketch=by('fnsSketchTools')?.querySelector('[data-sketch=tool]');
      if(sketch?.getAttribute('aria-expanded')==='true')sketch.click();
    }
    spatial=next;
    syncViews();
  }
  function syncViews(){
    const boardVisible=started&&!!state.id&&!host.classList.contains('inhub')&&!host.classList.contains('fns-notes');
    modes.hidden=!boardVisible;
    list.hidden=!boardVisible||spatial;
    host.classList.toggle('pocket-list-mode',boardVisible&&!spatial);
    // Keep measurable canvas geometry while showing the list; its pan and zoom
    // are untouched and resume when Canvas is opened.
    canvas.inert=boardVisible&&!spatial;
    asList.setAttribute('aria-pressed',String(!spatial));
    asCanvas.setAttribute('aria-pressed',String(spatial));
    asList.disabled=!!linkMode;
    if(boardVisible&&!spatial)updateList();
  }
  function textFor(n){
    // Preview values are never interpreted as markup or passed to the bridge.
    return (window.fnsNoteMode?.preview(n)??n.text??stripHtmlPreview(n.html)).trim();
  }
  function updateList(){
    if(!started||!state.id||list.hidden)return;
    const q=search.value.trim().toLocaleLowerCase(lang());
    const all=state.notes;
    let shown=0,hasMore=false;
    const frag=document.createDocumentFragment();
    for(const n of all){
      const copy=textFor(n);
      if(q&&!copy.toLocaleLowerCase(lang()).includes(q))continue;
      if(shown>=limit){hasMore=true;break;}
      const lines=copy.split(/\r?\n/).map(x=>x.trim()).filter(Boolean);
      const rest=lines.slice(1).join(' ').slice(0,150);
      const row=button(null,null,()=>{
        if(focusNote||closing||!state.notes.includes(n))return;
        openNoteFocus(n,true);
      });
      const motif=make('span',null),content=make('span',null),ts=make('time',null,fmtTs(n.updated||n.created));
      row.className='pocket-note-row';row.dataset.noteId=n.id;
      motif.className='pocket-note-motif';
      const thumb=window.fnsPhotoTransfer?.thumbnail(motif,n);
      const photoLabel=thumb?.alt;
      if(thumb){motif.classList.add('pocket-photo-motif');thumb.alt='';}
      else {motif.setAttribute('aria-hidden','true');icons.set(motif,n.editorMode==='presentation'?'board':n.editorMode==='drawing'?'edit':'note');}
      const heading=make('strong',null,(lines[0]||photoLabel||msg(7)).slice(0,120));
      if(/^#[a-f0-9]{6}$/i.test(n.bg||n.flag||''))motif.style.setProperty('--pocket-note-tone',n.bg||n.flag);
      content.className='pocket-note-content';
      content.append(heading);
      if(rest)content.append(make('span',null,rest));
      content.append(ts);row.append(motif,content);
      frag.append(row);shown++;
    }
    const activeId=rows.contains(document.activeElement)?document.activeElement?.dataset.noteId:null;
    rows.replaceChildren(frag);
    if(activeId)Array.from(rows.children).find(row=>row.dataset.noteId===activeId)?.focus({preventScroll:true});
    empty.hidden=shown>0||!!q;
    noMatches.hidden=!q||shown>0;
    more.hidden=!hasMore;
  }
  function sync(){
    if(!started)return;
    const id=state.id||null;
    if(id!==current){
      current=id;spatial=false;list.scrollTop=0;limit=60;
    }
    if(linkMode)spatial=true;
    syncViews();
  }
  function queue(){
    if(updateRequested)return;
    updateRequested=true;
    requestAnimationFrame(()=>{updateRequested=false;sync();});
  }
  function localize(){
    asList.textContent=msg(0);asCanvas.textContent=msg(1);add.textContent=msg(2);
    emptyTitle.textContent=msg(3);emptyCopy.textContent=msg(4);noMatches.textContent=msg(5);
    more.textContent=msg(6);addEmpty.textContent=msg(2);switcher.setAttribute('aria-label',msg(8));
    list.setAttribute('aria-label',msg(0));by('add').setAttribute('aria-label',msg(2));
    queue();
  }
  new MutationObserver(queue).observe(host,{attributes:true,attributeFilter:['class','inert']});
  new MutationObserver(queue).observe(board,{childList:true});
  new MutationObserver(queue).observe(linkBtn,{attributes:true,attributeFilter:['class']});
  new MutationObserver(localize).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  search.addEventListener('input',()=>{limit=60;list.scrollTop=0;updateList();});
  by('fmSearch').addEventListener('click',updateList);
  search.addEventListener('keydown',e=>{if(e.key==='Escape')updateList();});
  appNav.addEventListener('click',e=>{
    if(e.target.closest('#link'))setMode(true);
  },true);
  const mascot=by('fnsCfufix')?.querySelector('.fns-cfufix-art');
  const badge=()=>{
    if(!mascot)return;
    const css=getComputedStyle(mascot);
    mascot.classList.toggle('pocket-guide-badge',!css.getPropertyValue('--fns-cfufix-idle').trim()&&!css.getPropertyValue('--fns-mascot-image').trim());
  };
  addEventListener('fns:assistant-profile',badge);
  badge();
  localize();
})();

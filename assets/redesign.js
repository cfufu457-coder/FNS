/* Board-first workspace. Views read the existing model, never replace it. */
(() => {
  'use strict';
  const by=id=>document.getElementById(id);
  const el=(tag,id,cls)=>{
    const node=document.createElement(tag);
    if(id)node.id=id;
    if(cls)node.className=cls;
    return node;
  };
  const host=document.body,phone=host.classList.contains('fns-phone');
  const icons=window.fnsIcons;
  const copy={
    ru:['Доски','Поиск по доскам','Галерея','Карта связей','Браузер','Настройки','Дополнения','Ничего не найдено','Первая доска','Рисуй, добавляй заметки и соединяй идеи на одном холсте.','Начни с чистого холста','Добавить заметку','Пустая доска','Объекты','Открыть','Закрыть','Расширенные настройки','Быстрая заметка','Инструменты','Все доски'],
    en:['Boards','Search boards','Gallery','Connection map','Browser','Settings','Extras','No matches','Your first board','Draw, add notes and connect ideas on one canvas.','Start with a blank canvas','Add a note','Empty board','Objects','Open','Close','Advanced settings','Quick note','Tools','All boards'],
    be:['Дошкі','Пошук па дошках','Галерэя','Карта сувязяў','Браўзер','Налады','Дадаткі','Нічога не знойдзена','Першая дошка','Малюй, дадавай нататкі і звязвай ідэі на адным палатне.','Пачні з чыстага палатна','Дадаць нататку','Пустая дошка','Аб’екты','Адкрыць','Закрыць','Дадатковыя налады','Хуткая нататка','Інструменты','Усе дошкі'],
    de:['Boards','Boards suchen','Galerie','Verknüpfungen','Browser','Einstellungen','Extras','Keine Treffer','Dein erstes Board','Zeichne, schreibe und verbinde Ideen auf einer Fläche.','Mit einer leeren Fläche beginnen','Notiz hinzufügen','Leeres Board','Objekte','Öffnen','Schließen','Weitere Einstellungen','Schnellnotiz','Werkzeuge','Alle Boards'],
    fr:['Tableaux','Chercher un tableau','Galerie','Connexions','Navigateur','Réglages','Extras','Aucun résultat','Premier tableau','Dessine, ajoute des notes et relie tes idées sur une toile.','Commencer sur une toile vierge','Ajouter une note','Tableau vide','Objets','Ouvrir','Fermer','Réglages avancés','Note rapide','Outils','Tous les tableaux'],
    zh:['看板','搜索看板','画廊','关系图','浏览器','设置','更多功能','没有结果','首个看板','在同一画布上绘图、添加便签、连接想法。','从空白画布开始','添加便签','空白看板','对象','打开','关闭','高级设置','快速便签','工具','全部看板'],
    hi:['बोर्ड','बोर्ड खोजें','गैलरी','संबंध नक्शा','ब्राउज़र','सेटिंग्स','अतिरिक्त','कोई परिणाम नहीं','पहला बोर्ड','एक ही कैनवास पर चित्र बनाएँ, नोट जोड़ें और विचार जोड़ें।','खाली कैनवास से शुरू करें','नोट जोड़ें','खाली बोर्ड','वस्तुएँ','खोलें','बंद करें','उन्नत सेटिंग','त्वरित नोट','टूल','सभी बोर्ड'],
    ja:['ボード','ボードを検索','ギャラリー','関連マップ','ブラウザー','設定','その他の機能','該当なし','最初のボード','ひとつのキャンバスで絵を描き、メモを加え、アイデアをつなぎます。','空のキャンバスから始める','メモを追加','空のボード','オブジェクト','開く','閉じる','詳細設定','クイックメモ','ツール','すべてのボード']
  };
  const word=i=>(copy[lang()]||copy.en)[i];
  const localized=[];
  function label(node,s){node.setAttribute('aria-label',s);node.title=s;}
  function useText(node,i){localized.push(()=>{node.textContent=word(i);});return node;}
  function button(id,key,i,action,compact=false){
    const b=el('button',id,'atlas-button');
    b.type='button';
    icons?.set(b,key);
    localized.push(()=>{if(!compact)b.textContent=word(i);label(b,word(i));});
    b.addEventListener('click',action);
    return b;
  }
  function watch(target,fn,opts={childList:true}){
    if(target)new MutationObserver(fn).observe(target,opts);
  }
  const inMap=()=>hub.classList.contains('fm-map');
  const browserAvailable=window.fnsBrowser?.supported()===true;
  const openBrowser=()=>window.fnsBrowser.open();
  const nav=by('fnsNavigator'),menu=by('navPanel'),create=by('newBoard'),importer=by('importBtn');
  const top=by('hubTop'),actions=by('hubBtns');
  const panel=el('section','atlasPanel');
  const title=useText(el('h1','atlasTitle'),0);
  const total=el('span','atlasTotal');
  const field=el('label','atlasField'),filter=el('input','atlasSearch');
  const noResults=useText(el('p','atlasNoMatches'),7);
  noResults.setAttribute('role','status');
  filter.type='search';filter.autocomplete='off';filter.spellcheck=false;
  field.append(filter);icons?.set(field,'search');
  const modes=el('div','atlasModes');
  const gallery=button('atlasGallery','grid',2,()=>setMap(false),true);
  const map=button('atlasMap','link',3,()=>setMap(true),true);
  modes.append(gallery,map);
  const art=()=>{
    const stack=el('div',null,'atlas-art');
    stack.setAttribute('aria-hidden','true');
    for(const key of ['note','board','edit']){
      const sheet=el('i');icons?.set(sheet,key);stack.append(sheet);
    }
    return stack;
  };
  const blank=el('section','atlasBlank');
  const welcome=useText(el('h2'),8),explain=useText(el('p'),9);
  const deskBrowser=button('atlasBrowser','browser',4,openBrowser);
  deskBrowser.hidden=!browserAvailable;
  const navList=el('div','atlasNavBoards');
  const navListLabel=useText(el('div'),19);navListLabel.className='atlas-kicker';
  const navBoards=el('div','atlasBoardItems');
  navList.append(navListLabel,navBoards);
  if(!phone){
    const row=el('div','atlasRow');
    row.append(title,total,field,modes);
    const brand=by('hubTitle');
    top.prepend(brand,deskBrowser);
    // Keep platform hooks attached to the original controls, but desktop
    // Settings now has one visible entry point in the side tray.
    by('themeBtnHub').hidden=true;
    by('themeBtn').hidden=true;
    top.after(row,noResults);
    actions.append(hubLinkBtn,importer,create);
    panel.append(actions);row.append(panel);
    blank.append(art(),welcome,explain);hub.insertBefore(blank,hubScroll);
    const trayExtras=el('section','navExtras');
    const trayHeading=useText(el('div','navExtrasTitle'),6);
    trayHeading.setAttribute('role','heading');
    trayHeading.setAttribute('aria-level','3');
    trayExtras.setAttribute('aria-labelledby',trayHeading.id);
    const trayActions=el('div','navExtraActions');
    // Move the existing dispatchers instead of creating parallel controls.
    for(const id of ['navNotes','navToday','navCalendar','quickNoteNav'])trayActions.append(by(id));
    trayExtras.append(trayHeading,trayActions);
    by('navPin').before(trayExtras);
    menu.append(navList);
    // The full navigation already contains Boards, Browser and Settings.
    // Avoid a second persistent column of the same actions.
    // In the grid, a drag never writes into the saved spatial coordinates.
    hubCards.addEventListener('pointerdown',e=>{
      if(!inMap()&&e.target.closest('.bcard')&&!e.target.closest('h3,.bdel'))e.stopPropagation();
    },true);
    hubCards.addEventListener('click',e=>{
      const card=e.target.closest('.bcard');
      if(!card||inMap()||e.target.closest('h3,.bdel'))return;
      const b=boardIndex.get(card.dataset.id);if(b)cardClick(b);
    },true);
    hubLinkBtn.addEventListener('click',()=>{
      if(!hubLinkMode)setMap(true);
    },true);
    filter.addEventListener('input',()=>{
      filterBoards();hubScroll.scrollTop=0;
    });
    filter.addEventListener('keydown',e=>{
      if(e.key==='Escape'){filter.value='';filterBoards();filter.blur();}
    });
    // Browser stays a native view, never an iframe inside the trusted renderer.
    const boardBrowser=button('atlasBoardBrowser','browser',4,openBrowser,true);
    boardBrowser.hidden=!browserAvailable;
    by('themeBtn').before(boardBrowser);
  }else{
    const browser=by('fmBrowser');
    if(browser){
      browser.classList.add('fm-tab');
      localized.push(()=>{browser.textContent=word(4);label(browser,word(4));});
      nav.insertBefore(browser,by('navToggle'));
    }
    // Link directly from the gallery, not only after discovering the map.
    const mobileLink=button('atlasMobileLink','link',3,()=>{
      if(!inMap())by('fmView').click();
      if(!hubLinkMode)hubLinkBtn.click();
    },true);
    by('fmFilter').append(mobileLink);
    const mobileBlank=by('fmBlank');
    if(mobileBlank)mobileBlank.prepend(art());
  }

  // Existing optional content remains accessible without crowding the canvas.
  const extras=el('details','atlasExtras');
  extras.append(useText(el('summary'),6));
  const shortcuts=el('div','atlasExtraActions');
  extras.append(shortcuts);
  const legacy=[];
  for(const [id,key,kind] of [['navNotes','note','notes'],['navToday','today','today'],['navCalendar','calendar','calendar']]){
    const source=by(id);
    const target=button('atlas'+id,key,6,()=>{
      themePanel.classList.remove('show');window.fnsNavigator.open(kind);
    });
    legacy.push(()=>{
      target.hidden=source.hidden;
      target.textContent=source.lastElementChild?.textContent||source.textContent;
      label(target,target.textContent);
    });
    watch(source,()=>legacy.forEach(fn=>fn()),{attributes:true,attributeFilter:['hidden']});
    shortcuts.append(target);
  }
  const quick=button('atlasQuick','note',17,()=>{
    closeTheme(true);
    window.fnsShortcuts?.openQuickNote(phone?by('quickNoteHub'):document.activeElement);
  });
  shortcuts.append(quick);
  const moreSettings=el('details','atlasSettings');
  moreSettings.append(useText(el('summary'),16));
  const navPrefs=by('navPrefs');
  if(navPrefs)moreSettings.append(navPrefs);
  const themeLaunch=by('fnsThemeLaunch');
  if(themeLaunch)by('setT').after(themeLaunch);
  (themeLaunch||by('setT')).after(extras,moreSettings);
  const deskClose=button('atlasSettingsClose','close',15,()=>closeTheme(true),true);
  if(!phone)themePanel.prepend(deskClose);

  function localize(){
    if(!started||!db)return;
    for(const update of localized)update();
    for(const update of legacy)update();
    filter.placeholder=word(1);label(filter,word(1));
    const mobileLink=by('atlasMobileLink');
    if(mobileLink)label(mobileLink,T('linkBoards'));
    if(phone&&by('fmBrowser'))label(by('fmBrowser'),word(4));
    if(!phone){
      for(const id of ['themeBtnHub','themeBtn','importBtn','linkBoards','home','helpBtn','shareBtn','link','wipe','fnsDocBoard']){
        const node=by(id);
        if(!node)continue;
        const text=id==='themeBtnHub'||id==='themeBtn'?word(5):id==='helpBtn'?T('guideTitle'):node.textContent.trim();
        if(text)label(node,text);
      }
    }
    for(const node of document.querySelectorAll('#atlasBoardItems button')){
      const b=boardIndex.get(node.dataset.board);
      if(b)label(node,b.name||T('noname'));
    }
  }
  watch(document.documentElement,localize,{attributes:true,attributeFilter:['lang']});
  watch(host,localize,{attributes:true,attributeFilter:['inert']});
  watch(wipeBtn,()=>{
    if(!phone&&started)label(wipeBtn,wipeBtn.textContent.trim()||T('wipe'));
  });

  // One independent scene per preview. No note HTML, image URLs, user input
  // or untrusted strings enter markup; the actual text stays in the editor.
  const palette=['#ffbf63','#77baff','#ffd970','#7dd9c0','#cbacff','#fa9b9e'];
  const num=(value,fallback=0)=>Number.isFinite(value)?value:fallback;
  const color=(value,fallback)=>/^#[0-9a-f]{6}$/i.test(value)?value:fallback;
  function paint(canvas,b){
    const notes=b.notes;
    const strokes=window.fnsSketch?.visibleSketch(b)||(Array.isArray(b.sketch)?b.sketch:[]);
    const objects=notes.length+strokes.length;
    canvas.parentElement.classList.toggle('atlas-clear',objects===0);
    if(!objects){canvas.width=1;return;}
    const style=Number(canvas.dataset.tone)||0;
    const w=540,h=290;
    canvas.width=w;canvas.height=h;
    const c=canvas.getContext('2d');
    if(!c)return;
    let x0=Infinity,y0=Infinity,x1=-Infinity,y1=-Infinity;
    function extent(x,y){
      x0=Math.min(x,x0);x1=Math.max(x,x1);y0=Math.min(y,y0);y1=Math.max(y,y1);
    }
    const bounds=new Map();
    for(const n of notes){
      const x=num(n.x),y=num(n.y);
      const width=Math.max(40,num(n.w,240)),height=Math.max(40,num(n.h,150));
      bounds.set(String(n.id),[x,y,width,height,n]);extent(x,y);extent(x+width,y+height);
    }
    for(const stroke of strokes)for(const p of stroke.points||[])extent(num(p[0]),num(p[1]));
    if(!Number.isFinite(x0))return;
    const scale=Math.min(1.02,(w-88)/Math.max(x1-x0,1),(h-68)/Math.max(y1-y0,1));
    c.translate((w-(x1-x0)*scale)/2,(h-(y1-y0)*scale)/2);
    c.scale(scale,scale);c.translate(-x0,-y0);
    c.lineCap=c.lineJoin='round';
    for(const item of strokes){
      const path=item.points;
      if(!path?.length)continue;
      c.save();
      c.globalAlpha=item.opacity==null?1:Math.max(.1,Math.min(1,num(item.opacity,100)/100));
      if(item.tip==='stamp'&&item.stamp&&window.fnsStampTools){
        const art=window.fnsStampTools.canvas(document,item.stamp,color(item.color,'#a8c8e8'));
        if(art){
          const width=Math.max(2/scale,Math.min(32,num(item.width,2)));
          const length=path.reduce((sum,p,i)=>i?sum+Math.hypot(p[0]-path[i-1][0],p[1]-path[i-1][1]):sum,0);
          // Preview only: follow the whole outline without letting a distant
          // point or huge pack fill the event loop with thumbnail dabs.
          const step=Math.max(length/128,width*Math.max(5,Math.min(200,num(item.spacing,25)))/100,1);
          let next=step,travelled=0,painted=0;
          const pressure=i=>.25+.75*num(item.pressure?.[i],100)/100;
          window.fnsStampTools.dab(c,art,path[0][0],path[0][1],width,pressure(0));
          for(let i=1;i<path.length&&painted<128;i++){
            const [a,b]=path[i-1],[x,y]=path[i],dist=Math.hypot(x-a,y-b);
            while(dist>0&&next<=travelled+dist&&painted<128){
              const d=(next-travelled)/dist;
              window.fnsStampTools.dab(c,art,a+(x-a)*d,b+(y-b)*d,width,pressure(i-1)*(1-d)+pressure(i)*d);
              next+=step;painted++;
            }
            travelled+=dist;
          }
          c.restore();continue;
        }
      }
      if(['round','flat','square'].includes(item.tip))c.lineCap=item.tip==='flat'?'butt':item.tip;
      c.beginPath();c.strokeStyle=color(item.color,'#a8c8e8');c.fillStyle=c.strokeStyle;
      c.lineWidth=Math.max(2/scale,Math.min(32,num(item.width,2)));
      if(item.brush==='pencil'&&!Array.isArray(item.pressure))c.setLineDash([1,Math.max(.7,c.lineWidth*.28)]);
      const [x,y]=path[0],[u,v]=path[path.length-1];
      if(item.type==='rect')c.rect(x,y,u-x,v-y);
      else if(item.type==='ellipse')c.ellipse((u+x)/2,(v+y)/2,Math.abs(u-x)/2,Math.abs(v-y)/2,0,0,Math.PI*2);
      else{
        c.moveTo(x,y);
        for(const [a,d] of path)c.lineTo(a,d);
      }
      if(item.fill&&(item.type==='rect'||item.type==='ellipse'))c.fill();
      c.stroke();
      c.restore();
    }
    c.strokeStyle='rgba(193,211,237,.82)';
    c.lineWidth=3.5/scale;
    for(const [a,z] of b.links||[]){
      const from=bounds.get(String(a)),to=bounds.get(String(z));if(!from||!to)continue;
      c.beginPath();c.moveTo(from[0]+from[2]/2,from[1]+from[3]/2);c.lineTo(to[0]+to[2]/2,to[1]+to[3]/2);c.stroke();
    }
    let i=0;
    for(const [x,y,width,height,n] of bounds.values()){
      const tone=color(window.fnsCardColor?.color(n),palette[(style+i++)%palette.length]);
      const corner=Math.min(width,height)*.18;
      const radius=Math.min(13,corner*.55);
      c.save();c.translate(x+width/2,y+height/2);
      c.rotate(Math.max(-6,Math.min(num(n.rot),6))*Math.PI/180);
      c.translate(-width/2,-height/2);
      const grad=c.createLinearGradient(0,0,width,height);
      grad.addColorStop(0,tone);grad.addColorStop(1,tone+'df');
      c.fillStyle=grad;c.beginPath();c.moveTo(radius,0);
      c.arcTo(width,0,width,radius,radius);
      c.lineTo(width,height-corner);c.lineTo(width-corner,height);
      c.arcTo(0,height,0,height-radius,radius);c.arcTo(0,0,radius,0,radius);c.closePath();c.fill();
      c.fillStyle='#ffffff95';c.beginPath();c.moveTo(width,height-corner);
      c.lineTo(width-corner,height);c.arcTo(width-corner,height-corner,width,height-corner,radius);c.fill();
      c.fillStyle='#10182870';
      for(const [index,length] of [.55,.74,.43].entries())
        c.fillRect(width*.12,height*(.23+index*.17),width*length,height*(index?.046:.075));
      c.restore();
    }
  }
  let boardIndex=new Map(),previews=new Map();
  const seen=new Set();
  const watcher=typeof IntersectionObserver==='function'?new IntersectionObserver(entries=>{
    for(const {isIntersecting,target} of entries){
      if(!target.isConnected)continue;
      const b=boardIndex.get(target.dataset.board);
      if(!b)continue;
      if(isIntersecting&&!inMap()){
        seen.add(target);
        paint(target,b);
      }else{
        seen.delete(target);
        target.width=target.height=1;
      }
    }
  },{root:hubScroll,rootMargin:'140px'}):null;
  function refresh(id){
    const key=String(id),canvas=previews.get(key),b=boardIndex.get(key);
    if(canvas&&b&&(!watcher||seen.has(canvas)))paint(canvas,b);
  }
  Object.defineProperty(window,'fnsBoardPreview',{value:Object.freeze({refresh})});
  function renderGallery(){
    if(!db)return;
    watcher?.disconnect();seen.clear();previews.clear();
    boardIndex=new Map(db.boards.map(b=>[String(b.id),b]));
    const linked=new Map();
    for(const pair of db.boardLinks||[])for(const id of pair)linked.set(String(id),(linked.get(String(id))||0)+1);
    navBoards.replaceChildren();
    let i=0;
    for(const row of hubCards.querySelectorAll('.bcard')){
      const id=row.dataset.id,b=boardIndex.get(id);
      if(!b)continue;
      const tone=i++%palette.length;
      const preview=el('span',null,'atlas-preview'),canvas=el('canvas');
      const count=linked.get(id);
      preview.setAttribute('aria-hidden','true');
      canvas.width=canvas.height=1;
      canvas.dataset.board=id;canvas.dataset.tone=String(tone);
      row.style.setProperty('--atlas-tint',palette[tone]);
      preview.append(canvas);
      if(!b.notes.length&&!b.sketch?.length){
        const placeholder=el('span',null,'atlas-surface');
        icons?.set(placeholder,'board');preview.append(placeholder);
      }
      if(count){
        const pin=el('span',null,'atlas-connections');
        pin.textContent=String(count);icons?.set(pin,'link');
        preview.append(pin);
      }
      row.prepend(preview);
      previews.set(id,canvas);
      if(watcher)watcher.observe(canvas);else paint(canvas,b);
      const open=row.querySelector('.bopen'),name=row.querySelector('h3'),meta=row.querySelector('.meta');
      // Deliberately separate presentation from note counts. Sketch-only boards
      // must not look empty in a gallery even if they contain no text.
      const objects=b.notes.length+(Array.isArray(b.sketch)?b.sketch.length:0);
      const countText=objects?word(13)+': '+objects:word(12);
      const date=fmtTs(b.updated||b.created);
      meta.dataset.atlasCount=countText;
      meta.dataset.atlasDate=phone&&date?new Date(b.updated||b.created).toLocaleDateString(lang(),{day:'2-digit',month:'2-digit'}):date;
      if(!phone){
        open.tabIndex=0;
        open.setAttribute('role','button');
        const update=()=>{
          label(open,word(14)+' · '+name.textContent+' · '+countText);
          meta.dataset.atlasDate=fmtTs(b.updated||b.created);
          const target=[...navBoards.children].find(node=>node.dataset.board===id);
          if(target){target.textContent=name.textContent;target.title=name.textContent;}
        };
        name.addEventListener('input',update);update();
        open.addEventListener('keydown',e=>{
          if(e.key==='Enter'||e.key===' '){e.preventDefault();cardClick(b);}
        });
        if(i<=12){
          const jump=el('button');jump.type='button';
          jump.dataset.board=id;jump.textContent=name.textContent;label(jump,name.textContent);
          jump.style.setProperty('--atlas-tint',palette[tone]);icons?.set(jump,'folder');
          jump.addEventListener('click',()=>{
            if(!started||closing||transitioning)return;
            if(focusNote)closeNoteFocus(true);
            if(host.classList.contains('fns-notes'))window.fnsNavigator.open('boards');
            if(state.id)save();
            window.fnsNavigator.collapse();
            openBoard(id);
          });
          navBoards.append(jump);
        }
      }
    }
    const empty=!db.boards.length;
    if(phone){
      by('atlasMobileLink').hidden=db.boards.length<2;
      if(by('fmTitle'))by('fmTitle').textContent=word(0);
    }else{
      navList.hidden=empty;
      if(empty&&inMap())setMap(false);
      hub.classList.toggle('atlas-empty',empty);
      blank.hidden=!empty;
      rowForHeader(empty);
      filterBoards();
    }
    if(inMap())queueHubLayout();
  }
  function rowForHeader(empty){
    if(empty){
      if(create.parentElement!==blank)blank.append(create,importer);
    }else if(create.parentElement!==actions)actions.append(importer,create);
    hubLinkBtn.hidden=db.boards.length<2;
    modes.hidden=empty;
    field.hidden=empty;
    panel.hidden=empty;
    total.hidden=empty;
  }
  function filterBoards(){
    if(phone||!db)return;
    const query=inMap()?'':filter.value.trim().toLocaleLowerCase(lang());
    let shown=0;
    for(const card of hubCards.querySelectorAll('.bcard')){
      card.hidden=!!query&&!card.querySelector('h3').textContent.toLocaleLowerCase(lang()).includes(query);
      if(!card.hidden)shown++;
    }
    total.textContent=String(shown);
    noResults.hidden=!query||shown>0;
  }
  function setMap(on){
    if(!on&&hubLinkMode)hubLinkBtn.click();
    hub.classList.toggle('fm-map',on);
    gallery.setAttribute('aria-pressed',String(!on));map.setAttribute('aria-pressed',String(on));
    hubScroll.scrollTo(0,0);
    filter.value='';filter.disabled=on;
    filterBoards();
    if(on)queueHubLayout();
  }
  watch(hubCards,renderGallery);
  if(!phone)setMap(false);
  host.classList.add('atlas');
})();


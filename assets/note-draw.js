/* A bounded local scratchpad. Finished art is inserted into the current
   document as a standard raster figure, not as executable or vector data. */
(() => {
  'use strict';
  const W=640,H=400,UNDO=12,MAX_URI=1024*1024;
  const words={
    ru:['Рисунок','Перо','Ластик','Отменить ход','Очистить','Цвет','Толщина','Белый фон','Вставить рисунок','Закрыть','Поле рисунка','Рисуй мышью, пальцем или пером. На клавиатуре: стрелки двигают курсор, пробел включает и выключает перо.','Сначала нарисуй что-нибудь.','Не удалось вставить рисунок.','Рисование включено','Рисование остановлено'],
    en:['Drawing','Pen','Eraser','Undo stroke','Clear','Color','Width','White background','Insert drawing','Close','Drawing area','Draw with a mouse, touch or stylus. With a keyboard, arrows move and Space lowers or lifts the pen.','Draw something first.','Could not insert the drawing.','Pen down','Pen up'],
    be:['Малюнак','Пяро','Гумка','Адмяніць штрых','Ачысціць','Колер','Таўшчыня','Белы фон','Уставіць малюнак','Закрыць','Поле малюнка','Мыш, дотык або пяро. На клавіятуры: стрэлкі рухаюць курсор, прабел апускае або падымае пяро.','Спачатку намалюй нешта.','Не ўдалося ўставіць малюнак.','Пяро апушчана','Пяро паднята'],
    de:['Zeichnung','Stift','Radierer','Strich rückgängig','Leeren','Farbe','Breite','Weißer Hintergrund','Zeichnung einfügen','Schließen','Zeichenfläche','Mit Maus, Finger oder Stift zeichnen. Pfeile bewegen den Cursor; die Leertaste senkt oder hebt den Stift.','Zeichne zuerst etwas.','Zeichnung konnte nicht eingefügt werden.','Stift unten','Stift oben'],
    fr:['Dessin','Stylo','Gomme','Annuler le trait','Effacer','Couleur','Épaisseur','Fond blanc','Insérer le dessin','Fermer','Zone de dessin','Dessinez à la souris, au doigt ou au stylet. Les flèches déplacent le curseur et Espace abaisse ou relève le stylo.','Dessinez d’abord.','Impossible d’insérer le dessin.','Stylo abaissé','Stylo relevé'],
    zh:['绘图','画笔','橡皮擦','撤销笔画','清空','颜色','粗细','白色背景','插入绘图','关闭','绘图区域','用鼠标、触摸或触控笔绘图。方向键移动光标，空格键抬起或放下画笔。','请先绘图。','无法插入绘图。','画笔已放下','画笔已抬起'],
    hi:['चित्र','पेन','रबर','स्ट्रोक वापस लें','साफ़ करें','रंग','मोटाई','सफ़ेद पृष्ठभूमि','चित्र जोड़ें','बंद करें','चित्र बनाने की जगह','माउस, स्पर्श या स्टाइलस से बनाएँ। तीर कर्सर चलाते हैं और स्पेस पेन उठाता या रखता है।','पहले कुछ बनाएँ।','चित्र नहीं जोड़ा जा सका।','पेन नीचे','पेन ऊपर'],
    ja:['お絵描き','ペン','消しゴム','線を元に戻す','消去','色','太さ','白い背景','絵を挿入','閉じる','描画領域','マウスやタッチ、ペンで描けます。矢印キーで移動し、スペースキーでペンを上げ下げします。','まず絵を描いてください。','絵を挿入できませんでした。','ペンを下げました','ペンを上げました']
  };
  const labels=()=>words[lang()]||words.en;
  let ui=null,session=null,stroke=null;
  const node=(tag,id=null)=>{const a=document.createElement(tag);if(id)a.id=id;return a;};
  const clamp=(n,lo,hi)=>Math.min(hi,Math.max(lo,n));
  function active(){
    return started&&!closing&&!transitioning&&!!focusNote&&noteFocus.classList.contains('show')&&
      focusNote.editorMode!=='presentation'&&!noteFocus.hasAttribute('data-fns-presentation')&&nfEditor.isContentEditable;
  }
  function validRange(r){
    return r&&nfEditor.contains(r.startContainer)&&nfEditor.contains(r.endContainer);
  }
  function captureRange(){
    const s=getSelection(),live=editorSelection(s)?s.getRangeAt(0):nfToolRange;
    if(!validRange(live))return null;
    const r=live.cloneRange();r.collapse(false);return r;
  }
  function control(id,index,fn){
    const b=node('button',id);b.type='button';b.dataset.ndLabel=index;b.addEventListener('click',fn);return b;
  }
  function field(type,id,index){
    const label=node('label'), text=node('span'), input=node('input',id);
    text.dataset.ndLabel=index;input.type=type;
    label.append(text,input);
    return {label,input};
  }
  function localize(){
    if(!ui)return;
    const t=labels();
    for(const n of ui.dialog.querySelectorAll('[data-nd-label]'))n.textContent=t[n.dataset.ndLabel];
    ui.canvas.setAttribute('aria-label',t[10]);
    if(ui.status.dataset.ndStatus)ui.status.textContent=t[ui.status.dataset.ndStatus];
  }
  function status(index){
    ui.status.dataset.ndStatus=index==null?'':String(index);
    ui.status.textContent=index==null?'':labels()[index];
  }
  function sync(){
    if(!session)return;
    const {erase,history,hasInk}=session;
    ui.pen.setAttribute('aria-pressed',String(!erase));
    ui.eraser.setAttribute('aria-pressed',String(erase));
    ui.undo.disabled=!history.length||!!stroke;
    ui.clear.disabled=!hasInk||!!stroke;
    ui.insert.disabled=!hasInk||!!stroke;
    ui.stage.dataset.opaque=String(ui.white.checked);
    ui.size.setAttribute('aria-valuetext',ui.size.value+' px');
  }
  function snapshot(){return {pixels:ui.ctx.getImageData(0,0,W,H),ink:session.hasInk};}
  function remember(before){
    session.history.push(before);
    if(session.history.length>UNDO)session.history.shift();
  }
  function hasPixels(){
    const data=ui.ctx.getImageData(0,0,W,H).data;
    for(let i=3;i<data.length;i+=4)if(data[i])return true;
    return false;
  }
  function dot(from,to,gesture){
    const c=ui.ctx;
    c.save();c.globalCompositeOperation=gesture.erase?'destination-out':'source-over';
    c.strokeStyle=c.fillStyle=gesture.color;c.lineWidth=gesture.width;c.lineJoin=c.lineCap='round';
    c.beginPath();
    if(from){
      c.moveTo(from.x,from.y);c.lineTo(to.x,to.y);c.stroke();
    }else{
      c.arc(to.x,to.y,gesture.width/2,0,Math.PI*2);c.fill();
    }
    c.restore();
  }
  function startStroke(point,source,id){
    if(!session||stroke||session.erase&&!session.hasInk)return false;
    stroke={source,id,before:snapshot(),erase:session.erase,color:ui.color.value,
      width:clamp(Number(ui.size.value)||7,2,40),point};
    dot(null,point,stroke);status(null);sync();return true;
  }
  function extend(point){
    if(!stroke||point.x===stroke.point.x&&point.y===stroke.point.y)return;
    dot(stroke.point,point,stroke);stroke.point=point;
  }
  function finishStroke(keep){
    if(!stroke||!session)return;
    const g=stroke;stroke=null;
    if(g.source==='pointer'){
      try{if(ui.canvas.hasPointerCapture(g.id))ui.canvas.releasePointerCapture(g.id);}catch(_){}
    }
    if(keep){
      remember(g.before);session.hasInk=!g.erase||hasPixels();
    }else{
      ui.ctx.putImageData(g.before.pixels,0,0);session.hasInk=g.before.ink;
    }
    sync();
  }
  function setTool(erase){if(!session)return;finishStroke(true);session.erase=erase;sync();}
  function undo(){
    if(!session)return;
    if(stroke){finishStroke(false);return;}
    const last=session.history.pop();
    if(last){ui.ctx.putImageData(last.pixels,0,0);session.hasInk=last.ink;status(null);sync();}
  }
  function clear(){
    if(!session?.hasInk||stroke)return;
    remember(snapshot());ui.ctx.clearRect(0,0,W,H);session.hasInk=false;status(null);sync();
  }
  function pointer(e){
    const r=ui.canvas.getBoundingClientRect();
    return {x:clamp((e.clientX-r.left)*W/r.width,1,W-1),y:clamp((e.clientY-r.top)*H/r.height,1,H-1)};
  }
  function cursor(show){
    ui.cursor.hidden=!show;
    if(!show||!session)return;
    ui.cursor.style.left=(session.point.x/W*100)+'%';
    ui.cursor.style.top=(session.point.y/H*100)+'%';
    ui.cursor.dataset.pen=String(!!stroke);
  }
  function keyboard(e){
    if(!session||e.isComposing)return;
    const step=e.shiftKey?24:7,steps={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]};
    if(Object.hasOwn(steps,e.key)){
      e.preventDefault();
      const [x,y]=steps[e.key],p=session.point;
      session.point={x:clamp(p.x+x,1,W-1),y:clamp(p.y+y,1,H-1)};
      if(stroke?.source==='keyboard')extend(session.point);
      cursor(true);
    }else if(e.key===' '||e.key==='Enter'){
      e.preventDefault();if(e.repeat)return;
      if(stroke?.source==='keyboard'){finishStroke(true);status(15);}
      else if(startStroke(session.point,'keyboard'))status(14);
      cursor(true);
    }
  }
  function finish(restore=true){
    if(!session)return false;
    const target=session;
    finishStroke(false);session=null;ui.dialog.close();
    if(restore&&focusNote===target.note){
      const o=[target.origin,document.getElementById('nfMoreTools'),noteFocus.querySelector('#nfDock [data-group="insert"]'),nfBack]
        .find(button=>button?.isConnected&&button.getClientRects().length);
      o?.focus({preventScroll:true});
    }
    return true;
  }
  function renderPng(){
    // PNG preserves transparency. Limit any worst-case busy drawing to the
    // same safe local raster pipeline without downloading or converting it.
    if(!ui.white.checked){
      const raw=ui.canvas.toDataURL('image/png');
      if(raw.length<=MAX_URI)return raw;
    }
    const out=node('canvas');
    for(const k of (ui.white.checked?[1,.8,.6]:[.8,.6])){
      out.width=Math.round(W*k);out.height=Math.round(H*k);
      const c=out.getContext('2d');
      if(ui.white.checked){c.fillStyle='#fff';c.fillRect(0,0,out.width,out.height);}
      c.drawImage(ui.canvas,0,0,out.width,out.height);
      const uri=out.toDataURL('image/png');
      if(uri.length<=MAX_URI)return uri;
    }
    return '';
  }
  function insert(){
    if(!session||stroke)return;
    if(!active()||focusNote!==session.note||state.id!==session.board){finish(false);return;}
    if(!session.hasInk){status(12);return;}
    let fig;
    try{
      const src=window.fnsClean.image(renderPng());
      if(src)fig=imgFigHtml({id:freshId('img'),src,align:'center',w:420});
    }catch(_){}
    if(!fig){status(13);return;}
    const {range}=session;
    finish(false);
    if(validRange(range)){
      nfEditor.focus({preventScroll:true});
      const selection=getSelection();selection.removeAllRanges();selection.addRange(range);
    }else focusEnd(nfEditor);
    if(!document.execCommand('insertHTML',false,fig))nfEditor.insertAdjacentHTML('beforeend',fig);
    labelImageControls();saveFocusNote();
  }
  function mount(){
    const dialog=node('dialog','fnsNoteDrawDialog');
    if(typeof dialog.showModal!=='function')return;
    dialog.setAttribute('aria-labelledby','fnsNoteDrawTitle');
    const header=node('header'), title=node('h2','fnsNoteDrawTitle');title.dataset.ndLabel=0;
    header.append(title,control('fnsNoteDrawClose',9,()=>finish()));
    const tools=node('div','fnsNoteDrawTools');
    const pen=control('fnsNoteDrawPen',1,()=>setTool(false)), eraser=control('fnsNoteDrawErase',2,()=>setTool(true));
    const undoButton=control('fnsNoteDrawUndo',3,undo), clearButton=control('fnsNoteDrawClear',4,clear);
    const color=field('color','fnsNoteDrawColor',5), size=field('range','fnsNoteDrawSize',6);
    size.input.min=2;size.input.max=40;size.input.step=1;
    tools.append(pen,eraser,undoButton,clearButton,color.label,size.label);
    const stage=node('div','fnsNoteDrawStage'), canvas=node('canvas','fnsNoteDrawCanvas'), pointerHint=node('span','fnsNoteDrawCursor');
    canvas.width=W;canvas.height=H;canvas.tabIndex=0;
    canvas.setAttribute('aria-describedby','fnsNoteDrawHelp');pointerHint.setAttribute('aria-hidden','true');
    const info=node('p','fnsNoteDrawHelp');info.dataset.ndLabel=11;
    const live=node('output','fnsNoteDrawStatus');live.setAttribute('role','status');
    stage.append(canvas,pointerHint);
    const foot=node('footer'),white=field('checkbox','fnsNoteDrawWhite',7), insertButton=control('fnsNoteDrawInsert',8,insert);
    foot.append(white.label,insertButton);
    dialog.append(header,tools,stage,info,live,foot);
    const ctx=canvas.getContext('2d',{alpha:true,willReadFrequently:true});
    if(!ctx)return;
    document.body.append(dialog);
    ui={dialog,canvas,ctx,stage,cursor:pointerHint,status:live,pen,eraser,undo:undoButton,clear:clearButton,
      insert:insertButton,color:color.input,size:size.input,white:white.input};
    canvas.addEventListener('pointerdown',e=>{
      if(!session||e.button!==0||!e.isPrimary||stroke?.source==='pointer')return;
      e.preventDefault();finishStroke(true);cursor(false);canvas.focus({preventScroll:true});
      if(startStroke(pointer(e),'pointer',e.pointerId)){
        try{canvas.setPointerCapture(e.pointerId);}catch(_){}
      }
    });
    canvas.addEventListener('pointermove',e=>{
      if(stroke?.source!=='pointer'||stroke.id!==e.pointerId)return;
      for(const sample of (e.getCoalescedEvents?.()||[]).slice(-16))extend(pointer(sample));
      extend(pointer(e));
    });
    for(const [type,keep] of [['pointerup',true],['pointercancel',false],['lostpointercapture',false]]){
      canvas.addEventListener(type,e=>{if(stroke?.source==='pointer'&&stroke.id===e.pointerId)finishStroke(keep);});
    }
    canvas.addEventListener('keydown',keyboard);
    canvas.addEventListener('blur',()=>{if(stroke?.source==='keyboard')finishStroke(true);cursor(false);});
    dialog.addEventListener('keydown',e=>{
      if(e.isComposing)return;
      if(e.key==='Escape'){
        e.preventDefault();e.stopPropagation();
        if(stroke){finishStroke(false);cursor(true);status(15);}else finish();
      }else if((e.ctrlKey||e.metaKey)&&!e.shiftKey&&e.key.toLowerCase()==='z'&&!e.target.matches('input,textarea')){
        e.preventDefault();undo();
      }
    });
    dialog.addEventListener('cancel',e=>{e.preventDefault();finish();});
    size.input.addEventListener('input',sync);
    white.input.addEventListener('change',sync);
    new MutationObserver(localize).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    localize();
  }
  function open(origin=document.activeElement){
    if(!active()||session||document.querySelector('dialog[open]'))return false;
    if(!ui)mount();
    if(!ui)return false;
    session={note:focusNote,board:state.id,origin,range:captureRange(),point:{x:W/2,y:H/2},history:[],hasInk:false,erase:false};
    const brush=window.fnsSketch?.currentBrush?.();
    ui.color.value=/^#[0-9a-f]{6}$/i.test(brush?.color||'')?brush.color:'#2d6ed0';
    ui.size.value=Number.isFinite(brush?.width)?clamp(Math.round(brush.width),2,40):7;
    ui.white.checked=false;
    ui.ctx.clearRect(0,0,W,H);cursor(false);status(null);sync();
    ui.dialog.showModal();ui.canvas.focus({preventScroll:true});
    return true;
  }
  window.fnsWin.onBack(()=>finish());
  window.fnsNoteDraw=Object.freeze({open,label:()=>labels()[0]});
})();

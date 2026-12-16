/* A bounded local scratchpad. Finished art is inserted into the current
   document as a standard raster figure, not as executable or vector data. */
(() => {
  'use strict';
  const W=640,H=400,UNDO=12,MAX_LAYERS=6,MAX_URI=1024*1024;
  const blends=['source-over','multiply','screen','overlay'];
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
  const extras={
    ru:['Заливка','Пипетка','Вернуть ход','Кончики .abr','Здесь нет цвета.'],
    en:['Fill','Eyedropper','Redo','ABR tip','There is no color here.'],
    be:['Заліўка','Піпетка','Вярнуць штрых','Канец ABR','Тут няма колеру.'],
    de:['Füllen','Pipette','Wiederholen','ABR-Spitze','Hier ist keine Farbe.'],
    fr:['Remplir','Pipette','Rétablir','Pointe ABR','Il n’y a pas de couleur ici.'],
    zh:['填充','吸管','重做','ABR 笔尖','这里没有颜色。'],
    hi:['भराव','रंग चुनें','फिर करें','ABR नोक','यहाँ कोई रंग नहीं है।'],
    ja:['塗りつぶし','スポイト','やり直す','ABR ブラシ先端','ここに色はありません。']
  };
  const layerWords={
    ru:['Слои','Слой','Новый слой','Скрыть слой','Показать слой','Непрозрачность слоя','Смешивание','Обычный','Умножение','Экран','Перекрытие','Выше','Ниже','Симметрия','Сначала покажи выбранный слой.','Очистить слой'],
    en:['Layers','Layer','New layer','Hide layer','Show layer','Layer opacity','Blend','Normal','Multiply','Screen','Overlay','Up','Down','Mirror','Show the selected layer first.','Clear layer']
  };
  const shapeWords={
    ru:['Форма','Свободная линия','Прямая','Прямоугольник','Эллипс','Залить фигуру'],
    en:['Shape','Freehand','Line','Rectangle','Ellipse','Fill shape']
  };
  const labels=()=>[...(words[lang()]||words.en),...(extras[lang()]||extras.en),...(layerWords[lang()]||layerWords.en),...(shapeWords[lang()]||shapeWords.en)];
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
    const b=node('button',id);b.type='button';b.dataset.ndLabel=index;
    // Some mobile WebViews suppress the synthetic click immediately after
    // scrolling the dialog to its footer, despite delivering a real tap.
    // Handle a primary, still-inside, non-sliding tap just once.
    let pending=null,lastTouch=-Infinity;
    b.addEventListener('pointerdown',e=>{
      if(e.pointerType==='touch'&&e.isPrimary&&!b.disabled)pending={id:e.pointerId,x:e.clientX,y:e.clientY};
    });
    b.addEventListener('pointercancel',e=>{if(pending?.id===e.pointerId)pending=null;});
    b.addEventListener('pointerup',e=>{
      if(pending?.id!==e.pointerId)return;
      const d=pending;pending=null;
      const rect=b.getBoundingClientRect();
      if(b.disabled||Math.hypot(e.clientX-d.x,e.clientY-d.y)>12||
         e.clientX<rect.left||e.clientX>rect.right||e.clientY<rect.top||e.clientY>rect.bottom)return;
      lastTouch=performance.now();fn(e);
    });
    b.addEventListener('click',e=>{
      if(e.detail&&performance.now()-lastTouch<500&&
        (e.pointerType==='touch'||e.sourceCapabilities?.firesTouchEvents))return;
      fn(e);
    });return b;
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
    for(const [i,opt] of [...ui.shape.select.options].entries())opt.textContent=t[38+i];
    if(session)syncLayers();
    ui.canvas.setAttribute('aria-label',t[10]);
    if(ui.status.dataset.ndStatus)ui.status.textContent=t[ui.status.dataset.ndStatus];
  }
  function status(index){
    ui.status.dataset.ndStatus=index==null?'':String(index);
    ui.status.textContent=index==null?'':labels()[index];
  }
  function sync(){
    if(!session)return;
    const {erase,history,hasInk,special,tip}=session;
    ui.pen.setAttribute('aria-pressed',String(!erase&&!special));
    ui.eraser.setAttribute('aria-pressed',String(erase&&!special));
    ui.bucket.setAttribute('aria-pressed',String(special==='fill'));
    ui.dropper.setAttribute('aria-pressed',String(special==='pick'));
    ui.stamp.label.hidden=!tip;
    ui.undo.disabled=!history.length||!!stroke;
    ui.redo.disabled=!session.redos.length||!!stroke;
    ui.clear.disabled=!layer().visible||!!stroke;
    ui.insert.disabled=!hasInk||!!stroke;
    ui.stage.dataset.opaque=String(ui.white.checked);
    ui.size.setAttribute('aria-valuetext',ui.size.value+' px');
  }
  function makeLayer(){
    const a=node('canvas');a.width=W;a.height=H;
    return {image:a,ctx:a.getContext('2d',{alpha:true,willReadFrequently:true}),visible:true,opacity:1,blend:'source-over'};
  }
  function layer(){return session.layers[session.layer];}
  function composite(refreshInk=false){
    ui.ctx.clearRect(0,0,W,H);
    ui.ctx.save();
    for(const entry of session.layers){
      if(!entry.visible||!entry.opacity)continue;
      ui.ctx.globalAlpha=entry.opacity;
      ui.ctx.globalCompositeOperation=entry.blend;
      ui.ctx.drawImage(entry.image,0,0);
    }
    ui.ctx.restore();
    if(refreshInk)session.hasInk=hasPixels();
  }
  function syncLayers(){
    if(!session)return;
    const t=labels();
    const l=layer();
    ui.layerMenu.replaceChildren(...session.layers.map((entry,i)=>new Option(t[22]+' '+entry.number+(entry.visible?'':' · '+t[25]),String(i))));
    ui.layerMenu.value=String(session.layer);
    ui.layerMenu.setAttribute('aria-label',t[22]);
    ui.visibility.textContent=t[l.visible?24:25];
    ui.opacity.input.value=Math.round(l.opacity*100);
    ui.blend.select.value=l.blend;
    ui.addLayer.disabled=session.layers.length>=MAX_LAYERS;
    ui.raise.disabled=session.layer>=session.layers.length-1;
    ui.lower.disabled=session.layer<=0;
    for(const [i,opt] of [...ui.blend.select.options].entries())opt.textContent=t[28+i];
  }
  function layerAction(action){
    if(!session)return;
    finishStroke(true);action();composite(true);syncLayers();sync();
  }
  function bumpLayer(step){
    layerAction(()=>{
      const i=session.layer,next=i+step;
      if(next<0||next>=session.layers.length)return;
      [session.layers[i],session.layers[next]]=[session.layers[next],session.layers[i]];
      session.layer=next;
    });
  }
  function snapshot(entry=layer()){return {entry,pixels:entry.ctx.getImageData(0,0,W,H)};}
  function restore(snap){snap.entry.ctx.putImageData(snap.pixels,0,0);composite(true);}

  function remember(before,reset=true){
    session.history.push(before);
    if(session.history.length>UNDO)session.history.shift();
    if(reset)session.redos=[];
  }
  function hasPixels(){
    const data=ui.ctx.getImageData(0,0,W,H).data;
    for(let i=3;i<data.length;i+=4)if(data[i])return true;
    return false;
  }
  function dab(from,to,gesture,mirrored=false){
    const c=gesture.entry.ctx;
    c.save();c.globalCompositeOperation=gesture.erase?'destination-out':'source-over';
    if(gesture.stamp){
      if(from){
        const key=mirrored?'mirrorCarry':'carry';
        gesture[key]=window.fnsStampTools.segment(from,to,gesture.width,gesture.spacing,gesture[key],
          (x,y,pressure)=>window.fnsStampTools.dab(c,gesture.stamp,x,y,gesture.width,pressure));
      }else window.fnsStampTools.dab(c,gesture.stamp,to.x,to.y,gesture.width,to.pressure);
      c.restore();return;
    }
    c.strokeStyle=c.fillStyle=gesture.color;c.lineWidth=gesture.width;c.lineJoin=c.lineCap='round';
    c.beginPath();
    if(from){
      c.moveTo(from.x,from.y);c.lineTo(to.x,to.y);c.stroke();
    }else{
      c.arc(to.x,to.y,gesture.width/2,0,Math.PI*2);c.fill();
    }
    c.restore();
  }
  function drawShape(p,a,gesture){
    const c=gesture.entry.ctx,w=p.x-a.x,h=p.y-a.y;
    c.save();c.lineWidth=gesture.width;c.fillStyle=c.strokeStyle=gesture.color;c.lineCap='round';
    c.beginPath();
    if(gesture.shape==='line'){c.moveTo(a.x,a.y);c.lineTo(p.x,p.y);}
    if(gesture.shape==='rect')c.rect(a.x,a.y,w,h);
    if(gesture.shape==='ellipse')c.ellipse(a.x+w/2,a.y+h/2,Math.max(.5,Math.abs(w)/2),Math.max(.5,Math.abs(h)/2),0,0,Math.PI*2);
    if(gesture.shape!=='line'&&gesture.fill)c.fill();
    c.stroke();c.restore();
  }
  function dot(from,to,gesture){
    if(gesture.shape!=='freehand'){
      gesture.entry.ctx.putImageData(gesture.before.pixels,0,0);
      drawShape(to,gesture.start,gesture);
      if(gesture.mirror)drawShape({...to,x:W-to.x},{...gesture.start,x:W-gesture.start.x},gesture);
      composite();return;
    }
    dab(from,to,gesture);
    if(gesture.mirror&&(!from||from.x!==W/2||to.x!==W/2)){
      const flip=p=>p&&({...p,x:W-p.x});
      dab(flip(from),flip(to),gesture,true);
    }
    composite();
  }
  function startStroke(point,source,id){
    if(!session||stroke)return false;
    if(!layer().visible){status(35);return false;}
    const stamp=!session.erase&&ui.stamp.input.checked&&session.tip
      ?window.fnsStampTools?.canvas(document,session.tip,ui.color.value):null;
    stroke={source,id,before:snapshot(),entry:layer(),erase:session.erase,color:ui.color.value,
      width:clamp(Number(ui.size.value)||7,2,40),point,stamp,spacing:session.spacing,carry:0,
      mirror:ui.mirror.input.checked,mirrorCarry:0,start:point,
      shape:session.erase?'freehand':ui.shape.select.value,fill:ui.shapeFill.input.checked};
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
      remember(g.before);composite(true);
    }else restore(g.before);
    sync();
  }
  function setTool(erase,special=null){if(!session)return;finishStroke(true);session.erase=erase;session.special=special;sync();}
  function undo(){
    if(!session)return;
    if(stroke){finishStroke(false);return;}
    const last=session.history.pop();
    if(last){
      session.redos.push(snapshot(last.entry));restore(last);status(null);sync();
    }
  }
  function redo(){
    if(!session||stroke)return;
    const next=session.redos.pop();
    if(next){
      remember(snapshot(next.entry),false);restore(next);status(null);sync();
    }
  }
  function pointOperation(p){
    if(!session?.special)return false;
    const x=Math.floor(p.x),y=Math.floor(p.y);
    if(session.special==='pick'){
      const d=ui.ctx.getImageData(x,y,1,1).data;
      if(d[3]){ui.color.value='#'+Array.from(d.slice(0,3),n=>n.toString(16).padStart(2,'0')).join('');status(null);}
      else status(20);
      return true;
    }
    if(!layer().visible){status(35);return true;}
    const before=snapshot(), rgb=[1,3,5].map(i=>parseInt(ui.color.value.slice(i,i+2),16));
    // flood mutates its target. Keep the independent snapshot for Undo.
    const filled=layer().ctx.getImageData(0,0,W,H);
    if(window.fnsStampTools?.flood(filled,x,y,[...rgb,255],0)){
      remember(before);layer().ctx.putImageData(filled,0,0);composite(true);status(null);sync();
    }
    return true;
  }
  function clear(){
    if(!session||stroke||!layer().visible)return;
    remember(snapshot());layer().ctx.clearRect(0,0,W,H);composite(true);status(null);sync();
  }
  function pointer(e){
    const r=ui.canvas.getBoundingClientRect();
    return {x:clamp((e.clientX-r.left)*W/r.width,1,W-1),y:clamp((e.clientY-r.top)*H/r.height,1,H-1),
      pressure:e.pointerType==='pen'&&e.pressure>0?e.pressure:1};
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
      if(pointOperation(session.point)){cursor(true);return;}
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
    const undoButton=control('fnsNoteDrawUndo',3,undo), clearButton=control('fnsNoteDrawClear',36,clear);
    const color=field('color','fnsNoteDrawColor',5), size=field('range','fnsNoteDrawSize',6);
    size.input.min=2;size.input.max=40;size.input.step=1;
    const bucket=control('fnsNoteDrawFill',16,()=>setTool(false,'fill')),
      dropper=control('fnsNoteDrawEyedropper',17,()=>setTool(false,'pick')),
      redoButton=control('fnsNoteDrawRedo',18,redo),
      stamp=field('checkbox','fnsNoteDrawStamp',19);
    const mirror=field('checkbox','fnsNoteDrawMirror',34),shapeFill=field('checkbox','fnsNoteDrawShapeFill',42);
    const shape={label:node('label'),select:node('select','fnsNoteDrawShape')},shapeText=node('span');
    shapeText.dataset.ndLabel=37;shape.label.append(shapeText,shape.select);
    for(const mode of ['freehand','line','rect','ellipse'])shape.select.add(new Option(mode,mode));
    shape.select.addEventListener('change',()=>{
      finishStroke(true);shapeFill.input.disabled=['freehand','line'].includes(shape.select.value);
      setTool(false);
    });
    const layerBox=node('details','fnsNoteDrawLayerBox'),layerSummary=node('summary');layerSummary.dataset.ndLabel=21;
    const controls=node('div','fnsNoteDrawLayerTools'),layerMenu=node('select','fnsNoteDrawLayerSelect'),
      addLayer=control('fnsNoteDrawLayerAdd',23,()=>layerAction(()=>{
        if(session.layers.length<MAX_LAYERS){
          session.layers.push({...makeLayer(),number:session.layers.length+1});session.layer=session.layers.length-1;
        }
      })),
      visibility=control('fnsNoteDrawLayerVisibility',24,()=>layerAction(()=>{layer().visible=!layer().visible;})),
      raise=control('fnsNoteDrawLayerUp',32,()=>bumpLayer(1)),
      lower=control('fnsNoteDrawLayerDown',33,()=>bumpLayer(-1)),
      opacity=field('range','fnsNoteDrawLayerOpacity',26);
    opacity.input.min=0;opacity.input.max=100;opacity.input.step=1;
    const blend={label:node('label'),select:node('select','fnsNoteDrawLayerBlend')},blendLabel=node('span');
    blendLabel.dataset.ndLabel=27;blend.label.append(blendLabel,blend.select);
    for(const mode of blends)blend.select.add(new Option(mode,mode));
    layerMenu.addEventListener('change',()=>layerAction(()=>{session.layer=Number(layerMenu.value);}));
    opacity.input.addEventListener('input',()=>{
      if(session){layer().opacity=Number(opacity.input.value)/100;composite(true);sync();}
    });
    blend.select.addEventListener('change',()=>layerAction(()=>{layer().blend=blend.select.value;}));
    controls.append(layerMenu,addLayer,visibility,raise,lower,opacity.label,blend.label);
    layerBox.append(layerSummary,controls);
    tools.append(pen,eraser,bucket,dropper,undoButton,redoButton,clearButton,color.label,size.label,stamp.label,mirror.label,shape.label,shapeFill.label);
    const stage=node('div','fnsNoteDrawStage'), canvas=node('canvas','fnsNoteDrawCanvas'), pointerHint=node('span','fnsNoteDrawCursor');
    canvas.width=W;canvas.height=H;canvas.tabIndex=0;
    canvas.setAttribute('aria-describedby','fnsNoteDrawHelp');pointerHint.setAttribute('aria-hidden','true');
    const info=node('p','fnsNoteDrawHelp');info.dataset.ndLabel=11;
    const live=node('output','fnsNoteDrawStatus');live.setAttribute('role','status');
    stage.append(canvas,pointerHint);
    const foot=node('footer'),white=field('checkbox','fnsNoteDrawWhite',7), insertButton=control('fnsNoteDrawInsert',8,insert);
    foot.append(white.label,insertButton);
    dialog.append(header,tools,layerBox,stage,info,live,foot);
    const ctx=canvas.getContext('2d',{alpha:true,willReadFrequently:true});
    if(!ctx)return;
    document.body.append(dialog);
    ui={dialog,canvas,ctx,stage,cursor:pointerHint,status:live,pen,eraser,undo:undoButton,clear:clearButton,
      insert:insertButton,color:color.input,size:size.input,white:white.input,bucket,dropper,redo:redoButton,stamp,mirror,shape,shapeFill,layerMenu,addLayer,visibility,raise,lower,opacity,blend,layerBox};
    canvas.addEventListener('pointerdown',e=>{
      if(!session||e.button!==0||!e.isPrimary||stroke?.source==='pointer')return;
      e.preventDefault();finishStroke(true);cursor(false);canvas.focus({preventScroll:true});
      const p=pointer(e);
      if(pointOperation(p))return;
      if(startStroke(p,'pointer',e.pointerId)){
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
      }else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!e.target.matches('input,textarea')){
        e.preventDefault();e.shiftKey?redo():undo();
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
    const tip=window.fnsStampTools?.clean(window.fnsSketch?.currentStamp?.())||null;
    session={note:focusNote,board:state.id,origin,range:captureRange(),point:{x:W/2,y:H/2},history:[],redos:[],
      hasInk:false,erase:false,special:null,tip,spacing:window.fnsSketch?.currentSpacing?.()||25,
      layers:[{...makeLayer(),number:1}],layer:0};
    const brush=window.fnsSketch?.currentBrush?.();
    ui.stamp.input.checked=!!tip;
    ui.color.value=/^#[0-9a-f]{6}$/i.test(brush?.color||'')?brush.color:'#2d6ed0';
    ui.size.value=Number.isFinite(brush?.width)?clamp(Math.round(brush.width),2,40):7;
    ui.white.checked=false;ui.mirror.input.checked=false;ui.layerBox.open=false;
    ui.shape.select.value='freehand';ui.shapeFill.input.checked=false;ui.shapeFill.input.disabled=true;
    ui.ctx.clearRect(0,0,W,H);cursor(false);status(null);syncLayers();sync();
    ui.dialog.showModal();ui.canvas.focus({preventScroll:true});
    return true;
  }
  window.fnsWin.onBack(()=>finish());
  window.fnsNoteDraw=Object.freeze({open,label:()=>labels()[0]});
})();

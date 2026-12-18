/* A bounded local scratchpad. Finished art is inserted into the current
   document as a standard raster figure, not as executable or vector data. */
(() => {
  'use strict';
  if(window.fnsWin.desktopSlim)return; // Desktop documents will return as modules.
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
  const selectionWords={
    ru:['Выделение','Рамка','Лассо','Перенос','Копировать','Вырезать','Вставить','Удалить выбранное','Снять выделение',
      'Обведи область. На клавиатуре: стрелки двигают курсор, Enter начинает или завершает выделение, пробел добавляет точку лассо.',
      'Перетащи выделение. На клавиатуре: Enter захватывает или отпускает, стрелки перемещают. Escape отменяет движение или снимает выделение.',
      'В выделении нет рисунка.','Скопировано в буфер рисунка.','Вырезано в буфер рисунка.',
      'Палочка','Допуск цвета','Отразить по горизонтали','Отразить по вертикали',
      'Нажми на цвет активного слоя, чтобы выделить соседние похожие пиксели. На клавиатуре: стрелки и Enter. Допуск меняет последнее выделение.',
      'В выделении много мелких границ. Показана общая рамка; точная маска сохранена.'],
    en:['Selection','Rectangle','Lasso','Move','Copy','Cut','Paste','Delete selected','Deselect',
      'Drag to outline an area. On the keyboard, use arrows to position the cursor, Enter to start or finish, and Space to add a lasso point.',
      'Drag the selection. On the keyboard, Enter grabs or drops it, arrows move it. Escape cancels the move or clears the selection.',
      'There are no painted pixels in the selection.','Copied to the drawing clipboard.','Cut to the drawing clipboard.',
      'Magic wand','Color tolerance','Flip horizontally','Flip vertically',
      'Tap a color on the active layer to select adjacent similar pixels. On the keyboard, use arrows and Enter. Tolerance updates the last selection.',
      'This selection has many small edges. The outline shows its bounds, but the pixel mask is exact.']
  };
  const labels=()=>[...(words[lang()]||words.en),...(extras[lang()]||extras.en),...(layerWords[lang()]||layerWords.en),...(shapeWords[lang()]||shapeWords.en),...(selectionWords[lang()]||selectionWords.en)];
  const SELECT=43,MAX_LASSO_POINTS=512,WAND_DEFAULT=12,MAX_OUTLINE_SEGMENTS=4096;
  let ui=null,session=null,stroke=null,selectionInput=null,selectionFrame=0,editing=false;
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
    if(session){syncLayers();syncSelection();}
    ui.canvas.setAttribute('aria-label',t[10]);
    if(ui.status.dataset.ndStatus)ui.status.textContent=t[ui.status.dataset.ndStatus];
  }
  function status(index){
    ui.status.dataset.ndStatus=index==null?'':String(index);
    ui.status.textContent=index==null?'':labels()[index];
  }
  function sync(){
    if(!session)return;
    const {erase,history,hasInk,special,tip,selectTool}=session;
    const busy=!!(stroke||selectionInput||editing);
    ui.pen.setAttribute('aria-pressed',String(!erase&&!special&&!selectTool));
    ui.eraser.setAttribute('aria-pressed',String(erase&&!special&&!selectTool));
    ui.bucket.setAttribute('aria-pressed',String(special==='fill'));
    ui.dropper.setAttribute('aria-pressed',String(special==='pick'));
    ui.stamp.label.hidden=!tip;
    ui.undo.disabled=!history.length||busy;
    ui.redo.disabled=!session.redos.length||busy;
    ui.clear.disabled=!layer().visible||busy;
    ui.insert.disabled=!hasInk||busy;
    ui.stage.dataset.opaque=String(ui.white.checked);
    ui.size.setAttribute('aria-valuetext',ui.size.value+' px');
    syncSelection();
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
    finishStroke(true);finishSelection(false);
    const previous=layer();action();
    if(previous!==layer()||!layer().visible){
      session.selection=null;session.wandSeed=null;
      if(session.selectTool==='move')session.selectTool='rect';
    }
    composite(true);syncLayers();sync();
  }
  function bumpLayer(step){
    layerAction(()=>{
      const i=session.layer,next=i+step;
      if(next<0||next>=session.layers.length)return;
      [session.layers[i],session.layers[next]]=[session.layers[next],session.layers[i]];
      session.layer=next;
    });
  }
  function snapshot(entry=layer(),withSelection=false){
    const snap={entry,pixels:entry.ctx.getImageData(0,0,W,H)};
    if(withSelection&&entry===layer())snap.selection=session.selection;
    return snap;
  }
  function restore(snap){
    snap.entry.ctx.putImageData(snap.pixels,0,0);
    if(Object.hasOwn(snap,'selection')&&snap.entry===layer()){
      session.selection=snap.entry.visible?snap.selection:null;session.wandSeed=null;
      session.selectTool=session.selection?'move':session.selectTool==='move'?'rect':session.selectTool;
    }
    composite(true);
  }

  // Selection lives only in this scratchpad. Raster rows use pixel centres
  // (even/odd for a lasso), so move/cut/paste cannot leave a halo at the seam.
  function rectangle(a,b){
    const x=Math.round(Math.min(a.x,b.x)),y=Math.round(Math.min(a.y,b.y));
    const w=Math.round(Math.max(a.x,b.x))-x,h=Math.round(Math.max(a.y,b.y))-y;
    if(!w||!h)return null;
    const points=[{x,y},{x:x+w,y},{x:x+w,y:y+h},{x,y:y+h}];
    const runs=new Uint16Array(h*3);
    for(let j=0;j<h;j++){runs[j*3]=j;runs[j*3+2]=w;}
    return {x,y,w,h,points,runs};
  }
  function lasso(points){
    if(points.length<3)return null;
    const x=Math.floor(Math.min(...points.map(p=>p.x))),y=Math.floor(Math.min(...points.map(p=>p.y)));
    const w=Math.ceil(Math.max(...points.map(p=>p.x)))-x,h=Math.ceil(Math.max(...points.map(p=>p.y)))-y;
    if(!w||!h)return null;
    const runs=[];
    for(let j=0;j<h;j++){
      const scan=y+j+.5,crossings=[];
      for(let i=0,k=points.length-1;i<points.length;k=i++){
        const a=points[i],b=points[k];
        if((a.y>scan)!==(b.y>scan))crossings.push(a.x+(b.x-a.x)*(scan-a.y)/(b.y-a.y));
      }
      crossings.sort((a,b)=>a-b);
      for(let i=0;i+1<crossings.length;i+=2){
        const left=clamp(Math.ceil(crossings[i]-x-.5),0,w),right=clamp(Math.ceil(crossings[i+1]-x-.5),0,w);
        if(left<right)runs.push(j,left,right);
      }
    }
    return runs.length?{x,y,w,h,points:[...points],runs:Uint16Array.from(runs)}:null;
  }
  // A wand matches the seed on the active layer, not a changing running
  // average and not the visible composite. Visit each of the 256k canvas
  // pixels at most once; use only the four side neighbours.
  function wand(pixels,p,tolerance){
    const src=pixels.data,threshold=Math.round(255*clamp(tolerance,0,100)/100);
    const ox=clamp(Math.floor(p.x),0,W-1),oy=clamp(Math.floor(p.y),0,H-1),seed=oy*W+ox;
    const r=src[seed*4],g=src[seed*4+1],b=src[seed*4+2],a=src[seed*4+3];
    const mark=new Uint8Array(W*H),queue=new Uint32Array(W*H);
    let tail=1,left=ox,right=ox,top=oy,bottom=oy;
    queue[0]=seed;mark[seed]=2;
    const visit=i=>{
      if(mark[i])return;
      mark[i]=1;
      const k=i*4;
      if(Math.abs(src[k]-r)>threshold||Math.abs(src[k+1]-g)>threshold||
         Math.abs(src[k+2]-b)>threshold||Math.abs(src[k+3]-a)>threshold)return;
      mark[i]=2;queue[tail++]=i;
    };
    for(let head=0;head<tail;head++){
      const i=queue[head],x=i%W,y=(i-x)/W;
      left=Math.min(x,left);right=Math.max(x,right);top=Math.min(y,top);bottom=Math.max(y,bottom);
      if(x)visit(i-1);if(x<W-1)visit(i+1);
      if(y)visit(i-W);if(y<H-1)visit(i+W);
    }
    const w=right-left+1,h=bottom-top+1,bounds={x:left,y:top,w,h};
    const has=(x,y)=>x>=0&&y>=0&&x<w&&y<h&&mark[(top+y)*W+left+x]===2;
    const data=[];
    for(let y=0;y<h;y++){
      for(let x=0;x<w;){
        if(!has(x,y)){x++;continue;}
        const start=x++;
        while(has(x,y))x++;
        data.push(y,start,x);
      }
    }
    return {...bounds,runs:Uint16Array.from(data),...wandOutline(w,h,has)};
  }
  function wandOutline(w,h,has){
    const edges=[];
    const fallback=()=>({path:'M0 0H'+w+'V'+h+'H0Z',simplified:true});
    // Merge consecutive boundary pixels to keep even long straight edges cheap.
    for(const dir of [-1,1]){
      const edge=dir>0?1:0;
      for(let y=0;y<h;y++){
        for(let x=0;x<w;){
          if(!has(x,y)||has(x,y+dir)){x++;continue;}
          const a=x++;
          while(has(x,y)&&!has(x,y+dir))x++;
          if(edges.length>=MAX_OUTLINE_SEGMENTS)return fallback();
          edges.push('M'+a+' '+(y+edge)+'H'+x);
        }
      }
      for(let x=0;x<w;x++){
        for(let y=0;y<h;){
          if(!has(x,y)||has(x+dir,y)){y++;continue;}
          const a=y++;
          while(has(x,y)&&!has(x+dir,y))y++;
          if(edges.length>=MAX_OUTLINE_SEGMENTS)return fallback();
          edges.push('M'+(x+edge)+' '+a+'V'+y);
        }
      }
    }
    return {path:edges.join(''),simplified:false};
  }
  function translated(sel,dx,dy){
    return {...sel,x:sel.x+dx,y:sel.y+dy,points:sel.points?.map(p=>({x:p.x+dx,y:p.y+dy}))};
  }
  function reflected(sel,horizontal){
    const {runs,x,y,w,h}=sel, out=new Uint16Array(runs.length);
    let k=0;
    if(horizontal){
      for(let a=0;a<runs.length;){
        let b=a+3;
        while(b<runs.length&&runs[b]===runs[a])b+=3;
        for(let i=b-3;i>=a;i-=3){
          out[k++]=runs[i];out[k++]=w-runs[i+2];out[k++]=w-runs[i+1];
        }
        a=b;
      }
    }else{
      for(let b=runs.length;b>0;){
        let a=b-3;
        while(a>=3&&runs[a-3]===runs[b-3])a-=3;
        for(let i=a;i<b;i+=3){
          out[k++]=h-1-runs[i];out[k++]=runs[i+1];out[k++]=runs[i+2];
        }
        b=a;
      }
    }
    return {...sel,runs:out,flipX:horizontal?!sel.flipX:sel.flipX,flipY:horizontal?sel.flipY:!sel.flipY,
      points:sel.points?.map(p=>({x:horizontal?2*x+w-p.x:p.x,y:horizontal?p.y:2*y+h-p.y}))};
  }
  function inside(sel,p){
    if(!sel)return false;
    const x=Math.floor(p.x)-sel.x,y=Math.floor(p.y)-sel.y;
    const rows=sel.runs;
    for(let i=0;i<rows.length&&rows[i]<=y;i+=3)if(rows[i]===y&&x>=rows[i+1]&&x<rows[i+2])return true;
    return false;
  }
  function forRun(sel,fn){
    const rows=sel.runs;
    for(let i=0;i<rows.length;i+=3)fn(rows[i],rows[i+1],rows[i+2]);
  }
  function setOutline(path,transform=''){
    for(const p of [ui.outlineShadow,ui.outline]){
      if(p.getAttribute('d')!==path)p.setAttribute('d',path);
      if(transform){if(p.getAttribute('transform')!==transform)p.setAttribute('transform',transform);}
      else p.removeAttribute('transform');
    }
  }
  function outline(points,dx=0,dy=0){
    const coord=p=>(p.x+dx).toFixed(1)+' '+(p.y+dy).toFixed(1);
    setOutline(points?.length?'M'+points.map(coord).join('L')+'Z':'');
  }
  function outlineSelection(sel,dx=0,dy=0){
    if(!sel?.path){outline(sel?.points,dx,dy);return;}
    const x=sel.x+dx+(sel.flipX?sel.w:0),y=sel.y+dy+(sel.flipY?sel.h:0);
    setOutline(sel.path,'translate('+x+' '+y+') scale('+(sel.flipX?-1:1)+' '+(sel.flipY?-1:1)+')');
  }
  function drawSelection(){
    const g=selectionInput;
    if(g?.mode==='move'){
      g.before.entry.ctx.putImageData(g.dx||g.dy?g.removed:g.before.pixels,0,0);
      if(g.dx||g.dy)g.before.entry.ctx.drawImage(g.payload,g.sel.x+g.dx,g.sel.y+g.dy);
      composite();outlineSelection(g.sel,g.dx,g.dy);
    }else if(g?.mode==='rect')outline(rectangle(g.start,g.point)?.points);
    else if(g?.mode==='lasso')outline([...g.points,g.point]);
    else outlineSelection(session?.selection);
  }
  function queueSelection(){
    if(!selectionFrame)selectionFrame=requestAnimationFrame(()=>{
      selectionFrame=0;
      if(session)drawSelection();
    });
  }
  function syncSelection(){
    const {selectTool,selection,clipboard}=session,busy=!!(stroke||selectionInput||editing),visible=layer().visible;
    ui.stage.dataset.selectionTool=selectTool||'';
    ui.stage.dataset.selectionDragging=String(!!selectionInput);
    for(const [mode,button] of Object.entries(ui.selectionModes)){
      button.setAttribute('aria-pressed',String(selectTool===mode));
      button.disabled=!visible||busy||mode==='move'&&!selection;
    }
    for(const button of [ui.selectCopy,ui.selectCut,ui.selectClear,ui.flipH,ui.flipV])button.disabled=busy||!selection||!visible;
    ui.tolerance.label.hidden=selectTool!=='wand';ui.tolerance.input.disabled=busy||!visible;
    ui.tolerance.input.setAttribute('aria-valuetext',session.wandTolerance+'%');
    ui.toleranceValue.textContent=session.wandTolerance+'%';
    ui.selectNone.disabled=busy||!selection;
    ui.selectPaste.disabled=busy||!clipboard||!visible;
    ui.info.textContent=labels()[selectTool?(selectTool==='wand'?SELECT+18:selectTool==='move'?SELECT+10:SELECT+9):11];
    if(!selectionInput)outlineSelection(selection);
  }
  function selectTool(mode){
    if(!session||!layer().visible||mode==='move'&&!session.selection)return;
    finishStroke(true);finishSelection(false);
    if(mode!=='wand')session.wandSeed=null;
    session.selectTool=mode;session.special=null;session.erase=false;
    status(null);sync();
  }
  function deselect(){
    if(!session||!session.selection)return false;
    const focused=[ui.selectNone,ui.selectionModes.move].includes(document.activeElement);
    session.selection=null;session.wandSeed=null;
    if(session.selectTool==='move')session.selectTool='rect';
    status(null);sync();
    if(focused)ui.selectionSummary.focus({preventScroll:true});
    return true;
  }
  function duplicatePixels(pixels){
    return new ImageData(new Uint8ClampedArray(pixels.data),pixels.width,pixels.height);
  }
  function extract(sel,before,remove){
    const payload=node('canvas');payload.width=sel.w;payload.height=sel.h;
    const ctx=payload.getContext('2d'),chunk=ctx.createImageData(sel.w,sel.h);
    const src=before.pixels.data,removed=remove?duplicatePixels(before.pixels):null;
    let ink=false;
    forRun(sel,(j,a,b)=>{
      const offset=((sel.y+j)*W+sel.x+a)*4,end=offset+(b-a)*4;
      for(let k=offset+3;!ink&&k<end;k+=4)ink=src[k]!==0;
      chunk.data.set(src.subarray(offset,end),(j*sel.w+a)*4);
      if(removed)removed.data.fill(0,offset,end);
    });
    if(!ink)return null;
    ctx.putImageData(chunk,0,0);
    return {sel,payload,removed};
  }
  function selectionOperation(mode){
    if(!session||stroke||selectionInput||editing||!layer().visible)return false;
    const before=snapshot(layer(),true);
    if(mode==='paste'){
      const clip=session.clipboard;
      if(!clip)return false;
      const {sel,payload}=clip;
      const dx=Math.min(12,W-sel.x-sel.w),dy=Math.min(12,H-sel.y-sel.h);
      const next=translated(sel,dx,dy);
      before.entry.ctx.drawImage(payload,next.x,next.y);
      session.selection=next;session.selectTool='move';session.special=null;session.erase=false;
    }else{
      if(!session.selection)return false;
      const data=extract(session.selection,before,mode!=='copy');
      if(!data){status(SELECT+11);return false;}
      if(mode==='copy'||mode==='cut')session.clipboard={sel:data.sel,payload:data.payload};
      if(mode==='copy'){status(SELECT+12);sync();return true;}
      before.entry.ctx.putImageData(data.removed,0,0);
      if(mode==='flipH'||mode==='flipV'){
        const horizontal=mode==='flipH',{sel,payload}=data,c=before.entry.ctx;
        c.save();c.translate(sel.x+(horizontal?sel.w:0),sel.y+(horizontal?0:sel.h));
        c.scale(horizontal?-1:1,horizontal?1:-1);c.imageSmoothingEnabled=false;c.drawImage(payload,0,0);c.restore();
        session.selection=reflected(sel,horizontal);session.selectTool='move';
      }
    }
    session.wandSeed=null;
    remember(before);composite(true);status(mode==='cut'?SELECT+13:null);sync();return true;
  }
  function pickWand(p){
    if(!session||session.selectTool!=='wand'||stroke||editing||!layer().visible)return false;
    session.wandSeed={p,entry:layer()};
    session.selection=wand(layer().ctx.getImageData(0,0,W,H),p,session.wandTolerance);
    status(session.selection.simplified?SELECT+19:null);sync();return true;
  }
  function boundedPoint(p){
    return {x:clamp(p.x,0,W),y:clamp(p.y,0,H)};
  }
  function startSelection(p,source,id){
    if(!session?.selectTool||stroke||selectionInput||editing)return false;
    if(!layer().visible){status(35);return false;}
    const mode=session.selectTool;
    if(mode==='move'){
      // Keyboard can grab the entire selected shape from the canvas directly.
      if(source==='pointer'&&!inside(session.selection,p))return false;
      if(!session.selection)return false;
      const before=snapshot(layer(),true),picked=extract(session.selection,before,true);
      if(!picked){status(SELECT+11);return false;}
      // Recenter the keyboard handle in the selection so a cursor left at
      // the canvas edge after drawing a box can still shift it freely.
      const sel=session.selection,start=source==='keyboard'?{x:sel.x+sel.w/2,y:sel.y+sel.h/2}:p;
      if(source==='keyboard')session.point=start;
      selectionInput={mode,source,id,start,before,dx:0,dy:0,...picked};
    }else{
      if(mode==='wand'&&source==='keyboard')return pickWand(p);
      const r=mode==='wand'?ui.canvas.getBoundingClientRect():null;
      selectionInput={mode,source,id,start:p,point:p,points:[p],sx:r?r.width/W:1,sy:r?r.height/H:1,slid:false};
    }
    status(null);sync();queueSelection();return true;
  }
  function extendSelection(p,commitPoint=false){
    const g=selectionInput;
    if(!g)return;
    if(g.mode==='move'){
      const {sel,start}=g;
      g.dx=clamp(Math.round(p.x-start.x),-sel.x,W-sel.x-sel.w);
      g.dy=clamp(Math.round(p.y-start.y),-sel.y,H-sel.y-sel.h);
    }else{
      g.point=p;
      if(g.mode==='wand'&&Math.hypot((p.x-g.start.x)*g.sx,(p.y-g.start.y)*g.sy)>12)g.slid=true;
      if(g.mode==='lasso'&&commitPoint){
        const last=g.points[g.points.length-1];
        if(Math.hypot(p.x-last.x,p.y-last.y)>=2){
          // Downsample unusually long gestures without dropping the new edge.
          if(g.points.length>=MAX_LASSO_POINTS)g.points=g.points.filter((_,i)=>!(i%2));
          g.points.push(p);
        }
      }
    }
    queueSelection();
  }
  function finishSelection(keep){
    const g=selectionInput;
    if(!g||!session)return false;
    if(selectionFrame)cancelAnimationFrame(selectionFrame);
    selectionFrame=0;
    if(g.mode==='move'){
      if(keep&&(g.dx||g.dy)){
        drawSelection();remember(g.before);
        session.selection=translated(g.sel,g.dx,g.dy);composite(true);
      }else restore(g.before);
    }else if(keep&&g.mode!=='wand'){
      const shape=g.mode==='rect'?rectangle(g.start,g.point):lasso([...g.points,g.point]);
      session.selection=shape;
      if(shape)session.selectTool='move';
    }
    selectionInput=null;
    if(g.source==='pointer'){
      try{if(ui.canvas.hasPointerCapture(g.id))ui.canvas.releasePointerCapture(g.id);}catch(_){}
    }
    if(g.mode==='wand'&&keep&&!g.slid)return pickWand(g.point);
    sync();return true;
  }
  function editActive(transform){
    if(typeof transform!=='function'||!session||stroke||selectionInput||editing||!layer().visible)return false;
    const target=session,current=layer(),before=snapshot(current,true),copy=duplicatePixels(before.pixels);
    let result;
    editing=true;
    try{result=transform(copy);}catch(_){return false;}finally{editing=false;}
    if(result===undefined)result=copy;
    if(!result||result.width!==W||result.height!==H||
       !(result.data instanceof Uint8ClampedArray)||result.data.length!==copy.data.length||
       target!==session||current!==layer()||!current.visible||stroke||selectionInput)return false;
    const out=duplicatePixels(before.pixels),a=out.data,b=result.data;
    let changed=false;
    const merge=(begin,end)=>{
      for(let i=begin;i<end;i++)if(a[i]!==b[i]){a[i]=b[i];changed=true;}
    };
    const sel=before.selection;
    if(sel){
      forRun(sel,(j,l,r)=>{
        const i=((sel.y+j)*W+sel.x)*4;merge(i+l*4,i+r*4);
      });
    }else merge(0,a.length);
    if(!changed)return false;
    current.ctx.putImageData(out,0,0);remember(before);composite(true);status(null);sync();return true;
  }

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
    if(!session||stroke||selectionInput||editing)return false;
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
  function setTool(erase,special=null){
    if(!session)return;
    finishStroke(true);finishSelection(false);
    session.selectTool=null;session.selection=null;session.wandSeed=null;session.erase=erase;session.special=special;status(null);sync();
  }
  function undo(){
    if(!session)return;
    if(stroke){finishStroke(false);return;}
    if(finishSelection(false))return;
    const last=session.history.pop();
    if(last){
      session.redos.push(snapshot(last.entry,Object.hasOwn(last,'selection')));restore(last);status(null);sync();
    }
  }
  function redo(){
    if(!session||stroke||selectionInput||editing)return;
    const next=session.redos.pop();
    if(next){
      remember(snapshot(next.entry,Object.hasOwn(next,'selection')),false);restore(next);status(null);sync();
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
    if(!session||stroke||selectionInput||editing||!layer().visible)return;
    remember(snapshot(layer(),true));session.selection=null;session.wandSeed=null;
    if(session.selectTool==='move')session.selectTool='rect';
    layer().ctx.clearRect(0,0,W,H);composite(true);status(null);sync();
  }
  function pointer(e){
    const r=ui.canvas.getBoundingClientRect();
    const pad=session?.selectTool?0:1;
    return {x:clamp((e.clientX-r.left)*W/r.width,pad,W-pad),y:clamp((e.clientY-r.top)*H/r.height,pad,H-pad),
      pressure:e.pointerType==='pen'&&e.pressure>0?e.pressure:1};
  }
  function cursor(show){
    ui.cursor.hidden=!show;
    if(!show||!session)return;
    ui.cursor.style.left=(session.point.x/W*100)+'%';
    ui.cursor.style.top=(session.point.y/H*100)+'%';
    ui.cursor.dataset.pen=String(!!(stroke||selectionInput));
  }
  function keyboardSelection(e){
    if(!session.selectTool)return false;
    if(e.key!==' '&&e.key!=='Enter')return false;
    e.preventDefault();if(e.repeat)return true;
    if(selectionInput?.source==='pointer')return true;
    if(selectionInput?.mode==='lasso'&&e.key===' '){
      extendSelection(session.point,true);
    }else if(selectionInput)finishSelection(true);
    else startSelection(boundedPoint(session.point),'keyboard');
    cursor(true);return true;
  }
  function keyboard(e){
    if(!session||e.isComposing||e.defaultPrevented)return;
    if(e.ctrlKey||e.metaKey){
      const key=e.key.toLowerCase(),mode={c:'copy',x:'cut',v:'paste'}[key];
      if(mode&&(mode==='paste'?session.clipboard:session.selection)){
        e.preventDefault();selectionOperation(mode);
      }
      return;
    }
    if(e.key==='Delete'&&session.selection){e.preventDefault();selectionOperation('clear');return;}
    if(keyboardSelection(e))return;
    if(stroke?.source==='pointer'||selectionInput?.source==='pointer')return;
    const step=e.shiftKey?24:7,steps={ArrowLeft:[-step,0],ArrowRight:[step,0],ArrowUp:[0,-step],ArrowDown:[0,step]};
    if(Object.hasOwn(steps,e.key)){
      e.preventDefault();
      const [x,y]=steps[e.key],p=session.point,pad=session.selectTool?0:1;
      session.point={x:clamp(p.x+x,pad,W-pad),y:clamp(p.y+y,pad,H-pad)};
      if(stroke?.source==='keyboard')extend(session.point);
      if(selectionInput?.source==='keyboard')extendSelection(session.point);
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
    finishStroke(false);finishSelection(false);session=null;ui.dialog.close();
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
    if(!session||stroke||selectionInput||editing)return;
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
  function dismiss(){
    if(!session)return false;
    if(finishSelection(false)){cursor(document.activeElement===ui.canvas);return true;}
    if(stroke){finishStroke(false);cursor(document.activeElement===ui.canvas);status(15);return true;}
    if(deselect())return true;
    if(ui.selectionBox.open){ui.selectionBox.open=false;ui.selectionSummary.focus({preventScroll:true});return true;}
    return finish();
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
    const selectionBox=node('details','fnsNoteDrawSelectionBox'),selectionSummary=node('summary');
    selectionSummary.dataset.ndLabel=SELECT;
    const selectionTools=node('div','fnsNoteDrawSelectionTools'),selectionActions=node('div','fnsNoteDrawSelectionActions');
    const selectionModes={
      rect:control('fnsNoteDrawSelectRect',SELECT+1,()=>selectTool('rect')),
      lasso:control('fnsNoteDrawSelectLasso',SELECT+2,()=>selectTool('lasso')),
      wand:control('fnsNoteDrawSelectWand',SELECT+14,()=>selectTool('wand')),
      move:control('fnsNoteDrawSelectMove',SELECT+3,()=>selectTool('move'))
    };
    const tolerance=field('range','fnsNoteDrawWandTolerance',SELECT+15),toleranceValue=node('output','fnsNoteDrawWandToleranceValue');
    tolerance.label.id='fnsNoteDrawWandProps';tolerance.label.style.gridColumn='1/-1';
    tolerance.input.min=0;tolerance.input.max=100;tolerance.input.step=1;toleranceValue.setAttribute('aria-hidden','true');
    tolerance.label.append(toleranceValue);
    tolerance.input.addEventListener('input',()=>{
      if(!session)return;
      session.wandTolerance=clamp(Number(tolerance.input.value)||0,0,100);syncSelection();
    });
    tolerance.input.addEventListener('change',()=>{
      if(!session||selectionInput||session.wandSeed?.entry!==layer())return;
      pickWand(session.wandSeed.p);
    });
    const selectCopy=control('fnsNoteDrawSelectCopy',SELECT+4,()=>selectionOperation('copy')),
      selectCut=control('fnsNoteDrawSelectCut',SELECT+5,()=>selectionOperation('cut')),
      selectPaste=control('fnsNoteDrawSelectPaste',SELECT+6,()=>selectionOperation('paste')),
      selectClear=control('fnsNoteDrawSelectClear',SELECT+7,()=>selectionOperation('clear')),
      selectNone=control('fnsNoteDrawSelectNone',SELECT+8,deselect),
      flipH=control('fnsNoteDrawSelectFlipH',SELECT+16,()=>selectionOperation('flipH')),
      flipV=control('fnsNoteDrawSelectFlipV',SELECT+17,()=>selectionOperation('flipV'));
    selectionActions.append(selectCopy,selectCut,selectPaste,flipH,flipV,selectClear,selectNone);
    selectionTools.append(...Object.values(selectionModes),tolerance.label,selectionActions);
    selectionBox.append(selectionSummary,selectionTools);
    const advanced=node('div','fnsNoteDrawAdvanced'),extraTools=node('div','fnsNoteDrawExtraTools');
    advanced.append(layerBox,selectionBox,extraTools);
    tools.append(pen,eraser,bucket,dropper,undoButton,redoButton,clearButton,color.label,size.label,stamp.label,mirror.label,shape.label,shapeFill.label);
    const stage=node('div','fnsNoteDrawStage'), canvas=node('canvas','fnsNoteDrawCanvas'), pointerHint=node('span','fnsNoteDrawCursor');
    canvas.width=W;canvas.height=H;canvas.tabIndex=0;
    canvas.setAttribute('aria-describedby','fnsNoteDrawHelp');pointerHint.setAttribute('aria-hidden','true');
    const info=node('p','fnsNoteDrawHelp');info.dataset.ndLabel=11;
    const live=node('output','fnsNoteDrawStatus');live.setAttribute('role','status');
    const svg=(tag)=>document.createElementNS('http://www.w3.org/2000/svg',tag),overlay=svg('svg');
    overlay.id='fnsNoteDrawSelectionOverlay';
    overlay.setAttribute('viewBox','0 0 '+W+' '+H);
    overlay.setAttribute('preserveAspectRatio','none');
    overlay.setAttribute('aria-hidden','true');
    Object.assign(overlay.style,{position:'absolute',inset:'0',width:'100%',height:'100%',pointerEvents:'none'});
    const outlineShadow=svg('path'),outline=svg('path');
    for(const [p,cls,color,width] of [[outlineShadow,'shadow','#091019',3],[outline,'','#fff',1.5]]){
      p.classList.add('fns-selection-outline'+(cls?'-'+cls:''));
      p.setAttribute('fill','none');p.setAttribute('stroke',color);p.setAttribute('stroke-width',String(width));
      p.setAttribute('vector-effect','non-scaling-stroke');
    }
    outline.setAttribute('stroke-dasharray','5 4');overlay.append(outlineShadow,outline);
    stage.append(canvas,overlay,pointerHint);
    const foot=node('footer'),white=field('checkbox','fnsNoteDrawWhite',7), insertButton=control('fnsNoteDrawInsert',8,insert);
    foot.append(white.label,insertButton);
    dialog.append(header,tools,advanced,stage,info,live,foot);
    const ctx=canvas.getContext('2d',{alpha:true,willReadFrequently:true});
    if(!ctx)return;
    document.body.append(dialog);
    ui={dialog,canvas,ctx,stage,cursor:pointerHint,status:live,pen,eraser,undo:undoButton,clear:clearButton,
      insert:insertButton,color:color.input,size:size.input,white:white.input,bucket,dropper,redo:redoButton,
      stamp,mirror,shape,shapeFill,layerMenu,addLayer,visibility,raise,lower,opacity,blend,layerBox,
      selectionBox,selectionSummary,selectionModes,selectCopy,selectCut,selectPaste,selectClear,selectNone,
      flipH,flipV,tolerance,toleranceValue,outline,outlineShadow,info};
    canvas.addEventListener('pointerdown',e=>{
      if(!session||e.button!==0||!e.isPrimary||stroke?.source==='pointer'||selectionInput?.source==='pointer')return;
      e.preventDefault();finishStroke(true);finishSelection(false);cursor(false);canvas.focus({preventScroll:true});
      const p=pointer(e);if(session.selectTool)session.point={x:p.x,y:p.y};
      if(pointOperation(p))return;
      if(session.selectTool?startSelection(p,'pointer',e.pointerId):startStroke(p,'pointer',e.pointerId)){
        try{canvas.setPointerCapture(e.pointerId);}catch(_){}
      }
    });
    canvas.addEventListener('pointermove',e=>{
      const selecting=selectionInput?.source==='pointer'&&selectionInput.id===e.pointerId;
      if(!selecting&&(stroke?.source!=='pointer'||stroke.id!==e.pointerId))return;
      const update=selecting?p=>extendSelection(p,true):extend;
      for(const sample of (e.getCoalescedEvents?.()||[]).slice(-16))update(pointer(sample));
      update(pointer(e));
    });
    for(const [type,keep] of [['pointerup',true],['pointercancel',false],['lostpointercapture',false]]){
      canvas.addEventListener(type,e=>{
        if(stroke?.source==='pointer'&&stroke.id===e.pointerId)finishStroke(keep);
        if(selectionInput?.source==='pointer'&&selectionInput.id===e.pointerId){
          if(keep)extendSelection(pointer(e),true);
          finishSelection(keep);
        }
      });
    }
    canvas.addEventListener('keydown',keyboard);
    canvas.addEventListener('blur',()=>{
      if(stroke?.source==='keyboard')finishStroke(true);
      if(selectionInput?.source==='keyboard')finishSelection(false);
      cursor(false);
    });
    dialog.addEventListener('keydown',e=>{
      if(e.isComposing)return;
      if(e.key==='Escape'){
        e.preventDefault();e.stopPropagation();
        dismiss();
      }else if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&!e.target.matches('input,textarea')){
        e.preventDefault();e.shiftKey?redo():undo();
      }
    });
    dialog.addEventListener('cancel',e=>{e.preventDefault();dismiss();});
    dialog.addEventListener('close',()=>{if(session&&!dialog.open)finish(false);});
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
      layers:[{...makeLayer(),number:1}],layer:0,selectTool:null,selection:null,clipboard:null,wandSeed:null,wandTolerance:WAND_DEFAULT};
    const brush=window.fnsSketch?.currentBrush?.();
    ui.stamp.input.checked=!!tip;
    ui.color.value=/^#[0-9a-f]{6}$/i.test(brush?.color||'')?brush.color:'#2d6ed0';
    ui.size.value=Number.isFinite(brush?.width)?clamp(Math.round(brush.width),2,40):7;
    ui.white.checked=false;ui.mirror.input.checked=false;ui.layerBox.open=false;ui.selectionBox.open=false;ui.tolerance.input.value=WAND_DEFAULT;
    ui.shape.select.value='freehand';ui.shapeFill.input.checked=false;ui.shapeFill.input.disabled=true;
    ui.ctx.clearRect(0,0,W,H);cursor(false);status(null);syncLayers();sync();
    ui.dialog.showModal();ui.canvas.focus({preventScroll:true});
    document.dispatchEvent(new Event('fns-note-draw-open'));
    return true;
  }
  window.fnsWin.onBack(dismiss);
  window.fnsNoteDraw=Object.freeze({open,editActive,label:()=>labels()[0]});
})();

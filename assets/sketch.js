/* FNS Studio: compact, offline vector drawings stored on their own board. */
(() => {
  'use strict';
  const kinds=new Set(['pen','line','rect','ellipse']);
  const MAX_STROKES=500, MAX_POINTS=30000, MAX_STROKE_POINTS=1600, MAX_COORD=10000000;
  const finitePoint=(v)=>Array.isArray(v)&&v.length===2&&v.every(n=>Number.isSafeInteger(n)&&n>=0&&n<=MAX_COORD);
  function clean(raw){
    if(!Array.isArray(raw))return [];
    const result=[];
    let used=0;
    for(const v of raw.slice(0,MAX_STROKES)){
      if(!v||typeof v!=='object'||!kinds.has(v.type)||typeof v.color!=='string'||!/^#[0-9a-f]{6}$/i.test(v.color)||
        !Number.isInteger(v.width)||v.width<1||v.width>32||!Array.isArray(v.points))continue;
      const limit=Math.min(v.type==='pen'?MAX_STROKE_POINTS:2,MAX_POINTS-used);
      if(limit<1||v.points.length<1||v.points.length>limit||(v.type!=='pen'&&v.points.length!==2)||!v.points.every(finitePoint))continue;
      used+=v.points.length;
      result.push({type:v.type,color:v.color.toLowerCase(),width:v.width,points:v.points.map(p=>[p[0],p[1]])});
      if(used>=MAX_POINTS)break;
    }
    return result;
  }
  function bounds(strokes){
    let x=Infinity,y=Infinity,r=-Infinity,b=-Infinity;
    for(const s of strokes||[])for(const [a,c] of s.points){
      x=Math.min(x,a-s.width);y=Math.min(y,c-s.width);r=Math.max(r,a+s.width);b=Math.max(b,c+s.width);
    }
    return Number.isFinite(x)?{x,y,r,b}:null;
  }
  if(typeof module!=='undefined')module.exports={clean,bounds};
  if(typeof document==='undefined')return;
  const NS='http://www.w3.org/2000/svg';
  function svgEl(tag,attrs={}){
    const e=document.createElementNS(NS,tag);
    for(const [k,v] of Object.entries(attrs))e.setAttribute(k,String(v));return e;
  }
  const glyphs={
    hand:'M9 10V4a1.5 1.5 0 0 1 3 0v5-4a1.5 1.5 0 0 1 3 0v5-3a1.5 1.5 0 0 1 3 0v6-2a1.5 1.5 0 0 1 3 0v3a7 7 0 0 1-7 7h-1c-2 0-3.1-1-4-2L4 13a1.5 1.5 0 0 1 2-2l3 2v-3',
    select:'M5 3l14 10-7 1-3 6z',
    pen:'M4 20l5.5-1.6L20 8l-4-4L5.5 14.5 4 20zM13.5 6.5l4 4',
    line:'M5 19L19 5',rect:'M4 5h16v14H4z',ellipse:'M12 5c5.1 0 9 2.8 9 7s-3.9 7-9 7-9-2.8-9-7 3.9-7 9-7z',
    erase:'M3.8 13.5L12 4.7a2 2 0 0 1 2.8-.1l5.2 4.8a2 2 0 0 1 .1 2.8L12 21H8l-4-3.8a2.5 2.5 0 0 1-.2-3.7zM8 9l8 7M12 21h9',
    undo:'M9 7l-4 4 4 4M5 11h10a4 4 0 0 1 0 8h-2',
    redo:'M15 7l4 4-4 4M19 11H9a4 4 0 0 0 0 8h2',
    fit:'M4 8V4h4m8 0h4v4m0 8v4h-4m-8 0H4v-4M9 9h6v6H9z',
    tool:'M4 20l5-1L20 8l-4-4L5 15zM12 20h8',close:'M6 6l12 12M18 6L6 18'
  };
  const labels={
    ru:{tools:'Рисование',hand:'Рука',select:'Выбрать и двигать',pen:'Перо',line:'Линия',rect:'Прямоугольник',ellipse:'Эллипс',erase:'Ластик',
      undo:'Отменить рисование',redo:'Вернуть рисование',fit:'Показать рисунки',color:'Цвет линии',width:'Толщина линии',limit:'Лимит рисунков на доске достигнут.',show:'Инструменты рисования',close:'Свернуть рисование'},
    en:{tools:'Drawing',hand:'Hand',select:'Select and move',pen:'Pen',line:'Line',rect:'Rectangle',ellipse:'Ellipse',erase:'Eraser',
      undo:'Undo drawing',redo:'Redo drawing',fit:'Fit drawings',color:'Stroke colour',width:'Stroke width',limit:'Drawing limit reached.',show:'Drawing tools',close:'Collapse drawing'}
  };
  const L=k=>(labels[document.documentElement.lang]||labels.en)[k]||k;
  const layer=svgEl('svg',{id:'fnsSketchLayer','aria-hidden':'true'});
  const existing=svgEl('g'), preview=svgEl('g'), highlight=svgEl('g');
  layer.append(existing,preview,highlight);
  svg.after(layer);
  const dock=document.createElement('div'), status=document.createElement('span'), row=document.createElement('div');
  dock.id='fnsSketchTools';dock.setAttribute('role','toolbar');dock.hidden=true;
  dock.addEventListener('pointerdown', e=>e.stopPropagation());
  row.className='sketch-tool-row';
  status.className='sketch-status';status.setAttribute('role','status');
  let active='hand', expanded=false, selected=-1, pen=null, activeBoard=null, history=[], future=[];
  const btns={};
  function icon(key){
    const node=svgEl('svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.8','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'});
    node.append(svgEl('path',{d:glyphs[key]}));return node;
  }
  function button(key,func,host=row){
    const b=document.createElement('button');b.type='button';b.dataset.sketch=key;b.append(icon(key));
    let touch=null, usedTouch=null;
    b.addEventListener('pointerdown', e=>{
      if(e.pointerType==='touch'&&!b.disabled)touch=e.pointerId;
    });
    b.addEventListener('pointercancel', e=>{if(touch===e.pointerId)touch=null;});
    b.addEventListener('pointerup', e=>{
      if(touch!==e.pointerId)return;touch=null;
      const r=b.getBoundingClientRect();
      if(b.disabled||e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)return;
      usedTouch=e.pointerId;func();
    });
    b.addEventListener('click',e=>{
      if(e.pointerType==='touch'&&e.pointerId===usedTouch){usedTouch=null;return;}
      if(!b.disabled)func();
    });host.append(b);btns[key]=b;return b;
  }
  const toggle=button('tool',()=>{expanded=!expanded;if(!expanded)setMode('hand');sync();},dock);
  toggle.append(document.createElement('span'));
  for(const key of ['hand','select','pen','line','rect','ellipse','erase'])button(key,()=>setMode(active===key?'hand':key));
  button('undo',()=>undo());button('redo',()=>redo());button('fit',()=>fit());
  const color=document.createElement('input');color.type='color';color.value='#ffd27e';color.id='fnsSketchColor';
  const width=document.createElement('input');width.type='range';width.min='1';width.max='32';width.value='4';width.id='fnsSketchWidth';
  const props=document.createElement('div');props.className='sketch-props';
  const value=document.createElement('output');value.textContent=width.value+' px';
  width.addEventListener('input',()=>{value.textContent=width.value+' px';});
  props.append(color,width,value);row.append(props);
  dock.append(row,status);wrap.prepend(dock);
  function target(){return state.id&&db?.boards?.find(b=>b.id===state.id)||null;}
  function strokes(){return activeBoard?.sketch||[];}
  function labelTools(){
    dock.setAttribute('aria-label',L('tools'));
    toggle.setAttribute('aria-label',L(expanded?'close':'show'));toggle.title=L(expanded?'close':'show');
    toggle.lastElementChild.textContent=L('tools');
    for(const [key,b] of Object.entries(btns))if(key!=='tool'){b.title=L(key);b.setAttribute('aria-label',L(key));}
    color.setAttribute('aria-label',L('color'));width.setAttribute('aria-label',L('width'));
  }
  function sync(){
    dock.hidden=!activeBoard;
    row.hidden=!expanded;
    toggle.setAttribute('aria-expanded',String(expanded));
    for(const key of ['hand','select','pen','line','rect','ellipse','erase'])
      btns[key].setAttribute('aria-pressed',String(active===key));
    btns.undo.disabled=!history.length;btns.redo.disabled=!future.length;
    btns.fit.disabled=!strokes().length;
    wrap.classList.toggle('sketch-engaged',active!=='hand'&&!!activeBoard);
    wrap.dataset.sketchMode=active;
    labelTools();
  }
  function node(s){
    const [a,z]=[s.points[0],s.points.at(-1)];
    const common={fill:'none',stroke:s.color,'stroke-width':s.width,'stroke-linecap':'round','stroke-linejoin':'round'};
    if(s.type==='line')return svgEl('line',{x1:a[0],y1:a[1],x2:z[0]+(a[0]===z[0]&&a[1]===z[1] ? .2 : 0),y2:z[1],...common});
    if(s.type==='rect')return svgEl('rect',{x:Math.min(a[0],z[0]),y:Math.min(a[1],z[1]),width:Math.max(1,Math.abs(a[0]-z[0])),height:Math.max(1,Math.abs(a[1]-z[1])),...common});
    if(s.type==='ellipse')return svgEl('ellipse',{cx:(a[0]+z[0])/2,cy:(a[1]+z[1])/2,rx:Math.max(.5,Math.abs(a[0]-z[0])/2),ry:Math.max(.5,Math.abs(a[1]-z[1])/2),...common});
    const d='M'+a.join(' ')+(s.points.length>1?s.points.slice(1).map(p=>'L'+p.join(' ')).join(''):'l.2 0');
    return svgEl('path',{d,...common});
  }
  function drawSelection(list=strokes()){
    highlight.replaceChildren();
    if(selected<0||!list[selected])return;
    const r=bounds([list[selected]]);
    highlight.append(svgEl('rect',{x:r.x-4,y:r.y-4,width:r.r-r.x+8,height:r.b-r.y+8,fill:'none',
      class:'sketch-selected-outline','stroke-dasharray':'5 3','vector-effect':'non-scaling-stroke'}));
  }
  function render(list=strokes()){
    wrap.classList.toggle('has-sketch',!!list.length);existing.replaceChildren(...list.map(node));drawSelection(list);
  }
  function size(){
    // Board transforms change on every pan. Don't resize the SVG unless the canvas grew.
    for(const k of ['width','height']){
      const n=parseFloat(board.style[k]),value=Number.isFinite(n)?String(n):'100%';
      if(layer.getAttribute(k)!==value)layer.setAttribute(k,value);
    }
  }
  function updateBoard(){
    const b=target();
    if(activeBoard!==b){
      if(pen)end(null,true);
      activeBoard=b;history=[];future=[];expanded=false;selected=-1;active='hand';status.textContent='';
      render();sync();
    }
    size();
  }
  function setMode(key){
    if(pen)end(null,true);
    if(!activeBoard)return;
    if(key!=='hand')expanded=true;
    active=key;
    if(key!=='select')selected=-1;
    if(key!=='hand'){
      exitPinMode();
      clearBoardModes();
      board.querySelector('.note.selected')?.classList.remove('selected');
    }
    status.textContent='';drawSelection();sync();
  }
  function record(before, after, selection=-1){
    if(!activeBoard||activeBoard!==target()||before===after)return;
    history.push(before);
    if(history.length>25)history.shift();
    future=[];
    setDrawings(after,selection);
  }
  function setDrawings(list,selection=-1){
    if(list.length)activeBoard.sketch=list;
    else delete activeBoard.sketch;
    activeBoard.updated=Date.now();selected=selection;
    persistDb();render();sync();window.fnsBoardPreview?.refresh(activeBoard.id);
  }
  function undo(){
    cancelGesture();
    if(!activeBoard||!history.length)return;
    const prior=history.pop();future.push(strokes());setDrawings(prior);
  }
  function redo(){
    cancelGesture();
    if(!activeBoard||!future.length)return;
    const next=future.pop();history.push(strokes());setDrawings(next);
  }
  function fit(){
    cancelGesture();
    const r=bounds(strokes());if(!r)return;
    const rect=wrap.getBoundingClientRect(),controls=document.getElementById('zoomer').getBoundingClientRect();
    // Fit into the visible gap between tools, not underneath the expanded dock.
    const top=dock.getBoundingClientRect().bottom-rect.top+12;
    const bottom=Math.min(rect.bottom,controls.height?controls.top:rect.bottom)-rect.top-12;
    const room=bottom-top>48, h=room?bottom-top:Math.max(1,rect.height-48);
    const k=Math.max(.01,Math.min(1.45,(rect.width-48)/Math.max(1,r.r-r.x),
      h/Math.max(1,r.b-r.y)));
    const offset=room?(top+bottom-rect.height)/2:0;
    centerOn((r.x+r.r)/2,(r.y+r.b)/2-offset/k,k);
  }
  const clamp=x=>Math.round(Math.max(0,Math.min(MAX_COORD,x)));
  const point=e=>toBoard(e).map(clamp);
  function distance(a,b,p){
    const dx=b[0]-a[0],dy=b[1]-a[1],m=dx*dx+dy*dy;
    const u=m?Math.max(0,Math.min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/m)):0;
    return Math.hypot(p[0]-a[0]-u*dx,p[1]-a[1]-u*dy);
  }
  function crosses(a,b,p,q,eps){
    if(Math.max(a[0],b[0])+eps<Math.min(p[0],q[0])||Math.min(a[0],b[0])-eps>Math.max(p[0],q[0])||
       Math.max(a[1],b[1])+eps<Math.min(p[1],q[1])||Math.min(a[1],b[1])-eps>Math.max(p[1],q[1]))return false;
    if(p===q)return distance(a,b,p)<=eps;
    // Closest point of two segments is either an endpoint or their intersection.
    const side=(a,b,p)=>(b[0]-a[0])*(p[1]-a[1])-(b[1]-a[1])*(p[0]-a[0]);
    return (side(a,b,p)*side(a,b,q)<0&&side(p,q,a)*side(p,q,b)<0)||
      distance(a,b,p)<=eps||distance(a,b,q)<=eps||distance(p,q,a)<=eps||distance(p,q,b)<=eps;
  }
  function near(s,p,q=p){
    const eps=Math.min(75,10/zoom)+s.width/2,[a,z]=[s.points[0],s.points.at(-1)];
    if(s.type==='ellipse'){
      const rx=Math.max(.5,Math.abs(z[0]-a[0])/2),ry=Math.max(.5,Math.abs(z[1]-a[1])/2);
      const cx=(a[0]+z[0])/2,cy=(a[1]+z[1])/2;
      const outer=v=>[(v[0]-cx)/(rx+eps),(v[1]-cy)/(ry+eps)];
      const outsideInner=v=>Math.hypot((v[0]-cx)/(rx-eps),(v[1]-cy)/(ry-eps))>=1;
      return distance(outer(p),outer(q),[0,0])<=1 &&
       (rx<=eps||ry<=eps||outsideInner(p)||outsideInner(q));
    }
    const test=s.type==='rect'?[a,[z[0],a[1]],z,[a[0],z[1]],a]:s.points;
    if(test.length===1)return distance(p,q,a)<=eps;
    return test.some((x,i)=>i>0&&crosses(test[i-1],x,p,q,eps));
  }
  function at(arr,p){for(let i=arr.length-1;i>=0;i--)if(near(arr[i],p))return i;return -1;}
  function ignore(e){return dock.contains(e.target)||!wrap.contains(e.target)||!activeBoard||active==='hand'||focusNote;}
  function take(e){e.preventDefault();e.stopImmediatePropagation();}
  function start(e){
    if(ignore(e)||e.button!==0)return;
    take(e);if(pen)return;
    const p=point(e),arr=strokes();
    const room=MAX_POINTS-arr.reduce((n,s)=>n+s.points.length,0);
    if(kinds.has(active)&&(arr.length>=MAX_STROKES||room<(active==='pen'?1:2))){status.textContent=L('limit');return;}
    pen={id:e.pointerId,mode:active,old:arr,start:p,last:p,list:arr,stroke:null,limit:Math.min(MAX_STROKE_POINTS,room)};
    if(kinds.has(active)){
      const sample={type:active,color:color.value.toLowerCase(),width:Number(width.value),points:active==='pen'?[p]:[p,p]};
      pen.stroke=sample;preview.replaceChildren(node(sample));
    }
    if(active==='select'){
      selected=at(arr,p);pen.index=selected;drawSelection(arr);
      if(selected>=0)pen.box=bounds([arr[selected]]);
    }
    if(active==='erase')eraseAt(p);
    try{wrap.setPointerCapture(e.pointerId);}catch(_){}
  }
  function eraseAt(p){
    const prev=pen.last,tap=p===pen.start;
    if(!tap&&prev[0]===p[0]&&prev[1]===p[1])return;
    pen.last=p;
    // A tap erases only the topmost stroke. A swipe also hits thin strokes
    // crossed between two input events, even at low touch sampling rates.
    for(let i=pen.list.length-1;i>=0;i--){
      if(!near(pen.list[i],prev,p))continue;
      if(pen.list===pen.old)pen.list=pen.old.slice();
      pen.list.splice(i,1);existing.children[i].remove();
      if(tap)break;
    }
  }
  function drag(e){
    if(!pen||e.pointerId!==pen.id)return;
    take(e);const p=point(e);
    if(pen.mode==='erase'){eraseAt(p);return;}
    if(pen.mode==='select'){
      if(pen.index<0)return;
      // Clamp one translation, not each point: crossing an edge must not
      // flatten the drawing. Preview on the existing SVG; copy only on commit.
      const {x,y,r,b}=pen.box,w=pen.old[pen.index].width;
      pen.dx=Math.max(-x-w,Math.min(MAX_COORD-r+w,p[0]-pen.start[0]));
      pen.dy=Math.max(-y-w,Math.min(MAX_COORD-b+w,p[1]-pen.start[1]));
      const move='translate('+pen.dx+' '+pen.dy+')';
      existing.children[pen.index].setAttribute('transform',move);
      highlight.setAttribute('transform',move);return;
    }
    if(pen.mode==='pen'){
      const last=pen.stroke.points.at(-1);
      if(pen.stroke.points.length>=pen.limit){status.textContent=L('limit');return;}
      if(Math.hypot(p[0]-last[0],p[1]-last[1])<Math.max(1,1.5/zoom))return;
      pen.stroke.points.push(p);
    }else pen.stroke.points[1]=p;
    preview.replaceChildren(node(pen.stroke));
  }
  function end(e,abort){
    if(!pen||(e&&e.pointerId!==pen.id))return;
    if(e){if(!abort)drag(e);else take(e);}
    const last=pen;pen=null;
    try{if(wrap.hasPointerCapture(last.id))wrap.releasePointerCapture(last.id);}catch(_){}
    preview.replaceChildren();
    if(last.mode==='select'&&last.index>=0){
      existing.children[last.index]?.removeAttribute('transform');highlight.removeAttribute('transform');
      if(!abort&&(last.dx||last.dy)){
        const s=last.old[last.index];
        last.list=last.old.slice();
        last.list[last.index]={...s,points:s.points.map(([x,y])=>[x+last.dx,y+last.dy])};
      }
    }
    if(abort){if(last.mode==='erase'&&last.list!==last.old)render();return;}
    if(last.stroke)last.list=[...last.old,last.stroke];
    record(last.old,last.list,last.index);
  }
  function cancelGesture(){if(pen)end(null,true);}
  // The wrap's pinch recognizer runs first and takes over multi-touch input.
  wrap.addEventListener('pointerdown',start,{capture:true,passive:false});
  document.addEventListener('pointermove',drag,{capture:true,passive:false});
  document.addEventListener('pointerup',e=>end(e,false),{capture:true,passive:false});
  document.addEventListener('pointercancel',e=>end(e,true),{capture:true,passive:false});
  wrap.addEventListener('lostpointercapture',e=>{if(e.target===wrap)end(e,true);});
  window.addEventListener('blur',cancelGesture);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelGesture();});
  linkBtn.addEventListener('click',()=>{if(linkMode&&active!=='hand')setMode('hand');});
  document.addEventListener('dblclick',e=>{if(!ignore(e))take(e);},true);
  function dismiss(){
    if(!activeBoard||focusNote||document.querySelector('dialog[open],#themePanel.show,#cpick.show'))return false;
    if(active!=='hand'){setMode('hand');return true;}
    if(expanded){expanded=false;sync();return true;}return false;
  }
  window.fnsWin.onBack(dismiss);
  document.addEventListener('keydown',e=>{
    if(!activeBoard||focusNote||e.isComposing||e.target.closest?.('input,textarea,select,[contenteditable=true],dialog[open]')||
       document.querySelector('dialog[open],#themePanel.show,#cpick.show'))return;
    if(e.key==='Escape'){if(dismiss()){e.preventDefault();e.stopImmediatePropagation();}return;}
    if(!expanded)return;
    if((e.ctrlKey||e.metaKey)&&!e.altKey&&e.key.toLowerCase()==='z'){
      e.preventDefault();e.shiftKey?redo():undo();return;
    }
    if(e.ctrlKey||e.metaKey||e.altKey)return;
    if((e.key==='Delete'||e.key==='Backspace')&&active==='select'&&selected>=0){
      e.preventDefault();cancelGesture();const arr=strokes();record(arr,arr.filter((_,i)=>i!==selected));return;
    }
    const key={KeyV:'select',KeyH:'hand',KeyP:'pen',KeyL:'line',KeyR:'rect',KeyO:'ellipse',KeyE:'erase'}[e.code];
    if(key){e.preventDefault();setMode(key);}
  },true);
  new MutationObserver(updateBoard).observe(document.body,{attributes:true,attributeFilter:['class']});
  new MutationObserver(updateBoard).observe(board,{attributes:true,attributeFilter:['style'],childList:true});
  new MutationObserver(updateBoard).observe(logo,{characterData:true,childList:true,subtree:true});
  new MutationObserver(labelTools).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  window.fnsSketch=Object.freeze({clean,bounds,current:()=>target()?.sketch||[],boardChanged:updateBoard,cancelGesture});
  sync();
})();

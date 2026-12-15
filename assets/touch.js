/* Mobile interaction only. Mouse, wheel, toolbar structure, and the original
   drawing code still work as before on a desktop. No remote resource loads. */
(() => {
  const platform=window.fnsWin.platform;
  document.body.dataset.fnsPlatform=platform;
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
    if(linkMode){linkBtn.click();return true;}
    if(hubLinkMode){hubLinkBtn.click();return true;}
    if(state.id){goHome();return true;}
    return false;
  });
  for(const id of ['onTopToggle','blurToggle','appOp']){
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
    if(!isTouch(e))return;
    points.set(e.pointerId,position(e));
    if(points.size===1&&!multi){
      const editor=e.target.closest('.note .editor');
      tap=editor&&!linkMode&&!editor.closest('.markmode')?{id:e.pointerId,x:e.clientX,y:e.clientY,editor}:null;
      dragged=false;
      return;
    }
    tap=null;
    multi=true;
    if(drag){markDirty();save();}
    drag=null;panDrag=null;
    const {x,y,dist}=geometry();
    pinch={dist,zoom,x:(x-panX)/zoom,y:(y-panY)/zoom};
    for(const id of points.keys())try{wrap.setPointerCapture(id);}catch(_){}
    stop(e);
  },{capture:true,passive:false});

  window.addEventListener('pointermove',e=>{
    if(!points.has(e.pointerId))return;
    points.set(e.pointerId,position(e));
    if(tap&&Math.hypot(tap.x-e.clientX,tap.y-e.clientY)>9){tap=null;dragged=true;}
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
      if(!points.size){multi=false;lastPinchEnd=performance.now();wrap.style.cursor='';fitBoard();}
      stop(e);
      return;
    }
    const selected=tap;
    tap=null;
    if(e.type==='pointerup'&&selected&&!dragged&&!focusNote&&
      Math.hypot(selected.x-e.clientX,selected.y-e.clientY)<=9){
      const note=get(selected.editor.closest('.note')?.dataset.id);
      if(note)openNoteFocus(note,true);
    }
  }
  window.addEventListener('pointerup',release,{capture:true,passive:false});
  window.addEventListener('pointercancel',release,{capture:true,passive:false});
  wrap.addEventListener('dblclick',e=>{
    if(performance.now()-lastPinchEnd<350)stop(e);
  },{capture:true,passive:false});

  let heldPin=null;
  wrap.addEventListener('pointerdown',e=>{
    if(!isTouch(e)||heldPin||multi||linkMode)return;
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
  window.addEventListener('pointerup',releasePin,true);
  window.addEventListener('pointercancel',releasePin,true);
  window.addEventListener('pointermove',e=>{
    if(heldPin?.id===e.pointerId&&Math.hypot(e.clientX-heldPin.x,e.clientY-heldPin.y)>8)releasePin(e);
  },true);
})();

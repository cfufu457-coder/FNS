/* FNS canvas WebView adapter. Rust owns durable geometry, module state, and pixels. */
window.FnsCanvasModules=(()=>{
  'use strict';
  const ns='http://www.w3.org/2000/svg',PNG='data:image/png;base64,';
  const HEADER=30,BAND=7,MAX_POINTS=4096;
  const labels={
    ru:{add:'Добавить',raster:'Рисование',openApp:'Открыть',returnApp:'Вернуться к доске',close:'Удалить с доски',removeAsk:'Удалить «{name}» с доски?',removeInfo:'Данные этого экземпляра на доске и его связи будут удалены. Другие заметки, модули и файлы на компьютере останутся.',cancel:'Отмена',minimize:'Свернуть',expand:'Развернуть',maximize:'На весь холст',restore:'Вернуть размер',
      layers:'Слои',layer:'Слой',export:'Передать PNG',deselect:'Снять выделение',invert:'Инвертировать выделение',cut:'Вырезать выделение',
      up:'Поднять слой',down:'Опустить слой',remove:'Удалить слой',blend:'Смешивание',normal:'Обычный',multiply:'Умножение',screen:'Экран',addLayer:'Добавить слой',hide:'Скрыть',show:'Показать',smaller:'Толщина, px',opacity:'Непрозрачность',hardness:'Жёсткость',
      color:'Цвет',brush:'Кисть',eraser:'Ластик',undo:'Отменить',redo:'Повторить',waiting:'Подготовка холста…',unknown:'Модуль недоступен в этой версии',
      attach:'Выбери вход модуля или заметку, куда передать изображение.',unlink:'Разорвать связь правым кликом',failed:'Не удалось выполнить действие модуля.'},
    en:{add:'Add',raster:'Raster editor',openApp:'Open',returnApp:'Back to board',close:'Remove from board',removeAsk:'Remove “{name}” from the board?',removeInfo:'This instance’s board data and connections will be removed. Other notes, modules and files on your computer will be kept.',cancel:'Cancel',minimize:'Minimize',expand:'Expand',maximize:'Fill board viewport',restore:'Restore size',
      layers:'Layers',layer:'Layer',export:'Send PNG',deselect:'Deselect',invert:'Invert selection',cut:'Cut selection',
      up:'Raise layer',down:'Lower layer',remove:'Remove layer',blend:'Blend mode',normal:'Normal',multiply:'Multiply',screen:'Screen',addLayer:'Add layer',hide:'Hide',show:'Show',smaller:'Diameter, px',opacity:'Opacity',hardness:'Hardness',
      color:'Color',brush:'Brush',eraser:'Eraser',undo:'Undo',redo:'Redo',waiting:'Preparing canvas…',unknown:'Module unavailable in this version',
      attach:'Choose a module input or a note to receive the image.',unlink:'Right-click to unlink',failed:'Module action failed.'}
  };
  const path={
    raster:'M3 4h18v16H3zm0 13 5-5 3 3 3-4 6 6m-4-9h.01',
    down:'M5 12h14',max:'M5 5h14v14H5z',restore:'M4 8h12v12H4zm4-3h12v11h-2',close:'m6 6 12 12M6 18 18 6',trash:'M3 6h18M9 6V3h6v3m-10 0 1 15h12l1-15M10 10v7m4-7v7',
    brush:'M8.6 14.4c2.7-4.8 7.9-10 12.7-12-2 5-7.2 10.8-11.2 13.3M8.6 14.4c-5-1.6-4.1 4.9-6.4 6.1 4.7.8 9-1.3 7.9-4.8Z',
    erase:'M3 15 14 4l7 7-9 9H8zm4-4 8 8m-1 1h7',layers:'m3 8 9-5 9 5-9 5zm0 4 9 5 9-5m-18 4 9 5 9-5',
    add:'M12 5v14M5 12h14',undo:'M8 5 3 10l5 5m-5-5h10a6 6 0 0 1 6 6v3',
    redo:'m16 5 5 5-5 5m5-5H11a6 6 0 0 0-6 6v3',
    eye:'M2 12s4-6 10-6 10 6 10 6-4 6-10 6-10-6-10-6Zm10-2.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5Z',
    hidden:'M3 3l18 18m-2-4c-1.6 1-4 2-7 2-6 0-10-7-10-7s1.5-2.5 4-4m3-2c1-.6 2-.8 3-.8 6 0 10 6.8 10 6.8s-.7 1.1-1.6 2.2'
  };
  const make=(tag,cls)=>{const n=document.createElement(tag);if(cls)n.className=cls;return n;};
  const svg=(tag,props={})=>{const n=document.createElementNS(ns,tag);for(const [k,v] of Object.entries(props))n.setAttribute(k,v);return n;};
  const icon=k=>{const n=svg('svg',{viewBox:'0 0 24 24','aria-hidden':'true',focusable:'false'});n.append(svg('path',{d:path[k]}));return n;};
  const button=(klass,k,fn)=>{const b=make('button',klass);b.type='button';if(k)b.append(icon(k));b.addEventListener('click',fn);return b;};
  const title=(b,v)=>{b.title=v;b.setAttribute('aria-label',v);};
  const text=(n,v)=>{if(n.textContent!==v)n.textContent=v;};
  const clamp=(v,l,h)=>Math.max(l,Math.min(h,v));
  const xy=(p)=>Array.isArray(p)?{x:p[0],y:p[1]}:p;
  const finite=p=>p&&Number.isFinite(p.x)&&Number.isFinite(p.y);
  const ownPng=value=>typeof value==='string'&&value.startsWith(PNG)&&value.length<=22*1024*1024;
  const rgb=color=>Array.isArray(color)?'#'+color.slice(0,3).map(v=>clamp(v|0,0,255).toString(16).padStart(2,'0')).join(''):'#202030';
  function mount({wrap,board,toBoard,getBoardId,getCamera,invoke,getExternalOwner,onError=()=>{},onCommit=()=>{},getLang,getNoteTargets=()=>[],isEnabled=()=>true,onLayout=()=>{}}){
    if(!wrap||!board||typeof invoke!=='function')throw Error('Missing canvas adapter host');
    const plane=make('div','fns-canvas-plane'),links=svg('svg',{class:'fns-canvas-links','aria-hidden':'true'});
    const debug=make('div','fns-canvas-debug'),outer=make('div','fns-canvas-debug-bounds'),bodyRect=make('div','fns-canvas-debug-body'),debugCaption=make('div','fns-canvas-debug-caption');
    debug.hidden=true;debug.append(outer,bodyRect,debugCaption);plane.append(links,debug);wrap.append(plane);
    const menu=make('div','fns-canvas-popup fns-canvas-add-menu');menu.hidden=true;menu.setAttribute('role','group');document.body.append(menu);
    const live=make('span','fns-canvas-live');live.setAttribute('role','status');plane.append(live);
    const records=new Map(),assets=new Map();let snapshots=[],moduleLinks=[],kinds=[],noteTargets=[],activeBoard=null,selected=null,linkFrom=null,debugOn=false,debugPoint={x:0,y:0};
    let owner=null,preview=null,epoch=0,tail=Promise.resolve(),zIndex=7,menuAnchor=null;
    let debugTimer=0,debugKey='',debugNative=null,editing=null;
    const dialog=document.createElement('dialog');
    dialog.className='fns-canvas-module fns-app-dialog';
    const dialogBar=make('header','fns-app-dialog-bar'),dialogName=make('strong');
    const dismiss=button(null,'close',()=>requestCloseApp());dismiss.dataset.appDismiss='';
    dialogBar.append(icon('raster'),dialogName,dismiss);dialog.append(dialogBar);wrap.append(dialog);
    // Removal targets one instance, never the installed module. The dialog's
    // target is invalidated on board changes and if that record disappears.
    let removeTarget=null;
    const removal=make('dialog','fns-module-removal'),removeHeading=make('strong'),removeBody=make('p');
    const removeButtons=make('div'),keep=button(null,null,()=>dismissRemoval()),erase=button(null,null,()=>{
      const target=removeTarget;dismissRemoval();
      if(target?.epoch===epoch&&records.get(target.r.snap.id)===target.r)moduleAction(target.r,'close');
    });
    removeButtons.append(keep,erase);erase.dataset.confirmRemove='';removal.append(removeHeading,removeBody,removeButtons);
    document.body.append(removal);
    removal.addEventListener('cancel',e=>{e.preventDefault();dismissRemoval();});
    function dismissRemoval(){removeTarget=null;if(removal.open)removal.close();}
    function askRemove(r){
      if(!r||records.get(r.snap.id)!==r||owner||editing||r.pending||getExternalOwner?.()||removal.open)return;
      const words=w();closeMenus();pick(r);
      removeTarget={epoch,r};const caption=words.removeAsk.replace('{name}',()=>r.name.textContent);
      text(removeHeading,caption);removal.setAttribute('aria-label',caption);
      text(removeBody,words.removeInfo);text(keep,words.cancel);text(erase,words.close);
      try{removal.showModal();keep.focus({preventScroll:true});}catch(error){dismissRemoval();onError(error);}
    }
    const lang=()=>String(getLang?.()||document.documentElement.lang||'ru').toLowerCase().startsWith('en')?'en':'ru';
    const w=()=>labels[lang()];
    const cam=()=>{const c=getCamera?.();return c&&finite(c.pan)&&c.zoom>0?c:{pan:{x:0,y:0},zoom:1};};
    const viewport=()=>({pos:{x:0,y:0},size:{x:wrap.clientWidth,y:wrap.clientHeight}});
    const screen=e=>{const b=wrap.getBoundingClientRect();return {x:e.clientX-b.left-wrap.clientLeft,y:e.clientY-b.top-wrap.clientTop};};
    const world=e=>{
      if(typeof toBoard==='function'){
        try{const p=xy(toBoard.length===1?toBoard(e):toBoard(e.clientX,e.clientY));if(finite(p))return p;}catch{}
      }
      const c=cam(),p=screen(e);return {x:(p.x-c.pan.x)/c.zoom,y:(p.y-c.pan.y)/c.zoom};
    };
    const screenBox=(s,c=cam(),v=viewport())=>s.mode==='Maximized'?v:{pos:{x:s.pos.x*c.zoom+c.pan.x,y:s.pos.y*c.zoom+c.pan.y},size:{x:s.size.x*c.zoom,y:s.mode==='Minimized'?HEADER:s.size.y*c.zoom}};
    const cardBox=(r,s,c,v)=>r.app?screenBox({...s,mode:'Normal',size:{x:Math.min(280,s.size.x),y:Math.min(215,s.size.y)}},c,v):screenBox(s,c,v);
    function assetUrl(id){
      if(typeof id!=='string'||!activeBoard)return null;
      if(/^(?:png_|fls_)[a-f0-9]{64}$/.test(id))return './canvas-assets/'+encodeURIComponent(activeBoard)+'/'+id;
      return assets.get(id)??null;
    }
    // Internal controls use CSS pixels, not world units. Below their minimum
    // useful footprint keep the window as a board marker rather than let its
    // fixed-size controls escape the scaled frame.
    const compact=(mode,{size})=>mode!=='Maximized'&&(size.x<120||(mode!=='Minimized'&&size.y<80));
    function box(element,r){
      element.style.left=r.pos.x+'px';element.style.top=r.pos.y+'px';element.style.width=Math.max(0,r.size.x)+'px';element.style.height=Math.max(0,r.size.y)+'px';
    }
    function render(payload){
      if(!payload||!Array.isArray(payload.modules))return false;
      if(payload.boardId!=null&&String(payload.boardId)!==activeBoard)return false;
      snapshots=payload.modules.filter(s=>s&&typeof s.id==='string'&&finite(s.pos)&&finite(s.size));
      if(Array.isArray(payload.moduleLinks))moduleLinks=payload.moduleLinks;
      if(Array.isArray(payload.kinds))kinds=payload.kinds;
      if(payload.assets&&typeof payload.assets==='object')for(const [key,value] of Object.entries(payload.assets))if(ownPng(value))assets.set(key,value);
      if(Array.isArray(payload.assetIds)){const keep=new Set(payload.assetIds);for(const key of assets.keys())if(!keep.has(key))assets.delete(key);}
      const viewMap=new Map((payload.views||[]).map(v=>[v.id,v])),seen=new Set();
      for(const s of snapshots){
        seen.add(s.id);
        if(!isEnabled(s.kind)){
          const r=records.get(s.id);if(r)detach(r);continue;
        }
        let r;
        try{
          const info=viewMap.get(s.id);
          r=records.get(s.id)||create(s,info);r.snap=s;r.descriptor=info??r.descriptor;sync(r);
        }catch(error){if(r)detach(r);onError(error);}
      }
      for(const [id,r] of records)if(!seen.has(id))detach(r);
      if(selected&&!records.has(selected))selected=null;
      layout();return true;
    }
    function queue(data,{persist=false,accept=true,report=true,finish=null}={}){
      const token=epoch, req={boardId:activeBoard,...data};
      if(!req.boardId)return Promise.resolve(null);
      const job=tail.catch(()=>{}).then(async()=>{
        const unwrapped=await invoke('canvas',req);
        const result=typeof unwrapped==='string'?JSON.parse(unwrapped):unwrapped;
        if(!result||result.error)throw Error(result?.error||w().failed);
        if(token===epoch&&req.boardId===activeBoard&&accept)render(result);
        if(persist)try{await onCommit({...result,boardId:result.boardId??req.boardId});}catch(e){onError(e);}
        return result;
      }).catch(e=>{if(report&&token===epoch)onError(e);return null;}).finally(()=>finish?.());
      tail=job;return job;
    }
    function refresh(snapshot={}){
      const next=getBoardId?.()??snapshot.boardId??null;
      closeApp(false);cancel();epoch++;activeBoard=next==null?null:String(next);selected=null;linkFrom=null;preview=null;
      snapshots=[];moduleLinks=[];assets.clear();noteTargets=snapshot.noteTargets||getNoteTargets()||[];
      for(const r of records.values())r.el.remove();records.clear();links.replaceChildren();layout();
      if(!activeBoard)return Promise.resolve(null);
      return queue({op:'open',modules:Array.isArray(snapshot.modules)?snapshot.modules:[],
        moduleLinks:Array.isArray(snapshot.moduleLinks)?snapshot.moduleLinks:[],
        assets:snapshot.assets||snapshot.moduleAssets||{},noteTargets},{persist:true});
    }
    function pick(r,focus=false){
      if(!r)return;selected=r.snap.id;r.el.style.zIndex=String(++zIndex);
      for(const item of records.values())item.el.dataset.selected=String(item===r);
      if(focus)r.el.focus({preventScroll:true});layoutDebug();
    }
    function moduleAction(r,action){
      if(owner||r.pending)return;
      pick(r);commandLock(r,()=>queue({op:'action',id:r.snap.id,action},{persist:true}));
    }
    function commandLock(r,fn){
      if(r.pending||owner)return; r.pending=true;syncTools(r);
      void fn().finally(()=>{r.pending=false;syncTools(r);});
    }
    function command(r,name,data={},persist=true){
      commandLock(r,()=>queue({op:'command',id:r.snap.id,name,data},{persist}));
    }
    function projectFile(r,operation,format){
      if(editing!==r||owner||r.pending||!['open','save'].includes(operation)||format!=='ora')return Promise.resolve(false);
      const token=epoch, req={boardId:activeBoard,id:r.snap.id,operation,format};
      r.pending=true;syncTools(r);
      const job=tail.catch(()=>{}).then(async()=>{
        if(token!==epoch||editing!==r)return false;
        const result=await invoke('canvasProject',req);
        if(result===false)return false;
        if(operation==='save'){
          if(result!==true)throw Error(w().failed);
          return true;
        }
        if(!result?.committed||result.boardId!==req.boardId)throw Error(w().failed);
        if(token===epoch&&activeBoard===req.boardId)render(result);
        await onCommit(result);
        return true;
      }).finally(()=>{r.pending=false;syncTools(r);});
      tail=job;return job;
    }
    function create(s,info){
      const el=make('section','fns-canvas-module');el.dataset.moduleId=s.id;el.dataset.moduleKind=s.kind;el.tabIndex=-1;
      const titlebar=make('div','fns-canvas-titlebar');titlebar.dataset.part='titlebar';
      const name=make('strong'),chrome=make('div','fns-canvas-frame-actions'),body=make('div','fns-canvas-body');
      const app=info?.presentation==='overlay'&&window.FnsBuiltinViews?.has(s.kind);
      const r={el,titlebar,name,chrome,body,app,snap:s,descriptor:null,paint:null,pending:false,layersOpen:false,ports:new Map(),signature:null};
      titlebar.append(icon('raster'),name,chrome);
      for(const [act,k] of (app?[['close','trash']]:[['minimize','down'],['maximize','max'],['close','trash']])){
        const b=button(null,k,()=>act==='close'?askRemove(r):moduleAction(r,act));b.dataset.action=act;chrome.append(b);
      }
      const ports=make('div','fns-canvas-ports'),inlet=make('div'),outlet=make('div');ports.append(inlet,outlet);ports.hidden=true;
      r.portsPanel=ports;r.inlet=inlet;r.outlet=outlet;
      el.append(titlebar,body,ports);el.style.zIndex=String(++zIndex);
      for(const side of ['n','ne','e','se','s','sw','w','nw']){const edge=make('div','fns-canvas-resizer');edge.dataset.edge=side;edge.setAttribute('aria-hidden','true');el.append(edge);}
      const unknown=make('p','fns-canvas-module-status');body.append(unknown);r.unknown=unknown;
      if(app){
        el.dataset.appCard='';
        const thumb=button('fns-app-thumbnail',null,()=>openApp(r)),img=make('img','fns-app-preview');
        const fallback=make('span','fns-app-thumbnail-fallback'),copy=make('span','fns-app-thumbnail-copy');
        fallback.setAttribute('aria-hidden','true');fallback.append(icon('raster'),copy);
        img.alt='';img.draggable=false;img.decoding='async';img.hidden=true;thumb.append(img,fallback);
        img.addEventListener('load',()=>{if(img.getAttribute('src')===r.thumbSrc){img.hidden=false;fallback.hidden=true;}});
        img.addEventListener('error',()=>{img.hidden=true;fallback.hidden=false;});
        r.thumbnail=thumb;r.thumbnailImage=img;r.thumbnailFallback=fallback;r.thumbnailCopy=copy;el.insertBefore(thumb,body);
        thumb.setAttribute('aria-haspopup','dialog');
      }else{
        titlebar.addEventListener('dblclick',e=>{if(!e.target.closest('button'))moduleAction(r,'maximize');});
        el.addEventListener('dblclick',e=>{if(el.dataset.compact==='true'){e.stopPropagation();moduleAction(r,'maximize');}});
      }
      el.addEventListener('keydown',e=>editShortcut(e,r));
      records.set(s.id,r);plane.append(el);return r;
    }
    function editShortcut(e,r){
      if(!r||(r.app&&editing!==r)||e.defaultPrevented||e.isComposing||e.target.closest?.('input,select,textarea,[contenteditable=true]'))return;
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'&&(r.paint||r.embedded)){
        e.preventDefault();e.stopPropagation();const k=e.shiftKey?'redo':'undo';
        if(r.embedded||(e.shiftKey?r.props?.can_redo:r.props?.can_undo))command(r,k);
      }
    }
    function embed(r){
      if(!r.embedded){
        r.unknown.remove();
        r.embedded=window.FnsBuiltinViews.get(r.snap.kind)(r.body,{
          command:(name,data)=>command(r,name,data),asset:assetUrl,language:lang,
          projectFile:(operation,format)=>projectFile(r,operation,format)
        });
      }
      r.embedded.sync(r.props,r.pending);
    }
    function openApp(r){
      if(!r?.app||!r.el.isConnected||editing||owner||getExternalOwner?.()||!r.props)return;
      cancel();pick(r);editing=r;
      r.thumbnail.setAttribute('aria-expanded','true');
      text(dialogName,r.name.textContent);dialog.setAttribute('aria-label',r.name.textContent);title(dismiss,w().returnApp);
      r.body.hidden=false;dialog.append(r.body);
      try{embed(r);dialog.showModal();dismiss.focus({preventScroll:true});}
      catch(error){closeApp();onError(error);}
    }
    function closeApp(restoreFocus=true){
      const r=editing;if(!r)return;
      r.closing=false;dismiss.disabled=false;
      if(owner?.record===r)dropOwner(false);
      editing=null;r.body.hidden=true;r.body.replaceChildren();r.embedded=null;r.el.insertBefore(r.body,r.portsPanel);
      r.thumbnail.setAttribute('aria-expanded','false');
      if(dialog.open)dialog.close();
      if(restoreFocus&&r.thumbnail.isConnected)r.thumbnail.focus({preventScroll:true});
    }
    function requestCloseApp(){
      const r=editing;if(!r||r.closing)return;
      if(!r.pending){closeApp();return;}
      // Do not expose board navigation while a completed edit is still in the
      // native queue. A follow-up open must not hydrate an older snapshot.
      r.closing=true;dismiss.disabled=true;
      void tail.catch(()=>{}).then(()=>{if(editing===r)closeApp();});
    }
    function detach(r){
      if(removeTarget?.r===r)dismissRemoval();
      if(linkFrom?.module_id===r.snap.id){
        linkFrom=null;plane.dataset.linking='false';text(live,'');
      }
      if(editing===r)closeApp(false);
      if(owner?.record===r)dropOwner(false);
      r.el.remove();records.delete(r.snap.id);
    }
    dialog.addEventListener('keydown',e=>editShortcut(e,editing));
    for(const evt of ['pointerdown','wheel'])dialog.addEventListener(evt,e=>e.stopPropagation());
    dialog.addEventListener('cancel',e=>{e.preventDefault();if(owner)cancel();else requestCloseApp();});
    dialog.addEventListener('close',()=>{if(!dialog.open&&editing)closeApp();});
    function sync(r){
      const s=r.snap,info=r.descriptor||{},props=info.view?.props||{},words=w(),mode=s.mode||'Normal';
      r.el.dataset.mode=mode;r.el.dataset.selected=String(s.id===selected);r.body.hidden=r.app?editing!==r:mode==='Minimized';
      const label=s.kind==='raster_editor'?(info.title&&info.title!=='Raster editor'?info.title:words.raster):(info.title||s.kind);
      text(r.name,label);r.el.setAttribute('aria-label',label);
      for(const b of r.chrome.children){
        const a=b.dataset.action;title(b,a==='close'?words.close:a==='minimize'?(mode==='Minimized'?words.expand:words.minimize):mode==='Maximized'?words.restore:words.maximize);
        b.disabled=r.pending;
      }
      syncPorts(r,Array.isArray(info.ports)?info.ports:[]);
      if(r.app){
        title(r.thumbnail,words.openApp+': '+label);
        r.thumbnail.setAttribute('aria-expanded',String(editing===r));
        r.props=info.view?.component===s.kind?props:r.props;
        const caption=props.preview_text;
        text(r.thumbnailCopy,typeof caption==='string'?caption.slice(0,240):'');
        const src=assetUrl(props.preview_asset_id??s.state?.preview_asset_id);
        if(src!==r.thumbSrc){
          r.thumbSrc=src;
          if(src)r.thumbnailImage.src=src;else {r.thumbnailImage.removeAttribute('src');r.thumbnailImage.hidden=true;r.thumbnailFallback.hidden=false;}
        }
        if(editing===r&&r.props)embed(r);
      }else if(info.view?.component==='raster_editor'){
        if(!r.paint)mountPaint(r);
        r.props=props;syncTools(r);syncImage(r);if(!owner||owner.record!==r)paintCanonical(r);
      }else if(info.view?.component===s.kind && window.FnsBuiltinViews?.has(s.kind)){
        r.props=props;embed(r);
      }else if(!r.paint && !r.embedded){text(r.unknown,info.view?words.unknown:words.waiting);}
    }
    function syncPorts(r,ports){
      r.portsPanel.hidden=!ports.length||(!r.app&&r.snap.mode==='Minimized');
      const signature=JSON.stringify(ports);
      if(signature!==r.signature){
        r.signature=signature;r.inlet.replaceChildren();r.outlet.replaceChildren();r.ports.clear();
        for(const p of ports){
          if(!p||typeof p.key!=='string')continue;
          const out=p.direction==='Output',mark=make('i','fns-canvas-port-marker'),label=make('span');
          const b=button(null,null,()=>portClick(r,p));b.dataset.portKey=p.key;b.dataset.portDirection=out?'output':'input';
          text(label,p.label||p.key);out?b.append(label,mark):b.append(mark,label);
          title(b,(p.label||p.key)+(p.payload?' · '+p.payload:''));r.ports.set(p.key,b);(out?r.outlet:r.inlet).append(b);
        }
      }
      for(const b of r.outlet.children)b.setAttribute('aria-pressed',String(linkFrom?.module_id===r.snap.id&&linkFrom?.port_key===b.dataset.portKey));
    }
    function portClick(r,p){
      if(owner||r.pending)return;
      if(p.direction==='Output'){
        const endpoint={module_id:r.snap.id,port_key:p.key};
        linkFrom=linkFrom?.module_id===r.snap.id&&linkFrom?.port_key===p.key?null:endpoint;
        text(live,linkFrom?w().attach:'');plane.dataset.linking=String(!!linkFrom);
        for(const item of records.values())syncPorts(item,item.descriptor?.ports||[]);return;
      }
      if(linkFrom)connect({module_id:r.snap.id,port_key:p.key});
    }
    function connect(to){
      if(!linkFrom||to.module_id===linkFrom.module_id)return;
      const from=linkFrom;linkFrom=null;plane.dataset.linking='false';text(live,'');
      for(const item of records.values())syncPorts(item,item.descriptor?.ports||[]);
      const same=moduleLinks.some(l=>l.from?.module_id===from.module_id&&l.from?.port_key===from.port_key&&l.to?.module_id===to.module_id&&l.to?.port_key===to.port_key);
      void queue({op:same?'unlink':'link',from,to},{persist:true});
    }
    function linkGeometry(){
      links.replaceChildren();
      const wr=wrap.getBoundingClientRect();
      function endpoint(e,output){
        const r=records.get(e?.module_id),item=r?.ports.get(e?.port_key);
        const note=board.querySelector('.note[data-id="'+CSS.escape(String(e?.module_id??''))+'"]');
        const node=r?.el.dataset.compact==='true'?r.el:item&&!r.portsPanel.hidden?item:r?.titlebar||note;if(!node)return null;
        const b=node.getBoundingClientRect();return {x:(output?b.right:b.left)-wr.left,y:b.top+b.height/2-wr.top};
      }
      for(const l of moduleLinks){
        const a=endpoint(l.from,true),b=endpoint(l.to,false);if(!a||!b)continue;
        const bend=Math.max(22,Math.abs(a.x-b.x)*.45);
        const p=svg('path',{d:'M'+a.x+' '+a.y+'C'+(a.x+bend)+' '+a.y+' '+(b.x-bend)+' '+b.y+' '+b.x+' '+b.y});
        const label=svg('title');text(label,w().unlink);p.append(label);
        p.addEventListener('contextmenu',ev=>{ev.preventDefault();ev.stopPropagation();void queue({op:'unlink',from:l.from,to:l.to},{persist:true});});
        links.append(p);
      }
    }
    function mountPaint(r){
      const toolbar=make('div','fns-canvas-art-tools'),art=make('div','fns-canvas-art-frame'),surface=make('div','fns-canvas-art-surface'),canvas=make('canvas','fns-canvas-raster');
      const pane=make('aside','fns-canvas-layer-pane'),head=make('header','fns-canvas-layer-head'),layerTitle=make('strong'),list=make('div','fns-canvas-layer-list');
      const add=button(null,'add',()=>command(r,'layer_add'));add.dataset.action='layer_add';head.append(layerTitle,add);pane.append(head,list);surface.append(canvas);art.append(surface,pane);r.body.replaceChildren(toolbar,art);
      const settings=make('div','fns-canvas-layer-settings'),layerActions=make('div','fns-canvas-layer-actions');
      for(const [key,glyph,tag] of [['up',null,'↑'],['down',null,'↓'],['remove','close']]){
        const b=button(null,glyph,()=>{const s=r.props,items=s.layers||[],i=items.findIndex(l=>l.id===s.active_layer);if(i<0)return;
          if(key==='remove')command(r,'layer_remove',{id:s.active_layer});else command(r,'layer_move',{id:s.active_layer,to:i+(key==='up'?1:-1)});});
        if(tag)text(b,tag);b.dataset.layerAction=key;layerActions.append(b);
      }
      const opacity=make('input'),blend=make('select'),lp=make('label'),lb=make('label'),opacityText=make('span'),blendText=make('span');
      opacity.type='range';opacity.min='0';opacity.max='255';opacity.value='255';opacity.dataset.layerInput='opacity';blend.dataset.layerInput='blend';
      for(const v of ['normal','multiply','screen']){const o=make('option');o.value=v;blend.append(o);}
      opacity.addEventListener('change',()=>command(r,'layer_update',{id:r.props.active_layer,opacity:Number(opacity.value)}));
      blend.addEventListener('change',()=>command(r,'layer_update',{id:r.props.active_layer,blend:blend.value}));
      lp.append(opacityText,opacity);lb.append(blendText,blend);settings.append(layerActions,lp,lb);pane.append(settings);
      const status=make('p','fns-canvas-module-status fns-canvas-raster-message');status.hidden=true;r.body.append(status);
      r.paint={toolbar,canvas,pane,list,layerTitle,add,settings,layerActions,opacity,blend,opacityText,blendText,status,image:null,source:null,tool:'brush',tools:{},inputs:{},rect:null};
      pane.hidden=true;
      for(const [key,glyph,tag] of [['brush','brush'],['eraser','erase'],['rect',null,'▭'],['lasso',null,'⌁'],['move',null,'↔'],['deselect','close'],['invert',null,'◐'],['cut',null,'✂'],['export',null,'PNG'],['undo','undo'],['redo','redo'],['layers','layers']]){
        const b=button(null,glyph,()=>{
          if(owner||r.pending)return;
          if(key==='undo'||key==='redo'){command(r,key);return;}
          if(key==='export'||key==='deselect'||key==='invert'||key==='cut'){command(r,{export:'export_png',deselect:'selection_clear',invert:'selection_invert',cut:'selection_cut'}[key],{},!['deselect','invert'].includes(key));return;}
          if(key==='layers'){r.layersOpen=!r.layersOpen;syncTools(r);return;}
          r.paint.tool=key;
          if(key==='brush'||key==='eraser')command(r,'set_brush',{...brushSettings(r),erase:key==='eraser'});
          else syncTools(r);
        });
        if(tag)text(b,tag);b.dataset.tool=key;if(['export','deselect','invert','cut'].includes(key))b.dataset.action={export:'export_png',deselect:'selection_clear',invert:'selection_invert',cut:'selection_cut'}[key];r.paint.tools[key]=b;toolbar.append(b);
      }
      for(const [key,type,min,max,step] of [['color','color'],['diameter','number',.5,512,.5],['opacity','number',0,100,1],['hardness','number',0,100,1]]){
        const l=make('label'),input=make('input');input.type=type;if(type==='number'){input.min=min;input.max=max;input.step=step;input.inputMode='decimal';}
        input.dataset.brush=key;l.append(input);toolbar.append(l);r.paint.inputs[key]=input;
        input.addEventListener('change',()=>{if(input.checkValidity())command(r,'set_brush',brushSettings(r));else syncTools(r);});
      }
    }
    function brushSettings(r){
      const p=r.paint,i=p.inputs,old=r.props?.brush||{};
      const v=i.color.value.slice(1).match(/.{2}/g)?.map(c=>parseInt(c,16))||[56,22,107];
      return {color:[...v,old.color?.[3]??255],diameter:clamp(i.diameter.valueAsNumber||old.diameter||12,.5,512),
        opacity:clamp(Number.isFinite(i.opacity.valueAsNumber)?i.opacity.valueAsNumber:100,0,100)/100,hardness:clamp(Number.isFinite(i.hardness.valueAsNumber)?i.hardness.valueAsNumber:90,0,100)/100,erase:p.tool==='eraser'};
    }
    function syncTools(r){
      for(const b of r.chrome.children)b.disabled=r.pending;
      if(r.embedded){r.embedded.sync(r.props||{},r.pending);return;}
      if(!r.paint)return;
      const p=r.paint,s=r.props||{},b=s.brush||{},words=w();
      const names={...words,rect:lang()==='ru'?'Прямоугольное выделение':'Rectangle selection',lasso:lang()==='ru'?'Лассо':'Lasso',move:lang()==='ru'?'Двигать выделенное':'Move selection'};
      for(const [k,n] of Object.entries(p.tools)){
        title(n,names[k]);n.disabled=r.pending||(k==='undo'&&!s.can_undo)||(k==='redo'&&!s.can_redo)||(['move','deselect','invert','cut'].includes(k)&&!s.selection_active);
        if(['brush','eraser','rect','lasso','move','layers'].includes(k))n.setAttribute('aria-pressed',String(k==='layers'?r.layersOpen:k===p.tool));
      }
      for(const [k,v] of Object.entries({color:rgb(b.color),diameter:b.diameter??12,opacity:Math.round((b.opacity??1)*100),hardness:Math.round((b.hardness??.9)*100)})){
        const n=p.inputs[k];title(n,words[k==='diameter'?'smaller':k]);if(document.activeElement!==n)n.value=String(v);
        n.disabled=r.pending;
      }
      p.pane.hidden=!r.layersOpen;text(p.layerTitle,words.layers);title(p.add,words.addLayer);p.add.disabled=r.pending;
      text(p.status,s.message||'');p.status.hidden=!s.message;
      const layers=Array.isArray(s.layers)?s.layers:[],sig=JSON.stringify([layers,s.active_layer,lang()]);
      const index=layers.findIndex(l=>l.id===s.active_layer),layer=layers[index];
      p.settings.hidden=!layer;
      for(const btn of p.layerActions.children){const k=btn.dataset.layerAction;title(btn,words[k]);btn.disabled=r.pending||index<0||
        (k==='up'?index===layers.length-1:k==='down'?index===0:layers.length<=1);}
      text(p.opacityText,words.opacity);text(p.blendText,words.blend);title(p.opacity,words.opacity);title(p.blend,words.blend);
      if(document.activeElement!==p.opacity)p.opacity.value=String(layer?.opacity??255);
      for(const option of p.blend.options)text(option,words[option.value]);p.blend.value=layer?.blend??'normal';
      p.opacity.disabled=p.blend.disabled=r.pending;
      if(sig!==p.layerSignature){
        p.layerSignature=sig;
        p.list.replaceChildren(...layers.slice().reverse().map(l=>{
          const row=make('div','fns-canvas-layer-row');row.dataset.layerId=l.id;row.dataset.active=String(l.id===s.active_layer);row.dataset.visible=String(l.visible!==false);
          const toggle=button(null,l.visible===false?'hidden':'eye',()=>command(r,'layer_update',{id:l.id,visible:l.visible===false}));toggle.dataset.layerVisible='';title(toggle,(l.visible===false?words.show:words.hide)+' '+l.name);toggle.setAttribute('aria-pressed',String(l.visible!==false));
          const name=button('fns-canvas-layer-name',null,()=>command(r,'layer_select',{id:l.id}));text(name,l.name||words.layer);name.title=l.name||words.layer;
          name.setAttribute('aria-pressed',String(l.id===s.active_layer));row.append(toggle,name);return row;
        }));
      }
      for(const b of p.list.querySelectorAll('button'))b.disabled=r.pending;
    }
    function syncImage(r){
      const p=r.paint,s=r.props||{},c=p.canvas,w=s.width|0,h=s.height|0;
      if(w>0&&h>0&&w<=8192&&h<=8192&&w*h<=16800000&&(c.width!==w||c.height!==h)){c.width=w;c.height=h;p.image=null;p.source=null;}
      const source=ownPng(s.preview)?s.preview:typeof s.preview_png==='string'&&s.preview_png.length<=22*1024*1024?PNG+s.preview_png:assets.get(s.preview_asset_id);
      if(!source||source===PNG||p.source===source)return;
      p.source=source;
      const im=new Image();
      im.onload=()=>{if(p.source===source&&r.el.isConnected){p.image=im;if(owner?.record!==r||owner.kind!=='art')paintCanonical(r);}};
      im.onerror=()=>{if(p.source===source)p.source=null;};im.src=source;
    }
    function paintCanonical(r,showSelection=true){
      const p=r.paint;if(!p)return;
      const c=p.canvas,k=c.getContext('2d');k.setTransform(1,0,0,1,0,0);k.clearRect(0,0,c.width,c.height);
      if(p.image)k.drawImage(p.image,0,0,c.width,c.height);if(showSelection)drawSelection(r);
    }
    function artPoint(g,e,clip){
      const b=g.imageRect,raw={x:(e.clientX-b.x)/b.scale,y:(e.clientY-b.y)/b.scale},canvas=g.record.embedded?.canvas||g.record.paint.canvas;
      if(!clip&&(raw.x<0||raw.y<0||raw.x>=canvas.width||raw.y>=canvas.height))return null;
      return {x:clamp(raw.x,0,canvas.width-.001),y:clamp(raw.y,0,canvas.height-.001),
        pressure:e.pointerType==='pen'&&e.pressure>0?clamp(e.pressure,0,1):1};
    }
    function paintLocal(g,newPoint){
      if(g.record.embedded){g.record.embedded.preview(newPoint,g.points.at(-1));return;}
      const c=g.record.paint.canvas,k=c.getContext('2d'),old=g.points.at(-1),b=g.brush;
      if(g.tool==='brush'||g.tool==='eraser'){
        k.save();const p=g.record.paint,s=g.record.props||{},rows=s.selection_rows,shape=s.selection;
        if(s.selection_active){
          if(Array.isArray(rows)){
            if(p.clipRows!==rows){p.clipRows=rows;p.clipPath=new Path2D();for(const [y,x0,x1] of rows)p.clipPath.rect(x0,y,x1-x0,1);}
            k.clip(p.clipPath);
          }else if(shape){k.beginPath();k.rect(shape.x0,shape.y0,shape.x1-shape.x0,shape.y1-shape.y0);k.clip();}
        }
        // The native renderer erases only the selected layer. Its canonical
        // merged PNG cannot provide a truthful live erase preview of many layers.
        const compositedErase=g.tool==='eraser'&&(s.layers||[]).filter(l=>l.visible!==false).length>1;
        k.globalAlpha=compositedErase ? .34 : b.opacity;k.globalCompositeOperation=g.tool==='eraser'&&!compositedErase?'destination-out':'source-over';
        k.lineWidth=b.diameter*newPoint.pressure;k.lineCap='round';k.strokeStyle=k.fillStyle=compositedErase?'#e7d6fa':rgb(b.color);
        k.beginPath();if(old){k.moveTo(old.x,old.y);k.lineTo(newPoint.x,newPoint.y);k.stroke();}else{k.arc(newPoint.x,newPoint.y,k.lineWidth/2,0,Math.PI*2);k.fill();}k.restore();
      }else{
        paintCanonical(g.record,false);k.save();k.strokeStyle='#5e34cf';k.lineWidth=2;k.setLineDash([6,4]);const a=g.points[0]||newPoint;k.beginPath();
        if(g.tool==='rect')k.rect(a.x,a.y,newPoint.x-a.x,newPoint.y-a.y);
        else if(g.tool==='move'){k.moveTo(a.x,a.y);k.lineTo(newPoint.x,newPoint.y);}
        else{k.moveTo(a.x,a.y);for(const q of g.points)k.lineTo(q.x,q.y);k.lineTo(newPoint.x,newPoint.y);}
        k.stroke();k.restore();
      }
    }
    function drawSelection(r){
      const p=r.paint,s=r.props||{},shape=s.selection;
      if(!shape||!p)return;
      const k=p.canvas.getContext('2d');k.save();k.setLineDash([6,4]);k.strokeStyle='#713bdf';k.lineWidth=1.5;
      if(shape.x0!=null)k.strokeRect(shape.x0,shape.y0,shape.x1-shape.x0,shape.y1-shape.y0);k.restore();
    }
    function artPacket(g,phase,points,persist=false){
      return queue({op:'pointer',id:g.record.snap.id,pointerId:g.id,phase,space:'raster',points,camera:g.camera,viewport:g.viewport},{accept:phase==='up',persist});
    }
    function flushPaint(g){
      while(g.outbound.length>900){void artPacket(g,'move',g.outbound.splice(0,900));}
    }
    function collectPaint(g,e){
      const p=artPoint(g,e,true);if(!p)return;
      const prev=g.points.at(-1);if(prev&&Math.hypot(p.x-prev.x,p.y-prev.y)<.2)return;
      if(g.points.length>=MAX_POINTS&&!g.record.embedded&&g.tool!=='brush'&&g.tool!=='eraser')g.points=g.points.filter((_,i)=>!(i%2));
      paintLocal(g,p);
      if(g.record.embedded||g.tool==='brush'||g.tool==='eraser'){
        g.points=[p];g.outbound.push(p);flushPaint(g);
      }else g.points.push(p);
    }
    function framePacket(g,phase,point,persist=false){
      const p=g.packetOffset?{x:point.x+g.packetOffset.x,y:point.y+g.packetOffset.y}:point;
      return queue({op:'frame',id:g.record.snap.id,phase,pointerId:g.id,point:p,camera:g.camera,viewport:g.viewport},{accept:phase==='up'||phase==='cancel',persist});
    }
    function frameLook(g,p){
      const dx=(p.x-g.start.x)/g.camera.zoom,dy=(p.y-g.start.y)/g.camera.zoom,s=g.original,side=g.edge;
      let x=s.pos.x,y=s.pos.y,width=s.size.x,height=s.size.y;
      if(!side){x=clamp(x+dx,-1e6,1e6);y=clamp(y+dy,-1e6,1e6);}
      else{
        if(side.includes('w')){x=clamp(x+dx,Math.max(x+width-4096,-1e6),x+width-180);width+=s.pos.x-x;}
        if(side.includes('e'))width=clamp(width+dx,180,4096);
        if(side.includes('n')){y=clamp(y+dy,Math.max(y+height-4096,-1e6),y+height-120);height+=s.pos.y-y;}
        if(side.includes('s'))height=clamp(height+dy,120,4096);
      }
      preview={record:g.record,snap:{...s,pos:{x,y},size:{x:width,y:height}}};layout();
    }
    function stop(e){if(e.cancelable)e.preventDefault();e.stopImmediatePropagation();}
    function capture(e,r,kind,edge){
      const modal=editing===r&&dialog.open,b=modal?dialog.getBoundingClientRect():null;
      let g={record:r,id:e.pointerId,kind,edge,start:screen(e),camera:modal?{pan:{x:0,y:0},zoom:1}:cam(),
        viewport:modal?{pos:{x:0,y:0},size:{x:b.width,y:b.height}}:viewport(),original:r.snap,captureTarget:modal?dialog:wrap};
      if(kind==='art'){
        const c=r.embedded?.canvas||r.paint.canvas,b=c.getBoundingClientRect(),scale=Math.min(b.width/c.width,b.height/c.height);
        if(!(scale>0))return false;
        g.imageRect={x:b.left+(b.width-c.width*scale)/2,y:b.top+(b.height-c.height*scale)/2,scale};
        g.tool=r.embedded?r.props.tool:r.paint.tool;g.brush=r.embedded?{}:brushSettings(r);g.points=[];g.outbound=[];
        const first=artPoint(g,e,false);if(!first)return false;
        r.embedded?.begin();paintLocal(g,first);g.points.push(first);
        if(r.embedded||g.tool==='brush'||g.tool==='eraser')void artPacket(g,'down',[first]);
      }else {
        if(r.app){
          // The thumbnail can be narrower than the saved window. Its strip
          // drags, never resizes: use an interior native header hit, then
          // preserve the exact pointer delta for the rest of the gesture.
          const box=screenBox(r.snap,g.camera,g.viewport);
          const x0=Math.max(0,box.pos.x+BAND+1),x1=Math.min(g.viewport.size.x-1,box.pos.x+box.size.x-73);
          const y0=Math.max(0,box.pos.y+BAND+1),y1=Math.min(g.viewport.size.y-1,box.pos.y+HEADER-1);
          if(x0>x1||y0>y1)return false;
          g.packetOffset={x:clamp(g.start.x,x0,x1)-g.start.x,y:clamp(g.start.y,y0,y1)-g.start.y};
        }
        void framePacket(g,'down',g.start);
      }
      owner=g;try{g.captureTarget.setPointerCapture(e.pointerId);}catch{}
      return true;
    }
    function dropOwner(useResult,ev){
      const g=owner;if(!g)return;owner=null;
      try{if(g.captureTarget.hasPointerCapture?.(g.id))g.captureTarget.releasePointerCapture(g.id);}catch{}
      if(g.kind==='frame'){
        const p=ev?screen(ev):g.last||g.start;
        if(useResult){frameLook(g,p);void framePacket(g,'move',p);void framePacket(g,'up',p,true).finally(()=>{if(preview?.record===g.record)preview=null;layout();});}
        else {preview=null;layout();void framePacket(g,'cancel',p);}
        return;
      }
      const r=g.record;
      if(useResult&&ev)collectPaint(g,ev);
      if(r.embedded||g.tool==='brush'||g.tool==='eraser'){
        if(useResult){r.pending=true;syncTools(r);void artPacket(g,'up',g.outbound.length?g.outbound:[g.points.at(-1)],true).finally(()=>{r.pending=false;syncTools(r);if(r.embedded)r.embedded.end();else paintCanonical(r);});}
        else{if(r.embedded)r.embedded.end();else paintCanonical(r);void artPacket(g,'cancel',[]);}
      }else{
        paintCanonical(r);if(!useResult)return;
        const a=g.points[0],b=g.points.at(-1);
        if(g.tool==='rect'&&a&&b)command(r,'selection_rect',{x0:Math.round(a.x),y0:Math.round(a.y),x1:Math.round(b.x),y1:Math.round(b.y)},false);
        if(g.tool==='lasso'&&g.points.length>=3)command(r,'selection_lasso',{points:g.points.map(({x,y})=>({x:Math.round(x),y:Math.round(y)}))},false);
        if(g.tool==='move'&&a&&b)command(r,'selection_move',{dx:Math.round(b.x-a.x),dy:Math.round(b.y-a.y)});
      }
    }
    function closeMenus(){
      menu.hidden=true;menuAnchor=null;
    }
    function cancel(){
      dismissRemoval();dropOwner(false);linkFrom=null;plane.dataset.linking='false';closeMenus();
      for(const r of records.values())syncPorts(r,r.descriptor?.ports||[]);
    }
    function context(e){
      if(!activeBoard||owner||editing||removal.open)return;
      const record=closestModule(e);
      if(record&&(record.app||record.el.dataset.compact==='true'||e.target.closest('[data-part=titlebar]'))){
        stop(e);pick(record);
        const remove=button(null,'trash',()=>askRemove(record));remove.dataset.removeModule='';
        remove.append(document.createTextNode(w().close));menu.replaceChildren(remove);menuAnchor=null;placeMenu(e);return;
      }
      if(e.target.closest('.fns-canvas-module,.note,#lines line,.fns-canvas-links path,.fns-canvas-popup'))return;
      const available=kinds.filter(kind=>isEnabled(kind.kind));
      if(!wrap.contains(e.target)||!available.length)return;
      stop(e);menuAnchor=world(e);
      menu.replaceChildren();const h=make('strong');text(h,w().add);menu.append(h);
      for(const kind of available){
        const b=button(null,'raster',()=>{
          const p=menuAnchor;if(!p||!isEnabled(kind.kind))return;closeMenus();
          const id=typeof crypto.randomUUID==='function'?crypto.randomUUID():'module-'+Date.now()+'-'+Math.random().toString(36).slice(2);
          void queue({op:'create',kind:kind.kind,id,pos:p},{persist:true}).then(result=>{if(result)pick(records.get(id),true);});
        });
        b.dataset.kind=kind.kind;b.append(document.createTextNode(kind.kind==='raster_editor'?w().raster:kind.title||kind.kind));menu.append(b);
      }
      placeMenu(e);
    }
    function placeMenu(e){
      menu.hidden=false;
      const b=menu.getBoundingClientRect();
      menu.style.left=clamp(e.clientX,8,Math.max(8,innerWidth-b.width-8))+'px';menu.style.top=clamp(e.clientY,8,Math.max(8,innerHeight-b.height-8))+'px';
      menu.querySelector('button')?.focus({preventScroll:true});
    }
    function sampleDebug(r,c){
      if(!debugOn||!r||owner)return null;
      const view=viewport(),p=debugPoint,key=JSON.stringify([activeBoard,r.id,r.pos,r.size,r.mode,c,view,p]);
      if(debugKey!==key){
        debugKey=key;debugNative=null;clearTimeout(debugTimer);
        debugTimer=setTimeout(()=>{
          void queue({op:'debug',id:r.id,point:p,camera:c,viewport:view},{accept:false,report:false}).then(result=>{
            if(debugOn&&debugKey===key&&result?.debug){debugNative=result.debug;layoutDebug();}
          });
        },90);
      }
      return debugNative;
    }
    function layoutDebug(){
      debug.hidden=!debugOn||!activeBoard;if(debug.hidden)return;
      const c=cam(),r=preview?.record.snap.id===selected?preview.snap:records.get(selected)?.snap;
      if(r){
        const rec=records.get(selected),native=rec?.app?null:sampleDebug(r,c),rect=native?.outer||(rec?cardBox(rec,r,c,viewport()):screenBox(r,c));
        outer.hidden=false;box(outer,rect);
        bodyRect.hidden=rec?.app||r.mode==='Minimized'||rect.size.y<=HEADER;
        if(!bodyRect.hidden)box(bodyRect,native?.body||{pos:{x:rect.pos.x,y:rect.pos.y+HEADER},size:{x:rect.size.x,y:rect.size.y-HEADER}});
        const band=rec?.app||compact(r.mode,rect)?0:native?.resize_band_px??(r.mode==='Normal'?BAND:0);
        debug.dataset.resizeBandPx=String(band);outer.style.border=band?band+'px solid #fe5dcb24':'';
      }else outer.hidden=bodyRect.hidden=true;
      const wp=debugNative?.cursor_world||{x:(debugPoint.x-c.pan.x)/c.zoom,y:(debugPoint.y-c.pan.y)/c.zoom};
      text(debugCaption,'F3 · '+Math.round(c.zoom*100)+'% · '+wp.x.toFixed(1)+', '+wp.y.toFixed(1)+(r?' · '+r.mode:''));
    }
    function layout(){
      const c=cam(),v=viewport();
      for(const r of records.values()){
        const snap=preview?.record===r?preview.snap:r.snap,rect=cardBox(r,snap,c,v),small=compact(r.app?'Normal':snap.mode,rect);
        r.el.dataset.compact=String(small);r.el.title=small?r.name.textContent:'';
        box(r.el,rect);
      }
      linkGeometry();layoutDebug();onLayout();
    }
    function closestModule(e){
      if(editing&&dialog.contains(e.target))return editing;
      const n=e.target.closest?.('.fns-canvas-module[data-module-id]');return n?records.get(n.dataset.moduleId):null;
    }
    wrap.addEventListener('pointerdown',e=>{
      if(!activeBoard)return;
      if(owner){stop(e);return;}
      if(editing&&dialog.contains(e.target)){
        const r=editing;
        if(e.target===r.embedded?.canvas&&r.props?.width){
          if(e.button===0&&e.isPrimary&&!r.closing&&!r.pending)capture(e,r,'art');
          stop(e);
        }
        // A non-raster app still needs native inputs, text selection and its own gestures.
        return;
      }
      if(linkFrom&&e.button===0){
        const note=e.target.closest?.('.note[data-id]');
        if(note){const entry=(getNoteTargets()||[]).find(n=>n.id===note.dataset.id)||noteTargets.find(n=>n.id===note.dataset.id);
          if(entry){stop(e);connect({module_id:entry.id,port_key:entry.kind});return;}}
      }
      const r=closestModule(e);if(!r)return;
      if(getExternalOwner?.()){stop(e);return;}
      if(e.button!==0||!e.isPrimary){stop(e);return;}
      pick(r);
      // Compact markers have no local tools or invisible frame handles.
      const control=e.target.closest('button,input,select,textarea');if(control)return;
      if(r.el.dataset.compact==='true'){stop(e);return;}
      const edge=e.target.closest('[data-edge]')?.dataset.edge;
      const drag=e.target.closest('[data-part=titlebar]')||edge;
      if(!r.pending&&(drag&&r.snap.mode!=='Maximized'||e.target===(r.embedded?.canvas||r.paint?.canvas)&&r.props?.width)){
        const border=drag&&!edge&&r.snap.mode==='Normal'?screen(e):null,rect=border?screenBox(r.snap):null;
        const inferred=border&&border.y-rect.pos.y<BAND?'n':null;
        capture(e,r,drag?'frame':'art',r.app?null:edge||inferred);
      }
      stop(e);
    },true);
    for(const ev of ['pointermove','pointerup','pointercancel','lostpointercapture'])document.addEventListener(ev,e=>{
      if(debugOn&&ev==='pointermove'&&wrap.contains(e.target)){debugPoint=screen(e);layoutDebug();}
      if(!owner)return;
      if(e.pointerId!==owner.id){if(ev!=='lostpointercapture')stop(e);return;}
      if(ev==='lostpointercapture'&&e.target!==owner.captureTarget)return;
      stop(e);
      if(ev==='pointermove'){
        const g=owner,p=screen(e);
        if(g.kind==='frame'){g.last=p;frameLook(g,p);}
        else {const samples=e.getCoalescedEvents?.()||[];for(const sample of samples.length?samples:[e])collectPaint(g,sample);}
      }else dropOwner(ev==='pointerup',e);
    },{capture:true,passive:false});
    // Native controls may focus, but board gestures must not see their down event.
    plane.addEventListener('pointerdown',e=>{if(closestModule(e))e.stopPropagation();});
    wrap.addEventListener('contextmenu',context,true);
    wrap.addEventListener('wheel',e=>{
      if(owner){stop(e);return;}
      if(editing&&dialog.contains(e.target))return;
      if(e.target.closest?.('[data-native-component],.fns-canvas-layer-pane,.fns-canvas-art-tools'))e.stopImmediatePropagation();
    },{capture:true,passive:false});
    document.addEventListener('pointerdown',e=>{if(!menu.hidden&&!menu.contains(e.target))closeMenus();},true);
    document.addEventListener('keydown',e=>{
      if(e.isComposing||!activeBoard)return;
      if(removal.open){
        if(e.key==='Escape'){stop(e);dismissRemoval();}
        return;
      }
      if(e.key==='Escape'&&e.repeat&&editing){stop(e);return;}
      if(e.key==='Escape'&&(owner||!menu.hidden||linkFrom)){stop(e);cancel();return;}
      if(e.key==='Escape'&&editing){stop(e);requestCloseApp();return;}
      if(e.key==='F3'&&!e.repeat&&!e.target.closest?.('input,textarea,[contenteditable=true],dialog[open]')){
        stop(e);debugOn=!debugOn;layoutDebug();
      }
    },true);
    window.addEventListener('blur',cancel);document.addEventListener('visibilitychange',()=>{if(document.hidden)cancel();});
    if(typeof ResizeObserver==='function')new ResizeObserver(layout).observe(wrap);
    if(typeof MutationObserver==='function')new MutationObserver(layout).observe(board,{attributes:true,attributeFilter:['style']});
    return Object.freeze({refresh,render,cancel,clear:()=>{closeApp(false);cancel();epoch++;activeBoard=null;selected=null;snapshots=[];moduleLinks=[];assets.clear();for(const r of records.values())r.el.remove();records.clear();links.replaceChildren();layout();},
      owns:()=>!!owner,closeMenus,layout,
      syncExtensions:()=>{
        cancel();selected=null;
        for(const r of records.values())if(!isEnabled(r.snap.kind))detach(r);
        layout();return queue({op:'snapshot'});
      },flush:()=>tail,setNoteTargets:targets=>{noteTargets=Array.isArray(targets)?targets:[];if(activeBoard)return queue({op:'targets',noteTargets},{persist:true});}});
  }
  return Object.freeze({mount});
})();

/* FNS Studio: compact, offline vector drawings stored on their own board. */
(() => {
  'use strict';
  const kinds=new Set(['pen','line','rect','ellipse']);
  const stampTools=typeof window!=='undefined'?window.fnsStampTools:
    typeof require==='function'?require('./stamp-tools.js'):null;
  const STAMP_EDGE=48,DEFAULT_SPACING=25,MAX_DABS=2400;

  const brushKinds=['solid','marker','pencil'];
  const brushTips=['round','flat','square'];
  const brushNameOk=n=>typeof n==='string'&&n.trim().length>0&&[...n].length<=60&&
    !/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(n);

  const brushPresets=Object.freeze({
    solid:Object.freeze({brush:'solid',width:4,opacity:100,stabilizer:20,pressure:true}),
    marker:Object.freeze({brush:'marker',width:17,opacity:36,stabilizer:16,pressure:false}),
    pencil:Object.freeze({brush:'pencil',width:4,opacity:72,stabilizer:8,pressure:true})
  });
  const integer=(n,min,max)=>Number.isInteger(n)&&n>=min&&n<=max;
  function cleanBrushPreset(v){
    const keys=['format','version','brush','width','opacity','stabilizer','pressure'];
    if(!v||typeof v!=='object'||Array.isArray(v)||
      !keys.every(k=>Object.hasOwn(v,k))||!Object.keys(v).every(k=>keys.includes(k)||k==='name'||k==='tip')||
      v.format!=='fns.brush'||v.version!==1||!brushKinds.includes(v.brush)||
      !integer(v.width,1,32)||!integer(v.opacity,10,100)||!integer(v.stabilizer,0,85)||
      typeof v.pressure!=='boolean'||(Object.hasOwn(v,'name')&&!brushNameOk(v.name))||
      (Object.hasOwn(v,'tip')&&!brushTips.includes(v.tip)))return null;
    return {...Object.fromEntries(keys.slice(2).map(k=>[k,v[k]])),name:v.name?.trim()||'',tip:v.tip||'round'};
  }
  const MAX_LAYERS=8,MAX_LAYER_ID=63;
  function cleanLayers(raw){
    if(!Array.isArray(raw)||!raw.length||raw.length>MAX_LAYERS)return null;
    const ids=new Set(),result=[];
    for(const l of raw){
      if(!l||typeof l!=='object'||!integer(l.id,0,MAX_LAYER_ID)||ids.has(l.id)||
        typeof l.name!=='string'||[...l.name].length>40||
        /[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/u.test(l.name)||!l.name.trim()||
        typeof l.visible!=='boolean')return null;
      ids.add(l.id);result.push({id:l.id,name:l.name,visible:l.visible});
    }
    return ids.has(0)?result:null;
  }
  function visibleSketch(b){
    const layers=b.sketchLayers||[],shown=new Map(layers.map(l=>[l.id,l]));
    const index=new Map(layers.map((l,i)=>[l.id,i]));
    return (b.sketch||[]).filter(s=>shown.get(s.layer??0)?.visible!==false)
      .sort((a,z)=>(index.get(a.layer??0)||0)-(index.get(z.layer??0)||0));
  }
  function cleanStrokeStyle(v){
    const stroke={};
    if(Object.hasOwn(v,'layer')){
      if(!integer(v.layer,0,MAX_LAYER_ID))return null;
      stroke.layer=v.layer;
    }
    if(Object.hasOwn(v,'brush')){
      if(v.type!=='pen'||!brushKinds.includes(v.brush))return null;
      stroke.brush=v.brush;
    }
    if(v.tip==='stamp'||Object.hasOwn(v,'stamp')||Object.hasOwn(v,'spacing')){
      if(v.type!=='pen'||v.tip!=='stamp')return null;
      const stamp=stampTools?.clean(v.stamp);
      if(!stamp)return null;
      stroke.tip='stamp';stroke.stamp=stamp;
      if(Object.hasOwn(v,'spacing')){
        if(!integer(v.spacing,5,200))return null;
        stroke.spacing=v.spacing;
      }
    }else if(Object.hasOwn(v,'tip')){
      if(v.type!=='pen'||!brushTips.includes(v.tip))return null;
      stroke.tip=v.tip;
    }
    if(Object.hasOwn(v,'opacity')){
      if(!integer(v.opacity,10,100))return null;
      stroke.opacity=v.opacity;
    }
    if(Object.hasOwn(v,'pressure')){
      if(v.type!=='pen'||!Array.isArray(v.pressure)||v.pressure.length!==v.points.length||
          !v.pressure.every(n=>integer(n,0,100)))return null;
      stroke.pressure=v.pressure.slice();
    }
    if(Object.hasOwn(v,'fill')){
      if(!['rect','ellipse'].includes(v.type)||typeof v.fill!=='boolean')return null;
      stroke.fill=v.fill;
    }
    return stroke;
  }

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
      const style=cleanStrokeStyle(v);
      if(!style)continue;
      used+=v.points.length;
      result.push({type:v.type,color:v.color.toLowerCase(),width:v.width,points:v.points.map(p=>[p[0],p[1]]),...style});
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
  function resampleStamp(sample){
    const {width:sw,height:sh,alpha}=sample||{};
    if(!integer(sw,1,2048)||!integer(sh,1,2048)||!(alpha instanceof Uint8Array)||alpha.length!==sw*sh)return null;
    const scale=Math.min(1,STAMP_EDGE/Math.max(sw,sh));
    const w=Math.max(1,Math.round(sw*scale)),h=Math.max(1,Math.round(sh*scale));
    const pixel=new Uint8Array(w*h),dx=sw/w,dy=sh/h;
    // Area filtering retains fine texture rather than randomly skipping thin
    // hairs in a Photoshop tip. Work is bounded by the validated source.
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const left=x*dx,right=Math.min(sw,(x+1)*dx),top=y*dy,bottom=Math.min(sh,(y+1)*dy);
      let weighted=0;
      for(let sy=Math.floor(top);sy<Math.ceil(bottom);sy++){
        const py=Math.min(sy+1,bottom)-Math.max(sy,top);
        for(let sx=Math.floor(left);sx<Math.ceil(right);sx++){
          const px=Math.min(sx+1,right)-Math.max(sx,left);
          weighted+=alpha[sy*sw+sx]*px*py;
        }
      }
      pixel[y*w+x]=weighted>0?Math.max(1,Math.round(weighted/(dx*dy))):0;
    }
    const clean=stampTools?.clean({w,h,a:btoa(String.fromCharCode(...pixel))});
    return clean?Object.freeze(clean):null;
  }
  if(typeof module!=='undefined')module.exports={clean,bounds,cleanBrushPreset,cleanLayers,visibleSketch,resampleStamp};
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
    dropper:'M14 5l5 5m-8 1 4 4M17 3l4 4-2 2-1 4-8 8H5v-5l8-8 4-1 2-2',
    erase:'M3.8 13.5L12 4.7a2 2 0 0 1 2.8-.1l5.2 4.8a2 2 0 0 1 .1 2.8L12 21H8l-4-3.8a2.5 2.5 0 0 1-.2-3.7zM8 9l8 7M12 21h9',
    undo:'M9 7l-4 4 4 4M5 11h10a4 4 0 0 1 0 8h-2',
    redo:'M15 7l4 4-4 4M19 11H9a4 4 0 0 0 0 8h2',
    fit:'M4 8V4h4m8 0h4v4m0 8v4h-4m-8 0H4v-4M9 9h6v6H9z',
    brush:'M16 3 21 8 11 18 5 19 6 13ZM13 6l5 5M3 21h8',layers:'M12 3 22 9l-10 6L2 9l10-6ZM2 13l10 6 10-6M2 17l10 6 10-6',tool:'M4 20l5-1L20 8l-4-4L5 15zM12 20h8',close:'M6 6l12 12M18 6L6 18'
  };
  const labels={
    ru:{tools:'Рисование',hand:'Рука',select:'Выбрать и двигать',pen:'Перо',line:'Линия',rect:'Прямоугольник',ellipse:'Эллипс',erase:'Ластик',dropper:'Пипетка: цвет рисунка',dropperMiss:'Здесь нет видимого рисунка.',dropperColor:'Цвет рисунка:',mirror:'Зеркальное перо',mirrorHint:'Отражает мазок относительно центра холста в момент включения.',mirrorLimit:'У края доски зеркальный штрих не помещается.',
      undo:'Отменить рисование',redo:'Вернуть рисование',fit:'Показать рисунки',color:'Цвет линии',width:'Толщина линии',limit:'Лимит рисунков на доске достигнут.',show:'Инструменты рисования',close:'Свернуть рисование',brush:'Настройки кисти',solid:'Перо',marker:'Маркер',pencil:'Карандаш',opacity:'Непрозрачность',stabilizer:'Стабилизация',pressure:'Нажим пера',fill:'Заливка фигур',brushImport:'Открыть ABR…',brushHeading:'Кисти',brushDefault:'Кисть FNS',tip:'Форма кончика',round:'Круглый',flat:'Плоский',square:'Квадратный',brushOk:'Настройки кисти загружены.',brushError:'Нужен поддерживаемый локальный файл кистей ABR до 16 МиБ.',abrTip:'Кончики кистей ABR',abrBrush:'Кисть',abrReady:'Кистей загружено:',abrLimited:'Показано наконечников:',abrSkipped:'Пропущено:',abrHint:'Импорт растровых кончиков. Динамика и эффекты Photoshop не переносятся.',spacing:'Интервал отпечатков',layers:'Слои',baseLayer:'Основа',layer:'Слой',layerName:'Название слоя',addLayer:'Добавить слой',hideLayer:'Скрыть слой',showLayer:'Показать слой',raiseLayer:'Слой выше',lowerLayer:'Слой ниже',layerHidden:'Покажи слой, чтобы рисовать на нём.'},
    en:{tools:'Drawing',hand:'Hand',select:'Select and move',pen:'Pen',line:'Line',rect:'Rectangle',ellipse:'Ellipse',erase:'Eraser',dropper:'Eyedropper: drawing colour',dropperMiss:'No visible drawing here.',dropperColor:'Drawing colour:',mirror:'Mirror pen',mirrorHint:'Mirrors strokes around the canvas centre when turned on.',mirrorLimit:'The mirrored stroke does not fit at this board edge.',
      undo:'Undo drawing',redo:'Redo drawing',fit:'Fit drawings',color:'Stroke colour',width:'Stroke width',limit:'Drawing limit reached.',show:'Drawing tools',close:'Collapse drawing',brush:'Brush settings',solid:'Pen',marker:'Marker',pencil:'Pencil',opacity:'Opacity',stabilizer:'Stabilizer',pressure:'Pen pressure',fill:'Fill shapes',brushImport:'Open ABR…',brushHeading:'Brushes',brushDefault:'FNS Brush',tip:'Tip shape',round:'Round',flat:'Flat',square:'Square',brushOk:'Brush settings loaded.',brushError:'Choose a supported local ABR brush file up to 16 MiB.',abrTip:'ABR brush tips',abrBrush:'Brush',abrReady:'Brushes loaded:',abrLimited:'Tips shown:',abrSkipped:'Skipped:',abrHint:'Imports sampled tips only. Photoshop dynamics and effects are not copied.',spacing:'Stamp spacing',layers:'Layers',baseLayer:'Base',layer:'Layer',layerName:'Layer name',addLayer:'Add layer',hideLayer:'Hide layer',showLayer:'Show layer',raiseLayer:'Raise layer',lowerLayer:'Lower layer',layerHidden:'Show the layer to draw on it.'}
  };
  const L=k=>(labels[document.documentElement.lang]||labels.en)[k]||k;
  const layer=svgEl('svg',{id:'fnsSketchLayer','aria-hidden':'true'});
  const existing=svgEl('g'), preview=svgEl('g'), highlight=svgEl('g');
  layer.append(existing,preview,highlight);
  svg.after(layer);
  const mirrorGuide=document.createElement('div');mirrorGuide.id='fnsSketchMirrorAxis';
  mirrorGuide.setAttribute('aria-hidden','true');mirrorGuide.hidden=true;wrap.append(mirrorGuide);
  const dock=document.createElement('div'), status=document.createElement('span'), row=document.createElement('div');
  dock.id='fnsSketchTools';dock.setAttribute('role','toolbar');dock.hidden=true;
  dock.addEventListener('pointerdown', e=>e.stopPropagation());
  row.id='fnsSketchMainTools';row.className='sketch-tool-row';
  status.className='sketch-status';status.setAttribute('role','status');
  let active='hand', expanded=false, selected=-1, pen=null, activeBoard=null, history=[], future=[], layerId=0, drawn=[];
  let mirrorX=null, pickEpoch=0, dropperReturn='pen';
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
  button('dropper',toggleDropper).setAttribute('aria-keyshortcuts','I');
  button('undo',()=>undo());button('redo',()=>redo());button('fit',()=>fit());
  const color=document.createElement('input');color.type='color';color.value='#ffd27e';color.id='fnsSketchColor';
  const width=document.createElement('input');width.type='range';width.min='1';width.max='32';width.value='4';width.id='fnsSketchWidth';
  const props=document.createElement('div');props.className='sketch-props';
  const value=document.createElement('output');value.textContent=width.value+' px';
  width.addEventListener('input',()=>{value.textContent=width.value+' px';});
  props.append(color,width,value);row.append(props);
  const brushPane=document.createElement('section');brushPane.id='fnsSketchBrushSettings';brushPane.className='sketch-tool-row sketch-brush-settings';brushPane.hidden=true;
  const brushToggle=button('brush',()=>{brushPane.hidden=!brushPane.hidden;if(!brushPane.hidden)layerPane.hidden=true;sync();});
  brushToggle.setAttribute('aria-controls',brushPane.id);
  const makeField=(id,type,opts={})=>{
    const n=document.createElement(type==='select'?type:'input');
    n.id='fnsSketch'+id;
    if(type!=='select')n.type=type;
    Object.assign(n,opts);return n;
  };
  const brush=makeField('Brush','select'),opacity=makeField('Opacity','range',{min:10,max:100,value:100}),
    stabilizer=makeField('Stabilizer','range',{min:0,max:85,value:20}),
    pressure=makeField('Pressure','checkbox',{checked:true}),fill=makeField('Fill','checkbox'),
    tip=makeField('Tip','select'),spacing=makeField('Spacing','range',{min:5,max:200,value:DEFAULT_SPACING}),
    mirror=makeField('Mirror','checkbox');
  mirror.addEventListener('change',()=>{
    cancelGesture();
    const r=wrap.getBoundingClientRect();
    mirrorX=mirror.checked?clamp(toBoard({clientX:r.left+r.width/2,clientY:r.top})[0]):null;
    if(mirror.checked)setMode('pen');
    else positionMirrorAxis();
  });
  const header=document.createElement('header'), brushHeading=document.createElement('span');
  brushHeading.id='fnsSketchBrushHeading';
  const importer=document.createElement('button');importer.type='button';importer.id='fnsSketchBrushImport';
  header.append(brushHeading,importer);
  const pack=document.createElement('section'),packTitle=document.createElement('div'),tips=document.createElement('div');
  pack.id='fnsSketchAbrPack';pack.hidden=true;
  packTitle.id='fnsSketchAbrTitle';tips.id='fnsSketchAbrTips';
  pack.setAttribute('aria-labelledby',packTitle.id);pack.append(packTitle,tips);
  const brushProps=document.createElement('div');brushProps.id='fnsSketchBrushProps';
  const fieldLabels={};
  for(const [key,n] of Object.entries({brush,opacity,stabilizer,pressure,tip,fill,spacing,mirror})){
    const label=document.createElement('label'),text=document.createElement('span');
    label.append(text,n);brushProps.append(label);fieldLabels[key]=text;
  }
  const spacingLabel=spacing.closest('label');spacingLabel.hidden=true;
  const showSpacing=()=>spacing.setAttribute('aria-valuetext',spacing.value+'%');
  spacing.addEventListener('input',showSpacing);showSpacing();
  brushPane.setAttribute('aria-labelledby',brushHeading.id);
  brushPane.append(header,pack,brushProps);
  for(const key of brushKinds)brush.add(new Option(L(key),key));
  const abrOption=new Option(L('abrTip'),'abr');
  abrOption.disabled=true;abrOption.hidden=true;brush.add(abrOption);
  for(const key of brushTips)tip.add(new Option(L(key),key));
  const file=makeField('BrushFile','file',{accept:'.abr',hidden:true});
  importer.addEventListener('click',()=>file.click());
  let activeStamp=null,brushNames=[],brushImportJob=0;
  function cleanTipName(v,limit=60){
    return typeof v==='string'?[...v.replace(/[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/gu,'').trim()].slice(0,limit).join(''):'';
  }
  function labelTips(){
    Array.from(tips.children).forEach((el,i)=>{
      const name=brushNames[i]||L('abrBrush')+' '+(i+1);
      el.lastElementChild.textContent=name;el.title=name;
    });
  }
  function selectStamp(stamp,index=-1){
    cancelGesture();
    activeStamp=stamp;
    spacingLabel.hidden=abrOption.hidden=!stamp;
    if(stamp)brush.value='abr';
    else if(brush.value==='abr')brush.value='solid';
    Array.from(tips.children).forEach((b,i)=>b.setAttribute('aria-pressed',String(i===index)));
    if(stamp&&active!=='pen')setMode('pen');
  }
  const setPreset=p=>{
    selectStamp(null);
    brush.value=p.brush;width.value=p.width;opacity.value=p.opacity;stabilizer.value=p.stabilizer;pressure.checked=p.pressure;
    tip.value=p.tip||'round';
    value.textContent=width.value+' px';
  };
  brush.addEventListener('change',()=>setPreset(brushPresets[brush.value]||brushPresets.solid));
  tip.addEventListener('change',()=>selectStamp(null));
  file.addEventListener('change',async()=>{
    const f=file.files?.[0];file.value='';
    if(!f)return;
    const token=++brushImportJob;
    try{
      if(/\.abr$/i.test(f.name)){
        if(!window.fnsAbr||!stampTools||f.size<4||f.size>(window.fnsAbr.limits?.fileBytes||16*1024*1024))throw Error();
        const bytes=new Uint8Array(await f.arrayBuffer());
        if(token!==brushImportJob)return;
        const parsed=window.fnsAbr.parse(bytes), supported=[];
        for(const candidate of parsed.brushes.slice(0,32)){
          const mask=resampleStamp(candidate);if(mask)supported.push({mask,name:cleanTipName(candidate.name)});
        }
        if(!supported.length)throw Error();
        brushNames=supported.map(entry=>entry.name);
        tips.replaceChildren(...supported.map(({mask},index)=>{
          const b=document.createElement('button');b.type='button';b.className='sketch-abr-tip';b.dataset.abrIndex=index;
          const thumb=stampTools.canvas(document,mask,'#242831');
          if(thumb){thumb.className='sketch-abr-thumb';thumb.setAttribute('aria-hidden','true');b.append(thumb);}
          const name=document.createElement('span');name.className='sketch-abr-name';b.append(name);
          b.addEventListener('click',()=>selectStamp(mask,index));return b;
        }));
        packTitle.textContent=cleanTipName(f.name)||L('abrTip');
        pack.hidden=false;labelTips();
        selectStamp(supported[0].mask,0);
        const skipped=(Number.isSafeInteger(parsed.skipped)?parsed.skipped:0)+parsed.brushes.length-supported.length;
        const shown=parsed.truncated===true&&Number.isSafeInteger(parsed.total)&&parsed.total>=supported.length
          ? L('abrLimited')+' '+supported.length+' / '+parsed.total
          : L('abrReady')+' '+supported.length;
        status.textContent=shown+(skipped?' · '+L('abrSkipped')+' '+skipped:'');
      }else{
        // Migration only: users can reuse an existing old local preset, but
        // there is no editor, export action or preset creation UI.
        if(!/\.(?:json|fns-brush)$/i.test(f.name)||f.size<2||f.size>4096)throw Error();
        const p=cleanBrushPreset(JSON.parse(await f.text()));
        if(token!==brushImportJob)return;
        if(!p)throw Error();
        setPreset(p);status.textContent=L('brushOk');
      }
    }catch(_){if(token===brushImportJob)status.textContent=L('brushError');}
  });
  const currentSpacing=()=>integer(+spacing.value,5,200)?+spacing.value:DEFAULT_SPACING;
  function currentBrush(){
    return {format:'fns.brush',version:1,name:L('brushDefault'),brush:brushKinds.includes(brush.value)?brush.value:'solid',tip:tip.value,
      color:color.value,width:Number(width.value),opacity:Number(opacity.value),stabilizer:Number(stabilizer.value),pressure:pressure.checked};
  }
  const layerPane=document.createElement('section');layerPane.id='fnsSketchLayers';layerPane.className='sketch-tool-row sketch-brush-settings';layerPane.hidden=true;
  const layerToggle=button('layers',()=>{layerPane.hidden=!layerPane.hidden;if(!layerPane.hidden)brushPane.hidden=true;sync();});
  layerToggle.setAttribute('aria-controls',layerPane.id);
  const layerSelect=makeField('LayerSelect','select'),layerName=makeField('LayerName','text',{maxLength:40});
  const plainButton=(id,fn)=>{
    const b=document.createElement('button');b.type='button';b.id='fnsSketch'+id;b.addEventListener('click',fn);return b;
  };
  const layerAdd=plainButton('LayerAdd',()=>{
    const list=layers();
    if(list.length>=MAX_LAYERS)return;
    const id=Array.from({length:MAX_LAYER_ID},(_,i)=>i+1).find(n=>!list.some(l=>l.id===n));
    if(!id)return;
    layerId=id;
    updateLayers([...list,{id,name:L('layer')+' '+(list.length+1),visible:true}]);
  });
  const visibility=plainButton('LayerVisibility',()=>{
    updateLayers(layers().map(l=>l.id===layerId?{...l,visible:!l.visible}:l));
  });
  const raise=plainButton('LayerUp',()=>moveLayer(1)),lower=plainButton('LayerDown',()=>moveLayer(-1));
  layerSelect.addEventListener('change',()=>{cancelGesture();layerId=+layerSelect.value;selected=-1;drawSelection();sync();});
  layerName.addEventListener('change',()=>{
    const name=layerName.value.trim();
    const list=layers().map(l=>l.id===layerId&&name?{...l,name}:l);
    if(cleanLayers(list))updateLayers(list);else sync();
  });
  layerPane.append(layerSelect,layerName,layerAdd,visibility,raise,lower);
  dock.append(row,brushPane,layerPane,file,status);wrap.prepend(dock);
  function layers(){return activeBoard?.sketchLayers||[{id:0,name:L('baseLayer'),visible:true}];}
  function canSee(id){return layers().find(l=>l.id===id)?.visible!==false;}
  function updateLayers(list){
    if(!activeBoard||activeBoard!==target()||!cleanLayers(list))return;
    cancelGesture();
    activeBoard.sketchLayers=list;activeBoard.updated=Date.now();selected=-1;
    persistDb();render();sync();window.fnsBoardPreview?.refresh(activeBoard.id);
  }
  function moveLayer(step){
    const list=layers().slice(),i=list.findIndex(l=>l.id===layerId),k=i+step;
    if(i<0||k<0||k>=list.length)return;
    [list[i],list[k]]=[list[k],list[i]];
    updateLayers(list);
  }
  function target(){return state.id&&db?.boards?.find(b=>b.id===state.id)||null;}
  function strokes(){return activeBoard?.sketch||[];}
  function labelTools(){
    dock.setAttribute('aria-label',L('tools'));
    toggle.setAttribute('aria-label',L(expanded?'close':'show'));toggle.title=L(expanded?'close':'show');
    toggle.lastElementChild.textContent=L('tools');
    for(const [key,b] of Object.entries(btns))if(key!=='tool'){b.title=L(key);b.setAttribute('aria-label',L(key));}
    color.setAttribute('aria-label',L('color'));width.setAttribute('aria-label',L('width'));
    for(const [key,el] of Object.entries(fieldLabels))el.textContent=L(key);
    mirror.title=L('mirrorHint');
    for(const opt of brush.options)opt.textContent=L(opt===abrOption?'abrTip':opt.value);
    for(const opt of tip.options)opt.textContent=L(opt.value);
    importer.textContent=L('brushImport');importer.title=L('abrHint');brushHeading.textContent=L('brushHeading');
    tips.setAttribute('aria-label',L('abrTip'));labelTips();
    layerSelect.setAttribute('aria-label',L('layer'));layerName.setAttribute('aria-label',L('layerName'));
    layerAdd.textContent=L('addLayer');visibility.textContent=L(canSee(layerId)?'hideLayer':'showLayer');
    raise.textContent=L('raiseLayer');lower.textContent=L('lowerLayer');
  }
  function sync(){
    dock.hidden=!activeBoard;
    row.hidden=!expanded;
    toggle.setAttribute('aria-expanded',String(expanded));
    if(!expanded)brushPane.hidden=layerPane.hidden=true;
    brushToggle.setAttribute('aria-expanded',String(!brushPane.hidden));
    layerToggle.setAttribute('aria-expanded',String(!layerPane.hidden));
    const list=layers(),i=list.findIndex(l=>l.id===layerId);
    if(!layerPane.hidden){
      layerSelect.replaceChildren(...list.map(l=>new Option(l.name+(l.visible?'':' · '+L('showLayer')),String(l.id))));
      layerSelect.value=String(layerId);layerName.value=list[i]?.name||'';
      layerAdd.disabled=list.length>=MAX_LAYERS;raise.disabled=i<0||i+1>=list.length;lower.disabled=i<=0;
    }
    for(const key of ['hand','select','pen','line','rect','ellipse','erase','dropper'])
      btns[key].setAttribute('aria-pressed',String(active===key));
    btns.undo.disabled=!history.length;btns.redo.disabled=!future.length;
    btns.fit.disabled=!strokes().length;
    wrap.classList.toggle('sketch-engaged',active!=='hand'&&!!activeBoard);
    wrap.dataset.sketchMode=active;
    positionMirrorAxis();labelTools();
  }
  let stampCache=new WeakMap(),previewFrame=0;
  function stampRaster(s,useCache){
    if(useCache&&stampCache.has(s))return stampCache.get(s);
    const raw=stampTools?.canvas(document,s.stamp,s.color);
    if(!raw)return null;
    const r=bounds([s]),w=Math.ceil(r.r-r.x+2),h=Math.ceil(r.b-r.y+2);
    // Extremely long imported coordinates cannot request a giant backing
    // bitmap. A normal stroke rasterizes at native board size.
    const side=useCache?768:576;
    const scale=Math.min(1,side/Math.max(w,h)),canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.ceil(w*scale));canvas.height=Math.max(1,Math.ceil(h*scale));
    const ctx=canvas.getContext('2d');if(!ctx)return null;
    ctx.setTransform(scale,0,0,scale,0,0);
    const spacing=s.spacing??DEFAULT_SPACING;
    const pts=s.points.map(([x,y],i)=>({x:x-r.x+1,y:y-r.y+1,pressure:s.pressure?(.28+.72*s.pressure[i]/100):1}));
    const paint=(x,y,p)=>stampTools.dab(ctx,raw,x,y,s.width,p);
    paint(pts[0].x,pts[0].y,pts[0].pressure);
    let len=0;
    for(let i=1;i<pts.length;i++)len+=Math.hypot(pts[i].x-pts[i-1].x,pts[i].y-pts[i-1].y);
    const samplingWidth=Math.max(s.width,(len/MAX_DABS)*100/spacing);
    let carry=0,painted=0;
    const step=(x,y,p)=>{if(painted<MAX_DABS){paint(x,y,p);painted++;}};
    for(let i=1;i<pts.length&&painted<MAX_DABS;i++)
      carry=stampTools.segment(pts[i-1],pts[i],samplingWidth,spacing,carry,step,MAX_DABS-painted);
    const image={class:'sketch-abr-stroke',x:r.x-1,y:r.y-1,width:canvas.width/scale,height:canvas.height/scale,
      href:canvas.toDataURL('image/png'),opacity:(s.opacity??100)/100};
    if(useCache)stampCache.set(s,image);
    return image;
  }
  function repaintPreview(s){
    const paint=()=>{
      const reflected=mirrorStroke(s,pen?.mirrorX), a=node(s,false);
      if(reflected)preview.replaceChildren(a,node(reflected,false));
      else preview.replaceChildren(a);
    };
    if(!s.stamp){paint();return;}
    if(!previewFrame)previewFrame=requestAnimationFrame(()=>{
      previewFrame=0;
      if(pen?.stroke===s)paint();
    });
  }
  function node(s,useCache=true){
    if(s.stamp){
      const raster=stampRaster(s,useCache);
      if(raster)return svgEl('image',raster);
    }
    const [a,z]=[s.points[0],s.points.at(-1)];
    const common={fill:s.fill?s.color:'none',stroke:s.color,'stroke-width':s.width,'stroke-linecap':'round','stroke-linejoin':'round'};
    if(s.opacity!=null)common.opacity=s.opacity/100;
    if(s.tip)common['stroke-linecap']=s.tip==='flat'?'butt':s.tip;
    if(s.type==='line')return svgEl('line',{x1:a[0],y1:a[1],x2:z[0]+(a[0]===z[0]&&a[1]===z[1] ? .2 : 0),y2:z[1],...common});
    if(s.type==='rect')return svgEl('rect',{x:Math.min(a[0],z[0]),y:Math.min(a[1],z[1]),width:Math.max(1,Math.abs(a[0]-z[0])),height:Math.max(1,Math.abs(a[1]-z[1])),...common});
    if(s.type==='ellipse')return svgEl('ellipse',{cx:(a[0]+z[0])/2,cy:(a[1]+z[1])/2,rx:Math.max(.5,Math.abs(a[0]-z[0])/2),ry:Math.max(.5,Math.abs(a[1]-z[1])/2),...common});
    if(s.pressure&&s.pressure.length===s.points.length){
      const g=svgEl('g',{opacity:s.opacity==null?1:s.opacity/100,fill:s.color});
      const left=[],right=[],radii=[];
      for(let i=0;i<s.points.length;i++){
        const [x,y]=s.points[i],p=s.points[Math.max(0,i-1)],q=s.points[Math.min(i+1,s.points.length-1)];
        const dx=q[0]-p[0],dy=q[1]-p[1],norm=Math.hypot(dx,dy)||1;
        const radius=s.width*(0.14+0.36*s.pressure[i]/100);
        radii.push(radius);
        left.push([+(x-dy*radius/norm).toFixed(2),+(y+dx*radius/norm).toFixed(2)]);
        right.push([+(x+dy*radius/norm).toFixed(2),+(y-dx*radius/norm).toFixed(2)]);
      }
      if(left.length>1)g.append(svgEl('path',{d:'M'+left.concat(right.reverse()).map(p=>p.join(' ')).join('L')+'Z'}));
      if(!s.tip||s.tip==='round'){
        g.append(svgEl('circle',{cx:a[0],cy:a[1],r:radii[0]}));
        if(left.length>1)g.append(svgEl('circle',{cx:z[0],cy:z[1],r:radii.at(-1)}));
      }else if(s.tip==='square'||left.length===1){
        const cap=(p,r)=>svgEl('rect',{x:p[0]-r,y:p[1]-r,width:2*r,height:2*r});
        g.append(cap(a,radii[0]));
        if(left.length>1)g.append(cap(z,radii.at(-1)));
      }
      return g;
    }
    if(s.brush==='pencil')common['stroke-dasharray']='1 '+Math.max(.7,s.width*.28);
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
    wrap.classList.toggle('has-sketch',!!list.length);
    const order=new Map(layers().map((l,i)=>[l.id,i]));
    drawn=list.map(s=>{
      const el=node(s);
      if(!canSee(s.layer??0))el.setAttribute('display','none');
      return el;
    });
    const indexes=list.map((_,i)=>i).sort((a,z)=>
      (order.get(list[a].layer??0)||0)-(order.get(list[z].layer??0)||0));
    existing.replaceChildren(...indexes.map(i=>drawn[i]));
    drawSelection(list);
  }
  function positionMirrorAxis(){
    const x=mirrorX===null?NaN:panX+mirrorX*zoom;
    mirrorGuide.hidden=active!=='pen'||!!focusNote||!(x>=0&&x<=wrap.clientWidth);
    if(!mirrorGuide.hidden)mirrorGuide.style.left=x+'px';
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
      activeBoard=b;history=[];future=[];expanded=false;selected=-1;layerId=0;active='hand';status.textContent='';stampCache=new WeakMap();
      mirror.checked=false;mirrorX=null;pickEpoch++;
      render();sync();
    }
    size();positionMirrorAxis();
  }
  function setMode(key){
    pickEpoch++;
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
    const r=bounds(visibleSketch(activeBoard||{}));if(!r)return;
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
  const validReflection=(p,axis)=>axis===null||(2*axis-p[0]>=0&&2*axis-p[0]<=MAX_COORD);
  const mirroredMasks=new WeakMap();
  function mirrorMask(mask){
    let reflected=mirroredMasks.get(mask);
    if(!reflected){
      const {w,h,a}=mask,bytes=atob(a);
      let flip='';
      for(let y=0;y<h;y++)for(let x=w-1;x>=0;x--)flip+=bytes[y*w+x];
      reflected=Object.freeze({w,h,a:btoa(flip)});
      mirroredMasks.set(mask,reflected);
    }
    return reflected;
  }
  function mirrorStroke(s,axis=null){
    if(axis===null)return null;
    const stamp=s.stamp?mirrorMask(s.stamp):null;
    if((!stamp||stamp.a===s.stamp.a)&&s.points.every(p=>p[0]===axis))return null;
    const result={...s,points:s.points.map(([x,y])=>[2*axis-x,y])};
    if(stamp)result.stamp=stamp;
    if(s.pressure)result.pressure=s.pressure.slice();
    return result;
  }
  function toggleDropper(){
    if(active==='dropper'){setMode(dropperReturn);return;}
    dropperReturn=active==='hand'?'pen':active;
    setMode('dropper');
  }
  let sampleContext=null;
  async function maskHit(s,p,isCurrent){
    // Sample the same decoded PNG that the SVG paints. Its rectangular box
    // is not a hit: an empty stamp hole must reveal an earlier drawing.
    const a=stampRaster(s,true);
    if(!a||p[0]<a.x||p[0]>=a.x+a.width||p[1]<a.y||p[1]>=a.y+a.height)return false;
    try{
      const image=new Image();image.src=a.href;await image.decode();
      if(!isCurrent())return false;
      if(!sampleContext){
        const canvas=document.createElement('canvas');canvas.width=canvas.height=1;
        sampleContext=canvas.getContext('2d',{willReadFrequently:true});
      }
      if(!sampleContext)return false;
      const x=Math.floor((p[0]-a.x)*image.naturalWidth/a.width),y=Math.floor((p[1]-a.y)*image.naturalHeight/a.height);
      sampleContext.clearRect(0,0,1,1);
      sampleContext.drawImage(image,x,y,1,1,0,0,1,1);
      return sampleContext.getImageData(0,0,1,1).data[3]>0;
    }catch(_){return false;}
  }
  function vectorHit(element,p){
    if(!element)return false;
    const point=new DOMPoint(p[0],p[1]);
    const shapes=element.tagName==='g'?element.children:[element];
    for(const shape of shapes){
      const style=getComputedStyle(shape);
      if((style.fill!=='none'&&shape.isPointInFill?.(point))||
         (style.stroke!=='none'&&shape.isPointInStroke?.(point)))return true;
    }
    return false;
  }
  async function pickDrawingColor(p,covered){
    const epoch=++pickEpoch,b=activeBoard,list=b.sketch,arr=list||[];
    const isCurrent=()=>epoch===pickEpoch&&active==='dropper'&&activeBoard===b&&b.sketch===list&&!focusNote;
    const elements=new Map(arr.map((s,i)=>[s,drawn[i]]));
    if(!covered)for(const s of visibleSketch(b).reverse()){
      const r=bounds([s]);
      if(p[0]<r.x||p[0]>r.r||p[1]<r.y||p[1]>r.b)continue;
      const hit=s.stamp?await maskHit(s,p,isCurrent):vectorHit(elements.get(s),p);
      if(!isCurrent())return;
      if(!hit)continue;
      color.value=s.color;setMode(dropperReturn);
      status.textContent=L('dropperColor')+' '+s.color.toUpperCase();return;
    }
    if(isCurrent())status.textContent=L('dropperMiss');
  }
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
       (s.fill||rx<=eps||ry<=eps||outsideInner(p)||outsideInner(q));
    }
    if(s.type==='rect'&&s.fill){
      const inRect=([x,y])=>x>=Math.min(a[0],z[0])&&x<=Math.max(a[0],z[0])&&
        y>=Math.min(a[1],z[1])&&y<=Math.max(a[1],z[1]);
      if(inRect(p)||inRect(q))return true;
    }
    const test=s.type==='rect'?[a,[z[0],a[1]],z,[a[0],z[1]],a]:s.points;
    if(test.length===1)return distance(p,q,a)<=eps;
    return test.some((x,i)=>i>0&&crosses(test[i-1],x,p,q,eps));
  }
  function at(arr,p){for(let i=arr.length-1;i>=0;i--)if((arr[i].layer??0)===layerId&&near(arr[i],p))return i;return -1;}
  function ignore(e){return e.target.closest?.(".fns-canvas-module,.fns-canvas-popup")||window.fnsCanvasModules?.owns()||dock.contains(e.target)||!wrap.contains(e.target)||!activeBoard||active==='hand'||focusNote;}
  function take(e){e.preventDefault();e.stopImmediatePropagation();}
  function start(e){
    if(ignore(e)||e.button!==0)return;
    take(e);if(pen)return;
    if(active==='dropper'){
      pickEpoch++;
      pen={id:e.pointerId,mode:'dropper',client:[e.clientX,e.clientY],covered:!!e.target.closest('.note')};
      try{wrap.setPointerCapture(e.pointerId);}catch(_){}
      return;
    }
    if(!canSee(layerId)){status.textContent=L('layerHidden');return;}
    const p=point(e),arr=strokes();
    const room=MAX_POINTS-arr.reduce((n,s)=>n+s.points.length,0);
    const axis=active==='pen'?mirrorX:null,copies=axis===null?1:2;
    if(!validReflection(p,axis)){status.textContent=L('mirrorLimit');return;}
    if(kinds.has(active)&&(arr.length+copies>MAX_STROKES||room<copies*(active==='pen'?1:2))){status.textContent=L('limit');return;}
    pen={id:e.pointerId,mode:active,old:arr,start:p,last:p,list:arr,stroke:null,
      mirrorX:axis,limit:Math.min(MAX_STROKE_POINTS,Math.floor(room/copies))};
    if(kinds.has(active)){
      const sample={type:active,color:color.value.toLowerCase(),width:Number(width.value),points:active==='pen'?[p]:[p,p]};
      if(layerId)sample.layer=layerId;
      const ink=Number(opacity.value);
      if(ink!==100)sample.opacity=ink;
      if(active==='pen'){
        if(activeStamp){
          sample.tip='stamp';sample.stamp=activeStamp;sample.spacing=currentSpacing();
        }else{
          if(brush.value!=='solid'||tip.value!=='round')sample.brush=brush.value;
          if(tip.value!=='round')sample.tip=tip.value;
        }
        pen.smooth=Number(stabilizer.value);
        if(pressure.checked&&e.pointerType==='pen')sample.pressure=[penForce(e)];
      }
      if((active==='rect'||active==='ellipse')&&fill.checked)sample.fill=true;
      pen.stroke=sample;repaintPreview(sample);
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
      if((pen.list[i].layer??0)!==layerId||!near(pen.list[i],prev,p))continue;
      if(pen.list===pen.old)pen.list=pen.old.slice();
      pen.list.splice(i,1);drawn.splice(i,1)[0]?.remove();
      if(tap)break;
    }
  }
  const penForce=e=>integer(Math.round(e.pressure*100),1,100)?Math.round(e.pressure*100):50;
  function drag(e,final=false){
    if(!pen||e.pointerId!==pen.id)return;
    take(e);
    if(pen.mode==='dropper'){
      if(Math.hypot(e.clientX-pen.client[0],e.clientY-pen.client[1])>9)pen.moved=true;
      return;
    }
    let p=point(e);
    if(pen.mode==='erase'){eraseAt(p);return;}
    if(pen.mode==='select'){
      if(pen.index<0)return;
      // Clamp one translation, not each point: crossing an edge must not
      // flatten the drawing. Preview on the existing SVG; copy only on commit.
      const {x,y,r,b}=pen.box,w=pen.old[pen.index].width;
      pen.dx=Math.max(-x-w,Math.min(MAX_COORD-r+w,p[0]-pen.start[0]));
      pen.dy=Math.max(-y-w,Math.min(MAX_COORD-b+w,p[1]-pen.start[1]));
      const move='translate('+pen.dx+' '+pen.dy+')';
      drawn[pen.index]?.setAttribute('transform',move);
      highlight.setAttribute('transform',move);return;
    }
    if(pen.mode==='pen'){
      const last=pen.stroke.points.at(-1);
      if(pen.stroke.points.length>=pen.limit){status.textContent=L('limit');return;}
      if(!final&&pen.smooth){
        const mix=(100-pen.smooth)/100;
        p=last.map((n,i)=>clamp(n+(p[i]-n)*mix));
      }
      if(Math.hypot(p[0]-last[0],p[1]-last[1])<Math.max(1,1.5/zoom))return;
      if(!validReflection(p,pen.mirrorX)){status.textContent=L('mirrorLimit');return;}
      pen.stroke.points.push(p);
      if(pen.stroke.pressure)pen.stroke.pressure.push(final&&e.pressure===0?pen.stroke.pressure.at(-1):penForce(e));
    }else pen.stroke.points[1]=p;
    repaintPreview(pen.stroke);
  }
  function end(e,abort){
    if(!pen||(e&&e.pointerId!==pen.id))return;
    if(e){if(!abort)drag(e,true);else take(e);}
    const last=pen;pen=null;
    if(previewFrame){cancelAnimationFrame(previewFrame);previewFrame=0;}
    try{if(wrap.hasPointerCapture(last.id))wrap.releasePointerCapture(last.id);}catch(_){}
    preview.replaceChildren();
    if(last.mode==='dropper'){
      if(!abort&&!last.moved&&e)void pickDrawingColor(toBoard(e),last.covered);
      return;
    }
    if(last.mode==='select'&&last.index>=0){
      drawn[last.index]?.removeAttribute('transform');highlight.removeAttribute('transform');
      if(!abort&&(last.dx||last.dy)){
        const s=last.old[last.index];
        last.list=last.old.slice();
        last.list[last.index]={...s,points:s.points.map(([x,y])=>[x+last.dx,y+last.dy])};
      }
    }
    if(abort){if(last.mode==='erase'&&last.list!==last.old)render();return;}
    if(last.stroke){
      const reflected=mirrorStroke(last.stroke,last.mirrorX);
      last.list=reflected?[...last.old,last.stroke,reflected]:[...last.old,last.stroke];
    }
    record(last.old,last.list,last.index);
  }
  function cancelGesture(){pickEpoch++;if(pen)end(null,true);}
  // The wrap's pinch recognizer runs first and takes over multi-touch input.
  wrap.addEventListener('pointerdown',start,{capture:true,passive:false});
  document.addEventListener('pointermove',drag,{capture:true,passive:false});
  document.addEventListener('pointerup',e=>end(e,false),{capture:true,passive:false});
  document.addEventListener('pointercancel',e=>end(e,true),{capture:true,passive:false});
  wrap.addEventListener('lostpointercapture',e=>{if(e.target===wrap)end(e,true);});
  window.addEventListener('blur',cancelGesture);
  window.addEventListener('resize',positionMirrorAxis);
  document.addEventListener('visibilitychange',()=>{if(document.hidden)cancelGesture();});
  linkBtn.addEventListener('click',()=>{if(linkMode&&active!=='hand')setMode('hand');});
  document.addEventListener('dblclick',e=>{if(!ignore(e))take(e);},true);
  function dismiss(){
    if(!activeBoard||focusNote||document.querySelector('dialog[open],#themePanel.show,#cpick.show'))return false;
    if(!brushPane.hidden){brushPane.hidden=true;brushToggle.focus({preventScroll:true});sync();return true;}
    if(!layerPane.hidden){layerPane.hidden=true;layerToggle.focus({preventScroll:true});sync();return true;}
    if(active!=='hand'){setMode('hand');return true;}
    if(expanded){expanded=false;sync();return true;}return false;
  }
  window.fnsWin.onBack(dismiss);
  document.addEventListener('keydown',e=>{
    if(window.fnsCanvasModules?.owns()||e.target.closest?.('.fns-canvas-module,.fns-canvas-popup'))return;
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
    const key={KeyV:'select',KeyH:'hand',KeyP:'pen',KeyL:'line',KeyR:'rect',KeyO:'ellipse',KeyE:'erase',KeyI:'dropper'}[e.code];
    if(key){e.preventDefault();if(key==='dropper')toggleDropper();else setMode(key);}
  },true);
  new MutationObserver(updateBoard).observe(document.body,{attributes:true,attributeFilter:['class']});
  new MutationObserver(updateBoard).observe(board,{attributes:true,attributeFilter:['style'],childList:true});
  new MutationObserver(updateBoard).observe(logo,{characterData:true,childList:true,subtree:true});
  new MutationObserver(labelTools).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  window.fnsSketch=Object.freeze({clean,bounds,cleanLayers,visibleSketch,current:()=>target()?.sketch||[],currentLayers:()=>target()?.sketchLayers,currentBrush,currentStamp:()=>activeStamp,currentSpacing,boardChanged:updateBoard,cancelGesture});
  sync();
})();

/* The shared, offline design studio. Only validated theme values become CSS. */
(() => {
  'use strict';
  const C=window.fnsThemeCore, root=document.documentElement;
  if(!C)return;
  const site={
    ru:{
      launch:'Оформление FNS',title:'Твой стиль',subtitle:'Меняй вид приложения и сразу смотри результат.',
      presets:'Готовые темы',classic:'Классический FNS',midnight:'Полночь',lavender:'Лаванда',paper:'Бумага',ocean:'Океан',forest:'Лес',
      palette:'Палитра',base:'Фон приложения',panel:'Панели',card:'Карточки',text:'Основной текст',muted:'Подписи',
      accent:'Акцент',onAccent:'Текст кнопок',border:'Рамки',thread:'Нити на доске',note:'Бумага по умолчанию',
      layout:'Шрифт и форма',font:'Шрифт',system:'Системный',montserrat:'Montserrat',serif:'С засечками',mono:'Моноширинный',
      density:'Плотность',normal:'Обычная',compact:'Компактная',roomy:'Свободная',radius:'Скругление',textScale:'Размер текста',
      texture:'Рисунок доски',none:'Без рисунка',dots:'Точки',grid:'Сетка',wall:'Фоновое изображение',overlay:'Затемнение фото',
      choose:'Выбрать фото',remove:'Убрать фото',profiles:'Мои темы',themeName:'Название темы',newProfile:'Выбери тему',
      saveProfile:'В коллекцию',removeProfile:'Убрать из коллекции',transfer:'Перенос оформления',
      transferHint:'Файл переносит оформление и выбранное фото, но не заметки и пароли. Работает на Android, Windows и Linux.',
      export:'Экспорт темы',import:'Импорт темы',cancel:'Отмена',apply:'Применить',invalid:'Не удалось прочитать тему или изображение.',
      badContrast:'Некоторые цвета могут читаться плохо. Проверь основной текст и текст кнопок.',
      saved:'Оформление сохранено.',tooMany:'Не удалось сохранить профиль. Проверь название и количество тем.',pending:'Подготовка…',
      custom:'Моя тема',noteHint:'Цвета отдельных заметок останутся как есть. Классический вариант вернёт прежний вид.'
    },
    en:{
      launch:'FNS appearance',title:'Make it yours',subtitle:'Change the app and see your edits live.',
      presets:'Ready-made themes',classic:'Classic FNS',midnight:'Midnight',lavender:'Lavender',paper:'Paper',ocean:'Ocean',forest:'Forest',
      palette:'Colours',base:'App background',panel:'Panels',card:'Cards',text:'Main text',muted:'Secondary text',
      accent:'Accent',onAccent:'Button text',border:'Borders',thread:'Board threads',note:'Default paper',
      layout:'Type and shape',font:'Font',system:'System',montserrat:'Montserrat',serif:'Serif',mono:'Monospace',
      density:'Density',normal:'Normal',compact:'Compact',roomy:'Roomy',radius:'Roundness',textScale:'Text size',
      texture:'Board texture',none:'None',dots:'Dots',grid:'Grid',wall:'Background image',overlay:'Image dimming',
      choose:'Choose photo',remove:'Remove photo',profiles:'My themes',themeName:'Theme name',newProfile:'Pick a saved theme',
      saveProfile:'Save to collection',removeProfile:'Remove from collection',transfer:'Move your themes',
      transferHint:'Theme files include your chosen photo, not notes or passwords. Use them on Android, Windows or Linux.',
      export:'Export theme',import:'Import theme',cancel:'Cancel',apply:'Apply',invalid:'Could not read the theme or image.',
      badContrast:'Some colours may be hard to read. Check the main text and button text.',
      saved:'Appearance saved.',tooMany:'Could not save this profile. Check the theme name and collection size.',pending:'Preparing…',
      custom:'My theme',noteHint:'Individual note colours stay as they are. Switch to Classic to restore the previous look.'
    }
  };
  const labels=()=>site[document.documentElement.lang]||site.en;
  const L=k=>labels()[k]||k;
  const tones=['base','panel','card','text','muted','accent','onAccent','border','thread','note'];
  const settings={font:['system','montserrat','serif','mono'],density:['compact','normal','roomy'],texture:['none','dots','grid']};
  const faces={system:'system-ui,sans-serif',montserrat:'Montserrat,system-ui,sans-serif',serif:'Georgia,serif',mono:'ui-monospace,monospace'};
  const ranges={textScale:[85,135,1,'%'],radius:[0,28,1,'px'],overlay:[0,100,1,'%']};
  const el=(tag,id=null,cls=null)=>{const a=document.createElement(tag);if(id)a.id=id;if(cls)a.className=cls;return a;};
  const words=[];
  const tr=(node,key)=>{words.push([node,key]);node.textContent=L(key);return node;};
  const button=(key,fn,id=null)=>{
    const b=el('button',id);b.type='button';tr(b,key);b.addEventListener('click',fn);return b;
  };
  const launch=button('launch',open,'fnsThemeLaunch');launch.className='btn dim2';
  document.getElementById('setT').after(launch);
  const fields={}; const colors={}; const presets={};
  let draft=null, editing=null, working=false, committing=false, epoch=0, rendered=null, installed=null;
  let ui;
  const defaultState=()=>({active:null,profiles:[]});
  function stored(){
    try{return C.normalizeState(db?.settings?.designTheme);}catch(_){return defaultState();}
  }
  function clone(t){return t===null?null:JSON.parse(JSON.stringify(t));}
  function custom(){return draft || (draft=clone(C.presets.midnight));}
  function safe(t){return t===null?null:C.normalizeTheme({...t,name:t.name?.trim()||L('custom')});}
  function luminance(hex){
    const c=hex.slice(1).match(/../g).map(s=>{const v=parseInt(s,16)/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});
    return .2126*c[0]+.7152*c[1]+.0722*c[2];
  }
  function contrast(a,b){const x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05);}
  function ink(hex){return contrast(hex,'#ffffff')>=contrast(hex,'#131020')?'#ffffff':'#131020';}
  function css(k,v){if(v==null)root.style.removeProperty('--fns-design-'+k);else root.style.setProperty('--fns-design-'+k,v);}
  const props=[...tones.map(t=>t==='onAccent'?'on-accent':t),'radius','scale','font','gap','row','scheme','photo','tint','board-pattern','note-ink','rules'];
  function display(theme){
    const t=safe(theme);rendered=t;root.toggleAttribute('data-fns-design-photo',!!t?.background);
    if(!t){delete root.dataset.fnsDesign;delete root.dataset.fnsDensity;for(const k of props)css(k,null);}
    else {
      root.dataset.fnsDesign='custom';root.dataset.fnsDensity=t.density;
      for(const k of tones)css(k==='onAccent'?'on-accent':k,t.colors[k]);
      css('radius',t.radius+'px');css('scale',String(t.textScale/100));css('font',faces[t.font]);
      css('gap',{compact:'6px',normal:'11px',roomy:'17px'}[t.density]);
      css('row',{compact:'68px',normal:'84px',roomy:'106px'}[t.density]);
      css('scheme',luminance(t.colors.base)>.34?'light':'dark');
      css('photo',t.background?'url("'+t.background+'")':null);
      css('tint',t.background?'rgba(0,0,0,'+t.overlay/100+')':'transparent');
      css('note-ink',ink(t.colors.note));
      css('rules','repeating-linear-gradient(to bottom,transparent 0 38px,color-mix(in srgb,var(--des-note) 82%,var(--fns-design-note-ink)) 38px 39px)');
      const cell='color-mix(in srgb,'+t.colors.border+' 55%,transparent)';
      css('board-pattern',t.texture==='dots'?'radial-gradient('+cell+' 1.1px,transparent 1.7px)':
        t.texture==='grid'?'linear-gradient('+cell+' 1px,transparent 1px),linear-gradient(90deg,'+cell+' 1px,transparent 1px)':'none');
    }
    if(typeof applyThread==='function'&&db)applyThread();
  }
  function section(key,parent,wide=false){
    const a=el('section',null,'dt-card'+(wide?' dt-wide':''));a.append(tr(el('h3'),key));parent.append(a);return a;
  }
  function setting(key,control,host){
    const r=el('label',null,'dt-control');r.append(tr(el('span'),key),control);host.append(r);
    return r;
  }
  function range(key,host){
    const a=el('input');a.type='range';a.dataset.themeField=key;
    [a.min,a.max,a.step]=ranges[key].slice(0,3);
    const row=setting(key,a,host);const o=el('output');row.insertBefore(o,a);row.classList.add('dt-range');
    fields[key]={input:a,out:o};
    a.addEventListener('input',()=>{custom()[key]=Number(a.value);o.textContent=a.value+ranges[key][3];changed();});
  }
  function fileControl(id,type,accept,host,onFile){
    const wrap=el('div',id,'dt-actions'),f=el('input');f.type='file';f.accept=accept;f.hidden=true;
    const b=button(type,()=>f.click());wrap.append(b,f);host.append(wrap);
    f.addEventListener('change',()=>{const file=f.files?.[0];f.value='';if(file)onFile(file);});return wrap;
  }
  function build(){
    const d=el('dialog','fnsThemeDialog');d.setAttribute('aria-labelledby','fnsThemeTitle');
    const head=el('div',null,'dt-head'),title=el('div');title.append(tr(el('span',null,'dt-kicker'),'launch'),tr(el('h2','fnsThemeTitle'),'title'));
    head.append(title,button('cancel',discard,'fnsThemeCancel'));d.append(head);
    const body=el('div',null,'dt-body');d.append(body);
    const pre=section('presets',body,true),choices=el('div',null,'dt-presets');
    pre.append(tr(el('p'),'subtitle'),choices);
    presets.classic=button('classic',()=>{draft=null;refresh();},'fnsThemeClassic');
    choices.append(presets.classic);
    for(const key of Object.keys(C.presets)){
      const b=button(key,()=>{draft=clone(C.presets[key]);refresh();});b.dataset.themePreset=key;presets[key]=b;choices.append(b);
    }
    const palette=section('palette',body), grid=el('div',null,'dt-palette');
    palette.append(grid);const warn=tr(el('p',null,'dt-warning'),'badContrast');palette.append(warn);
    for(const key of tones){
      const a=el('input');a.type='color';a.dataset.themeColor=key;colors[key]=a;setting(key,a,grid);
      a.addEventListener('input',()=>{custom().colors[key]=a.value;changed();});
    }
    const shape=section('layout',body);
    for(const [key,options] of Object.entries(settings)){
      const s=el('select');s.dataset.themeField=key;fields[key]={input:s};
      for(const value of options){const o=tr(el('option'),value);o.value=value;s.append(o);}
      s.addEventListener('change',()=>{custom()[key]=s.value;changed();});setting(key,s,shape);
    }
    for(const key of ['radius','textScale'])range(key,shape);
    shape.append(tr(el('p'),'noteHint'));
    const photo=section('wall',body), picture=el('div',null,'dt-backdrop-preview');photo.append(picture);
    range('overlay',photo);
    const pa=fileControl('fnsThemeBackground','choose','image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp',photo,loadPhoto);
    const remove=button('remove',()=>{if(draft){draft.background=null;refresh();}});pa.append(remove);
    const collection=section('profiles',body);
    const name=el('input','fnsThemeName');name.type='text';name.maxLength=48;name.autocomplete='off';
    name.addEventListener('input',()=>{custom().name=name.value;});
    const saveLine=el('div',null,'dt-title-field');saveLine.append(name,button('saveProfile',saveProfile,'fnsThemeSaveProfile'));
    const line=el('div',null,'dt-profile-line'), picker=el('select','fnsThemeProfiles');
    picker.addEventListener('change',()=>{const p=editing.profiles.find(x=>x.id===picker.value);if(p){draft=clone(p.theme);refresh(p.id);}});
    line.append(picker,button('removeProfile',removeProfile,'fnsThemeRemoveProfile'));collection.append(saveLine,line);
    const transfer=section('transfer',body,true), media=el('div',null,'dt-actions');transfer.append(tr(el('p'),'transferHint'),media);
    fileControl('fnsThemeImport','import','.json,.txt,.fns-theme,application/json,text/plain',media,loadTheme);
    media.append(button('export',exportTheme,'fnsThemeExport'));
    const foot=el('div',null,'dt-foot'),status=el('output','fnsThemeStatus');status.setAttribute('role','status');
    const apply=button('apply',commit,'fnsThemeApply');
    foot.append(status,apply);d.append(foot);
    d.addEventListener('cancel',e=>{e.preventDefault();discard();});
    d.addEventListener('close',()=>{if(editing)cancelState();});
    document.body.append(d);
    ui={d,warn,picture,remove,name,picker,status,apply};
  }
  function updateLabels(){
    for(const [node,key] of words)node.textContent=L(key);
    if(ui){ui.name.placeholder=L('themeName');ui.name.setAttribute('aria-label',L('themeName'));ui.picker.setAttribute('aria-label',L('profiles'));}
  }
  function notice(k){ui.status.textContent=k?L(k):'';}
  function busy(on){
    working=on;ui.apply.disabled=on;
    document.getElementById('fnsThemeExport').disabled=on||!draft;
    document.getElementById('fnsThemeSaveProfile').disabled=on;
  }
  function changed(){
    try{display(draft);ui.warn.hidden=!draft||
      Math.min(contrast(draft.colors.text,draft.colors.base),contrast(draft.colors.text,draft.colors.card),
        contrast(draft.colors.text,draft.colors.panel),contrast(draft.colors.onAccent,draft.colors.accent))>=4.5;
      const active=rendered&&!rendered.background?JSON.stringify(rendered):null;
      for(const [key,b] of Object.entries(presets))b.setAttribute('aria-pressed',String(key==='classic'?!draft:
        active!==null&&active===JSON.stringify(C.normalizeTheme(C.presets[key]))));
      document.getElementById('fnsThemeExport').disabled=working||!draft;
    }catch(_){notice('invalid');}
  }
  function refresh(id=''){
    const t=draft||C.presets.midnight;
    for(const key of tones)colors[key].value=t.colors[key];
    for(const [key,f] of Object.entries(fields)){f.input.value=t[key];if(f.out)f.out.textContent=t[key]+ranges[key][3];}
    ui.name.value=draft?.name||'';
    ui.picture.style.backgroundImage=t.background?'url("'+t.background+'")':'none';ui.picture.hidden=!t.background;
    ui.remove.disabled=!t.background;
    ui.picker.replaceChildren(new Option(L('newProfile'),''));
    for(const p of editing.profiles)ui.picker.add(new Option(p.name,p.id));
    ui.picker.value=id;
    document.getElementById('fnsThemeRemoveProfile').disabled=!ui.picker.value;
    notice('');changed();
  }
  function open(){
    if(!started||!db)return;
    if(!ui)build();
    editing=stored();draft=clone(editing.active);epoch++;
    updateLabels();busy(false);refresh();
    document.getElementById('themePanel').classList.remove('show');
    if(!ui.d.open)ui.d.showModal();
  }
  function cancelState(){epoch++;editing=null;draft=null;display(stored().active);if(started)(document.body.classList.contains('inhub')?document.getElementById('themeBtnHub'):document.getElementById('navToggle'))?.focus({preventScroll:true});}
  function discard(){if(!ui?.d.open)return false;if(committing)return true;cancelState();ui.d.close();return true;}
  window.fnsWin.onBack(discard);
  async function commit(){
    if(working||!editing)return;
    let active;
    try{active=safe(draft);}catch(_){notice('invalid');return;}
    const before=stored(), generation=epoch;
    let updated;try{updated=C.normalizeState({active,profiles:editing.profiles});}catch(_){notice('tooMany');return;}
    if(active===null&&!updated.profiles.length)delete db.settings.designTheme;else db.settings.designTheme=updated;
    persistDb();busy(true);committing=true;
    try{
      await flushDb();
      if(generation!==epoch)return;
      editing=null;draft=null;installed=updated.active;display(installed);ui.d.close();
    }catch(_){
      if(generation!==epoch)return;
      db.settings.designTheme=before;persistDb();notice('invalid');
    }finally{committing=false;if(generation===epoch)busy(false);}
  }
  function saveProfile(){
    if(working||!editing)return;
    const name=ui.name.value.trim()||draft?.name||L('custom');
    const p=editing.profiles.find(x=>x.name===name);
    const id=p?.id||'theme-'+(globalThis.crypto?.randomUUID?.()||Date.now().toString(36));
    try{
      draft={...custom(),name};editing=C.saveProfile(editing,id,name,safe(draft));refresh(id);
      if(!editing.profiles.some(x=>x.id===id))notice('tooMany');
    }catch(_){notice('tooMany');}
  }
  function removeProfile(){
    if(!editing||!ui.picker.value)return;
    editing=C.removeProfile(editing,ui.picker.value);refresh();
  }
  async function loadPhoto(f){
    if(working||!editing)return;
    const g=epoch;busy(true);notice('pending');
    let url;
    try{
      if(f.size>16*1024*1024||!(/^(?:image\/(?:png|jpeg|webp))$/.test(f.type)||(!f.type&&/\.(?:png|jpe?g|webp)$/i.test(f.name))))throw Error();
      const source=C.sourceImageInfo(new Uint8Array(await f.slice(0,C.MAX_SOURCE_HEADER).arrayBuffer()));
      if(!source || (f.type&&f.type!==source.mime))throw Error();
      if(g!==epoch||!editing)return;
      url=URL.createObjectURL(f);const image=new Image();
      await new Promise((ok,no)=>{const timer=setTimeout(no,8000);image.onload=()=>{clearTimeout(timer);ok();};image.onerror=()=>{clearTimeout(timer);no();};image.src=url;});
      const w=image.naturalWidth,h=image.naturalHeight;if(!w||!h||w*h>32e6)throw Error();
      if(g!==epoch||!editing)return;
      const cap=C.MAX_IMAGE_BYTES||320*1024;
      for(const length of [1600,1200,900,650]){
        const s=Math.min(1,length/Math.max(w,h)), canvas=el('canvas');
        canvas.width=Math.max(1,Math.round(w*s));canvas.height=Math.max(1,Math.round(h*s));
        const ctx=canvas.getContext('2d');ctx.fillStyle=custom().colors.base;ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0,canvas.width,canvas.height);
        for(const q of [.86,.73,.60]){
          const bg=canvas.toDataURL('image/jpeg',q);
          if(Math.floor((bg.length-23)*3/4)>cap)continue;
          if(g!==epoch||!editing)return;
          draft=safe({...custom(),background:bg});refresh();return;
        }
      }
      throw Error();
    }catch(_){if(g===epoch)notice('invalid');}
    finally{if(url)URL.revokeObjectURL(url);if(g===epoch)busy(false);}
  }
  function unwrap(text){
    const clean=text.replace(/^\uFEFF/,'').trim();
    return /^FNS Theme\r?\n/.test(clean)?clean.replace(/^FNS Theme\r?\n/,'').trim():clean;
  }
  async function loadTheme(file){
    if(working||!editing)return;
    const g=epoch;busy(true);notice('pending');
    try{
      if(!file.size||file.size>524288)throw Error();
      const value=C.parseTheme(unwrap(await file.text()));
      if(g!==epoch||!editing)return;
      draft=value;refresh();
    }catch(_){if(g===epoch)notice('invalid');}
    finally{if(g===epoch)busy(false);}
  }
  async function exportTheme(){
    if(working||!editing)return;
    const g=epoch;busy(true);
    try{
      // The portable theme is data, never script or CSS. TXT uses the same
      // save dialog on all three native hosts; browser mode gets raw JSON.
      const text=JSON.stringify(JSON.parse(C.serializeTheme(draft)));
      if(new Blob([text]).size>500000)throw Error();
      if(window.fnsWin.native){
        const html='<pre>'+text.replace(/[&<>]/g,t=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[t]))+'</pre>';
        await window.fnsWin.export('FNS.fns-theme',{title:'FNS Theme',notes:[{html}]},'txt');
      }else{
        const a=el('a'),url=URL.createObjectURL(new Blob([text],{type:'application/json'}));
        a.href=url;a.download='FNS.fns-theme.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
      }
    }catch(_){if(g===epoch)notice('invalid');}
    finally{if(g===epoch)busy(false);}
  }
  window.fnsDesign=Object.freeze({
    refresh(){updateLabels();if(db){installed=stored().active;display(installed);}},
    thread(){return rendered?.colors.thread||null;},
    browserPalette(){const c=installed?.colors;return c?[c.base,c.panel,c.accent]:['','',''];}
  });
  const locale=new MutationObserver(updateLabels);
  locale.observe(root,{attributes:true,attributeFilter:['lang']});
})();

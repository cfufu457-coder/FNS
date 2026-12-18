/* Device-local workspace backdrop. Separate from notes, backups and themes. */
(() => {
  'use strict';
  if(window.fnsWin.desktopSlim)return; // Keep wallpaper records; do not activate them in the desktop workspace.
  const desktop=window.fnsWin.platform==='windows',web=!window.fnsWin.native;
  const supportsMedia=desktop||web;
  // Built-ins always work, including where original custom media is not
  // supported. Theme Studio's separate local photo control is unmodified.
  const PRESETS=['','arctic','dunes','tide','moss','orbit','twilight'];
  const DESKTOP='desktop',CHOICES=desktop?[...PRESETS,DESKTOP]:PRESETS;
  const desktopCopy={
    ru:['За окном','Показывает рабочий стол и другие окна, если Windows поддерживает эффект. Своё фото или видео сохранится.'],
    en:['Behind the window','Shows the desktop and other windows when Windows supports it. Your photo or video is kept.'],
    be:['За акном','Паказвае працоўны стол і іншыя вокны, калі Windows падтрымлівае эфект. Сваё фота ці відэа захоўваецца.'],
    de:['Hinter dem Fenster','Zeigt den Desktop und andere Fenster, wenn Windows den Effekt unterstützt. Eigene Medien bleiben erhalten.'],
    fr:['Derrière la fenêtre','Affiche le Bureau et les autres fenêtres si Windows le permet. Votre photo ou vidéo est conservée.'],
    zh:['透视窗后','Windows 支持时显示桌面及其他窗口。自选照片或视频会保留。'],
    hi:['विंडो के पीछे','Windows के समर्थन पर डेस्कटॉप और अन्य विंडो दिखती हैं। आपकी फ़ोटो या वीडियो बनी रहती है।'],
    ja:['ウィンドウの向こう','Windows が対応している場合、デスクトップとほかのウィンドウが見えます。保存した写真や動画は残ります。']
  };
  const presetCopy={
    ru:['Готовый фон','Из оформления','Арктика','Дюны','Прилив','Мох','Орбита','Сумерки','Свои фото и видео показываются поверх выбранного фона.'],
    en:['Built-in background','Theme default','Arctic','Dunes','Tide','Moss','Orbit','Twilight','Your own photos and videos take priority over the selected background.'],
    be:['Убудаваны фон','З афармлення','Арктыка','Дзюны','Прыліў','Мох','Арбіта','Змярканне','Свае фота і відэа паказваюцца замест выбранага фону.'],
    de:['Vorgabe','Designstandard','Arktis','Dünen','Gezeiten','Moos','Orbit','Dämmerung','Eigene Fotos und Videos haben Vorrang.'],
    fr:['Fond intégré','Fond du thème','Arctique','Dunes','Marée','Mousse','Orbite','Crépuscule','Vos photos et vidéos personnelles sont prioritaires.'],
    zh:['内置背景','主题默认','冰原','沙丘','潮汐','苔藓','轨道','暮色','自选照片和视频优先显示。'],
    hi:['बिल्ट-इन पृष्ठभूमि','थीम की पृष्ठभूमि','आर्कटिक','टीले','ज्वार','काई','कक्षा','साँझ','आपकी अपनी फ़ोटो और वीडियो पहले दिखाई देते हैं।'],
    ja:['組み込み背景','テーマの既定','北極','砂丘','潮','苔','軌道','夕暮れ','自分の写真や動画が優先されます。']
  };
  const strings={
    ru:['Свой фон','Выбрать файл…','Убрать фон','JPG, PNG, WebP, GIF, MP4 или WebM до 32 МБ. Хранится на этом устройстве. Видео без звука.','Фон сохранён.','Фон убран.','Файл не поддерживается, слишком большой или видео не воспроизводится.','Не удалось сохранить фон на этом устройстве.','Анимация скрыта: включено уменьшение движения.'],
    en:['Custom background','Choose file…','Remove background','JPG, PNG, WebP, GIF, MP4 or WebM, up to 32 MB. Stored on this device. Video is muted.','Background saved.','Background removed.','This file is unsupported, too large, or cannot play.','Could not save the background on this device.','Animation hidden by reduced motion settings.'],
    be:['Свой фон','Выбраць файл…','Прыбраць фон','JPG, PNG, WebP, GIF, MP4 ці WebM да 32 МБ. Толькі на гэтай прыладзе. Відэа без гуку.','Фон захаваны.','Фон прыбраны.','Файл не падтрымліваецца, завялікі ці не прайграецца.','Не ўдалося захаваць фон.','Анімацыя схаваная наладамі руху.'],
    de:['Eigener Hintergrund','Datei auswählen…','Hintergrund entfernen','JPG, PNG, WebP, GIF, MP4 oder WebM bis 32 MB. Nur auf diesem Gerät. Videos sind stumm.','Hintergrund gespeichert.','Hintergrund entfernt.','Datei nicht unterstützt, zu groß oder nicht abspielbar.','Hintergrund konnte nicht gespeichert werden.','Animation durch Bewegungseinstellung ausgeblendet.'],
    fr:['Arrière-plan personnalisé','Choisir un fichier…','Retirer le fond','JPG, PNG, WebP, GIF, MP4 ou WebM jusqu’à 32 Mo. Sur cet appareil uniquement. Vidéo muette.','Arrière-plan enregistré.','Arrière-plan retiré.','Fichier non pris en charge, trop volumineux ou illisible.','Impossible d’enregistrer le fond.','Animation masquée par les réglages de mouvement.'],
    zh:['自定义背景','选择文件…','移除背景','JPG、PNG、WebP、GIF、MP4 或 WebM，最大 32 MB。仅保存在本机。视频静音。','背景已保存。','背景已移除。','文件不受支持、过大或无法播放。','无法保存背景。','已按减少动态效果设置隐藏动画。'],
    hi:['अपनी पृष्ठभूमि','फ़ाइल चुनें…','पृष्ठभूमि हटाएँ','JPG, PNG, WebP, GIF, MP4 या WebM, 32 MB तक। इसी डिवाइस पर। वीडियो मूक है।','पृष्ठभूमि सहेजी गई।','पृष्ठभूमि हटाई गई।','फ़ाइल असमर्थित है, बहुत बड़ी है या नहीं चलती।','पृष्ठभूमि सहेजी नहीं जा सकी।','कम गति की सेटिंग से ऐनिमेशन छिपा है।'],
    ja:['カスタム背景','ファイルを選択…','背景を削除','32 MB までの JPG、PNG、WebP、GIF、MP4、WebM。この端末にのみ保存。動画は無音。','背景を保存しました。','背景を削除しました。','非対応、サイズ超過、または再生できないファイルです。','背景を保存できませんでした。','動きの軽減設定に従いアニメーションを非表示にしました。']
  };
  const MAX=32_000_000,root=document.documentElement;
  const reduce=matchMedia('(prefers-reduced-motion: reduce), (forced-colors: active)');
  const el=(name,id)=>{const n=document.createElement(name);if(id)n.id=id;return n;};
  const layer=el('div','fnsWallpaperLayer');layer.setAttribute('aria-hidden','true');
  document.getElementById('bgGrad').append(layer);
  const section=el('section','fnsWallpaperControls'),heading=el('h5','fnsWallpaperHeading');
  section.setAttribute('aria-labelledby',heading.id);
  const presetRow=el('div'),presetLabel=el('label','fnsWallpaperPresetLabel'),
    preset=el('select','fnsWallpaperPreset'),presetHelp=el('p','fnsWallpaperPresetHelp');
  presetRow.className='fns-wallpaper-presets';presetLabel.htmlFor=preset.id;
  preset.setAttribute('aria-describedby',presetHelp.id);
  for(const key of CHOICES)preset.add(new Option('',key));
  presetRow.append(presetLabel,preset);
  const row=el('div'),choose=el('button','fnsWallpaperChoose'),clear=el('button','fnsWallpaperClear');
  const input=el('input','fnsWallpaperFile'),help=el('p'),status=el('p','fnsWallpaperStatus');
  input.type='file';input.hidden=true;
  input.accept='image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,.png,.jpg,.jpeg,.webp,.gif,.mp4,.webm';
  status.setAttribute('role','status');
  for(const b of [choose,clear]){b.type='button';b.className='btn dim2';}
  row.append(choose,clear);section.append(heading,presetRow,presetHelp);
  if(supportsMedia)section.append(row,input,help,status);
  document.getElementById('secApp').before(section);
  root.toggleAttribute('data-fns-wallpaper-loading',supportsMedia);
  layer.hidden=true;
  let current=null,currentKind='',stored=false,busy=true,notice=0,connection=null;
  function selectedPreset(){
    const value=db?.settings?.backgroundPreset;
    return CHOICES.includes(value)?value:'';
  }
  function desktopActive(){
    return selectedPreset()===DESKTOP&&db?.settings?.windowMaterial==='frosted'&&
      db.settings.windowMaterialBackdrop===true;
  }
  function syncPreset(notify=true){
    const value=selectedPreset();
    const before=root.getAttribute('data-fns-background-preset');
    preset.value=value;
    const exposed=desktopActive();
    if(root.hasAttribute('data-fns-background-desktop')!==exposed){
      update(false);
      if(notify)document.dispatchEvent(new Event('fns-wallpaper-change'));
      return;
    }
    // Keep the choice stored even when a personal background is visible.
    const active=value&&value!==DESKTOP&&!root.matches('[data-fns-wallpaper],[data-fns-design-photo]');
    if(active)root.setAttribute('data-fns-background-preset',value);
    else root.removeAttribute('data-fns-background-preset');
    if(notify&&before!==root.getAttribute('data-fns-background-preset'))
      document.dispatchEvent(new Event('fns-wallpaper-change'));
  }
  window.fnsWallpaper=Object.freeze({syncPreset});
  preset.addEventListener('change',()=>{
    const choice=preset.value;
    if(!started||closing||!CHOICES.includes(choice)){syncPreset();return;}
    if(choice===selectedPreset())return;
    if(choice)db.settings.backgroundPreset=choice;
    else delete db.settings.backgroundPreset;
    if(choice===DESKTOP){
      // A Windows-only, deliberate UI gesture, never inferred from an
      // imported preset, a retained image, or the user's previous wallpaper.
      db.settings.windowMaterial='frosted';
      db.settings.windowMaterialBackdrop=true;
    }
    persistDb();update();
  });
  function labels(){
    const lang=(root.lang||'en').split('-')[0];
    const t=strings[lang]||strings.en,copy=presetCopy[lang]||presetCopy.en;
    presetLabel.textContent=copy[0];
    PRESETS.forEach((_,i)=>{preset.options[i].textContent=copy[i+1];});
    const behind=desktopCopy[lang]||desktopCopy.en;
    if(desktop)preset.options[PRESETS.length].textContent=behind[0];
    presetHelp.textContent=selectedPreset()===DESKTOP?behind[1]:copy[8];
    [heading,choose,clear,help].forEach((e,i)=>e.textContent=t[i]);
    status.textContent=notice?t[notice]:reduce.matches&&currentKind==='motion'?t[8]:'';
    choose.disabled=busy;clear.disabled=busy||!stored;
  }
  new MutationObserver(labels).observe(root,{attributes:true,attributeFilter:['lang']});
  const ready=supportsMedia?new Promise((resolve,reject)=>{
    try{
      const req=indexedDB.open('fns-wallpaper-local',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('local');
      req.onerror=req.onblocked=()=>reject(Error('storage'));
      req.onsuccess=()=>{connection=req.result;connection.onversionchange=()=>connection.close();resolve(connection);};
    }catch(e){reject(e);}
  }):null;
  async function io(mode,write){
    const d=await ready;return new Promise((ok,no)=>{
      const tx=d.transaction('local',mode),store=tx.objectStore('local'),cmd=mode==='readonly'?store.get('active'):
        write===null?store.delete('active'):store.put(write,'active');
      tx.oncomplete=()=>ok(cmd.result);tx.onabort=tx.onerror=()=>no(Error('storage'));
    });
  }
  function text(a,i,n){return String.fromCharCode(...a.subarray(i,i+n));}
  async function mediaType(blob){
    if(!(blob instanceof Blob)||blob.size<16||blob.size>MAX)throw Error('input');
    const a=new Uint8Array(await blob.slice(0,512).arrayBuffer());
    if(text(a,0,6)==='GIF87a'||text(a,0,6)==='GIF89a'){
      const w=a[6]+a[7]*256,h=a[8]+a[9]*256;
      if(!w||!h||w*h>4_194_304)throw Error('dimensions');
      return {mime:'image/gif',kind:'motion'};
    }
    if(text(a,4,4)==='ftyp')return {mime:'video/mp4',kind:'video'};
    if(a[0]===0x1a&&a[1]===0x45&&a[2]===0xdf&&a[3]===0xa3&&text(a,0,a.length).includes('webm'))
      return {mime:'video/webm',kind:'video'};
    return {...window.fnsThemeCore.sourceImageInfo(new Uint8Array(await blob.slice(0,window.fnsThemeCore.MAX_SOURCE_HEADER).arrayBuffer())),kind:'image'};
  }
  async function prepare(blob){
    const {mime,kind}=await mediaType(blob);
    const safe=blob.slice(0,blob.size,mime);
    const url=URL.createObjectURL(safe),node=el(kind==='video'?'video':'img');
    if(kind==='video'){node.muted=true;node.defaultMuted=true;node.loop=true;node.playsInline=true;node.preload='metadata';}
    else {node.alt='';node.decoding='async';}
    function dispose(){
      if(kind==='video')node.pause();
      node.remove();node.removeAttribute('src');if(kind==='video')node.load();URL.revokeObjectURL(url);
    }
    try{
      const until=(event,start)=>new Promise((ok,no)=>{
        const settle=fn=>{clearTimeout(timer);node.removeEventListener(event,on);node.removeEventListener('error',off);fn();};
        const on=()=>settle(ok),off=()=>settle(()=>no(Error('decode'))),timer=setTimeout(off,10000);
        node.addEventListener(event,on);node.addEventListener('error',off);start();
      });
      await until(kind==='video'?'loadedmetadata':'load',()=>{node.src=url;});
      const w=node.videoWidth||node.naturalWidth,h=node.videoHeight||node.naturalHeight;
      if(!w||!h||w*h>20*1024*1024||Math.max(w,h)>8192)throw Error('dimensions');
      if(kind==='video'&&(w*h>2_304_000||w>2560||h>2560||!Number.isFinite(node.duration)||node.duration>120))throw Error('duration');
      if(kind==='video'&&node.readyState<2)await until('loadeddata',()=>{node.preload='auto';});
      return {blob:safe,node,kind,dispose,url};
    }catch(e){dispose();throw e;}
  }
  function update(notify=true){
    const showDesktop=desktopActive();
    root.toggleAttribute('data-fns-background-desktop',showDesktop);
    currentKind=current&&current.kind!=='image'?'motion':'';
    const show=!showDesktop&&!!current&&(!currentKind||!reduce.matches);
    const active=root.toggleAttribute('data-fns-wallpaper',show);
    layer.hidden=!active;
    if(current?.kind==='video'){
      if(active&&!document.hidden){
        const playing=current.node;
        playing.play().catch(error=>{
          if(error.name!=='AbortError'&&current?.node===playing&&
             !document.hidden&&!reduce.matches){notice=6;labels();}
        });
      }else current.node.pause();
    }else if(current?.kind==='motion'){
      if(show&&!document.hidden){
        if(!current.node.hasAttribute('src'))current.node.src=current.url;
        if(!current.node.isConnected)layer.append(current.node);
      }else{
        current.node.removeAttribute('src');
        current.node.remove();
      }
    }
    syncPreset(false);
    if(notify)document.dispatchEvent(new Event('fns-wallpaper-change'));
    labels();
  }
  function install(prepared){
    current?.dispose();current=prepared;
    if(current)layer.append(current.node);
    update();
  }
  choose.addEventListener('click',()=>input.click());
  input.addEventListener('change',async()=>{
    const f=input.files[0];input.value='';if(!f||busy)return;
    busy=true;notice=0;labels();let p;
    try{p=await prepare(f);}catch(_){notice=6;}
    if(p){try{
      await io('readwrite',p.blob);stored=true;notice=4;
      if(selectedPreset()===DESKTOP&&started&&!closing){
        delete db.settings.backgroundPreset;persistDb();
      }
      install(p);
    }catch(_){p.dispose();notice=7;}}
    busy=false;labels();
  });
  clear.addEventListener('click',async()=>{
    if(busy)return;busy=true;notice=0;labels();
    try{await io('readwrite',null);stored=false;notice=5;install(null);}catch(_){notice=7;}
    busy=false;labels();
  });
  reduce.addEventListener('change',()=>{notice=0;update();});document.addEventListener('visibilitychange',update);
  window.addEventListener('pagehide',e=>{if(!e.persisted){current?.dispose();connection?.close();}});
  labels();syncPreset(false);
  if(supportsMedia)io('readonly').then(async f=>{
    stored=f!==undefined;
    if(stored)try{install(await prepare(f));}catch(_){notice=6;}
  }).catch(()=>{notice=7;}).finally(()=>{
    busy=false;root.removeAttribute('data-fns-wallpaper-loading');update();
  });
})();

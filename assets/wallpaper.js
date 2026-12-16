/* Device-local workspace backdrop. Separate from notes, backups and themes. */
(() => {
  'use strict';
  const desktop=window.fnsWin.platform==='windows',web=!window.fnsWin.native;
  if(!desktop&&!web)return; // The portable static-photo picker still works on other platforms.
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
  const row=el('div'),choose=el('button','fnsWallpaperChoose'),clear=el('button','fnsWallpaperClear');
  const input=el('input','fnsWallpaperFile'),help=el('p'),status=el('p','fnsWallpaperStatus');
  input.type='file';input.hidden=true;
  input.accept='image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm,.png,.jpg,.jpeg,.webp,.gif,.mp4,.webm';
  status.setAttribute('role','status');
  for(const b of [choose,clear]){b.type='button';b.className='btn dim2';}
  row.append(choose,clear);section.append(heading,row,input,help,status);
  document.getElementById('secApp').before(section);
  layer.hidden=true;
  let current=null,currentKind='',stored=false,busy=true,notice=0,connection=null;
  function labels(){
    const t=strings[(root.lang||'en').split('-')[0]]||strings.en;
    [heading,choose,clear,help].forEach((e,i)=>e.textContent=t[i]);
    status.textContent=notice?t[notice]:reduce.matches&&currentKind==='motion'?t[8]:'';
    choose.disabled=busy;clear.disabled=busy||!stored;
  }
  new MutationObserver(labels).observe(root,{attributes:true,attributeFilter:['lang']});
  const ready=new Promise((resolve,reject)=>{
    try{
      const req=indexedDB.open('fns-wallpaper-local',1);
      req.onupgradeneeded=()=>req.result.createObjectStore('local');
      req.onerror=req.onblocked=()=>reject(Error('storage'));
      req.onsuccess=()=>{connection=req.result;connection.onversionchange=()=>connection.close();resolve(connection);};
    }catch(e){reject(e);}
  });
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
  function update(){
    currentKind=current&&current.kind!=='image'?'motion':'';
    const show=!!current&&(!currentKind||!reduce.matches);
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
    document.dispatchEvent(new Event('fns-wallpaper-change'));labels();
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
    if(p){try{await io('readwrite',p.blob);stored=true;notice=4;install(p);}catch(_){p.dispose();notice=7;}}
    busy=false;labels();
  });
  clear.addEventListener('click',async()=>{
    if(busy)return;busy=true;notice=0;labels();
    try{await io('readwrite',null);stored=false;notice=5;install(null);}catch(_){notice=7;}
    busy=false;labels();
  });
  reduce.addEventListener('change',()=>{notice=0;update();});document.addEventListener('visibilitychange',update);
  window.addEventListener('pagehide',e=>{if(!e.persisted){current?.dispose();connection?.close();}});
  labels();
  io('readonly').then(async f=>{
    stored=f!==undefined;
    if(stored)try{install(await prepare(f));}catch(_){notice=6;}
  }).catch(()=>{notice=7;}).finally(()=>{busy=false;labels();});
})();

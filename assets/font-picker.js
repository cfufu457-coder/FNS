/* Note and board-title typography. The interface itself keeps the original
   Montserrat controls. A custom typeface is imported from a file, validated
   by the current WebView, and stored with the workspace as data, not CSS. */
(() => {
  const maxBytes=4*1024*1024;
  const choices=['classic','modern','note-serif','note-sans','note-mono'];
  const labels={
    ru:['Шрифт заметок','Рукописный (Caveat)','Геометрический (Montserrat)','С засечками','Без засечек','Моноширинный','Импорт шрифта','Скачать шрифты','Удалить импортированный','Выбери файл .ttf, .otf, .woff или .woff2 до 4 МиБ.','Скачай шрифт в браузере. Если он в ZIP, распакуй и импортируй файл шрифта.','Этот файл не удалось загрузить. Текущий шрифт не изменён.'],
    be:['Шрыфт нататак','Рукапісны (Caveat)','Геаметрычны (Montserrat)','З засечкамі','Без засечак','Монашырынны','Імпарт шрыфту','Спампаваць шрыфты','Выдаліць імпартаваны','Абяры файл .ttf, .otf, .woff ці .woff2 да 4 МіБ.','Спампуй шрыфт у браўзеры, распакуй ZIP і імпартуй файл шрыфту.','Файл не загружаны. Шрыфт не зменены.'],
    en:['Note font','Handwritten (Caveat)','Geometric (Montserrat)','Serif','Sans-serif','Monospace','Import font','Download fonts','Remove imported font','Choose a .ttf, .otf, .woff, or .woff2 file up to 4 MiB.','Download a font in your browser. Unzip it if needed, then import the font file.','This file could not be loaded. The current font was kept.'],
    de:['Notizschrift','Handschrift (Caveat)','Geometrisch (Montserrat)','Serifenschrift','Serifenlos','Festbreite','Schrift importieren','Schriften herunterladen','Importierte entfernen','Datei .ttf, .otf, .woff oder .woff2 bis 4 MiB auswählen.','Schrift im Browser herunterladen, bei Bedarf entpacken und anschließend importieren.','Die Datei konnte nicht geladen werden. Die Schrift bleibt unverändert.'],
    fr:['Police des notes','Manuscrite (Caveat)','Géométrique (Montserrat)','Avec empattements','Sans empattements','Largeur fixe','Importer une police','Télécharger des polices','Supprimer la police importée','Choisir un fichier .ttf, .otf, .woff ou .woff2 de 4 Mio maximum.','Téléchargez une police dans le navigateur, décompressez-la si nécessaire et importez-la.','Fichier illisible. La police actuelle a été conservée.'],
    zh:['便签字体','手写体（Caveat）','几何体（Montserrat）','衬线','无衬线','等宽','导入字体','下载字体','移除已导入字体','选择不超过 4 MiB 的 .ttf、.otf、.woff 或 .woff2 文件。','用浏览器下载字体，必要时解压，然后导入字体文件。','无法加载此文件。当前字体未更改。'],
    hi:['नोट का फ़ॉन्ट','हस्तलिखित (Caveat)','ज्यामितीय (Montserrat)','सेरिफ़','सैंस-सेरिफ़','समान चौड़ाई','फ़ॉन्ट आयात करें','फ़ॉन्ट डाउनलोड करें','आयातित फ़ॉन्ट हटाएँ','4 MiB तक की .ttf, .otf, .woff या .woff2 फ़ाइल चुनें।','ब्राउज़र में फ़ॉन्ट डाउनलोड करें, ज़रूरत हो तो ZIP खोलें और फ़ॉन्ट फ़ाइल आयात करें।','फ़ाइल लोड नहीं हुई। वर्तमान फ़ॉन्ट नहीं बदला।'],
    ja:['メモのフォント','手書き（Caveat）','幾何学（Montserrat）','セリフ','サンセリフ','等幅','フォントを読み込む','フォントをダウンロード','読み込んだフォントを削除','4 MiB 以下の .ttf、.otf、.woff または .woff2 を選択してください。','ブラウザでフォントをダウンロードし、必要なら解凍してから読み込みます。','読み込めませんでした。現在のフォントは変更されていません。']
  };
  const small=()=>labels[lang()]||labels.en;
  const section=document.createElement('section'), heading=document.createElement('div');
  const line=document.createElement('div'), label=document.createElement('label');
  const chooser=document.createElement('select'), group=document.createElement('div');
  const upload=document.createElement('button'), catalog=document.createElement('button');
  const remove=document.createElement('button'), info=document.createElement('div');
  const file=document.createElement('input');
  section.id='fontPrefs';
  heading.className='tp-sec';heading.textContent='Aa';
  line.className='tp-row';line.style.marginTop='8px';
  label.htmlFor='fontChoice';
  chooser.id='fontChoice';chooser.setAttribute('aria-describedby','fontInfo');
  group.className='font-actions';
  file.type='file';file.id='fontImport';file.hidden=true;
  file.accept='.woff2,.woff,.ttf,.otf,font/woff2,font/woff,font/ttf,font/otf,application/octet-stream';
  upload.id='fontLocal';catalog.id='fontCatalog';remove.id='fontRemove';
  for(const btn of [upload,catalog,remove]){btn.type='button';btn.className='btn dim2';}
  info.id='fontInfo';info.setAttribute('role','status');
  line.append(label,chooser);group.append(upload,catalog,remove);
  section.append(heading,line,group,info,file);
  themePanel.append(section);

  let face=null, loadedData=null, task=0;
  let mode='default';
  function cleanFamily(name){
    return Array.from(String(name).replace(/\.(woff2?|ttf|otf)$/i,'').replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g,'').trim())
      .slice(0,80).join('')||'Custom';
  }
  function encoding(bytes){
    const tag=String.fromCharCode(...bytes.slice(0,4));
    if(tag==='wOF2')return 'woff2';
    if(tag==='wOFF')return 'woff';
    if(tag==='OTTO')return 'opentype';
    if(tag==='\0\x01\0\0'||tag==='true')return 'truetype';
    throw new Error('Unsupported font');
  }
  function fromBase64(encoded){
    const raw=atob(encoded), bytes=new Uint8Array(raw.length);
    for(let i=0;i<raw.length;i++)bytes[i]=raw.charCodeAt(i);
    return bytes;
  }
  function toBase64(bytes){
    let binary='';
    for(let offset=0;offset<bytes.length;offset+=8192){
      binary+=String.fromCharCode(...bytes.subarray(offset,offset+8192));
    }
    return btoa(binary);
  }
  function font(bytes){return new FontFace('FNS Custom',bytes).load();}
  function adopt(fontFace,data){
    if(face)document.fonts.delete(face);
    face=fontFace;loadedData=data;
    document.fonts.add(face);
  }
  function noteStyle(v){document.body.dataset.noteFont=v;}
  function sync(){
    if(!db)return;
    const L=small(),current=db.settings.fontChoice||'classic', custom=db.settings.customFont;
    label.textContent=L[0];upload.textContent=L[6];catalog.textContent=L[7];remove.textContent=L[8];
    const available=choices.map((key,i)=>new Option(L[i+1],key));
    if(custom)available.push(new Option(custom.family,'custom'));
    chooser.replaceChildren(...available);chooser.value=custom||current!=='custom'?current:'classic';
    remove.hidden=!custom;
    info.textContent=mode==='invalid'?L[11]:mode==='catalog'?L[10]:L[9];
  }

  async function refresh(){
    if(!db)return;
    const seq=++task;
    sync();
    const settings=db.settings, selected=settings.fontChoice||'classic';
    if(selected!=='custom'||!settings.customFont){
      noteStyle(choices.includes(selected)?selected:'classic');
      return;
    }
    const {encoding:tag,data}=settings.customFont;
    if(face&&loadedData===data){noteStyle('custom');return;}
    noteStyle('classic');
    try{
      const bytes=fromBase64(data);
      if(bytes.length>maxBytes||bytes.length<12||encoding(bytes)!==tag)throw new Error('Invalid font');
      const loaded=await font(bytes);
      if(seq!==task)return;
      adopt(loaded,data);noteStyle('custom');
    }catch(_){
      if(seq!==task)return;
      mode='invalid';sync();
    }
  }

  chooser.addEventListener('change',()=>{
    if(!db)return;
    mode='default';
    db.settings.fontChoice=chooser.value;
    persistDb();
    refresh();
  });
  upload.addEventListener('click',()=>file.click());
  file.addEventListener('change',()=>{
    const source=file.files[0];file.value='';
    if(!source||!db)return;
    progress((async ()=>{
      try{
        if(source.size<12||source.size>maxBytes)throw new RangeError();
        const seq=++task, bytes=new Uint8Array(await source.arrayBuffer());
        const tag=encoding(bytes),newFace=await font(bytes);
        if(seq!==task)return;
        const data=toBase64(bytes), family=cleanFamily(source.name);
        adopt(newFace,data);
        db.settings.customFont={family,encoding:tag,data};db.settings.fontChoice='custom';
        mode='default';persistDb();sync();noteStyle('custom');
      }catch(_){mode='invalid';sync();}
    })());
  });
  remove.addEventListener('click',()=>{
    if(!db)return;
    delete db.settings.customFont;
    if(db.settings.fontChoice==='custom')db.settings.fontChoice='classic';
    if(face)document.fonts.delete(face);
    face=null;loadedData=null;mode='default';
    persistDb();refresh();
  });
  catalog.addEventListener('click',()=>{
    mode='catalog';sync();
    const url='https://fonts.google.com/';
    if(FNS_NATIVE){
      window.fnsWin.openFontCatalog().catch(()=>{
        info.textContent=small()[10]+' '+url;
      });
    }else{
      window.open(url,'_blank','noopener,noreferrer');
    }
  });
  Object.defineProperty(window,'fnsFont',{value:Object.freeze({refresh,sync})});
})();

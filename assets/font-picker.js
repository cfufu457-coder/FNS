/* Note-only typography. A new note takes the currently selected default;
   the paper panel changes only the font reference of the open note. */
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
  const windows=window.fnsWin.platform==='windows';
  const systemCopy={
    ru:['Установлены в Windows','Не установлен','Шрифт этой заметки','Шрифт новых заметок','Этот шрифт доступен на устройствах, где он установлен.'],
    be:['Усталяваныя ў Windows','Не ўсталяваны','Шрыфт гэтай нататкі','Шрыфт новых нататак','Гэты шрыфт даступны там, дзе ён усталяваны.'],
    en:['Installed in Windows','Not installed','Font for this note','Font for new notes','This font is used on devices where it is installed.'],
    de:['In Windows installiert','Nicht installiert','Schrift dieser Notiz','Schrift für neue Notizen','Diese Schrift ist auf Geräten verfügbar, auf denen sie installiert ist.'],
    fr:['Installées dans Windows','Non installée','Police de cette note','Police des nouvelles notes','Cette police est utilisée sur les appareils où elle est installée.'],
    zh:['Windows 已安装','未安装','当前便签字体','新便签字体','此字体适用于已安装它的设备。'],
    hi:['Windows में इंस्टॉल किए गए','इंस्टॉल नहीं है','इस नोट का फ़ॉन्ट','नए नोट का फ़ॉन्ट','यह फ़ॉन्ट उन डिवाइस पर लागू होगा जहाँ यह इंस्टॉल है।'],
    ja:['Windows にインストール済み','未インストール','このメモのフォント','新しいメモのフォント','インストール済みの端末で使われるフォントです。']
  };
  const systemLabels=()=>systemCopy[lang()]||systemCopy.en;
  const SYSTEM='system:';
  const cleanSystemName=window.fnsClean.systemFontName;
  const cleanStyle=window.fnsClean.noteFontStyle;
  const familyCSS={
    classic:'"Caveat",cursive', modern:'"Montserrat",system-ui,sans-serif',
    'note-serif':'serif','note-sans':'system-ui,sans-serif','note-mono':'monospace',
    custom:'"FNS Custom","Caveat",cursive'
  };
  const designPreset={system:'note-sans',montserrat:'modern',serif:'note-serif',mono:'note-mono'};
  let systemFonts=new Map(),systemRequested=false,systemJob;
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
  const noteLabel=document.createElement('label'),noteTitle=document.createElement('span');
  const noteChooser=document.createElement('select');
  noteLabel.id='fnsNoteFontLabel';noteLabel.htmlFor='fnsNoteFont';
  noteChooser.id='fnsNoteFont';
  noteLabel.append(noteTitle,noteChooser);
  const paperPanel=document.getElementById('nfTplPanel');
  paperPanel.insertBefore(noteLabel,document.getElementById('nfTplGrid'));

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
  function defaultStyle(assignId=false){
    const s=db.settings, custom=s.customFont;
    const design=designPreset[s.designTheme?.active?.font];
    const selected=s.fontChoice||design||'modern';
    const style={preset:choices.includes(selected)||selected==='custom'&&custom?selected:'classic'};
    if(style.preset==='custom'){
      if(assignId&&!custom.id)custom.id=freshId('font');
      if(custom.id)style.customId=custom.id;
    }
    const family=cleanSystemName(s.systemNoteFont);
    if(family&&windows)style.system=family;
    return style;
  }
  function styleOf(note){
    return cleanStyle(note?.fontStyle)||legacyStyle();
  }
  function legacyStyle(assignId=false){
    const style=defaultStyle(assignId);
    const design=designPreset[db.settings.designTheme?.active?.font];
    return design&&style.preset!=='custom'&&!style.system?{preset:design}:style;
  }
  function freezeLegacy(){
    const style=legacyStyle(true);
    for(const board of db.boards)for(const note of board.notes){
      if(!cleanStyle(note.fontStyle))note.fontStyle={...style};
    }
  }
  function installed(family){
    const name=windows&&cleanSystemName(family);
    return name?systemFonts.get(name.toLowerCase()):null;
  }
  function apply(element,note){
    if(!db||!element||!note)return;
    const style=styleOf(note), family=installed(style.system), custom=db.settings.customFont;
    const customUsable=style.preset==='custom'&&custom&&(!style.customId||style.customId===custom.id);
    const preset=style.preset==='custom'&&!customUsable?'classic':style.preset;
    // The full family is a bounded, quoted GDI name, not a CSS fragment.
    // Style lives on an editor/preview wrapper, never in the saved note HTML.
    const value=(family?JSON.stringify(family)+',':'')+familyCSS[preset];
    element.style.setProperty('font-family',value,'important');
  }
  function makeOptions(select,style){
    const L=small(),S=systemLabels(),custom=db.settings.customFont;
    const available=choices.map((key,i)=>new Option(L[i+1],key));
    if(custom)available.push(new Option(custom.family,'custom'));
    const pref=windows?style.system:null, family=installed(pref);
    if(windows&&(systemFonts.size||pref)){
      const local=document.createElement('optgroup');local.label=S[0];
      for(const value of systemFonts.values())local.append(new Option(value,SYSTEM+value));
      if(pref&&!family){
        const missing=new Option(pref+(systemRequested&&!systemJob?' ('+S[1]+')':''),SYSTEM+pref);
        missing.disabled=true;local.append(missing);
      }
      available.push(local);
    }
    select.replaceChildren(...available);
    const preset=style.preset==='custom'&&(!custom||style.customId&&style.customId!==custom.id)
      ? 'classic':style.preset;
    select.value=pref?SYSTEM+(family||pref):preset;
  }
  function renderFocused(n){
    if(!db||!n)return;
    querySystemFonts();
    makeOptions(noteChooser,styleOf(n));apply(nfEditor,n);
  }
  function repaint(){
    if(!db)return;
    if(focusNote)renderFocused(focusNote);
    const shown=new Map(state.notes.map(n=>[n.id,n]));
    for(const el of board.querySelectorAll('.note'))apply(el.querySelector('.editor'),shown.get(el.dataset.id));
    for(const el of document.querySelectorAll('.fns-note-preview')){
      const b=db.boards.find(b=>b.id===el.dataset.boardId);
      apply(el.querySelector('.fns-preview-copy'),b?.notes.find(n=>n.id===el.dataset.noteId));
    }
  }
  function sync(){
    if(!db)return;
    const L=small(),S=systemLabels(),custom=db.settings.customFont;
    label.textContent=S[3];noteTitle.textContent=S[2];
    upload.textContent=L[6];catalog.textContent=L[7];remove.textContent=L[8];
    const spec=defaultStyle();
    makeOptions(chooser,spec);
    remove.hidden=!custom;
    info.textContent=mode==='invalid'?L[11]:mode==='catalog'?L[10]:installed(spec.system)?S[4]:L[9];
    if(focusNote)renderFocused(focusNote);
  }
  function selectedSpec(value,old){
    if(windows&&value.startsWith(SYSTEM)){
      const family=installed(value.slice(SYSTEM.length));
      if(!family)return null;
      return {...old,system:family};
    }
    if(choices.includes(value))return {preset:value};
    const font=db.settings.customFont;
    if(value!=='custom'||!font)return null;
    if(!font.id)font.id=freshId('font');
    return {preset:'custom',customId:font.id};
  }
  function anySystemRef(){
    return !!db&&(cleanSystemName(db.settings.systemNoteFont)||
      db.boards.some(b=>b.notes.some(n=>cleanSystemName(n.fontStyle?.system))));
  }

  function querySystemFonts(recheck=false){
    if(!windows||!db||closing)return;
    if(recheck)systemRequested=false;
    if(systemRequested||systemJob)return;
    systemRequested=true;
    systemJob=window.fnsWin.listSystemFonts().then(list=>{
      if(!Array.isArray(list))return;
      const found=new Map();
      for(const item of list.slice(0,1024)){
        const valid=cleanSystemName(item);
        if(valid&&!found.has(valid.toLowerCase()))found.set(valid.toLowerCase(),valid);
      }
      systemFonts=found;
    }).catch(()=>{}).finally(()=>{
      systemJob=null;sync();repaint();
      if(!systemRequested)querySystemFonts();
    });
  }

  if(windows){
    let open=false;
    new MutationObserver(()=>{
      const next=themePanel.classList.contains('show');
      if(next&&!open)querySystemFonts(true);
      open=next;
    }).observe(themePanel,{attributes:true,attributeFilter:['class']});
    window.fnsWin.onSystemFontsChanged(()=>{
      if(open||anySystemRef())querySystemFonts(true);
      else systemRequested=false;
    });
  }

  async function refresh(){
    if(!db)return;
    const seq=++task;
    if(windows&&anySystemRef())querySystemFonts();
    sync();repaint();
    const custom=db.settings.customFont;
    if(!custom){
      if(face)document.fonts.delete(face);
      face=null;loadedData=null;
      return;
    }
    const {encoding:tag,data}=custom;
    if(face&&loadedData===data)return;
    try{
      const bytes=fromBase64(data);
      if(bytes.length>maxBytes||bytes.length<12||encoding(bytes)!==tag)throw new Error('Invalid font');
      const loaded=await font(bytes);
      if(seq!==task)return;
      adopt(loaded,data);repaint();
    }catch(_){
      if(seq!==task)return;
      mode='invalid';sync();
    }
  }

  chooser.addEventListener('change',()=>{
    if(!db||closing)return;
    mode='default';
    const choice=chooser.value;
    const next=selectedSpec(choice,defaultStyle(true));
    if(!next)return;
    freezeLegacy();
    if(next.system) db.settings.systemNoteFont=next.system;
    else delete db.settings.systemNoteFont;
    db.settings.fontChoice=next.preset;
    persistDb();
    refresh();
  });
  noteChooser.addEventListener('change',()=>{
    if(!db||!focusNote||closing)return;
    const next=selectedSpec(noteChooser.value,styleOf(focusNote));
    if(!next)return;
    focusNote.fontStyle=next;
    persistDb();repaint();
  });
  // The settings may be opened directly from a new note without opening
  // global Settings first. No OS enumeration on non-Windows renderers.
  noteChooser.addEventListener('pointerdown',()=>querySystemFonts());
  noteChooser.addEventListener('focus',()=>querySystemFonts());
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
        freezeLegacy();adopt(newFace,data);
        db.settings.customFont={family,encoding:tag,data,id:freshId('font')};db.settings.fontChoice='custom';
        delete db.settings.systemNoteFont;
        mode='default';persistDb();sync();repaint();
      }catch(_){mode='invalid';sync();}
    })());
  });
  remove.addEventListener('click',()=>{
    if(!db)return;
    freezeLegacy();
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
  Object.defineProperty(window,'fnsFont',{value:Object.freeze({
    refresh,sync,apply,renderFocused,initial:()=>db?{fontStyle:defaultStyle(true)}:{}
  })});
})();

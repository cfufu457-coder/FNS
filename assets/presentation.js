/* Editable local slides. The rich-text document stays in note.html; the
 * slide editor never uses that HTML as markup or as a source to overwrite. */
(() => {
  'use strict';
  if(window.fnsWin.desktopSlim)return; // Desktop documents will return as modules.
  const MAX_SLIDES=40,TITLE_LIMIT=160,BODY_LIMIT=8000;
  const labels={
    ru:['Слайды','Новый слайд','Выше','Ниже','Слайды заметки','Слайд','Без заголовка','Заголовок','Текст слайда','Удалить слайд','Удалить выбранный слайд?','Удалить','Отмена','Сохранено'],
    en:['Slides','New slide','Move up','Move down','Slides in this note','Slide','Untitled','Slide title','Slide text','Delete slide','Delete the selected slide?','Delete','Cancel','Saved'],
    be:['Слайды','Новы слайд','Вышэй','Ніжэй','Слайды нататкі','Слайд','Без загалоўка','Загаловак','Тэкст слайда','Выдаліць слайд','Выдаліць выбраны слайд?','Выдаліць','Скасаваць','Захавана'],
    de:['Folien','Neue Folie','Nach oben','Nach unten','Folien der Notiz','Folie','Ohne Titel','Folientitel','Folientext','Folie löschen','Ausgewählte Folie löschen?','Löschen','Abbrechen','Gespeichert'],
    fr:['Diapositives','Nouvelle diapositive','Monter','Descendre','Diapositives de la note','Diapositive','Sans titre','Titre','Texte de la diapositive','Supprimer la diapositive','Supprimer la diapositive sélectionnée ?','Supprimer','Annuler','Enregistré'],
    zh:['幻灯片','新建幻灯片','上移','下移','笔记中的幻灯片','幻灯片','无标题','幻灯片标题','幻灯片正文','删除幻灯片','删除选中的幻灯片？','删除','取消','已保存'],
    hi:['स्लाइड','नई स्लाइड','ऊपर करें','नीचे करें','नोट की स्लाइडें','स्लाइड','बिना शीर्षक','स्लाइड का शीर्षक','स्लाइड का टेक्स्ट','स्लाइड हटाएँ','चुनी हुई स्लाइड हटाएँ?','हटाएँ','रद्द करें','सहेजा गया'],
    ja:['スライド','新しいスライド','上へ移動','下へ移動','ノート内のスライド','スライド','無題','スライドのタイトル','スライドのテキスト','スライドを削除','選択したスライドを削除しますか？','削除','キャンセル','保存しました']
  };
  const extraKeys=['duplicate','present','layout','background','text','title','image-left','image-right','auto',
    'night','paper','ocean','lilac','forest','warm','choose','change','remove','photoAlt','empty','titleHint',
    'working','invalid','budget','added'];
  const extra={
    ru:['Дублировать','Показ','Макет','Фон слайда','Заголовок и текст','Только заголовок','Фото слева','Фото справа','Из темы','Ночь','Бумага','Океан','Сирень','Лес','Персик','Добавить фото…','Заменить фото…','Удалить фото','Фото слайда','Фото ещё нет','Текст сохранится, но не будет показан.','Подготавливаю фото…','Не удалось открыть фото. Выбери PNG, JPEG или WebP до 12 МБ.','Не осталось места для фото в этой презентации.','Фото добавлено'],
    en:['Duplicate','Present','Layout','Slide background','Title and text','Title only','Photo left','Photo right','Theme default','Night','Paper','Ocean','Lilac','Forest','Peach','Add photo…','Replace photo…','Remove photo','Slide photo','No photo yet','The text is kept but not shown.','Preparing photo…','Could not open photo. Choose a PNG, JPEG or WebP under 12 MB.','This presentation has no room for another photo.','Photo added'],
    be:['Дубляваць','Паказ','Макет','Фон слайда','Загаловак і тэкст','Толькі загаловак','Фота злева','Фота справа','З тэмы','Ноч','Папера','Акіян','Бэз','Лес','Персік','Дадаць фота…','Замяніць фота…','Выдаліць фота','Фота слайда','Фота яшчэ няма','Тэкст захаваецца, але не пакажацца.','Рыхтую фота…','Выберы PNG, JPEG ці WebP да 12 МБ.','У гэтай прэзентацыі няма месца для яшчэ аднаго фота.','Фота дададзена'],
    de:['Duplizieren','Präsentieren','Layout','Folienhintergrund','Titel und Text','Nur Titel','Foto links','Foto rechts','Designstandard','Nacht','Papier','Ozean','Flieder','Wald','Pfirsich','Foto hinzufügen…','Foto ersetzen…','Foto entfernen','Folienfoto','Noch kein Foto','Der Text bleibt gespeichert und wird nicht angezeigt.','Foto wird vorbereitet…','Wähle PNG, JPEG oder WebP unter 12 MB.','In dieser Präsentation ist kein Platz für ein weiteres Foto.','Foto hinzugefügt'],
    fr:['Dupliquer','Présenter','Disposition','Fond de la diapositive','Titre et texte','Titre seul','Photo à gauche','Photo à droite','Fond du thème','Nuit','Papier','Océan','Lilas','Forêt','Pêche','Ajouter une photo…','Remplacer la photo…','Retirer la photo','Photo de la diapositive','Pas encore de photo','Le texte est conservé mais non affiché.','Préparation de la photo…','Choisis un fichier PNG, JPEG ou WebP de moins de 12 Mo.','Cette présentation ne peut plus contenir de photo.','Photo ajoutée'],
    zh:['复制','放映','版式','幻灯片背景','标题和正文','仅标题','照片在左','照片在右','主题默认','夜色','纸张','海洋','丁香','森林','蜜桃','添加照片…','替换照片…','移除照片','幻灯片照片','还没有照片','正文会保留，但不会显示。','正在处理照片…','请选择小于 12 MB 的 PNG、JPEG 或 WebP。','此演示文稿已没有空间添加照片。','已添加照片'],
    hi:['प्रतिलिपि','प्रस्तुत करें','लेआउट','स्लाइड की पृष्ठभूमि','शीर्षक और टेक्स्ट','केवल शीर्षक','बाईं ओर फ़ोटो','दाईं ओर फ़ोटो','थीम डिफ़ॉल्ट','रात','कागज़','समुद्र','बकाइन','जंगल','आड़ू','फ़ोटो जोड़ें…','फ़ोटो बदलें…','फ़ोटो हटाएँ','स्लाइड की फ़ोटो','अभी कोई फ़ोटो नहीं','टेक्स्ट सुरक्षित रहेगा, पर दिखेगा नहीं।','फ़ोटो तैयार हो रही है…','12 MB से छोटी PNG, JPEG या WebP फ़ाइल चुनें।','इस प्रस्तुति में दूसरी फ़ोटो के लिए जगह नहीं है।','फ़ोटो जोड़ दी गई'],
    ja:['複製','スライドショー','レイアウト','スライドの背景','タイトルと本文','タイトルのみ','左に写真','右に写真','テーマの既定','夜','紙','海','ライラック','森','桃','写真を追加…','写真を変更…','写真を削除','スライドの写真','写真はまだありません','本文は保持されますが表示されません。','写真を準備中…','12 MB 以下の PNG、JPEG、WebP を選んでください。','このプレゼンテーションはこれ以上写真を追加できません。','写真を追加しました']
  };
  const msg=i=>{
    const lang=document.documentElement.lang;
    return typeof i==='string'?(extra[lang]||extra.en)[extraKeys.indexOf(i)]:(labels[lang]||labels.en)[i];
  };
  const uiWords={
    ru:['Скачать PowerPoint','Для показа лучше разбить длинный текст на несколько слайдов.','Свой цвет','В рабочем пространстве не хватает места. Удали ненужные фото или доски.'],
    en:['Download PowerPoint','For a presentation, consider splitting long text across slides.','Custom colour','The workspace is full. Remove unwanted photos or boards first.'],
    be:['Спампаваць PowerPoint','Доўгі тэкст лепш падзяліць на некалькі слайдаў.','Свой колер','У працоўнай прасторы няма месца. Спачатку выдалі непатрэбныя фота ці дошкі.'],
    de:['PowerPoint herunterladen','Verteile langen Text auf mehrere Folien.','Eigene Farbe','Der Arbeitsbereich ist voll. Entferne zuerst ungenutzte Fotos oder Tafeln.'],
    fr:['Télécharger PowerPoint','Répartis les textes longs sur plusieurs diapositives.','Couleur personnalisée','L’espace de travail est plein. Retire d’abord des photos ou des tableaux inutiles.'],
    zh:['下载 PowerPoint','放映时，建议把长文本拆分到多张幻灯片。','自定义颜色','工作区空间不足。请先移除不需要的照片或看板。'],
    hi:['PowerPoint डाउनलोड करें','लंबे टेक्स्ट को कई स्लाइडों में बाँटना बेहतर होता है।','अपना रंग','वर्कस्पेस भर गया है। पहले गैरज़रूरी फ़ोटो या बोर्ड हटाएँ।'],
    ja:['PowerPoint をダウンロード','長い本文は複数のスライドに分けると読みやすくなります。','カスタム色','作業領域に空きがありません。不要な写真やボードを削除してください。']
  };
  const uiMsg=i=>(uiWords[document.documentElement.lang]||uiWords.en)[i];
  const LAYOUTS=['text','title','image-left','image-right'];
  const PALETTE={'':'auto','#17233b':'night','#f5eddb':'paper','#0e4653':'ocean',
    '#d9d4fa':'lilac','#244b3a':'forest','#f3d9cc':'warm'};
  const MAX_PHOTO=200_000,MAX_DECK_PHOTOS=2_000_000,MAX_SOURCE=12*1024*1024;
  const background=v=>typeof v==='string'&&/^#[0-9a-f]{6}$/.test(v)?v:'';
  function localImage(v){
    if(typeof v!=='string'||v.length>MAX_PHOTO||!v.startsWith('data:image/jpeg;base64,')||!window.fnsClean.image(v))return '';
    try{
      const info=window.fnsThemeCore.backgroundInfo(v);
      return info.mime==='image/jpeg'&&Math.max(info.width,info.height)<=960?v:'';
    }catch(_){return '';}
  }
  function ink(hex){
    const light=hex.slice(1).match(/../g).reduce((sum,part,i)=>{
      const x=parseInt(part,16)/255;
      return sum+[.2126,.7152,.0722][i]*(x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
    },0);
    return light>=.179?'#000000':'#ffffff';
  }
  const positions=new WeakMap();
  const cap=(value,limit)=>typeof value==='string'?Array.from(value).slice(0,limit).join(''):'';
  const blank=()=>({title:'',body:''});
  const slidesOf=target=>Array.isArray(target?.slides)&&target.slides.length?target.slides:[blank()];
  function read(target){
    if(target&&target===note)readEdits();
    let room=MAX_DECK_PHOTOS;
    return slidesOf(target).slice(0,MAX_SLIDES).map(v=>{
      const slide={title:cap(v?.title,TITLE_LIMIT),body:cap(v?.body,BODY_LIMIT)};
      if(LAYOUTS.includes(v?.layout))slide.layout=v.layout;
      const bg=background(v?.background),photo=localImage(v?.image);
      if(bg)slide.background=bg;
      if(photo&&photo.length<=room){slide.image=photo;room-=photo.length;}
      return slide;
    });
  }
  const ordinal=i=>msg(5)+' '+(i+1);
  const el=(tag,id=null,cls=null)=>{
    const node=document.createElement(tag);
    if(id)node.id=id;
    if(cls)node.className=cls;
    return node;
  };
  let ui=null,note=null,index=0,photoJob=0,photoBusy=false,photoDestination=null,statusKey=null;
  const copy=[];
  function label(node,i){
    copy.push(()=>{node.textContent=msg(i);});
    return node;
  }
  function button(id,i,act,icon=null){
    const node=label(el('button',id,'ps-control'),i);
    node.type='button';
    if(icon)window.fnsIcons.set(node,icon);
    node.addEventListener('click',act);
    return node;
  }
  function updateLabels(){
    for(const apply of copy)apply();
    if(!ui)return;
    ui.list.setAttribute('aria-label',msg(4));
    ui.title.placeholder=msg(7);
    ui.body.placeholder=msg(8);
    ui.photo.alt=msg('photoAlt');
    ui.pptx.title=uiMsg(0);ui.longHint.textContent=uiMsg(1);
    if(statusKey!==null)ui.status.textContent=statusKey==='workspace'?uiMsg(3):msg(statusKey);
    if(note){paintDesign();paintList(false);}
  }
  function mount(){
    if(ui)return ui;
    const root=el('section','fnsPresentation');
    root.hidden=true;
    const sidebar=el('aside',null,'ps-sidebar'),head=label(el('h2','fnsSlidesHeading'),0),
      list=el('ol','fnsSlideList'),add=button('fnsSlideAdd',1,addSlide,'plus');
    root.setAttribute('aria-labelledby',head.id);
    sidebar.append(head,add,list);
    const stage=el('div',null,'ps-stage'),toolbar=el('div',null,'ps-toolbar'),
      order=el('output','fnsSlidePosition'),
      up=button('fnsSlideUp',2,()=>move(-1)),down=button('fnsSlideDown',3,()=>move(1)),
      remove=button('fnsSlideRemove',9,armDelete,'trash'),
      duplicate=button('fnsSlideDuplicate','duplicate',duplicateSlide),
      present=button('fnsSlideShow','present',()=>{
        if(note&&window.fnsSlideShow?.open)window.fnsSlideShow.open(read(note),index,present);
      });
    const pptx=el('button','fnsSlideExportPptx','ps-control');pptx.type='button';pptx.textContent='PPTX';
    pptx.addEventListener('click',()=>{
      if(!note)return;readEdits();window.fnsDocumentExport?.openPresentation?.();
    });
    toolbar.append(order,present,pptx,duplicate,up,down,remove);
    const confirm=el('div','fnsSlideConfirm','ps-confirm');
    confirm.hidden=true;
    confirm.setAttribute('role','group');
    const question=label(el('span','fnsSlideDeleteQuestion'),10),
      cancel=button('fnsSlideDeleteCancel',12,()=>disarm(true)),
      yes=button('fnsSlideDeleteConfirm',11,removeSlide);
    confirm.setAttribute('aria-labelledby',question.id);
    confirm.append(question,cancel,yes);
    const stageScroll=el('div',null,'ps-stage-scroll'),
      card=el('div','fnsSlideCard'), title=el('input','fnsSlideTitle'),
      text=el('textarea','fnsSlideBody'),
      tl=label(el('label',null,'ps-field-label'),7),bl=label(el('label',null,'ps-field-label'),8),
      status=el('output','fnsSlideStatus');
    title.type='text';title.autocomplete='off';text.rows=7;
    // The limit is Unicode code points, not UTF-16 code units; an IME or emoji
    // must not be cut in the middle of a surrogate pair by maxlength.
    tl.htmlFor=title.id;bl.htmlFor=text.id;
    for(const field of [title,text]){
      field.addEventListener('compositionend',()=>readEdits());
      // As in the document editor, keep the latest IME input in the workspace.
      // Do not rewrite the live control until the composition is committed.
      field.addEventListener('input',event=>readEdits(event.isComposing));
    }
    status.setAttribute('role','status');
    const design=el('div','fnsSlideDesign','ps-design'),layout=el('select','fnsSlideLayout'),
      bg=el('select','fnsSlideBackground'),customBg=el('input','fnsSlideBackgroundCustom'),choose=button('fnsSlidePhotoChoose','choose',()=>{
        if(!note||photoBusy)return;
        photoDestination={note,index,job:photoJob};file.click();
      },'photo'),removePhoto=button('fnsSlidePhotoRemove','remove',clearPhoto),file=el('input','fnsSlidePhotoFile');
    function designField(control,key){
      const name=el('label',null,'ps-field-label');
      if(key==='customBg')copy.push(()=>{name.textContent=uiMsg(2);});else label(name,key);
      name.htmlFor=control.id;
      const slot=el('div',null,'ps-design-field');slot.append(name,control);return slot;
    }
    customBg.type='color';customBg.value='#202635';
    file.type='file';file.accept='image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp';file.hidden=true;
    file.addEventListener('change',()=>{
      const selected=file.files?.[0],target=photoDestination;
      file.value='';photoDestination=null;
      if(selected&&target?.note===note&&target?.index===index&&target?.job===photoJob)void loadPhoto(selected);
    });
    layout.addEventListener('change',()=>{
      const value=layout.value;
      if(LAYOUTS.includes(value))updateSlide(v=>{
        if(value==='text')delete v.layout;else v.layout=value;return v;
      });
    });
    bg.addEventListener('change',()=>updateSlide(v=>{
      const value=background(bg.value);if(value)v.background=value;else delete v.background;return v;
    }));
    customBg.addEventListener('change',()=>updateSlide(v=>{
      const value=background(customBg.value);if(value)v.background=value;return v;
    }));
    const actions=el('div',null,'ps-photo-actions');actions.append(choose,removePhoto,file);
    design.append(designField(layout,'layout'),designField(bg,'background'),designField(customBg,'customBg'),actions);
    const copyArea=el('div',null,'ps-slide-copy'),imageArea=el('div',null,'ps-slide-image'),
      photo=el('img','fnsSlidePhoto'),empty=label(el('p','fnsSlidePhotoEmpty'),'empty'),
      layoutHint=label(el('p',null,'ps-slide-layout-hint'),'titleHint'),longHint=el('p','fnsSlideLongHint','ps-slide-layout-hint');
    photo.decoding='async';imageArea.append(photo,empty);
    copyArea.append(tl,title,bl,text,layoutHint,longHint);card.append(copyArea,imageArea);
    stageScroll.append(design,card);
    stage.append(toolbar,confirm,stageScroll,status);
    root.append(sidebar,stage);
    document.getElementById('nfBody').append(root);
    root.addEventListener('keydown',event=>{
      if(event.isComposing)return;
      if(event.key==='Escape'&&!confirm.hidden){
        event.preventDefault();event.stopPropagation();disarm(true);
      }else if(event.key.toLowerCase()==='s'&&(event.ctrlKey||event.metaKey)&&!event.altKey&&!event.shiftKey){
        event.preventDefault();event.stopPropagation();
        const current=note;
        readEdits();
        if(current)void progress(flushDb().then(()=>{
          if(note===current)notice(13);
        }).catch(showStorageError));
      }
    });
    ui={root,list,title,body:text,order,add,up,down,remove,duplicate,present,confirm,cancel,status,
      design,layout,bg,customBg,choose,removePhoto,card,photo,imageArea,empty,layoutHint,longHint,pptx,stageScroll};
    updateLabels();
    new MutationObserver(updateLabels).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    return ui;
  }
  function paintList(rebuild){
    const slides=slidesOf(note);
    if(rebuild||ui.list.children.length!==slides.length){
      ui.list.replaceChildren(...slides.map((_,i)=>{
        const item=el('li'),choose=el('button',null,'ps-tile');
        choose.type='button';
        choose.dataset.slideIndex=String(i);
        choose.append(el('span',null,'ps-number'),el('span',null,'ps-slide-title'));
        choose.addEventListener('click',()=>select(i,true));
        item.append(choose);return item;
      }));
    }
    slides.forEach((value,i)=>{
      const item=ui.list.children[i].firstElementChild;
      item.firstElementChild.textContent=String(i+1);
      const title=cap(value?.title,TITLE_LIMIT).trim()||msg(6);
      item.lastElementChild.textContent=title;
      const bg=background(value?.background);
      if(bg)item.style.setProperty('--ps-thumb-bg',bg);else item.style.removeProperty('--ps-thumb-bg');
      item.toggleAttribute('data-slide-photo',typeof value?.image==='string');
      item.setAttribute('aria-label',ordinal(i)+' · '+title);
      if(i===index)item.setAttribute('aria-current','true');
      else item.removeAttribute('aria-current');
    });
    ui.order.value=(index+1)+' / '+slides.length;
    ui.order.setAttribute('aria-label',ordinal(index)+' / '+slides.length);
    ui.add.disabled=ui.duplicate.disabled=slides.length>=MAX_SLIDES;
    ui.up.disabled=index===0;ui.down.disabled=index>=slides.length-1;
    ui.remove.disabled=slides.length===1;
    ui.longHint.hidden=(slides[index]?.body?.length||0)<=700||slides[index]?.layout==='title';
  }
  function paint(){
    const slide=slidesOf(note)[index]||blank();
    ui.title.value=cap(slide.title,TITLE_LIMIT);
    ui.body.value=cap(slide.body,BODY_LIMIT);
    paintDesign();paintList(false);
    ui.stageScroll.scrollTop=0;
    ui.list.children[index]?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  function notice(key=null){
    statusKey=key;ui.status.textContent=key===null?'':key==='workspace'?uiMsg(3):msg(key);
  }
  function fitsWorkspace(next){
    // Photo/duplicate only. Compute the UTF-8 delta without installing the
    // candidate, so neither the active note nor an autosave can see it.
    const owner=db?.boards.find(b=>b.id===state.id);
    if(!owner||!owner.notes.includes(note))return false;
    const now=Date.now(),size=value=>new Blob([JSON.stringify(value)]).size;
    const noteDelta=size({...note,slides:next,updated:now})-size(note);
    const boardDelta=size({updated:now})-size({updated:owner.updated});
    return size(db)+noteDelta+boardDelta<=FNS_MAX_BYTES;
  }
  function paintDesign(){
    const slide=slidesOf(note)[index]||blank(),layout=LAYOUTS.includes(slide.layout)?slide.layout:'text',
      bg=background(slide.background),photo=localImage(slide.image);
    const selectedPhoto=layout==='image-left'||layout==='image-right';
    ui.card.dataset.slideLayout=layout;ui.card.toggleAttribute('data-slide-image',!!photo);
    for(const [key,value] of [['--ps-slide-bg',bg||'#202635'],['--ps-slide-fg',bg?ink(bg):'#ffffff']]){
      if(value)ui.card.style.setProperty(key,value);else ui.card.style.removeProperty(key);
    }
    ui.layout.replaceChildren(...LAYOUTS.map(key=>new Option(msg(key),key)));
    ui.layout.value=layout;
    const choices=Object.entries(PALETTE).map(([v,key])=>new Option(msg(key),v));
    if(bg&&!Object.hasOwn(PALETTE,bg))choices.push(new Option(bg.toUpperCase(),bg));
    ui.bg.replaceChildren(...choices);ui.bg.value=bg;ui.customBg.value=bg||'#202635';
    ui.imageArea.hidden=!selectedPhoto;
    ui.photo.hidden=!photo;ui.empty.hidden=!!photo;ui.layoutHint.hidden=layout!=='title';
    if(photo){if(ui.photo.getAttribute('src')!==photo)ui.photo.src=photo;}
    else ui.photo.removeAttribute('src');
    ui.choose.textContent=msg(photo?'change':'choose');ui.choose.disabled=photoBusy;
    ui.removePhoto.hidden=!photo;
    ui.design.setAttribute('aria-busy',String(photoBusy));
  }
  function updateSlide(edit){
    if(!note)return;
    const items=slidesOf(note).slice();items[index]=edit({...items[index]});
    replace(items);paintDesign();paintList(false);
  }
  function resetPhoto(){
    photoJob++;photoDestination=null;photoBusy=false;
    if(ui)notice();
  }
  const usedPhotoBytes=items=>items.reduce((sum,v)=>sum+(typeof v?.image==='string'?v.image.length:0),0);
  function clearPhoto(){
    resetPhoto();updateSlide(v=>{delete v.image;return v;});
  }
  function imageLoaded(url){
    const image=new Image();
    return new Promise((ok,no)=>{
      const timer=setTimeout(()=>finish(false),8000);
      function finish(success){clearTimeout(timer);image.onload=image.onerror=null;if(success)ok(image);else no(Error());}
      image.onload=()=>finish(true);image.onerror=()=>finish(false);image.src=url;
    });
  }
  function encodePhoto(image,limit,matte){
    const w=image.naturalWidth,h=image.naturalHeight;
    if(!w||!h||w*h>20_000_000||Math.max(w,h)>8192)throw Error();
    const canvas=el('canvas'),ctx=canvas.getContext('2d',{alpha:false});
    if(!ctx)throw Error();
    for(const side of [960,768,600,440,320]){
      const scale=Math.min(1,side/Math.max(w,h));
      canvas.width=Math.max(1,Math.round(w*scale));canvas.height=Math.max(1,Math.round(h*scale));
      ctx.fillStyle=matte;ctx.fillRect(0,0,canvas.width,canvas.height);
      ctx.drawImage(image,0,0,canvas.width,canvas.height);
      for(const q of [.86,.73,.60]){
        const photo=canvas.toDataURL('image/jpeg',q);
        if(photo.length<=limit&&localImage(photo))return photo;
      }
    }
    return '';
  }
  async function loadPhoto(file){
    const target=note,at=index,job=++photoJob;
    const current=()=>note===target&&index===at&&photoJob===job&&!closing;
    photoBusy=true;paintDesign();notice('working');
    let temp;
    try{
      const core=window.fnsThemeCore;
      if(!core||!file.size||file.size>MAX_SOURCE||
        !(/^(?:image\/(?:png|jpeg|webp))$/.test(file.type)||(!file.type&&/\.(?:png|jpe?g|webp)$/i.test(file.name))))throw Error();
      const probe=core.sourceImageInfo(new Uint8Array(await file.slice(0,core.MAX_SOURCE_HEADER).arrayBuffer()));
      if(!probe||(file.type&&file.type!==probe.mime))throw Error();
      if(!current())return;
      temp=URL.createObjectURL(file);
      const image=await imageLoaded(temp);
      if(!current())return;
      const all=slidesOf(note),slide=all[index],
        allowed=Math.min(MAX_PHOTO,MAX_DECK_PHOTOS-usedPhotoBytes(all)+(slide.image?.length||0));
      if(allowed<1024){notice('budget');return;}
      const encoded=encodePhoto(image,allowed,background(slide.background)||'#ffffff');
      if(!encoded){notice(allowed<MAX_PHOTO?'budget':'invalid');return;}
      const next=all.slice(),show=slide.layout==='image-left'||slide.layout==='image-right';
      next[at]={...slide,image:encoded,layout:show?slide.layout:'image-right'};
      if(!fitsWorkspace(next)){notice('workspace');return;}
      replace(next);paintList(false);notice('added');
    }catch(_){if(current())notice('invalid');}
    finally{if(temp)URL.revokeObjectURL(temp);if(current()){photoBusy=false;paintDesign();}}
  }
  function replace(slides){
    note.slides=slides;
    savePresentation(note);
  }
  function bounded(field,limit,composing){
    const value=cap(field.value,limit);
    if(!composing&&value!==field.value){
      const offset=field.selectionStart;
      field.value=value;
      if(document.activeElement===field)field.setSelectionRange(offset,offset);
    }
    return value;
  }
  function readEdits(composing=false){
    if(!ui||!note)return;
    const slides=slidesOf(note),before=slides[index]||blank();
    const title=bounded(ui.title,TITLE_LIMIT,composing),body=bounded(ui.body,BODY_LIMIT,composing);
    if(title===before.title&&body===before.body)return;
    const changed=slides.slice();
    changed[index]={...before,title,body};
    replace(changed);
    if(!photoBusy)notice();
    paintList(false);
  }
  function select(chosen,focus){
    if(!note||chosen<0||chosen>=slidesOf(note).length)return;
    readEdits();
    disarm();
    if(chosen!==index)resetPhoto();
    index=chosen;positions.set(note,index);paint();
    if(focus)ui.list.children[index].firstElementChild.focus({preventScroll:true});
  }
  function addSlide(){
    if(!note)return;
    readEdits();
    const items=slidesOf(note);
    if(items.length>=MAX_SLIDES)return;
    disarm();resetPhoto();
    const slides=items.slice();
    slides.splice(index+1,0,blank());
    index++;positions.set(note,index);replace(slides);paint();
    ui.title.focus({preventScroll:true});
  }
  function duplicateSlide(){
    if(!note)return;
    const items=slidesOf(note),slide={...items[index],title:cap(ui.title.value,TITLE_LIMIT),body:cap(ui.body.value,BODY_LIMIT)};
    if(items.length>=MAX_SLIDES)return;
    if(usedPhotoBytes(items)+(slide.image?.length||0)>MAX_DECK_PHOTOS){notice('budget');return;}
    const next=items.slice();next[index]=slide;next.splice(index+1,0,{...slide});
    if(!fitsWorkspace(next)){notice('workspace');return;}
    disarm();resetPhoto();
    index++;positions.set(note,index);replace(next);paint();
    ui.title.focus({preventScroll:true});
  }
  function move(delta){
    if(!note)return;
    readEdits();
    const next=index+delta,slides=slidesOf(note).slice();
    if(next<0||next>=slides.length)return;
    disarm();resetPhoto();
    const [slide]=slides.splice(index,1);
    slides.splice(next,0,slide);
    index=next;positions.set(note,index);replace(slides);paint();
    // If the command is now disabled at a boundary, keep a visible focus.
    if(document.activeElement===document.body||(delta<0?ui.up.disabled:ui.down.disabled)){
      ui.list.children[index].firstElementChild.focus({preventScroll:true});
    }
  }
  function disarm(focus=false){
    if(!ui||ui.confirm.hidden)return;
    ui.confirm.hidden=true;
    if(focus)ui.remove.focus({preventScroll:true});
  }
  function armDelete(){
    if(!note||slidesOf(note).length<=1)return;
    ui.confirm.hidden=false;
    ui.cancel.focus({preventScroll:true});
  }
  function removeSlide(){
    if(!note||ui.confirm.hidden)return;
    const items=slidesOf(note);
    if(items.length<=1)return;
    const slides=items.slice();
    slides.splice(index,1);
    index=Math.min(index,slides.length-1);positions.set(note,index);
    disarm();resetPhoto();replace(slides);paint();
    ui.list.children[index].firstElementChild.focus({preventScroll:true});
  }
  function close(){
    if(!note)return;
    readEdits();
    disarm();resetPhoto();
    note=null;ui.photo.removeAttribute('src');
    ui.root.hidden=true;
    noteFocus.removeAttribute('data-fns-presentation');
  }
  function open(target){
    if(!target||target.editorMode!=='presentation')return false;
    if(note===target)return true;
    if(note)close();
    mount();
    note=target;index=Math.max(0,Math.min(positions.get(target)||0,slidesOf(target).length-1));
    ui.root.hidden=false;
    noteFocus.setAttribute('data-fns-presentation','');
    notice();paint();
    const initial=window.fnsMobileEditor?ui.list.children[index].firstElementChild:ui.title;
    initial.focus({preventScroll:true});
    return true;
  }
  function exportNotes(target){
    return read(target).map((slide,i)=>{
      // One typed image only. Every native document exporter consumes the
      // normalized metadata; plain paragraphs cannot duplicate it.
      const wrapper=el('div'),layout=slide.layout||'text';
      if(layout!=='title')for(const line of slide.body.split(/\r?\n/)){
        const p=el('p');p.textContent=line;wrapper.append(p);
      }
      const record={presentation:true,layout,title:slide.title.trim()||ordinal(i),html:wrapper.innerHTML};
      if(slide.background)record.background=slide.background;
      if(slide.image&&(layout==='image-left'||layout==='image-right'))record.image=slide.image;
      return record;
    });
  }
  window.fnsSlides=Object.freeze({open,close,read,exportNotes,ink});
})();

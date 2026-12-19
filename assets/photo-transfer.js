/* Photos are kept as actual locally decoded raster bytes. External clipboard
 * HTML and URLs are never used as image sources or fetched in the notes view. */
(() => {
  'use strict';
  const MAX=16*1024*1024;
  const supported=/^image\/(?:png|jpeg|jpg|gif|webp|bmp|avif)$/i;
  const translations={
    ru:['Вставить фото','Фото должно быть в буфере обмена. В браузере выбери «Копировать изображение», а не «Копировать ссылку», затем нажми «Вставить». Можно также выбрать сохранённый файл.','Не удалось вставить фото. Нужен файл изображения размером до 16 МиБ.'],
    en:['Paste image','Copy the image itself in your browser, not its link, then paste or choose an image file.','Could not insert the image. Use an image under 16 MiB.'],
    be:['Уставіць фота','Скапіруй малюнак, а не спасылку, або абяры файл.','Патрэбны файл малюнка да 16 МіБ.'],
    de:['Bild einfügen','Kopiere das Bild, nicht den Link, oder wähle eine Bilddatei.','Die Bilddatei darf höchstens 16 MiB groß sein.'],
    fr:['Coller une image','Copiez l’image, pas son lien, ou choisissez un fichier image.','Choisissez une image de moins de 16 Mio.'],
    zh:['粘贴图片','请复制图片本身而不是链接，或选择图片文件。','请选择小于 16 MiB 的图片。'],
    hi:['चित्र चिपकाएँ','चित्र कॉपी करें, उसका लिंक नहीं, या चित्र फ़ाइल चुनें।','16 MiB से छोटी चित्र फ़ाइल चुनें।'],
    ja:['画像を貼り付け','リンクではなく画像をコピーするか、画像ファイルを選択してください。','16 MiB 未満の画像を選択してください。']
  };
  const labels=()=>translations[document.documentElement.lang]||translations.en;
  const copy = {
    ru:['Сначала открой доску или заметку.','Фото сохранено.','Фото осталось в приложении. Повтори сохранение, не вставляй его заново.','Доска или заметка удалена. Фото не было вставлено.','Слишком много вставок. Дождись сохранения.','Фото','Вставить фото на доску'],
    en:['Open a board or note first.','Photo saved.','The photo is in memory. Retry saving rather than pasting again.','The board or note was removed. The photo was not inserted.','Too many pending inserts. Wait for them to save.','Photo','Paste photo onto board'],
    be:['Спачатку адкрый дошку ці нататку.','Фота захавана.','Фота ў памяці. Паўтары захаванне.','Дошка ці нататка выдалена. Фота не ўстаўлена.','Пачакай, пакуль фота захаваюцца.','Фота','Уставіць фота на дошку'],
    de:['Öffne zuerst ein Board oder eine Notiz.','Foto gespeichert.','Das Foto ist im Speicher. Versuche erneut zu speichern.','Board oder Notiz gelöscht. Das Foto wurde nicht eingefügt.','Warte, bis die Fotos gespeichert sind.','Foto','Foto auf das Board einfügen'],
    fr:['Ouvrez d’abord un tableau ou une note.','Photo enregistrée.','La photo est en mémoire. Réessayez de l’enregistrer.','Le tableau ou la note a été supprimé. La photo n’a pas été insérée.','Attendez que les photos soient enregistrées.','Photo','Coller la photo sur le tableau'],
    zh:['请先打开看板或便签。','照片已保存。','照片仍在内存中。请重试保存。','看板或便签已删除，照片未插入。','请等待照片保存。','照片','将照片粘贴到看板'],
    hi:['पहले बोर्ड या नोट खोलें।','फ़ोटो सहेजी गई।','फ़ोटो मेमोरी में है। फिर से सहेजें।','बोर्ड या नोट हटा दिया गया। फ़ोटो नहीं जोड़ी गई।','फ़ोटो सहेजे जाने तक रुकें।','फ़ोटो','बोर्ड पर फ़ोटो चिपकाएँ'],
    ja:['先にボードかメモを開いてください。','写真を保存しました。','写真はメモリ内にあります。保存し直してください。','ボードかメモが削除されたため、写真を挿入できませんでした。','写真が保存されるまでお待ちください。','写真','ボードに写真を貼り付ける']
  };
  const msg=i=>(copy[document.documentElement.lang]||copy.en)[i];
  const nativePhoto = ['windows','android'].includes(window.fnsWin.platform);
  let clipboardJob=null,insertTail=Promise.resolve(),queued=0,failedPhotoRev=0;
  const timers=new WeakMap();
  function files(data){
    const fromItems=Array.from(data?.items||[])
      .filter(i=>i.kind==='file'&&supported.test(i.type))
      .map(i=>i.getAsFile()).filter(Boolean);
    return (fromItems.length?fromItems:Array.from(data?.files||[]).filter(f=>supported.test(f.type))).slice(0,4);
  }
  function status(text,target){
    const editor=!!target?.note&&focusNote===target.note;
    const id=editor?'fnsPhotoStatus':'fnsBoardPhotoStatus';
    let el=document.getElementById(id);
    if(!el){
      el=document.createElement('span');el.id=id;el.setAttribute('role','status');
      // Keep the editor message above the Android group toolbar.
      el.style.cssText=(editor?'position:absolute;grid-area:2/1/3/-1;inset:auto 12px 12px;z-index:11;':
        'position:fixed;inset:auto 12px 14px;z-index:109999;')+
        'max-width:38rem;margin:auto;background:var(--fns-design-panel,#261944);color:var(--fns-design-text,#f9f3ff);border:1px solid var(--fns-design-border,#9777cb);border-radius:var(--fns-design-radius,10px);font-size:13px;padding:.55rem .7rem;pointer-events:none;';
      (editor?noteFocus:document.body).append(el);
    }
    el.textContent=text;el.hidden=false;
    clearTimeout(timers.get(el));
    timers.set(el,setTimeout(()=>{el.textContent='';el.hidden=true;},7000));
  }
  function ownRange(r){
    if(!r||!nfEditor.contains(r.commonAncestorContainer))return null;
    // Photos are additive: anchor after the selected text, never replace it.
    const copy=r.cloneRange();copy.collapse(false);
    const end=copy.startContainer,node=end.nodeType===Node.ELEMENT_NODE?end:end.parentElement;
    const locked=node?.closest('[contenteditable=false]');
    if(locked&&nfEditor.contains(locked)){copy.setStartAfter(locked);copy.collapse(true);}
    return copy;
  }
  function caret(e){
    if(e&&document.caretRangeFromPoint)return ownRange(document.caretRangeFromPoint(e.clientX,e.clientY));
    if(e&&document.caretPositionFromPoint){
      const p=document.caretPositionFromPoint(e.clientX,e.clientY);
      if(!p||!nfEditor.contains(p.offsetNode))return null;
      const r=document.createRange();r.setStart(p.offsetNode,p.offset);r.collapse(true);
      return ownRange(r);
    }
    const sel=getSelection();
    return sel?.rangeCount?ownRange(sel.getRangeAt(0)):null;
  }
  function destination(note,e){
    if(!started||!db||closing)return null;
    if(note){
      const b=db.boards.find(b=>b.notes.includes(note));
      return b?{board:b,note,range:caret(e)}:null;
    }
    if(focusNote||!state.id||hub.style.display!=='none'||document.body.classList.contains('fns-notes')||
       document.querySelector('dialog[open],#langPick.show,#themePanel.show,#cpick.show,#guide.show'))return null;
    const b=db.boards.find(b=>b.id===state.id);
    if(!b)return null;
    const [x,y]=e?.type==='drop'?toBoard(e):[(wrap.clientWidth/2-panX)/zoom,(wrap.clientHeight/2-panY)/zoom];
    return {board:b,slot:[Math.max(0,Math.round(x-120)),Math.max(0,Math.round(y-70))]};
  }
  function stillExists(target){
    return db.boards.includes(target.board)&&(!target.note||target.board.notes.includes(target.note));
  }
  // Capture the note and insertion point BEFORE opening the system picker.
  // A delayed reply must not apply to a different note opened in the meantime.
  let pendingPick=null;
  function pick(note,atCaret){
    if(!note||focusNote!==note)return;
    const target=destination(note,null);
    if(!target)return;
    target.range=atCaret?(target.range||ownRange(nfToolRange)):null;
    pendingPick=target;
    fileInput.click();
  }
  fileInput.addEventListener('cancel',()=>{pendingPick=null;});
  fileInput.addEventListener('change',()=>{
    const file=fileInput.files[0],target=pendingPick;
    fileInput.value='';pendingPick=null;
    if(file&&target&&!closing)schedule(target,{local:[file]});
  });
  async function stageOnBoard(local,target){
    const figures=[];
    for(const file of local){
      if(!supported.test(file.type)||file.size>MAX)continue;
      try{
        const src=await shrink(file),figure=imgFigHtml({id:freshId('img'),src,align:'left',w:220});
        if(figure)figures.push(figure);
      }catch(_){}
    }
    const b=target.board;
    if(!figures.length||!stillExists(target))return false;
    if(b.notes.length>=10000||db.boards.reduce((sum,b)=>sum+b.notes.length,0)>=50000)return false;
    // Use the board selected at paste time, even if a different board is now
    // open. Never create an empty card or draw underneath an existing card.
    const [x,y]=nextNoteSlot(...target.slot,b.notes,220),now=Date.now();
    const note={id:freshId('n'),x,y,w:240,rot:0,html:figures.join(''),text:'',imgs:[],
      marks:[],markLinks:[],tpl:'purple',paperLines:true,...window.fnsNoteMode?.defaults({documentOnly:true}),created:now,updated:now};
    b.notes.push(note);b.updated=now;persistDb();
    if(state.id===b.id&&!focusNote&&hub.style.display==='none')render();
    if(window.fnsNavigator?.current()==='notes')window.fnsNavigator.sync();
    return true;
  }
  async function stageInNote(local,target){
    let inserted=false,{note,range}=target;
    for(const file of local){
      if(!supported.test(file.type)||file.size>MAX||!stillExists(target))continue;
      try{
        if(await attachPhoto(file,note,Boolean(range),range)){
          inserted=true;
          range=focusNote===note?caret(null):null;
        }
      }catch(_){}
    }
    return inserted;
  }
  async function finish(target,targetRev){
    try{
      await flushDb();
      status(msg(1),target);
      return true;
    }catch(error){
      // Data stays in the live workspace. A retry flushes it, never inserts
      // the same clipboard payload twice. Ordinary storage Retry also works.
      failedPhotoRev=Math.max(failedPhotoRev,targetRev);
      status(msg(2),target);
      if(!closing)showStorageError(error);
      return false;
    }
  }
  function schedule(target,read,retry=false){
    if(queued>=12){status(msg(4),target);return Promise.resolve(false);}
    queued++;
    const job=insertTail.then(async()=>{
      if(retry)return finish(target,failedPhotoRev);
      if(!stillExists(target)){status(msg(3),target);return false;}
      const {local,error}=await read;
      if(error){status(error,target);return false;}
      if(!stillExists(target)){status(msg(3),target);return false;}
      const inserted=target.note?await stageInNote(local,target):await stageOnBoard(local,target);
      if(!inserted){status(stillExists(target)?labels()[2]:msg(3),target);return false;}
      return finish(target,revision);
    }).catch(()=>{status(labels()[2],target);return false;}).finally(()=>{queued--;});
    insertTail=job;
    return progress(job);
  }
  function accept(data,e,note=focusNote){
    const local=files(data);
    if(!local.length)return false;
    const target=destination(note,e);
    if(!target){if(started&&!closing)status(msg(0));return true;}
    const retry=failedPhotoRev>persisted;
    schedule(target,Promise.resolve({local}),retry);
    return true;
  }
  function browserPhoto(uri){
    const header='data:image/jpeg;base64,';
    const limit=window.fnsWin.platform==='windows'?512*1024:3*1024*1024;
    if(typeof uri!=='string'||uri.length>limit||!uri.startsWith(header))return null;
    const bytes=uri.slice(header.length);
    if(!/^[A-Za-z0-9+/]+={0,2}$/.test(bytes)||bytes.length%4)return null;
    try{
      const binary=atob(bytes);
      if(binary.charCodeAt(0)!==255||binary.charCodeAt(1)!==216||binary.charCodeAt(2)!==255)return null;
      const data=Uint8Array.from(binary,c=>c.charCodeAt(0));
      return new File([data],'browser.jpg',{type:'image/jpeg'});
    }catch(_){return null;}
  }
  async function readPhoto(nativeOnly){
    try{
      if(nativePhoto&&window.fnsWin.readBrowserPhoto){
        const uri=await window.fnsWin.readBrowserPhoto();
        // An invalid private handoff is not permission to insert an
        // unrelated photo from the system clipboard instead.
        if(uri!=null){
          const photo=browserPhoto(uri);
          return photo?{local:[photo]}:{error:labels()[2]};
        }
      }
      if(!closing&&!nativeOnly){
        const data=await navigator.clipboard?.read?.();
        const local=[];
        for(const item of data||[]){
          const mime=item.types.find(t=>supported.test(t));
          if(mime){const blob=await item.getType(mime);if(blob.size<=MAX)local.push(new File([blob],'pasted-photo',{type:mime}));}
          if(local.length===4)break;
        }
        if(local.length)return {local};
      }
    }catch(_){}
    return {error:labels()[1]};
  }
  function fromClipboard(e,note=focusNote,nativeOnly=false){
    if(!e?.isTrusted||closing)return Promise.resolve(false);
    if(clipboardJob)return clipboardJob;
    const target=destination(note,null);
    if(!target){status(msg(0));return Promise.resolve(false);}
    if(queued>=12){status(msg(4),target);return Promise.resolve(false);}
    const retry=failedPhotoRev>persisted;
    // Reserve the destination and request clipboard permission from this
    // explicit gesture, then apply at the right position in the serial queue.
    clipboardJob=schedule(target,retry?null:readPhoto(nativeOnly),retry).finally(()=>{clipboardJob=null;});
    return clipboardJob;
  }
  function types(data){return Array.from(data?.types||[]);}
  for(const area of [nfEditor,wrap]){
    const note=()=>area===nfEditor?focusNote:null;
    area.addEventListener('dragover',e=>{
      if(!types(e.dataTransfer).includes('Files')||!destination(note(),null))return;
      e.preventDefault();e.dataTransfer.dropEffect='copy';
    });
    area.addEventListener('drop',e=>{
      e.preventDefault();
      if(area===wrap&&focusNote)return;
      if(!accept(e.dataTransfer,e,note())&&types(e.dataTransfer).some(t=>t==='text/uri-list'||t==='text/html'))status(labels()[1],destination(note(),null));
    });
  }
  document.addEventListener('paste',e=>{
    if(e.defaultPrevented||!started||closing||e.target.closest?.('input,textarea,select,[contenteditable=true],[contenteditable=plaintext-only],dialog'))return;
    if(focusNote)return; // ordinary text and raster in the editor have their original handler
    if(accept(e.clipboardData,null,null)){e.preventDefault();return;}
    // Some WebView2 builds omit raster from ClipboardEvent even when the
    // native clipboard has it, or reports only HTML. With no editable
    // field under the paste, the trusted native command only reads rasters.
    if(e.isTrusted&&window.fnsWin.platform==='windows'&&destination(null,null)){
      e.preventDefault();void fromClipboard(e,null,true);
    }
  });
  if(window.fnsWin.platform==='windows'){
    const button=document.createElement('button');button.type='button';button.id='fnsPasteBoardPhoto';
    button.className='atlas-button';
    window.fnsIcons.set(button,'paste');
    document.getElementById('add').after(button);
    function localize(){button.title=msg(6);button.setAttribute('aria-label',msg(6));}
    button.addEventListener('click',e=>{if(e.detail<=1)void fromClipboard(e,null);});
    localize();
    new MutationObserver(localize).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  }

  const thumbnails=new WeakMap();
  function thumbnail(destination,note){
    if(window.fnsNoteMode?.isPresentation(note))return;
    // Use the sanitized local raster only, not a clone of the note HTML.
    // Reuse the validated source across board, list and Notes search renders.
    const html=note.html||'',legacy=note.imgs?.[0]?.src;
    let candidate=thumbnails.get(note);
    if(!candidate||candidate.html!==html||candidate.legacy!==legacy){
      const prefix='<img src="',start=html.indexOf(prefix)+prefix.length;
      const end=start>=prefix.length?html.indexOf('"',start):-1;
      const value=end>start?html.slice(start,end):legacy;
      const src=window.fnsClean.image(value)||(end>0&&html.startsWith('" alt="Рисунок с холста"',end)?window.fnsClean.notePng(value):'');
      candidate={html,legacy,src};thumbnails.set(note,candidate);
    }
    if(!candidate.src)return;
    const image=document.createElement('img');image.alt=msg(5);image.loading='lazy';image.draggable=false;
    image.className='fns-photo-thumbnail';image.decoding='async';
    image.src=candidate.src;destination.append(image);return image;
  }
  window.fnsPhotoTransfer=Object.freeze({accept,fromClipboard,pick,thumbnail,label:()=>labels()[0]});
})();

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
  let clipboardJob=null,insertTail=Promise.resolve(),statusTimer;
  function files(data){
    const fromItems=Array.from(data?.items||[])
      .filter(i=>i.kind==='file'&&supported.test(i.type))
      .map(i=>i.getAsFile()).filter(Boolean);
    return (fromItems.length?fromItems:Array.from(data?.files||[]).filter(f=>supported.test(f.type))).slice(0,4);
  }
  function status(text){
    let el=document.querySelector('#fnsPhotoStatus');
    if(!el){
      el=document.createElement('span');el.id='fnsPhotoStatus';el.setAttribute('role','status');
      // Keep the message inside the editor row, above the mobile toolbar.
      // The desktop flex layout ignores the grid placement.
      el.style.cssText='position:absolute;grid-area:2/1/3/-1;inset:auto 12px 12px;max-width:38rem;margin:auto;background:var(--fns-design-panel,#261944);color:var(--fns-design-text,#f9f3ff);border:1px solid var(--fns-design-border,#9777cb);border-radius:var(--fns-design-radius,10px);font-size:13px;padding:.55rem .7rem;z-index:11;pointer-events:none;';
      noteFocus.append(el);
    }
    el.textContent=text;el.hidden=false;
    clearTimeout(statusTimer);
    statusTimer=setTimeout(()=>{el.textContent='';el.hidden=true;},7000);
  }
  function ownRange(r){
    if(!r||!nfEditor.contains(r.commonAncestorContainer))return null;
    const node=r.startContainer.nodeType===Node.ELEMENT_NODE?r.startContainer:r.startContainer.parentElement;
    const figure=node?.closest('.doc-img');
    if(figure&&nfEditor.contains(figure)){
      const corrected=document.createRange();corrected.setStartAfter(figure);corrected.collapse(true);return corrected;
    }
    return r.cloneRange();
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
  function insert(local,target,range){
    // Decode one file at a time. A second drop during an active decode
    // must not be reported as handled and then discarded.
    insertTail=insertTail.then(async()=>{
      let inserted=0;
      for(const file of local){
        if(!supported.test(file.type)||file.size>MAX)continue;
        try{
          await attachPhoto(file,target,Boolean(range),range);
          inserted++;
          range=focusNote===target?caret(null):null;
        }catch(_){}
      }
      if(!inserted&&focusNote===target)status(labels()[2]);
      else if(inserted&&focusNote===target)document.getElementById('fnsPhotoStatus')?.remove();
      return inserted>0;
    }).catch(()=>false);
    return insertTail;
  }
  function accept(data,e){
    const items=files(data);
    if(!focusNote||closing||!items.length)return false;
    progress(insert(items,focusNote,caret(e)));
    return true;
  }
  function fromClipboard(){
    if(!focusNote||closing)return Promise.resolve(false);
    // The native cache is single-use. Lock before the read, not only
    // during decoding; normal close must also wait for this first step.
    if(!clipboardJob)clipboardJob=progress(readPhoto(focusNote,caret(null)).finally(()=>{clipboardJob=null;}));
    return clipboardJob;
  }
  function browserPhoto(uri){
    const header='data:image/jpeg;base64,';
    if(typeof uri!=='string'||uri.length>3*1024*1024||!uri.startsWith(header))return null;
    const bytes=uri.slice(header.length);
    if(!/^[A-Za-z0-9+/]+={0,2}$/.test(bytes))return null;
    try{
      const binary=atob(bytes);
      if(binary.charCodeAt(0)!==255||binary.charCodeAt(1)!==216||binary.charCodeAt(2)!==255)return null;
      const data=Uint8Array.from(binary,c=>c.charCodeAt(0));
      return new File([data],'browser.jpg',{type:'image/jpeg'});
    }catch(_){return null;}
  }
  async function readPhoto(target,range){
    try{
      if(window.fnsWin.platform==='android'&&window.fnsWin.readBrowserPhoto){
        const uri=await window.fnsWin.readBrowserPhoto();
        // A failed private handoff is not permission to insert an
        // unrelated image from the system clipboard instead.
        if(uri!=null){
          const photo=browserPhoto(uri);
          if(photo)return insert([photo],target,range);
          if(focusNote===target)status(labels()[2]);
          return false;
        }
      }
      if(closing)return false;
      const data=await navigator.clipboard?.read?.();
      const f=[];
      for(const item of data||[]){
        const mime=item.types.find(t=>supported.test(t));
        if(mime){const blob=await item.getType(mime);if(blob.size<=MAX)f.push(new File([blob],'pasted-photo',{type:mime}));}
        if(f.length===4)break;
      }
      if(f.length)return insert(f,target,range);
    }catch(_){}
    if(focusNote===target)status(labels()[1]);
    return false;
  }
  nfEditor.addEventListener('dragover',e=>{
    if(Array.from(e.dataTransfer?.types||[]).includes('Files')){e.preventDefault();e.dataTransfer.dropEffect='copy';}
  });
  nfEditor.addEventListener('drop',e=>{
    e.preventDefault();
    if(!accept(e.dataTransfer,e)&&/text\/uri-list|text\/html/.test(Array.from(e.dataTransfer?.types||[]).join(' ')))status(labels()[1]);
  });
  window.fnsPhotoTransfer=Object.freeze({accept,fromClipboard,label:()=>labels()[0]});
})();

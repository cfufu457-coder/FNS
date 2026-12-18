/* Move one portable note, never a workspace or board. Plain text and
   Markdown sources are imported literally by the trusted local renderer. */
(() => {
  'use strict';
  if(window.fnsWin.desktopSlim)return;
  const FORMAT='fns-note', VERSION=1, SLIDE_VERSION=2, TEXT_LIMIT=1024*1024;
  const labels={
    ru:['Импорт заметки','Сохранить заметку в файл','Заметка добавлена.','Нужен файл .fns-note.json, .txt или .md. Текст до 1 МиБ.','Исходная доска удалена. Заметка не добавлена.','Не удалось сохранить заметку.'],
    en:['Import note','Save note to file','Note imported.','Choose .fns-note.json, .txt or .md. Text files must be ≤1 MiB.','The original board was removed. The note was not imported.','Could not save the note.'],
    be:['Імпарт нататкі','Захаваць нататку ў файл','Нататка дададзеная.','Абярыце .fns-note.json, .txt ці .md. Тэкст да 1 МіБ.','Дошка выдалена. Нататка не дададзеная.','Не ўдалося захаваць нататку.'],
    de:['Notiz importieren','Notiz als Datei sichern','Notiz importiert.','Wähle .fns-note.json, .txt oder .md. Text bis 1 MiB.','Das ursprüngliche Board wurde gelöscht. Die Notiz wurde nicht importiert.','Notiz konnte nicht gespeichert werden.'],
    fr:['Importer une note','Enregistrer la note en fichier','Note importée.','Choisissez .fns-note.json, .txt ou .md. Texte de 1 Mio max.','Le tableau d’origine a été supprimé. La note n’a pas été importée.','Impossible d’enregistrer la note.'],
    zh:['导入便签','将便签保存为文件','便签已导入。','请选择 .fns-note.json、.txt 或 .md。文本不超过 1 MiB。','原看板已删除，未导入便签。','无法保存便签。'],
    hi:['नोट आयात करें','नोट फ़ाइल में सहेजें','नोट आयात हो गया।','.fns-note.json, .txt या .md चुनें। टेक्स्ट 1 MiB तक।','मूल बोर्ड हटा दिया गया। नोट आयात नहीं हुआ।','नोट सहेजा नहीं जा सका।'],
    ja:['メモを読み込む','メモをファイルに保存','メモを読み込みました。','.fns-note.json、.txt、.mdを選択。テキストは1 MiB以下。','元のボードが削除されたため、メモは読み込まれませんでした。','メモを保存できませんでした。']
  };
  const msg=i=>(labels[lang()]||labels.en)[i];
  const get=id=>document.getElementById(id);
  let destination=null, importBusy=false, exportBusy=false, stagedRevision=0, statusTimer=0;
  const phone=window.fnsWin.platform==='android';
  const field=document.createElement('input');field.type='file';field.id='fnsNoteImportFile';
  field.accept='.fns-note.json,.txt,.md,application/json,text/plain,text/markdown';field.hidden=true;document.body.append(field);
  const stateMessage=document.createElement('p');stateMessage.id='fnsNoteTransferStatus';stateMessage.setAttribute('role','status');
  stateMessage.hidden=true;
  stateMessage.style.cssText='position:fixed;inset:auto 12px 64px;max-width:38rem;margin:auto;z-index:109999;padding:8px 12px;pointer-events:none;color:var(--fns-design-text,#fff);background:var(--fns-design-panel,#261944);border:1px solid var(--fns-design-border,#9777cb);border-radius:8px;';
  document.body.append(stateMessage);
  function status(text){
    stateMessage.textContent=text;stateMessage.hidden=!text;
    clearTimeout(statusTimer);
    if(text)statusTimer=setTimeout(()=>{stateMessage.hidden=true;},7500);
  }
  function btn(id,icon,fn){
    const b=document.createElement('button');b.id=id;b.type='button';b.className=phone?'btn blue':'atlas-button';
    window.fnsIcons.set(b,icon);b.addEventListener('click',fn);return b;
  }
  function snapshotDestination(){
    if(!started||closing||!state.id||focusNote||hub.style.display!=='none'||
       document.body.classList.contains('fns-notes')||document.querySelector('dialog[open]'))return null;
    const target=db.boards.find(b=>b.id===state.id);
    const x=(wrap.clientWidth/2-panX)/zoom-120,y=(wrap.clientHeight/2-panY)/zoom-70;
    return target?{target,slot:[Math.max(0,Math.round(x)),Math.max(0,Math.round(y))]}:null;
  }
  const imp=btn('fnsNoteTransferImport','download',()=>{
    if(importBusy)return;
    if(stagedRevision>persisted){
      progress(flushDb()).catch(error=>showStorageError(error));
      return;
    }
    destination=snapshotDestination();
    if(destination)field.click();
  });
  const exp=btn('fnsNoteTransferExport','upload',()=>{
    if(exportBusy||!started||closing||!focusNote)return;
    exportBusy=exp.disabled=true;
    progress(exportFile()).catch(error=>status(error instanceof RangeError?error.message:msg(5)))
      .finally(()=>{exportBusy=exp.disabled=false;});
  });
  (phone?get('mobileActions'):get('toolbar')).append(imp);
  get('nfTop').append(exp);
  function localize(){
    for(const [b,index] of [[imp,0],[exp,1]]){
      const label=msg(index);
      b.title=label;b.setAttribute('aria-label',label);
      if(phone){b.dataset.text=label;if(b===imp)b.textContent=label;}
    }
  }
  localize();
  new MutationObserver(localize).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});

  function clean(raw){
    return window.fnsClean.board({name:'',notes:[raw],links:[]}).notes[0];
  }
  function escaped(text){
    return text.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/\n/g,'<br>');
  }
  async function decode(file){
    const name=String(file.name).toLowerCase();
    if(name.endsWith('.fns-note.json')){
      const data=await readTransfer(file);
      if(!data||Array.isArray(data)||typeof data!=='object'||Object.keys(data).length!==4||
        data.app!=='FNS'||data.format!==FORMAT||![VERSION,SLIDE_VERSION].includes(data.version)||
        !data.note||typeof data.note!=='object'||Array.isArray(data.note)||
        (data.version===VERSION&&window.fnsClean.hasSlideStyle(data.note)))throw new Error(msg(3));
      return clean({...data.note,id:freshId('n')});
    }
    if(!/\.(?:txt|md)$/.test(name)||file.size>TEXT_LIMIT)throw new Error(msg(3));
    const bytes=new Uint8Array(await file.arrayBuffer());
    const encoding=bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8';
    const text=new TextDecoder(encoding,{fatal:true}).decode(bytes).replace(/\r\n?/g,'\n');
    if(!text.trim()||text.includes('\u0000')||new Blob([text]).size>TEXT_LIMIT)throw new Error(msg(3));
    return clean({id:freshId('n'),html:escaped(text),text,imgs:[],
       ...window.fnsNoteMode?.defaults?.({documentOnly:true})});
  }
  function rekey(note){
    const marks=new Map(note.marks.map(m=>[m.id,freshId('m')]));
    note.marks.forEach(m=>{m.id=marks.get(m.id);});
    note.markLinks=note.markLinks.map(([a,b])=>[marks.get(a),marks.get(b)]);
    for(const img of note.imgs)img.id=freshId('img');
    if(note.html.includes('data-id=')){
      const template=document.createElement('template');template.innerHTML=note.html;
      for(const img of template.content.querySelectorAll('.doc-img[data-id],img[data-id]'))img.dataset.id=freshId('img');
      note.html=template.innerHTML;
    }
  }
  async function importFile(file,selection){
    const n=await decode(file);
    const parent=selection.target;
    if(!db.boards.includes(parent)){status(msg(4));return;}
    if(parent.notes.length>=10000||db.boards.reduce((sum,b)=>sum+b.notes.length,0)>=50000)throw new Error(msg(3));
    rekey(n);
    const [x,y]=nextNoteSlot(...selection.slot,parent.notes,220),now=Date.now();
    Object.assign(n,{x,y,created:now,updated:now});
    const oldUpdated=parent.updated;parent.notes.push(n);parent.updated=now;
    // Do not leave an over-limit workspace in memory just to fail every save.
    if(new Blob([JSON.stringify(db)]).size>FNS_MAX_BYTES){parent.notes.pop();parent.updated=oldUpdated;throw new RangeError(issueLabel('large'));}
    persistDb();stagedRevision=revision;
    if(state.id===parent.id&&!focusNote&&hub.style.display==='none')render();
    if(window.fnsNavigator?.current()==='notes')window.fnsNavigator.sync();
    try{await flushDb();status(msg(2));}
    catch(error){showStorageError(error);}
  }
  field.addEventListener('change',()=>{
    const file=field.files[0],selection=destination;field.value='';destination=null;
    if(!file||!selection||importBusy||closing)return;
    status('');importBusy=imp.disabled=true;
    progress(importFile(file,selection)).catch(error=>status(error instanceof RangeError?error.message:msg(3)))
      .finally(()=>{importBusy=imp.disabled=false;});
  });

  async function exportFile(){
    const n=focusNote;snapshotEditor();
    const note=clean(n);
    const data={app:'FNS',format:FORMAT,version:window.fnsClean.hasSlideStyle(note)?SLIDE_VERSION:VERSION,note};
    const blob=new Blob([JSON.stringify(data)],{type:'application/json'});
    if(blob.size>FNS_MAX_BYTES)throw new RangeError(issueLabel('large'));
    const name=(note.text.split('\n')[0].trim()||'FNS note').slice(0,60);
    if(FNS_NATIVE){
      if(await window.fnsWin.export(name,data)===true)status(transferLabel('saved'));
      return;
    }
    const a=document.createElement('a'),url=URL.createObjectURL(blob);
    a.href=url;
    a.download=(name.replace(/[\\/:*?"<>|\u0000-\u001f]/g,'').trim()||'note')+'.fns-note.json';
    a.click();setTimeout(()=>URL.revokeObjectURL(url),3000);
  }
})();

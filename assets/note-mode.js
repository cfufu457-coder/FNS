/* A note may have a document and a slide deck. Switching changes its active
 * view, not either document's contents. New-note preferences are not applied
 * retroactively to imported or existing notes. */
(() => {
  'use strict';
  if(window.fnsWin.desktopSlim)return; // Desktop documents will return as modules.
  const words={
    ru:['Режим заметки','Документ','Презентация','Режим новых заметок'],
    be:['Рэжым нататкі','Дакумент','Прэзентацыя','Рэжым новых нататак'],
    en:['Note editor mode','Document','Presentation','New note mode'],
    de:['Notizmodus','Dokument','Präsentation','Modus für neue Notizen'],
    fr:['Mode de la note','Document','Présentation','Mode des nouvelles notes'],
    zh:['便签模式','文档','演示文稿','新便签模式'],
    hi:['नोट मोड','दस्तावेज़','प्रस्तुति','नए नोट का मोड'],
    ja:['メモのモード','文書','プレゼンテーション','新規メモのモード']
  };
  const defaultWords={"ru":["Новые заметки","Формат новых заметок","По режиму (DOCX / PPTX)","Фон новых заметок","Линовка в новых заметках","Цвет новых карточек","Сбросить цвет"],"be":["Новыя нататкі","Фармат новых нататак","Паводле рэжыму (DOCX / PPTX)","Фон новых нататак","Лініі ў новых нататках","Колер новых картак","Скінуць колер"],"en":["New notes","Format for new notes","By mode (DOCX / PPTX)","Paper for new notes","Ruled paper for new notes","Color of new cards","Reset color"],"de":["Neue Notizen","Format für neue Notizen","Je nach Modus (DOCX / PPTX)","Papier für neue Notizen","Linien für neue Notizen","Farbe neuer Karten","Farbe zurücksetzen"],"fr":["Nouvelles notes","Format des nouvelles notes","Selon le mode (DOCX / PPTX)","Papier des nouvelles notes","Lignes des nouvelles notes","Couleur des nouvelles cartes","Réinitialiser la couleur"],"zh":["新便签","新便签格式","按模式（DOCX / PPTX）","新便签纸张","新便签横线","新卡片颜色","重置颜色"],"hi":["नए नोट","नए नोट का फ़ॉर्मैट","मोड के अनुसार (DOCX / PPTX)","नए नोट का कागज़","नए नोट में लाइनें","नए कार्ड का रंग","रंग रीसेट करें"],"ja":["新規メモ","新規メモの形式","モードに応じる（DOCX / PPTX）","新規メモの用紙","新規メモの罫線","新規カードの色","色を戻す"]};
  const formats=['docx','pptx','pdf','txt','md'];
  const cardHex=/^#[0-9a-f]{6}$/i;
  const makeSelect=id=>{
    const el=document.createElement('select');
    el.id=id;
    for(const mode of ['document','presentation'])el.add(new Option('',mode));
    return el;
  };
  const select=makeSelect('fnsNoteEditorMode');
  const pref=makeSelect('fnsDefaultEditorMode');
  const section=document.createElement('details'), summary=document.createElement('summary');
  section.id='fnsNewNoteDefaults';section.append(summary);
  function labelled(control,key){
    const row=document.createElement('label'), title=document.createElement('span');
    row.className='tp-row fns-note-mode-pref';
    title.dataset.noteDefaultLabel=String(key);
    row.append(title,control);section.append(row);
    return control;
  }
  labelled(pref,0);
  const format=labelled(document.createElement('select'),1);
  format.id='fnsDefaultExportFormat';
  format.add(new Option('',''));
  for(const name of formats)format.add(new Option(name.toUpperCase(),name));
  const paper=labelled(document.createElement('select'),3);
  paper.id='fnsDefaultNoteTemplate';
  const paperNames={
    ru:['Фиолет','Бумага','Ночь','Закат','Лес','Океан','Роза','Минимал','Винтаж'],
    en:['Violet','Paper','Night','Sunset','Forest','Ocean','Rose','Minimal','Vintage'],
    be:['Фіялет','Папера','Ноч','Захад','Лес','Акіян','Ружа','Мінімалізм','Вінтаж'],
    de:['Violett','Papier','Nacht','Sonnenuntergang','Wald','Ozean','Rose','Minimal','Vintage'],
    fr:['Violet','Papier','Nuit','Coucher de soleil','Forêt','Océan','Rose','Minimal','Vintage'],
    zh:['紫色','纸张','夜色','日落','森林','海洋','玫瑰','极简','复古'],
    hi:['बैंगनी','कागज़','रात','सूर्यास्त','जंगल','सागर','गुलाब','सादा','विंटेज'],
    ja:['紫','用紙','夜','夕焼け','森','海','ローズ','ミニマル','ヴィンテージ']
  };
  Object.keys(NOTE_TEMPLATES).forEach(key=>paper.add(new Option('',key)));
  const lines=labelled(document.createElement('input'),4);
  lines.type='checkbox';lines.id='fnsDefaultNotePaperLines';
  const colorRow=document.createElement('div'), colorTitle=document.createElement('span');
  colorRow.className='tp-row fns-note-mode-pref';
  const color=document.createElement('input'), colorReset=document.createElement('button');
  color.type='color';color.id='fnsDefaultCardColor';
  colorReset.type='button';colorReset.className='btn dim2';
  colorRow.append(colorTitle,color,colorReset);section.append(colorRow);
  document.getElementById('setT').after(section);
  nfBack.after(select);


  function isPresentation(note){
    return note?.editorMode==='presentation';
  }
  function defaultMode(){
    return db?.settings?.defaultEditorMode==='presentation'?'presentation':'document';
  }
  function defaults({documentOnly=false}={}){
    const s=db.settings;
    const value={tpl:Object.hasOwn(NOTE_TEMPLATES,s.defaultNoteTemplate)?s.defaultNoteTemplate:'purple',
      paperLines:s.defaultNotePaperLines!==false,...window.fnsFont?.initial?.()};
    if(!documentOnly&&defaultMode()==='presentation')value.editorMode='presentation';
    if(formats.includes(s.defaultExportFormat))value.exportFormat=s.defaultExportFormat;
    if(cardHex.test(s.defaultCardColor||''))value.cardColor=s.defaultCardColor;
    return value;
  }
  function localize(){
    if(!started||!db)return;
    const t=words[lang()]||words.en;
    for(const el of [select,pref]){
      el.options[0].textContent=t[1];
      el.options[1].textContent=t[2];
    }
    select.setAttribute('aria-label',t[0]);
    select.title=t[0];
    const defaultsText=defaultWords[lang()]||defaultWords.en;
    summary.textContent=defaultsText[0];
    const labelText=[t[3],defaultsText[1],null,defaultsText[3],defaultsText[4]];
    for(const title of section.querySelectorAll('[data-note-default-label]'))title.textContent=labelText[title.dataset.noteDefaultLabel];
    format.options[0].textContent=defaultsText[2];
    format.value=formats.includes(db.settings.defaultExportFormat)?db.settings.defaultExportFormat:'';
    const names=paperNames[lang()]||paperNames.en;
    [...paper.options].forEach((opt,i)=>{opt.textContent=names[i];});
    paper.value=defaults().tpl;lines.checked=defaults().paperLines;
    colorTitle.textContent=defaultsText[5];color.setAttribute('aria-label',defaultsText[5]);
    color.value=db.settings.defaultCardColor||'#ffd27e';colorRow.hidden=!window.fnsCardColor;
    colorReset.textContent=defaultsText[6];colorReset.disabled=!db.settings.defaultCardColor;
    pref.value=defaultMode();
    select.value=isPresentation(focusNote)?'presentation':'document';
    select.disabled=pref.disabled=!window.fnsSlides;
  }
  function open(note){
    localize();
    return isPresentation(note)&&window.fnsSlides?.open(note)===true;
  }
  function close(){
    window.fnsSlides?.close();
  }
  function setDefault(key,value){
    if(!started||!db||closing)return;
    if(value===undefined)delete db.settings[key];
    else db.settings[key]=value;
    persistDb();
  }
  pref.addEventListener('change',()=>setDefault('defaultEditorMode',pref.value==='presentation'?'presentation':undefined));
  format.addEventListener('change',()=>setDefault('defaultExportFormat',formats.includes(format.value)?format.value:undefined));
  paper.addEventListener('change',()=>setDefault('defaultNoteTemplate',Object.hasOwn(NOTE_TEMPLATES,paper.value)&&paper.value!=='purple'?paper.value:undefined));
  lines.addEventListener('change',()=>setDefault('defaultNotePaperLines',lines.checked?undefined:false));
  color.addEventListener('change',()=>{
    if(cardHex.test(color.value)){setDefault('defaultCardColor',color.value);colorReset.disabled=false;}
  });
  colorReset.addEventListener('click',()=>{setDefault('defaultCardColor');color.value='#ffd27e';colorReset.disabled=true;});
  select.addEventListener('change',()=>{
    const note=focusNote;
    if(!note||closing||transitioning||!window.fnsSlides){localize();return;}
    const presentation=select.value==='presentation';
    if(presentation===isPresentation(note))return;
    if(presentation){
      // A pending document edit must be captured before the slide editor opens.
      snapshotEditor();closeNfMore();window.fnsNavigator?.collapsePaper();
      nfToolRange=null;markerExitPending=false;
      note.editorMode='presentation';
      open(note);
    }else{
      // Commit slide input (including IME composition) before changing views.
      close();
      delete note.editorMode;
      if(window.fnsMobileEditor)window.fnsMobileEditor.open();
    }
    note.updated=Date.now();
    markDirty();save(true);
    select.focus({preventScroll:true});
  });
  function preview(note){
    const text=note.text??stripHtmlPreview(note.html);
    if(!isPresentation(note))return text;
    return (note.slides??[]).map(slide=>[slide.title,slide.body].filter(Boolean).join('\n')).join('\n').trim()||text;
  }

  window.fnsNoteMode=Object.freeze({open,close,isPresentation,defaultMode,defaults,preview});
  new MutationObserver(localize).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  new MutationObserver(localize).observe(document.body,{attributes:true,attributeFilter:['inert']});
  new MutationObserver(()=>{if(themePanel.classList.contains('show'))localize();})
    .observe(themePanel,{attributes:true,attributeFilter:['class']});
})();

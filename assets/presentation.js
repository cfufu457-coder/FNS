/* Editable local slides. The rich-text document stays in note.html; the
 * slide editor never uses that HTML as markup or as a source to overwrite. */
(() => {
  'use strict';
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
  const msg=i=>(labels[document.documentElement.lang]||labels.en)[i];
  const positions=new WeakMap();
  const cap=(value,limit)=>typeof value==='string'?Array.from(value).slice(0,limit).join(''):'';
  const blank=()=>({title:'',body:''});
  const read=note=>Array.isArray(note?.slides)&&note.slides.length?note.slides:[blank()];
  const ordinal=i=>msg(5)+' '+(i+1);
  const el=(tag,id=null,cls=null)=>{
    const node=document.createElement(tag);
    if(id)node.id=id;
    if(cls)node.className=cls;
    return node;
  };
  let ui=null,note=null,index=0;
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
    if(note)paintList(false);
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
      remove=button('fnsSlideRemove',9,armDelete,'trash');
    toolbar.append(order,up,down,remove);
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
    card.append(tl,title,bl,text);
    stageScroll.append(card);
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
          if(note===current)status.textContent=msg(13);
        }).catch(showStorageError));
      }
    });
    ui={root,list,title,body:text,order,add,up,down,remove,confirm,cancel,status};
    updateLabels();
    new MutationObserver(updateLabels).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    return ui;
  }
  function paintList(rebuild){
    const slides=read(note);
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
      item.setAttribute('aria-label',ordinal(i)+' · '+title);
      if(i===index)item.setAttribute('aria-current','true');
      else item.removeAttribute('aria-current');
    });
    ui.order.value=(index+1)+' / '+slides.length;
    ui.order.setAttribute('aria-label',ordinal(index)+' / '+slides.length);
    ui.add.disabled=slides.length>=MAX_SLIDES;
    ui.up.disabled=index===0;ui.down.disabled=index>=slides.length-1;
    ui.remove.disabled=slides.length===1;
  }
  function paint(){
    const slide=read(note)[index]||blank();
    ui.title.value=cap(slide.title,TITLE_LIMIT);
    ui.body.value=cap(slide.body,BODY_LIMIT);
    paintList(false);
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
    const slides=read(note),before=slides[index]||blank();
    const title=bounded(ui.title,TITLE_LIMIT,composing),body=bounded(ui.body,BODY_LIMIT,composing);
    if(title===before.title&&body===before.body)return;
    const changed=slides.slice();
    changed[index]={title,body};
    replace(changed);
    ui.status.textContent='';
    paintList(false);
  }
  function select(chosen,focus){
    if(!note||chosen<0||chosen>=read(note).length)return;
    readEdits();
    disarm();
    index=chosen;positions.set(note,index);paint();
    if(focus)ui.list.children[index].firstElementChild.focus({preventScroll:true});
  }
  function addSlide(){
    if(!note)return;
    readEdits();
    const items=read(note);
    if(items.length>=MAX_SLIDES)return;
    disarm();
    const slides=items.slice();
    slides.splice(index+1,0,blank());
    index++;positions.set(note,index);replace(slides);paint();
    ui.title.focus({preventScroll:true});
  }
  function move(delta){
    if(!note)return;
    readEdits();
    const next=index+delta,slides=read(note).slice();
    if(next<0||next>=slides.length)return;
    disarm();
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
    if(!note||read(note).length<=1)return;
    ui.confirm.hidden=false;
    ui.cancel.focus({preventScroll:true});
  }
  function removeSlide(){
    if(!note||ui.confirm.hidden)return;
    const items=read(note);
    if(items.length<=1)return;
    const slides=items.slice();
    slides.splice(index,1);
    index=Math.min(index,slides.length-1);positions.set(note,index);
    disarm();replace(slides);paint();
    ui.list.children[index].firstElementChild.focus({preventScroll:true});
  }
  function close(){
    if(!note)return;
    readEdits();
    disarm();
    note=null;
    ui.root.hidden=true;
    noteFocus.removeAttribute('data-fns-presentation');
  }
  function open(target){
    if(!target||target.editorMode!=='presentation')return false;
    if(note===target)return true;
    if(note)close();
    mount();
    note=target;index=Math.max(0,Math.min(positions.get(target)||0,read(target).length-1));
    ui.root.hidden=false;
    noteFocus.setAttribute('data-fns-presentation','');
    ui.status.textContent='';
    paint();
    const initial=window.fnsMobileEditor?ui.list.children[index].firstElementChild:ui.title;
    initial.focus({preventScroll:true});
    return true;
  }
  function exportNotes(target){
    if(target===note)readEdits();
    return read(target).slice(0,MAX_SLIDES).map((slide,i)=>{
      // Assign plain text to each real paragraph, never an HTML string.
      const wrapper=el('div');
      for(const line of cap(slide?.body,BODY_LIMIT).split(/\r?\n/)){
        const p=el('p');p.textContent=line;wrapper.append(p);
      }
      return {title:cap(slide?.title,TITLE_LIMIT).trim()||ordinal(i),html:wrapper.innerHTML};
    });
  }
  window.fnsSlides=Object.freeze({open,close,exportNotes});
})();

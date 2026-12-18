/* A read-only local slide show. Never stores notes or fetches slide media. */
(() => {
  'use strict';
  if(window.fnsWin.desktopSlim)return; // Desktop documents will return as modules.
  const labels={
    ru:['Показ слайдов','Закрыть показ','Назад','Дальше','На весь экран','Выйти из полноэкранного режима','Слайд','Изображение на слайде'],
    be:['Паказ слайдаў','Закрыць паказ','Назад','Далей','На ўвесь экран','Выйсці з поўнаэкраннага рэжыму','Слайд','Выява на слайдзе'],
    en:['Slide show','Close slide show','Previous','Next','Full screen','Exit full screen','Slide','Slide image'],
    de:['Bildschirmpräsentation','Präsentation schließen','Zurück','Weiter','Vollbild','Vollbild verlassen','Folie','Bild auf der Folie'],
    fr:['Diaporama','Fermer le diaporama','Précédente','Suivante','Plein écran','Quitter le plein écran','Diapositive','Image de la diapositive'],
    zh:['幻灯片放映','关闭放映','上一页','下一页','全屏','退出全屏','幻灯片','幻灯片图片'],
    hi:['स्लाइड शो','स्लाइड शो बंद करें','पिछली','अगली','पूर्ण स्क्रीन','पूर्ण स्क्रीन से बाहर','स्लाइड','स्लाइड की छवि'],
    ja:['スライドショー','スライドショーを閉じる','前へ','次へ','全画面','全画面を終了','スライド','スライド画像']
  };
  const msg=i=>(labels[document.documentElement.lang]||labels.en)[i];
  const layouts=['text','title','image-left','image-right'];
  const cap=(v,n)=>typeof v==='string'?Array.from(v).slice(0,n).join(''):'';
  const el=(tag,id=null,cls=null)=>{const a=document.createElement(tag);if(id)a.id=id;if(cls)a.className=cls;return a;};
  let ui,show=null,gesture=null;
  function color(value){
    const hex=typeof value==='string'&&/^#[a-f0-9]{6}$/.test(value)?value:'#202635';
    const linear=[1,3,5].map(x=>parseInt(hex.slice(x,x+2),16)/255)
      .map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);
    const y=linear[0]*.2126+linear[1]*.7152+linear[2]*.0722;
    return [hex,1.05/(y+.05)>=(y+.05)/.05?'#ffffff':'#000000'];
  }
  function validImage(value){
    if(typeof value!=='string'||value.length>200000||!value.startsWith('data:image/jpeg;base64,'))return '';
    try{return window.fnsClean.image(value)||'';}catch(_){return '';}
  }
  function bodyOf(text){
    const frag=document.createDocumentFragment();
    let list=null;
    for(const line of text.split(/\r?\n/)){
      const bullet=/^\s*[-*•]\s+(\S.*)$/u.exec(line);
      if(bullet){
        if(!list){list=el('ul');frag.append(list);}
        const li=el('li');li.textContent=bullet[1];list.append(li);
      }else{
        list=null;
        if(!line.trim())continue;
        const p=el('p');p.textContent=line;frag.append(p);
      }
    }
    return frag;
  }
  function toggleFull(){
    if(!show)return;
    const call=document.fullscreenElement===ui.dialog?()=>document.exitFullscreen?.():()=>ui.dialog.requestFullscreen?.();
    try{Promise.resolve(call()).catch(()=>{});}catch(_){}
  }
  function localize(){
    if(!ui)return;
    ui.label.textContent=msg(0);ui.close.textContent=msg(1);ui.prev.textContent=msg(2);ui.next.textContent=msg(3);
    const inFull=document.fullscreenElement===ui.dialog;
    ui.full.textContent=msg(inFull?5:4);
    ui.full.hidden=!document.fullscreenEnabled||typeof ui.dialog.requestFullscreen!=='function';
    ui.image.alt=msg(7);
  }
  function paint(){
    if(!show)return;
    localize();
    const item=show.slides[show.index],layout=item.layout==='title'?'title':item.image&&item.layout!=='text'?item.layout:'text';
    const [bg,ink]=color(item.background);
    ui.frame.dataset.layout=layout;ui.frame.style.setProperty('--ps-show-bg',bg);ui.frame.style.setProperty('--ps-show-ink',ink);
    ui.title.textContent=item.title.trim()||msg(6)+' '+(show.index+1);
    ui.text.hidden=layout==='title'||!item.body.trim();
    ui.text.replaceChildren(...(ui.text.hidden?[]:[bodyOf(item.body)]));
    if(item.image&&(layout==='image-left'||layout==='image-right')){
      if(ui.image.getAttribute('src')!==item.image)ui.image.src=item.image;
      ui.figure.hidden=false;
    }else{
      ui.figure.hidden=true;ui.image.removeAttribute('src');
    }
    ui.text.scrollTop=0;ui.work.scrollTop=0;
    ui.position.value=(show.index+1)+' / '+show.slides.length;
    ui.position.setAttribute('aria-label',msg(6)+' '+ui.position.value);
    ui.prev.disabled=show.index===0;ui.next.disabled=show.index>=show.slides.length-1;
  }
  function move(index){
    if(!show)return;
    const next=Math.max(0,Math.min(show.slides.length-1,index));
    if(next===show.index)return;
    const before=document.activeElement;
    show.index=next;paint();
    // Disabling the pressed Next/Previous button should not throw keyboard
    // focus out of the dialog or leave a blind user on a disabled control.
    if(before===ui.next&&ui.next.disabled)ui.prev.focus({preventScroll:true});
    else if(before===ui.prev&&ui.prev.disabled)ui.next.focus({preventScroll:true});
  }
  function finish(){
    if(!show)return false;
    const from=show.origin;
    show=null;gesture=null;
    if(document.fullscreenElement===ui.dialog){
      try{Promise.resolve(document.exitFullscreen?.()).catch(()=>{});}catch(_){}
    }
    if(ui.dialog.open)ui.dialog.close();
    ui.image.removeAttribute('src');ui.text.replaceChildren();ui.title.textContent='';
    if(from?.isConnected)from.focus({preventScroll:true});
    return true;
  }
  function keys(e){
    if(!show||e.isComposing||e.altKey||e.ctrlKey||e.metaKey)return;
    let next;
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();finish();return;}
    if(e.key==='ArrowRight'||e.key==='PageDown')next=show.index+1;
    else if(e.key==='ArrowLeft'||e.key==='PageUp')next=show.index-1;
    else if(e.key==='Home')next=0;
    else if(e.key==='End')next=show.slides.length-1;
    else if(e.key===' '&&!e.target.closest?.('button'))next=show.index+(e.shiftKey?-1:1);
    if(next!==undefined){e.preventDefault();e.stopPropagation();move(next);}
  }
  function button(id,act){
    const b=el('button',id);b.type='button';b.addEventListener('click',act);return b;
  }
  function mount(){
    if(ui)return;
    const dialog=el('dialog','fnsSlideShowDialog'),head=el('header',null,'ps-show-header'),
      label=el('h2','fnsSlideShowLabel'),close=button('fnsSlideShowClose',finish),
      work=el('div',null,'ps-show-workspace'),frame=el('article','fnsSlideShowFrame'),
      title=el('h2','fnsSlideShowTitle'),text=el('div','fnsSlideShowText'),
      figure=el('figure','fnsSlideShowFigure'),image=el('img','fnsSlideShowImage'),
      foot=el('footer',null,'ps-show-controls'),prev=button('fnsSlideShowPrev',()=>{if(show)move(show.index-1);}),
      position=el('output','fnsSlideShowPosition'),
      next=button('fnsSlideShowNext',()=>{if(show)move(show.index+1);}),full=button('fnsSlideShowFull',toggleFull);
    dialog.setAttribute('aria-labelledby',label.id);frame.setAttribute('aria-labelledby',title.id);
    position.setAttribute('role','status');position.setAttribute('aria-live','polite');
    image.decoding='async';image.draggable=false;
    text.tabIndex=0;text.setAttribute('role','region');text.setAttribute('aria-labelledby',title.id);
    figure.append(image);frame.append(title,text,figure);work.append(frame);
    head.append(label,close);foot.append(prev,position,next,full);dialog.append(head,work,foot);document.body.append(dialog);
    ui={dialog,label,close,work,frame,title,text,figure,image,prev,position,next,full};
    dialog.addEventListener('keydown',keys);
    dialog.addEventListener('cancel',e=>{e.preventDefault();finish();});
    dialog.addEventListener('close',()=>{if(!dialog.open&&show)finish();});
    document.addEventListener('fullscreenchange',localize);
    new MutationObserver(()=>{if(show)paint();else localize();})
      .observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    work.addEventListener('pointerdown',e=>{
      if(e.isPrimary&&e.pointerType==='touch')gesture={id:e.pointerId,x:e.clientX,y:e.clientY};
    });
    work.addEventListener('pointercancel',e=>{if(gesture?.id===e.pointerId)gesture=null;});
    work.addEventListener('pointerup',e=>{
      if(gesture?.id!==e.pointerId||!show)return;
      const {x,y}=gesture;gesture=null;
      const dx=e.clientX-x,dy=e.clientY-y;
      if(Math.abs(dx)>=65&&Math.abs(dx)>Math.abs(dy)*1.6)move(show.index+(dx<0?1:-1));
    });
  }
  function open(slides,index=0,origin=document.activeElement){
    if(show||!Array.isArray(slides)||!slides.length||document.querySelector('dialog[open]'))return false;
    const items=slides.slice(0,40).map(s=>({
      title:cap(s?.title,160),body:cap(s?.body,8000),image:validImage(s?.image),
      layout:layouts.includes(s?.layout)?s.layout:'text',background:s?.background
    }));
    mount();
    show={slides:items,index:Math.max(0,Math.min(items.length-1,Number.isInteger(index)?index:0)),origin};
    paint();
    try{ui.dialog.showModal();}catch(_){show=null;return false;}
    ui.close.focus({preventScroll:true});
    return true;
  }
  window.fnsWin.onBack(finish);
  window.fnsSlideShow=Object.freeze({open});
})();

/* Colors of canvas cards are independent of their label and editor paper.
   Absent = legacy appearance; null = explicit current theme default. */
(() => {
  'use strict';
  const swatches = [
    '#ffffff','#f2e7d5','#c6bdad','#656b79','#252832','#141019',
    '#f5b5bb','#f97797','#d54057','#b53629','#fa8b51','#ffd466',
    '#adce62','#42bb89','#2d8e56','#55ccce','#4dbbff','#2771cb',
    '#b2a1ff','#8d5be8','#583da8','#f4acdd','#b6458d','#432946'
  ];
  const copy = {
    ru:['Цвет карточки','Свой HEX-цвет','Применить','Цвет темы','Закрыть','Введите 6 цифр или букв A–F, например #7AB4DC.'],
    en:['Card color','Custom hex color','Apply','Theme default','Close','Enter six hex digits, e.g. #7AB4DC.'],
    be:['Колер карткі','Свой HEX-колер','Ужыць','Колер тэмы','Закрыць','Увядзіце шэсць знакаў HEX, напрыклад #7AB4DC.'],
    de:['Kartenfarbe','Eigene Hex-Farbe','Anwenden','Designstandard','Schließen','Gib sechs Hex-Zeichen ein, z. B. #7AB4DC.'],
    fr:['Couleur de la carte','Couleur hex personnalisée','Appliquer','Couleur du thème','Fermer','Saisissez six chiffres hexadécimaux, par ex. #7AB4DC.'],
    zh:['卡片颜色','自定义 HEX 颜色','应用','主题默认色','关闭','输入六位十六进制数，例如 #7AB4DC。'],
    hi:['कार्ड का रंग','कस्टम HEX रंग','लागू करें','थीम का रंग','बंद करें','छह HEX अंक डालें, जैसे #7AB4DC।'],
    ja:['カードの色','カスタム HEX 色','適用','テーマの既定色','閉じる','例：#7AB4DC のように16進数6桁を入力してください。']
  };
  const msg = () => copy[lang()] || copy.en;
  const valid = value => typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value);
  let current = null, modal, title, preview, form, input, field, apply, reset, cancel, chips;
  function color(n) { return Object.hasOwn(n,'cardColor') ? n.cardColor : n.bg || n.flag || null; }
  function ink(hex) {
    const [r,g,b] = hexToRgb(hex).map(v => {
      v /= 255;
      return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
    });
    return .2126*r + .7152*g + .0722*b > .1791288 ? '#000000' : '#ffffff';
  }
  function applyCard(el,n) {
    const explicit = Object.hasOwn(n,'cardColor');
    const custom = explicit && valid(n.cardColor) ? n.cardColor : null;
    // The historic gradient is only for legacy notes. Clearing the color
    // resumes the current theme even when an older marker or bg is present.
    el.style.background = explicit ? '' : noteBgCss(n.bg);
    if(custom){
      el.dataset.cardColor = custom;
      el.style.setProperty('--note-card-color',custom);
      el.style.setProperty('--note-card-ink',ink(custom));
    }else{
      delete el.dataset.cardColor;
      el.style.removeProperty('--note-card-color');
      el.style.removeProperty('--note-card-ink');
    }
    const button = el.querySelector('.note-card-color');
    if(button)button.style.setProperty('--card-color-swatch',custom || 'transparent');
  }
  function button(id,klass,fn) {
    const b = document.createElement('button');b.type='button';
    if(id)b.id=id;
    b.className=klass;
    if(fn)b.addEventListener('click',fn);
    return b;
  }
  function dismiss() {
    if(!modal?.open)return false;
    const origin=current?.origin;
    current=null;
    modal.close();
    if(origin?.isConnected&&origin.getClientRects().length)origin.focus({preventScroll:true});
    return true;
  }
  function commit(value) {
    const session=current;
    if(!session||!started||closing||state.id!==session.board||get(session.note.id)!==session.note){
      dismiss();
      return;
    }
    const n=session.note;
    if((Object.hasOwn(n,'cardColor')&&n.cardColor===value)||(value===null&&!color(n))){
      dismiss();
      return;
    }
    n.cardColor=value;
    n.updated=Date.now();
    const card=board.querySelector('.note[data-id="'+n.id+'"]');
    if(card){
      applyCard(card,n);
      const stamp=card.querySelector('.stamp');
      if(stamp)stamp.textContent=fmtTs(n.updated);
    }
    markDirty();save();
    dismiss();
  }
  function localize() {
    if(!modal)return;
    const s=msg();
    title.textContent=s[0];field.textContent=s[1];apply.textContent=s[2];reset.textContent=s[3];cancel.textContent=s[4];
    for(const chip of chips)chip.setAttribute('aria-label',s[0]+' '+chip.dataset.hex.toUpperCase());
  }
  function sync() {
    const hex = color(current.note);
    const selected = valid(hex) ? hex.toLowerCase() : null;
    input.value=selected || '';
    input.setCustomValidity('');
    preview.style.setProperty('--card-color-swatch',selected || 'transparent');
    for(const chip of chips)chip.setAttribute('aria-pressed',String(selected===chip.dataset.hex));
    reset.setAttribute('aria-pressed',String(!selected));
  }
  function mount() {
    modal=document.createElement('dialog');modal.id='fnsCardColorDialog';modal.className='note-card-palette';
    modal.setAttribute('aria-labelledby','fnsCardColorTitle');
    const header=document.createElement('header');
    title=document.createElement('h2');title.id='fnsCardColorTitle';
    preview=document.createElement('span');preview.className='card-color-preview';preview.setAttribute('aria-hidden','true');
    cancel=button('fnsCardColorCancel','card-color-cancel',dismiss);
    header.append(preview,title,cancel);
    const grid=document.createElement('div');grid.className='card-color-swatches';
    chips=swatches.map(hex=>{
      const chip=button(null,'card-color-chip',()=>commit(hex));
      chip.dataset.hex=hex;chip.style.setProperty('--card-color-swatch',hex);return chip;
    });
    grid.append(...chips);
    form=document.createElement('form');form.className='card-color-form';form.noValidate=true;
    const label=document.createElement('label');
    field=document.createElement('span');
    input=document.createElement('input');input.type='text';input.id='fnsCardColorHex';input.className='card-color-custom';
    input.autocomplete='off';input.spellcheck=false;input.maxLength=9;input.placeholder='#7AB4DC';
    label.append(field,input);
    apply=button('fnsCardColorApply','card-color-apply');apply.type='submit';
    reset=button('fnsCardColorReset','card-color-clear',()=>commit(null));
    const actions=document.createElement('div');actions.className='card-color-actions';actions.append(apply,reset);
    form.append(label,actions);
    form.addEventListener('submit',e=>{
      e.preventDefault();
      const raw=input.value.trim(),hex=raw.startsWith('#')?raw:'#'+raw;
      if(!valid(hex)){input.setCustomValidity(msg()[5]);input.reportValidity();return;}
      commit(hex.toLowerCase());
    });
    input.addEventListener('input',()=>{
      input.setCustomValidity('');
      const raw=input.value.trim(),hex=raw.startsWith('#')?raw:'#'+raw;
      if(valid(hex))preview.style.setProperty('--card-color-swatch',hex);
    });
    modal.append(header,grid,form);
    modal.addEventListener('cancel',e=>{e.preventDefault();dismiss();});
    // Native dialog cancel owns Escape; never pass it to the note's Back key.
    modal.addEventListener('keydown',e=>{if(e.key==='Escape')e.stopPropagation();});
    modal.addEventListener('click',e=>{
      const r=modal.getBoundingClientRect();
      if(e.target===modal&&(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom))dismiss();
    });
    document.body.append(modal);
    new MutationObserver(localize).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    localize();
  }
  function open(n,origin) {
    const fromEditor=origin===editorButton;
    if(!started||closing||transitioning||linkMode||!state.id||get(n.id)!==n||
       (fromEditor?focusNote!==n:!!focusNote)||document.querySelector('dialog[open]'))return false;
    if(!modal)mount();
    exitPinMode();
    current={note:n,board:state.id,origin};
    sync();
    modal.showModal();
    const selected=chips.find(chip=>chip.getAttribute('aria-pressed')==='true');
    (selected||chips[0]).focus({preventScroll:true});
    return true;
  }
  function trigger(n) {
    const b=button(null,'note-card-color',e=>{
      e.stopPropagation();open(n,e.currentTarget);
    });
    b.addEventListener('pointerdown',e=>e.stopPropagation());
    b.title=msg()[0];b.setAttribute('aria-label',msg()[0]);b.setAttribute('aria-haspopup','dialog');
    b.setAttribute('aria-controls','fnsCardColorDialog');
    window.fnsIcons.set(b,'palette');return b;
  }
  const editorButton=button('fnsNoteCardColorEditor','atlas-button',e=>{
    e.stopPropagation();
    if(focusNote)open(focusNote,e.currentTarget);
  });
  editorButton.setAttribute('aria-haspopup','dialog');
  editorButton.setAttribute('aria-controls','fnsCardColorDialog');
  window.fnsIcons.set(editorButton,'palette');
  function placeEditorButton(){
    const anchor=noteFocus.hasAttribute('data-fns-presentation')
      ? document.getElementById('fnsNoteEditorMode')
      : document.getElementById('nfTplGrid');
    if(anchor&&editorButton.parentElement!==anchor.parentElement){
      if(anchor.id==='nfTplGrid')anchor.before(editorButton);
      else anchor.after(editorButton);
    }
    const label=msg()[0];
    editorButton.textContent=label;
    editorButton.title=label;
    editorButton.setAttribute('aria-label',label);
  }
  placeEditorButton();
  new MutationObserver(placeEditorButton).observe(noteFocus,{attributes:true,attributeFilter:['data-fns-presentation']});
  new MutationObserver(placeEditorButton).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  window.fnsWin.onBack(dismiss);
  window.fnsCardColor=Object.freeze({applyCard,open,trigger,color,label:()=>msg()[0]});
})();

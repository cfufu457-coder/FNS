/* Each installation owns its assistant profile. Files are decoded and scaled
 * locally; the raw file and the creator's personal reference are never stored. */
(() => {
  'use strict';
  const DEFAULT = 'Cfufix';
  const MAX_DATA = 350000;
  const MAX_FILE = 8 * 1024 * 1024;
  const safeName = name => typeof name === 'string'
    ? [...name.replace(/[\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().replace(/\s+/g,' ')].slice(0,32).join('')
    : '';
  function safeImage(value){
    if(typeof value!=='string'||value.length>MAX_DATA)return null;
    const match=/^data:image\/(png|webp|jpeg);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
    if(!match||match[2].length<16||match[2].length%4!==0)return null;
    try{
      const head=atob(match[2].slice(0,16));
      const valid=match[1]==='png'?head.slice(0,4)==='PNG':match[1]==='jpeg'?head.slice(0,3)==='ÿØÿ':head.slice(0,4)==='RIFF'&&head.slice(8,12)==='WEBP';
      return valid?value:null;
    }catch(_){return null;}
  }
  function clean(src){
    return {name: safeName(src?.name) || DEFAULT, idle:safeImage(src?.idle), exit:safeImage(src?.exit)};
  }
  function get(){ return clean(db?.settings?.assistantProfile); }
  const strings = {
    ru:['Образ проводника','Как его зовут','Приветствие','Уход','Загрузить спрайт','Сбросить спрайт','Сохранить','Закрыть','Создатель FNS, автор модели и персонажа Cfufix:','Не удалось открыть этот рисунок. Выбери PNG, JPG или WebP до 8 МБ.'],
    en:['Guide appearance','Name','Greeting','Departure','Load sprite','Reset sprite','Save','Close','Creator of FNS and of the Cfufix model and character:','Could not open this image. Choose a PNG, JPG or WebP under 8 MB.'],
    be:['Вобраз правадніка','Імя','Прывітанне','Сыход','Загрузіць спрайт','Скінуць спрайт','Захаваць','Закрыць','Стваральнік FNS, аўтар мадэлі і персанажа Cfufix:','Абяры PNG, JPG або WebP да 8 МБ.'],
    de:['Assistent gestalten','Name','Begrüßung','Abschied','Bild laden','Bild zurücksetzen','Speichern','Schließen','Ersteller von FNS, Modell und Figur Cfufix:','Wähle PNG, JPG oder WebP bis 8 MB.'],
    fr:['Apparence du guide','Nom','Accueil','Départ','Charger une image','Réinitialiser','Enregistrer','Fermer','Création de FNS, du modèle et du personnage Cfufix :','Choisis une image PNG, JPG ou WebP de moins de 8 Mo.'],
    zh:['助手外观','名字','问候','离开','加载图片','重置图片','保存','关闭','FNS、Cfufix 模型及角色的创作者：','请选择不超过 8 MB 的 PNG、JPG 或 WebP。'],
    hi:['सहायक का रूप','नाम','स्वागत','विदाई','चित्र चुनें','चित्र रीसेट करें','सहेजें','बंद करें','FNS, Cfufix मॉडल और चरित्र के निर्माता:','8 MB तक का PNG, JPG या WebP चुनें।'],
    ja:['ガイドの外見','名前','あいさつ','退出','画像を選ぶ','画像をリセット','保存','閉じる','FNS・Cfufix モデル・キャラクターの制作者：','8 MB 以下の PNG、JPG、WebP を選んでください。']
  };
  const labels = () => strings[document.documentElement.lang] || strings.en;
  const create=(tag,cls)=>{const e=document.createElement(tag);if(cls)e.className=cls;return e;};
  let dialog, generation=0, settingsButton, draft, openPrev, jobs=0;
  let nameInput, title, nameLabel, errorBox, saveButton, closeButton, aboutSummary, creditIntro;
  const fields={};
  function renderLabels(){
    const t=labels();
    if(settingsButton){settingsButton.textContent=t[0];window.fnsIcons.set(settingsButton,'edit');}
    if(aboutSummary)aboutSummary.textContent=({ru:'О FNS',be:'Пра FNS',en:'About FNS',de:'Über FNS',fr:'À propos de FNS',zh:'关于 FNS',hi:'FNS के बारे में',ja:'FNS について'})[document.documentElement.lang]||'About FNS';
    if(creditIntro)creditIntro.textContent=t[8]+' ';
    if(!dialog)return;
    title.textContent=t[0]; nameLabel.textContent=t[1]; saveButton.textContent=t[6]; closeButton.textContent=t[7];
    for(const [id,i] of [['idle',2],['exit',3]]){
      const f=fields[id];f.title.textContent=t[i];f.load.textContent=t[4];f.reset.textContent=t[5];
    }
  }
  function preview(id){
    const f=fields[id];f.preview.replaceChildren();
    if(draft?.[id]){
      const img=create('img');img.alt='';img.src=draft[id];f.preview.append(img);
    }else f.preview.append(window.fnsIcons.node(id==='idle'?'paw':'launch'));
  }
  function button(label, fn){const e=create('button');e.type='button';e.textContent=label;e.addEventListener('click',fn);return e;}
  function close(){
    if(!dialog?.open)return;
    ++generation; jobs=0;
    if(typeof dialog.close==='function')dialog.close();
    else dialog.removeAttribute('open');
    draft=null;
    if(openPrev?.isConnected)openPrev.focus({preventScroll:true});
  }
  async function resized(file){
    if (!file || file.size > MAX_FILE) throw Error('size');
    const mime=(file.type||'').toLowerCase();
    if (mime && !['image/png','image/webp','image/jpeg'].includes(mime)) throw Error('type');
    if (!mime && !/\.(?:png|jpe?g|webp)$/i.test(file.name)) throw Error('type');
    const url=URL.createObjectURL(file);
    try {
      const img=await new Promise((ok,no)=>{
        const el=new Image(),timer=setTimeout(()=>no(Error('timeout')),10000);
        const done=(cb,v)=>{clearTimeout(timer);cb(v);};
        el.onload=()=>done(ok,el);el.onerror=()=>done(no,Error('decode'));el.src=url;
      });
      const w=img.naturalWidth,h=img.naturalHeight;
      if(!w||!h||w*h>24000000)throw Error('dimensions');
      const scale=Math.min(1,448/Math.max(w,h)), c=create('canvas');
      c.width=Math.max(1,Math.round(w*scale)); c.height=Math.max(1,Math.round(h*scale));
      c.getContext('2d').drawImage(img,0,0,c.width,c.height);
      for(const q of [.86,.73,.60]){
        const v=c.toDataURL('image/webp',q);
        if(safeImage(v))return v;
      }
      throw Error('capacity');
    } finally { URL.revokeObjectURL(url); }
  }
  function ensure(){
    if(dialog)return;
    dialog=create('dialog');dialog.id='fnsAssistantEditor';dialog.setAttribute('aria-labelledby','fnsAssistantTitle');
    title=create('h2');title.id='fnsAssistantTitle';
    const form=create('form');form.addEventListener('submit',e=>e.preventDefault());
    const label=create('label');nameLabel=create('span');nameInput=create('input');nameInput.type='text';nameInput.id='fnsAssistantName';nameInput.maxLength=64;nameInput.autocomplete='off';label.append(nameLabel,nameInput);
    const rows=create('div','fns-ap-rows');
    for(const id of ['idle','exit']){
      const box=create('section','fns-ap-card'), t=create('strong'), prev=create('div','fns-ap-preview'), actions=create('div','fns-ap-actions');
      const file=create('input');file.type='file';file.accept='image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp';file.hidden=true;file.id=id==='idle'?'fnsAssistantIdle':'fnsAssistantExit';
      const load=button('',()=>file.click()), reset=button('',()=>{if(draft){draft[id]=null;preview(id);}});
      file.addEventListener('change',async()=>{
        const f=file.files?.[0];file.value='';if(!f||!draft)return;
        const token=generation; 
        jobs++;saveButton.disabled=true;errorBox.textContent='';
        try {
          const data=await resized(f);
          if(token===generation&&draft){draft[id]=data;preview(id);}
        }catch(e){if(token===generation)errorBox.textContent=labels()[9];}
        finally{if(token===generation){jobs--;saveButton.disabled=jobs>0;}}
      });
      actions.append(load,reset);box.append(t,prev,actions,file);rows.append(box);fields[id]={title:t,preview:prev,load,reset};
    }
    errorBox=create('div');errorBox.id='fnsAssistantError';errorBox.setAttribute('role','status');
    const actions=create('div','fns-ap-actions');
    saveButton=button('',()=>{
      if(!db?.settings||!draft||jobs)return;
      draft.name=safeName(nameInput.value)||DEFAULT;
      db.settings.assistantProfile=clean(draft);
      persistDb(); window.dispatchEvent(new CustomEvent('fns:assistant-profile'));
      close();
    });
    closeButton=button('',close);actions.append(saveButton,closeButton);
    form.append(label,rows,errorBox,actions);dialog.append(title,form);document.body.append(dialog);
    dialog.addEventListener('cancel',e=>{e.preventDefault();close();});
    renderLabels();
  }
  function open(){
    ensure();if(dialog.open)return false;
    ++generation;draft=get();openPrev=document.activeElement;nameInput.value=draft.name;jobs=0;saveButton.disabled=false;errorBox.textContent='';
    renderLabels();preview('idle');preview('exit');
    if(typeof dialog.showModal==='function')dialog.showModal();else dialog.setAttribute('open','');
    nameInput.focus({preventScroll:true});return true;
  }
  function mountSettings(){
    const panel=document.getElementById('themePanel');
    if(!panel||settingsButton)return;
    settingsButton=button('',open);settingsButton.id='fnsAssistantSettings';settingsButton.className='btn blue';
    const group=document.getElementById('fnsCfufixSettings')||panel;
    group.append(settingsButton);
    const about=create('details');about.id='fnsAbout';
    aboutSummary=create('summary');
    const aboutHint=create('span');aboutHint.setAttribute('role','status');
    const credit=create('div');credit.id='fnsAssistantCredit';creditIntro=create('span');
    const link=create('a');link.textContent='cfufix_ktf · Twitch';link.href='https://www.twitch.tv/cfufix_ktf';link.target='_blank';link.rel='noopener noreferrer';
    link.addEventListener('click',e=>{
      if(!window.fnsWin?.native)return;
      e.preventDefault();
      if(window.fnsWin.openCreatorTwitch)window.fnsWin.openCreatorTwitch().catch(()=>aboutHint.textContent=link.href);
      else aboutHint.textContent=link.href;
    });
    credit.append(creditIntro,link);
    about.append(aboutSummary,credit,aboutHint);panel.append(about);
    renderLabels();
    new MutationObserver(renderLabels).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  }
  window.fnsAssistantProfile=Object.freeze({get,clean,safeImage,open,close,mountSettings,isOpen:()=>!!dialog?.open});
  window.fnsWin.onBack(()=>{if(!dialog?.open)return false;close();return true;});
  document.addEventListener('DOMContentLoaded',mountSettings,{once:true});
})();

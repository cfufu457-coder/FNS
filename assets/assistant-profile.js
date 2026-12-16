/* Each installation owns its assistant profile. Files are decoded and scaled
 * locally; the raw file and the creator's personal reference are never stored. */
(() => {
  'use strict';
  const DEFAULT = 'Cfufix';
  const MAX_DATA = 350000;
  const MAX_FILE = 8 * 1024 * 1024;
  const MAX_PIXELS = 24000000;
  const MAX_SIDE = 448;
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
  const spriteGuidance = {
    ru:['Пример','Твой спрайт','Персонаж смотрит на тебя и здоровается.','Тот же герой уходит или машет на прощание.',
        'Два спрайта одного персонажа. Для прозрачности — PNG или WebP; JPG тоже подойдёт. До 8 МиБ и 24 Мп на файл. Большие спрайты уменьшаются до 448 пикс. по длинной стороне.'],
    en:['Example','Your sprite','The character faces you and says hello.','The same character turns to leave or waves goodbye.',
        'Upload two pictures of the same character. Use PNG or WebP for transparency; JPG also works. Up to 8 MiB and 24 MP per file. Large sprites are scaled down to 448 px on their longest side.'],
    be:['Прыклад','Твой спрайт','Персанаж глядзіць на цябе і вітаецца.','Той жа персанаж паварочваецца або махае на развітанне.',
        'Загрузі дзве выявы аднаго персанажа. Для празрыстага фону выберы PNG або WebP; JPG таксама падыходзіць. Да 8 МіБ і 24 Мп на файл. Вялікія спрайты памяншаюцца да 448 пікс. па доўгім баку.'],
    de:['Beispiel','Deine Figur','Die Figur schaut dich an und begrüßt dich.','Dieselbe Figur dreht sich zum Gehen um oder winkt zum Abschied.',
        'Lade zwei Bilder derselben Figur hoch. PNG oder WebP erlauben einen transparenten Hintergrund; JPG geht auch. Bis 8 MiB und 24 MP pro Datei. Große Bilder werden auf 448 px an der längsten Seite verkleinert.'],
    fr:['Exemple','Ton image','Le personnage te regarde et te salue.','Le même personnage se retourne pour partir ou fait un signe d’au revoir.',
        'Importe deux images du même personnage. Choisis PNG ou WebP pour la transparence ; JPG fonctionne aussi. Jusqu’à 8 Mio et 24 Mpx par fichier. Les grandes images sont réduites à 448 px sur leur côté le plus long.'],
    zh:['示例','你的图片','角色面向你打招呼。','同一角色转身离开或挥手道别。',
        '上传同一角色的两张图片。PNG 或 WebP 支持透明背景，也可以用 JPG。每张不超过 8 MiB 和 2400 万像素。大图最长边会缩小至 448 像素。'],
    hi:['उदाहरण','तुम्हारी तस्वीर','किरदार तुम्हारी ओर देखकर नमस्ते करता है।','वही किरदार मुड़कर जाता है या हाथ हिलाकर विदा लेता है।',
        'एक ही किरदार की दो तस्वीरें अपलोड करो। पारदर्शी पृष्ठभूमि के लिए PNG या WebP चुनो; JPG भी चलेगा। हर फ़ाइल 8 MiB और 24 MP तक। बड़ी तस्वीर की सबसे लंबी भुजा 448 पिक्सेल तक घटाई जाती है।'],
    ja:['見本','アップロードした画像','キャラクターがこちらを向いてあいさつします。','同じキャラクターが振り向いて去るか、手を振って別れを告げます。',
        '同じキャラクターの画像を2枚追加します。背景を透過するなら PNG または WebP を選びます。JPG も使用できます。1枚につき 8 MiB、2400 万画素まで。大きな画像は長辺が 448 px になるよう縮小されます。']
  };
  const guide=()=>spriteGuidance[document.documentElement.lang]||spriteGuidance.en;
  const create=(tag,cls)=>{const e=document.createElement(tag);if(cls)e.className=cls;return e;};
  // Fixed, original diagrams. These are instructions, never upload contents
  // or a fallback character. There is no font, external asset or user art.
  function spriteExample(id){
    const shape=(tag,attrs)=>{
      const e=document.createElementNS('http://www.w3.org/2000/svg',tag);
      for(const [key,value] of Object.entries(attrs))e.setAttribute(key,value);
      return e;
    };
    const svg=shape('svg',{viewBox:'0 0 96 76','aria-hidden':'true',focusable:'false'});
    const mint='#c0f1dc', ocean='#1a4881', white='#f3fcff', sun='#f7d489';
    const line=(d,stroke=ocean,width=3)=>shape('path',{d,fill:'none',stroke,'stroke-width':width,'stroke-linecap':'round','stroke-linejoin':'round'});
    if(id==='idle'){
      svg.append(
        line('M34 52 24 48 19 41V29 M59 50l9 8',mint,6),
        line('M39 61v9m15-9v9',mint,6),
        shape('rect',{x:32,y:43,width:31,height:23,rx:9,fill:mint}),
        shape('rect',{x:27,y:14,width:42,height:31,rx:12,fill:white}),
        shape('circle',{cx:39,cy:27,r:2.2,fill:ocean}),
        shape('circle',{cx:57,cy:27,r:2.2,fill:ocean}),
        line('M43 32q5 5 10 0',ocean,2),
        line('M16 28v-5m3 5v-8m3 9v-5',mint,2.4),
        line('M10 27l-3-3m21-2 2-3 M78 16v8m-4-4h8',sun,2.3)
      );
    }else{
      svg.append(
        line('M27 50h-8m10 7h-5',sun,2.3),
        line('M47 61l-7 9m15-10 9 10',mint,6),
        line('M45 47l-11 8 M61 47l9 9',mint,6),
        shape('rect',{x:39,y:42,width:26,height:23,rx:9,fill:mint,transform:'rotate(12 52 53)'}),
        shape('rect',{x:41,y:14,width:31,height:30,rx:12,fill:white,transform:'rotate(8 57 29)'}),
        shape('circle',{cx:63,cy:28,r:2.2,fill:ocean}),
        line('M63 34l4 1',ocean,2),
        line('M77 36h12m-5-5 5 5-5 5',sun,2.3)
      );
    }
    return svg;
  }
  let dialog, generation=0, settingsButton, draft, openPrev, jobs=0;
  let nameInput, title, nameLabel, spriteHint, errorBox, saveButton, closeButton, aboutSummary, creditIntro;
  const fields={};
  function renderLabels(){
    const t=labels();
    if(settingsButton){settingsButton.textContent=t[0];window.fnsIcons.set(settingsButton,'edit');}
    if(aboutSummary)aboutSummary.textContent=({ru:'О FNS',be:'Пра FNS',en:'About FNS',de:'Über FNS',fr:'À propos de FNS',zh:'关于 FNS',hi:'FNS के बारे में',ja:'FNS について'})[document.documentElement.lang]||'About FNS';
    if(creditIntro)creditIntro.textContent=t[8]+' ';
    if(!dialog)return;
    const g=guide();
    title.textContent=t[0]; nameLabel.textContent=t[1]; saveButton.textContent=t[6]; closeButton.textContent=t[7];
    spriteHint.textContent=g[4];
    for(const [id,i] of [['idle',2],['exit',3]]){
      const f=fields[id];f.title.textContent=t[i];f.load.textContent=t[4];f.reset.textContent=t[5];
      f.caption.textContent=g[0];f.uploadCaption.textContent=g[1];f.description.textContent=g[i];
    }
  }
  function preview(id){
    const f=fields[id];f.preview.replaceChildren();
    f.actual.hidden=!draft?.[id];
    f.visuals.classList.toggle('has-upload',!f.actual.hidden);
    if(draft?.[id]){
      const img=create('img');img.alt='';img.src=draft[id];f.preview.append(img);
    }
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
      if(!w||!h||w*h>MAX_PIXELS)throw Error('dimensions');
      const scale=Math.min(1,MAX_SIDE/Math.max(w,h)), c=create('canvas');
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
    dialog.setAttribute('aria-describedby','fnsAssistantSpriteHint');
    title=create('h2');title.id='fnsAssistantTitle';
    const form=create('form');form.addEventListener('submit',e=>e.preventDefault());
    const label=create('label');nameLabel=create('span');nameInput=create('input');nameInput.type='text';nameInput.id='fnsAssistantName';nameInput.maxLength=64;nameInput.autocomplete='off';label.append(nameLabel,nameInput);
    spriteHint=create('p','fns-ap-hint');spriteHint.id='fnsAssistantSpriteHint';
    const rows=create('div','fns-ap-rows');
    for(const id of ['idle','exit']){
      const box=create('section','fns-ap-card'), t=create('strong'), prev=create('div','fns-ap-preview'), actions=create('div','fns-ap-actions');
      box.dataset.spriteSlot=id;
      const description=create('p','fns-ap-description');description.id='fnsAssistantSprite-'+id;
      const visuals=create('div','fns-ap-visuals');
      const sample=create('figure','fns-ap-figure'),example=create('div','fns-ap-example'),caption=create('figcaption');
      example.append(spriteExample(id));sample.append(example,caption);
      const actual=create('figure','fns-ap-figure'),uploadCaption=create('figcaption');
      actual.hidden=true;actual.append(prev,uploadCaption);visuals.append(sample,actual);
      const file=create('input');file.type='file';file.accept='image/png,image/jpeg,image/webp,.png,.jpg,.jpeg,.webp';file.hidden=true;file.id=id==='idle'?'fnsAssistantIdle':'fnsAssistantExit';
      const load=button('',()=>file.click()), reset=button('',()=>{if(draft){draft[id]=null;preview(id);}});
      load.setAttribute('aria-describedby',description.id);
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
      actions.append(load,reset);box.append(t,description,visuals,actions,file);rows.append(box);
      fields[id]={title:t,preview:prev,load,reset,caption,uploadCaption,description,actual,visuals};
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
    form.append(label,spriteHint,rows,errorBox,actions);dialog.append(title,form);document.body.append(dialog);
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

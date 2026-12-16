/* Flavour and an optional walkthrough are local and never part of a backup. */
(() => {
  'use strict';
  const DAY = 86400000;
  const variants = 3;
  function civil(date) {
    return [
      String(date.getFullYear()).padStart(4,'0'),
      String(date.getMonth()+1).padStart(2,'0'),
      String(date.getDate()).padStart(2,'0')
    ].join('-');
  }
  function dayNumber(stamp) {
    if (typeof stamp !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(stamp)) return null;
    const parsed = new Date(stamp + 'T00:00:00Z');
    return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10) === stamp
      ? parsed.getTime()/DAY : null;
  }
  function elapsed(old, now) {
    const before = dayNumber(old), after = dayNumber(now);
    return before === null || after === null || after < before ? null : after - before;
  }
  function nextVariant(prev, now) {
    return Number.isInteger(prev) && prev >= 0 && prev < variants ? (prev+1)%variants
      : ((dayNumber(now) || 0)%variants + variants)%variants;
  }
  function russianDays(n) {
    const last=n%10, lastTwo=n%100;
    return n + ' ' + ((lastTwo >= 11 && lastTwo <= 14) ? 'дней' : last === 1 ? 'день' : last >= 2 && last <= 4 ? 'дня' : 'дней');
  }
  function belarusianDays(n) {
    const last=n%10, lastTwo=n%100;
    return n + ' ' + ((lastTwo >= 11 && lastTwo <= 14) ? 'дзён' : last === 1 ? 'дзень' : last >= 2 && last <= 4 ? 'дні' : 'дзён');
  }
  if (typeof document === 'undefined') {
    if (typeof module !== 'undefined') module.exports={civil,dayNumber,elapsed,nextVariant,russianDays};
    return;
  }
  const i18n = {
    ru: {
      locale:'ru-RU', first:'Привет! Я Cfufix. Рад, что ты заглянул.',
      same:['О, ты снова здесь! Рад тебя видеть.','С возвращением! Устроился поудобнее?','Снова на связи. Хорошо, что зашёл!'],
      gap:(n,i)=>[
        `С возвращением! Не виделись ${russianDays(n)}.`,
        `Привет! С прошлого раза прошло ${russianDays(n)}.`,
        `О, ты здесь! Мы не виделись ${russianDays(n)}.`
      ][i],
      bye:'Ладно, раз ты тут, я пойду.', close:'Закрыть приветствие', assistant:'Помощник Cfufix',
      enabled:'Приветствия Cfufix', speech:'Голос Cfufix', replay:'Пройти знакомство заново',
      invite:'Показать, где что находится?', start:'Показать', skip:'Пропустить', next:'Дальше', done:'Готово',
      tour:['Сегодня','Заметки','Доски','Календарь'],
      steps:[
        'Здесь дела на сегодня. Открой запись, чтобы посмотреть детали или отметить её выполненной.',
        'Здесь собраны заметки. Можно быстро найти нужную и открыть её на родной доске.',
        'Здесь можно создать доску, открыть её и связать заметки нитками.',
        'В календаре видно, на какие дни запланированы дела. Выбери дату, чтобы открыть или добавить запись.'
      ]
    },
    be: {
      locale:'be-BY',first:'Прывітанне! Я Cfufix. Рады, што ты зазірнуў.',
      same:['Зноў вітаю! Рады цябе бачыць.','Вітаю з вяртаннем!','Зноў на сувязі. Як добра, што ты тут!'],
      gap:(n,i)=>[`Вітаю з вяртаннем! Не бачыліся ${belarusianDays(n)}.`,`Прывітанне! Прайшло ${belarusianDays(n)} з мінулага разу.`,`О, ты тут! Не бачыліся ${belarusianDays(n)}.`][i],
      bye:'Ну, раз ты тут, я пайду.',close:'Закрыць прывітанне',assistant:'Памочнік Cfufix',
      enabled:'Прывітанні Cfufix',speech:'Голас Cfufix',replay:'Пачаць знаёмства нанова',
      invite:'Паказаць, дзе што знаходзіцца?',start:'Паказаць',skip:'Прапусціць',next:'Далей',done:'Гатова',
      tour:['Сёння','Нататкі','Дошкі','Каляндар'],
      steps:['Тут справы на сёння. Адкрый запіс, каб паглядзець яго або пазначыць выкананым.','Тут можна знайсці нататку і адкрыць яе на дошцы.','Стварай дошкі і злучай нататкі ніткамі.','Выберы дату, каб адкрыць ці дадаць справу.']
    },
    en: {
      locale:'en-US',first:"Hi! I'm Cfufix. Good to see you.",
      same:["Hey, you're back! Good to see you again.","Welcome back. Make yourself at home!","Oh, hello again! Glad you stopped by."],
      gap:(n,i)=>[
        `Welcome back! It's been ${n} ${n===1?'day':'days'} since we last met.`,
        `Hey! ${n} ${n===1?'day has':'days have'} passed. Good to see you again.`,
        `There you are! We haven't met for ${n} ${n===1?'day':'days'}.`
      ][i],
      bye:"Well, you're here now. I'll get out of your way.",close:'Dismiss greeting',assistant:'Cfufix assistant',
      enabled:'Cfufix greetings',speech:'Cfufix voice',replay:'Replay the walkthrough',
      invite:'Want a quick look around?',start:'Show me',skip:'Skip',next:'Next',done:'Done',
      tour:['Today','Notes','Boards','Calendar'],
      steps:["See what's planned for today. Open an entry to read its details or mark it done.",'Find a note and open it on its original board.','Create or open a board and connect notes with threads.','See what is planned on each day. Pick a date to open or add an entry.']
    },
    de: {
      locale:'de-DE',first:'Hallo, ich bin Cfufix. Schön, dass du da bist!',
      same:['Hallo wieder! Schön, dich zu sehen.','Willkommen zurück!','Oh, da bist du ja wieder!'],
      gap:(n,i)=>[`Willkommen zurück! Es sind ${n} ${n===1?'Tag':'Tage'} vergangen.`,`Hallo! Wir haben uns ${n} ${n===1?'Tag':'Tage'} nicht gesehen.`,`Schön, dass du wieder da bist. Das letzte Mal war vor ${n} ${n===1?'Tag':'Tagen'}.`][i],
      bye:'Du bist jetzt da, also ziehe ich weiter.',close:'Begrüßung schließen',assistant:'Assistent Cfufix',
      enabled:'Cfufix-Begrüßungen',speech:'Cfufix-Stimme',replay:'Einführung wiederholen',
      invite:'Soll ich dir kurz alles zeigen?',start:'Zeig es mir',skip:'Überspringen',next:'Weiter',done:'Fertig',
      tour:['Heute','Notizen','Tafeln','Kalender'],
      steps:['Hier stehen die Aufgaben für heute. Öffne einen Eintrag, um ihn anzusehen oder abzuhaken.','Suche nach einer Notiz und öffne sie auf ihrer Tafel.','Erstelle Tafeln und verknüpfe Notizen mit Fäden.','Wähle ein Datum, um Einträge anzusehen oder hinzuzufügen.']
    },
    fr: {
      locale:'fr-FR',first:'Salut, moi c’est Cfufix. Content de te voir !',
      same:['Salut à nouveau !','Content de te revoir.','Oh, te revoilà !'],
      gap:(n,i)=>[`Bon retour ! Ça fait ${n} ${n===1?'jour':'jours'}.`,`Salut ! On ne s’est pas vus depuis ${n} ${n===1?'jour':'jours'}.`,`Content de te revoir après ${n} ${n===1?'jour':'jours'} !`][i],
      bye:'Bon, maintenant que tu es là, je te laisse.',close:'Fermer le message',assistant:'Assistant Cfufix',
      enabled:'Accueil de Cfufix',speech:'Voix de Cfufix',replay:'Relancer la visite',
      invite:'Tu veux découvrir les onglets ?',start:'Me montrer',skip:'Passer',next:'Suivant',done:'Terminer',
      tour:['Aujourd’hui','Notes','Tableaux','Calendrier'],
      steps:['Retrouve les tâches du jour. Ouvre une entrée pour voir les détails ou la terminer.','Cherche une note et ouvre-la dans son tableau.','Crée des tableaux et relie tes notes avec des fils.','Choisis une date pour consulter ou ajouter une entrée.']
    },
    zh: {
      locale:'zh-CN',first:'你好，我是 Cfufix。很高兴见到你！',
      same:['你回来啦！','又见面了，欢迎回来！','你在呀，真好！'],
      gap:(n,i)=>[`欢迎回来！我们有 ${n} 天没见了。`,`你好！距上次见面已经 ${n} 天。`,`你回来啦！上次见面是 ${n} 天前。`][i],
      bye:'既然你来了，我就先走啦。',close:'关闭问候',assistant:'Cfufix 助手',
      enabled:'Cfufix 问候',speech:'Cfufix 语音',replay:'再次查看引导',
      invite:'要我带你看一下吗？',start:'带我看看',skip:'跳过',next:'下一步',done:'完成',
      tour:['今天','笔记','看板','日历'],
      steps:['查看今天的待办。打开一条任务以查看详情或标记完成。','搜索笔记并在原看板上打开。','创建看板，用连线关联笔记。','选择日期，查看或添加事项。']
    },
    hi: {
      locale:'hi-IN',first:'नमस्ते, मैं Cfufix हूँ। तुमसे मिलकर अच्छा लगा!',
      same:['फिर से स्वागत है!','अरे, तुम लौट आए!','तुमसे दोबारा मिलकर अच्छा लगा।'],
      gap:(n,i)=>[`स्वागत है! हमारी पिछली मुलाक़ात को ${n} दिन हो गए।`,`नमस्ते! हम ${n} दिन बाद मिले हैं।`,`तुम लौट आए! पिछली बार हम ${n} दिन पहले मिले थे।`][i],
      bye:'अब तुम आ गए हो, तो मैं चलता हूँ।',close:'अभिवादन बंद करें',assistant:'Cfufix सहायक',
      enabled:'Cfufix का अभिवादन',speech:'Cfufix की आवाज़',replay:'परिचय फिर देखें',
      invite:'क्या मैं तुम्हें सब दिखाऊँ?',start:'दिखाओ',skip:'छोड़ें',next:'आगे',done:'हो गया',
      tour:['आज','नोट','बोर्ड','कैलेंडर'],
      steps:['आज के काम यहाँ हैं। जानकारी देखने या काम पूरा करने के लिए उसे खोलो।','नोट ढूँढो और उसे उसके बोर्ड पर खोलो।','बोर्ड बनाओ और नोट को धागों से जोड़ो।','काम देखने या जोड़ने के लिए तारीख चुनो।']
    },
    ja: {
      locale:'ja-JP',first:'こんにちは、Cfufix だよ。会えてうれしい！',
      same:['おかえり！','また会えたね！','やあ、戻ってきたね。'],
      gap:(n,i)=>[`おかえり！${n}日ぶりだね。`,`こんにちは。前に会ってから${n}日だよ。`,`おかえり。最後に会ったのは${n}日前だね。`][i],
      bye:'来てくれたし、ぼくはそろそろ行くね。',close:'挨拶を閉じる',assistant:'アシスタント Cfufix',
      enabled:'Cfufix の挨拶',speech:'Cfufix の音声',replay:'ツアーをもう一度見る',
      invite:'どこに何があるか案内しようか？',start:'案内を見る',skip:'スキップ',next:'次へ',done:'完了',
      tour:['今日','ノート','ボード','カレンダー'],
      steps:['今日の予定だよ。項目を開いて詳細を見たり、完了にしたりできるよ。','ノートを探して、元のボードで開けるよ。','ボードを作り、糸でノートをつなげられるよ。','日付を選ぶと予定を見たり追加したりできるよ。']
    }
  };
  const currentLocale=()=>document.documentElement.lang;
  const lookup = () => i18n[currentLocale()] || i18n.en;
  const editLabel=()=>({
    ru:'Изменить',be:'Змяніць',en:'Edit',de:'Ändern',fr:'Modifier',zh:'修改',hi:'बदलें',ja:'変更'
  })[currentLocale()]||'Edit';
  const profile=()=>window.fnsAssistantProfile?.get?.()||{name:'Cfufix',idle:null,exit:null};
  const named=(line)=>line.replace('Cfufix',()=>profile().name||'Cfufix');
  const by = id => document.getElementById(id);
  const routes = ['today','notes','boards','calendar'];
  const selectTarget = [
    ['#daily-heading','#fnsDailyDialog h2','#navToday','#navToggle'],
    ['#fnsNotes h2','#fnsNotes [role="heading"]','#navNotes','#navToggle'],
    ['#newBoard','#hubTitle','#navBoards','#navToggle'],
    ['#planner-heading','#fnsCalendar h2','#navCalendar','#navToggle']
  ];
  const nid = 'fnsCfufix';
  const greeting = 3650, farewell = 1430, travel = 720;
  let didReady=false, didWelcome=false, timer=0, timerDialogue=0, timerExit=0;
  let past=null, today=null, step=-1, tourOpener=null, observer=null, pendingStage=null, gap=null, index=0;
  const settings = () => typeof db === 'object' && db?.settings ? db.settings : {};
  const enabled = () => settings().cfufixEnabled !== false;
  const spoken = () => enabled() && settings().cfufixSpeech === true;
  function make(tag,id,text) {
    const el=document.createElement(tag);
    if(id)el.id=id;
    if(text)el.textContent=text;
    return el;
  }
  function btn(id,cls,act) {
    const node=make('button',id);
    node.type='button';
    node.className=cls;
    node.addEventListener('click',act);
    return node;
  }
  const art = () => {
    const picture=make('span');
    picture.className='fns-cfufix-art';
    picture.setAttribute('aria-hidden','true');
    return picture;
  };
  function say(line) {
    if(!spoken() || document.hidden) return;
    if (typeof window.fnsWin?.speak === 'function')
      Promise.resolve(window.fnsWin.speak(line,lookup().locale)).catch(()=>{});
  }
  function hush() {
    if(typeof window.fnsWin?.cancelSpeech === 'function')
      Promise.resolve(window.fnsWin.cancelSpeech()).catch(()=>{});
  }
  const card=make('aside',nid);
  card.hidden=true;
  const bubble=make('div');
  bubble.append(make('strong','fnsCfufixName','Cfufix'));
  const line=make('div','fnsCfufixText');
  line.setAttribute('role','status');
  line.setAttribute('aria-live','polite');
  line.setAttribute('aria-atomic','true');
  const edit=btn('fnsCfufixEdit','fns-cfufix-edit',openProfile);
  bubble.append(line,edit);
  const dismiss=btn('fnsCfufixDismiss','',hideGreeting);
  window.fnsIcons.set(dismiss,'close');
  card.append(art(),bubble,dismiss);
  document.body.append(card);

  const invite=make('aside','fnsCfufixInvite');
  invite.hidden=true;
  const inviteText=make('strong','fnsCfufixInviteText');
  const inviteActions=make('div','fnsCfufixInviteActions');
  const begin=btn('fnsCfufixStart','btn',startTour);
  const no=btn('fnsCfufixDecline','btn blue',()=>{invite.hidden=true;});
  inviteActions.append(no,begin);
  invite.append(inviteText,inviteActions);
  document.body.append(invite);

  const tour=make('dialog','fnsCfufixTour');
  tour.setAttribute('aria-labelledby','fnsCfufixStepTitle');
  tour.setAttribute('aria-describedby','fnsCfufixStepText');
  const spot=make('div','fnsCfufixSpot');
  spot.setAttribute('aria-hidden','true');
  spot.hidden=true;
  const tourCard=make('div');
  tourCard.className='fns-cfufix-tour-card';
  const tourMain=make('div');
  tourMain.className='fns-cfufix-tour-main';
  const copy=make('div');
  const count=make('div','fnsCfufixStepCount');
  const heading=make('h2','fnsCfufixStepTitle');
  const explanation=make('p','fnsCfufixStepText');
  explanation.setAttribute('aria-live','polite');
  copy.append(count,heading,explanation);
  tourMain.append(art(),copy);
  const actions=make('div');
  actions.className='fns-cfufix-tour-actions';
  const skip=btn('fnsCfufixSkip','btn blue',finishTour);
  const next=btn('fnsCfufixNext','btn',()=>{
    if(step+1>=routes.length) finishTour();
    else {step++; showStep();}
  });
  const tourEdit=btn('fnsCfufixTourEdit','btn blue',openProfile);
  actions.append(tourEdit,skip,next);
  tourCard.append(tourMain,actions);
  tour.append(spot,tourCard);
  document.body.append(tour);

  function openProfile() {
    const keeper=window.fnsAssistantProfile;
    if(!keeper) return;
    if(!card.hidden){hideGreeting();offerTour();}
    hush();
    keeper.open();
  }
  function stage(nextStage) {
    if([edit,dismiss].some(x=>document.activeElement===x||x.matches(':hover'))){
      pendingStage=nextStage;
      return;
    }
    pendingStage=null;
    nextStage();
  }
  function resumeStage(){
    requestAnimationFrame(()=>{if(!card.hidden && pendingStage)stage(pendingStage);});
  }
  for(const control of [edit,dismiss]){
    control.addEventListener('blur',resumeStage);
    control.addEventListener('pointerleave',resumeStage);
  }
  function hideGreeting(stopVoice=true) {
    pendingStage=null;
    clearTimeout(timerDialogue);
    clearTimeout(timerExit);
    if (!card.hidden && stopVoice) hush();
    card.hidden=true;
    card.removeAttribute('data-phase');
  }
  function offerTour() {
    if(settings().cfufixTourDone===true || !enabled() || !window.fnsNavigator?.open ||
       document.hidden || !document.body.classList.contains('inhub') ||
       window.fnsNavigator.current?.()==='notes' || blocked()) return;
    settings().cfufixTourDone=true;
    persistDb();
    invite.hidden=false;
  }
  function renderGreeting() {
    if(card.hidden||card.dataset.phase==='exit')return;
    const t=lookup();
    line.textContent=card.dataset.phase==='bye'?t.bye:
      gap===null?named(t.first):gap===0?t.same[index]:t.gap(gap,index);
  }
  function greet() {
    if(didWelcome||!enabled()||document.hidden||closing) return;
    if(blocked()) {arm();return;}
    didWelcome=true;
    index=nextVariant(settings().cfufixLastVariant,today);
    gap=elapsed(past,today);
    settings().cfufixLastVariant=index;
    persistDb();
    card.hidden=false;
    card.dataset.phase='greet';
    renderGreeting();
    say(line.textContent);
    timerDialogue=setTimeout(()=>stage(()=>{
      if(card.hidden||!enabled())return;
      card.dataset.phase='bye';
      renderGreeting();
      hush();
      say(line.textContent);
      timerExit=setTimeout(()=>stage(()=>{
        if(card.hidden)return;
        card.dataset.phase='exit';
        const motion=matchMedia('(prefers-reduced-motion: reduce)').matches;
        // Let the final sentence finish naturally; hiding the visual card
        // is not a request to cut off the user's opted-in voice.
        timerExit=setTimeout(()=>hideGreeting(false),motion?125:travel);
        offerTour();
      }),farewell);
    }),greeting);
  }
  function blocked() {
    return Boolean(document.body.inert || window.fnsDismissCutscene ||
      document.querySelector('#langPick.show,#trainAsk.show,#guide.show,#cpick.show,dialog[open]'));
  }
  function arm() {
    if(timer||!didReady||didWelcome||closing||!enabled()||document.hidden) return;
    // Language choice and the legacy cutscene are short-lived startup gates.
    // Tick only while waiting for the first visit; never loop after greeting.
    timer=setTimeout(()=>{
      timer=0;
      if(blocked()) arm();
      else greet();
    },250);
  }
  function ready() {
    if(didReady) return;
    didReady=true;
    past=settings().cfufixLastVisitDay;
    today=civil(new Date());
    if(past!==today){
      settings().cfufixLastVisitDay=today;
      persistDb();
    }
    arm();
  }
  function tourOpen(){return step>=0;}
  function startTour() {
    if(!enabled()||tourOpen()||!window.fnsNavigator?.open||!didReady) return;
    tourOpener=document.activeElement;
    invite.hidden=true;
    hideGreeting();
    didWelcome=true;
    clearTimeout(timer);
    timer=0;
    if(settings().cfufixTourDone!==true){
      settings().cfufixTourDone=true;
      persistDb();
    }
    by('themePanel')?.classList.remove('show');
    step=0;
    showStep(true);
  }
  function closeTourLayer() {
    if(typeof tour.close==='function') tour.close();
    else tour.removeAttribute('open');
  }
  function openTourLayer() {
    if(typeof tour.showModal==='function') tour.showModal();
    else {tour.setAttribute('open','');tour.setAttribute('aria-modal','true');}
  }
  function finishTour() {
    if(!tourOpen()) return;
    step=-1;
    hush();
    closeTourLayer();
    spot.hidden=true;
    const active=tourOpener;
    tourOpener=null;
    if(active?.isConnected && active.getBoundingClientRect().width) active.focus({preventScroll:true});
    else by('navToggle')?.focus({preventScroll:true});
  }
  function position() {
    if(!tourOpen()||!tour.open) return;
    const available=selectTarget[step].map(s=>document.querySelector(s)).filter(Boolean);
    const r=available.map(e=>e.getBoundingClientRect()).find(r=>
      r.width>2&&r.height>2&&r.right>0&&r.left<innerWidth&&r.bottom>0&&r.top<innerHeight);
    if(!r) {spot.hidden=true;return;}
    const x=Math.max(2,r.left-6),y=Math.max(2,r.top-6);
    spot.hidden=false;
    spot.style.left=x+'px';
    spot.style.top=y+'px';
    spot.style.width=Math.max(4,Math.min(innerWidth-2,r.right+6)-x)+'px';
    spot.style.height=Math.max(4,Math.min(innerHeight-2,r.bottom+6)-y)+'px';
    tourCard.dataset.corner=r.top>=innerHeight*.63?'top':'bottom';
  }
  function showStep(go=true) {
    if(!tourOpen()) return;
    if(go){
      // Native HTML dialogs are stacked. Navigate with our layer closed,
      // because Today/Calendar open their own dialog, then put the tour on top.
      closeTourLayer();
      while(tourOpen()&&step<routes.length&&window.fnsNavigator.open(routes[step])===false) step++;
      if(step>=routes.length){finishTour();return;}
    }
    const t=lookup();
    count.textContent=`${profile().name} • ${step+1}/${routes.length}`;
    heading.textContent=t.tour[step];
    explanation.textContent=t.steps[step];
    next.textContent=step+1===routes.length?t.done:t.next;
    skip.textContent=t.skip;
    if(go){
      openTourLayer();
      next.focus({preventScroll:true});
      hush();
      say(`${t.tour[step]}. ${t.steps[step]}`);
    }
    requestAnimationFrame(position);
  }
  tour.addEventListener('cancel',e=>{e.preventDefault(); finishTour();});
  tour.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();finishTour();}});
  addEventListener('resize',position);
  addEventListener('fns-panechange',e=>{
    if(e.detail?.route!=='boards'||!document.body.classList.contains('inhub'))invite.hidden=true;
    position();
  });
  window.visualViewport?.addEventListener('resize',position);
  window.fnsWin?.onBack?.(()=>{
    const keeper=window.fnsAssistantProfile;
    if(keeper?.isOpen?.()){keeper.close();return true;}
    if(tourOpen()){finishTour();return true;}
    if(!invite.hidden){invite.hidden=true;return true;}
    hideGreeting();
    return false;
  });
  window.fnsWin?.onSuspend?.(hush);
  window.fnsWin?.onClose?.(hush);
  document.addEventListener('visibilitychange',()=>{
    if(document.hidden) hush();
    else arm();
  });

  function setup() {
    const panel=by('themePanel');
    if(!panel||by('cfufixEnabled')) return;
    const section=make('div','fnsCfufixSettings');
    const sep=make('div'); sep.className='tp-sep';
    const title=make('div','fnsCfufixSettingsTitle'); title.className='tp-sec';
    section.append(sep,title);
    for(const [id,key] of [['cfufixEnabled','cfufixEnabled'],['cfufixSpeech','cfufixSpeech']]){
      const row=make('label');
      row.className='tp-row';
      const text=make('span',id+'Text');
      const toggle=make('span');
      toggle.className='switch';
      const input=make('input',id);
      input.type='checkbox';
      input.addEventListener('change',()=>{
        if(!didReady) return;
        settings()[key]=input.checked;
        persistDb();
        if(!enabled()){
          hideGreeting();hush();finishTour();invite.hidden=true;
          clearTimeout(timer);timer=0;
        }else if(!spoken()) hush();
        sync();
      });
      toggle.append(input,make('i'));
      row.append(text,toggle);
      section.append(row);
    }
    section.append(btn('cfufixReplay','btn blue',startTour));
    panel.append(section);
    if(!observer) {
      observer=new MutationObserver(sync);
      observer.observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    }
    sync();
  }
  function sync() {
    const t=lookup();
    dismiss.setAttribute('aria-label',t.close);
    dismiss.title=t.close;
    inviteText.textContent=t.invite;
    begin.textContent=t.start;
    no.textContent=t.skip;
    const s=by('fnsCfufixSettingsTitle');
    if(s){
      s.textContent=named(t.assistant);
      by('cfufixEnabledText').textContent=named(t.enabled);
      by('cfufixSpeechText').textContent=named(t.speech);
      const a=by('cfufixEnabled'), v=by('cfufixSpeech'), replay=by('cfufixReplay');
      a.checked=enabled();
      v.checked=settings().cfufixSpeech===true;
      v.disabled=!enabled();
      replay.disabled=!enabled();
      replay.textContent=t.replay;
    }
    const p=profile(), keeper=window.fnsAssistantProfile;
    by('fnsCfufixName').textContent=p.name;
    for(const control of [edit,tourEdit]){
      control.hidden=!keeper?.open;
      control.textContent=editLabel();
    }
    const slot=(value)=>keeper?.safeImage?.(value)?'url("'+value+'")':'';
    for(const widget of [card,tour]){
      const idle=slot(p.idle),exit=slot(p.exit);
      if(idle) widget.style.setProperty('--fns-cfufix-idle',idle);
      else widget.style.removeProperty('--fns-cfufix-idle');
      if(exit) widget.style.setProperty('--fns-cfufix-exit',exit);
      else widget.style.removeProperty('--fns-cfufix-exit');
    }
    renderGreeting();
    if(tourOpen()) showStep(false);
  }
  setup();
  addEventListener('fns:assistant-profile',sync);
  Object.defineProperty(window,'fnsOnboarding',{value:Object.freeze({ready(){setup();sync();ready();},enabled})});
})();

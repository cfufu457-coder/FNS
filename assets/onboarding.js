/* Flavour and an optional walkthrough are local and never part of a backup. */
(() => {
  'use strict';
  if(window.fnsWin?.desktopSlim)return;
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
  const nid = 'fnsCfufix';
  const greeting = 3650, farewell = 1430, travel = 720;
  let didReady=false, didWelcome=false, timer=0, timerDialogue=0, timerExit=0;
  let past=null, today=null, step=-1, tourOpener=null, observer=null, pendingStage=null, gap=null, index=0;
  let chapter=null, progress=null, owned=null, openedSettings=false;
  let demoPick=null,demoLinked=false,lastExercise=null;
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
  const dismiss=btn('fnsCfufixDismiss','',()=>{hideGreeting();offerTour();});
  window.fnsIcons.set(dismiss,'close');
  card.append(art(),bubble,dismiss);
  document.body.append(card);

  const invite=make('aside','fnsCfufixInvite');
  invite.hidden=true;
  const inviteText=make('strong','fnsCfufixInviteText');
  const inviteActions=make('div','fnsCfufixInviteActions');
  const begin=btn('fnsCfufixStart','btn',()=>startTutorial('start'));
  const no=btn('fnsCfufixDecline','btn blue',()=>{invite.hidden=true;});
  inviteActions.append(no,begin);
  invite.append(inviteText,inviteActions);
  document.body.append(invite);

  const tour=make('dialog','fnsCfufixTour');
  tour.setAttribute('aria-labelledby','fnsCfufixStepTitle');
  tour.setAttribute('aria-describedby','fnsCfufixStepText');
  const spot=make('div','fnsCfufixSpot');spot.setAttribute('aria-hidden','true');spot.hidden=true;
  const tourCard=make('div');tourCard.className='fns-cfufix-tour-card';
  const tourMain=make('div');tourMain.className='fns-cfufix-tour-main';
  const copy=make('div');
  const count=make('div','fnsCfufixStepCount');
  const heading=make('h2','fnsCfufixStepTitle');heading.tabIndex=-1;
  const explanation=make('p','fnsCfufixStepText');explanation.setAttribute('aria-live','polite');
  copy.append(count,heading,explanation);tourMain.append(art(),copy);tourCard.append(tourMain);
  const catalog=make('section','fnsCfufixCatalog');catalog.hidden=true;
  const catalogActions=make('div');catalogActions.className='fns-cfufix-tour-actions';
  const resumeChoice=btn('fnsCfufixCatalogResume','btn',()=>selectChapter(progress.resume?.chapter));
  const catalogClose=btn('fnsCfufixCatalogClose','btn blue',leaveTutorial);
  catalogActions.append(catalogClose,resumeChoice);
  const catalogPane=make('div','fnsCfufixCatalogPane');catalogPane.append(catalog,catalogActions);tourCard.append(catalogPane);
  const stepBox=make('section','fnsCfufixStepBox');stepBox.hidden=true;
  const practice=make('div','fnsCfufixPractice');practice.hidden=true;
  const demoLeft=btn('fnsCfufixPracticeLeft','btn blue',()=>selectDemo(0));demoLeft.textContent='A';
  const demoRight=btn('fnsCfufixPracticeRight','btn blue',()=>selectDemo(1));demoRight.textContent='B';
  const demoThread=make('span');demoThread.setAttribute('aria-hidden','true');
  const demoItems=make('div');demoItems.className='fns-cfufix-demo';demoItems.append(demoLeft,demoThread,demoRight);
  const lessonStatus=make('p','fnsCfufixPracticeStatus');lessonStatus.setAttribute('role','status');
  practice.append(demoItems,lessonStatus);
  const targetHint=make('p','fnsCfufixTargetHint');
  const actions=make('div');actions.className='fns-cfufix-tour-actions';
  const skip=btn('fnsCfufixSkip','btn blue',leaveTutorial);
  const choose=btn('fnsCfufixChoose','btn blue',showCatalog);
  const back=btn('fnsCfufixBack','btn blue',()=>{if(step>0){step--;showStep(true);}});
  const tryStep=btn('fnsCfufixTry','btn blue',pauseToTry);
  const next=btn('fnsCfufixNext','btn',completeStep);
  actions.append(skip,choose,back,tryStep,next);stepBox.append(targetHint,practice,actions);tourCard.append(stepBox);
  tour.append(spot,tourCard);document.body.append(tour);
  const resumeCard=make('div','fnsCfufixResume');resumeCard.hidden=true;
  const resumeLead=btn('fnsCfufixResumeLead','btn',resumeLesson);
  const resumeDismiss=btn('fnsCfufixResumeDismiss','btn blue',()=>{
    resumeCard.hidden=true;owned=null;openedSettings=false;chapter=null;step=-1;tourOpener=null;
  });
  resumeCard.append(resumeLead,resumeDismiss);document.body.append(resumeCard);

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
    if(!progress||progress.offered||!window.fnsNavigator?.open ||
       document.hidden || !document.body.classList.contains('inhub') ||
       window.fnsNavigator.current?.()==='notes' || blocked()) return;
    progress.offered=true;storeProgress();invite.hidden=false;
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
    if(timer||!didReady||closing||document.hidden||didWelcome&&progress?.offered) return;
    // Language choice and the legacy cutscene are short-lived startup gates.
    // Tick only while waiting for the first visit; never loop after greeting.
    timer=setTimeout(()=>{
      timer=0;
      if(blocked()) arm();
      else if(enabled()&&!didWelcome) greet();
      else offerTour();
    },250);
  }
  function ready() {
    if(didReady) return;
    didReady=true;
    progress=loadProgress();
    past=settings().cfufixLastVisitDay;
    today=civil(new Date());
    if(past!==today){
      settings().cfufixLastVisitDay=today;
      persistDb();
    }
    arm();
  }
  function tourOpen(){return tour.open;}
  function chapterSet(){
    const host=window.fnsWin;
    const supports=(cap)=>!cap ||
      (cap==='browser' && window.fnsBrowser?.supported?.()) ||
      (cap==='android-browser' && host?.platform==='android' && window.fnsBrowser?.supported?.()) ||
      (cap==='desktop' && ['windows','linux'].includes(host?.platform)) ||
      (cap==='desktop-glass' && host?.platform==='windows');
    return window.fnsTourLessons.map(c=>({...c,steps:c.steps.filter(s=>supports(s.cap))})).filter(c=>c.steps.length);
  }
  function loadProgress(){
    let stored=settings().cfufixTourProgress;
    // Native Linux intentionally uses an ephemeral WebKit context. The
    // device-local settings record is primary; HTML-only preview fallback
    // may use localStorage and never adds this field to a portable backup.
    if(!stored&&!window.fnsWin?.native){
      try{stored=JSON.parse(localStorage.getItem('fns.walkthrough.v2'));}catch(_){}
    }
    const source=stored && typeof stored==='object'?stored:{};
    const ids=window.fnsTourLessons.map(c=>c.id);
    return {
      offered:source.offered===true||settings().cfufixTourDone===true,
      done:Array.isArray(source.done)?ids.filter(id=>source.done.includes(id)):[],
      resume:ids.includes(source.resume?.chapter)&&Number.isSafeInteger(source.resume?.step)&&source.resume.step>=0
        ?{chapter:source.resume.chapter,step:source.resume.step}:null
    };
  }
  function storeProgress(){
    settings().cfufixTourProgress=JSON.parse(JSON.stringify(progress));
    persistDb();
    if(!window.fnsWin?.native){
      try{localStorage.setItem('fns.walkthrough.v2',JSON.stringify(progress));}catch(_){}
    }
  }
  const msg=()=>{
    const lang=currentLocale();
    // Complete lesson scripts are available in Russian and English. Controls
    // reuse the application's eight localized labels where possible.
    const extra={
      ru:['Обучение FNS','Все главы','Назад','Попробовать','Продолжить','Пройдено','Закрыть','Выбери главу. Можно проходить в любом порядке.','На этом экране подсказка доступна без подсветки.','Учебные карточки не сохраняются','Связь создана. Нажми те же карточки ещё раз, чтобы снять её.'],
      en:['FNS walkthrough','All chapters','Back','Try it','Resume','Complete','Close','Pick a chapter. You can take them in any order.','This step is available without a highlighted control.','Practice cards are not saved','Connected. Select the same pair again to unlink.'],
      be:['Навучанне FNS','Усе раздзелы','Назад','Паспрабаваць','Працягнуць','Пройдзена','Закрыць'],
      de:['FNS-Einführung','Alle Kapitel','Zurück','Ausprobieren','Fortsetzen','Abgeschlossen','Schließen'],
      fr:['Guide FNS','Tous les chapitres','Retour','Essayer','Reprendre','Terminé','Fermer'],
      zh:['FNS 使用指南','所有章节','返回','试一试','继续','已完成','关闭'],
      hi:['FNS मार्गदर्शिका','सभी अध्याय','पीछे','आज़माएँ','जारी रखें','पूरा','बंद करें'],
      ja:['FNS ガイド','すべての章','戻る','試す','再開','完了','閉じる']
    };
    return extra.en.map((fallback,i)=>extra[lang]?.[i]||fallback);
  };
  const isRu=()=>currentLocale()==='ru';
  const chapterTitle=c=>isRu()?c.ru:c.en;
  const activeStep=()=>chapter?.steps[step]||null;
  const ownModal=()=>owned?.open===true;
  function releasePreview() {
    if(ownModal()) owned.dispatchEvent(new Event('cancel',{cancelable:true}));
    if(openedSettings) by('themePanel')?.classList.remove('show');
    owned=null;openedSettings=false;
  }
  function openTourLayer() {
    if(tour.open)return;
    if(typeof tour.showModal==='function') tour.showModal();
    else {tour.setAttribute('open','');tour.setAttribute('aria-modal','true');}
  }
  function closeTourLayer(){
    if(!tour.open)return;
    if(typeof tour.close==='function')tour.close();
    else tour.removeAttribute('open');
  }
  function leaveTutorial() {
    const active=tourOpener;
    tourOpener=null;
    closeTourLayer();releasePreview();hush();
    chapter=null;step=-1;spot.hidden=true;
    if(active?.isConnected && visibleRect(active)) active.focus({preventScroll:true});
    else if(focusNote) by('nfBack')?.focus({preventScroll:true});
    else by('navToggle')?.focus({preventScroll:true});
  }
  function startTutorial(which){
    if(!didReady||closing||tourOpen()||document.body.inert||
       document.querySelector('#langPick.show,#cpick.show'))return false;
    tourOpener=document.activeElement;
    invite.hidden=true;resumeCard.hidden=true;
    hideGreeting();didWelcome=true;
    clearTimeout(timer);timer=0;
    progress.offered=true;storeProgress();
    if(which==='start') selectChapter('start',true);
    else showCatalog();
    return true;
  }
  function showCatalog(){
    closeTourLayer();releasePreview();hush();
    chapter=null;step=-1;
    renderCatalog();
    openTourLayer();
    heading.focus({preventScroll:true});
  }
  function renderCatalog(){
    const t=msg();
    tour.dataset.view='catalog';
    catalog.hidden=false;stepBox.hidden=true;spot.hidden=true;
    count.textContent=`${progress.done.filter(id=>chapterSet().some(c=>c.id===id)).length}/${chapterSet().length}`;
    heading.textContent=t[0];explanation.textContent=t[7];
    catalog.replaceChildren();
    for(const c of chapterSet()){
      const visited=progress.done.includes(c.id);
      const b=btn(null,'fns-tour-chapter',()=>{
        if(progress.resume?.chapter===c.id) selectChapter(c.id);
        else selectChapter(c.id,true);
      });
      b.dataset.chapter=c.id;b.dataset.done=String(visited);
      const name=make('strong',null,chapterTitle(c));
      b.append(name,make('span',null,visited?t[5]:String(c.steps.length)));
      catalog.append(b);
    }
    const resume=progress.resume;
    resumeChoice.hidden=!resume || !chapterSet().some(c=>c.id===resume.chapter);
    resumeChoice.textContent=t[4];
    catalogClose.textContent=t[6];
  }
  function selectChapter(id,reset=false){
    const c=chapterSet().find(x=>x.id===id);if(!c)return;
    chapter=c;
    step=!reset&&progress.resume?.chapter===id?Math.min(progress.resume.step,c.steps.length-1):0;
    showStep(true);
  }
  function visibleRect(el){
    const r=el?.getBoundingClientRect();
    return r && r.width>=3&&r.height>=3&&r.right>0&&r.left<innerWidth&&r.bottom>0&&r.top<innerHeight &&
      !el.closest('[hidden],#themePanel:not(.show)')&&getComputedStyle(el).visibility!=='hidden'&&r;
  }
  function findTarget(s, requireVisible=true){
    if(!s)return null;
    // Preserve the ordered fallback semantics; querySelectorAll on a comma
    // list would pick document order, not the most specific control.
    for(const selector of s.target.split(',')){
      const el=[...document.querySelectorAll(selector)].find(e=>requireVisible?visibleRect(e):
        e.offsetWidth&&e.offsetHeight&&!e.closest('[hidden],#themePanel:not(.show)'));
      if(el)return el;
    }
    return null;
  }
  function proffer(s){
    // Board and note previews never open someone’s board or note for them.
    // The catalog can be read without closing an editor in progress.
    if(!s||focusNote) return;
    if(s.route==='today'||s.route==='calendar'){
      const id=s.route==='today'?'fnsDailyDialog':'fnsPlannerDialog',dlg=by(id);
      if(!dlg?.open&&!document.querySelector('dialog[open]')){
        if(window.fnsNavigator?.open(s.route)!==false&&dlg?.open)owned=dlg;
      }
    }else if(s.route==='notes'||s.route==='note'){
      if(!document.querySelector('dialog[open]')&&state.id==null)window.fnsNavigator?.open('notes');
    }else if(s.route==='hub'){
      if(!document.querySelector('dialog[open]')&&state.id==null)window.fnsNavigator?.open('boards');
    }else if(s.route==='settings'&&!document.querySelector('dialog[open]')){
      if(!by('themePanel')?.classList.contains('show')){
        window.fnsNavigator?.open('settings');openedSettings=by('themePanel')?.classList.contains('show')===true;
      }
    }
  }
  function setStepContent(){
    const s=activeStep();if(!s)return;
    const t=msg(),locale=isRu()?'ru':'en';
    tour.dataset.view='step';catalog.hidden=true;stepBox.hidden=false;
    const name=locale==='ru'?s.ruTitle:s.enTitle;
    const body=locale==='ru'?s.ruText:s.enText;
    heading.textContent=name;explanation.textContent=body;
    count.textContent=`${chapterTitle(chapter)} · ${step+1}/${chapter.steps.length}`;
    back.disabled=step===0;
    back.textContent=t[2];choose.textContent=t[1];
    skip.textContent=t[6];tryStep.textContent=t[3];targetHint.textContent=t[8];
    targetHint.hidden=Boolean(findTarget(s));tryStep.hidden=!findTarget(s)&&!findTarget(s,false);
    next.textContent=step+1===chapter.steps.length?lookup().done:lookup().next;
    practice.hidden=s.id!=='board-link';
    if(!practice.hidden) paintPractice();
  }
  function showStep(go){
    const s=activeStep();if(!s)return;
    if(go){
      closeTourLayer();releasePreview();hush();
      if(lastExercise!==s.id){demoPick=null;demoLinked=false;lastExercise=s.id;}
      proffer(s);
      if(openedSettings) findTarget(s,false)?.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});
      progress.resume={chapter:chapter.id,step};storeProgress();
    }
    setStepContent();
    if(go){
      openTourLayer();heading.focus({preventScroll:true});
      say(heading.textContent+'. '+explanation.textContent);
    }
    requestAnimationFrame(position);
  }
  function completeStep(){
    if(!chapter)return;
    if(step+1<chapter.steps.length){step++;showStep(true);return;}
    if(!progress.done.includes(chapter.id))progress.done.push(chapter.id);
    progress.resume=null;storeProgress();showCatalog();
  }
  function position(){
    const s=activeStep();
    if(!tour.open||!s)return;
    const r=visibleRect(findTarget(s));
    targetHint.hidden=Boolean(r);
    tryStep.hidden=!r&&!findTarget(s,false);
    tour.dataset.highlight=r?'yes':'no';
    if(!r){spot.hidden=true;tourCard.dataset.corner='bottom';return;}
    const x=Math.max(2,r.left-6),y=Math.max(2,r.top-6);
    spot.hidden=false;
    spot.style.left=x+'px';spot.style.top=y+'px';
    spot.style.width=Math.max(4,Math.min(innerWidth-2,r.right+6)-x)+'px';
    spot.style.height=Math.max(4,Math.min(innerHeight-2,r.bottom+6)-y)+'px';
    // Keep responsive cards clear of the indicated control where possible.
    tourCard.dataset.corner=r.top>=innerHeight*.47?'top':'bottom';
  }
  function pauseToTry(){
    const s=activeStep(),target=findTarget(s)||findTarget(s,false);
    if(!target)return;
    closeTourLayer();hush();
    resumeCard.hidden=false;
    // A native calendar/day dialog may be below the walkthrough. The resume
    // control must be inside that dialog to stay focusable on Android as well.
    const host=owned?.open?owned:target.closest('dialog[open]');
    if(host){host.append(resumeCard);host.addEventListener('close',()=>document.body.append(resumeCard),{once:true});}
    else document.body.append(resumeCard);
    resumeLead.textContent=msg()[4];
    resumeDismiss.textContent=msg()[6];
    const focusable=el=>el.matches('button,input,textarea,select,a,[tabindex],[contenteditable=true]');
    const kids=[...target.querySelectorAll('button,input,textarea,select,a,[tabindex],[contenteditable=true]')];
    const focusTarget=focusable(target)?target:kids.find(el=>visibleRect(el));
    if(focusTarget){focusTarget.scrollIntoView({block:'nearest',inline:'nearest',behavior:'instant'});focusTarget.focus({preventScroll:true});}
    else resumeLead.focus({preventScroll:true});
  }
  function resumeLesson(){
    if(tourOpen()||!chapter)return;
    resumeCard.hidden=true;
    setStepContent();openTourLayer();heading.focus({preventScroll:true});
    requestAnimationFrame(position);
  }
  function paintPractice(){
    demoLeft.setAttribute('aria-pressed',String(demoPick===0));
    demoRight.setAttribute('aria-pressed',String(demoPick===1));
    practice.dataset.linked=String(demoLinked);
    lessonStatus.textContent=msg()[demoLinked?10:9];
  }
  function selectDemo(side){
    if(demoPick===null){demoPick=side;paintPractice();return;}
    if(demoPick!==side)demoLinked=!demoLinked;
    demoPick=null;paintPractice();
  }
  tour.addEventListener('cancel',e=>{e.preventDefault(); leaveTutorial();});
  tour.addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();leaveTutorial();}});
  addEventListener('resize',position);
  addEventListener('scroll',position,{capture:true,passive:true});
  addEventListener('fns-panechange',e=>{
    if(e.detail?.route!=='boards'||!document.body.classList.contains('inhub'))invite.hidden=true;
    position();
  });
  window.visualViewport?.addEventListener('resize',position);
  window.fnsWin?.onBack?.(()=>{
    const keeper=window.fnsAssistantProfile;
    if(keeper?.isOpen?.()){keeper.close();return true;}
    if(tourOpen()){leaveTutorial();return true;}
    if(!resumeCard.hidden){resumeDismiss.click();return true;}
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

  const helpNav=btn('fnsCfufixHelpNav','',()=>startTutorial());
  const helpNote=btn('fnsCfufixHelpNote','btn blue',()=>startTutorial());
  for(const node of [helpNav,helpNote])window.fnsIcons.set(node,'help');
  const helpNavLabel=make('span');helpNav.append(helpNavLabel);
  by('navItems')?.append(helpNav);
  by('nfTop')?.append(helpNote);
  addEventListener('keydown',e=>{
    if(e.key==='F1'&&!e.isComposing&&!document.querySelector('dialog[open]')&&startTutorial()){
      e.preventDefault();
    }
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
          hideGreeting();hush();
          clearTimeout(timer);timer=0;
        }else if(!spoken()) hush();
        sync();
      });
      toggle.append(input,make('i'));
      row.append(text,toggle);
      section.append(row);
    }
    section.append(btn('cfufixReplay','btn blue',()=>startTutorial()));
    panel.append(section);
    if(!observer) {
      observer=new MutationObserver(sync);
      observer.observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    }
    sync();
  }
  function sync() {
    const t=lookup();
    const title=msg()[0];
    helpNavLabel.textContent=title;
    for(const node of [helpNav,helpNote]){node.title=title;node.setAttribute('aria-label',title);}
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
      replay.disabled=false;
      replay.textContent=msg()[0];
    }
    const p=profile(), keeper=window.fnsAssistantProfile;
    by('fnsCfufixName').textContent=p.name;
    for(const control of [edit]){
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
    if(tourOpen()){if(chapter)showStep(false);else renderCatalog();}
  }
  setup();
  addEventListener('fns:assistant-profile',sync);
  Object.defineProperty(window,'fnsOnboarding',{value:Object.freeze({ready(){setup();sync();ready();},enabled,open:()=>startTutorial()})});
})();

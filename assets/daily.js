/* Day cards and a local dashboard. No separate storage or network access. */
(() => {
  'use strict';
  const MAX_DAYS = 2048, MAX_CHECKS = 100, MAX_ALTERNATES = 20;
  const MAX_TITLE = 120, MAX_TEXT = 8192, MAX_CHECK = 240, MAX_IMAGE = 2 * 1024 * 1024;
  const MIN = '2000-01-01', MAX = '2199-12-31', ID = /^[A-Za-z0-9_-]{1,128}$/u;
  const fail = () => { throw new Error('Invalid FNS day card data'); };
  const rec = x => x && typeof x === 'object' && !Array.isArray(x) &&
    !['__proto__','constructor','prototype'].some(k=>Object.hasOwn(x,k));
  const validText = (x, max) => typeof x === 'string' && x.length <= max * 2 && [...x].length <= max;
  const date = key => window.fnsPlannerCore?.readDateUtc(key);
  const iso = dt => dt.toISOString().slice(0,10);
  const localDay = () => window.fnsPlannerCore.dateKey(new Date());
  const offsetDays = (key,n) => {
    const d = new Date(key + 'T12:00:00Z');
    if (!Number.isFinite(+d)) return key;
    d.setUTCDate(d.getUTCDate() + n);
    return iso(d);
  };
  const weekStart = key => offsetDays(key,-((date(key).getUTCDay()+6)%7));
  const empty = () => ({title:'',text:'',image:null,checks:[],alternates:[]});
  const hasContent = day => !!(day && (day.title || day.text || day.image || day.checks.length || day.alternates?.length));
  const truncate = (s,max) => [...s.slice(0,max*2)].slice(0,max).join('');
  function normalizeSnapshot(raw) {
    if (!rec(raw) || !validText(raw.title,MAX_TITLE) || !validText(raw.text,MAX_TEXT) ||
        (raw.image !== null && (typeof raw.image !== 'string' || raw.image.length > MAX_IMAGE ||
          !window.fnsClean.image(raw.image))) ||
        !Array.isArray(raw.checks) || raw.checks.length > MAX_CHECKS) fail();
    const ids = new Set();
    const checks = raw.checks.map(one => {
      if (!rec(one) || typeof one.id !== 'string' || !ID.test(one.id) || ids.has(one.id) ||
          !validText(one.text,MAX_CHECK) || !one.text.trim() || typeof one.done !== 'boolean') fail();
      ids.add(one.id);
      return {id:one.id,text:one.text,done:one.done};
    });
    return {title:raw.title,text:raw.text,image:raw.image,checks};
  }
  function clean(raw) {
    if (raw == null) return {};
    if (!rec(raw)) fail();
    const keys = Object.keys(raw);
    if (keys.length > MAX_DAYS) fail();
    const safe = {};
    for (const key of keys) {
      const item = raw[key];
      if (!date(key) || !rec(item)) fail();
      const alternates = Object.hasOwn(item,'alternates') ? item.alternates : [];
      if (!Array.isArray(alternates) || alternates.length > MAX_ALTERNATES) fail();
      safe[key] = {...normalizeSnapshot(item),alternates:alternates.map(alt => {
        if (!rec(alt) || Object.hasOwn(alt,'alternates')) fail();
        return normalizeSnapshot(alt);
      })};
    }
    return safe;
  }

  const copy = {
    ru:{
      today:'На сегодня', day:'День', week:'Неделя', date:'Дата', returnToday:'Сегодня',
      prev:'Назад', next:'Вперёд', close:'Закрыть', localTime:'Местное время',
      timers:'Активные таймеры', noTimers:'Нет запущенных таймеров.', ended:'Время вышло',
      deadlines:'Текущие сроки', noneDue:'Нет сроков на этот день.', overdue:'Просрочено',
      dueWeek:'Сроки на неделю', noDueWeek:'На этой неделе нет сроков.', all:'К календарю',
      card:'Карточка дня', edit:'Открыть карточку дня', newCard:'Заполнить карточку дня',
      title:'Название дня', titleHint:'Например, «День подготовки»', text:'Заметка дня',
      writing:'Планы, мысли или важные детали…', saved:'Изменения сохраняются в FNS автоматически.',
      checklist:'Список дел', noChecks:'Пока нет дел.', checkHint:'Добавить дело', add:'Добавить',
      remove:'Удалить', attach:'Добавить изображение', replace:'Заменить изображение', image:'Изображение дня',
      removeImage:'Убрать изображение', imageWorking:'Обработка изображения…',
      imageError:'Не удалось добавить изображение. Выбери PNG, JPEG, GIF или WebP до 12 МиБ.',
      limit:'Заполнено 2 048 карточек дней. Очисти ненужную карточку, чтобы добавить новую.',
      checkLimit:'В карточке может быть не больше 100 дел.', missing:'У этой даты пока нет записи.',
      imported:'Импортированные записи', alternate:'Копия', lastDate:'Даты должны быть с 2000 по 2199 год.',
      totals:(a,b)=>`${a} из ${b} готово`, more:n=>`Ещё: ${n}`, editDay:'Открыть день',
      linked:'Открыть связанную заметку', noteLink:'К заметке', dayAgenda:'План дня'
    },
    en:{
      today:'Today', day:'Day', week:'Week', date:'Date', returnToday:'Today',
      prev:'Previous', next:'Next', close:'Close', localTime:'Local time',
      timers:'Active timers', noTimers:'No timers running.', ended:'Time is up',
      deadlines:'Current deadlines', noneDue:'No deadlines for this day.', overdue:'Overdue',
      dueWeek:'Deadlines this week', noDueWeek:'No deadlines this week.', all:'Go to calendar',
      card:'Day card', edit:'Open day card', newCard:'Fill out day card',
      title:'Day title', titleHint:'For example, “Preparation day”', text:'Day note',
      writing:'Plans, thoughts, or important details…', saved:'Changes save automatically in FNS.',
      checklist:'Checklist', noChecks:'No tasks yet.', checkHint:'Add a task', add:'Add',
      remove:'Delete', attach:'Add image', replace:'Replace image', image:'Image of the day',
      removeImage:'Remove image', imageWorking:'Processing image…',
      imageError:'Could not add that image. Choose a PNG, JPEG, GIF, or WebP under 12 MiB.',
      limit:'You have 2,048 day cards. Clear an unused card to create a new one.',
      checkLimit:'Each day card can contain up to 100 tasks.', missing:'No entry for this date yet.',
      imported:'Imported entries', alternate:'Copy', lastDate:'Choose a date between 2000 and 2199.',
      totals:(a,b)=>`${a} of ${b} completed`, more:n=>`${n} more`, editDay:'Open day',
      linked:'Open linked note', noteLink:'Open note', dayAgenda:'Daily agenda'
    },
  };
  const locale = () => document.documentElement.lang || 'ru';
  const tr = k => copy[locale() === 'ru' ? 'ru' : 'en'][k] ?? k;
  const memo = new Map();
  function fmt(dt, options) {
    const key = locale() + JSON.stringify(options);
    let f = memo.get(key);
    if (!f) { f = new Intl.DateTimeFormat(locale(),options); memo.set(key,f); }
    return f.format(dt);
  }
  const formatDay = (key,options={dateStyle:'full'}) => fmt(date(key),{timeZone:'UTC',...options});
  const bounds = key => key < MIN ? MIN : key > MAX ? MAX : key;
  const tag = (name,cls,value) => {
    const el = document.createElement(name);
    if (cls) el.className = cls;
    if (value != null) el.textContent = value;
    return el;
  };
  const withIcon=window.fnsIcons.set;
  function btn(label,click,cls='daily-button') {
    const b = tag('button',cls,label);
    b.type = 'button';
    b.addEventListener('click',click);
    return b;
  }
  function group(label,child) {
    const l = tag('label','daily-field');
    l.append(tag('span','',label),child);
    return l;
  }
  const ready = () => typeof started !== 'undefined' && started && db;
  const current = key => db?.days?.[key] ?? empty();
  const planner = () => db?.planner?.items ?? [];
  const isExpired = i => i.dueAt <= Date.now();
  let modal, statusNode, clockNode, dateNode, trigger, selected, mode = 'day';
  let tickId = null, sourcePlanner = false;
  const isOpen = () => !!modal?.open;
  function put(key,update,allowCloseFlush=false) {
    if (!ready() || (closing && !allowCloseFlush)) return false;
    const days = db.days ?? (db.days = {});
    if (!days[key] && Object.keys(days).length >= MAX_DAYS) {
      show(tr('limit'));
      return false;
    }
    const value = update(days[key] ?? empty());
    if (hasContent(value)) days[key] = value;
    else delete days[key];
    persistDb();
    return true;
  }
  function show(message) {
    if (statusNode) statusNode.textContent = message;
  }
  function beginTick() {
    clearTimeout(tickId);
    if (!isOpen()) return;
    const now = new Date();
    clockNode.textContent = fmt(now,{hour:'2-digit',minute:'2-digit',second:'2-digit'});
    clockNode.dateTime = now.toISOString();
    const liveDate = localDay();
    if (dateNode.dataset.key !== liveDate) {
      dateNode.dataset.key = liveDate;
      dateNode.textContent = formatDay(liveDate);
    }
    for (const watch of modal.querySelectorAll('[data-daily-due]')) {
      const delta = Number(watch.dataset.dailyDue) - now.getTime();
      if (delta <= 0) { watch.textContent = tr('ended'); watch.classList.add('expired'); continue; }
      const total = Math.ceil(delta / 1000), hours = Math.floor(total/3600), pad = n => String(n).padStart(2,'0');
      watch.textContent = (hours ? hours + ':' : '') + pad(Math.floor(total/60)%60) + ':' + pad(total%60);
    }
    if (!document.hidden) tickId = setTimeout(beginTick,1000-(now.getTime()%1000));
  }
  function close(restore=true) {
    if (!isOpen()) return;
    modal.close();
    clearTimeout(tickId);
    const from = trigger;
    const restorePlanner = sourcePlanner;
    trigger = null;
    sourcePlanner = false;
    if (restorePlanner && window.fnsPlanner?.isOpen?.()) {
      window.fnsPlanner.refresh();
      if (restore) document.getElementById('daily-calendar-card-open')?.focus({preventScroll:true});
    } else if (restore && from?.isConnected) from.focus({preventScroll:true});
  }
  function open(key, from, source = 'dashboard') {
    if (!ready() || closing) return false;
    boot();
    if (!isOpen()) trigger = from || document.activeElement;
    sourcePlanner = source === 'calendar';
    selected = date(key) ? key : localDay();
    mode = sourcePlanner ? 'day' : (db.settings.dailyMode === 'week' ? 'week' : 'day');
    if (!isOpen()) modal.showModal();
    render();
    modal.querySelector('.daily-close').focus({preventScroll:true});
    return true;
  }
  function refresh() {
    if (isOpen()) render();
  }
  function boot() {
    if (!ready() || modal) return;
    modal = tag('dialog','daily-modal');
    modal.id = 'fnsDailyDialog';
    modal.setAttribute('aria-labelledby','daily-heading');
    modal.addEventListener('cancel',e => { e.preventDefault(); close(); });
    document.addEventListener('keydown',e => {
      if (!isOpen() || e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
    },true);
    document.addEventListener('visibilitychange',beginTick);
    document.body.append(modal);
  }
  function choose(key) {
    if (!date(key)) return;
    selected = key;
    render();
  }
  function setMode(value,persist = true) {
    mode = value;
    if (persist && db.settings.dailyMode !== value) {
      db.settings.dailyMode = value;
      persistDb();
    }
    render();
    if (persist) modal.querySelector('#daily-' + value + '-mode')?.focus({preventScroll:true});
  }
  function makeControls() {
    const shell = tag('nav','daily-controls');
    const switches = tag('div','daily-switch');
    switches.setAttribute('role','group');
    for (const m of ['day','week']) {
      const b = btn(tr(m),() => setMode(m));
      b.id = 'daily-' + m + '-mode';
      b.setAttribute('aria-pressed',String(m===mode));
      switches.append(b);
    }
    const d = tag('input','daily-input');
    d.id = 'daily-date-input';
    d.type = 'date';
    d.min = MIN;
    d.max = MAX;
    d.value = selected;
    d.setAttribute('aria-label',tr('date'));
    d.addEventListener('change',() => {
      if (date(d.value)) { choose(d.value); modal.querySelector('#daily-date-input')?.focus({preventScroll:true}); }
      else { d.value = selected; show(tr('lastDate')); }
    });
    const move = n => {
      choose(bounds(offsetDays(selected,n*(mode==='week'?7:1))));
      modal.querySelector(n < 0 ? '#daily-prev' : '#daily-next')?.focus({preventScroll:true});
    };
    const prev = withIcon(btn('',() => move(-1),'daily-icon'),'left'), next = withIcon(btn('',() => move(1),'daily-icon'),'right');
    prev.id = 'daily-prev'; next.id = 'daily-next';
    prev.setAttribute('aria-label',tr('prev')); next.setAttribute('aria-label',tr('next'));
    prev.disabled = selected === MIN; next.disabled = selected === MAX;
    const go = btn(tr('returnToday'),() => {
      choose(localDay());
      modal.querySelector('#daily-return-today')?.focus({preventScroll:true});
    });
    go.id = 'daily-return-today';
    const calendar = tag('div','daily-date-nav');
    calendar.append(prev,d,next);
    shell.append(switches,calendar,go);
    return shell;
  }
  function block(title, id) {
    const s = tag('section','daily-block');
    if (id) s.id = id;
    s.append(tag('h3','',title));
    return s;
  }
  function timers() {
    const s = block(tr('timers'),'daily-timers');withIcon(s.firstElementChild,'timer');
    const active = planner().filter(i => i.kind==='timer' && !i.done && !isExpired(i)).sort((a,b) => a.dueAt-b.dueAt);
    if (!active.length) { s.append(tag('p','daily-muted',tr('noTimers'))); return s; }
    const list = tag('ul','daily-rows');
    for (const i of active.slice(0,16)) {
      const row = tag('li','daily-row');
      const timer = tag('time','daily-countdown');
      timer.dataset.dailyDue = String(i.dueAt);
      row.append(tag('span','',i.label),timer);
      list.append(row);
    }
    s.append(list);
    if (active.length>16) s.append(tag('p','daily-muted',tr('more')(active.length-16)));
    return s;
  }
  function deadlineRows(all, emptyKey, selectedIsWeek=false) {
    if (!all.length) return tag('p','daily-muted',tr(emptyKey));
    const wrap = tag('div');
    const list = tag('ul','daily-rows');
    const allSorted = all.sort((a,b)=>a.dueAt-b.dueAt);
    for (const item of allSorted.slice(0,24)) {
      const row = tag('li','daily-row');
      const label = tag('span','',item.label);
      if (item.noteId && db.boards.some(b => b.id===item.boardId && b.notes.some(n=>n.id===item.noteId))) {
        const linked = btn(tr('noteLink'),() => {
          close(false);
          window.fnsPlanner?.jumpTo?.(item);
        },'daily-button daily-link');
        linked.title = tr('linked');
        linked.setAttribute('aria-label',tr('linked')+' '+item.label);
        label.append(' ',linked);
      }
      const late = isExpired(item) && (item.time!==null || item.date < localDay());
      const stamp = tag('span',late?'daily-chip late':'daily-chip',
        (selectedIsWeek || item.date!==selected ? formatDay(item.date,{day:'numeric',month:'short'}) : '') +
        (item.time ? (selectedIsWeek || item.date!==selected ? ' · ' : '')+item.time : '') +
        (late ? ' · '+tr('overdue') : ''));
      row.append(label);
      if (stamp.textContent) row.append(stamp);
      list.append(row);
    }
    wrap.append(list);
    if (allSorted.length>24) wrap.append(tag('p','daily-muted',tr('more')(allSorted.length-24)));
    return wrap;
  }
  function deadlines() {
    const s = block(tr(mode==='week'?'dueWeek':'deadlines'),'daily-deadlines');withIcon(s.firstElementChild,'pin');
    const now = localDay();
    const monday = mode==='week' ? weekStart(selected) : selected;
    const end = mode==='week' ? offsetDays(monday,6) : selected;
    const all = planner().filter(i => i.kind==='deadline' && !i.done &&
      ((i.date >= monday && i.date <= end) || (mode==='day' && selected===now && i.date<now)));
    s.append(deadlineRows(all,mode==='week'?'noDueWeek':'noneDue',mode==='week'));
    return s;
  }
  function checklist(key, d, live) {
    const box = tag('div','daily-checklist');
    if (live) {
      const title = tag('h4','',tr('checklist'));
      const count = tag('span','daily-muted',tr('totals')(d.checks.filter(one=>one.done).length,d.checks.length));
      count.id = 'daily-check-total';
      title.append(' ',count);
      box.append(title);
    }
    if (d.checks.length) {
      const ul = tag('ul','daily-rows daily-task-list');
      for (const one of d.checks) {
        const li = tag('li','daily-row');
        li.classList.toggle('done',one.done);
        li.dataset.dailyCheck = one.id;
        const label = tag('label','daily-task');
        const check = tag('input');
        check.type = 'checkbox';
        check.checked = one.done;
        check.disabled = !live;
        label.append(check,tag('span','',one.text));
        li.append(label);
        if (live) {
          check.addEventListener('change',() => {
            if (!put(key,old=>({...old,checks:old.checks.map(c=>c.id===one.id?{...c,done:check.checked}:c)}))) {
              check.checked = !check.checked;
              return;
            }
            li.classList.toggle('done',check.checked);
            const stored = current(key).checks;
            box.querySelector('#daily-check-total').textContent = tr('totals')(stored.filter(c=>c.done).length,stored.length);
          });
          const del = btn('',() => {
            if (!put(key,old => ({...old,checks:old.checks.filter(c=>c.id!==one.id)}))) return;
            render(true);
            modal.querySelector('#daily-check-input')?.focus({preventScroll:true});
          },'daily-icon daily-task-delete');
          withIcon(del,'trash');del.title = tr('remove') + ' ' + one.text;
          del.setAttribute('aria-label',del.title);
          li.append(del);
        }
        ul.append(li);
      }
      box.append(ul);
    } else if (live) box.append(tag('p','daily-muted',tr('noChecks')));
    if (live) {
      const form = tag('form','daily-check-add');
      const input = tag('input','daily-input');
      input.id = 'daily-check-input';
      input.type = 'text';
      input.placeholder = tr('checkHint');
      input.setAttribute('aria-label',tr('checkHint'));
      input.maxLength = MAX_CHECK*2;
      const submit = tag('button','daily-button primary',tr('add'));
      submit.type = 'submit';
      submit.id = 'daily-check-add';
      form.append(input,submit);
      form.addEventListener('submit',e => {
        e.preventDefault();
        const label = truncate(input.value.trim(),MAX_CHECK);
        if (!label) return;
        const day = current(key);
        if (day.checks.length >= MAX_CHECKS) { show(tr('checkLimit')); return; }
        const bytes = crypto.getRandomValues(new Uint8Array(12));
        const id = 'dt-' + Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('');
        if (!put(key,old=>({...old,checks:[...old.checks,{id,text:label,done:false}]}))) return;
        render(true);
        modal.querySelector('#daily-check-input').focus({preventScroll:true});
      });
      box.append(form);
    }
    return box;
  }
  function picture(key,d,live) {
    const shell = tag('div','daily-picture');
    if (d.image) {
      const im = tag('img','daily-cover');
      im.loading = 'lazy'; im.decoding = 'async';
      im.src = d.image;
      im.alt = tr('image');
      shell.append(im);
    }
    if (!live) return shell;
    const row = tag('div','daily-image-actions');
    const input = tag('input');
    input.id = 'daily-image-input';
    input.type = 'file';
    input.accept = 'image/jpeg,image/png,image/webp,image/gif';
    input.hidden = true;
    const chooseFile = btn(tr(d.image ? 'replace' : 'attach'),() => input.click());
    chooseFile.id = 'daily-image-attach';
    row.append(chooseFile,input);
    if (d.image) {
      const remove = btn(tr('removeImage'),() => {
        if (put(key,old=>({...old,image:null}))) render(true);
      },'daily-button danger');
      remove.id = 'daily-image-remove';
      row.append(remove);
    }
    input.addEventListener('change',() => {
      const file = input.files?.[0], context = db;
      input.value = '';
      if (!file) return;
      const mime = /^image\/(?:png|jpe?g|gif|webp)$/iu;
      if (!mime.test(file.type) || file.size > 12*1024*1024) { show(tr('imageError')); return; }
      chooseFile.disabled = true;
      show(tr('imageWorking'));
      progress(shrink(file,1280).then(result => {
        if (context !== db || !ready() || typeof result!=='string' || result.length > MAX_IMAGE ||
            !window.fnsClean.image(result)) throw new Error('Invalid day card image');
        if (!put(key,old=>({...old,image:result}),true)) return;
        if (isOpen() && selected===key && mode==='day') render(true);
      })).catch(() => { if (isOpen()) show(tr('imageError')); }).finally(() => { chooseFile.disabled = false; });
    });
    shell.append(row);
    return shell;
  }
  function imported(key,d) {
    if (!d.alternates?.length) return null;
    const details = tag('details','daily-alternates');
    details.id = 'daily-alternates';
    details.append(tag('summary','',tr('imported') + ' · ' + d.alternates.length));
    for (const [j,alt] of d.alternates.entries()) {
      const copyBox = tag('details','daily-alternate');
      const summary = tag('summary','',tr('alternate') + ' ' + (j+1) + (alt.title ? ' · ' + alt.title : ''));
      copyBox.append(summary);
      if (alt.text) copyBox.append(tag('p','daily-preserve',alt.text));
      if (alt.image) copyBox.append(picture(key,alt,false));
      if (alt.checks.length) copyBox.append(checklist(key,alt,false));
      details.append(copyBox);
    }
    return details;
  }
  function dayEditor(key) {
    const item = current(key);
    const b = block(tr('card'),'daily-day-card');
    const title = tag('input','daily-input daily-title');
    title.id = 'daily-title-input';
    title.type = 'text';
    title.maxLength = MAX_TITLE*2;
    title.placeholder = tr('titleHint');
    title.value = item.title;
    const note = tag('textarea','daily-input daily-note');
    note.id = 'daily-note-input';
    note.rows = 5;
    note.maxLength = MAX_TEXT*2;
    note.placeholder = tr('writing');
    note.value = item.text;
    const write = (node,keyFor,max) => {
      const value = truncate(node.value,max);
      if (value !== node.value) node.value = value;
      if (current(key)[keyFor] === value) return;
      if (!put(key,d=>({...d,[keyFor]:value}))) node.value = current(key)[keyFor];
    };
    title.addEventListener('input',() => write(title,'title',MAX_TITLE));
    note.addEventListener('input',() => write(note,'text',MAX_TEXT));
    b.append(group(tr('title'),title),group(tr('text'),note),picture(key,item,true),checklist(key,item,true));
    const alternates = imported(key,item);
    if (alternates) b.append(alternates);
    b.append(tag('p','daily-muted',tr('saved')));
    return b;
  }
  function weekView() {
    const day = weekStart(selected), end = offsetDays(day,6);
    const area = block(formatDay(bounds(day),{day:'numeric',month:'short'})+' – '+
      formatDay(bounds(end),{day:'numeric',month:'short',year:'numeric'}),'daily-week-grid');
    const grid = tag('div','daily-week');
    const events = planner().filter(i => i.kind==='deadline' && !i.done && i.date>=day && i.date<=end);
    for (let i=0;i<7;i++) {
      const key = offsetDays(day,i);
      if (!date(key)) continue;
      const d = current(key), taskCount = d.checks.length;
      const count = events.filter(one=>one.date===key).length;
      const b = btn('',() => { selected=key; setMode('day',false); modal.querySelector('#daily-title-input')?.focus({preventScroll:true}); },'daily-week-day');
      b.dataset.dailyWeekDate = key;
      if (key===localDay()) b.setAttribute('aria-current','date');
      b.setAttribute('aria-label',tr('editDay') + ' ' + formatDay(key));
      b.append(tag('span','daily-week-date',formatDay(key,{weekday:'short',day:'numeric',month:'short'})),
        tag('strong','daily-week-title',d.title || (d.text ? truncate(d.text,72) : tr('missing'))));
      const badges = tag('span','daily-week-badges');
      if (taskCount) badges.append(withIcon(tag('span','daily-chip',tr('totals')(d.checks.filter(j=>j.done).length,taskCount)),'check'));
      if (count) badges.append(withIcon(tag('span','daily-chip',count),'pin'));
      if (d.image) {
        const image=withIcon(tag('span','daily-chip'),'photo');
        image.setAttribute('role','img');image.setAttribute('aria-label',tr('image'));
        badges.append(image);
      }
      if (badges.childElementCount) b.append(badges);
      grid.append(b);
    }
    area.append(grid);
    return area;
  }
  function render(keepScroll = false) {
    if (!isOpen()) return;
    const previousScroll = keepScroll ? modal.scrollTop : 0;
    modal.replaceChildren();
    const header = tag('header','daily-top');
    const title = tag('div','daily-heading');
    const head = tag('h2','',tr('today'));
    head.id = 'daily-heading';
    dateNode = tag('p','daily-today-date');
    dateNode.id = 'daily-local-date';
    title.append(tag('span','daily-kicker','FNS · '+tr('dayAgenda')),head,dateNode);
    const clock = tag('div','daily-time');
    clockNode = tag('time','daily-clock');
    clockNode.id = 'daily-local-clock';
    clock.append(tag('span','daily-muted',tr('localTime')),clockNode);
    const closeButton = withIcon(btn('',() => close(),'daily-icon daily-close'),'close');
    closeButton.setAttribute('aria-label',tr('close'));
    header.append(title,clock,closeButton);
    const content = tag('div','daily-content');
    content.append(makeControls());
    const column = tag('div','daily-columns');
    const aside = tag('div','daily-aside');
    aside.append(timers(),deadlines());
    if (mode==='week') column.append(weekView(),aside);
    else {
      const main = tag('div','daily-primary');
      const daySummary = tag('h3','daily-selected-date',formatDay(selected));
      daySummary.id = 'daily-selected-date';
      main.append(daySummary,dayEditor(selected));
      column.append(main,aside);
    }
    statusNode = tag('p','daily-status');
    statusNode.id = 'daily-status';
    statusNode.setAttribute('role','status');
    content.append(column,statusNode);
    modal.append(header,content);
    modal.scrollTop = previousScroll;
    beginTick();
  }
  function addCalendarCard(key, host) {
    if (!ready() || !date(key) || !host) return;
    const d = current(key);
    const card = tag('div','daily-calendar-card');
    const ru=document.documentElement.lang === 'ru';
    card.append(tag('span','daily-card-label',ru?'Запись дня':'Day entry'));
    if (!hasContent(d)) card.append(tag('span','daily-muted',ru ?
      'Планы, график и задачи на выбранную дату' : 'Plans, schedule and tasks for the selected date'));
    if (hasContent(d)) {
      if (d.title) card.append(tag('strong','',d.title));
      const bits = [];
      if (d.checks.length) bits.push(withIcon(tag('span','',tr('totals')(d.checks.filter(c=>c.done).length,d.checks.length)),'check'));
      if (d.text) bits.push(truncate(d.text.replace(/\s+/gu,' ').trim(),85));
      if (d.image) bits.push(withIcon(tag('span','',tr('image')),'photo'));
      if (bits.length){
        const summary=tag('span','daily-muted');
        bits.forEach((value,i)=>{if(i)summary.append(' · ');summary.append(value);});
        card.append(summary);
      }
    }
    const openCard = withIcon(btn(tr(hasContent(d)?'edit':'newCard'),e => open(key,e.currentTarget,'calendar'),'planner-button subtle'),'note');
    openCard.id = 'daily-calendar-card-open';
    card.append(openCard);
    host.append(card);
  }
  window.fnsWin?.onBack?.(() => {
    if (!isOpen()) return false;
    close();
    return true;
  });
  Object.defineProperty(window,'fnsDaily',{value:Object.freeze({clean,boot,open,isOpen,refresh,addCalendarCard})});
})();

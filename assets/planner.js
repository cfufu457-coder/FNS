/* FNS calendar, countdowns, and note deadline suggestions. */
(() => {
  'use strict';
  const core = window.fnsPlannerCore;
  if (!core) return;
  const {MAX_ITEMS, MIN_YEAR, MAX_YEAR, dateKey, timeKey, readDate, dueAt, labelText} = core;
  const icon = {deadline:'pin', alarm:'alarm', timer:'timer'};
  const withIcon=window.fnsIcons.set;
  const copy = {
    ru:{
      calendar:'Календарь', note:'Сроки', noteTitle:'Сроки в заметке', alerts:'Все сроки и будильники',
      local:'Помощник ищет даты в тексте на устройстве. Ничего не добавляет без твоего подтверждения.',
      example:'Например: «заказ от07.05.26 дедлайн 08.05.26». Дата заказа не попадёт в календарь.',
      missing:'Не нашёл новых сроков. Их можно добавить вручную.',
      found:'Найдено в заметке', today:'Сегодня', prev:'Предыдущий месяц', next:'Следующий месяц',
      deadline:'Срок', alarm:'Будильник', timer:'Таймер', addDeadline:'Добавить срок',
      addAlarm:'Будильник', addTimer:'Таймер', edit:'Изменить', remove:'Удалить', confirm:'Удалить эту запись из календаря?',
      done:'Готово', undo:'Вернуть', finished:'Выполнено', reopened:'Возвращено', expired:'Время вышло',
      close:'Закрыть', back:'Назад', save:'Сохранить', start:'Запустить', title:'Название', date:'Дата', time:'Время',
      minute:'Минуты', second:'Секунды', optional:'Можно оставить пустым', dayOnly:'Без времени',
      noItems:'На этот день ничего не запланировано.', emptyAll:'Пока нет записей.',
      notification:'Напомнить', without:'Без сигнала', defaultTime:'Если время не указано, сигнал в 09:00.',
      desktop:'На компьютере сигналы работают, пока FNS открыта. Даты и таймеры сохраняются.',
      android:'На Android уведомления работают в фоне, если разрешены. Система может доставить их с задержкой.',
      androidExact:'Точные сигналы разрешены. На принудительно остановленное приложение уведомления не приходят.',
      androidOff:'Системные уведомления недоступны. Проверь разрешение в настройках Android. В открытом FNS сигнал останется.',
      exactSettings:'Разрешить точные сигналы', exactUnavailable:'Не удалось открыть настройки точных сигналов.',
      nativeError:'Не удалось включить фоновое напоминание. Проверь уведомления и открой FNS снова.',
      badDate:'Выбери корректную дату и время: такого времени может не быть при переводе часов.',
      badDuration:'Укажи от 1 секунды до 7 дней.', past:'Для сигнала выбери время в будущем.',
      saturated:'Достигнут лимит календаря: 2 048 записей.', added:'Запись сохранена.',
      duplicate:'Этот срок уже есть в календаре.', openNote:'Открыть заметку', openBoard:'Открыть доску',
      source:'Из заметки', itemLabel:'Запись', pending:'Сохранение…', due:'Сработал сигнал',
      dismiss:'Убрать сообщение', choose:'Дополнить', error:'Не сохранено. Повтори попытку.', showDay:'К месяцу',
      before:'Просрочено', todayKey:'Сегодня', week:['Пн','Вт','Ср','Чт','Пт','Сб','Вс']
    },
    en:{
      calendar:'Calendar', note:'Deadlines', noteTitle:'Deadlines in this note', alerts:'All deadlines and alarms',
      local:'The helper looks for dates on this device. Nothing is added until you confirm.',
      example:'For example: “order on May 7, 2026, deadline May 8, 2026.” The order date is not added.',
      missing:'No new deadlines found. You can still add one manually.',
      found:'Found in this note', today:'Today', prev:'Previous month', next:'Next month',
      deadline:'Deadline', alarm:'Alarm', timer:'Timer', addDeadline:'Add deadline',
      addAlarm:'Alarm', addTimer:'Timer', edit:'Edit', remove:'Delete', confirm:'Remove this item from the calendar?',
      done:'Mark done', undo:'Reopen', finished:'Done', reopened:'Reopened', expired:'Time is up',
      close:'Close', back:'Back', save:'Save', start:'Start', title:'Title', date:'Date', time:'Time',
      minute:'Minutes', second:'Seconds', optional:'Optional', dayOnly:'No time set',
      noItems:'Nothing planned for this day.', emptyAll:'No items yet.',
      notification:'Remind me', without:'No alert', defaultTime:'Date-only deadlines alert at 09:00 if enabled.',
      desktop:'On desktop, alerts run while FNS is open. Dates and timers are saved.',
      android:'Android notifications work in the background if allowed. The system may deliver them late.',
      androidExact:'Exact alarms are allowed. A force-stopped app cannot deliver notifications.',
      androidOff:'System notifications are unavailable. Check Android settings. Alerts still work within FNS.',
      exactSettings:'Allow exact alarms', exactUnavailable:'Could not open exact alarm settings.',
      nativeError:'Could not set a background reminder. Check notifications and reopen FNS.',
      badDate:'Choose a valid date and time. Clock changes may skip some times.',
      badDuration:'Enter a duration between 1 second and 7 days.', past:'Choose a future time for this alert.',
      saturated:'The calendar already has 2,048 items.', added:'Saved.',
      duplicate:'This deadline is already on your calendar.', openNote:'Open note', openBoard:'Open board',
      source:'From note', itemLabel:'Item', pending:'Saving…', due:'Alert',
      dismiss:'Dismiss message', choose:'Review', error:'Not saved. Try again.', showDay:'Back to month',
      before:'Overdue', todayKey:'Today', week:['Mon','Tue','Wed','Thu','Fri','Sat','Sun']
    },
  };
  const uiLang = () => document.documentElement.lang === 'ru' || !document.documentElement.lang ? 'ru' : 'en';
  const t = key => copy[uiLang()][key] ?? key;
  const locale = () => document.documentElement.lang || 'ru';
  const tag = (name, cls, value) => {
    const node = document.createElement(name);
    if (cls) node.className = cls;
    if (value != null) node.textContent = value;
    return node;
  };
  const button = (text, fn, cls = 'planner-button') => {
    const node = tag('button', cls, text);
    node.type = 'button';
    node.addEventListener('click', fn);
    return node;
  };
  const dateFmt = (d, options) => new Intl.DateTimeFormat(locale(), options).format(d);
  const fullDate = key => dateFmt(core.readDateUtc(key), {timeZone:'UTC',day:'numeric',month:'long',year:'numeric'});
  const monthDate = (y, m) => new Date(y, m, 1, 12);
  const todayKey = () => dateKey(new Date());
  const nowStamp = () => Date.now();
  const viewButtons = [];
  let modal, heading, body, toastArea, noteButton, openFrom;
  let page = 'calendar', previousPage = 'calendar', selection, month, form, noteContext, suggestions = [];
  let status = '', nativeStatus = null, nativeSignature = null, nativeWork = null, nativeQueue = null, exactRequested = false;
  let durable = [], observed = new Set(), wakeTimer, badgeTimer, audio;
  const isReady = () => typeof started !== 'undefined' && started && !!db;
  const currentItems = () => isReady() && db.planner ? db.planner.items : [];
  const android = () => window.fnsWin?.platform === 'android' || !!window.FnsAndroid;
  const itemDuration = ms => {
    const n = Math.ceil(Math.max(0, ms) / 1000), h = Math.floor(n / 3600);
    const p = i => String(i).padStart(2, '0');
    return (h > 0 ? h + ':' : '') + p(Math.floor(n / 60) % 60) + ':' + p(n % 60);
  };
  const setDay = d => {
    selection = d;
    const local = readDate(d);
    month = monthDate(local.getFullYear(), local.getMonth());
  };
  const isOpen = () => modal?.hasAttribute('open');
  function setStatus(v) {
    status = v;
    const live = modal?.querySelector('#planner-announcement');
    if (live) live.textContent = v;
  }
  function nativeHint() {
    if (!android() && !nativeStatus?.available) return t('desktop');
    if (nativeStatus?.failed) return t('nativeError');
    return t(nativeStatus?.available === false ? 'androidOff' : nativeStatus?.exact === true ? 'androidExact' : 'android');
  }
  function updateNativeHint() {
    const el = modal?.querySelector('#planner-native-hint');
    if (el) el.textContent = nativeHint();
    const request = modal?.querySelector('#planner-exact-request');
    if (request) request.hidden = !(android() && nativeStatus?.available === true && nativeStatus.exact === false &&
      nativeStatus.canRequestExact !== false && typeof window.fnsWin.openExactAlarmSettings === 'function');
  }
  function resumeNative() {
    if (!android() || document.hidden || (!exactRequested && nativeStatus?.available !== false)) return;
    exactRequested = false;
    nativeSignature = null;
    afterSave(durable).catch(() => {});
  }
  function showToast(item) {
    if (!toastArea) return;
    const row = tag('div', 'planner-toast');
    row.setAttribute('role','status');
    const text = tag('div');
    text.append(withIcon(tag('strong','',t('due')),icon[item.kind]||'alarm'), tag('div', '', item.label));
    const hide = withIcon(button('', () => row.remove(), 'planner-icon'),'close');
    hide.setAttribute('aria-label', t('dismiss'));
    row.append(text, hide);
    toastArea.append(row);
    while (toastArea.childElementCount > 4) toastArea.firstElementChild.remove();
    setTimeout(() => row.remove(), 22000);
  }
  function prepareSound() {
    if (nativeStatus?.available) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!audio && Ctx) audio = new Ctx();
      if (audio?.state === 'suspended') audio.resume().catch(() => {});
    } catch { /* a visual alarm still works */ }
  }
  function playSound() {
    if (!audio || audio.state !== 'running' || nativeStatus?.available) return;
    const gain = audio.createGain(), osc = audio.createOscillator(), at = audio.currentTime;
    osc.type = 'sine';
    osc.frequency.setValueAtTime(660, at);
    osc.frequency.setValueAtTime(880, at + .18);
    gain.gain.setValueAtTime(0.001, at);
    gain.gain.exponentialRampToValueAtTime(.055, at + .025);
    gain.gain.exponentialRampToValueAtTime(.001, at + .38);
    osc.connect(gain); gain.connect(audio.destination);
    osc.start(at); osc.stop(at + .4);
    osc.onended = () => { osc.disconnect(); gain.disconnect(); };
  }
  function tick() {
    clearTimeout(wakeTimer);
    const now = nowStamp();
    let earliest = Infinity, notified = false;
    for (const alarm of durable) {
      if (alarm.dueAt > now) {
        earliest = Math.min(earliest, alarm.dueAt);
      } else if (!observed.has(alarm.id + '/' + alarm.dueAt)) {
        observed.add(alarm.id + '/' + alarm.dueAt);
        showToast(alarm);
        notified = true;
      }
    }
    if (notified) playSound();
    let visibleCountdown = false;
    if (isOpen()) {
      for (const node of modal.querySelectorAll('[data-timer-due]')) {
        const remaining = +node.dataset.timerDue - now;
        if (remaining > 0) visibleCountdown = true;
        node.textContent = remaining > 0 ? itemDuration(remaining) : t('expired');
      }
    }
    if (Number.isFinite(earliest) || visibleCountdown) {
      wakeTimer = setTimeout(tick, Math.min(Math.max(earliest - now, 10), visibleCountdown ? 1000 : 60000));
    }
  }
  function remindersForSave(workspace) {
    return (workspace?.planner?.items ?? []).filter(i => i.enabled && !i.done).map(({id,dueAt,kind,label}) => ({id,dueAt,kind,label}));
  }
  async function afterSave(saved, fromLoad = false) {
    if (!Array.isArray(saved)) return;
    durable = saved;
    // Marking an item done (or muting it) temporarily removes it from the
    // alarm list. Keep the delivery receipt until deletion or rescheduling,
    // otherwise reopening an expired item sends the same alert twice.
    const keys = new Set(saved.map(i => i.id + '/' + i.dueAt));
    for (const i of currentItems()) {
      const key = i.id + '/' + i.dueAt;
      keys.add(key);
      if (fromLoad && i.dueAt <= nowStamp()) observed.add(key);
    }
    observed = new Set([...observed].filter(k => keys.has(k)));
    tick();
    if (!window.fnsWin?.native || typeof window.fnsWin.syncReminders !== 'function') return;
    // Only the already-durable times and anonymous identifiers reach the OS.
    nativeQueue = durable.filter(i => i.dueAt > nowStamp()).map(({id,dueAt}) => ({id,dueAt}));
    if (nativeWork) return nativeWork;
    nativeWork = (async () => {
      while (nativeQueue) {
        const scheduled = nativeQueue;
        nativeQueue = null;
        const signature = JSON.stringify(scheduled);
        if (signature === nativeSignature) continue;
        try {
          nativeStatus = await window.fnsWin.syncReminders(scheduled);
          nativeSignature = signature;
        } catch {
          nativeStatus = {available:false, exact:false, failed:true};
        }
        updateNativeHint();
      }
    })();
    try { await nativeWork; } finally { nativeWork = null; }
  }
  function refresh() {
    if (!isReady()) return;
    refreshBadge();
    if (isOpen() && page !== 'form') render();
  }

  function noteMatches() {
    if (!focusNote || !state.id || !noteFocus.classList.contains('show')) return [];
    const text = (focusNote.text ?? '').slice(0, 32768);
    const existing = new Set(currentItems().filter(i => i.boardId === state.id && i.noteId === focusNote.id)
      .map(i => i.date + '/' + (i.time ?? '')));
    return core.deadlineDates(text).filter(i => !existing.has(i.date + '/' + (i.time ?? '')));
  }
  function refreshBadge() {
    if (noteButton) {
      suggestions = noteMatches();
      noteButton.textContent = t('note') + (suggestions.length ? ` · ${suggestions.length}` : '');
      noteButton.classList.toggle('has-dates', suggestions.length > 0);
      noteButton.title = t('noteTitle');
    }
    for (const b of viewButtons) if (b !== noteButton) b.textContent = t('calendar');
  }
  function queueBadge() {
    clearTimeout(badgeTimer);
    badgeTimer = setTimeout(refreshBadge, 190);
  }
  function open(which, trigger) {
    if (!isReady()) return;
    prepareSound();
    page = which;
    previousPage = 'calendar';
    status = '';
    form = null;
    setDay(todayKey());
    noteContext = which === 'note' && focusNote ? {boardId:state.id,noteId:focusNote.id} : null;
    if (which === 'note') refreshBadge();
    openFrom = trigger ?? document.activeElement;
    if (!isOpen()) {
      if (typeof modal.showModal === 'function') modal.showModal();
      else { modal.setAttribute('open', ''); document.body.classList.add('planner-fallback'); }
    }
    render();
    modal.querySelector('.planner-close')?.focus({preventScroll:true});
  }
  function close(restoreFocus = true) {
    if (!isOpen()) return;
    document.body.append(toastArea);
    if (typeof modal.close === 'function') modal.close();
    else { modal.removeAttribute('open'); document.body.classList.remove('planner-fallback'); }
    if (restoreFocus && openFrom?.isConnected) openFrom.focus({preventScroll:true});
    openFrom = null;
    form = null;
    status = '';
    tick();
  }
  function place(id, className, which, before) {
    const host = document.getElementById(id);
    if (!host) return null;
    const b = button('', e => open(which, e.currentTarget), className);
    b.id = 'planner-launch-' + id;withIcon(b,which==='note'?'pin':'calendar');
    b.setAttribute('aria-haspopup','dialog');
    const sentinel = before ? host.querySelector(before) : null;
    if (sentinel) sentinel.before(b);
    else host.append(b);
    viewButtons.push(b);
    return b;
  }
  function boot() {
    if (!isReady() || modal) return;
    place('hubBtns', 'btn blue planner-launch', 'calendar', '#themeBtnHub');
    place('toolbar', 'btn blue planner-launch', 'calendar', '#themeBtn');
    noteButton = place('nfTop', 'planner-note-launch', 'note', '#nfStats');
    modal = tag('dialog', 'planner-modal');
    modal.id = 'fnsPlannerDialog';
    modal.setAttribute('aria-labelledby','planner-heading');
    modal.setAttribute('aria-modal','true');
    modal.addEventListener('cancel', e => { e.preventDefault(); close(); });
    document.addEventListener('keydown', e => {
      if (!isOpen() || window.fnsDaily?.isOpen()) return;
      if (e.key === 'Escape') {
        e.preventDefault(); e.stopImmediatePropagation();
        if (page === 'form') returnToPrevious(); else close();
      } else if (e.key === 'Tab') {
        const controls = [...modal.querySelectorAll('button:not(:disabled),input:not(:disabled),select:not(:disabled)')]
          .filter(x => x.getClientRects().length);
        if (!controls.length) return;
        const [first, last] = [controls[0], controls.at(-1)];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    }, true);
    toastArea = tag('div','planner-toasts');
    toastArea.setAttribute('aria-live','polite');
    document.body.append(modal, toastArea);
    nfEditor.addEventListener('input', queueBadge);
    new MutationObserver(queueBadge).observe(noteFocus,{attributes:true,attributeFilter:['class']});
    new MutationObserver(refresh).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) {
        tick();
        resumeNative();
      }
    });
    window.addEventListener('focus',resumeNative);
    window.fnsWin?.onWindowFocus?.(resumeNative);
    refreshBadge();
    afterSave(remindersForSave(db), true).catch(() => {});
  }

  function jumpTo(item) {
    const b = db.boards.find(x => x.id === item.boardId);
    if (!b) return;
    const n = b.notes.find(x => x.id === item.noteId);
    close(false);
    if (state.id === b.id && n && focusNote?.id === n.id) return;
    if (focusNote) closeNoteFocus(true);
    if (state.id !== b.id) enterBoard(b);
    if (n) openNoteFocus(n, true);
  }
  function switchPage(which, focus = true) {
    page = which;
    status = '';
    render();
    if (focus) modal.querySelector('.planner-close')?.focus({preventScroll:true});
  }
  function returnToPrevious() {
    const target = previousPage;
    form = null;
    switchPage(target);
  }
  function launchForm(kind, candidate, item) {
    previousPage = page;
    const local = new Date();
    local.setMinutes(local.getMinutes() + 10, 0, 0);
    let origins = null, label = '';
    if (noteContext && page === 'note' && state.id === noteContext.boardId && focusNote?.id === noteContext.noteId) {
      origins = noteContext;
      label = labelText((focusNote.text || '').slice(0, 512).split(/\r?\n/u).find(x => x.trim())) || t('source');
    } else if (state.id && !document.body.classList.contains('inhub')) origins = {boardId:state.id,noteId:null};
    form = {kind, item, candidate, origins, label:item?.label ?? label, date:item?.date ?? candidate?.date ??
      (kind === 'alarm' && selection === todayKey() ? dateKey(local) : selection),
      time:item?.time ?? candidate?.time ?? (kind === 'alarm' ? (selection === todayKey() ? timeKey(local) : '09:00') : ''),
      enabled:item?.enabled ?? (kind !== 'deadline')};
    switchPage('form', false);
    if (window.matchMedia('(pointer: fine)').matches) {
      modal.querySelector('#planner-title-input')?.focus({preventScroll:true});
    } else {
      modal.querySelector('.planner-close')?.focus({preventScroll:true});
    }
  }
  function updateWorkspace(change) {
    if (!isReady() || closing) return;
    db.planner = {items: change(currentItems())};
    persistDb();
    return flushDb();
  }
  function rowFor(item) {
    const row = tag('li','planner-item');
    row.dataset.plannerId = item.id;
    row.classList.toggle('is-done', item.done);
    const type = withIcon(tag('span','planner-kind',t(item.kind)),icon[item.kind]);
    type.dataset.kind = item.kind;
    const top = tag('div','planner-item-top');
    const name = tag('strong','planner-item-name',item.label);
    top.append(name,type);
    const meta = tag('div','planner-meta');
    meta.append(tag('span','',fullDate(item.date) + (item.time ? ' · ' + item.time : '')));
    if (item.done) meta.append(tag('span','planner-tag',t('finished')));
    else if (item.kind === 'timer') {
      const text = tag('span','planner-tag planner-countdown');
      text.dataset.timerDue = item.dueAt;
      text.textContent = item.dueAt > nowStamp() ? itemDuration(item.dueAt - nowStamp()) : t('expired');
      meta.append(text);
    } else if (item.enabled && item.dueAt > nowStamp()) meta.append(withIcon(tag('span','planner-tag',t('notification')),'reminder'));
    else if (item.enabled && item.dueAt <= nowStamp()) meta.append(tag('span','planner-tag',t('before')));
    const actions = tag('div','planner-actions');
    const setDone = button(item.done ? t('undo') : t('done'), async () => {
      setDone.disabled = true;
      try {
        await updateWorkspace(items => items.map(i => i.id === item.id ? {...i,done:!i.done} : i));
        refresh();
        setStatus(t(item.done ? 'reopened' : 'finished'));
      } catch (e) { setDone.disabled = false; setStatus(t('error')); showStorageError(e); }
    }, 'planner-button subtle');
    const edit = button(t('edit'), () => launchForm(item.kind, null, item), 'planner-button subtle');
    const remove = button(t('remove'), async () => {
      if (!window.confirm(t('confirm'))) return;
      remove.disabled = true;
      try {
        await updateWorkspace(items => items.filter(i => i.id !== item.id));
        refresh();
      } catch (e) { remove.disabled = false; setStatus(t('error')); showStorageError(e); }
    }, 'planner-button danger');
    actions.append(setDone,edit,remove);
    const b = db.boards.find(x => x.id === item.boardId);
    if (b && page !== 'note') {
      const n = b.notes.some(x => x.id === item.noteId);
      actions.prepend(withIcon(button(t(n ? 'openNote' : 'openBoard'), () => jumpTo(item), 'planner-button subtle'),'launch'));
    }
    row.append(top,meta,actions);
    return row;
  }
  function list(target, items, empty) {
    if (!items.length) { target.append(tag('p','planner-muted',t(empty))); return; }
    const ul = tag('ul','planner-list');
    const ordered = [...items].sort((a,b) => Number(a.done) - Number(b.done) || a.dueAt - b.dueAt || a.id.localeCompare(b.id));
    // Render optional long lists in manageable chunks, not thousands of buttons.
    let offset = 0;
    const more = withIcon(button(uiLang() === 'ru' ? 'Показать ещё' : 'Show more', () => append(), 'planner-button subtle'),'plus');
    function append() {
      for (const item of ordered.slice(offset, offset + 40)) ul.append(rowFor(item));
      offset += 40;
      more.hidden = offset >= ordered.length;
      tick();
    }
    target.append(ul,more);
    append();
  }
  function renderCalendar() {
    const main = tag('div','planner-columns');
    const cal = tag('section','planner-month');
    const side = tag('section','planner-agenda');
    const controls = tag('div','planner-month-controls');
    const move = diff => {
      const d = monthDate(month.getFullYear(), month.getMonth() + diff);
      if (d.getFullYear() < MIN_YEAR || d.getFullYear() > MAX_YEAR) return;
      setDay(dateKey(d));
      render();
      modal.querySelector(diff < 0 ? '#planner-prev' : '#planner-next')?.focus();
    };
    const prev = withIcon(button('', () => move(-1), 'planner-icon'),'left'), next = withIcon(button('', () => move(1), 'planner-icon'),'right');
    prev.id = 'planner-prev'; next.id = 'planner-next';
    prev.title = t('prev'); next.title = t('next');
    prev.setAttribute('aria-label',t('prev')); next.setAttribute('aria-label',t('next'));
    prev.disabled = month.getFullYear() === MIN_YEAR && month.getMonth() === 0;
    next.disabled = month.getFullYear() === MAX_YEAR && month.getMonth() === 11;
    controls.append(prev,tag('h3','planner-month-name',dateFmt(month,{month:'long',year:'numeric'})),next);
    const grid = tag('div','planner-grid');
    for (const weekday of t('week')) grid.append(tag('span','planner-weekday',weekday));
    const all = currentItems(), today = todayKey(), days = new Map();
    for (const i of all) {
      const day = days.get(i.date) || {deadline:0,alarm:0,timer:0,done:0};
      ++day[i.done ? 'done' : i.kind];
      days.set(i.date, day);
    }
    const base = (month.getDay() + 6) % 7;
    for (let j = 0; j < 42; ++j) {
      const d = new Date(month.getFullYear(), month.getMonth(), 1 + j - base, 12), k = dateKey(d);
      const b = button(String(d.getDate()), () => {
        setDay(k);
        render();
        modal.querySelector(`[data-planner-day="${k}"]`)?.focus({preventScroll:true});
      },'planner-day');
      b.disabled = !readDate(k);
      b.dataset.plannerDay = k;
      b.setAttribute('aria-pressed',String(k === selection));
      b.classList.toggle('planner-other-month',d.getMonth() !== month.getMonth());
      if (k === today) b.setAttribute('aria-current','date');
      const day = days.get(k);
      const total = day ? day.deadline + day.alarm + day.timer + day.done : 0;
      b.classList.toggle('has-events', total > 0);
      b.setAttribute('aria-label',dateFmt(d,{dateStyle:'full'}) + (total ? ` · ${total}` : ''));
      if (total) {
        const dots = tag('span','planner-dots');
        dots.setAttribute('aria-hidden','true');
        for (const [kind,count] of Object.entries(day)) if (count) {
          const dot = tag('i');
          dot.dataset.kind = kind;
          dots.append(dot);
        }
        b.append(dots);
      }
      grid.append(b);
    }
    cal.append(controls,grid);
    side.append(tag('h3','planner-day-name',fullDate(selection)));
    const actions = tag('div','planner-actions planner-primary-actions');
    actions.append(withIcon(button(t('addDeadline'), () => launchForm('deadline'), 'planner-button primary'),'plus'),
      withIcon(button(t('addAlarm'), () => launchForm('alarm')),'alarm'),
      withIcon(button(t('addTimer'), () => launchForm('timer')),'timer'));
    window.fnsDaily?.addCalendarCard(selection,side);
    side.append(actions);
    list(side,all.filter(i => i.date === selection),'noItems');
    main.append(cal,side);
    body.append(main);
  }
  function renderNote() {
    const intro = tag('p','planner-muted',t('local'));
    body.append(intro);
    if (!suggestions.length) body.append(tag('p','planner-muted',t('missing')),tag('p','planner-example',t('example')));
    else {
      body.append(tag('h3','',t('found')));
      const result = tag('ul','planner-list');
      for (const s of suggestions) {
        const row = tag('li','planner-item');
        row.append(tag('strong','planner-item-name',fullDate(s.date) + (s.time ? ' · ' + s.time : '')),
          tag('div','planner-example','«' + s.source + '»'),
          button(t('choose'), () => launchForm('deadline',s), 'planner-button primary'));
        result.append(row);
      }
      body.append(result);
    }
    const ctx = noteContext;
    if (ctx) {
      list(body,currentItems().filter(x => x.boardId === ctx.boardId && x.noteId === ctx.noteId),'emptyAll');
    }
    body.append(withIcon(button(t('addDeadline'), () => launchForm('deadline'), 'planner-button subtle'),'plus'));
  }
  function field(name, id, type, value) {
    const label = tag('label','planner-field');
    const input = tag('input','planner-input');
    input.id = id;
    input.name = id;
    input.type = type;
    input.value = value;
    label.append(tag('span','',name),input);
    return {label,input};
  }
  function renderForm() {
    const box = tag('form','planner-form');
    const {item,kind,candidate} = form;
    if (candidate) box.append(tag('p','planner-example','«' + candidate.source + '»'));
    const title = field(t('title'),'planner-title-input','text',form.label);
    title.input.maxLength = 120;
    title.input.placeholder = t(kind);
    box.append(title.label);
    const pair = tag('div','planner-field-pair');
    const date = field(t('date'),'planner-date-input','date',form.date);
    date.input.min = MIN_YEAR + '-01-01';
    date.input.max = MAX_YEAR + '-12-31';
    const time = field(t('time') + (kind === 'deadline' ? ' · ' + t('optional') : ''),'planner-time-input','time',form.time);
    // Editing a running timer is not a request to restart it. Show the
    // current remaining time, but keep the precise deadline until changed.
    const left = kind === 'timer' && item && !item.done ? Math.ceil((item.dueAt - nowStamp()) / 1000) : 0;
    const remaining = left > 0 && left <= 604800 ? left : null;
    const initial = remaining ?? 300;
    const mins = field(t('minute'),'planner-minutes-input','number',String(Math.floor(initial / 60)));
    const secs = field(t('second'),'planner-seconds-input','number',String(initial % 60));
    const keepDue = () => remaining !== null && Number(mins.input.value) * 60 + Number(secs.input.value) === remaining;
    mins.input.inputMode = secs.input.inputMode = 'numeric';
    mins.input.min = secs.input.min = '0';
    mins.input.max = '10080'; secs.input.max = '59';
    mins.input.step = secs.input.step = '1';
    date.input.required = true;
    time.input.required = kind === 'alarm';
    pair.append(...(kind === 'timer' ? [mins.label,secs.label] : [date.label,time.label]));
    box.append(pair);
    const enabled = tag('input');
    enabled.id = 'planner-remind-input';
    enabled.type = 'checkbox';
    enabled.checked = form.enabled;
    const enabledLabel = tag('label','planner-check');
    enabledLabel.append(enabled,tag('span','',t('notification')));
    box.append(enabledLabel);
    if (kind === 'deadline') box.append(tag('p','planner-muted',t('defaultTime')));
    const actions = tag('div','planner-actions');
    const submit = tag('button','planner-button primary',t('save'));
    if (kind === 'timer') {
      const updateLabel = () => { submit.textContent = t(keepDue() ? 'save' : 'start'); };
      mins.input.addEventListener('input',updateLabel);
      secs.input.addEventListener('input',updateLabel);
      updateLabel();
    }
    submit.type = 'submit';
    actions.append(submit,button(t('back'),returnToPrevious,'planner-button subtle'));
    box.append(actions);
    box.addEventListener('submit',async e => {
      e.preventDefault();
      if (submit.disabled || !form) return;
      const editing = form, old = editing.item;
      let key = date.input.value, timeValue = time.input.value || null;
      let when = dueAt(key,timeValue);
      if (kind === 'timer') {
        const m = Number(mins.input.value), s = Number(secs.input.value), seconds = m * 60 + s;
        if (!Number.isInteger(m) || !Number.isInteger(s) || m < 0 || s < 0 || s > 59 || seconds < 1 || seconds > 604800) {
          setStatus(t('badDuration')); return;
        }
        if (keepDue()) {
          when = old.dueAt;
          key = old.date; timeValue = old.time;
        } else {
          when = nowStamp() + seconds * 1000;
          key = dateKey(new Date(when)); timeValue = timeKey(new Date(when));
        }
      } else if (!Number.isFinite(when) || (kind === 'alarm' && !timeValue)) {
        setStatus(t('badDate')); return;
      }
      const alert = enabled.checked;
      const unchangedPast = old && old.dueAt === when && old.enabled;
      if (alert && when <= nowStamp() && !unchangedPast) { setStatus(t('past')); return; }
      // A failed disk write leaves a retryable draft in db.planner. It
      // already occupies a slot, so don't count that same entry twice.
      let id = old?.id ?? editing.id;
      if (currentItems().length >= MAX_ITEMS && !currentItems().some(i => i.id === id)) {
        setStatus(t('saturated')); return;
      }
      const origins = old ?? editing.origins;
      const titleText = labelText(title.input.value) || t(kind);
      if (!old && kind === 'deadline' && origins?.noteId && currentItems().some(i => i.id !== id && i.boardId === origins.boardId &&
          i.noteId === origins.noteId && i.kind === kind && i.date === key && i.time === timeValue)) {
        setStatus(t('duplicate')); return;
      }
      if (!id) {
        do {
          const bytes = crypto.getRandomValues(new Uint8Array(12));
          id = 'p-' + Array.from(bytes,b => b.toString(16).padStart(2,'0')).join('');
        } while (currentItems().some(i => i.id === id));
        editing.id = id;
      }
      const entry = {id,kind,date:key,time:timeValue,dueAt:when,label:titleText,enabled:alert,
        boardId:origins?.boardId ?? null,noteId:origins?.noteId ?? null,done:kind === 'timer' ? false : old?.done ?? false};
      submit.disabled = true;
      if (alert) prepareSound();
      setStatus(t('pending'));
      try {
        await updateWorkspace(items => [...items.filter(i => i.id !== id),entry]);
        if (form !== editing || !isOpen()) return;
        form = null;
        setDay(key);
        if (previousPage === 'note') refreshBadge();
        switchPage(previousPage);
        setStatus(t('added'));
      } catch (err) {
        if (form === editing && isOpen()) {
          submit.disabled = false;
          setStatus(t('error'));
        }
        showStorageError(err);
      }
    });
    body.append(box);
  }
  function render() {
    if (!isOpen()) return;
    modal.replaceChildren();
    const top = tag('header','planner-top');
    const identity = tag('div','planner-heading-wrap');
    identity.append(tag('span','planner-kicker','FNS · ' + t('calendar')));
    const title = page === 'form' ? t(form.item ? 'edit' : form.kind) :
      page === 'note' ? t('noteTitle') : page === 'alerts' ? t('alerts') : t('calendar');
    heading = tag('h2','',title);
    heading.id = 'planner-heading';
    identity.append(heading);
    const closeButton = withIcon(button('', () => close(), 'planner-icon planner-close'),'close');
    closeButton.setAttribute('aria-label',t('close'));
    top.append(identity,closeButton);
    body = tag('div','planner-content');
    modal.append(top,body);
    if (page !== 'form') {
      const tabs = tag('nav','planner-tabs');
      const monthBtn = withIcon(button(t('calendar'), () => switchPage('calendar')),'calendar');
      const alarmsBtn = withIcon(button(t('alerts'), () => switchPage('alerts')),'alarm');
      if (page === 'calendar') {
        monthBtn.setAttribute('aria-current','page');
        tabs.append(button(t('today'), () => {setDay(todayKey());render(); modal.querySelector('[aria-current="date"]')?.focus();}));
      }
      if (page === 'alerts') alarmsBtn.setAttribute('aria-current','page');
      tabs.prepend(monthBtn,alarmsBtn);
      body.append(tabs);
    }
    if (page === 'calendar') renderCalendar();
    else if (page === 'note') renderNote();
    else if (page === 'form') renderForm();
    else {
      const actions = tag('div','planner-actions planner-primary-actions');
      actions.append(withIcon(button(t('addDeadline'), () => launchForm('deadline'), 'planner-button primary'),'plus'),
        withIcon(button(t('addAlarm'), () => launchForm('alarm')),'alarm'),
        withIcon(button(t('addTimer'), () => launchForm('timer')),'timer'));
      body.append(actions);
      list(body,currentItems(),'emptyAll');
    }
    const foot = tag('footer','planner-footer');
    const hint = tag('p','planner-muted',nativeHint());
    hint.id = 'planner-native-hint';
    const announcement = tag('div','planner-announcement',status);
    announcement.id = 'planner-announcement';
    announcement.setAttribute('aria-live','polite');
    const exact = button(t('exactSettings'), async () => {
      exactRequested = true;
      try {
        const result = await window.fnsWin.openExactAlarmSettings();
        if (result === false || result?.opened === false) { exactRequested = false; setStatus(t('exactUnavailable')); }
      } catch {
        exactRequested = false;
        setStatus(t('exactUnavailable'));
      }
    },'planner-button subtle');
    exact.id = 'planner-exact-request';
    exact.hidden = true;
    foot.append(hint,exact,announcement);
    modal.append(foot,toastArea);
    updateNativeHint();
    tick();
  }
  window.fnsWin?.onBack?.(() => {
    if (!isOpen()) return false;
    if (page === 'form') returnToPrevious(); else close();
    return true;
  });
  Object.defineProperty(window,'fnsPlanner',{value:Object.freeze({
    clean:core.clean,refresh,boot,afterSave,remindersForSave,isOpen,jumpTo,
    openCalendar:trigger=>open('calendar',trigger)
  })});
})();

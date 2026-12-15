/* Translate the original single-board .fns.json plus complete workspaces.
   A desktop import is normalized in Rust before any imported content is used.
   Never replace the live database with an outdated response. */
function freshId(prefix) {
  const values = crypto.getRandomValues(new Uint32Array(3));
  return prefix + Array.from(values, k => k.toString(36)).join('_');
}

function hubPlacement(boards) {
  // Always choose the first free cell in the current viewport. A manually
  // moved card may straddle two cells; block both, including the gutter.
  const left = Math.round(hubScroll.scrollLeft + 40);
  const top = Math.round(hubScroll.scrollTop + 30);
  const columns = Math.max(1, Math.floor((hubScroll.clientWidth - 40) / 280));
  const blocked = new Set();
  const heights = new Map(Array.from(hubCards.querySelectorAll('.bcard'), el => [el.dataset.id, el.offsetHeight]));
  for (const b of boards) {
    if (b.x == null || b.y == null) continue;
    const h = Math.max(176, heights.get(String(b.id)) || 176);
    const x0 = Math.max(0, Math.ceil((b.x - left - 268) / 280));
    const x1 = Math.min(columns - 1, Math.floor((b.x - left + 268) / 280));
    const y0 = Math.max(0, Math.ceil((b.y - top - 192) / 210));
    const y1 = Math.floor((b.y - top + h + 18) / 210);
    for (let y = y0; y <= y1; ++y) {
      for (let x = x0; x <= x1; ++x) blocked.add(y * columns + x);
    }
  }
  let cursor = 0;
  return () => {
    while (blocked.has(cursor)) ++cursor;
    const slot = cursor++;
    return {x: left + (slot % columns) * 280, y: top + Math.floor(slot / columns) * 210};
  };
}

const WORKSPACE_FORMAT = 'fns-workspace';
const WORKSPACE_VERSION = 1;

function transferVersion(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid board');
  if (!Object.hasOwn(value, 'format') && !Object.hasOwn(value, 'version')) return false;
  if (value.app !== 'FNS' || value.format !== WORKSPACE_FORMAT || value.version !== WORKSPACE_VERSION
      || !Array.isArray(value.boards) || Object.hasOwn(value,'board') || Object.hasOwn(value,'notes')) {
    throw new Error(transferLabel('version'));
  }
  return true;
}

function workspaceHasData(value) {
  return !!(value.boards.length || value.planner?.items?.length);
}

function browserBoards(raw, full) {
  // This fallback is for a browser preview of the source. It never writes
  // desktop files or broadens the native IPC boundary.
  if (!raw || typeof raw !== 'object') throw new Error('Invalid board');
  if (Array.isArray(raw.boards)) {
    const source = window.fnsClean.db(raw);
    const idMap = new Map();
    for (const b of source.boards) {
      const id = freshId('b');
      idMap.set(b.id, id);
      b.id = id;
    }
    source.boardLinks = source.boardLinks.map(([a, b]) => [idMap.get(a), idMap.get(b)]);
    source.planner = {items: full ? (source.planner?.items ?? []).map(item => {
      const boardId = idMap.get(item.boardId) ?? null;
      return {...item, id: freshId('p'), boardId, noteId: boardId ? item.noteId : null, enabled: false};
    }) : []};
    return source;
  }
  return {boards: [{...window.fnsClean.board(raw.board ?? raw), id: freshId('b')}], boardLinks: []};
}

function retainLayout(existing, added) {
  // Rust translates a group into view while preserving relative positions.
  // Keep the layout if no new card overlaps a previously placed card.
  if (added.length < 2) return false;
  const grid = new Map();
  function insert(card, check) {
    const {x, y} = card;
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0) return false;
    const gx = Math.floor(x/270), gy = Math.floor(y/192);
    if (check) {
      for (let i=gx-1; i<=gx+1; i++) for (let j=gy-1; j<=gy+1; j++) {
        const bucket = grid.get(i+':'+j);
        if (bucket?.some(b=>Math.abs(b.x-x)<268 && Math.abs(b.y-y)<192)) return false;
      }
    }
    const key = gx + ':' + gy;
    if (!grid.has(key)) grid.set(key, []);
    grid.get(key).push(card);
    return true;
  }
  for (const card of existing) insert(card, false);
  return added.every(card=>insert(card,true));
}

async function importBoards(file) {
  if (file.size > FNS_MAX_BYTES) throw new RangeError(issueLabel('large'));
  const incoming = JSON.parse((await file.text()).replace(/^\uFEFF/, ''));
  const full = transferVersion(incoming);
  const initiallyEmpty = !workspaceHasData(db);
  let incomingDb;
  if (FNS_NATIVE) {
    const currentCount = db.boards.length, linkCount = db.boardLinks.length;
    const plannerCount = db.planner?.items?.length ?? 0;
    const result = await window.fnsWin.import({
      current: db, incoming, name: T('imported'), ...hubPlacement(db.boards)()
    });
    incomingDb = window.fnsClean.db({
      boards: result.boards.slice(currentCount),
      boardLinks: result.boardLinks.slice(linkCount),
      planner: {items: (result.planner?.items ?? []).slice(plannerCount)},
      settings: full && initiallyEmpty ? result.settings : {},
      theme: full && initiallyEmpty ? result.theme : {}
    });
  } else {
    incomingDb = browserBoards(incoming, full);
  }
  if (!full && !incomingDb.boards.length) throw new Error('Empty import');
  const restore = full && initiallyEmpty && !workspaceHasData(db);
  const used = new Set(db.boards.map(b => b.id)), place = hubPlacement(db.boards);
  if (db.boards.length + incomingDb.boards.length > 4096) throw new Error('Board limit');
  const preserve = restore ? incomingDb.boards.every(b => Number.isFinite(b.x) && Number.isFinite(b.y))
    : retainLayout(db.boards, incomingDb.boards);
  for (const b of incomingDb.boards) {
    if (used.has(b.id)) throw new Error('Conflicting board ID');
    used.add(b.id);
    b.name = b.name.trim() || T('imported');
    b.created ||= Date.now();
    b.updated ||= b.created;
    if (!preserve) Object.assign(b, place());
  }
  const retainedItems = db.planner?.items ?? [];
  const reminderIds = new Set(retainedItems.map(r => r.id));
  const addedItems = (incomingDb.planner?.items ?? []).map(item => {
    if (reminderIds.has(item.id)) throw new Error('Conflicting reminder ID');
    reminderIds.add(item.id);
    return {...item, enabled:false};
  });
  const combined = {...db, boards: db.boards.concat(incomingDb.boards),
    boardLinks: db.boardLinks.concat(incomingDb.boardLinks),
    planner: {items: retainedItems.concat(addedItems)}};
  if (restore) {
    combined.settings = incomingDb.settings;
    combined.theme = incomingDb.theme;
  }
  if (combined.boards.reduce((sum,b)=>sum+b.notes.length,0)>50000 || combined.boardLinks.length>100000
      || combined.planner.items.length > 2048) throw new Error('Workspace limit');
  if (new Blob([JSON.stringify(combined)]).size > FNS_MAX_BYTES) throw new RangeError(issueLabel('large'));

  // Apply on the live object, not the pre-await result. Board/editor references
  // are still valid, and contemporaneous edits/deletions cannot be undone.
  Object.assign(db, combined);
  if (restore) {
    transToggle.checked = transEnabled();
    trainToggle.checked = db.settings.askTrain !== false;
    applyTheme(); syncSwatches(); applyThread(); applyAppearance(); applyLang();
    if (db.settings.lang) langPick.classList.remove('show');
    window.fnsFont?.refresh();
  }
  persistDb();
  const first = incomingDb.boards[0];
  if (first && hub.style.display !== 'none') {
    renderHub();
    if (first.y + 176 > hubScroll.scrollTop + hubScroll.clientHeight) hubScroll.scrollTop = Math.max(0, first.y - 30);
    if (first.x + 270 > hubScroll.scrollLeft + hubScroll.clientWidth) hubScroll.scrollLeft = Math.max(0, first.x - 24);
  }
  window.fnsPlanner?.refresh();
  try {
    await flushDb();
    transferStatus(transferLabel(full ? 'workspaceDone' : 'boardDone'));
  } catch (e) {
    showStorageError(e);
    transferStatus(issueLabel('write'));
  }
}

async function exportBoard() {
  snapshotEditor();
  save();
  const content = {app: 'FNS', board: {name: state.name, notes: state.notes, links: state.links}};
  if (FNS_NATIVE) return window.fnsWin.export(state.name, content);
  const blob = new Blob([JSON.stringify(content, null, 1)], {type: 'application/json'});
  const el = document.createElement('a');
  el.href = URL.createObjectURL(blob);
  const safe = (state.name || 'board').replace(/[\\/:*?"<>|]/g, '').trim() || 'board';
  el.download = safe + '.fns.json';
  el.click();
  setTimeout(() => URL.revokeObjectURL(el.href), 3000);
}

function makeWorkspace() {
  snapshotEditor();
  save();
  return {app:'FNS', format:WORKSPACE_FORMAT, version:WORKSPACE_VERSION,
    boards: db.boards, boardLinks: db.boardLinks, settings: db.settings ?? {},
    theme: db.theme ?? {}, planner: db.planner ?? {items:[]}};
}

async function exportWorkspace() {
  const content = makeWorkspace();
  // UTF-8 bytes, not JS characters. The same cap is enforced by every host.
  const blob = new Blob([JSON.stringify(content)], {type:'application/json'});
  if (blob.size > FNS_MAX_BYTES) throw new RangeError(issueLabel('large'));
  const now = new Date();
  const day = [now.getFullYear(), now.getMonth()+1, now.getDate()].map(n => String(n).padStart(2,'0')).join('-');
  const name = 'FNS-' + day;
  if (FNS_NATIVE) return window.fnsWin.export(name, content);
  const url = URL.createObjectURL(blob), el = document.createElement('a');
  el.href = url;
  el.download = name + '.fns-backup.json';
  el.click();
  setTimeout(() => URL.revokeObjectURL(url), 3000);
}

const TRANSFER_COPY = {
  title: ['Перенос данных','Перанос даных','Transfer data','Daten übertragen','Transférer les données','转移数据','डेटा स्थानांतरण','データ移行'],
  save: ['Сохранить всё в файл','Захаваць усё ў файл','Export full backup','Vollständige Sicherung','Exporter la sauvegarde complète','导出完整备份','पूरा बैकअप निर्यात करें','完全バックアップを保存'],
  load: ['Импорт из файла','Імпарт з файла','Import from file','Aus Datei importieren','Importer un fichier','从文件导入','फ़ाइल से आयात','ファイルを読み込む'],
  advice: ['Импорт добавляет копии, не заменяя доски. Напоминания нужно включить отдельно.',
    'Імпарт дадае копіі. Напаміны трэба ўключыць асобна.',
    'Import adds copies. Turn on imported reminders separately.',
    'Der Import fügt Kopien hinzu. Importierte Erinnerungen separat einschalten.',
    'L’import ajoute des copies. Les rappels importés restent désactivés.',
    '导入会添加副本。导入的提醒默认关闭。',
    'आयात प्रतियाँ जोड़ता है। आयातित अनुस्मारक अलग से चालू करें।',
    'コピーとして追加します。読み込んだ通知は個別に有効化してください。'],
  version: ['Эта версия файла FNS не поддерживается.','Гэта версія файла FNS не падтрымліваецца.',
    'This FNS backup version is not supported.','Diese FNS-Sicherungsversion wird nicht unterstützt.',
    'Cette version de sauvegarde FNS n’est pas prise en charge.','不支持此 FNS 备份版本。',
    'इस FNS बैकअप संस्करण का समर्थन नहीं है।','この FNS バックアップ形式は未対応です。'],
  workspaceDone: ['Копия добавлена. Напоминания из файла выключены.','Копія дададзеная. Напаміны выключаныя.',
    'Workspace imported. Copied reminders are off.','Arbeitsbereich importiert. Kopierte Erinnerungen sind aus.',
    'Espace importé. Les rappels importés sont désactivés.','已导入工作区。导入的提醒已关闭。',
    'कार्यक्षेत्र आयात हुआ। कॉपी किए गए अनुस्मारक बंद हैं।','作業領域を読み込みました。通知は無効です。'],
  boardDone: ['Доска добавлена.','Дошка дададзеная.','Board imported.','Board importiert.','Tableau importé.','看板已导入。',
    'बोर्ड आयात हुआ।','ボードを読み込みました。'],
  saved: ['Копия сохранена.','Копія захаваная.','Backup saved.','Sicherung gespeichert.','Sauvegarde enregistrée.','备份已保存。',
    'बैकअप सहेजा गया।','バックアップを保存しました。']
};
function transferLabel(key) { return TRANSFER_COPY[key][LANGS.indexOf(lang())] ?? TRANSFER_COPY[key][2]; }

function transferStatus(text) {
  const status = document.getElementById('workspaceTransferStatus');
  if (status) { status.textContent = text; status.hidden = !text; }
}

let importingTransfer = false;
function openTransferFile() {
  if (!importingTransfer) importFile.click();
}

function mountTransferControls() {
  const fragment = document.createDocumentFragment(), sep = document.createElement('div'),
    title = document.createElement('div'), exportBtn = document.createElement('button'),
    importBtn = document.createElement('button'), help = document.createElement('small'),
    status = document.createElement('small');
  sep.className = 'tp-sep';
  title.className = 'tp-sec';
  exportBtn.className = importBtn.className = 'btn blue';
  exportBtn.type = importBtn.type = 'button';
  exportBtn.id = 'workspaceExport';
  importBtn.id = 'workspaceImport';
  status.id = 'workspaceTransferStatus';
  status.setAttribute('role','status');
  status.hidden = true;
  function localize() {
    title.textContent = transferLabel('title');
    exportBtn.textContent = transferLabel('save');
    importBtn.textContent = transferLabel('load');
    help.textContent = transferLabel('advice');
  }
  localize();
  new MutationObserver(localize).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
  exportBtn.addEventListener('click', () => {
    if (!started || !db) return;
    exportBtn.disabled = true;
    transferStatus('');
    progress(exportWorkspace()).then(result => {
      if (result === true) transferStatus(transferLabel('saved'));
    }).catch(err => {
      const msg = err instanceof RangeError ? err.message : issueLabel('exporting') + ' ' + err.message;
      transferStatus(msg);
    }).finally(() => { exportBtn.disabled = false; });
  });
  importBtn.addEventListener('click', openTransferFile);
  fragment.append(sep,title,exportBtn,importBtn,help,status);
  themePanel.append(fragment);
}
mountTransferControls();

document.getElementById('shareBtn').addEventListener('click', e => {
  const btn = e.currentTarget;
  btn.disabled = true;
  progress(exportBoard()).catch(err => alert(issueLabel('exporting') + '\n' + err.message))
    .finally(() => { btn.disabled = false; });
});
document.getElementById('importBtn').addEventListener('click', openTransferFile);
importFile.addEventListener('change', () => {
  const file = importFile.files[0];
  importFile.value = '';
  if (!file || importingTransfer || !started || !db) return;
  importingTransfer = true;
  transferStatus('');
  progress(importBoards(file)).catch(err => {
    const detail = typeof err?.message === 'string' ? err.message.slice(0,220) : '';
    alert(err instanceof RangeError ? detail : T('importErr') + (detail ? '\n' + detail : ''));
  }).finally(() => { importingTransfer = false; });
});

/* One durable transaction at a time. Never use browser storage when mounted
   inside either desktop host. A failed read is NOT a fresh workspace. */
const KEY = 'detectiveBoardsV2', IDB_NAME = 'fns-database', IDB_STORE = 'kv';
const IDB_STAMP = 'db:stamp';
const FNS_MAX_BYTES = 64 * 1024 * 1024;
const FNS_NATIVE = window.fnsWin.native;
let db = null, idbPromise = null, saveTimer = null, savePending = null;
let previewStamp, previewConflict = null;
let saveCheckpoint = null, reminderPending = null;
let revision = 0, persisted = 0, started = false, closing = false;
let snapshotNeeded = false;
const pendingJobs = new Set();

function progress(promise) {
  pendingJobs.add(promise);
  const done = () => pendingJobs.delete(promise);
  promise.then(done, done);
  return promise;
}

function idb() {
  if (!idbPromise) idbPromise = new Promise((resolve, reject) => {
    const rq = indexedDB.open(IDB_NAME, 1);
    rq.onupgradeneeded = () => rq.result.createObjectStore(IDB_STORE);
    rq.onsuccess = () => resolve(rq.result);
    rq.onerror = () => reject(rq.error);
    rq.onblocked = () => reject(new Error('IndexedDB blocked'));
  });
  return idbPromise;
}
async function idbGet(key, opening = false) {
  const d = await idb();
  return new Promise((resolve, reject) => {
    // Both reads must see the same snapshot. A diagnostic read must not
    // adopt another tab's stamp without also loading its workspace.
    const tx = d.transaction(IDB_STORE, 'readonly'), store = tx.objectStore(IDB_STORE);
    const rq = store.get(key), stamp = opening && store.get(IDB_STAMP);
    tx.onabort = () => reject(tx.error || new Error('IndexedDB'));
    tx.oncomplete = () => {
      if (opening) {
        // Earlier versions stored a plain workspace without a stamp.
        if (stamp.result !== undefined && (!stamp.result || typeof stamp.result !== 'string' || rq.result == null)) {
          reject(new Error('Invalid FNS workspace revision'));
          return;
        }
        previewStamp = stamp.result;
      }
      resolve(rq.result);
    };
  });
}
async function idbSet(key, value) {
  if (previewConflict) throw previewConflict;
  const d = await idb();
  return new Promise((resolve, reject) => {
    // The check and BOTH puts belong to one serialized read/write transaction.
    // A separate token avoids re-reading every image and note on autosave.
    const next = freshId('r');
    const tx = d.transaction(IDB_STORE, 'readwrite'), store = tx.objectStore(IDB_STORE);
    let failure;
    tx.oncomplete = () => { previewStamp = next; resolve(); };
    tx.onabort = () => reject(failure || tx.error || new Error('IndexedDB'));
    const stamp = store.get(IDB_STAMP);
    stamp.onsuccess = () => {
      if (stamp.result !== previewStamp) {
        // Retrying the same snapshot cannot reconcile two independent edits.
        // Keep this tab's live data available for a manual backup instead.
        previewConflict = failure = new Error(issueLabel('conflict'));
        tx.abort();
        return;
      }
      try {
        store.put(value, key);
        store.put(next, IDB_STAMP);
      } catch (e) {
        failure = e;
        tx.abort();
      }
    };
  });
}
async function readWorkspace() {
  let stored;
  if (FNS_NATIVE) {
    stored = await window.fnsWin.load();
    if (stored === undefined) throw new Error('No response from FNS');
  } else {
    if (!(location.protocol === 'file:' ||
      (['http:', 'https:'].includes(location.protocol) &&
        ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname)))) {
      throw new Error('FNS desktop bridge unavailable');
    }
    stored = await idbGet('db', true);
    if (stored == null) stored = JSON.parse(localStorage.getItem(KEY));
    if (stored == null) {
      const o = JSON.parse(localStorage.getItem('detectiveBoard'));
      if (o != null) {
        if (!Array.isArray(o.notes)) throw new Error('Invalid legacy FNS board');
        stored = {boards: [{...o, id: 'b' + Date.now(), name: o.name || 'Доска №1',
          created: Date.now(), updated: Date.now()}], boardLinks: []};
      }
    }
  }
  if (stored == null) return {boards: [], boardLinks: [], settings: {}};
  if (!Array.isArray(stored.boards)) throw new Error('Invalid FNS workspace');
  return window.fnsClean.db(stored);
}

function snapshotEditor() {
  if (snapshotNeeded && focusNote) focusNote.html = window.fnsNoteVideo?.snapshot(nfEditor) ?? nfEditor.innerHTML;
  snapshotNeeded = false;
}

function issueLabel(key) {
  if (key === 'write' && previewConflict) key = 'conflict';
  const copy = {
    conflict: [
      'Другая вкладка уже сохранила изменения. Правки здесь не сохранены. Скачай копию этой вкладки и проверь файл перед перезагрузкой.',
      'Іншая ўкладка ўжо захавала змены. Тут змены не захаваны. Спампуйце копію гэтай укладкі і праверце файл перад перазагрузкай.',
      'Another tab saved changes. Your edits here are unsaved. Download a copy of this tab and check the file before reloading.',
      'Ein anderer Tab hat Änderungen gespeichert. Deine Änderungen hier sind nicht gespeichert. Lade eine Kopie dieses Tabs herunter und prüfe sie vor dem Neuladen.',
      'Un autre onglet a enregistré des changements. Vos modifications ici ne sont pas enregistrées. Téléchargez une copie de cet onglet et vérifiez le fichier avant de recharger.',
      '其他标签页已保存更改。此页的修改尚未保存。请先下载此页的备份并确认文件，再重新加载。',
      'दूसरे टैब ने बदलाव सहेजे हैं। यहाँ के बदलाव नहीं सहेजे गए हैं। रीलोड करने से पहले इस टैब की कॉपी डाउनलोड करके फ़ाइल जाँच लें।',
      '別のタブで変更が保存されました。このタブの編集は未保存です。再読み込みの前に、このタブのコピーをダウンロードして確認してください。'
    ],
    read: ['Ошибка загрузки. Данные не перезаписаны.', 'Памылка загрузкі. Даныя не перазапісаны.', 'Could not load. Existing data was not overwritten.', 'Laden fehlgeschlagen. Daten unverändert.', 'Chargement impossible. Données inchangées.', '载入失败。原数据未被覆盖。', 'लोड नहीं हुआ। पुराना डेटा सुरक्षित है।', '読み込めません。元のデータは変更されていません。'],
    write: ['Изменения не сохранены. Повтори попытку перед закрытием.', 'Змены не захаваны. Паўтарыце спробу.', 'Unsaved changes. Retry before closing.', 'Änderungen nicht gespeichert. Bitte erneut versuchen.', 'Modifications non enregistrées. Réessayez avant de fermer.', '更改未保存。关闭前请重试。', 'बदलाव सहेजे नहीं गए। फिर कोशिश करें।', '保存できませんでした。閉じる前に再試行してください。'],
    retry: ['Повторить', 'Паўтарыць', 'Retry', 'Erneut versuchen', 'Réessayer', '重试', 'फिर से', '再試行'],
    leave: ['Закрыть без сохранения изменений?', 'Закрыць без захавання?', 'Close without saving changes?', 'Ohne Speichern schließen?', 'Fermer sans enregistrer ?', '放弃更改并关闭？', 'बिना सहेजे बंद करें?', '保存せずに閉じますか？'],
    large: ['Размер файла не должен превышать 64 МиБ.', 'Не больш за 64 МіБ.', 'The file must be 64 MiB or smaller.', 'Maximale Größe: 64 MiB.', 'Taille maximale : 64 Mio.', '最大文件大小：64 MiB。', 'अधिकतम 64 MiB।', 'ファイルは64 MiB以下にしてください。'],
    exporting: ['Не удалось экспортировать доску.', 'Экспарт не атрымаўся.', 'Could not export the board.', 'Export fehlgeschlagen.', 'Exportation impossible.', '导出失败。', 'निर्यात नहीं हुआ।', 'エクスポートできません。']
  };
  return copy[key][LANGS.indexOf(lang())] || copy[key][2];
}

function showStorageError(err, loading = false) {
  const current = document.getElementById('storageIssue');
  const conflict = !loading && previewConflict;
  const modal = conflict && (document.activeElement?.closest('dialog[open]') || document.querySelector('dialog[open]'));
  if (modal?.id === 'fnsQuickNote') document.getElementById('quickStatus').textContent = '';
  if (conflict && current?.dataset.conflict === lang() && current.parentNode === (modal || document.body)) return;
  if (current) current.remove();
  const panel = document.createElement('div');
  panel.id = 'storageIssue';
  panel.setAttribute('role', 'alert');
  panel.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);z-index:110000;background:#251048;color:#fff;border:1px solid #c084fc;border-radius:16px;padding:14px 18px;font:600 14px Montserrat,system-ui;max-width:90vw;overflow-wrap:anywhere;box-shadow:0 12px 40px #0008;';
  const detail = conflict ? '' : String(err?.message || '').slice(0, 320);
  panel.textContent = issueLabel(loading ? 'read' : 'write') + (detail ? ' ' + detail : '');
  if (conflict) {
    panel.dataset.conflict = lang();
    panel.style.width = 'min(540px, 90vw)';
    panel.style.maxHeight = '80vh';
    panel.style.overflow = 'auto';
    const backup = document.createElement('button');
    backup.className = 'btn';
    backup.type = 'button';
    backup.textContent = transferLabel('save');
    backup.style.cssText = 'display:block;margin-top:8px;max-width:100%;height:auto;white-space:normal;';
    backup.addEventListener('click', () => {
      progress(exportWorkspace()).catch(e => alert(e instanceof RangeError ? e.message : issueLabel('exporting')));
    });
    panel.append(backup);
  } else if (!loading) {
    const retry = document.createElement('button');
    retry.className = 'btn';
    retry.type = 'button';
    retry.textContent = issueLabel('retry');
    retry.style.marginLeft = '10px';
    retry.addEventListener('click', () => flushDb().catch(e => showStorageError(e)));
    panel.append(retry);
  }
  if (modal) {
    // A modal makes the rest of the document inert, including a fixed alert.
    // Keep recovery clickable inside it, then return it to the main page.
    const floating = panel.style.cssText;
    panel.style.cssText += ';position:static;transform:none;width:100%;max-width:100%;margin-top:8px;';
    modal.append(panel);
    modal.addEventListener('close', () => {
      const active = document.getElementById('storageIssue');
      if (!active || active === panel) {
        panel.style.cssText = floating;
        document.body.append(panel);
      }
    }, {once:true});
  } else document.body.append(panel);
}

function autoSave() {
  flushDb().catch(e => { if (!closing) showStorageError(e); });
}

function warnPreviewUnload(event) {
  // A tab can be closed before the 160 ms save has even started.
  if (persisted === revision) return;
  event.preventDefault();
  event.returnValue = true;
}

function persistDb() {
  if (!started || !db) return;
  if (!FNS_NATIVE && persisted === revision) window.addEventListener('beforeunload', warnPreviewUnload);
  ++revision;
  clearTimeout(saveTimer);
  saveTimer = setTimeout(autoSave, 160);
  // Fast typing or continuous dragging can indefinitely postpone an
  // idle-only save. Keep one independent deadline for this batch.
  if (saveCheckpoint === null) saveCheckpoint = setTimeout(autoSave, 3000);
}

async function flushDb() {
  clearTimeout(saveTimer);
  clearTimeout(saveCheckpoint);
  saveCheckpoint = null;
  if (!started || !db) return;
  // Await a slow write, then persist the latest edit as a distinct revision.
  // Never report a successful close before the final ACK is received.
  while (persisted < revision || reminderPending) {
    if (persisted === revision) {
      await reminderPending;
      continue;
    }
    if (savePending) {
      await savePending;
      continue;
    }
    const target = revision;
    snapshotEditor();
    const reminders = window.fnsWin.desktopSlim ? null : window.fnsPlanner?.remindersForSave(db);
    const flight = (FNS_NATIVE ? window.fnsWin.save(db) : idbSet('db', db)).then(() => {
      document.getElementById('storageIssue')?.remove();
      persisted = target;
      if (!FNS_NATIVE && persisted === revision) window.removeEventListener('beforeunload', warnPreviewUnload);
      // Only dispatch alarms from this durable revision. The planner serializes
      // its own requests. Wait for it before closing, but never let a slow OS
      // alarm acknowledgement hold up a newer disk write.
      if (reminders) {
        const sync = window.fnsPlanner.afterSave(reminders).catch(console.warn);
        reminderPending = sync;
        sync.then(() => { if (reminderPending === sync) reminderPending = null; });
      }
    });
    savePending = flight;
    try {
      await flight;
    } finally {
      if (savePending === flight) savePending = null;
    }
  }
}

if (FNS_NATIVE) {
  window.fnsWin.onClose(async () => {
    if (closing) return;
    closing = true;
    document.body.inert = true;
    try {
      // Imports and image decoding can complete during a window-close request.
      window.fnsCanvasModules?.cancel?.();
      await window.fnsCanvasModules?.flush?.();
      while (pendingJobs.size) await Promise.allSettled([...pendingJobs]);
      await flushDb();
      await window.fnsWin.close();
    } catch (e) {
      // Even if native dialogs are disabled, the safe default is to keep
      // unsaved data in the running process and let the user retry.
      if (window.confirm(issueLabel('write') + '\n' + String(e?.message || '') +
          '\n\n' + issueLabel('leave'))) {
        await window.fnsWin.close();
        return;
      }
      closing = false;
      document.body.inert = !started;
      showStorageError(e);
      window.fnsWin.cancelClose().catch(() => {});
    }
  });
} else {
  window.addEventListener('pagehide', () => {
    if (started && persisted !== revision) flushDb().catch(console.warn);
  });
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden && !closing) flushDb().catch(e => showStorageError(e));
});

if (window.fnsWin.platform === 'android') {
  window.fnsWin.onSuspend?.(() => {
    if (!closing) flushDb().catch(e => showStorageError(e));
  });
}

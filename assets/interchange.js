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

function browserBoards(raw) {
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
  let incomingDb;
  if (FNS_NATIVE) {
    const currentCount = db.boards.length, linkCount = db.boardLinks.length;
    const result = await window.fnsWin.import({
      current: db, incoming, name: T('imported'), ...hubPlacement(db.boards)()
    });
    incomingDb = window.fnsClean.db({
      boards: result.boards.slice(currentCount), boardLinks: result.boardLinks.slice(linkCount)
    });
  } else {
    incomingDb = browserBoards(incoming);
  }
  if (!incomingDb.boards.length) throw new Error('Empty import');
  const used = new Set(db.boards.map(b => b.id)), place = hubPlacement(db.boards);
  if (db.boards.length + incomingDb.boards.length > 4096) throw new Error('Board limit');
  const preserve = retainLayout(db.boards, incomingDb.boards);
  for (const b of incomingDb.boards) {
    if (used.has(b.id)) throw new Error('Conflicting board ID');
    used.add(b.id);
    b.name = b.name.trim() || T('imported');
    b.created ||= Date.now();
    b.updated ||= b.created;
    if (!preserve) Object.assign(b, place());
  }
  const combined = {...db, boards: db.boards.concat(incomingDb.boards),
    boardLinks: db.boardLinks.concat(incomingDb.boardLinks)};
  if (combined.boards.reduce((sum,b)=>sum+b.notes.length,0)>50000 || combined.boardLinks.length>100000)
    throw new Error('Workspace limit');
  if (new Blob([JSON.stringify(combined)]).size > FNS_MAX_BYTES) throw new RangeError(issueLabel('large'));
  db.boards = combined.boards;
  db.boardLinks = combined.boardLinks;
  persistDb();
  renderHub();
  const first = incomingDb.boards[0];
  if (first.y + 176 > hubScroll.scrollTop + hubScroll.clientHeight) hubScroll.scrollTop = first.y - 30;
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

document.getElementById('shareBtn').addEventListener('click', e => {
  const btn = e.currentTarget;
  btn.disabled = true;
  progress(exportBoard()).catch(err => alert(issueLabel('exporting') + '\n' + err.message))
    .finally(() => { btn.disabled = false; });
});
document.getElementById('importBtn').addEventListener('click', () => importFile.click());
importFile.addEventListener('change', () => {
  const file = importFile.files[0];
  importFile.value = '';
  if (!file) return;
  progress(importBoards(file)).catch(err => alert(err instanceof RangeError ? err.message : T('importErr')));
});

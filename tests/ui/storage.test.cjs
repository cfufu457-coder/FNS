/*
 * Deterministic native-bridge races, no browser/Node dependencies.
 * node --test tests/ui/storage.test.cjs
 */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const test = require('node:test');
const src = name => fs.readFileSync(path.join(__dirname, '../../assets', name), 'utf8');
const tick = () => new Promise(resolve => setImmediate(resolve));

function host(platform = 'windows') {
  const calls = [], timers = new Map(), dialogs = [];
  let timer = 0, issue = null;
  const port = {postMessage(raw) {
    assert.equal(typeof raw, 'string', 'no arbitrary IPC objects');
    calls.push(JSON.parse(raw));
  }};
  const scope = {
    console,
    setTimeout(fn) { timers.set(++timer, fn); return timer; },
    clearTimeout(id) { timers.delete(id); },
    confirm(msg) { dialogs.push(msg); return false; },
    document: {
      addEventListener() {},
      getElementById(id) { return id === 'storageIssue' ? issue : null; },
      createElement() {
        return {
          style: {}, append() {}, setAttribute() {}, addEventListener() {},
          remove() { if (issue === this) issue = null; }
        };
      },
      body: {inert: false, append(panel) { issue = panel; }}
    },
    location: {protocol: 'fns:', hostname: 'app'},
    addEventListener() {},
    fnsClean: {db(value) { return value; }},
    LANGS: ['ru','be','en','de','fr','zh','hi','ja'],
    lang: () => 'en',
    focusNote: null, nfEditor: {innerHTML: ''},
    ...(platform === 'windows' ? {chrome: {webview: port}} :
      platform === 'linux' ? {webkit: {messageHandlers: {fns: port}}} : {})
  };
  Object.defineProperty(scope, 'indexedDB', {get() { throw new Error('native IndexedDB access'); }});
  Object.defineProperty(scope, 'localStorage', {get() { throw new Error('native localStorage access'); }});
  scope.window = scope;
  vm.createContext(scope);
  const run = script => vm.runInContext(script, scope);
  run(src('bridge.js'));
  run(src('storage.js'));
  return {
    calls, dialogs, timers, run,
    init() { run('db={boards:[],boardLinks:[],settings:{lang:"en"}}; started=true'); },
    reply(index, ok=true, data=null) { scope.__fnsReply(calls[index].id, ok, data); },
    close() { scope.__fnsEvent('close'); },
    get issue() { return issue; }, get inert() { return scope.document.body.inert; }
  };
}

for (const platform of ['windows', 'linux']) {
  test(platform + ': response id validation, safe load and ordered appearance requests', async () => {
    const h = host(platform);
    const loading = h.run('readWorkspace()');
    assert.equal(h.calls[0].cmd, 'load');
    h.run('__fnsReply(999, true, {})');
    h.reply(0);
    assert.deepEqual(JSON.parse(JSON.stringify(await loading)), {boards: [], boardLinks: [], settings: {}});
    h.run('fnsWin.setAlwaysOnTop(true); fnsWin.setAlwaysOnTop(true); fnsWin.setWindowOpacity(-2); fnsWin.setWindowOpacity(5)');
    assert.deepEqual(h.calls.slice(1).map(x => [x.cmd,x.data]), [['top', true], ['opacity', .12], ['opacity',1]]);
    for (const i of [3,2,1]) h.reply(i);
    assert.equal(h.timers.size, 0);
  });

  test(platform + ': a slow first write must not overtake newer edits on close', async () => {
    const h = host(platform);
    h.init();
    h.run('db.settings.lang="ru"; persistDb(); flushDb().catch(()=>{})');
    assert.equal(h.calls[0].data.settings.lang, 'ru');
    h.run('for (let i=0;i<2000;i++) {db.settings.counter=i; persistDb();}');
    h.close();
    h.close();
    await tick();
    assert.equal(h.inert, true);
    assert.equal(h.calls.length, 1, 'no parallel write');
    h.reply(0);
    await tick();
    assert.equal(h.calls[1].cmd, 'save');
    assert.equal(h.calls[1].data.settings.counter, 1999);
    assert.equal(h.calls.length, 2, 'still waiting for last ACK');
    h.reply(1);
    await tick();
    assert.deepEqual(h.calls.map(x=>x.cmd), ['save', 'save', 'close']);
    assert.equal(h.timers.size, 0);
  });

  test(platform + ': continuous typing does not starve autosave', async () => {
    const h = host(platform);
    h.init();
    h.run('focusNote={html:""}; db.boards=[{notes:[focusNote]}]; persistDb()');
    const initial = [...h.timers.keys()];
    h.run('for(let i=0;i<200;i++){nfEditor.innerHTML="edit "+i; snapshotNeeded=true; persistDb();}');
    // The short debounce moves on each key, but it must not cancel the
    // deadline originally scheduled for the first unsaved edit.
    const due = initial.find(key => h.timers.has(key));
    assert.ok(due, 'no save deadline survived the keystrokes');
    h.timers.get(due)();
    assert.equal(h.calls.length, 1);
    assert.equal(h.calls[0].data.boards[0].notes[0].html, 'edit 199');
    h.reply(0);
    await tick();
    assert.equal(h.timers.size, 0);
    h.close();
    await tick();
    assert.deepEqual(h.calls.map(x=>x.cmd), ['save','close']);
  });

  test(platform + ': malformed/rejected loads never cause a blank write', async () => {
    const h = host(platform);
    const loading = h.run('readWorkspace()');
    h.reply(0, true, {invalid:1});
    await assert.rejects(loading, /Invalid FNS workspace/);
    const next = h.run('readWorkspace()');
    h.reply(1, false, 'Could not read');
    await assert.rejects(next, /Could not read/);
    h.run('persistDb()');
    h.close();
    await tick();
    assert.deepEqual(h.calls.map(x=>x.cmd), ['load','load','close']);
  });

  test(platform + ': save failure cancels exit, retains edited HTML, and can retry', async () => {
    const h = host(platform);
    h.init();
    h.run('focusNote={html:"stale"}; db.boards=[{notes:[focusNote]}]; nfEditor.innerHTML="<b>Текст</b>"; snapshotNeeded=true; persistDb()');
    h.close();
    assert.equal(h.calls[0].data.boards[0].notes[0].html, '<b>Текст</b>');
    h.reply(0,false,'No space');
    await tick();
    assert.equal(h.dialogs.length, 1);
    assert.match(h.issue.textContent,/No space/);
    assert.equal(h.inert,false);
    assert.equal(h.calls[1].cmd,'cancelClose');
    h.reply(1);
    h.close();
    assert.equal(h.calls[2].cmd,'save');
    assert.deepEqual(h.calls[0].data,h.calls[2].data);
    h.reply(2);
    await tick();
    assert.equal(h.issue,null);
    assert.equal(h.calls[3].cmd,'close');
    assert.equal(h.timers.size,0);
  });

  test(platform + ': pending image work joins the final save before exit', async () => {
    const h = host(platform);
    h.init();
    h.run('let finish; progress(new Promise(r=>finish=r).then(()=>{db.settings.photo=true;persistDb();}))');
    h.close();
    await tick();
    assert.equal(h.calls.length,0);
    h.run('finish()');
    await tick();
    assert.equal(h.calls[0].cmd,'save');
    assert.equal(h.calls[0].data.settings.photo,true);
    h.reply(0);
    await tick();
    assert.equal(h.calls[1].cmd,'close');
    assert.equal(h.timers.size,0);
  });
}

test('absent native host cannot silently fall back to an unrelated browser store', async () => {
  const h = host('none');
  await assert.rejects(h.run('readWorkspace()'), /desktop bridge unavailable/);
  assert.equal(h.calls.length,0);
});

// Run from the project directory: node --test tests/ui/speech.test.cjs
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');
const src = fs.readFileSync('assets/bridge.js', 'utf8');

function fake({platform, voices = []}) {
  const spoken = [], sent = [], stopped = [], hooks = new Map();
  let cancelled = 0;
  const state = {
    console, setTimeout, clearTimeout,
    document:{hidden:false, addEventListener:(name, fn) => hooks.set(name, fn)},
    addEventListener:(name, fn) => hooks.set(name, fn),
    speechSynthesis:{
      getVoices:()=>voices,
      speak:p=>spoken.push(p),
      cancel:()=>cancelled++
    },
    SpeechSynthesisUtterance: class { constructor(text){ this.text = text; } }
  };
  if(platform === 'windows') state.chrome = {webview:{postMessage:r=>sent.push(JSON.parse(r))}};
  if(platform === 'android') state.__fnsAndroid = {
    postMessage:r=>sent.push(JSON.parse(r)),
    stopSpeech:id=>stopped.push(id)
  };
  state.window = state;
  vm.createContext(state);
  vm.runInContext(src, state);
  return {state, spoken, sent, stopped, hooks, get cancelled(){return cancelled;}};
}

test('desktop rejects network voices and cancels local voice on dismiss/suspend', async () => {
  const exact = {name:'System',lang:'ru-RU',localService:true};
  const sample = fake({platform:'windows',voices:[
    {name:'Remote',lang:'ru-RU',localService:false}, {name:'Wrong',lang:'ru-UA',localService:true}, exact
  ]});
  assert.equal(await sample.state.fnsWin.speak('Привет.', 'en'), false);
  assert.equal(await sample.state.fnsWin.speak('Привет.', 'ru-RU'), true);
  assert.equal(sample.spoken[0].voice, exact);
  assert.equal(sample.sent.length, 0);
  await sample.state.fnsWin.cancelSpeech();
  sample.state.document.hidden = true;
  sample.hooks.get('visibilitychange')();
  assert.equal(sample.cancelled, 3);
  assert.equal(await fake({platform:'windows',voices:[
    {name:'Remote',lang:'ru-RU',localService:false}
  ]}).state.fnsWin.speak('Привет', 'ru'), false);
});

test('Android speaks only through native route and dismisses through the current ID', async () => {
  const sample = fake({platform:'android'});
  const request = sample.state.fnsWin.speak('Привет!', 'ru-RU');
  const msg = sample.sent[0];
  assert.deepEqual(msg, {id:1,cmd:'speak',data:{text:'Привет!',locale:'ru-ru'}});
  await sample.state.fnsWin.cancelSpeech();
  assert.deepEqual(sample.stopped, [msg.id]);
  sample.state.__fnsReply(msg.id, true, false);
  assert.equal(await request, false);
  assert.deepEqual(sample.spoken, []);
});

test('browser falls back to subtitles and invalid text never reaches a speech engine', async () => {
  const browser = fake({platform:'web',voices:[{name:'System',lang:'ru',localService:true}]});
  assert.equal(await browser.state.fnsWin.speak('Привет!', 'ru'), false);
  assert.equal(browser.spoken.length, 0);
  const android = fake({platform:'android'});
  assert.equal(await android.state.fnsWin.speak('a'.repeat(201), 'en'), false);
  assert.equal(await android.state.fnsWin.speak('hi', 'https://example.invalid'), false);
  assert.equal(android.sent.length, 0);
});

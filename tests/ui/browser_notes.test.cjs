/* Deterministic contract tests for the trusted Android browser-note consumer.
   node --test tests/ui/browser_notes.test.cjs
   Runs actual Shorts/queue JS, with a tiny DOM and native storage mock. */
'use strict';
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const test=require('node:test');
const src=name=>fs.readFileSync(path.join(__dirname,'../../assets',name),'utf8');

class Element {
  style={};
  classList={contains:()=>false};
  addEventListener(){}
  append(){}
  after(){}
  before(){}
  setAttribute(){}
  removeAttribute(){}
}
const A='aaaa0000-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const B='bbbb0000-bbbb-4bbb-9bbb-bbbbbbbbbbbb';
const NOTE='fns-browser-'+A;
const later=()=>new Promise(resolve=>setImmediate(resolve));

function host({trusted=true,withEditor=false}={}){
  const events={},requests=[],acks=[],warnings=[],renders=[];
  let serial=0,flush=null,ackAllowed=true,reads=0;
  let queue=[];
  const root={
    location:{origin:trusted?'https://appassets.androidplatform.net':'https://example.test',pathname:'/index.html',search:'',hash:''},
    fnsWin:{platform:'android',onBack(){},onBrowserNote(fn){events.browserNote=fn;}},
    fnsClean:{hotkeyDefaults:{quickNote:'Ctrl+Alt+KeyN'}},
    __fnsAndroid:{
      readBrowserNotes(){
        reads++;
        return queue==null?null:JSON.stringify(queue);
      },
      ackBrowserNotes(raw){
        const ids=JSON.parse(raw);
        acks.push(ids);
        if(ackAllowed)queue=queue.filter(row=>!ids.includes(row.id));
        return ackAllowed;
      }
    },
    document:{
      createElement:()=>new Element(),
      getElementById:()=>null,
      body:new Element(),
      documentElement:new Element(),
      querySelector:()=>null,
      addEventListener(){},
      activeElement:null
    },
    Option:class{},
    MutationObserver:class{observe(){}},
    themePanel:new Element(),
    noteFocus:new Element(),
    hub:{style:{display:'flex'}},
    focusNote:withEditor?{}:null,
    state:{id:null},
    drag:null,panDrag:null,hubPan:null,
    transitioning:false,started:true,db:{settings:{},boards:[]},
    revision:0,persisted:0,closing:false,BOARD_CENTER:8000,
    lang:()=> 'ru',
    freshId:()=> 'b'+(++serial),
    hubPlacement:()=>()=>({x:40,y:30}),
    addEventListener(){},
    setTimeout,clearTimeout,
    progress:promise=>promise,
    renderHub:()=>renders.push('hub'),
    render:()=>renders.push('board'),
    showStorageError:e=>warnings.push(e.message),
    persistDb(){root.revision++;},
    async flushDb(){
      if(root.persisted===root.revision)return;
      const snapshot=JSON.parse(JSON.stringify(root.db));
      const revision=root.revision;
      requests.push(snapshot);
      if(flush)await flush();
      root.persisted=revision;
    }
  };
  root.window=root;
  vm.createContext(root);
  for(const name of ['shortcuts.js','browser-notes.js'])vm.runInContext(src(name),root);
  return {
    root,events,requests,acks,warnings,renders,
    setQueue(rows){queue=rows;},
    readQueue(){return queue;},
    setFlush(fn){flush=fn;},
    setAck(allowed){ackAllowed=allowed;},
    get reads(){return reads;},
    notes(){return root.db.boards.flatMap(b=>b.notes);},
    drain(){return root.fnsBrowserNotes.drain();}
  };
}

test('trusted queue waits for disk ACK, escapes text, and serializes repeated events',async()=>{
  const h=host();
  const text='Улика\n<b>не HTML</b>\n& <script>alert(1)</script>';
  h.setQueue([{id:A,text}]);
  let release;
  h.setFlush(()=>new Promise(resolve=>{release=resolve;}));
  const pending=h.drain();
  assert.equal(h.acks.length,0);
  assert.equal(h.requests.length,1);
  assert.equal(h.notes().length,1);
  assert.equal(h.notes()[0].id,NOTE);
  assert.equal(h.notes()[0].text,text);
  assert.equal(h.notes()[0].html,'Улика<br>&lt;b&gt;не HTML&lt;/b&gt;<br>&amp; &lt;script&gt;alert(1)&lt;/script&gt;');
  assert.equal(h.root.db.settings.quickBoardId,h.root.db.boards[0].id);
  for(let i=0;i<5;i++)assert.equal(h.events.browserNote(),pending);
  assert.equal(h.reads,1);
  release();
  assert.equal(await pending,true);
  assert.equal(h.requests.length,1);
  assert.equal(h.reads,2);
  assert.deepEqual(h.acks,[[A]]);
  assert.equal(h.notes().length,1);
  assert.equal(h.warnings.length,0);
});

test('failed save keeps native item and retries the same note ID without disturbing editor',async()=>{
  const h=host({withEditor:true});
  h.setQueue([{id:A,text:'Данные'}]);
  h.setFlush(()=>Promise.reject(new Error('Disk not ready')));
  assert.equal(await h.drain(),false);
  assert.deepEqual(h.acks,[]);
  assert.equal(h.readQueue().length,1);
  assert.equal(h.notes().length,1);
  assert.equal(h.notes()[0].id,NOTE);
  assert.deepEqual(h.renders,[]);
  h.setFlush(null);
  assert.equal(await h.drain(),true);
  assert.equal(h.requests.length,2);
  assert.equal(h.notes().length,1);
  assert.deepEqual(h.acks,[[A]]);
  assert.deepEqual(h.renders,[]);
  assert.deepEqual(h.warnings,['Disk not ready']);
});

test('missed native ACK does not recreate or overwrite an already edited durable note',async()=>{
  const h=host();
  h.setQueue([{id:A,text:'Первый текст'}]);
  h.setAck(false);
  await h.drain();
  assert.equal(h.readQueue().length,1);
  h.notes()[0].text='Пользователь изменил заметку';
  h.notes()[0].html='Пользователь изменил заметку';
  h.root.persistDb();
  h.root.persisted=h.root.revision;
  h.setAck(true);
  await h.drain();
  assert.equal(h.notes().length,1);
  assert.equal(h.notes()[0].text,'Пользователь изменил заметку');
  assert.equal(h.requests.length,1);
  assert.deepEqual(h.acks,[[A],[A]]);
});

test('not ready, invalid data and untrusted WebView cannot access or erase notes',async()=>{
  const site=host({trusted:false});
  site.setQueue([{id:A,text:'Без доступа на сайте'}]);
  assert.equal(await site.drain(),false);
  assert.equal(site.reads,0);
  const h=host();
  h.setQueue(null);
  assert.equal(await h.drain(),true);
  assert.equal(h.warnings.length,0);
  h.setQueue([
    {id:'bad-id',text:'not a queue ID'}, {id:A,text:'x'.repeat(2001)},
    {id:B,text:'Good\r\nline'}, {id:B,text:'Duplicate'}
  ]);
  assert.equal(await h.drain(),true);
  assert.equal(h.notes().length,1);
  assert.equal(h.notes()[0].text,'Good\nline');
  assert.deepEqual(h.acks,[[B]]);
});

test('records appended while first write is pending drain in the next pass',async()=>{
  const h=host();
  h.setQueue([{id:A,text:'Первая'}]);
  let release;
  h.setFlush(()=>new Promise(resolve=>{release=resolve;}));
  const pending=h.drain();
  h.setQueue([{id:A,text:'Первая'},{id:B,text:'Вторая'}]);
  assert.equal(h.drain(),pending);
  h.setFlush(null);
  release();
  await pending;
  await later();
  assert.deepEqual(h.acks,[[A],[B]]);
  assert.equal(h.notes().length,2);
  assert.deepEqual(h.notes().map(n=>n.text),['Первая','Вторая']);
});

test('deferred inbox paints once when a transition ends, without another native read',async()=>{
  const h=host(),timers=[];
  h.root.setTimeout=fn=>timers.push(fn);
  h.root.transitioning=true;
  h.setQueue([{id:A,text:'Новая заметка'}]);
  assert.equal(await h.drain(),true);
  assert.deepEqual(h.acks,[[A]]);
  assert.deepEqual(h.renders,[]);
  assert.equal(timers.length,1);
  h.root.transitioning=false;
  timers.shift()();
  assert.deepEqual(h.renders,['hub']);
  assert.equal(h.reads,1);
  assert.equal(timers.length,0);
});

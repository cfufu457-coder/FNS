/* Offline integration: native storage/load, actual TXT theme parcel, JS import.
   Run after cargo build --locked --example ipc_smoke, with that executable path. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const vm=require('node:vm');
const {spawnSync}=require('node:child_process');
const C=require('../../assets/theme-core.js');
const native=process.argv[2]||'target/debug/examples/ipc_smoke';
const PNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAMAAAAFCAIAAAAPE8H1AAAAF0lEQVR4nGNMCdBgYGBgYGBgYoAB/CwAKqgA5sSP7nEAAAAASUVORK5CYII=','base64');
const note={id:'n1',x:8000,y:8000,text:'Заметка о встрече',html:'Заметка о встрече',imgs:[]};

function expandedPng() {
  // At the exact image limit, using a standard uncompressed PNG text chunk.
  const length=C.MAX_IMAGE_BYTES-PNG.length-12;
  const block=Buffer.alloc(length+12,0x58);
  block.writeUInt32BE(length,0);block.write('tEXtCaption\0',4,'ascii');
  let crc=0xffffffff;
  for(const byte of block.subarray(4,length+8)){
    crc^=byte;
    for(let i=0;i<8;i++)crc=(crc>>>1)^(0xedb88320&-(crc&1));
  }
  block.writeUInt32BE((crc^0xffffffff)>>>0,length+8);
  return Buffer.concat([PNG.subarray(0,33),block,PNG.subarray(33)]);
}

const workspace=fs.mkdtempSync(path.join(os.tmpdir(),'fns-theme-ipc-'));
try {
  const bg='data:image/png;base64,'+expandedPng().toString('base64');
  const active=C.normalizeTheme({...C.presets.ocean,name:'Море & «кофе» 😀',background:bg,
    glass:{enabled:true,opacity:0,panels:41,blur:19}});
  const state=C.saveProfile({active},'ocean-own','Мой океан',active);
  const design=C.serializeTheme(active);
  const html='<pre>'+design.replace(/[&<>]/g,t=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[t]))+'</pre>';
  const content={boards:[{id:'b1',name:'Доска',notes:[note],links:[]}],boardLinks:[],settings:{lang:'ru',designTheme:state}};
  const commands=[
    {id:1,cmd:'load',data:null},
    {id:2,cmd:'save',data:content},
    {id:3,cmd:'load',data:null},
    {id:4,cmd:'export',data:{name:'FNS.fns-theme',format:'txt',content:{title:'FNS Theme',notes:[{html}]}}},
    {id:5,cmd:'close',data:null}
  ];
  const result=spawnSync(native,[workspace],{
    input:commands.map(x=>JSON.stringify(x)).join('\n')+'\n',
    encoding:'utf8',timeout:20_000,maxBuffer:2*1024*1024
  });
  assert.ifError(result.error);
  assert.equal(result.status,0,result.stderr);
  const replies=result.stdout.trim().split('\n').map(l=>JSON.parse(l));
  const decoded=replies.map(reply=>{
    let result=null;
    if(reply.js)vm.runInNewContext(reply.js,{window:{__fnsReply(id,ok,payload){result={id,ok,payload:JSON.stringify(payload)};}}});
    return result;
  });
  for(const reply of decoded.filter(Boolean))assert.ok(reply.ok,reply.payload?.slice(0,200));
  const loaded=JSON.parse(decoded[2].payload);
  assert.deepEqual(loaded.settings.designTheme,state);
  assert.deepEqual(loaded.boards[0].notes,[note]);
  assert.ok(decoded[3].ok);
  assert.equal(replies[3].file.suggested,'FNS.fns-theme.txt');
  const packet=fs.readFileSync(path.join(workspace,replies[3].file.actual),'utf8');
  assert.match(packet,/^FNS Theme\r?\n/);
  assert.ok(Buffer.byteLength(packet,'utf8')<512*1024);
  assert.deepEqual(C.parseTheme(packet.replace(/^FNS Theme\r?\n/,'').trim()),active);
  assert.ok(!packet.includes('Заметка о встрече'));
  console.log('PASS real Rust save/load + 320 KiB wallpaper through native TXT export and JS portable import');
} finally {
  fs.rmSync(workspace,{recursive:true,force:true});
}


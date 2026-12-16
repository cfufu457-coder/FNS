/* node --test tests/ui/theme-core.test.cjs */
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const core=require('../../assets/theme-core.js');
const {midnight,paper}=core.presets;
const raster={
  "png": "iVBORw0KGgoAAAANSUhEUgAAAAMAAAAFCAIAAAAPE8H1AAAAF0lEQVR4nGNMCdBgYGBgYGBgYoAB/CwAKqgA5sSP7nEAAAAASUVORK5CYII=",
  "jpeg": "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBAUEBAYFBQUGBgYHCQ4JCQgICRINDQoOFRIWFhUSFBQXGiEcFxgfGRQUHScdHyIjJSUlFhwpLCgkKyEkJST/2wBDAQYGBgkICREJCREkGBQYJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCT/wAARCAAFAAMDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAb/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFAEBAAAAAAAAAAAAAAAAAAAABf/EABQRAQAAAAAAAAAAAAAAAAAAAAD/2gAMAwEAAhEDEQA/AIAAARf/2Q==",
  "webp": "UklGRjIAAABXRUJQVlA4ICYAAACQAQCdASoDAAUAAUAiJZACdLoAA5gA/vJmr/gN18W0y9uVoR6AAA==",
  "progressive": "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAcFBgYGBQcGBgYICAcJCxIMCwoKCxcQEQ0SGxccHBoXGhkdISokHR8oIBkaJTIlKCwtLzAvHSM0ODQuNyouLy7/2wBDAQgICAsKCxYMDBYuHhoeLi4uLi4uLi4uLi4uLi4uLi4uLi4uLi4uLi4uLi4uLi4uLi4uLi4uLi4uLi4uLi4uLi7/wgARCAAFAAMDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAVAQEBAAAAAAAAAAAAAAAAAAADBP/aAAwDAQACEAMQAAABiCNv/8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPwF//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPwF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oADAMBAAIAAwAAABAP/8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPxB//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPxB//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPxB//9k="
};
const data=(name,bytes=Buffer.from(raster[name],'base64'))=>'data:image/'+(name==='progressive'?'jpeg':name)+';base64,'+bytes.toString('base64');
const throws=(fn,code='invalid-theme')=>assert.throws(fn,{code});
const checksum=bytes=>{
  let value=0xffffffff;
  for(const byte of bytes){
    value^=byte;
    for(let i=0;i<8;i++)value=(value>>>1)^(0xedb88320&-(value&1));
  }
  return (value^0xffffffff)>>>0;
};
function pngChunk(type,payload) {
  const block=Buffer.alloc(12+payload.length);
  block.writeUInt32BE(payload.length);block.write(type,4,4,'ascii');
  payload.copy(block,8);
  block.writeUInt32BE(checksum(block.subarray(4,8+payload.length)),8+payload.length);
  return block;
}
const insertPng=(type,payload)=>Buffer.concat([PNG.subarray(0,33),pngChunk(type,payload),PNG.subarray(33)]);
const PNG=Buffer.from(raster.png,'base64');
const WEBP=Buffer.from(raster.webp,'base64');

test('HTML runtime exposes the same frozen API without Node modules or a document',()=>{
  const window={};
  vm.runInNewContext(fs.readFileSync(require.resolve('../../assets/theme-core.js'),'utf8'),{window,atob,TextEncoder});
  assert.equal(window.fnsThemeCore.FORMAT,'fns.theme');
  assert.equal(window.fnsThemeCore.normalizeTheme(null),null);
  const object=JSON.parse(window.fnsThemeCore.serializeTheme(window.fnsThemeCore.presets.paper)).theme;
  assert.deepEqual(object,core.normalizeTheme(paper));
  assert.ok(Object.isFrozen(window.fnsThemeCore));
});
test('presets frozen, separate from mutable copies; null leaves original app state untouched',()=>{
  assert.equal(core.normalizeTheme(undefined),null);
  assert.equal(core.normalizeTheme(null),null);
  assert.deepEqual(core.normalizeState(null),{active:null,profiles:[]});
  assert.deepEqual(core.normalizeState({}),{active:null,profiles:[]});
  assert.deepEqual(core.COLOR_KEYS,Object.keys(midnight.colors));
  assert.deepEqual(Object.keys(core.presets),['midnight','lavender','paper','ocean','forest','glass']);
  for(const preset of Object.values(core.presets)){
    assert.ok(Object.isFrozen(preset));
    assert.ok(Object.isFrozen(preset.colors));
    const edits=core.normalizeTheme(preset);
    edits.colors.accent='#000000';
    assert.notEqual(preset.colors.accent,edits.colors.accent);
  }
  assert.deepEqual(core.normalizeTheme({}),core.normalizeTheme(midnight));
});
test('glass is a bounded optional per-theme extension, not a global transparency flag',()=>{
  assert.equal(core.presets.glass.glass.enabled,true);
  assert.ok(Object.isFrozen(core.presets.glass.glass));
  assert.equal('glass' in core.parseTheme(core.serializeTheme(paper)),false);
  const active=core.normalizeTheme({...paper,glass:{enabled:true,opacity:0,panels:0,blur:32}});
  const idle=core.normalizeTheme({...midnight,glass:{enabled:false,opacity:100,panels:100,blur:0}});
  const state=core.saveProfile({active},'winter','Winter',idle);
  assert.deepEqual(core.normalizeState(JSON.parse(JSON.stringify(state))),state);
  assert.deepEqual(core.parseTheme(core.serializeTheme(active)),active);
  assert.deepEqual(state.profiles[0].theme.glass,idle.glass);
  active.glass.panels=42;
  assert.equal(state.active.glass.panels,0);
  assert.deepEqual(core.normalizeTheme({glass:{}}).glass,core.GLASS);
  for(const glass of [null,1,[],{enabled:'true'},{opacity:-1},{opacity:101},{opacity:NaN},
    {panels:101},{panels:1.5},{blur:'16'},{blur:-1},{blur:33},{blur:Infinity},
    {color:'red'},{get blur(){throw new Error('do not call');}},JSON.parse('{"__proto__":{}}')]){
    throws(()=>core.normalizeTheme({glass}));
  }
});
test('compact JSON uses only exportable theme data and round trips all options',()=>{
  for(const preset of Object.values(core.presets)){
    const packed=core.serializeTheme(preset);
    assert.equal(JSON.stringify(core.normalizeTheme(preset)),JSON.stringify(preset));
    assert.deepEqual(Object.keys(JSON.parse(packed)),['format','version','theme']);
    assert.deepEqual(core.parseTheme('\ufeff'+packed),core.normalizeTheme(preset));
  }
  const normalized=core.normalizeTheme({
    name:'  Cafy «Рыжий» 😀 Cafe\u0301   ',colors:{text:'#ABCDEF'},
    density:'roomy',radius:28,textScale:135,font:'mono',texture:'grid',overlay:100
  });
  assert.equal(normalized.name,'Cafy «Рыжий» 😀 Café');
  assert.equal(normalized.colors.text,'#abcdef');
  assert.deepEqual(core.parseTheme(core.serializeTheme(normalized)),normalized);
});
test('versioned plain theme importer rejects unknown format, oversized UTF-8 and unexpected structures',()=>{
  throws(()=>core.parseTheme(null));
  throws(()=>core.parseTheme('{"format":"fns.theme","version":"1","theme":{}}'),'theme-version');
  throws(()=>core.parseTheme('{"format":"fns.theme","version":2,"theme":{}}'),'theme-version');
  throws(()=>core.parseTheme('{"format":"evil","version":1,"theme":{}}'),'theme-version');
  throws(()=>core.parseTheme('{"format":"fns.theme","version":1,"theme":null}'));
  throws(()=>core.parseTheme('{"format":"fns.theme","version":1,"theme":[]'));
  throws(()=>core.parseTheme('{"format":"fns.theme","version":1,"theme":[] }'));
  throws(()=>core.parseTheme('{"format":"fns.theme","version":1,"theme":{},"boards":[]}'));
  throws(()=>core.parseTheme('{"format":"fns.theme","version":1,"theme":{"__proto__":{"unsafe":true}}}'));
  throws(()=>core.parseTheme('Ё'.repeat(core.MAX_THEME_BYTES/2+1)),'theme-too-large');
  throws(()=>core.serializeTheme(null));
  assert.equal({}.unsafe,undefined);
});
test('only canonical color, enum, integer and plain name fields survive validation',()=>{
  for(const colors of [
    {background:'https://example.test/1'},{accent:null},{text:'#fff'},{base:'#fffffff'},
    {note:'#123456\n'},{thread:'url(https://example.test)'},{muted:'red'},
    JSON.parse('{"__proto__":{}}'),JSON.parse('{"constructor":{}}')
  ])throws(()=>core.normalizeTheme({colors}));
  for(const patch of [
    {font:'Arial'},{font:'url(test)'},{density:'sparse'},{texture:'noise'},
    {textScale:84},{textScale:86.25},{textScale:136},{textScale:'100'},
    {radius:-1},{radius:29},{radius:NaN},{radius:Infinity},{overlay:-1},{overlay:101},
    {name:'abc\nxyz'},{name:'<b>evil</b>'},{name:'\u202eabc'},{name:'\u2067abc'},
    {name:'\udbff'},{name:'😀'.repeat(61)},{name:'   '},{style:'body { color: red }'},
    {get name(){throw new Error('must not call accessor')}},
  ])throws(()=>core.normalizeTheme(patch));
  assert.equal(core.normalizeTheme({name:'😀'.repeat(60)}).name,'😀'.repeat(60));
});
test('raster checks recognizable dimensions for immutable PNG, JPEG and WebP fixtures',()=>{
  for(const name of Object.keys(raster)){
    const uri=data(name);
    assert.equal(core.normalizeBackground(uri),uri);
    const info=core.backgroundInfo(uri);
    assert.deepEqual([info.width,info.height],[3,5],name);
    assert.equal(info.bytes,Buffer.from(raster[name],'base64').length,name);
    assert.ok(Object.isFrozen(info));
    assert.equal(core.parseTheme(core.serializeTheme({...paper,background:uri})).background,uri);
  }
  assert.equal(core.backgroundInfo(null),null);
});
test('bounded header probe rejects large image dimensions before a browser decode',()=>{
  for(const name of Object.keys(raster)){
    const bytes=Buffer.from(raster[name],'base64');
    const expected=name==='progressive'?'jpeg':name;
    assert.deepEqual(core.sourceImageInfo(bytes),{mime:'image/'+expected,width:3,height:5},name);
  }
  const biased=Buffer.from(PNG.subarray(0,24));
  biased.writeUInt32BE(8193,16);
  throws(()=>core.sourceImageInfo(biased),'background-too-large');
  biased.writeUInt32BE(5000,16);biased.writeUInt32BE(5000,20);
  throws(()=>core.sourceImageInfo(biased),'background-too-large');
  throws(()=>core.sourceImageInfo(Buffer.alloc(core.MAX_SOURCE_HEADER+1)),'invalid-background');
  throws(()=>core.sourceImageInfo(Buffer.from('<svg></svg>')),'invalid-background');
});
test('reject URL-based assets, base64 aliases, malformed raster and animation',()=>{
  for(const bad of [
    'https://example.test/demo.jpg','blob:https://example.test/abc',
    'data:image/svg+xml;base64,PHN2Zy8+',
    'data:image/gif;base64,'+raster.png,'data:image/jpg;base64,'+raster.jpeg,
    data('png',Buffer.from(raster.jpeg,'base64')),
    data('png',PNG.subarray(0,33)),data('png',Buffer.concat([PNG,Buffer.from([1])])),
    data('png',insertPng('acTL',Buffer.alloc(8))),
    data('png',insertPng('zTXt',Buffer.alloc(8))),
    data('jpeg',Buffer.from(raster.jpeg,'base64').subarray(0,-2)),
    data('webp',WEBP.subarray(0,-1)),
    data('png')+'\n'
  ])throws(()=>core.normalizeBackground(bad),'invalid-background');
  const biased=Buffer.from(PNG);
  biased.writeUInt32BE(4097,16);
  throws(()=>core.backgroundInfo(data('png',biased)),'background-too-large');
  biased.writeUInt32BE(2049,16);biased.writeUInt32BE(2049,20);
  throws(()=>core.backgroundInfo(data('png',biased)),'background-too-large');
  const raw='QUJDREVGSElqa1hZaw==',noncanonical=raw.replace('aw==','ax==');
  throws(()=>core.backgroundInfo('data:image/png;base64,'+noncanonical),'invalid-background');
});
test('320 KiB accepted size remains below desktop native TXT transport cap',()=>{
  const n=core.MAX_IMAGE_BYTES-PNG.length-12;
  const wallpaper=data('png',insertPng('tEXt',Buffer.concat([Buffer.from('Caption\0'),Buffer.alloc(n-8,0x58)])));
  const larger=data('png',insertPng('tEXt',Buffer.alloc(n+1,0x58)));
  assert.equal(core.backgroundInfo(wallpaper).bytes,core.MAX_IMAGE_BYTES);
  const packed=core.serializeTheme({...midnight,background:wallpaper});
  assert.ok(Buffer.byteLength(packed,'utf8')<512*1024);
  assert.equal(core.parseTheme(packed).background,wallpaper);
  throws(()=>core.normalizeBackground(larger),'background-too-large');
});
test('profile IDs, names, count and aggregate wallpaper-byte budgets are bounded',()=>{
  const initial=core.normalizeState({active:paper});
  const first=core.saveProfile(initial,'theme001','Моя бумага',paper);
  assert.deepEqual(initial.profiles,[]);
  assert.equal(first.active.name,'Paper');
  assert.equal(first.profiles[0].theme.name,'Моя бумага');
  const second=core.saveProfile(first,'theme001','Следующая',midnight);
  assert.equal(second.profiles.length,1);
  assert.equal(second.profiles[0].theme.colors.base,midnight.colors.base);
  assert.equal(second.profiles[0].name,'Следующая');
  assert.equal(core.removeProfile(second,'theme001').profiles.length,0);
  throws(()=>core.makeProfile('abc\n','Unsafe',paper));
  throws(()=>core.makeProfile('../path','Unsafe',paper));
  throws(()=>core.normalizeState({profiles:[second.profiles[0],second.profiles[0]]}));
  throws(()=>core.normalizeState({profiles:Array(1)}));
  const profiles=Array.from({length:core.MAX_PROFILES+1},(_,i)=>core.makeProfile('p'+i,'Preset '+i,paper));
  throws(()=>core.normalizeState({profiles}),'profile-limit');
  const wallpaper=data('png',insertPng('tEXt',Buffer.alloc(core.MAX_IMAGE_BYTES-PNG.length-12,0x58)));
  const backgroundTheme={...midnight,background:wallpaper};
  const wallpapers=Array.from({length:7},(_,i)=>core.makeProfile('wall'+i,'Theme '+i,backgroundTheme));
  assert.equal(core.normalizeState({profiles:wallpapers.slice(0,6)}).profiles.length,6);
  throws(()=>core.normalizeState({profiles:wallpapers}),'profile-background-budget');
  throws(()=>core.normalizeState({active:backgroundTheme,profiles:wallpapers.slice(0,6)}),'profile-background-budget');
});


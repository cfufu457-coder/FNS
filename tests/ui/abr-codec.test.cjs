/* Independently constructed sampled-tip ABR byte fixtures. No Adobe assets. */
const assert = require('node:assert/strict');
const {createHash} = require('node:crypto');
const fs = require('node:fs');
const {test} = require('node:test');
const codec = require('../../assets/abr-codec.js');
const {limits,parse} = codec;
const concat=(...pieces)=>Buffer.concat(pieces.map(p=>Buffer.from(p)));
function be16(v){const b=Buffer.alloc(2);b.writeUInt16BE(v);return b;}
function be32(v){const b=Buffer.alloc(4);b.writeUInt32BE(v>>>0);return b;}
function pad(b){return concat(b,Buffer.alloc((4-b.length%4)%4));}
const frame=b=>concat(be32(b.length),b);
function section(key,payload){return concat('8BIM',key,be32(payload.length),pad(payload));}
function pix({w=3,h=2,depth=8,mode=0,data=[0,63,255,255,255,25]}={}){
  return concat(be32(-4),be32(-8),be32(-4+h),be32(-8+w),be16(depth),[mode],data);
}
function modernItem(minor,pixels,id='f123a456-78c9-4000-8444-555555555555'){
  const identifier=Buffer.from(id);
  return pad(frame(concat([identifier.length],identifier,Buffer.alloc(minor===1?10:264),pixels)));
}
function modern(major,minor,items){
  return concat(be16(major),be16(minor),section('desc',Buffer.from([1,2,3])),section('samp',concat(...items)));
}
function utf16be(text){const bytes=Buffer.from(text,'utf16le').swap16();return concat(be32(bytes.length/2),bytes);}
function legacy(major,name,pixels){
  const prefix=concat(Buffer.alloc(6),major===2?utf16be(name):[],Buffer.alloc(9));
  return concat(be16(major),be16(2),be16(1),frame(Buffer.alloc(14)),be16(2),frame(concat(prefix,pixels)));
}
function compact(dims,mode,pixels){return pix({...dims,mode,data:pixels});}
const sha=x=>createHash('sha256').update(x).digest('hex');

test('modern v6/v10 raw alpha: both subversions, independent sample widths and nonzero cursor offset',()=>{
  for(const major of [6,10])for(const minor of [1,2]){
    const bytes=modern(major,minor,[modernItem(minor,pix()),modernItem(minor,pix({w:1,h:2,data:[100,200]}),'short-id')]);
    const padded=concat([99,98],bytes,[97,96]);
    const result=parse(padded.subarray(2,padded.length-2));
    assert.deepEqual([result.version,result.revision,result.skipped],[major,minor,0]);
    assert.deepEqual(result.brushes.map(b=>[b.width,b.height,[...b.alpha]]),[[3,2,[0,63,255,255,255,25]],[1,2,[100,200]]]);
    bytes.fill(0);padded.fill(0);
    assert.deepEqual([...result.brushes[0].alpha],[0,63,255,255,255,25]);
  }
});

test('PackBits supports literal, run and no-op commands without crossing rows',()=>{
  const data=concat(be16(5),be16(3),[128,2,0,63,255],[254,200,128]);
  const rgb=compact({w:3,h:2},1,data);
  const ab=Uint8Array.from(modern(10,2,[modernItem(2,rgb)])).buffer;
  assert.deepEqual([...parse(ab).brushes[0].alpha],[0,63,255,200,200,200]);
  for(const data of [
    concat(be16(3),be16(3),[253,8,128],[254,8,128]),
    concat(be16(3),be16(3),[1,8,8],[254,8,128]),
    concat(be16(3),be16(3),[2,8,8],[254,8,128]),
    concat(be16(2),be16(65535),[254,8],[254,8])
  ])assert.throws(()=>parse(modern(6,1,[modernItem(1,compact({w:3,h:2},1,data))])),/Corrupt ABR/);
});

test('legacy v1/v2 sampled records ignore computed tips and sanitize short display names',()=>{
  const v1=parse(legacy(1,'',pix()));
  assert.equal(v1.skipped,1);
  assert.equal(v1.brushes[0].name,undefined);
  const v2=parse(legacy(2,'  Кисть\u202e №1\u0000 ',pix()));
  assert.equal(v2.brushes[0].name,'Кисть №1');
  assert.deepEqual([...v2.brushes[0].alpha],[0,63,255,255,255,25]);
});

test('unsupported depths can be skipped inside a valid mixed pack',()=>{
  const deep=modernItem(1,pix({depth:16}));
  const ink=modernItem(1,pix());
  const mixed=parse(modern(6,1,[deep,ink]));
  assert.equal(mixed.brushes.length,1);assert.equal(mixed.skipped,1);
  assert.throws(()=>parse(modern(6,1,[deep])),/Unsupported ABR/);
  assert.throws(()=>parse(modern(12,1,[ink])),/Unsupported ABR/);
  assert.throws(()=>parse(modern(6,3,[ink])),/Unsupported ABR/);
  assert.throws(()=>parse('not bytes'),TypeError);
});

test('file, entry, count and pixel budgets fail before unbounded reads or writes',()=>{
  const ink=modernItem(1,pix());
  const source=modern(6,1,[ink]);
  assert.throws(()=>parse(new Uint8Array(limits.fileBytes+1)),/exceeds local limits/);
  assert.throws(()=>parse(modern(6,1,Array(513).fill(ink))),/exceeds local limits/);
  assert.throws(()=>parse(modern(6,1,[modernItem(1,pix({w:limits.maxSide+1}))])),/Unsupported ABR/);
  assert.throws(()=>parse(source.subarray(0,source.length-8)),/Corrupt ABR/);
  assert.throws(()=>parse(modern(6,1,[be32(0xffffffff)])),/Corrupt ABR/);
  assert.throws(()=>parse(modern(6,1,[modernItem(1,pix({w:0}))])),/Corrupt ABR/);
  const trunc=modern(6,1,[modernItem(1,pix({data:[1,2]}))]);
  assert.throws(()=>parse(trunc),/Corrupt ABR/);
});

test('large packs return the validated true first page and exact remaining count',()=>{
  const make=i=>modernItem(1,pix({w:1,h:1,data:[i]}));
  const count=148,items=Array.from({length:count},(_,i)=>make(i));
  items.splice(1,0,modernItem(1,pix({depth:16})));
  const first=parse(modern(6,1,items));
  assert.deepEqual(first.brushes.map(b=>b.alpha[0]),Array.from({length:limits.maxBrushes},(_,i)=>i));
  assert.equal(first.truncated,true);
  assert.deepEqual([first.total,first.remaining,first.skipped,first.scanned],[count,count-limits.maxBrushes,1,count+1]);
  const exact=parse(modern(6,1,Array.from({length:limits.maxBrushes},(_,i)=>make(i))));
  assert.equal(exact.truncated,false);
  assert.equal(exact.remaining,0);
  // Still verify deferred Raw/RLE boundaries rather than accepting a damaged tail.
  assert.throws(()=>parse(modern(6,1,[...items,modernItem(1,pix({data:[1,2]}))])),/Corrupt ABR/);
  assert.throws(()=>parse(modern(6,1,[...items,be32(0xffffffff)])),/Corrupt ABR/);
  const packed=compact({w:3,h:2},1,concat(be16(2),be16(2),[253,8],[254,8]));
  assert.throws(()=>parse(modern(6,1,[...items,modernItem(1,packed)])),/Corrupt ABR/);
});

test('alpha cap preserves prefix even if a later smaller sample would fit',()=>{
  const side=limits.maxSide;
  const large=modernItem(1,pix({w:side,h:side,data:Buffer.alloc(side*side)}));
  const almost=modernItem(1,pix({w:side,h:side-1,data:Buffer.alloc(side*(side-1))}));
  const after=modernItem(1,pix());
  const first=parse(modern(6,1,[large,almost,large,after]));
  assert.deepEqual(first.brushes.map(b=>b.height),[side,side-1]);
  assert.equal(first.truncated,true);
  assert.deepEqual([first.total,first.remaining,first.scanned],[4,2,4]);
});

// Optional interoperability fixture provided by the caller, never fetched by tests.
if(process.env.FNS_ABR_FIXTURE)test('externally authored Photoshop brush',()=>{
  const bytes=fs.readFileSync(process.env.FNS_ABR_FIXTURE);
  const doc=parse(bytes);
  assert.ok(doc.brushes.some(b=>b.alpha.some(x=>x>0)&&b.alpha.some(x=>x<255)));
  console.log('Photoshop fixture SHA256',sha(bytes),'version',doc.version,doc.revision,
    'samples',doc.brushes.length,'of',doc.total, 'first mask',sha(doc.brushes[0].alpha));
});

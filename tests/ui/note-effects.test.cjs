const assert = require('node:assert/strict');
const {test} = require('node:test');
const {apply,effects,limits} = require('../../assets/note-effects.js');

const image=(width,height,data)=>({width,height,data:Uint8Array.from(data)});
const channel=(value,i=3)=>Array.from(value.data).filter((_,k)=>k%4===i);
const rgba=(src,effect)=>[...apply(src,effect).data];

test('point effects return a fresh array, change only color and keep transparent pixels',()=>{
  const src=image(3,1,[10,20,30,7,255,1,100,255,113,70,44,0]);
  const original=[...src.data];
  const output=apply(src,{kind:'invert'});
  assert.equal(output.width,3);assert.equal(output.height,1);
  assert.ok(output.data instanceof Uint8ClampedArray);
  assert.deepEqual([...output.data],[245,235,225,7,0,254,155,255,113,70,44,0]);
  assert.deepEqual([...src.data],original);
  output.data[0]=0;assert.equal(src.data[0],10);
  for(const kind of ['invert','grayscale','brightness','contrast','saturation','hue'])
    assert.deepEqual(channel(apply(src,{kind})),[7,255,0]);
});

test('luma grayscale, hue rotation and adjustable channels behave in sRGB',()=>{
  const src=image(3,1,[255,0,0,80,0,255,0,100,0,0,255,120]);
  const gray=[54,54,54,80,182,182,182,100,18,18,18,120];
  assert.deepEqual(rgba(src,{kind:'grayscale'}),gray);
  assert.deepEqual(rgba(src,{kind:'saturation',amount:-100}),gray);
  assert.deepEqual(rgba(src,{kind:'hue',amount:120}),[0,255,0,80,0,0,255,100,255,0,0,120]);
  assert.deepEqual(rgba(src,{kind:'hue',amount:-120}),[0,0,255,80,255,0,0,100,0,255,0,120]);
  assert.deepEqual(rgba(src,{kind:'brightness',amount:20}),[255,51,51,80,51,255,51,100,51,51,255,120]);
  assert.deepEqual(rgba(src,{kind:'contrast',amount:-100}),[128,128,128,80,128,128,128,100,128,128,128,120]);
  for(const kind of ['brightness','contrast','saturation','hue'])
    assert.deepEqual(rgba(src,{kind,amount:0}),[...src.data]);
});

test('blur and pixelation do not mix the hidden green/blue of transparent pixels',()=>{
  const src=image(3,1,[0,255,0,0,255,0,0,255,0,0,255,0]);
  for(const effect of [{kind:'blur',amount:1},{kind:'pixelate',amount:3}]){
    assert.deepEqual(rgba(src,effect),[0,0,0,0,255,0,0,255,0,0,0,0]);
    const alpha=effect.kind==='blur'?[128,85,128]:[85,85,85];
    assert.deepEqual(rgba(src,{...effect,lockAlpha:false}),alpha.flatMap(a=>[255,0,0,a]));
  }
});

function reference(src,{kind,amount,lockAlpha}){
  const out=new Uint8ClampedArray(src.data.length),{width:w,height:h,data}=src;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    const box=kind==='blur'?[x-amount,y-amount,x+amount+1,y+amount+1]:[
      Math.floor(x/amount)*amount,Math.floor(y/amount)*amount,
      (Math.floor(x/amount)+1)*amount,(Math.floor(y/amount)+1)*amount];
    let count=0,a=0,r=0,g=0,b=0;
    for(let row=Math.max(0,box[1]);row<Math.min(h,box[3]);row++)
      for(let col=Math.max(0,box[0]);col<Math.min(w,box[2]);col++){
        const i=(row*w+col)*4,s=data[i+3];
        count++;a+=s;r+=data[i]*s;g+=data[i+1]*s;b+=data[i+2]*s;
      }
    const i=(y*w+x)*4;
    out[i+3]=lockAlpha?data[i+3]:a/count;
    if(out[i+3]&&a){out[i]=r/a;out[i+1]=g/a;out[i+2]=b/a;}
  }
  return out;
}

test('optimized filters match a direct premultiplied reference including ragged edges',()=>{
  for(const [w,h] of [[1,1],[9,1],[1,9],[7,4],[12,11]]){
    const src=image(w,h,Array.from({length:w*h*4},(_,i)=>(i*i*113+i*47)&255));
    const original=new Uint8Array(src.data);
    for(const [kind,amount] of [['blur',1],['blur',3],['blur',8],['pixelate',2],['pixelate',5],['pixelate',32]])
      for(const lockAlpha of [true,false]){
        const effect={kind,amount,lockAlpha};
        assert.deepEqual(apply(src,effect).data,reference(src,effect),JSON.stringify({w,h,...effect}));
        assert.deepEqual(src.data,original);
      }
  }
});

test('effect names, dimensions, filter amount and alpha flags are bounded',()=>{
  const src=image(1,1,[255,0,0,255]);
  for(const options of [{kind:'noise'},{kind:'constructor'},{kind:'blur',amount:9},
    {kind:'blur',amount:1.5},{kind:'pixelate',amount:1},{kind:'contrast',amount:Infinity},
    {kind:'hue',amount:-181},{kind:'brightness',amount:'7'},{kind:'blur',lockAlpha:'false'}])
    assert.throws(()=>apply(src,options));
  assert.throws(()=>apply({...src,width:limits.maxSide+1},{kind:'invert'}),RangeError);
  assert.throws(()=>apply({...src,height:-1},{kind:'invert'}),RangeError);
  assert.throws(()=>apply({...src,data:new Float32Array(4)},{kind:'invert'}),TypeError);
  assert.throws(()=>apply({...src,data:src.data.subarray(0,3)},{kind:'invert'}),TypeError);
  assert.equal(Object.isFrozen(effects),true);
  assert.equal(Object.isFrozen(effects.blur),true);
});

const assert=require('node:assert/strict');
const test=require('node:test');
const {clean,segment,flood}=require('../../assets/stamp-tools.js');

test('strict canonical grayscale stamp data only',()=>{
  assert.deepEqual(clean({w:1,h:2,a:'AH8='}),{w:1,h:2,a:'AH8='});
  for(const sample of [
    {w:0,h:1,a:''},{w:49,h:1,a:'AQ=='},{w:1,h:1,a:'AQ'},
    {w:1,h:1,a:'AR=='},{w:1,h:1,a:'AA=='},{w:1,h:1,a:'AQ==',url:'https://invalid/'},
    {w:1,h:2,a:'AQ=='},{w:'1',h:1,a:'AQ=='},{w:1,h:1,a:'!Q=='}
  ])assert.equal(clean(sample),null);
});

test('brush spacing uses length across events and clipping limits work',()=>{
  const points=[];
  let carry=segment({x:0,y:0,pressure:.2},{x:7,y:0,pressure:.4},20,25,0,(x,y,p)=>points.push([x,y,p]));
  carry=segment({x:7,y:0,pressure:.4},{x:14,y:0,pressure:.8},20,25,carry,(x,y,p)=>points.push([x,y,p]));
  assert.deepEqual(points.map(p=>p[0]),[5,10]);assert.equal(carry,4);
  let count=0;segment({x:0,y:0},{x:1e6,y:1e6},20,5,0,()=>count++,17);
  assert.equal(count,17);
});

test('four-connected alpha flood does not leak through a closed border',()=>{
  const image={width:5,height:5,data:new Uint8ClampedArray(100)};
  const put=(x,y,c)=>image.data.set(c,(y*5+x)*4);
  const px=(x,y)=>[...image.data.slice((y*5+x)*4,(y*5+x)*4+4)];
  for(let i=1;i<=3;i++){put(i,1,[5,5,5,255]);put(i,3,[5,5,5,255]);put(1,i,[5,5,5,255]);put(3,i,[5,5,5,255]);}
  assert.equal(flood(image,2,2,[255,0,0,255]),true);
  assert.deepEqual(px(2,2),[255,0,0,255]);assert.deepEqual(px(0,0),[0,0,0,0]);
  assert.deepEqual(px(1,2),[5,5,5,255]);
  assert.equal(flood(image,2,2,[255,0,0,255]),false);
});

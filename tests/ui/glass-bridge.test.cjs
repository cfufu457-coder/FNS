/* node --test tests/ui/glass-bridge.test.cjs */
const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const src=fs.readFileSync(require.resolve('../../assets/bridge.js'),'utf8');

function bridge(postMessage){
  const window=postMessage?{__fnsAndroid:{postMessage}}:{};
  vm.runInNewContext(src,{window,setTimeout,clearTimeout,console});
  return window;
}
test('only strict booleans and bounded integers cross the glass bridge',async()=>{
  const packets=[];
  const w=bridge(raw=>{
    const p=JSON.parse(raw);packets.push(p);
    queueMicrotask(()=>w.__fnsReply(p.id,true,{supported:true,enabled:p.data.enabled,blur:false}));
  });
  let changes=0;w.fnsWin.onGlassChanged(()=>changes++);
  w.__fnsEvent('glassChanged');assert.equal(changes,1);
  for(const [enabled,blur,result] of [[true,32,32],[true,33,32],[false,-1,0],['true',3.3,0]]){
    const response=await w.fnsWin.setGlass(enabled,blur);
    assert.deepEqual(response,{supported:true,enabled:enabled===true,blur:false});
    const {cmd,data}=packets.at(-1);
    assert.equal(cmd,'glass');
    assert.deepEqual(data,{enabled:enabled===true,blur:result});
  }
  assert.equal((await bridge().fnsWin.setGlass(true,16)).supported,false);
});
test('native queue rejection must settle even a timeout-free export',async()=>{
  const w=bridge(()=>false);
  await assert.rejects(w.fnsWin.export('demo',{},'txt'),/queue busy/);
  await assert.rejects(w.fnsWin.setGlass(true,16),/queue busy/);
});

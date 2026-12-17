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
test('desktop acrylic can only be requested by strict Windows opt-in',async()=>{
  for(const platform of ['windows','linux','android']){
    const packets=[];
    const transport={postMessage(raw){
      const packet=JSON.parse(raw);
      packets.push(packet);
      window.__fnsReply(packet.id,true,{});
    }};
    const window=platform==='windows'?{chrome:{webview:transport}}:
      platform==='linux'?{webkit:{messageHandlers:{fns:transport}}}:{__fnsAndroid:transport};
    vm.runInNewContext(src,{window,setTimeout,clearTimeout,console,
      addEventListener(){},document:{addEventListener(){}}});
    assert.equal(window.fnsWin.platform,platform);
    for(const [enabled,desktop] of [[true,undefined],[true,false],[true,'true'],[true,1],
        [false,true],['true',true],[true,true]]){
      await window.fnsWin.setGlass(enabled,18,desktop);
      const {cmd,data}=packets.at(-1);
      const expected={enabled:enabled===true,blur:18};
      if(platform==='windows'&&enabled===true&&desktop===true)expected.desktop=true;
      assert.equal(cmd,'glass');
      assert.deepEqual(data,expected);
    }
  }
});

test('workspace sanitizer keeps only known local backgrounds and affirmative frost consent',()=>{
  const window={};
  vm.runInNewContext(fs.readFileSync(require.resolve('../../assets/sanitize.js'),'utf8'),{window});
  const clean=settings=>window.fnsClean.db({boards:[],settings}).settings;
  for(const backgroundPreset of ['arctic','dunes','tide','moss','orbit','twilight','desktop']){
    const saved=clean({backgroundPreset});
    assert.equal(saved.backgroundPreset,backgroundPreset);
    assert.ok(!Object.hasOwn(saved,'windowMaterialBackdrop'));
  }
  for(const invalid of ['','desktop ','DESKTOP','other',null,7,['desktop'],{desktop:true}]){
    assert.ok(!Object.hasOwn(clean({backgroundPreset:invalid}),'backgroundPreset'));
  }
  for(const [windowMaterial,windowMaterialBackdrop] of [['solid',true],['frosted','true'],
      ['frosted',1],['frosted',false],['frosted',true]]){
    const saved=clean({backgroundPreset:'desktop',windowMaterial,windowMaterialBackdrop});
    assert.equal(Object.hasOwn(saved,'windowMaterialBackdrop'),
      windowMaterial==='frosted'&&windowMaterialBackdrop===true);
  }
});

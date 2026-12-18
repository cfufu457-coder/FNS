/* Desktop CSS policy regression: stale frosted preferences cannot tint the shell. */
'use strict';
const assert=require('node:assert/strict'),path=require('node:path'),{chromium}=require('playwright');
const source=`
<style>
body{margin:0}.atlas #wrap{position:relative;width:100vw;height:540px}
body.atlas:not(.fns-phone) #hubTop #atlasBrowser{display:none}
html[data-fns-material=frosted] body.atlas #bgGrad::after{content:"";position:absolute;inset:0;background:repeating-linear-gradient(45deg,white,transparent 30px)}
#bgGrad{position:fixed;inset:0}.fns-canvas-module{position:absolute;left:45px;top:45px;padding:10px;background:#23252a}
#board .note{position:absolute;background:transparent;padding:10px}
</style>
<body class="atlas"><div id="bgGrad"></div><canvas id="bg"></canvas><div id="blurOverlay"></div>
<div id="hub"><div id="hubTop"><button id="atlasBrowser">Browser</button><button id="themeBtnHub" hidden>Settings</button></div><div id="atlasBlank"><p>Old note suggestion</p></div><button id="newBoard">New</button><button id="importBtn">Import</button><button id="linkBoards">Legacy edit links</button></div>
<section id="fnsNavigator"><button id="navToggle">Menu</button><button id="navNotes">Notes</button><button id="navToday" hidden>Today</button></section>
<div id="toolbar"><button id="home">Back</button><button id="atlasBoardBrowser"></button><button id="shareBtn">Share</button><button id="themeBtn" hidden>Settings</button><button id="add">Add note</button><button id="wipe">Wipe</button><button id="fnsDocBoard">Document export</button><span id="hint">Old note hint</span></div>
<div id="wrap"><div id="board"><svg id="lines"></svg><div class="note">Preserved legacy note</div></div><div id="fnsSketchTools">Draw</div><div class="fns-canvas-module">Drawing module</div></div>
<section id="themePanel"><h4 id="setT">Settings</h4><div class="tp-row"><div id="langSeg">Language</div></div><div class="tp-row"><input id="onTopToggle"></div><button id="workspaceExport">Backup</button><button id="workspaceImport">Restore</button><small id="workspaceTransferStatus" hidden></small></section></body>`;
(async()=>{
 const [bin,dir=path.join(__dirname,'../../assets')]=process.argv.slice(2);
 const browser=await chromium.launch({executablePath:bin||undefined});
 try{
  async function mount(platform){
   const p=await browser.newPage({viewport:{width:980,height:700}});await p.setContent(source);
   await p.evaluate(platform=>{
    window.fnsWin={native:true,platform};window.T=()=> 'Old note hint';
    const root=document.documentElement;root.lang='ru';root.dataset.fnsMaterial='frosted';root.dataset.fnsClear='';root.dataset.fnsNativeTransparent='';
   },platform);
   await p.addStyleTag({path:path.join(dir,'slim-desktop.css')});await p.addScriptTag({path:path.join(dir,'slim-desktop.js')});return p;
  }
  for(const platform of ['windows','linux']){
   const p=await mount(platform),q=id=>p.locator('#'+id);
   assert.ok(await p.evaluate(()=>document.documentElement.classList.contains('fns-slim-desktop')));
   for(const id of ['navToggle','navNotes','home','shareBtn','newBoard','importBtn','add','lines','langSeg','workspaceExport','workspaceImport','fnsSketchTools'])assert.ok(await q(id).isVisible(),id);
   for(const id of ['atlasBrowser','atlasBoardBrowser','themeBtn','themeBtnHub','navToday','linkBoards','wipe','fnsDocBoard','onTopToggle','blurOverlay'])assert.ok(!await q(id).isVisible(),id);
   assert.equal(await p.locator('.note').isVisible(),true);assert.equal(await p.locator('.note').textContent(),'Preserved legacy note');
   assert.equal(await q('atlasBrowser').getAttribute('aria-label'),'Браузер');assert.equal(await q('home').getAttribute('aria-label'),'Доски');
   assert.match(await q('hint').textContent(),/Правый клик/);
   assert.equal(await q('fnsSlimTransfer').locator('button').count(),2);
   assert.equal(await p.evaluate(()=>getComputedStyle(document.documentElement).backgroundColor),'rgb(22, 24, 30)');
   assert.equal(await q('wrap').evaluate(n=>getComputedStyle(n).isolation),'auto');
   assert.equal(await q('bgGrad').evaluate(n=>getComputedStyle(n,'::after').content),'none');
   assert.equal(await p.evaluate(()=>getComputedStyle(document.body,'::after').content),'none');
   assert.equal(await p.evaluate(()=>getComputedStyle(document.body).isolation),'isolate');
   await p.evaluate(()=>{document.documentElement.lang='en';document.getElementById('home').textContent='Legacy';});
   await p.waitForFunction(()=>document.getElementById('home').getAttribute('aria-label')==='Boards');
   await p.setViewportSize({width:320,height:660});assert.equal(await q('atlasBoardBrowser').isVisible(),false);assert.ok(await p.locator('.fns-canvas-module').isVisible());
   await p.close();
  }
  const android=await mount('android');assert.equal(await android.evaluate(()=>document.documentElement.classList.contains('fns-slim-desktop')),false);
  assert.ok(await android.locator('.note').isVisible());
  console.log('PASS Windows/Linux slim chrome, scoped opacity against stale frosted attributes, preserved visible notes without mutation, essential controls, English/Russian, 320px and Android unchanged.');
 }finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});

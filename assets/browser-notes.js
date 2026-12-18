/* The isolated browser has no bridge. Its native dialog queues plain user
   text; only the trusted FNS Android document can consume that durable queue. */
(() => {
  'use strict';
  if(window.fnsWin.desktopSlim)return;
  const android=window.fnsWin.platform==='android'&&
    location.origin==='https://appassets.androidplatform.net'&&location.pathname==='/index.html'&&
    !location.search&&!location.hash;
  const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const awaitingRender=new Set();
  let active=null,again=false,refreshTimer=null;
  function scheduleRefresh(delay=0){
    if(!awaitingRender.size||closing||refreshTimer!==null)return;
    refreshTimer=setTimeout(()=>{refreshTimer=null;refreshIfSafe();},delay);
  }
  function refreshIfSafe(){
    if(!awaitingRender.size||!started||closing||focusNote||
      drag||panDrag||hubPan||document.querySelector('.bcard.drag')||
      document.activeElement?.matches?.('input,textarea,select,[contenteditable="true"],[contenteditable="plaintext-only"]')||
      document.querySelector('dialog[open]'))return;
    // withFade finishes on a timer, not necessarily a DOM event. Only
    // retry while a native arrival is pending and the fade is still active.
    if(transitioning){scheduleRefresh(150);return;}
    if(hub.style.display!=='none')renderHub();
    else if(awaitingRender.has(state.id))render();
    if(window.fnsNavigator?.current()==='notes')window.fnsNavigator.sync();
    awaitingRender.clear();
  }
  function idsPresent(){
    const out=new Set();
    for(const b of db.boards)for(const n of b.notes)if(n.id.startsWith('fns-browser-'))out.add(n.id);
    return out;
  }
  function parse(raw){
    if(typeof raw!=='string'||raw.length>1350000)throw new Error('Invalid browser note queue');
    const arr=JSON.parse(raw);
    if(!Array.isArray(arr)||arr.length>16)throw new Error('Invalid browser note queue');
    const ids=new Set(),notes=[];
    for(const row of arr){
      if(!row||typeof row.id!=='string'||!uuid.test(row.id)||typeof row.text!=='string'||
        !row.text.length||row.text.length>2000)continue;
      const id='fns-browser-'+row.id.toLowerCase();
      if(ids.has(id))continue;
      ids.add(id);
      notes.push({id,queueId:row.id,text:row.text.replace(/[\uD800-\uDFFF]/gu,'\uFFFD').replace(/\r\n?/g,'\n')});
    }
    return notes;
  }
  async function fetchOnce(port){
    const raw=port.readBrowserNotes();
    if(raw==null)return; // Activity is still resuming, or no longer foreground.
    const rows=parse(raw);
    if(!rows.length)return;
    const present=idsPresent(),known=[];
    let changed=false,blockingError=null;
    for(const row of rows){
      if(present.has(row.id)){known.push(row);continue;}
      try{
        const boardId=window.fnsShortcuts.stageBrowserNote(row.id,row.text);
        if(!boardId)throw new Error('Лимит заметок достигнут');
        present.add(row.id);known.push(row);awaitingRender.add(boardId);changed=true;
      }catch(error){blockingError=error;break;}
    }
    if(changed)persistDb();
    if(known.length){
      // A repeated queue ID may denote an in-memory note from a failed save.
      // Do not ACK it simply because its deterministic ID already exists.
      await flushDb();
      const saved=idsPresent();
      const ids=known.filter(row=>saved.has(row.id)).map(row=>row.queueId);
      if(ids.length)port.ackBrowserNotes(JSON.stringify(ids));
      refreshIfSafe();
    }
    if(blockingError)throw blockingError;
  }
  function drain(){
    if(!android||!started||!db||closing)return Promise.resolve(false);
    const port=window.__fnsAndroid;
    if(typeof port?.readBrowserNotes!=='function'||typeof port?.ackBrowserNotes!=='function')return Promise.resolve(false);
    if(active){again=true;return active;}
    active=progress((async()=>{
      try{
        do {
          again=false;
          await fetchOnce(port);
        }while(again&&!closing);
        return true;
      }catch(error){
        if(!closing)showStorageError(error);
        return false;
      }finally{active=null;}
    })());
    return active;
  }
  if(android){
    window.fnsWin.onBrowserNote?.(drain);
    // Wait for the app's pointer handlers to release the drag before
    // replacing cards. A native delivery can arrive in the middle of one.
    for(const event of ['focusout','pointerup','pointercancel','lostpointercapture','close']){
      document.addEventListener(event,()=>scheduleRefresh(),true);
    }
    new MutationObserver(refreshIfSafe).observe(noteFocus,{attributes:true,attributeFilter:['class']});
  }
  Object.defineProperty(window,'fnsBrowserNotes',{value:Object.freeze({drain})});
})();

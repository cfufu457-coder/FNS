/* Note video is a native, profile-local attachment. The renderer never reads a
 * user path or sends file bytes in workspace JSON. Only trusted, clicked player
 * controls turn a validated marker into one same-origin media URL. */
(() => {
  'use strict';
  const desktop = ['windows','linux'].includes(window.fnsWin.platform);
  const local = {
    ru:{add:'Добавить видео',video:'Видео',play:'Смотреть',again:'Повторить',replace:'Заменить файл',
      remove:'Убрать видео',bad:'Видео недоступно: файл отсутствует или его кодек не поддерживается. Попробуй заменить файл.',
      fail:'Не удалось прикрепить видео. Выбери MP4 или WebM до 32 МиБ и проверь свободное место в хранилище FNS.',
      disk:'Видео хранится в этом профиле FNS. В JSON-копию входит только ссылка на него.',
      other:'Видео хранится в настольном профиле FNS и недоступно в этой версии.'},
    en:{add:'Add video',video:'Video',play:'Watch',again:'Retry',replace:'Replace file',
      remove:'Remove video',bad:'The video file is missing or uses an unsupported codec. Try replacing the file.',
      fail:'Could not attach the video. Choose MP4 or WebM up to 32 MiB and check available FNS storage.',
      disk:'Video is stored in this FNS profile. JSON backups keep only its reference.',
      other:'Video is stored in the FNS desktop profile and is unavailable in this version.'}
  };
  const labels = () => local[lang()] || local.en;
  const mounted = new WeakSet();
  let activePick = false, editorEpoch = 0;
  let notice;

  function descriptor(figure){
    return window.fnsClean.video({
      id:figure.dataset.videoId,mime:figure.dataset.videoMime,
      name:figure.dataset.videoName,size:figure.dataset.videoSize
    });
  }
  function editorMessage(text) {
    if(!notice){
      notice=document.createElement('p');notice.id='fnsVideoStatus';notice.setAttribute('role','status');
      notice.hidden=true;nfTools.after(notice);
    }
    notice.textContent=text;notice.hidden=!text;
  }
  function markerCount(root) {return root.querySelectorAll('figure.doc-video').length;}
  function markedHtml(html) {return /\bdata-video-id="video_[a-f0-9]{64}"/.test(html||'');}
  function captureRange() {
    const s=getSelection();
    if(!editorSelection(s))return null;
    const r=s.getRangeAt(0).cloneRange();
    r.collapse(false);
    const el=r.endContainer.nodeType===1?r.endContainer:r.endContainer.parentElement;
    const locked=el?.closest('[contenteditable=false]');
    if(locked&&nfEditor.contains(locked)){r.setStartAfter(locked);r.collapse(true);}
    return r;
  }
  function appendArtifact(figure) {
    const p=document.createElement('p');
    p.append(document.createElement('br'));
    const f=document.createDocumentFragment();f.append(figure,p);
    return f;
  }
  async function pick(replace=null) {
    if(!desktop||activePick||!focusNote||closing)return;
    const note=focusNote,board=db.boards.find(b=>b.notes.includes(note));
    if(!board||(!replace&&markerCount(nfEditor)>=32)){editorMessage(labels().fail);return;}
    const range=replace?null:captureRange(),epoch=editorEpoch;
    activePick=true;editorMessage('');
    const button=document.getElementById('noteVideoBtn');if(button)button.disabled=true;
    try{
      const payload=await window.fnsWin.pickNoteVideo();
      if(payload==null||closing||!db.boards.includes(board)||!board.notes.includes(note))return;
      const video=window.fnsClean.video(payload);
      if(!video)throw new Error('Invalid video attachment metadata');
      const marker=window.fnsClean.videoFigure(document,video);
      if(focusNote===note){
        if(replace){
          if(epoch!==editorEpoch||!nfEditor.contains(replace))return;
          dispose(replace);
          replace.replaceWith(marker);
        }else{
          if(markerCount(nfEditor)>=32)throw new Error('Too many note videos');
          let inserted=false;
          if(epoch===editorEpoch&&range&&nfEditor.contains(range.commonAncestorContainer)){
            nfEditor.focus({preventScroll:true});
            const s=getSelection();s.removeAllRanges();s.addRange(range);
            if(editorSelection(s)&&s.isCollapsed){
              const artifact=appendArtifact(marker.cloneNode(true));
              const div=document.createElement('div');div.append(artifact);
              inserted=document.execCommand('insertHTML',false,div.innerHTML);
            }
          }
          if(!inserted){nfEditor.append(appendArtifact(marker));focusEnd(nfEditor);}
        }
        populate();saveFocusNote();editorMessage(labels().disk);
      }else if(!replace){
        // A delayed picker reply belongs only to the original, still-existing note.
        const holder=document.createElement('template');holder.innerHTML=note.html||'';
        if(markerCount(holder.content)>=32)return;
        holder.content.append(appendArtifact(marker));note.html=holder.innerHTML;
        note.updated=Date.now();board.updated=note.updated;persistDb();
        if(state.id===board.id&&!focusNote)render();
      }
    }catch(error){
      if(focusNote===note&&epoch===editorEpoch)editorMessage(labels().fail);
    }finally{
      activePick=false;const current=document.getElementById('noteVideoBtn');if(current)current.disabled=false;
    }
  }

  function makeButton(text,fn){
    const button=document.createElement('button');button.type='button';button.textContent=text;
    button.addEventListener('click',fn);
    return button;
  }
  function dispose(figure){
    const player=figure.querySelector('video');
    if(player){player.pause();player.removeAttribute('src');player.load();player.remove();}
  }
  function populate(){
    const t=labels();
    for(const figure of nfEditor.querySelectorAll('figure.doc-video')){
      if(mounted.has(figure))continue;
      const item=descriptor(figure);if(!item)continue;mounted.add(figure);
      const actions=document.createElement('div');actions.className='fns-video-actions';
      const status=document.createElement('p');status.className='fns-video-play-status';status.setAttribute('role','status');
      status.textContent=desktop?'':t.other;status.hidden=desktop;
      const play=makeButton(t.play,()=>{
        dispose(figure);
        const player=document.createElement('video');player.controls=true;player.preload='none';
        player.playsInline=true;player.disablePictureInPicture=true;player.disableRemotePlayback=true;
        player.controlsList?.add('nodownload','noremoteplayback');
        player.setAttribute('aria-label',item.name||t.video);status.textContent='';status.hidden=true;
        play.hidden=true;
        player.addEventListener('error',()=>{
          if(!figure.contains(player))return;
          dispose(figure);status.textContent=t.bad;status.hidden=false;
          play.textContent=t.again;play.hidden=false;
        });
        figure.insertBefore(player,actions);
        player.src='./note-media/'+item.id;
        // Playback only follows this explicit click. If the browser denies
        // play(), its native controls still give the user a second chance.
        void player.play().catch(()=>{});
      });
      if(desktop)actions.append(play,makeButton(t.replace,()=>void pick(figure)));
      const remove=makeButton(t.remove,()=>{
        dispose(figure);figure.remove();saveFocusNote();
      });
      actions.append(remove);figure.append(actions,status);
    }
  }
  function open(){editorEpoch++;editorMessage('');populate();}
  function close(){
    editorEpoch++;editorMessage('');
    for(const figure of nfEditor.querySelectorAll('figure.doc-video'))dispose(figure);
  }
  function snapshot(root){
    if(!root.querySelector('figure.doc-video'))return root.innerHTML;
    const clone=root.cloneNode(true);
    for(const figure of clone.querySelectorAll('figure.doc-video')){
      const item=descriptor(figure);
      if(item)figure.replaceWith(window.fnsClean.videoFigure(document,item));
      else figure.remove();
    }
    return clone.innerHTML;
  }
  function badge(destination,note){
    if(!markedHtml(note.html)||window.fnsNoteMode?.isPresentation(note))return;
    const badge=document.createElement('span');badge.className='fns-video-badge';
    window.fnsIcons.set(badge,'video');badge.textContent=labels().video;
    destination.append(badge);
    return badge;
  }
  Object.defineProperty(window,'fnsNoteVideo',{value:Object.freeze({
    desktop,pick,open,close,snapshot,badge,label:()=>labels().add
  })});
})();

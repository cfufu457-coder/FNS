// A board thread is an undirected visual reference, not a payload port.
// Notes keep the original note-only graph. Module-inclusive threads belong
// to this board (never to the module, so unmounted/unknown kinds retain them).
function referenceBoard(){return state.id && db?.boards.find(b=>b.id===state.id);}
function referenceHint(){
  return ({
    ru:'Нажми две карточки: заметки или модули. Повтори пару, чтобы убрать связь.',
    en:'Click two notes or modules to link them. Click the same pair again to unlink.',
    be:'Націсні дзве карткі: нататкі або модулі. Паўтары пару, каб прыбраць сувязь.',
    de:'Zwei Notizen oder Module anklicken. Zum Trennen dasselbe Paar erneut anklicken.',
    fr:'Clique sur deux notes ou modules. Répète la paire pour retirer le lien.',
    zh:'先后点击两个笔记或模块以连线，再次点击同一对即可取消。',
    hi:'जोड़ने के लिए दो नोट या मॉड्यूल चुनें। हटाने के लिए वही जोड़ी फिर चुनें।',
    ja:'メモまたはモジュールを2つ選択して接続します。同じ組を再度選ぶと解除します。'
  })[lang()] || T('hintLink');
}
function clearThreadPick(){
  linkFrom=null;
  wrap.querySelectorAll('.note.selected,.fns-thread-source').forEach(el=>el.classList.remove('selected','fns-thread-source'));
}
function pruneReferences(b){
  if(!Array.isArray(b?.referenceLinks))return;
  const ids=new Set([...(b.notes||[]), ...(b.modules||[])].map(item=>String(item.id)));
  b.referenceLinks=b.referenceLinks.filter(([a,c])=>ids.has(a)&&ids.has(c));
  if(!b.referenceLinks.length)delete b.referenceLinks;
  if(state.id===b.id && linkFrom&&!ids.has(String(linkFrom)))clearThreadPick();
}
function pickThreadEnd(id,el){
  const b=referenceBoard();if(!b)return;
  if(!linkFrom){linkFrom=id;el.classList.add(el.matches('.note')?'selected':'fns-thread-source');return;}
  const a=linkFrom;clearThreadPick();if(a===id)return;
  const withModule=b.modules?.some(m=>m.id===a||m.id===id);
  const edges=withModule?(b.referenceLinks||=[]):state.links;
  const i=edges.findIndex(([p,q])=>(p===a&&q===id)||(p===id&&q===a));
  if(i>=0)edges.splice(i,1);
  else if(withModule&&edges.length>=1024){hint.textContent=lang()==='ru'?'Лимит связей модулей: 1024':'Module thread limit: 1024';return;}
  else edges.push([a,id]);
  if(withModule&&!edges.length)delete b.referenceLinks;
  markDirty();save();drawLinks();
}
// Consume the *whole* activation, including the click generated after a
// prevented pointerdown: selecting the second endpoint must not open its app.
function threadModuleTarget(e){return linkMode && e.target.closest?.('.fns-canvas-module[data-module-id]');}
wrap.addEventListener('pointerdown',e=>{
  const card=threadModuleTarget(e);if(!card||e.button!==0||!e.isPrimary)return;
  e.preventDefault();e.stopImmediatePropagation();
  if(!drag&&!panDrag&&!canvasModulesController?.owns())pickThreadEnd(card.dataset.moduleId,card);
},true);
for(const event of ['click','dblclick']){
  wrap.addEventListener(event,e=>{
    const card=threadModuleTarget(e);if(!card||e.button!==0)return;
    e.preventDefault();e.stopImmediatePropagation();
    if(event==='click'&&e.detail===0)pickThreadEnd(card.dataset.moduleId,card);
  },true);
}

/* Local layer effects. No preview mutates the layer; only Apply is undoable. */
(() => {
  'use strict';
  if(window.fnsWin.desktopSlim)return; // Desktop documents will return as modules.
  const effects = [
    ['grayscale','Чёрно-белый','Grayscale'], ['invert','Инверсия','Invert'],
    ['brightness','Яркость','Brightness','%'],
    ['contrast','Контраст','Contrast','%'],
    ['saturation','Насыщенность','Saturation','%'],
    ['hue','Цветовой тон','Hue','°'],
    ['blur','Размытие','Blur','px'],
    ['pixelate','Пикселизация','Pixelate','px']
  ];
  const ru={heading:'Фильтры',effect:'Эффект',amount:'Сила',alpha:'Сохранять прозрачность',apply:'Применить',target:'К активному слою. Если есть выделение, только к нему.',done:'Фильтр применён.',noop:'Нет изменений. Проверь слой, выделение и силу фильтра.',error:'Не удалось применить фильтр.'};
  const en={heading:'Filters',effect:'Effect',amount:'Amount',alpha:'Preserve transparency',apply:'Apply',target:'Active layer only. If there is a selection, only that area is changed.',done:'Filter applied.',noop:'No change. Check the layer, selection and filter amount.',error:'Could not apply the filter.'};
  const node=(name,id)=>{const a=document.createElement(name);if(id)a.id=id;return a;};
  const setText=(a,text)=>{if(a.textContent!==text)a.textContent=text;};
  function tap(button,run){
    let press=null,lastTouch=-Infinity;
    button.addEventListener('pointerdown',e=>{
      if(e.isPrimary&&e.pointerType==='touch')press={id:e.pointerId,x:e.clientX,y:e.clientY};
    });
    button.addEventListener('pointercancel',e=>{if(press?.id===e.pointerId)press=null;});
    button.addEventListener('pointerup',e=>{
      if(press?.id!==e.pointerId)return;
      const a=press;press=null;
      const r=button.getBoundingClientRect();
      if(Math.hypot(e.clientX-a.x,e.clientY-a.y)>12||e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)return;
      lastTouch=performance.now();run();
    });
    button.addEventListener('click',e=>{
      if(e.detail&&performance.now()-lastTouch<500&&(e.pointerType==='touch'||e.sourceCapabilities?.firesTouchEvents))return;
      run();
    });
  }
  function mount(){
    const slot=document.getElementById('fnsNoteDrawExtraTools');
    if(!slot||!window.fnsNoteEffects?.apply||!window.fnsNoteDraw?.editActive)return;
    const old=slot.querySelector('#fnsNoteDrawFilterBox');
    if(old){old.open=false;old.dispatchEvent(new Event('fns-filter-reset'));return;}
    const section=node('details','fnsNoteDrawFilterBox'),summary=node('summary');
    const tools=node('div','fnsNoteDrawFilterTools'),apply=node('button','fnsNoteDrawEffectApply');
    const effect=node('select','fnsNoteDrawEffect'), amount=node('input','fnsNoteDrawEffectAmount');
    const alpha=node('input','fnsNoteDrawEffectAlpha'), strength=node('output','fnsNoteDrawEffectValue');
    const hint=node('p','fnsNoteDrawEffectHint'), status=node('output','fnsNoteDrawEffectStatus');
    const name=node('span'),size=node('span'),transparency=node('span');
    const effectLabel=node('label'),amountLabel=node('label','fnsNoteDrawEffectAmountLabel'),alphaLabel=node('label','fnsNoteDrawEffectAlphaLabel');
    let active=effects[0], messages=en, code='';
    effectLabel.htmlFor=effect.id;amountLabel.htmlFor=amount.id;alphaLabel.htmlFor=alpha.id;
    strength.setAttribute('for',amount.id); strength.setAttribute('aria-hidden','true');
    status.setAttribute('role','status');status.setAttribute('aria-live','polite');
    amount.type='range';alpha.type='checkbox';alpha.checked=true;apply.type='button';
    apply.setAttribute('aria-describedby',hint.id);
    effectLabel.append(name,effect);amountLabel.append(size,amount,strength);alphaLabel.append(alpha,transparency);
    for(const [kind] of effects)effect.add(new Option('',kind));
    tools.append(effectLabel,amountLabel,alphaLabel,apply,hint,status);section.append(summary,tools);slot.append(section);
    const language=()=>{
      const russian=document.documentElement.lang.toLowerCase().split('-')[0]==='ru';
      messages=russian?ru:en;
      [summary,name,size,transparency,apply,hint].forEach((a,i)=>setText(a,messages[['heading','effect','amount','alpha','apply','target'][i]]));
      for(let i=0;i<effects.length;i++)setText(effect.options[i],effects[i][russian?1:2]);
      status.textContent=messages[code]||'';
    };
    const showStatus=k=>{code=k;status.textContent=messages[k]||'';};
    const showValue=()=>{
      const value=Number(amount.value);
      const label=active[3]==='px'?amount.value+' px':(value>0?'+':'')+amount.value+active[3];
      strength.textContent=label;amount.setAttribute('aria-valuetext',label);
    };
    const select=()=>{
      active=effects.find(e=>e[0]===effect.value)||effects[0];
      const range=window.fnsNoteEffects.effects[active[0]], adjustable=range!==null;
      amountLabel.hidden=!adjustable; amount.disabled=!adjustable;
      alphaLabel.hidden=!['blur','pixelate'].includes(active[0]); alpha.disabled=alphaLabel.hidden;
      if(adjustable){amount.min=range.min;amount.max=range.max;amount.step=1;amount.value=range.value;showValue();}
      showStatus('');
    };
    const reset=()=>{effect.value=effects[0][0];alpha.checked=true;select();language();};
    section.addEventListener('fns-filter-reset',reset);
    effect.addEventListener('change',select); amount.addEventListener('input',()=>{showValue();showStatus('');});
    alpha.addEventListener('change',()=>showStatus(''));
    tap(apply,()=>{
      try{
        const changed=window.fnsNoteDraw.editActive(pixels=>window.fnsNoteEffects.apply(pixels,{
          kind:active[0],amount:amount.disabled?undefined:Number(amount.value),lockAlpha:alpha.disabled||alpha.checked
        }));
        showStatus(changed?'done':'noop');
      }catch(_){showStatus('error');}
    });
    new MutationObserver(language).observe(document.documentElement,{attributes:true,attributeFilter:['lang']});
    reset();
  }
  document.addEventListener('fns-note-draw-open',mount);
})();

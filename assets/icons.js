/* FNS Line. Original 24-unit drawings shared by desktop, Android and the editor.
   Only the fixed paths below become SVG. No glyph font, site requests or HTML
   inserted from notes. A mask inherits the host theme and leaves the hitbox alone. */
(() => {
  'use strict';
  const paths = {
    grid:'M5 3.5h4q1 0 1 1v5H4v-5q0-1 1-1ZM14 3.5h5q1 0 1 1v5h-6ZM4 14h6v6.5H5q-1 0-1-1ZM14 14h6v5.5q0 1-1 1h-5Z',
    board:'M5 4h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V6q0-2 2-2ZM9 4v16M13 8h4M13 12h2',
    folder:'M3 8V6q0-2 2-2h4l2.5 3H19q2 0 2 2v9q0 2-2 2H5q-2 0-2-2ZM3 10h18',
    note:'M6 3.5h12q2 0 2 2V14l-6.5 6.5H6q-2 0-2-2v-13q0-2 2-2ZM13.5 20.5V16q0-2 2-2H20M8 8h8M8 11.5h4',
    notes:'M3 16V5q0-2 2-2h10M9 7h10q2 0 2 2v10q0 2-2 2H9q-2 0-2-2V9q0-2 2-2ZM11 12h6M11 16h3',
    today:'M3 17h18M6 20.5h12M6.5 17a5.5 5.5 0 1 1 11 0M12 3.5V7M3.5 8.5 6 10.8M20.5 8.5 18 10.8',
    calendar:'M5.5 5h13A2.5 2.5 0 0 1 21 7.5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-11A2.5 2.5 0 0 1 5.5 5ZM8 3v4m8-4v4M3 10h18M8 14h1m4 0h3m-8 3h1',
    settings:'M3 7h3m5 0h10M3 17h10m5 0h3M6 7a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0ZM13 17a2.5 2.5 0 1 0 5 0 2.5 2.5 0 1 0-5 0Z',
    browser:'M20.8 12a8.8 8.8 0 1 1-17.6 0 8.8 8.8 0 1 1 17.6 0ZM3.5 12h17M12 3.2c-5.8 4.8-5.8 12.8 0 17.6 5.8-4.8 5.8-12.8 0-17.6Z',
    search:'M17 10.5A6.5 6.5 0 1 1 4 10.5a6.5 6.5 0 1 1 13 0ZM15.2 15.2l5.5 5.5',
    dots:'M4.6 11a1 1 0 1 0 .1 0ZM12 11a1 1 0 1 0 .1 0ZM19.4 11a1 1 0 1 0 .1 0Z',
    menu:'M4 5.5h16M4 12h12M4 18.5h16',
    'view-list':'M4 5.5h1.5M4 12h1.5M4 18.5h1.5M10 5.5h10M10 12h10M10 18.5h10',
    map:'M3 6a2.7 2.7 0 1 0 5.4 0A2.7 2.7 0 1 0 3 6ZM15.6 6a2.7 2.7 0 1 0 5.4 0A2.7 2.7 0 1 0 15.6 6ZM9.3 18a2.7 2.7 0 1 0 5.4 0A2.7 2.7 0 1 0 9.3 18ZM8.5 6h7M7 8.5l3.6 7M17 8.5l-3.6 7',
    link:'M8.2 9.2l4.8-4.8a4.6 4.6 0 1 1 6.5 6.5l-2.6 2.6M15.8 14.8 11 19.6a4.6 4.6 0 1 1-6.5-6.5l2.6-2.6M9 15l6-6',
    unlink:'M14 4.8a4.4 4.4 0 0 1 6.2 6.2l-3 3M10 19.2A4.4 4.4 0 0 1 3.8 13l3-3M5 4l14 16M10 4V2.5M4 9H2.5M14 20v1.5m6-6h1.5',
    plus:'M4.5 12h15M12 4.5v15',
    minus:'M4.5 12h15',
    close:'M6 6l12 12M18 6 6 18',
    check:'M4 12.5 9.5 18 20 6',
    left:'M15 5.5 8.5 12l6.5 6.5',
    right:'M9 5.5 15.5 12 9 18.5',
    back:'M20 12H4M10.5 5.5 4 12l6.5 6.5',
    forward:'M4 12h16M13.5 5.5 20 12l-6.5 6.5',
    launch:'M6 18 18 6M8 6h10v10',
    upload:'M12 15V3m-5 5 5-5 5 5M4 14v4q0 2 2 2h12q2 0 2-2v-4',
    download:'M12 3v12m-5-5 5 5 5-5M4 15v3q0 2 2 2h12q2 0 2-2v-3',
    export:'M12 5H6q-2 0-2 2v11q0 2 2 2h11q2 0 2-2v-6M11 13l9-9M14 4h6v6',
    pin:'M8 3.5h8M9 3.5l-1 7-3 3v1h14v-1l-3-3-1-7M12 15v6',
    trash:'M3.5 6h17M9 6V3.5h6V6M6 6l1 13q.1 1.5 1.5 1.5h7q1.4 0 1.5-1.5l1-13M10 10v6m4-6v6',
    edit:'M4 16 15.5 4.5q1.5-1.5 3 0l1 1q1.5 1.5 0 3L8 20l-5 1ZM13.5 6.5l4 4M4 16l4 4',
    help:'M20.8 12a8.8 8.8 0 1 1-17.6 0 8.8 8.8 0 1 1 17.6 0ZM9.3 9a2.8 2.8 0 1 1 4.4 2.4c-1.3.8-1.7 1.4-1.7 2.6m0 2.8v.3',
    book:'M12 6C9 4.3 6 4 3 5v14c3-1 6-.7 9 1 3-1.7 6-2 9-1V5c-3-1-6-.7-9 1Zm0 0v14',
    fit:'M3 9V4h5m8 0h5v5m0 6v5h-5m-8 0H3v-5M8 9h8v6H8Z',
    target:'M12 2.5v4m0 11v4M2.5 12h4m11 0h4M19 12a7 7 0 1 1-14 0 7 7 0 1 1 14 0ZM12 11a1 1 0 1 0 .1 0Z',
    reset:'M4 10a8.3 8.3 0 1 1 1.7 7.3M3.5 4.5v6h6',
    clear:'M20.5 12a8.5 8.5 0 1 1-17 0 8.5 8.5 0 1 1 17 0ZM6 18 18 6',
    expand:'M14 4h6v6M20 4l-7 7M10 20H4v-6M4 20l7-7',
    resize:'M5 20 20 5m-7 15 7-7',
    move:'M12 21V3M7 8l5-5 5 5M7 16l5 5 5-5',
    reminder:'M5 13V10a7 7 0 0 1 14 0v3l2 3v1H3v-1ZM10 20q2 2 4 0',
    alarm:'M20 13a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM12 8.5V13l3 1.5M3 6l3-3m12 0 3 3M7 19l-1.5 2M17 19l1.5 2',
    timer:'M20 13.5a8 8 0 1 1-16 0 8 8 0 1 1 16 0ZM9 2.5h6M12 3v2.5M18 8l2-2M12 13.5l3.25-3.25',
    photo:'M5.5 4h13Q21 4 21 6.5v11q0 2.5-2.5 2.5h-13Q3 20 3 17.5v-11Q3 4 5.5 4ZM3 16l5-5 5 5 3-3 5 5M15 7.5a1.2 1.2 0 1 0 .1 0Z',
    video:'M5 5h14q2 0 2 2v10q0 2-2 2H5q-2 0-2-2V7q0-2 2-2ZM10 8l6 4-6 4Z',
    paste:'M8 5H6q-2 0-2 2v12q0 2 2 2h12q2 0 2-2V7q0-2-2-2h-2M8 3h8v4H8ZM4 18l5-5 3 3 3-3 5 5M15 10h.2',
    diary:'M7 3h11q2 0 2 2v15H7a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3ZM4 17q0-2 3-2h13M9 7h6M9 10.5h3',
    todo:'M19 12v6q0 2-2 2H6q-2 0-2-2V6q0-2 2-2h9M9 11l3.5 3.5L21 6',
    box:'M6 4h12q2 0 2 2v12q0 2-2 2H6q-2 0-2-2V6q0-2 2-2Z',
    text:'M4.5 8V4h15v4M12 4v16M8 20h8',
    insert:'M7 3.5h10q3.5 0 3.5 3.5v10q0 3.5-3.5 3.5H7q-3.5 0-3.5-3.5V7q0-3.5 3.5-3.5ZM7.5 12h9M12 7.5v9',
    paper:'M6 3h13v18H6ZM3.5 7H8m-4.5 5H8m-4.5 5H8M12 7h3m-3 4h3',
    style:'M9 14 17 4q1-1 2 0l1 1q1 1 0 2l-10 8M9 14q-4-1-4.5 3c0 2-1 2.5-2 3 6 2 9-1 7.5-5ZM6 3v6M3 6h6',
    palette:'M20.5 11c0-4-4.2-7.5-8.5-7.5a8.5 8.5 0 0 0 0 17c2 0 2.5-1.5 1.7-3-1.1-2 .2-3.5 2.2-3.5h1Q20.5 14 20.5 11ZM7 11h.3M10 7.8h.3M15 8.5h.3',
    bold:'M7 4h6a4 4 0 0 1 0 8H7ZM7 12h7a4 4 0 0 1 0 8H7Z',
    italic:'M10 4h8M6 20h8M14.5 4l-5 16',
    underline:'M6 4v6a6 6 0 0 0 12 0V4M5 20h14',
    strike:'M17 7c-.6-2-2.5-3.2-5-3.2-3.1 0-5.1 1.4-5.1 3.9 0 2.3 1.3 3.3 5.1 4.3 3.5.9 5.2 1.7 5.2 4.3s-2.1 4-5.2 4-4.8-1.3-5.5-3.7M3 12h18',
    h1:'M3.5 5v14M13 5v14M3.5 12H13M17 12l3-2v9',
    h2:'M3 5v14M12 5v14M3 12h9M16 12a2.5 2.5 0 0 1 5 0c0 2-3 3.5-5 7h5',
    'align-left':'M4 5h16M4 10h10M4 15h16M4 20h10',
    'align-center':'M4 5h16M7 10h10M4 15h16M7 20h10',
    'align-right':'M4 5h16M10 10h10M4 15h16M10 20h10',
    larger:'M2.5 19 8.7 5 15 19M5 14h7.5M15 7h6m-3-3v6',
    smaller:'M2.5 19 8.7 5 15 19M5 14h7.5M15 7h6',
    ink:'M5 16 12 3l7 13M8 12h8M4 20h16',
    marker:'M8 11l9-9 5 5-9 9-5-5ZM9 12l-4 4 3 3 4-4M3 21h15',
    divider:'M3 12h18M8 6h8m-8 12h8',
    quote:'M10 7H4v6h5q0 4-4 5M20 7h-6v6h5q0 4-4 5',
    bullets:'M4 5.5h.5M4 12h.5M4 18.5h.5M9 5.5h11M9 12h11M9 18.5h11',
    numbered:'M3 5l2-1v6m-2 5c.6-2.9 4.6-2.3 4 0-.3 1.2-2 2.4-4 5h4M10 7h11m-11 10h11',
    mood:'M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM8.5 10v.3m7-.3v.3M8 14q4 5 8 0',
    paw:'M12 10.5c-3 0-7 5-7 7.5 0 4 5 1.5 7 1.5s7 2.5 7-1.5c0-2.5-4-7.5-7-7.5ZM9 3a1.5 2 0 1 1 0 4 1.5 2 0 1 1 0-4ZM15 3a1.5 2 0 1 1 0 4 1.5 2 0 1 1 0-4ZM4 8a1.5 2 0 1 1 0 4 1.5 2 0 1 1 0-4ZM20 8a1.5 2 0 1 1 0 4 1.5 2 0 1 1 0-4Z',
    language:'M3 5h11M8.5 2.5V5M12 5c-.5 5.5-4 10-9 12M5 8.5q1.5 4 6 6.5M12 21l5-12 5 12M14 17h6',
    spark:'M10 5q0 8-7 8 7 0 7 8 0-8 7-8-7 0-7-8ZM18 2v6m-3-3h6',
    flame:'M11 3c1 6-6 7-6 12a7 7 0 0 0 14 0q0-3-2-5l-1 3Q16 6 11 3ZM9 20q-2-3 3-7 5 4 3 7',
    idea:'M9 16c0-2-3.5-3.1-3.5-7a6.5 6.5 0 0 1 13 0c0 3.9-3.5 5-3.5 7ZM9.5 19h5M11 21.5h2',
    heart:'M12 20 4.7 13C-.5 7 7 1 12 7c5-6 12.5 0 7.3 6Z',
    star:'M12 2.8 15 9l6.6.7-4.8 4.7 1.2 6.3-6-3-6 3 1.2-6.3-4.8-4.7L9 9Z',
    moon:'M19.7 15.5A8.5 8.5 0 0 1 8.5 4.3c-1.5 7.5 3.7 12.5 11.2 11.2Z',
    sun:'M16.5 12a4.5 4.5 0 1 1-9 0 4.5 4.5 0 0 1 9 0ZM12 2.5V5m0 14v2.5M2.5 12H5m14 0h2.5M5 5l2 2m10 10 2 2M5 19l2-2M17 7l2-2',
    party:'M3 21 7 8l9 9ZM6 12l6 6M11 6q4 0 3-4m3 11q0-4 4-3M15 9l4-4M7 4h.3M20 16h.3',
    'purple-heart':'M12 20 4.7 13C-.5 7 7 1 12 7c5-6 12.5 0 7.3 6ZM12 16l-4-4',
    flower:'M12 7C7 0 3 8 7 10c-7-1-5 8 0 5-3 6 5 8 5 2 0 6 8 4 5-2 5 3 7-6 0-5 4-2 0-10-5-3ZM14 12a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z',
    clover:'M12 12C3 9 5 2 10 4c3-4 9 0 2 8ZM12 12c3-9 10-7 8-2 4 3 0 9-8 2Zm0 0c9 3 7 10 2 8-3 4-9 0-2-8Zm0 0c-3 9-10 7-8 2-4-3 0-9 8-2Z',
    butterfly:'M12 11C2-2 0 10 6 14c-6 5 3 10 6 0 3 10 12 5 6 0 6-4 4-16-6-3ZM12 11l-2-7m2 7 2-7',
    memo:'M10 4H6q-2 0-2 2v12q0 2 2 2h12q2 0 2-2v-5M9 12l9-9 3 3-9 9-4 1Z',
    coffee:'M3 9h14v5q0 6-6 6H9q-6 0-6-6ZM17 10h2q4 0 2 4-1 2-4 2M7 3v2M12 3v2'
  };
  const names = Object.keys(paths);
  const images = new Map();
  const rules = [];
  for (const key of names) {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#111" stroke-width="'+
      (key==='bold'?2.35:1.75)+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[key]+'"/></svg>';
    const image='url("data:image/svg+xml,'+encodeURIComponent(svg)+'")';
    images.set(key,image);
    rules.push('[data-fns-icon="'+key+'"]{--fns-glyph:'+image+'}');
  }
  // Existing, sanitised photo controls are part of the portable note HTML.
  // Style these by data-act rather than serialising local images into notes.
  for(const key of ['move','align-left','align-right','align-center','trash','todo','box','search','plus']){
    rules.push(':root{--fns-shape-'+key+':'+images.get(key)+'}');
  }
  const sheet=document.createElement('style');sheet.textContent=rules.join('\n');document.head.append(sheet);
  function set(el,key){
    if(!el)return el;
    if(images.has(key))el.dataset.fnsIcon=key;
    else delete el.dataset.fnsIcon;
    return el;
  }
  function node(key){
    const span=document.createElement('span');
    span.className='fns-icon';span.setAttribute('aria-hidden','true');
    return set(span,key);
  }
  // Help text contains only authored [[icon]] markers. This helper never
  // processes user-authored text or interprets the text as markup.
  function guide(host,text,labels){
    const parts=String(text).split(/\[\[([a-z-]+)\]\]/g);
    host.replaceChildren();
    parts.forEach((value,i)=>{
      if(!(i%2)){host.append(value);return;}
      if(!images.has(value))return;
      const glyph=node(value);
      if(labels[value]){
        glyph.removeAttribute('aria-hidden');glyph.setAttribute('role','img');
        glyph.setAttribute('aria-label',labels[value]);
      }
      host.append(glyph);
    });
  }
  window.fnsIcons=Object.freeze({set,node,guide,url:key=>images.get(key)||'none',names:Object.freeze(names)});
})();

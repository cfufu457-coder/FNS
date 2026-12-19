/*
 * Do not give imported files direct access to the document. Build the small
 * subset of HTML produced by the editor in an inert template, from scratch.
 * Rust validates the data model separately; never copy arbitrary JSON keys.
 */
(() => {
  'use strict';
  const tags = new Set(('b i u s strike del sub sup strong em small mark span div p br hr ' +
    'ol ul li blockquote h1 h2 h3 h4 h5 h6 pre code font figure figcaption img button').split(' '));
  const dropTree = new Set(('script style template form input select textarea object embed iframe ' +
    'meta base link audio video canvas noscript noembed noframes xmp').split(' '));
  const classes = new Set(('todo-line todo-chk done hl mood date-stamp doc-img align-left ' +
    'align-center align-right img-bar img-drag').split(' '));
  const templates = new Set('purple paper night sunset forest ocean rose minimal vintage'.split(' '));
  const safeId = /^[a-zA-Z0-9_-]{1,128}$/;
  const hex = /^#[a-f0-9]{6}$/i;
  const safeColor = /^(?:#[a-f0-9]{3,8}|rgba?\([0-9., %]{3,40}\)|transparent|currentcolor)$/i;
  const alignment = /^(?:left|right|center|justify|start|end)$/;
  const fail = () => { throw new Error('Invalid FNS data'); };
  function object(value) {
    if (!value || typeof value !== 'object' || Array.isArray(value)) fail();
    return value;
  }
  function array(value, max) {
    if (!Array.isArray(value) || value.length > max) fail();
    return value;
  }
  function id(value) {
    if (Number.isSafeInteger(value)) value = String(value);
    if (typeof value !== 'string' || !safeId.test(value)) fail();
    return value;
  }
  function str(value, fallback = '') {
    if (value == null) return fallback;
    if (typeof value !== 'string') fail();
    return value;
  }
  function number(value, fallback, low = -10000000, high = 10000000) {
    if (value == null) return fallback;
    if (!Number.isFinite(value)) fail();
    return Math.max(low, Math.min(high, value));
  }
  function timestamp(value) { return number(value, 0, 0, 8640000000000000); }
  function image(src) {
    if (typeof src !== 'string' || src.length > 64 * 1024 * 1024) return '';
    // A data URI must be a raster image, with no external references.
    const head = /^data:image\/(png|jpe?g|gif|webp);base64,/i.exec(src);
    if (!head) return '';
    const data = src.slice(head[0].length);
    if (data.length < 16 || data.length % 4 || !/^[a-zA-Z0-9+/]+={0,2}$/.test(data)) return '';
    const prefix = atob(data.slice(0, 16));
    switch (head[1].toLowerCase()) {
      case 'jpg':
      case 'jpeg': return prefix.startsWith('\xff\xd8\xff') ? src : '';
      case 'png': return prefix.startsWith('\x89PNG\r\n\x1a\n') ? src : '';
      case 'webp': return prefix.startsWith('RIFF') && prefix.slice(8) === 'WEBP' ? src : '';
      case 'gif': return /^GIF8[79]a/.test(prefix) ? src : '';
      default: return '';
    }
  }

  // Only for note pictures explicitly routed by the native canvas host.
  // Never accept these URLs as wallpapers, fonts, browser imports or links.
  function notePng(src) {
    return typeof src==='string' && /^\.\/note-images\/[A-Za-z0-9_-]{1,128}\/(?:png_|fls_)[a-f0-9]{64}$/.test(src) ? src : '';
  }
  function video(value) {
    if (!value || typeof value !== 'object' ||
        typeof value.id !== 'string' || !/^video_[a-f0-9]{64}$/.test(value.id) ||
        !['video/mp4','video/webm'].includes(value.mime) ||
        typeof value.name !== 'string' ||
        (typeof value.size === 'string' && !/^[1-9]\d{0,7}$/.test(value.size)) ||
        !['string','number'].includes(typeof value.size)) return null;
    const size = Number(value.size);
    if (!Number.isSafeInteger(size) || size < 1 || size > 32*1024*1024) return null;
    const name = Array.from(value.name.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'').trim()).slice(0,200).join('');
    return {id:value.id,mime:value.mime,name,size};
  }
  function videoFigure(doc, item) {
    const figure = doc.createElement('figure');
    figure.className = 'doc-video';
    figure.setAttribute('contenteditable','false');
    figure.dataset.videoId = item.id;
    figure.dataset.videoMime = item.mime;
    figure.dataset.videoName = item.name;
    figure.dataset.videoSize = String(item.size);
    const caption = doc.createElement('figcaption');
    caption.textContent = item.name || (item.mime === 'video/mp4' ? 'MP4' : 'WebM');
    figure.append(caption);
    return figure;
  }

  function copyFormat(src, dst) {
    // Use parsed properties only. Never transfer cssText or arbitrary attrs.
    const style = src.style;
    if (safeColor.test(style.color)) dst.style.color = style.color;
    if (safeColor.test(style.backgroundColor)) dst.style.backgroundColor = style.backgroundColor;
    if (alignment.test(style.textAlign)) dst.style.textAlign = style.textAlign;
    if (/^(?:normal|bold|[1-9]00)$/.test(style.fontWeight)) dst.style.fontWeight = style.fontWeight;
    if (/^(?:italic|normal)$/.test(style.fontStyle)) dst.style.fontStyle = style.fontStyle;
    if (/^(?:[1-9]\d?(?:\.\d{1,4})?(?:px|pt)|small|medium|large|x-large|xx-large)$/.test(style.fontSize)) {
      dst.style.fontSize = style.fontSize;
    }
    if (/^(?:none|underline|line-through)(?: (?:underline|line-through))?$/.test(style.textDecorationLine)) {
      dst.style.textDecorationLine = style.textDecorationLine;
    }
    const align = src.getAttribute('align');
    if (alignment.test(align)) dst.setAttribute('align', align);
    if (src.localName === 'font') {
      const color = src.getAttribute('color'), size = src.getAttribute('size');
      if (safeColor.test(color)) dst.setAttribute('color', color);
      if (/^[1-7]$/.test(size)) dst.setAttribute('size', size);
    }
    if (src.localName === 'ol' && /^-?\d{1,6}$/.test(src.getAttribute('start'))) {
      dst.setAttribute('start', src.getAttribute('start'));
    }
    if (src.localName === 'figure' || src.localName === 'img') {
      for (const key of ['width', 'marginLeft', 'marginRight']) {
        const px = style[key];
        if (/^\d{1,4}(?:\.\d{1,4})?px$/.test(px)) dst.style[key] = Math.min(parseFloat(px), 4096) + 'px';
      }
      if (safeId.test(src.dataset.id || '')) dst.dataset.id = src.dataset.id;
    }
  }

  // The same plain-text projection is used for reopened notes and live edits.
  // Never clone or stringify inline photo data just to build a search preview.
  function preview(root) {
    const nodes = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (node.nodeType === 3) return NodeFilter.FILTER_ACCEPT;
        if (node.matches('.doc-img,.img-bar,.img-drag,.doc-video')) return NodeFilter.FILTER_REJECT;
        return node.matches('br,p,div,h1,h2,li,blockquote') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
      }
    });
    const text = [];
    while (nodes.nextNode()) {
      const node = nodes.currentNode;
      if (node.nodeType === 3) text.push(node.data);
      else if (text.length) text.push('\n');
    }
    return text.join('');
  }

  function cleanContent(input) {
    const source = str(input);
    if (!/[<&]/.test(source)) return {html: source, text: source};
    const parsed = document.createElement('template'), result = document.createElement('template');
    parsed.innerHTML = source;
    const doc = result.content.ownerDocument;
    let budget = 100000;
    function copy(from, to, depth) {
      if (depth > 96) fail();
      for (const child of from.childNodes) {
        if (--budget < 0) fail();
        if (child.nodeType === 3) {
          to.appendChild(doc.createTextNode(child.data));
          continue;
        }
        if (child.nodeType !== 1 || child.namespaceURI !== 'http://www.w3.org/1999/xhtml') continue;
        const tag = child.localName;
        if (dropTree.has(tag)) continue;
        if (!tags.has(tag)) {
          // Links and unknown wrappers become their visible text/content.
          copy(child, to, depth + 1);
          continue;
        }
        if (tag === 'figure' && child.classList.contains('doc-video')) {
          const item = video({id:child.dataset.videoId,mime:child.dataset.videoMime,
            name:child.dataset.videoName,size:child.dataset.videoSize});
          // Never copy the embedded player, a remote URL, or any of its descendants.
          if (item) to.appendChild(videoFigure(doc,item));
          continue;
        }
        const el = doc.createElement(tag);
        if (tag === 'img') {
          const raw=child.getAttribute('src');
          const src = image(raw) || (child.getAttribute('alt')==='Рисунок с холста' && notePng(raw));
          if (!src) continue;
          el.setAttribute('src', src);
          el.setAttribute('alt', (child.getAttribute('alt') || '').slice(0, 512));
        }
        if (tag === 'button') {
          const act = child.dataset.act;
          if (!to.classList?.contains('img-bar') || !['left', 'right', 'center', 'del'].includes(act)) continue;
          el.type = 'button';
          el.dataset.act = act;
          if (child.title) el.title = child.title.slice(0, 128);
        }
        for (const cls of child.classList) if (classes.has(cls)) el.classList.add(cls);
        if (el.matches('.todo-chk,.mood,.doc-img')) el.setAttribute('contenteditable', 'false');
        if (child.hasAttributes()) copyFormat(child, el);
        to.appendChild(el);
        copy(child, el, depth + 1);
      }
    }
    copy(parsed.content, result.content, 0);
    return {html: result.innerHTML, text: preview(result.content)};
  }
  function html(input) { return cleanContent(input).html; }

  function uniqueIds(items) {
    const ids = new Set(items.map(item => item.id));
    if (ids.size !== items.length) fail();
    return ids;
  }
  function legacyField(raw, current, previous) {
    if (!Object.hasOwn(raw, previous)) return raw[current];
    if (Object.hasOwn(raw, current)) fail();
    return raw[previous];
  }
  function links(input, items) {
    const ids = uniqueIds(items), seen = new Set();
    return array(input ?? [], 100000).map(pair => {
      if (!Array.isArray(pair) || pair.length !== 2) fail();
      const a = id(pair[0]), b = id(pair[1]);
      if (a === b || !ids.has(a) || !ids.has(b)) fail();
      const key = a < b ? a + ':' + b : b + ':' + a;
      if (seen.has(key)) fail();
      seen.add(key);
      return [a, b];
    });
  }
  const slideLimits = Object.freeze({
    count:40, title:160, body:8000,
    image:200000, noteImages:2000000, imageSide:960
  });
  const slideExtras = ['layout','background','image'];
  const slideKeys = new Set(['title','body',...slideExtras]);
  const slideLayouts = new Set(['text','title','image-left','image-right']);
  const slideImagePrefix = 'data:image/jpeg;base64,';
  function hasSlideStyle(note) {
    return Array.isArray(note?.slides) && note.slides.some(slide => slide &&
      typeof slide === 'object' && slideExtras.some(key => Object.hasOwn(slide,key)));
  }
  function slideImage(value) {
    // See src/slide_image.rs. Parse the bounded local JPEG container without
    // decoding pixels or letting a file supply a URL to be loaded.
    if (typeof value !== 'string' || value.length > slideLimits.image || !value.startsWith(slideImagePrefix)) return false;
    const data = value.slice(slideImagePrefix.length);
    if (data.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) return false;
    let bytes;
    try { bytes = atob(data); } catch { return false; }
    if (btoa(bytes) !== data || !bytes.startsWith('\xff\xd8') || !bytes.endsWith('\xff\xd9')) return false;
    const byte = i => bytes.charCodeAt(i);
    const word = i => i + 1 < bytes.length ? (byte(i) << 8) | byte(i+1) : NaN;
    let i = 2, channels = 0, scans = 0, entropy = false, scanData = false;
    while (i < bytes.length) {
      if (entropy) {
        const next = bytes.indexOf('\xff',i);
        if (next < 0) return false;
        scanData ||= next > i;
        i = next;
      }
      if (byte(i) !== 0xff) return false;
      while (byte(i) === 0xff) i++;
      const marker = byte(i++);
      if (entropy) {
        if (marker === 0 || (marker >= 0xd0 && marker <= 0xd7)) {
          scanData ||= marker === 0;
          continue;
        }
        if (!scanData) return false;
        entropy = false;
      }
      if (marker === 0xd9) return scans > 0 && i === bytes.length;
      const length = word(i), end = i + length;
      if (!(length >= 2 && end <= bytes.length)) return false;
      if (marker >= 0xc0 && marker <= 0xc2 && !channels && length >= 11 && byte(i+2) === 8) {
        const height = word(i+3), width = word(i+5), count = byte(i+7);
        if (!(height >= 1 && height <= slideLimits.imageSide && width >= 1 && width <= slideLimits.imageSide) ||
            (count !== 1 && count !== 3) || length !== 8 + 3*count) return false;
        channels = count;
      } else if (marker === 0xda && length >= 8 && scans < 64) {
        const selected = byte(i+2);
        if (!channels || selected < 1 || selected > channels || length !== 6 + 2*selected) return false;
        scans++;
        entropy = true;
        scanData = false;
      } else if (!(marker === 0xc4 || marker === 0xdb || marker === 0xdd ||
                   (marker >= 0xe0 && marker <= 0xef) || marker === 0xfe)) {
        return false;
      }
      i = end;
    }
    return false;
  }
  function slideText(value, max) {
    // Reject malformed UTF-16 as well as overlong fields: Rust counts
    // Unicode scalar values and cannot serialize a lone UTF-16 surrogate.
    if (typeof value !== 'string' || /[\uD800-\uDFFF]/u.test(value)) fail();
    if (value.length > max) {
      let count = 0;
      for (const _ of value) if (++count > max) fail();
    }
    return value;
  }
  function slides(input) {
    let imageTotal = 0;
    return array(input, slideLimits.count).map(raw => {
      const row = object(raw);
      if (!Object.hasOwn(row,'title') || !Object.hasOwn(row,'body') ||
          Object.keys(row).some(key => !slideKeys.has(key))) fail();
      const safe = {title:slideText(row.title, slideLimits.title), body:slideText(row.body, slideLimits.body)};
      if (Object.hasOwn(row,'layout')) {
        if (!slideLayouts.has(row.layout)) fail();
        safe.layout = row.layout;
      }
      if (Object.hasOwn(row,'background')) {
        if (typeof row.background !== 'string' || row.background.length !== 7 || !/^#[a-f0-9]{6}$/.test(row.background)) fail();
        safe.background = row.background;
      }
      if (Object.hasOwn(row,'image')) {
        if (typeof row.image !== 'string') fail();
        imageTotal += row.image.length;
        if (imageTotal > slideLimits.noteImages || !slideImage(row.image)) fail();
        safe.image = row.image;
      }
      return safe;
    });
  }
  const exportFormats = new Set(['docx','pptx','pdf','txt','md']);
  function exportFormat(value) {
    if (value == null) return;
    if (!exportFormats.has(value)) fail();
    return value;
  }
  function editorMode(value) {
    if (value == null) return 'document';
    if (value !== 'document' && value !== 'presentation') fail();
    return value;
  }
  function note(raw) {
    const n = object(raw);
    const marks = array(n.marks ?? [], 2048).map((mark, index) => {
      const m = object(mark);
      return {
        id: id(m.id ?? 'm' + index),
        fx: number(m.fx, .5, 0, 1), fy: number(m.fy, .5, 0, 1),
        c: hex.test(str(m.c)) ? m.c : '#fbbf24'
      };
    });
    const pictures = array(n.imgs ?? (n.img ? [{src: n.img}] : []), 4096);
    const imgs = pictures.map((photo, index) => {
      const p = object(photo), src = image(p.src);
      if (!src) fail();
      return {
        id: id(p.id ?? 'img' + index), src,
        align: ['left', 'right', 'center'].includes(p.align) ? p.align : 'left',
        w: number(p.w, 240, 1, 4096)
      };
    });
    const text = str(n.text);
    const content = n.html == null || (n.html === '' && text)
      ? {html: text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\r?\n/g, '<br>'), text}
      : cleanContent(n.html);
    const safe = {
      id: id(n.id), x: number(n.x, 8000), y: number(n.y, 8000),
      w: number(n.w, 240, 1, 4096), rot: number(n.rot, 0, -360, 360),
      html: content.html, text: content.text, imgs,
      flag: hex.test(str(n.flag)) ? n.flag : null, bg: hex.test(str(n.bg)) ? n.bg : null,
      tpl: templates.has(n.tpl) ? n.tpl : 'purple',
      paperLines: (legacyField(n,'paperLines','paper_lines') ?? n.paper) !== false, exp: n.exp === true,
      created: timestamp(n.created), updated: timestamp(n.updated),
      marks, markLinks: links(legacyField(n,'markLinks','mark_links'), marks)
    };
    if (editorMode(n.editorMode) === 'presentation') safe.editorMode = 'presentation';
    if (exportFormat(n.exportFormat)) safe.exportFormat = n.exportFormat;
    // Switching to Document hides rather than discards these slides.
    if (Object.hasOwn(n,'slides')) safe.slides = slides(n.slides);
    if (n.h != null) safe.h = number(n.h, 120, 1, 1000000);
    if (/^linear-gradient\(155deg,\s*#[0-9a-f]{8},\s*#[0-9a-f]{8}\)$/i.test(str(n.tplCustom))) {
      safe.tplCustom = n.tplCustom;
    }
    const typeface = noteFontStyle(n.fontStyle);
    if (typeface) safe.fontStyle = typeface;
    if (Object.hasOwn(n,'cardColor')) {
      if (n.cardColor !== null && (typeof n.cardColor !== 'string' || !hex.test(n.cardColor))) fail();
      safe.cardColor = n.cardColor === null ? null : n.cardColor.toLowerCase();
    }
    return safe;
  }
  function canvasBoard(from, into) {
    if (!['modules','moduleLinks','moduleAssets','referenceLinks'].some(key=>Object.hasOwn(from,key))) return;
    const modules=array(from.modules??[],32), moduleLinks=array(from.moduleLinks??[],256), assets=object(from.moduleAssets??{});
    if (Object.keys(assets).length>512) fail();
    // Native migration validates exact shape, references and PNG dimensions.
    // Preview clones only JSON and never interprets a saved module view as HTML.
    function bounded(v,d=0) {
      if(d>24)fail();
      if(v&&typeof v==='object'){
        if(!Array.isArray(v)){object(v);if(['__proto__','prototype','constructor'].some(k=>Object.hasOwn(v,k)))fail();}
        for(const x of Object.values(v))bounded(x,d+1);
      }
    }
    bounded(modules);bounded(moduleLinks);
    if(JSON.stringify(modules).length>4*1024*1024)fail();
    let bytes=0;
    for(const [key,data] of Object.entries(assets)){
      id(key);if(typeof data!=='string')fail();
      const ora=/^ora_[a-f0-9]{64}$/.test(key);
      if(ora){
        if(data!=='fns-ora:'+key&&(!data.startsWith('data:image/openraster;base64,UEsDB')||data.length>Math.ceil(16*1024*1024/3)*4+"data:image/openraster;base64,".length))fail();
      }else if(!(data.startsWith('data:image/png;base64,')||(/^(?:png|fls)_[a-f0-9]{64}$/.test(key)&&data==='fns-png:'+key))||data.length>6*1024*1024)fail();
      bytes+=data.length;if(bytes>32*1024*1024)fail();
    }
    into.modules=JSON.parse(JSON.stringify(modules));
    into.moduleLinks=JSON.parse(JSON.stringify(moduleLinks));
    into.moduleAssets={...assets};
    if(Object.hasOwn(from,'referenceLinks')){
      const pairs=array(from.referenceLinks,1024), moduleIds=new Set(modules.map(m=>id(m.id)));
      into.referenceLinks=links(pairs,[...into.notes,...modules]);
      if(into.referenceLinks.some(([a,b])=>!moduleIds.has(a)&&!moduleIds.has(b)))fail();
    }
  }
  function board(raw) {
    const b = object(raw);
    const notes = array(b.notes, 10000).map(note);
    const result = {
      name: str(b.name), notes, links: links(b.links, notes),
      created: timestamp(b.created), updated: timestamp(b.updated)
    };
    if (b.id != null) result.id = id(b.id);
    if (Object.hasOwn(b, 'sketchLayers')) {
      const layers = window.fnsSketch?.cleanLayers(b.sketchLayers);
      if (!layers) fail();
      result.sketchLayers = layers;
    }
    if (Object.hasOwn(b, 'sketch')) {
      // A filtered preview is not a faithful copy. Never replace a sketch
      // with only those strokes this renderer recognises.
      const source = array(b.sketch, 500);
      const sketch = window.fnsSketch?.clean(source);
      const ids = new Set((result.sketchLayers || [{id:0}]).map(l => l.id));
      if (!sketch || sketch.length !== source.length || sketch.some(stroke => !ids.has(stroke.layer ?? 0))) fail();
      if (sketch.length) result.sketch = sketch;
    }
    for (const key of ['x', 'y']) if (b[key] != null) result[key] = number(b[key], 0);
    canvasBoard(b,result);
    return result;
  }
  // Main-app shortcuts only; the focused browser does not see this config.
  // A sparse object stores overrides, null explicitly disables one binding.
  const hotkeyDefaults = Object.freeze({
    quickNote:'Ctrl+Alt+KeyN', today:'Ctrl+Alt+KeyT', search:'Ctrl+Alt+KeyF',
    newBoard:'Ctrl+Alt+KeyB', browser:'Ctrl+Alt+KeyO'
  });
  const hotkeyCode = /^(?:Ctrl\+Alt\+(?:Key[A-Y]|Digit[0-9])|Ctrl\+Shift\+Digit[1-9]|Ctrl\+Alt\+Shift\+(?:Key[A-Z]|Digit[0-9]))(?![\s\S])/u;
  const isHotkeyBinding = value => typeof value === 'string' && hotkeyCode.test(value);
  function hotkeys(raw) {
    if (raw == null) return {};
    object(raw);
    const safe = {};
    for (const [action,binding] of Object.entries(raw)) {
      if (!Object.hasOwn(hotkeyDefaults,action) ||
        (binding !== null && !isHotkeyBinding(binding))) fail();
      safe[action] = binding;
    }
    const seen = new Set();
    for (const key of Object.keys(hotkeyDefaults)) {
      const value = Object.hasOwn(safe,key) ? safe[key] : hotkeyDefaults[key];
      if (value === null) continue;
      if (seen.has(value)) fail();
      seen.add(value);
    }
    return safe;
  }

  // Only an installed family's name can be kept as a device preference.
  // The renderer still matches it against the native enumeration before use.
  function systemFontName(value) {
    return typeof value === 'string' && value.length <= 31 && value === value.trim() &&
      /[\p{L}\p{N}]/u.test(value) && /^[\p{L}\p{M}\p{N} ._()'+&-]+$/u.test(value) ? value : null;
  }
  const NOTE_FACES = ['classic','modern','note-serif','note-sans','note-mono','custom'];
  const fontId = value => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value) ? value : null;
  function noteFontStyle(value) {
    if (!value || typeof value !== 'object' || !NOTE_FACES.includes(value.preset)) return null;
    const style={preset:value.preset}, system=systemFontName(value.system), id=fontId(value.customId);
    if (system) style.system = system;
    if (style.preset==='custom' && id) style.customId = id;
    return style;
  }

  function db(raw) {
    const source = object(raw), settings = {}, theme = {};
    let count = 0;
    const boards = array(source.boards, 4096).map(b => {
      count += array(object(b).notes, 10000).length;
      if (count > 50000) fail();
      const item = board(b);
      if (item.id == null) fail();
      return item;
    });
    const s = object(source.settings ?? {}), t = object(source.theme ?? {});
    if (['ru', 'be', 'en', 'de', 'fr', 'zh', 'hi', 'ja'].includes(s.lang)) settings.lang = s.lang;
    for (const key of ['askTrain','transition','showShapes','showBlobs','alwaysOnTop','blurOnInactive','cutsceneOn','showNotes','showToday','showCalendar','navPinned','glassTheme']) {
      if (typeof s[key] === 'boolean') settings[key] = s[key];
    }
    for (const key of ['bgOpacity', 'appOpacity']) {
      if (s[key] != null) settings[key] = number(s[key], 100, 0, 100);
    }
    // Device-local extension switches; deliberately not in portable settings.
    if (Array.isArray(s.disabledExtensions)) {
      const ids = [...new Set(s.disabledExtensions.slice(0,128)
        .filter(id => typeof id === 'string' && /^[a-z0-9_]{1,64}$/.test(id)))];
      if (ids.length) settings.disabledExtensions = ids;
    }
    // Built-in workspace backgrounds, like a personal wallpaper, stay on
    // this device. Interchange deliberately does not include this key.
    if (['arctic','dunes','tide','moss','orbit','twilight','desktop'].includes(s.backgroundPreset))
      settings.backgroundPreset = s.backgroundPreset;
    if (Object.hasOwn(s,'windowMaterial')) {
      if (!['solid','frosted'].includes(s.windowMaterial)) fail();
      settings.windowMaterial = s.windowMaterial;
      if (s.windowMaterial==='frosted' && s.windowMaterialBackdrop===true) settings.windowMaterialBackdrop=true;
    }
    // Device-local Cfufix lifecycle. Interchange explicitly excludes it.
    for (const key of ['cfufixEnabled','cfufixSpeech','cfufixTourDone']) {
      if (typeof s[key] === 'boolean') settings[key] = s[key];
    }
    const tour = s.cfufixTourProgress;
    const lessonIds = new Set(['start','boards','notes','drawing','slides','planning','browser','files','design','assistant']);
    if (tour && typeof tour === 'object' && !Array.isArray(tour) &&
        Object.keys(tour).length===3 && typeof tour.offered==='boolean' &&
        Array.isArray(tour.done) && tour.done.length<=lessonIds.size &&
        new Set(tour.done).size===tour.done.length && tour.done.every(id=>lessonIds.has(id))) {
      const r=tour.resume;
      if(r===null || r && typeof r==='object' && !Array.isArray(r) && Object.keys(r).length===2 &&
          lessonIds.has(r.chapter) && Number.isSafeInteger(r.step) && r.step>=0 && r.step<=5) {
        settings.cfufixTourProgress={
          offered:tour.offered,done:tour.done.slice(),
          resume:r===null?null:{chapter:r.chapter,step:r.step}
        };
      }
    }
    const lastVisit = s.cfufixLastVisitDay;
    if (typeof lastVisit === 'string' && /^(?:20|21)\d{2}-\d{2}-\d{2}$/.test(lastVisit)) {
      const ms = Date.parse(lastVisit + 'T00:00:00Z');
      if (Number.isFinite(ms) && new Date(ms).toISOString().slice(0,10) === lastVisit) {
        settings.cfufixLastVisitDay = lastVisit;
      }
    }
    if (Number.isInteger(s.cfufixLastVariant) && s.cfufixLastVariant >= 0 && s.cfufixLastVariant <= 2) {
      settings.cfufixLastVariant = s.cfufixLastVariant;
    }
    if (s.assistantProfile && typeof s.assistantProfile === 'object' &&
        window.fnsAssistantProfile?.clean) {
      settings.assistantProfile = window.fnsAssistantProfile.clean(s.assistantProfile);
    }
    if (editorMode(s.defaultEditorMode) === 'presentation') settings.defaultEditorMode = 'presentation';
    if (exportFormat(s.defaultExportFormat)) settings.defaultExportFormat = s.defaultExportFormat;
    if (s.defaultNoteTemplate != null) {
      if (!templates.has(s.defaultNoteTemplate)) fail();
      settings.defaultNoteTemplate = s.defaultNoteTemplate;
    }
    if (s.defaultNotePaperLines != null) {
      if (typeof s.defaultNotePaperLines !== 'boolean') fail();
      settings.defaultNotePaperLines = s.defaultNotePaperLines;
    }
    if (s.defaultCardColor != null) {
      if (typeof s.defaultCardColor !== 'string' || !hex.test(s.defaultCardColor)) fail();
      settings.defaultCardColor = s.defaultCardColor.toLowerCase();
    }
    if (s.dailyMode === 'day' || s.dailyMode === 'week') settings.dailyMode = s.dailyMode;
    if (s.hotkeys != null) settings.hotkeys = hotkeys(s.hotkeys);
    if (s.designTheme != null && window.fnsThemeCore) {
      try {
        const normalized = window.fnsThemeCore.normalizeState(s.designTheme);
        if (normalized.active || normalized.profiles.length) settings.designTheme = normalized;
      } catch (_) { /* A damaged device-local theme cannot block workspace load. */ }
    }
    if (typeof s.quickBoardId === 'string' && boards.some(b => b.id === s.quickBoardId)) {
      settings.quickBoardId = s.quickBoardId;
    }
    const fontChoices = ['classic','modern','note-serif','note-sans','note-mono','custom'];
    if (fontChoices.includes(s.fontChoice)) settings.fontChoice = s.fontChoice;
    const installed = systemFontName(s.systemNoteFont);
    if (installed) settings.systemNoteFont = installed;
    const font = s.customFont;
    if (font && typeof font === 'object' && typeof font.family === 'string' &&
        ['woff2','woff','truetype','opentype'].includes(font.encoding) &&
        typeof font.data === 'string' && font.data.length >= 16 &&
        font.data.length <= Math.ceil(4*1024*1024/3)*4 && font.data.length % 4 === 0) {
      const pad = font.data.endsWith('==') ? 2 : font.data.endsWith('=') ? 1 : 0;
      const body = font.data.slice(0, font.data.length-pad);
      if (font.data.length*3/4-pad <= 4*1024*1024 && !/[^0-9a-zA-Z+/]/.test(body)) {
        const tag = atob(body.slice(0,8)).slice(0,4);
        const magic = {woff2:['wOF2'], woff:['wOFF'], truetype:['\x00\x01\x00\x00','true'], opentype:['OTTO']};
        if (magic[font.encoding].includes(tag)) {
          const family = Array.from(font.family.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'').trim()).slice(0,80).join('') || 'Custom';
          settings.customFont = {family, encoding:font.encoding, data:font.data};
          const id=fontId(font.id);
          if(id) settings.customFont.id=id;
        }
      }
    }
    if (!settings.customFont && settings.fontChoice === 'custom') settings.fontChoice = 'classic';
    for (const key of ['b1','b2','b3','thread']) if (hex.test(str(t[key]))) theme[key] = t[key];
    const workspace = {boards, boardLinks: links(legacyField(source,'boardLinks','board_links'), boards), settings, theme};
    if (source.days != null) {
      if (!window.fnsDaily) fail();
      workspace.days = window.fnsDaily.clean(source.days);
    }
    if (source.planner != null) {
      if (!window.fnsPlannerCore) fail();
      workspace.planner = window.fnsPlannerCore.clean(source.planner, boards);
    }
    return workspace;
  }
  Object.defineProperty(window, 'fnsClean', {value: Object.freeze({systemFontName, noteFontStyle, html, image, notePng, video, videoFigure, board, db, preview, slideLimits, slides, hasSlideStyle, hotkeys, hotkeyDefaults, isHotkeyBinding})});
})();

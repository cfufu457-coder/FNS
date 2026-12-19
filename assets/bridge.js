/* Privileged communication is deliberately small. The native side registers
   its endpoint only for this top-level document. No arbitrary paths or URLs. */
(() => {
  'use strict';
  const webview = window.chrome?.webview;
  const webkit = window.webkit?.messageHandlers?.fns;
  const android = window.__fnsAndroid;
  const platform = typeof android?.postMessage === 'function' ? 'android' :
                   typeof webview?.postMessage === 'function' ? 'windows' :
                   typeof webkit?.postMessage === 'function' ? 'linux' : 'web';
  const desktopSlim = platform === 'windows' || platform === 'linux';
  const transport = {android, windows:webview, linux:webkit}[platform] || null;
  const calls = new Map(), events = new Map(), previous = new Map();
  let next = 0;
  function post(cmd, data) {
    if (!transport) return Promise.reject(new Error('FNS desktop bridge unavailable'));
    const id = ++next;
    return new Promise((resolve, reject) => {
      // A file dialog can be held open indefinitely. Never abandon the request
      // behind the user's back and risk running the same export twice.
      const timeout = ['export','pick_note_video','canvas_project'].includes(cmd) ? null : setTimeout(() => {
        if (calls.delete(id)) reject(new Error('FNS: ' + cmd + ' timed out'));
      }, 45000);
      calls.set(id, {resolve, reject, timeout});
      try {
        // Android can synchronously reject an overfull work queue. Export
        // deliberately has no timeout, so never leave it waiting for an ACK.
        if (transport.postMessage(JSON.stringify({id, cmd, data})) === false)
          throw new Error('FNS: queue busy');
        if (cmd === 'close') {
          clearTimeout(timeout);
          calls.delete(id);
          resolve();
        }
      } catch (e) {
        clearTimeout(timeout);
        calls.delete(id);
        reject(e);
      }
    });
  }
  function on(event, handler) {
    if (!events.has(event)) events.set(event, new Set());
    events.get(event).add(handler);
  }
  function setWindow(cmd, value) {
    if (previous.get(cmd) === value) return;
    previous.set(cmd, value);
    post(cmd, value).catch(err => {
      if (previous.get(cmd) === value) previous.delete(cmd);
      console.warn('FNS window setting not applied:', cmd, err.message);
    });
  }
  function speak(text, locale) {
    text = String(text || '').trim();
    locale = String(locale || '').toLowerCase();
    if (!text || [...text].length > 200 || !/^[a-z]{2}(?:-[a-z0-9]{2,8}){0,2}$/.test(locale)) {
      return Promise.resolve(false);
    }
    if (platform === 'android') return post('speak', {text, locale}).catch(() => false);
    // No browser/remote voices: desktop WebViews may advertise installed
    // local voices. No match means display the mascot's subtitle only.
    if (!['windows', 'linux'].includes(platform)) return Promise.resolve(false);
    try {
      const synth = globalThis.speechSynthesis;
      const language = locale.split('-')[0];
      const voices = synth.getVoices().filter(v => v.localService === true &&
        String(v.lang).toLowerCase().split(/[-_]/)[0] === language);
      const voice = voices.find(v => String(v.lang).toLowerCase() === locale) || voices[0];
      if (!voice) return Promise.resolve(false);
      synth.cancel();
      const phrase = new SpeechSynthesisUtterance(text);
      phrase.voice = voice;
      phrase.lang = voice.lang;
      synth.speak(phrase);
      return Promise.resolve(true);
    } catch (e) { return Promise.resolve(false); }
  }
  function cancelSpeech() {
    try {
      if (platform === 'android') android.stopSpeech(next);
      else if (['windows', 'linux'].includes(platform)) globalThis.speechSynthesis?.cancel();
    } catch (e) { /* subtitle stays available */ }
    return Promise.resolve();
  }
  if (['windows', 'linux'].includes(platform)) {
    addEventListener('pagehide', cancelSpeech);
    document.addEventListener('visibilitychange', () => { if (document.hidden) cancelSpeech(); });
  }
  Object.defineProperties(window, {
    __fnsReply: { value(id, ok, payload) {
      const call = calls.get(id);
      if (!call) return;
      clearTimeout(call.timeout);
      calls.delete(id);
      if (ok === true) call.resolve(payload);
      else call.reject(new Error(typeof payload === 'string' ? payload : 'FNS request failed'));
    }},
    __fnsBackNative: { value() {
      const handlers = Array.from(events.get('back') || []).reverse();
      return handlers.some(handler => handler() === true);
    }},
    __fnsEvent: { value(event) {
      for (const handler of events.get(event) || []) handler();
    }},
    fnsWin: { value: Object.freeze({
      native: !!transport,
      platform, desktopSlim,
      openFontCatalog: () => post('fontCatalog'),
      listSystemFonts: () => platform === 'windows' ? post('listSystemFonts') : Promise.resolve([]),
      onSystemFontsChanged: fn => on('fontsChanged', fn),
      openCreatorTwitch: () => post('openCreatorTwitch'),
      openBrowser: () => {
        if (platform==='android') {
          try { android.setBrowserAppearance?.(...(window.fnsDesign?.browserPalette()||['','',''])); }
          catch (_) { /* Older Android host keeps its original browser theme. */ }
        }
        return post('openBrowser');
      },
      readBrowserPhoto: () => ['windows','android'].includes(platform)&&transport ? post('readBrowserPhoto') : Promise.resolve(null),
      getAutostart: () => ['windows','linux'].includes(platform)
        ? post('getAutostart') : Promise.resolve({supported:false,enabled:false}),
      setAutostart: enabled => ['windows','linux'].includes(platform)
        ? post('setAutostart', !!enabled) : Promise.resolve({supported:false,enabled:false}),
      speak,
      cancelSpeech,
      onBack: fn => on('back', fn),
      pickNoteVideo: () => desktopSlim ? post('pick_note_video') : Promise.resolve(null),
      canvas: data => ['windows','linux'].includes(platform)
        ? post('canvas', data) : Promise.reject(new Error('Модульные окна доступны в настольном FNS')),
      canvasProject: data => ['windows','linux'].includes(platform)
        ? post('canvas_project', data) : Promise.reject(new Error('Проекты модулей доступны в настольном FNS')),
      load: () => post('load'),
      save: data => post('save', data),
      syncReminders: items => post('syncReminders', items),
      openExactAlarmSettings: () => post('openExactAlarmSettings'),
      import: data => post('import', data),
      export: (name, content, format) => post('export', {name, content, format}),
      setAlwaysOnTop: v => setWindow('top', desktopSlim ? false : !!v),
      setWindowOpacity: v => setWindow('opacity', desktopSlim ? 1 : Math.max(.12, Math.min(1, v))),
      setGlass: (enabled, blur, desktop=false) => transport ? post('glass', {
        enabled: !desktopSlim && enabled === true, blur: Number.isInteger(blur) ? Math.min(32, Math.max(0, blur)) : 0,
        ...(!desktopSlim&&enabled===true&&desktop===true&&platform==='windows'?{desktop:true}:{})
      }) : Promise.resolve({supported:false, enabled:false, blur:false}),
      onGlassChanged: fn => on('glassChanged', fn),
      onWindowBlur: fn => on('blur', fn),
      onWindowFocus: fn => on('focus', fn),
      onSuspend: fn => on('suspend', fn),
      onBrowserNote: fn => on('browserNote', fn),
      onClose: fn => on('close', fn),
      cancelClose: () => post('cancelClose'),
      close: () => post('close')
    })}
  });
})();

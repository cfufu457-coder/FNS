/* Privileged communication is deliberately small. The native side registers
   its endpoint only for this top-level document. No arbitrary paths or URLs. */
(() => {
  'use strict';
  const webview = window.chrome?.webview;
  const webkit = window.webkit?.messageHandlers?.fns;
  const transport = typeof webview?.postMessage === 'function' ? webview :
                    typeof webkit?.postMessage === 'function' ? webkit : null;
  const calls = new Map(), events = new Map(), previous = new Map();
  let next = 0;
  function post(cmd, data) {
    if (!transport) return Promise.reject(new Error('FNS desktop bridge unavailable'));
    const id = ++next;
    return new Promise((resolve, reject) => {
      // A file dialog can be held open indefinitely. Never abandon the request
      // behind the user's back and risk running the same export twice.
      const timeout = cmd === 'export' ? null : setTimeout(() => {
        if (calls.delete(id)) reject(new Error('FNS: ' + cmd + ' timed out'));
      }, 45000);
      calls.set(id, {resolve, reject, timeout});
      try {
        transport.postMessage(JSON.stringify({id, cmd, data}));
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
  Object.defineProperties(window, {
    __fnsReply: { value(id, ok, payload) {
      const call = calls.get(id);
      if (!call) return;
      clearTimeout(call.timeout);
      calls.delete(id);
      if (ok === true) call.resolve(payload);
      else call.reject(new Error(typeof payload === 'string' ? payload : 'FNS request failed'));
    }},
    __fnsEvent: { value(event) {
      for (const handler of events.get(event) || []) handler();
    }},
    fnsWin: { value: Object.freeze({
      native: !!transport,
      load: () => post('load'),
      save: data => post('save', data),
      import: data => post('import', data),
      export: (name, content) => post('export', {name, content}),
      setAlwaysOnTop: v => setWindow('top', !!v),
      setWindowOpacity: v => setWindow('opacity', Math.max(.12, Math.min(1, v))),
      onWindowBlur: fn => on('blur', fn),
      onWindowFocus: fn => on('focus', fn),
      onClose: fn => on('close', fn),
      cancelClose: () => post('cancelClose'),
      close: () => post('close')
    })}
  });
})();

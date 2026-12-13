// AI Solver — userscript adapter (Safari Userscripts on iPhone/iPad, also Tampermonkey).
// Gemini is called directly from the device through GM.xmlHttpRequest; keys stay in
// the script manager's private storage on this device.
(() => {
  'use strict';
  if (globalThis.__aiSolverUserscript) return;
  globalThis.__aiSolverUserscript = true;

  const VERSION = '__AI_SOLVER_VERSION__';
  const BAKED_KEYS = /*BAKED_KEYS*/[]/*END_BAKED_KEYS*/;
  const BAKED_SITE = '__AI_SOLVER_SITE__';
  const gm = typeof GM !== 'undefined' ? GM : null;

  function gmRequest(details) {
    return new Promise((resolve, reject) => {
      const api = gm?.xmlHttpRequest || (typeof GM_xmlhttpRequest === 'function' ? GM_xmlhttpRequest : null);
      if (!api) { reject(new Error('مدير السكربتات ما يسمح بالاتصال. تأكد من إعدادات Userscripts.')); return; }
      try {
        api({
          ...details,
          onload: (response) => resolve(response),
          onerror: () => reject(new Error('تعذر الاتصال. تأكد من الإنترنت.')),
          ontimeout: () => { const error = new Error('timeout'); error.name = 'AbortError'; reject(error); },
          onabort: () => { const error = new Error('aborted'); error.name = 'AbortError'; reject(error); }
        });
      } catch (error) {
        reject(error);
      }
    });
  }

  async function request(url, { method = 'GET', headers = {}, body, timeoutMs = 120000 } = {}) {
    const response = await gmRequest({ method, url, headers, data: body, timeout: timeoutMs, responseType: 'text' });
    const text = typeof response.responseText === 'string' ? response.responseText : typeof response.response === 'string' ? response.response : '';
    return { status: Number(response.status) || 0, text };
  }

  // Never fall back to the site's localStorage: the site could read the keys there.
  const memory = new Map();
  const getValue = gm?.getValue ? (key) => gm.getValue(key)
    : typeof GM_getValue === 'function' ? async (key) => GM_getValue(key)
    : async (key) => memory.get(key);
  const setValue = gm?.setValue ? (key, value) => gm.setValue(key, value)
    : typeof GM_setValue === 'function' ? async (key, value) => GM_setValue(key, value)
    : async (key, value) => { memory.set(key, value); };

  const store = {
    async get(key) {
      const raw = await getValue(key);
      if (raw === undefined || raw === null) return undefined;
      if (typeof raw !== 'string') return raw;
      if (!raw.startsWith('j:')) return raw;
      try { return JSON.parse(raw.slice(2)); } catch { return undefined; }
    },
    set(key, value) {
      return setValue(key, `j:${JSON.stringify(value)}`);
    }
  };

  function toBase64(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return btoa(binary);
  }

  async function fetchImage(url) {
    try {
      const response = await gmRequest({ method: 'GET', url, responseType: 'arraybuffer', timeout: 15000, anonymous: false });
      if (response.status < 200 || response.status >= 300) return '';
      const headerType = /content-type:\s*([^\r\n;]+)/i.exec(String(response.responseHeaders || ''))?.[1]?.trim().toLowerCase() || '';
      let bytes = null;
      if (response.response instanceof ArrayBuffer) bytes = new Uint8Array(response.response);
      else if (response.response && typeof response.response.arrayBuffer === 'function') bytes = new Uint8Array(await response.response.arrayBuffer());
      if (!bytes || bytes.length > 8 * 1024 * 1024) return '';
      let type = headerType;
      if (!/^image\//.test(type)) {
        if (bytes[0] === 0x89 && bytes[1] === 0x50) type = 'image/png';
        else if (bytes[0] === 0xff && bytes[1] === 0xd8) type = 'image/jpeg';
        else if (bytes[0] === 0x52 && bytes[8] === 0x57) type = 'image/webp';
        else if (bytes[0] === 0x47 && bytes[1] === 0x49) type = 'image/gif';
        else return '';
      }
      if (type === 'image/svg+xml') return '';
      return `data:${type};base64,${toBase64(bytes)}`;
    } catch {
      return '';
    }
  }

  const ai = globalThis.AISolverAI.createClient({ request, store });

  (async () => {
    try {
      if (BAKED_KEYS.length) await ai.addKeys(BAKED_KEYS);
      if (/^https:\/\//.test(BAKED_SITE)) {
        const info = await ai.getInfo();
        if (!info.settings.siteUrl) await ai.saveSettings({ siteUrl: BAKED_SITE });
      }
    } catch {}
  })();

  globalThis.AISolverEngine.start({
    platform: 'userscript',
    version: VERSION,
    store,
    fetchImage,
    ai: {
      info: () => ai.getInfo(),
      saveSettings: (patch) => ai.saveSettings(patch),
      solve: (page) => ai.solve(page),
      chat: (requestBody) => ai.chat(requestBody),
      test: () => ai.test(),
      importSetup: (data) => ai.importSetup(data),
      setKeys: (text) => ai.setKeys(text)
    }
  });
})();

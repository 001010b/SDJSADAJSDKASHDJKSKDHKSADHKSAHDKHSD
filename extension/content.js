// AI Solver — extension adapter for the page. Keys never reach this script:
// every Gemini call goes through background.js.
(() => {
  'use strict';
  if (globalThis.__aiSolverContent) return;
  globalThis.__aiSolverContent = true;

  const RELOAD = 'تحدّثت الإضافة. حدّث الصفحة (F5) وجرب مرة ثانية.';
  const alive = () => { try { return Boolean(chrome.runtime?.id); } catch { return false; } };

  function call(op, payload = {}) {
    return new Promise((resolve, reject) => {
      if (!alive()) { reject(new Error(RELOAD)); return; }
      try {
        chrome.runtime.sendMessage({ type: 'ai-solver', op, ...payload }, (response) => {
          if (chrome.runtime.lastError) { reject(new Error(alive() ? 'انقطع الاتصال بالإضافة. جرّب مرة ثانية.' : RELOAD)); return; }
          if (!response?.ok) {
            const error = new Error(response?.error || 'صار خطأ في الإضافة.');
            error.code = response?.code || '';
            reject(error);
            return;
          }
          resolve(response.data);
        });
      } catch {
        reject(new Error(RELOAD));
      }
    });
  }

  const store = {
    get: async (key) => {
      if (!alive()) return undefined;
      const result = await chrome.storage.local.get(key);
      return result[key];
    },
    set: async (key, value) => {
      if (!alive()) return;
      await chrome.storage.local.set({ [key]: value });
    }
  };

  const host = {
    platform: 'extension',
    version: chrome.runtime.getManifest().version,
    store,
    ai: {
      info: () => call('info'),
      saveSettings: (patch) => call('save-settings', { patch }),
      solve: (page) => call('solve', { page }),
      chat: (request) => call('chat', { request }),
      test: () => call('test'),
      clearMemory: () => call('clear-memory'),
      importSetup: (data) => call('import-setup', { data })
    },
    fetchImage: (url) => call('fetch-image', { url }).catch(() => ''),
    captureVisible: () => call('capture'),
    openSettings: () => call('open-options').catch(() => {})
  };

  globalThis.AISolverEngine.start(host);

  if (window === window.top) {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message?.type === 'ai-solver-toggle') {
        globalThis.AISolverEngine.toggle?.();
        sendResponse({ ok: true });
      }
    });
  }
})();

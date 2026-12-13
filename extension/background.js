// AI Solver — extension service worker. Holds the Gemini keys and talks to Gemini.
importScripts('core/ai.js');

// A personal copy of the extension (made by the build script from your private
// folder) may include keys.local.js. The public copy never has it.
try { importScripts('keys.local.js'); } catch {}

const store = {
  get: async (key) => (await chrome.storage.local.get(key))[key],
  set: (key, value) => chrome.storage.local.set({ [key]: value })
};

async function request(url, { method = 'GET', headers = {}, body, timeoutMs = 120000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, { method, headers, body, signal: controller.signal, credentials: 'omit', cache: 'no-store' });
    return { status: response.status, text: await response.text() };
  } finally {
    clearTimeout(timer);
  }
}

const ai = AISolverAI.createClient({ request, store });

async function importBakedKeys() {
  const baked = Array.isArray(self.AI_SOLVER_KEYS) ? self.AI_SOLVER_KEYS : [];
  if (baked.length) await ai.addKeys(baked);
  if (typeof self.AI_SOLVER_SITE === 'string' && self.AI_SOLVER_SITE) {
    const info = await ai.getInfo();
    if (!info.settings.siteUrl) await ai.saveSettings({ siteUrl: self.AI_SOLVER_SITE });
  }
}
importBakedKeys().catch(() => {});

// Chrome stops an idle service worker after ~30 s, even during a fetch.
// Touching an extension API keeps it alive while Gemini is thinking.
async function keepAlive(task) {
  const timer = setInterval(() => { chrome.runtime.getPlatformInfo().catch(() => {}); }, 20000);
  try { return await task(); } finally { clearInterval(timer); }
}

function bytesToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

async function fetchImage(rawUrl) {
  const url = new URL(String(rawUrl || ''));
  if (!['https:', 'http:'].includes(url.protocol)) throw new Error('bad url');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(url.href, { credentials: 'include', signal: controller.signal, cache: 'force-cache' });
    const type = (response.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!response.ok || !/^image\/(png|jpe?g|webp|gif|bmp|avif|svg\+xml)$/.test(type)) throw new Error('not an image');
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (buffer.length > 8 * 1024 * 1024) throw new Error('too big');
    if (type === 'image/svg+xml') throw new Error('svg');
    return `data:${type};base64,${bytesToBase64(buffer)}`;
  } finally {
    clearTimeout(timer);
  }
}

async function handle(message, sender) {
  switch (message.op) {
    case 'info': return ai.getInfo();
    case 'save-settings': return ai.saveSettings(message.patch || {});
    case 'solve': return keepAlive(() => ai.solve(message.page || {}));
    case 'chat': return keepAlive(() => ai.chat(message.request || {}));
    case 'test': return keepAlive(() => ai.test());
    case 'clear-memory': return ai.clearMemory();
    case 'import-setup': return ai.importSetup(message.data || {});
    case 'fetch-image': return fetchImage(message.url);
    case 'capture': {
      const windowId = sender.tab?.windowId;
      return chrome.tabs.captureVisibleTab(windowId, { format: 'jpeg', quality: 85 });
    }
    case 'open-options':
      await chrome.runtime.openOptionsPage();
      return true;
    default:
      throw new Error('طلب غير معروف');
  }
}

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message?.type !== 'ai-solver' || sender.id !== chrome.runtime.id) return false;
  handle(message, sender)
    .then((data) => sendResponse({ ok: true, data }))
    .catch((error) => sendResponse({ ok: false, error: String(error?.message || error), code: error?.code || '' }));
  return true;
});

async function toggleInTab(tab) {
  if (!tab?.id) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'ai-solver-toggle' }, { frameId: 0 });
  } catch {
    // The page was open before the extension was installed or updated: inject now.
    try {
      await chrome.scripting.executeScript({ target: { tabId: tab.id, allFrames: true }, files: ['core/ai.js', 'core/page.js', 'core/engine.js', 'content.js'] });
      await new Promise((resolve) => setTimeout(resolve, 300));
      await chrome.tabs.sendMessage(tab.id, { type: 'ai-solver-toggle' }, { frameId: 0 });
    } catch {
      // Browser pages (chrome://, the Web Store) can't be scripted.
    }
  }
}

chrome.action.onClicked.addListener((tab) => toggleInTab(tab));
chrome.commands.onCommand.addListener(async (command, tab) => {
  if (command !== 'open-panel') return;
  const target = tab || (await chrome.tabs.query({ active: true, currentWindow: true }))[0];
  toggleInTab(target);
});

chrome.runtime.onInstalled.addListener(async (details) => {
  await importBakedKeys().catch(() => {});
  if (details.reason === 'install') {
    const info = await ai.getInfo();
    if (!info.keyCount) chrome.runtime.openOptionsPage();
  }
});

// AI Solver — options page (trusted extension page: the only place keys are typed on a laptop).
(() => {
  'use strict';
  const store = {
    get: async (key) => (await chrome.storage.local.get(key))[key],
    set: (key, value) => chrome.storage.local.set({ [key]: value })
  };
  const ai = AISolverAI.createClient({
    store,
    request: async (url, { method, headers, body, timeoutMs = 60000 }) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(url, { method, headers, body, signal: controller.signal, credentials: 'omit' });
        return { status: response.status, text: await response.text() };
      } finally {
        clearTimeout(timer);
      }
    }
  });

  const $ = (id) => document.getElementById(id);
  const setStatus = (text, kind = '') => { $('keyStatus').textContent = text; $('keyStatus').className = `status ${kind}`; };
  $('version').textContent = chrome.runtime.getManifest().version;
  for (const name of [AISolverAI.DEFAULT_MODEL, ...AISolverAI.FALLBACK_MODELS]) {
    const option = document.createElement('option');
    option.value = name;
    $('models').append(option);
  }

  const SWITCHES = [
    ['autoFill', 'تعبئة تلقائية', 'يعبّي الخانات مباشرة بعد الحل (تقدر تتراجع).'],
    ['secondPass', 'محاولة ثانية', 'إذا بقت خانات بدون إجابة يسأل مرة ثانية بتركيز أعلى.'],
    ['autoSubmit', 'التسليم التلقائي في وضع مدرستي', 'يسلّم بعد عد تنازلي، فقط إذا تعبّت كل الخانات بنجاح.'],
    ['bubble', 'الزر العائم في كل المواقع', 'إذا طفيته افتح الأداة من أيقونة الإضافة أو Ctrl+Shift+U.']
  ];

  async function render() {
    const info = await ai.getInfo();
    const list = $('keys');
    list.replaceChildren();
    if (!info.keys.length) {
      const empty = document.createElement('li');
      empty.textContent = 'ما فيه مفاتيح للحين.';
      empty.className = 'muted';
      list.append(empty);
    }
    for (const key of info.keys) {
      const li = document.createElement('li');
      const chip = document.createElement('span');
      chip.className = `chip ${key.bad ? 'bad' : key.coolingSeconds ? 'warn' : 'ok'}`;
      chip.textContent = key.bad ? 'مرفوض' : key.coolingSeconds ? `يرتاح ${key.coolingSeconds} ث` : 'جاهز';
      const code = document.createElement('code');
      code.textContent = key.mask;
      const remove = document.createElement('button');
      remove.textContent = 'حذف';
      remove.addEventListener('click', async () => {
        if (!confirm(`حذف المفتاح ${key.mask}؟`)) return;
        await ai.removeKey(key.index);
        render();
      });
      li.append(code, chip, remove);
      list.append(li);
    }
    $('model').value = info.settings.model;
    $('thinking').value = info.settings.thinking;
    $('siteUrl').value = info.settings.siteUrl || '';
    const switches = $('switches');
    switches.replaceChildren();
    for (const [key, title, detail] of SWITCHES) {
      const label = document.createElement('label');
      label.className = 'switch';
      const text = document.createElement('div');
      const strong = document.createElement('b');
      strong.textContent = title;
      const small = document.createElement('small');
      small.textContent = detail;
      text.append(strong, small);
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = Boolean(info.settings[key]);
      input.addEventListener('change', () => ai.saveSettings({ [key]: input.checked }));
      label.append(text, input);
      switches.append(label);
    }
  }

  $('addKeys').addEventListener('click', async () => {
    const added = await ai.addKeys($('newKeys').value);
    $('newKeys').value = '';
    setStatus(added ? `تمت إضافة ${added} مفتاح ✓` : 'ما لقيت مفتاح جديد صحيح. انسخ المفتاح كامل من Google AI Studio (يبدأ بـ AQ. أو AIza).', added ? 'ok' : 'bad');
    render();
  });
  $('test').addEventListener('click', async () => {
    $('test').disabled = true;
    setStatus('أختبر…');
    try {
      const out = await ai.test();
      setStatus(`الاتصال شغال ✓ النموذج: ${out.model} · المفتاح رقم ${out.keyIndex + 1}`, 'ok');
    } catch (error) {
      setStatus(error.message, 'bad');
    } finally {
      $('test').disabled = false;
      render();
    }
  });
  $('resetHealth').addEventListener('click', async () => {
    await ai.resetKeyHealth();
    setStatus('رجعت كل المفاتيح للخدمة.', 'ok');
    render();
  });
  $('model').addEventListener('change', () => ai.saveSettings({ model: $('model').value }));
  $('thinking').addEventListener('change', () => ai.saveSettings({ thinking: $('thinking').value }));
  $('siteUrl').addEventListener('change', async () => {
    const saved = await ai.saveSettings({ siteUrl: $('siteUrl').value });
    $('siteUrl').value = saved.siteUrl;
  });
  $('makeLink').addEventListener('click', async () => {
    const saved = await ai.saveSettings({ siteUrl: $('siteUrl').value });
    $('siteUrl').value = saved.siteUrl;
    if (!saved.siteUrl) { alert('حط رابط موقع AI Solver (يبدأ بـ https://) أول.'); return; }
    const info = await ai.getInfo();
    if (!info.keyCount) { alert('أضف مفتاح واحد على الأقل أول.'); return; }
    const link = `${saved.siteUrl}#ais=${await ai.exportSetup()}`;
    $('setupLink').value = link;
    $('setupLink').hidden = false;
    $('copyLink').disabled = false;
  });
  $('copyLink').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('setupLink').value); $('copyLink').textContent = 'تم النسخ ✓'; }
    catch { $('setupLink').select(); }
    setTimeout(() => { $('copyLink').textContent = 'نسخ'; }, 1800);
  });

  render();
})();

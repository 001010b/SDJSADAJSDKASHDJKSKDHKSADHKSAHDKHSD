// AI Solver site — everything here runs on the device; nothing is sent anywhere.
(() => {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

  function showDevice(name) {
    for (const button of document.querySelectorAll('[data-device]')) button.classList.toggle('on', button.dataset.device === name);
    for (const panel of document.querySelectorAll('[data-panel]')) panel.hidden = panel.dataset.panel !== name;
  }
  for (const button of document.querySelectorAll('[data-device]')) button.addEventListener('click', () => showDevice(button.dataset.device));
  showDevice(isIOS || /Android/i.test(navigator.userAgent) ? 'ios' : 'laptop');

  for (const button of document.querySelectorAll('[data-copy]')) {
    button.addEventListener('click', async () => {
      const source = $(button.dataset.copy);
      const text = source.value ?? source.textContent;
      try { await navigator.clipboard.writeText(text); button.textContent = 'تم ✓'; }
      catch { if (source.select) source.select(); button.textContent = 'انسخه يدوي'; }
      setTimeout(() => { button.textContent = button.dataset.copy === 'link' ? 'نسخ الرابط' : 'نسخ'; }, 1800);
    });
  }

  // Version + whether the small loader exists (it needs the site address at build time).
  fetch('dist/version.json', { cache: 'no-store' }).then((r) => (r.ok ? r.json() : null)).then((info) => {
    if (!info) return;
    $('ver').textContent = info.version;
    if (!info.loader) {
      const quick = $('quickInstall');
      quick.setAttribute('aria-disabled', 'true');
      quick.textContent = 'التثبيت السريع غير متاح (استخدم تحميل الملف)';
    }
  }).catch(() => {});

  function setStatus(text, kind = '') {
    $('keyStatus').textContent = text;
    $('keyStatus').className = `status ${kind}`;
  }

  function readInstalled() {
    const value = document.documentElement.getAttribute('data-ai-solver');
    if (!value) return null;
    const [platform, version, keys] = value.split('|');
    return { platform, version, keys: Number(keys) || 0 };
  }

  function renderInstalled() {
    const info = readInstalled();
    const badge = $('installed');
    if (!info) { badge.hidden = true; return; }
    badge.hidden = false;
    badge.textContent = `✓ الأداة مثبتة على هذا الجهاز (${info.platform === 'extension' ? 'إضافة' : 'سكربت'} ${info.version})${info.keys ? ` · ${info.keys} مفتاح` : ' · باقي المفتاح'}`;
  }
  document.addEventListener('ai-solver-ready', renderInstalled);
  new MutationObserver(renderInstalled).observe(document.documentElement, { attributes: true, attributeFilter: ['data-ai-solver'] });
  setTimeout(renderInstalled, 1500);

  function siteBase() {
    return `${location.origin}${location.pathname.replace(/[^/]*$/, '')}`;
  }

  function buildSetup() {
    const keys = AISolverAI.normalizeKeys($('keys').value);
    if (!keys.length) {
      setStatus('ما لقيت مفتاح صحيح. انسخ المفتاح كامل من Google AI Studio (يبدأ بـ AQ. أو AIza).', 'bad');
      return '';
    }
    return AISolverAI.encodeSetup({ k: keys, s: siteBase() });
  }

  $('saveHere').addEventListener('click', () => {
    const code = buildSetup();
    if (!code) return;
    if (!readInstalled()) {
      setStatus('ثبّت الأداة على هذا الجهاز أول (الخطوات فوق)، بعدها ارجع لهذي الصفحة واضغط حفظ.', 'bad');
      return;
    }
    $('keys').value = '';
    setStatus('افتحت لك نافذة الأداة: اضغط «حفظ على هذا الجهاز» فيها.', 'ok');
    // The installed extension/userscript picks the keys up from the address fragment.
    location.hash = `ais=${code}`;
  });

  $('makeLink').addEventListener('click', () => {
    const code = buildSetup();
    if (!code) return;
    $('link').value = `${siteBase()}#ais=${code}`;
    $('linkBox').hidden = false;
    setStatus('جاهز. افتح الرابط على الجهاز الثاني بعد تثبيت الأداة عليه.', 'ok');
  });
})();

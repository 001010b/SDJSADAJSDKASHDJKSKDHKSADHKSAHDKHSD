/*
 * AI Solver — floating panel, chat, settings and the automatic Madrasati mode.
 * Runs in the top frame; child frames only run the page agent from page.js.
 * The host object (extension or userscript) supplies storage and the AI calls.
 */
(function (root) {
  'use strict';
  if (root.AISolverEngine) return;

  const P_LIB = root.AISolverPage;
  const { sleep, norm } = P_LIB;
  const UI_KEY = 'aiSolver.ui.v1';
  const RUN_KEY = 'aiSolver.run.v1';
  const IS_MADRASATI = /(^|\.)madrasati\.sa$/i.test(location.hostname) || /madrasati/i.test(location.hostname);
  const MODELS = ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.6-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite'];

  const ICON = {
    spark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9z"/><path d="M19 15l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z"/></svg>',
    minus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 12h12"/></svg>',
    camera: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/></svg>',
    image: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 17l-5-5-9 8"/></svg>',
    undo: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14l-5-5 5-5"/><path d="M4 9h10a6 6 0 010 12h-3"/></svg>',
    play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5v14l11-7z"/></svg>',
    send: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 4L3 11l7 2 2 7z"/></svg>',
    copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 00-1-1H5a1 1 0 00-1 1v10a1 1 0 001 1h3"/></svg>'
  };

  const CSS = `
    :host{all:initial}
    *,*::before,*::after{box-sizing:border-box}
    .root{--bg:#ffffff;--surface:#f5f7f8;--line:#e3e8eb;--text:#1d2730;--muted:#6a7782;--accent:#0f766e;--accent-hover:#0c625b;--accent-soft:#e5f4f1;--ok:#17803d;--ok-soft:#e8f6ed;--warn:#a65c08;--warn-soft:#fcf2e3;--bad:#b42323;--bad-soft:#fcebeb;--shadow:0 16px 48px rgba(16,30,40,.18),0 2px 6px rgba(16,30,40,.08);
      font:13px/1.6 system-ui,-apple-system,"Segoe UI",Tahoma,"Noto Sans Arabic",Arial,sans-serif;color:var(--text);direction:rtl;-webkit-text-size-adjust:100%}
    @media (prefers-color-scheme:dark){.root{--bg:#171b20;--surface:#1f252b;--line:#2d353d;--text:#e4e9ee;--muted:#98a4ae;--accent:#4fbfae;--accent-hover:#66cdbd;--accent-soft:#183230;--ok:#6dcf8e;--ok-soft:#18301f;--warn:#efb35c;--warn-soft:#352a18;--bad:#f08b84;--bad-soft:#3a1f1f;--shadow:0 16px 48px rgba(0,0,0,.55)}}
    button{font:inherit;color:inherit;cursor:pointer;border:0;background:none;-webkit-tap-highlight-color:transparent}
    button:disabled{opacity:.5;cursor:default}
    [hidden]{display:none!important}
    svg{width:18px;height:18px;flex:none}
    .bubble{position:fixed;width:50px;height:50px;border-radius:50%;background:var(--accent);color:#fff;box-shadow:var(--shadow);display:grid;place-items:center;pointer-events:auto;touch-action:none;user-select:none;-webkit-user-select:none;transition:transform .15s}
    .bubble:hover{background:var(--accent-hover)}
    .bubble:active{transform:scale(.94)}
    .bubble svg{width:24px;height:24px}
    .bubble.busy::after{content:"";position:absolute;inset:-4px;border-radius:50%;border:3px solid transparent;border-top-color:var(--accent);border-left-color:var(--accent);animation:spin 1s linear infinite}
    .bubble.attention{animation:pulse 1.4s ease-in-out infinite}
    @keyframes spin{to{transform:rotate(360deg)}}
    @keyframes pulse{0%,100%{box-shadow:var(--shadow),0 0 0 0 rgba(15,118,110,.45)}50%{box-shadow:var(--shadow),0 0 0 10px rgba(15,118,110,0)}}
    .panel{position:fixed;width:384px;height:min(620px,calc(100vh - 24px));display:none;flex-direction:column;background:var(--bg);border:1px solid var(--line);border-radius:16px;box-shadow:var(--shadow);overflow:hidden;pointer-events:auto}
    .panel.open{display:flex}
    @media (max-width:640px){.panel{left:8px!important;right:8px!important;top:auto!important;bottom:calc(8px + env(safe-area-inset-bottom))!important;width:auto;height:min(74vh,640px);border-radius:18px}}
    .head{display:flex;align-items:center;gap:10px;padding:12px 14px 8px;cursor:grab;touch-action:none;user-select:none;-webkit-user-select:none}
    .logo{width:32px;height:32px;border-radius:10px;background:var(--accent-soft);color:var(--accent);display:grid;place-items:center}
    .brand{flex:1;min-width:0}
    .brand b{display:block;font-size:14px;font-weight:700;letter-spacing:.2px}
    .brand small{display:block;color:var(--muted);font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .icon{width:32px;height:32px;border-radius:9px;display:grid;place-items:center;color:var(--muted)}
    .icon:hover{background:var(--surface);color:var(--text)}
    .tabs{display:flex;gap:4px;margin:2px 14px 10px;padding:3px;background:var(--surface);border-radius:11px;border:1px solid var(--line)}
    .tabs button{flex:1;height:30px;border-radius:8px;color:var(--muted);font-weight:600;font-size:12.5px}
    .tabs button.on{background:var(--bg);color:var(--text);box-shadow:0 1px 3px rgba(0,0,0,.08)}
    .body{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;padding:0 14px 14px}
    .primary{display:flex;align-items:center;justify-content:center;gap:8px;width:100%;min-height:42px;padding:9px 14px;border-radius:11px;background:var(--accent);color:#fff;font-weight:700}
    .primary:hover:not(:disabled){background:var(--accent-hover)}
    .primary.big{min-height:48px;font-size:14.5px}
    .ghost{display:flex;align-items:center;justify-content:center;gap:6px;flex:1;min-height:38px;padding:7px 10px;border-radius:10px;background:var(--surface);border:1px solid var(--line);color:var(--text);font-weight:600;font-size:12.5px}
    .ghost:hover:not(:disabled){border-color:var(--accent);color:var(--accent)}
    .danger{color:var(--bad)}
    .row{display:flex;gap:8px;margin-top:8px}
    .card{margin-top:12px;padding:12px;border:1px solid var(--line);border-radius:12px;background:var(--surface)}
    .card h4{margin:0 0 2px;font-size:13px;font-weight:700}
    .muted{color:var(--muted);font-size:12px}
    .report{margin-top:10px}.report textarea{width:100%;box-sizing:border-box;min-height:160px;font:11px/1.5 ui-monospace,Menlo,monospace;direction:ltr;unicode-bidi:plaintext;text-align:start;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--text);padding:8px;user-select:text;-webkit-user-select:text}
    .center{text-align:center}
    .status{margin-top:10px;font-size:12.5px;color:var(--muted);min-height:20px;white-space:pre-wrap}
    .status.ok{color:var(--ok)}.status.bad{color:var(--bad)}.status.warn{color:var(--warn)}
    .steps{display:flex;gap:6px;margin-top:12px}
    .steps span{flex:1;height:4px;border-radius:4px;background:var(--line);transition:background .3s}
    .steps span.on{background:var(--accent)}
    .steps span.now{background:linear-gradient(90deg,var(--accent),var(--accent-soft),var(--accent));background-size:200% 100%;animation:move 1.2s linear infinite}
    @keyframes move{to{background-position:-200% 0}}
    .attach{display:flex;align-items:center;gap:8px;margin-top:8px;padding:8px 10px;border-radius:10px;background:var(--accent-soft);color:var(--accent);font-size:12px}
    .attach span{flex:1}
    .attach button{font-weight:700}
    .summary{margin-top:12px;font-weight:600;font-size:13px}
    .item{padding:10px 0;border-top:1px solid var(--line)}
    .item:first-child{border-top:0}
    .q{color:var(--muted);font-size:11.5px;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
    .a{display:flex;align-items:flex-start;gap:8px;margin-top:3px}
    .a p{flex:1;margin:0;font-weight:600;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text}
    .chip{flex:none;font-size:10.5px;font-weight:700;padding:2px 8px;border-radius:20px;background:var(--surface);color:var(--muted);border:1px solid var(--line)}
    .chip.ok{background:var(--ok-soft);color:var(--ok);border-color:transparent}
    .chip.warn{background:var(--warn-soft);color:var(--warn);border-color:transparent}
    .chip.bad{background:var(--bad-soft);color:var(--bad);border-color:transparent}
    .copy{width:26px;height:26px;border-radius:7px;display:grid;place-items:center;color:var(--muted)}
    .copy:hover{background:var(--surface);color:var(--accent)}
    .copy svg{width:15px;height:15px}
    .notes{white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text;font-size:12.5px}
    .run{margin-top:10px}
    .run-line{display:flex;align-items:center;gap:8px;font-weight:600}
    .dot{width:8px;height:8px;border-radius:50%;background:var(--accent);animation:blink 1.2s infinite}
    @keyframes blink{50%{opacity:.3}}
    .waitrow{flex-wrap:wrap}.waitrow button{flex:1 1 auto;white-space:nowrap;min-width:0}.waitrow .primary{flex:1 1 100%}
    .wait{margin-top:10px;padding:10px;border-radius:10px;background:var(--warn-soft);color:var(--text)}
    .wait b{display:block;color:var(--warn);margin-bottom:4px}
    .wait pre{margin:0;font:inherit;font-size:12px;white-space:pre-wrap;max-height:190px;overflow:auto;user-select:text;-webkit-user-select:text}
    .count{font-size:26px;font-weight:800;color:var(--accent);text-align:center;margin:6px 0}
    .chips{display:flex;flex-wrap:wrap;gap:6px}
    .chips button{padding:6px 11px;border-radius:20px;background:var(--surface);border:1px solid var(--line);font-size:12px;font-weight:600}
    .chips button:hover{border-color:var(--accent);color:var(--accent)}
    .chat{display:flex;flex-direction:column;gap:8px;margin-top:10px}
    .msg{padding:9px 11px;border-radius:12px;white-space:pre-wrap;overflow-wrap:anywhere;user-select:text;-webkit-user-select:text;max-width:92%}
    .msg.me{align-self:flex-start;background:var(--accent);color:#fff;border-bottom-right-radius:4px}
    .msg.ai{align-self:flex-end;background:var(--surface);border:1px solid var(--line);border-bottom-left-radius:4px}
    .msg.typing{color:var(--muted)}
    .composer{display:flex;gap:8px;align-items:flex-end;padding:10px 14px;border-top:1px solid var(--line);background:var(--bg)}
    textarea,input[type=text],select{width:100%;font:inherit;color:var(--text);background:var(--bg);border:1px solid var(--line);border-radius:10px;padding:8px 10px;outline:none}
    textarea{resize:none;min-height:40px;max-height:120px}
    textarea:focus,input:focus,select:focus{border-color:var(--accent);box-shadow:0 0 0 3px var(--accent-soft)}
    .composer .primary{width:44px;min-height:40px;padding:0;flex:none}
    label.field{display:block;margin-top:12px;font-size:12px;font-weight:600}
    label.field>span{display:block;margin-bottom:5px}
    .switch{display:flex;align-items:center;gap:10px;padding:10px 0;border-top:1px solid var(--line);cursor:pointer}
    .switch:first-of-type{border-top:0}
    .switch div{flex:1}
    .switch small{display:block;color:var(--muted);font-weight:400;font-size:11.5px}
    .toggle{position:relative;width:38px;height:22px;flex:none;border-radius:22px;background:var(--line);transition:background .2s}
    .toggle::after{content:"";position:absolute;top:3px;right:3px;width:16px;height:16px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.25);transition:transform .2s}
    .switch.on .toggle{background:var(--accent)}
    .switch.on .toggle::after{transform:translateX(-16px)}
    .keys{margin:6px 0 0;padding:0;list-style:none}
    .keys li{display:flex;align-items:center;gap:8px;padding:5px 0;font-family:ui-monospace,Consolas,monospace;font-size:12px;direction:ltr;justify-content:flex-end}
    .toast{position:fixed;left:50%;bottom:24px;transform:translateX(-50%);padding:9px 16px;border-radius:10px;background:var(--text);color:var(--bg);font-weight:600;box-shadow:var(--shadow);pointer-events:none;max-width:90vw}
    .confirm{margin-top:12px;padding:12px;border-radius:12px;border:1px solid var(--accent);background:var(--accent-soft)}
  `;

  const Engine = { started: false };
  root.AISolverEngine = Engine;

  Engine.start = function start(host) {
    if (Engine.started) return;
    Engine.started = true;
    const P = P_LIB.create({ store: host.store, fetchImage: host.fetchImage });
    if (window !== window.top) return;
    const boot = () => buildUI(host, P);
    if (document.body) boot();
    else document.addEventListener('DOMContentLoaded', boot, { once: true });
  };

  function h(tag, attrs = {}, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'class') el.className = value;
      else if (key === 'style') el.style.cssText = value;
      else if (key === 'html') el.innerHTML = value;
      else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
      else el.setAttribute(key, value === true ? '' : value);
    }
    for (const child of children.flat()) {
      if (child === null || child === undefined || child === false) continue;
      el.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return el;
  }

  function buildUI(host, P) {
    const S = {
      busy: false,
      settings: { ...(root.AISolverAI?.DEFAULT_SETTINGS || {}), bubble: true, autoFill: true, autoSubmit: true },
      info: null,
      page: null,
      result: null,
      report: null,
      manualImage: '',
      chat: [],
      chatPage: null,
      ui: {},
      drag: null,
      tab: 'solve',
      wait: null,
      runActive: false
    };

    const hostEl = document.createElement('div');
    hostEl.setAttribute(P_LIB.UI_ATTR, '');
    hostEl.style.cssText = 'all:initial!important;position:fixed!important;inset:0 auto auto 0!important;width:0!important;height:0!important;z-index:2147483647!important;pointer-events:none!important;display:block!important;visibility:visible!important;opacity:1!important;transform:none!important;filter:none!important;';
    (document.documentElement || document.body).appendChild(hostEl);
    const shadow = hostEl.attachShadow({ mode: 'closed' });
    // Constructed sheets are not blocked by a page's Content-Security-Policy (strict sites,
    // Safari). The <style> copy is a fallback for browsers without them.
    try {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(CSS);
      shadow.adoptedStyleSheets = [sheet];
    } catch {}
    shadow.append(h('style', {}, CSS));
    const rootEl = h('div', { class: 'root' });
    shadow.append(rootEl);

    // ---------------------------------------------------------- skeleton
    const bubble = h('button', { class: 'bubble', type: 'button', 'aria-label': 'AI Solver', title: 'AI Solver', html: ICON.spark, hidden: true });
    const sub = h('small', {}, 'جاهز');
    const minBtn = h('button', { class: 'icon', type: 'button', title: 'تصغير', 'aria-label': 'تصغير', html: ICON.minus });
    const head = h('header', { class: 'head' }, h('span', { class: 'logo', html: ICON.spark }), h('div', { class: 'brand' }, h('b', {}, 'AI Solver'), sub), minBtn);
    const tabButtons = {
      solve: h('button', { type: 'button', class: 'on' }, 'حل'),
      ask: h('button', { type: 'button' }, 'اسأل'),
      settings: h('button', { type: 'button' }, 'الإعدادات')
    };
    const tabs = h('nav', { class: 'tabs' }, tabButtons.solve, tabButtons.ask, tabButtons.settings);

    // Solve view
    const solveBtn = h('button', { class: 'primary big', type: 'button' }, h('span', { html: ICON.spark }), 'حل الصفحة');
    const shotBtn = h('button', { class: 'ghost', type: 'button', hidden: !host.captureVisible }, h('span', { html: ICON.camera }), 'لقطة شاشة');
    const imgBtn = h('button', { class: 'ghost', type: 'button' }, h('span', { html: ICON.image }), 'إرفاق صورة');
    const imgFile = h('input', { type: 'file', accept: 'image/*', hidden: true });
    const attach = h('div', { class: 'attach', hidden: true }, h('span', {}, 'صورة مرفقة · تنرسل مع الحل الجاي'), h('button', { type: 'button' }, 'إزالة'));
    const steps = h('div', { class: 'steps', hidden: true }, h('span'), h('span'), h('span'));
    const status = h('div', { class: 'status', role: 'status', 'aria-live': 'polite' });
    const summary = h('div', { class: 'summary' });
    const applyBtn = h('button', { class: 'primary', type: 'button', hidden: true }, 'تعبئة الإجابات');
    const undoBtn = h('button', { class: 'ghost', type: 'button', hidden: true }, h('span', { html: ICON.undo }), 'تراجع');
    const list = h('div', { class: 'card', hidden: true });
    const notes = h('div', { class: 'notes' });
    const notesCard = h('div', { class: 'card', hidden: true }, h('h4', {}, 'إجابات بدون خانة (حطها بنفسك)'), notes);
    const results = h('div', { hidden: true }, summary, h('div', { class: 'row' }, applyBtn, undoBtn), list, notesCard);

    const runBtn = h('button', { class: 'primary', type: 'button' }, h('span', { html: ICON.play }), 'تشغيل الحل التلقائي');
    const runBox = h('div', { class: 'run', hidden: true });
    const madCard = h('div', { class: 'card' },
      h('h4', {}, 'وضع مدرستي'),
      h('div', { class: 'muted' }, 'افتح صفحة الواجبات وشغّله: يفتح كل واجب ما انحل، يحله ويعبيه ويسلّمه، وينتقل للي بعده. إذا فيه شي ما قدر عليه يوقف لك تكمله.'),
      h('div', { class: 'row' }, runBtn),
      runBox);
    const setupNotice = h('div', { class: 'card', hidden: true },
      h('h4', {}, 'باقي خطوة وحدة'),
      h('div', { class: 'muted' }, 'أضف مفتاح Gemini مرة وحدة وبعدها الأداة تشتغل على طول.'),
      h('div', { class: 'row' }, h('button', { class: 'primary', type: 'button', onclick: () => switchTab('settings') }, 'فتح الإعدادات')));
    const solveView = h('section', {}, setupNotice, solveBtn, h('div', { class: 'row' }, shotBtn, imgBtn), imgFile, attach, steps, status, results, madCard);

    // Ask view
    const chips = h('div', { class: 'chips' },
      ...[['لخّص', 'لخّص لي محتوى الصفحة بنقاط واضحة'], ['اشرح', 'اشرح لي محتوى الصفحة بطريقة بسيطة'], ['حل مع شرح', 'حل كل الأسئلة في الصفحة مع شرح مختصر لكل إجابة'], ['أسئلة مراجعة', 'سوّ لي أسئلة مراجعة من محتوى الصفحة مع الإجابات']]
        .map(([label, prompt]) => h('button', { type: 'button', onclick: () => ask(prompt) }, label)));
    const chat = h('div', { class: 'chat' });
    const askInput = h('textarea', { rows: '1', placeholder: 'اكتب سؤالك عن الصفحة…' });
    const askBtn = h('button', { class: 'primary', type: 'button', 'aria-label': 'إرسال', html: ICON.send });
    const askView = h('section', { hidden: true }, chips, chat);
    const composer = h('div', { class: 'composer', hidden: true }, askInput, askBtn);

    const settingsView = h('section', { hidden: true });
    const body = h('div', { class: 'body' }, solveView, askView, settingsView);
    const panel = h('section', { class: 'panel', 'aria-label': 'AI Solver' }, head, tabs, body, composer);
    const toastEl = h('div', { class: 'toast', hidden: true });
    rootEl.append(bubble, panel, toastEl);

    // ---------------------------------------------------------- helpers
    function setStatus(text, kind = '') {
      status.textContent = text || '';
      status.className = `status${kind ? ` ${kind}` : ''}`;
    }

    let toastTimer = 0;
    function toast(text) {
      toastEl.textContent = text;
      toastEl.hidden = false;
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => { toastEl.hidden = true; }, 2600);
    }

    function setSteps(stage) {
      const order = ['read', 'think', 'fill'];
      if (!stage) { steps.hidden = true; return; }
      steps.hidden = false;
      const index = stage === 'done' ? 3 : order.indexOf(stage);
      Array.from(steps.children).forEach((bar, i) => { bar.className = i < index ? 'on' : i === index ? 'now' : ''; });
    }

    function setBusy(value) {
      S.busy = value;
      solveBtn.disabled = value;
      bubble.classList.toggle('busy', value || S.runActive);
      sub.textContent = value ? 'أشتغل…' : S.runActive ? 'وضع مدرستي يعمل' : 'جاهز';
    }

    function switchTab(name) {
      S.tab = name;
      for (const [key, button] of Object.entries(tabButtons)) button.classList.toggle('on', key === name);
      solveView.hidden = name !== 'solve';
      askView.hidden = name !== 'ask';
      settingsView.hidden = name !== 'settings';
      composer.hidden = name !== 'ask';
      if (name === 'settings') renderSettings();
      if (name === 'ask') setTimeout(() => askInput.focus(), 50);
    }

    const short = (text, max = 110) => {
      const value = norm(text, 400).replace(/\s+/g, ' ');
      return value.length > max ? `${value.slice(0, max)}…` : value;
    };

    function answerText(field, action) {
      if (!field || !action) return '';
      if (action.value !== undefined) return action.value;
      if (action.optionIds) return (field.options || []).filter((o) => action.optionIds.includes(o.id)).map((o) => o.text).join('، ') || 'بدون اختيار';
      if (action.order) return action.order.map((id, i) => `${i + 1}) ${(field.items || []).find((item) => item.id === id)?.text || id}`).join('\n');
      if (action.pairs) return action.pairs.map((pair) => `${(field.items || []).find((i) => i.id === pair.item)?.text || pair.item} ← ${(field.targets || []).find((t) => t.id === pair.target)?.text || pair.target}`).join('\n');
      return '';
    }

    async function copyText(text) {
      try { await navigator.clipboard.writeText(text); toast('تم النسخ'); }
      catch { toast('ما قدرت أنسخ؛ حدد النص وانسخه'); }
    }

    // ---------------------------------------------------------- settings / info
    async function refreshInfo() {
      try {
        S.info = await host.ai.info();
        S.settings = { ...S.settings, ...S.info.settings };
      } catch (error) {
        S.info = null;
        setStatus(error.message, 'bad');
      }
      setupNotice.hidden = Boolean(S.info?.keyCount);
      updateBubble();
      return S.info;
    }

    function isSitePage() {
      if (!document.querySelector('meta[name="ai-solver-site"]')) return false;
      const hostname = location.hostname;
      return /\.github\.io$/i.test(hostname) || hostname === 'localhost' || hostname === '127.0.0.1' ||
        Boolean(S.settings.siteUrl && location.href.startsWith(S.settings.siteUrl));
    }

    async function saveSetting(patch) {
      try {
        const saved = await host.ai.saveSettings(patch);
        S.settings = { ...S.settings, ...saved };
        updateBubble();
      } catch (error) {
        toast(error.message);
      }
    }

    function switchRow(key, title, detail) {
      const row = h('div', { class: `switch${S.settings[key] ? ' on' : ''}`, role: 'switch', tabindex: '0', 'aria-checked': String(Boolean(S.settings[key])) },
        h('div', {}, h('b', {}, title), h('small', {}, detail)), h('span', { class: 'toggle' }));
      const toggle = async () => {
        const next = !S.settings[key];
        row.classList.toggle('on', next);
        row.setAttribute('aria-checked', String(next));
        await saveSetting({ [key]: next });
      };
      row.addEventListener('click', toggle);
      row.addEventListener('keydown', (event) => { if (event.key === ' ' || event.key === 'Enter') { event.preventDefault(); toggle(); } });
      return row;
    }

    async function renderSettings() {
      settingsView.replaceChildren(h('div', { class: 'muted' }, 'أحمّل الإعدادات…'));
      await refreshInfo();
      const info = S.info || { keyCount: 0, keys: [] };
      const keyList = h('ul', { class: 'keys' }, ...info.keys.map((key) => h('li', {},
        h('span', { class: `chip ${key.bad ? 'bad' : key.coolingSeconds ? 'warn' : 'ok'}` }, key.bad ? 'مرفوض' : key.coolingSeconds ? `يرتاح ${key.coolingSeconds}ث` : 'جاهز'),
        h('span', {}, key.mask))));
      const testBtn = h('button', { class: 'ghost', type: 'button' }, 'اختبار الاتصال');
      testBtn.addEventListener('click', async () => {
        testBtn.disabled = true;
        testBtn.textContent = 'أختبر…';
        try {
          const out = await host.ai.test();
          toast(`الاتصال شغال ✓ (${out.model})`);
        } catch (error) {
          toast(error.message);
        } finally {
          testBtn.disabled = false;
          testBtn.textContent = 'اختبار الاتصال';
          renderSettings();
        }
      });
      const keysCard = h('div', { class: 'card' },
        h('h4', {}, `مفاتيح Gemini (${info.keyCount})`),
        info.keyCount ? keyList : h('div', { class: 'muted' }, 'ما فيه مفاتيح. المفتاح مجاني من Google AI Studio.'));
      if (host.openSettings) {
        keysCard.append(h('div', { class: 'row' },
          h('button', { class: 'primary', type: 'button', onclick: () => host.openSettings() }, info.keyCount ? 'إدارة المفاتيح' : 'إضافة مفتاح'),
          info.keyCount ? testBtn : null));
      } else if (isSitePage() && host.ai.setKeys) {
        const area = h('textarea', { rows: '3', placeholder: 'الصق مفتاح أو أكثر (كل مفتاح بسطر)', dir: 'ltr' });
        const save = h('button', { class: 'primary', type: 'button' }, 'حفظ المفاتيح');
        save.addEventListener('click', async () => {
          const count = await host.ai.setKeys(area.value);
          area.value = '';
          toast(count ? `تم حفظ ${count} مفتاح ✓` : 'ما لقيت مفتاح صحيح');
          renderSettings();
        });
        keysCard.append(h('label', { class: 'field' }, h('span', {}, 'استبدال المفاتيح'), area), h('div', { class: 'row' }, save, info.keyCount ? testBtn : null));
      } else {
        keysCard.append(h('div', { class: 'muted', style: 'margin-top:6px' }, 'لأمانك، إضافة المفاتيح تتم من موقع AI Solver فقط (أو برابط الإعداد).'),
          h('div', { class: 'row' },
            S.settings.siteUrl ? h('button', { class: 'primary', type: 'button', onclick: () => window.open(S.settings.siteUrl, '_blank', 'noopener') }, 'فتح موقع AI Solver') : null,
            info.keyCount ? testBtn : null));
      }

      const model = h('input', { type: 'text', dir: 'ltr', list: 'ais-models', value: S.settings.model || MODELS[0] });
      const datalist = h('datalist', { id: 'ais-models' }, ...MODELS.map((name) => h('option', { value: name })));
      model.addEventListener('change', () => saveSetting({ model: model.value }));
      const thinking = h('select', {},
        ...[['high', 'أدق (أبطأ بكثير)'], ['medium', 'متوازن (مستحسن)'], ['low', 'سريع']].map(([value, label]) => h('option', { value, selected: S.settings.thinking === value }, label)));
      thinking.addEventListener('change', () => saveSetting({ thinking: thinking.value }));

      settingsView.replaceChildren(
        keysCard,
        h('div', { class: 'card' },
          h('h4', {}, 'الذكاء'),
          h('label', { class: 'field' }, h('span', {}, 'النموذج (لو تعطل ينتقل تلقائي للبديل)'), model, datalist),
          h('label', { class: 'field' }, h('span', {}, 'مستوى التفكير'), thinking)),
        h('div', { class: 'card' },
          switchRow('autoFill', 'تعبئة تلقائية', 'يعبّي الخانات مباشرة بعد الحل (تقدر تتراجع).'),
          switchRow('secondPass', 'محاولة ثانية', 'إذا بقت خانات بدون إجابة يسأل مرة ثانية بتركيز أعلى.'),
          switchRow('autoSubmit', 'التسليم التلقائي في وضع مدرستي', 'يسلّم بعد عد تنازلي، فقط إذا تعبّت كل الخانات بنجاح.'),
          switchRow('bubble', 'الزر العائم في كل المواقع', host.openSettings ? 'إذا طفيته، افتح الأداة من أيقونة الإضافة أو Ctrl+Shift+U.' : 'إذا طفيته يظهر في مدرستي وموقع الأداة فقط.')),
        h('div', { class: 'row' }, h('button', { class: 'ghost', type: 'button', onclick: () => showReport(settingsView) }, 'تقرير مشكلة (للمطوّر)')),
        h('div', { class: 'row' }, h('button', { class: 'ghost', type: 'button', onclick: async (event) => {
          if (!host.ai.clearMemory) return;
          await host.ai.clearMemory();
          event.target.textContent = 'انمسحت ✓';
        } }, 'مسح الإجابات المحفوظة')),
        h('div', { class: 'muted center', style: 'margin-top:12px' }, `AI Solver ${host.version} · ${host.platform === 'extension' ? 'إضافة المتصفح' : 'سكربت الجوال'}`)
      );
    }

    function updateBubble() {
      const open = panel.classList.contains('open');
      const allowed = S.settings.bubble !== false || IS_MADRASATI || isSitePage() || S.runActive || S.forceBubble;
      bubble.hidden = open || !allowed;
    }

    // ---------------------------------------------------------- position / drag
    function clamp(el, left, top) {
      const rect = el.getBoundingClientRect();
      const width = rect.width || 50;
      const height = rect.height || 50;
      return {
        left: Math.max(6, Math.min(window.innerWidth - width - 6, left)),
        top: Math.max(6, Math.min(window.innerHeight - height - 6, top))
      };
    }

    function place(el, left, top) {
      const pos = clamp(el, left, top);
      el.style.left = `${pos.left}px`;
      el.style.top = `${pos.top}px`;
      return pos;
    }

    function saveUI() { host.store.set(UI_KEY, S.ui).catch?.(() => {}); }

    function openPanel() {
      panel.classList.add('open');
      updateBubble();
      const rect = panel.getBoundingClientRect();
      const pos = S.ui.panel || { left: window.innerWidth - rect.width - 16, top: window.innerHeight - rect.height - 16 };
      S.ui.panel = place(panel, pos.left, pos.top);
    }

    function closePanel() {
      panel.classList.remove('open');
      updateBubble();
      if (!bubble.hidden) {
        const pos = S.ui.bubble || { left: window.innerWidth - 70, top: window.innerHeight - 90 };
        S.ui.bubble = place(bubble, pos.left, pos.top);
      }
    }

    function beginDrag(event, el, tap) {
      if (event.button !== undefined && event.button !== 0) return;
      if (window.innerWidth <= 640 && el === panel) return;
      const rect = el.getBoundingClientRect();
      S.drag = { el, x: event.clientX, y: event.clientY, left: rect.left, top: rect.top, moved: false, tap };
      try { event.currentTarget.setPointerCapture(event.pointerId); } catch {}
    }

    function moveDrag(event) {
      if (!S.drag) return;
      const dx = event.clientX - S.drag.x;
      const dy = event.clientY - S.drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 6) S.drag.moved = true;
      if (S.drag.moved) {
        const pos = place(S.drag.el, S.drag.left + dx, S.drag.top + dy);
        if (S.drag.el === panel) S.ui.panel = pos; else S.ui.bubble = pos;
      }
    }

    function endDrag() {
      if (!S.drag) return;
      const { tap, moved } = S.drag;
      S.drag = null;
      saveUI();
      if (tap && !moved) openPanel();
    }

    bubble.addEventListener('pointerdown', (event) => beginDrag(event, bubble, true));
    bubble.addEventListener('pointermove', moveDrag);
    bubble.addEventListener('pointerup', endDrag);
    bubble.addEventListener('pointercancel', endDrag);
    bubble.addEventListener('keydown', (event) => { if (event.key === 'Enter' || event.key === ' ') openPanel(); });
    head.addEventListener('pointerdown', (event) => { if (!event.target.closest('button')) beginDrag(event, panel, false); });
    head.addEventListener('pointermove', moveDrag);
    head.addEventListener('pointerup', endDrag);
    head.addEventListener('pointercancel', endDrag);
    minBtn.addEventListener('click', closePanel);
    window.addEventListener('resize', () => {
      if (panel.classList.contains('open') && S.ui.panel) place(panel, S.ui.panel.left, S.ui.panel.top);
      if (!bubble.hidden && S.ui.bubble) place(bubble, S.ui.bubble.left, S.ui.bubble.top);
    }, { passive: true });
    for (const type of ['keydown', 'keyup', 'keypress']) panel.addEventListener(type, (event) => event.stopPropagation());
    for (const [name, button] of Object.entries(tabButtons)) button.addEventListener('click', () => switchTab(name));

    // ---------------------------------------------------------- images
    shotBtn.addEventListener('click', async () => {
      shotBtn.disabled = true;
      hostEl.style.setProperty('visibility', 'hidden', 'important');
      try {
        await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        await sleep(80);
        const dataUrl = await host.captureVisible();
        hostEl.style.setProperty('visibility', 'visible', 'important');
        S.manualImage = await P_LIB.resizeBlob(P_LIB.dataUrlToBlob(dataUrl), 900000);
        attach.hidden = !S.manualImage;
        toast(S.manualImage ? 'تم التقاط الشاشة ✓' : 'ما قدرت ألتقط الشاشة');
      } catch (error) {
        toast(error.message || 'ما قدرت ألتقط الشاشة');
      } finally {
        hostEl.style.setProperty('visibility', 'visible', 'important');
        shotBtn.disabled = false;
      }
    });
    imgBtn.addEventListener('click', () => { imgFile.value = ''; imgFile.click(); });
    imgFile.addEventListener('change', async () => {
      const file = imgFile.files?.[0];
      if (!file) return;
      if (file.size > 25 * 1024 * 1024) { toast('الصورة كبيرة جدًا'); return; }
      S.manualImage = await P_LIB.resizeBlob(file, 900000);
      attach.hidden = !S.manualImage;
      toast(S.manualImage ? 'تم إرفاق الصورة ✓' : 'ما قدرت أفتح الصورة');
    });
    attach.querySelector('button').addEventListener('click', () => { S.manualImage = ''; attach.hidden = true; });

    // ---------------------------------------------------------- solve
    function renderResults() {
      const { page, result, report } = S;
      if (!page || !result) { results.hidden = true; return; }
      results.hidden = false;
      summary.textContent = result.summary || '';
      const reportById = new Map((report?.results || []).map((item) => [item.fieldId, item]));
      const actionById = new Map(result.actions.map((action) => [action.fieldId, action]));
      list.replaceChildren();
      for (const field of page.fields) {
        const action = actionById.get(field.id);
        const outcome = reportById.get(field.id);
        let chip;
        if (result.skip.includes(field.id)) chip = h('span', { class: 'chip' }, 'تخطّي');
        else if (!action) chip = h('span', { class: 'chip bad' }, 'بدون إجابة');
        else if (outcome?.ok) chip = h('span', { class: 'chip ok' }, 'تم ✓');
        else if (outcome) chip = h('span', { class: 'chip warn', title: outcome.reason || '' }, 'عبّها بنفسك');
        else chip = h('span', { class: 'chip' }, 'جاهز');
        const text = action ? answerText(field, action) : result.skip.includes(field.id) ? 'ليست سؤال' : '—';
        const row = h('div', { class: 'item' },
          h('div', { class: 'q' }, `${field.id} · ${short(field.question || field.label || '')}`),
          h('div', { class: 'a' }, h('p', {}, text), chip,
            action ? h('button', { class: 'copy', type: 'button', title: 'نسخ', html: ICON.copy, onclick: () => copyText(text) }) : null));
        if (outcome && !outcome.ok && outcome.reason) row.append(h('div', { class: 'muted' }, outcome.reason));
        if (result.unsure.includes(field.id)) row.append(h('div', { class: 'muted' }, 'إجابة مرجّحة (غير متأكد ١٠٠٪)'));
        list.append(row);
      }
      list.hidden = !page.fields.length;
      notes.textContent = result.notes || '';
      notesCard.hidden = !result.notes;
      applyBtn.hidden = Boolean(report) || !result.actions.length;
      undoBtn.hidden = !report || !(report.results || []).some((item) => item.ok);
    }

    async function solve({ auto = false } = {}) {
      if (S.busy) return { ok: false, error: new Error('في عملية شغالة') };
      setBusy(true);
      results.hidden = true;
      try {
        if (!S.info?.keyCount) await refreshInfo();
        if (!S.info?.keyCount) {
          const error = new Error('أضف مفتاح Gemini أول من الإعدادات.');
          error.code = 'no-keys';
          throw error;
        }
        setSteps('read');
        setStatus('أقرأ الصفحة كاملة…');
        const timings = { read: 0, think: 0, fill: 0 };
        let mark = Date.now();
        const page = await P.collect({ manualImage: S.manualImage });
        timings.read = Math.round((Date.now() - mark) / 1000);
        setSteps('think');
        mark = Date.now();
        const thinkingText = `أحل ${page.fields.length ? `${page.fields.length} خانة` : 'محتوى الصفحة'}${page.images.length ? ` مع ${page.images.length} صورة` : ''}…`;
        setStatus(thinkingText);
        const ticker = setInterval(() => {
          const secs = Math.round((Date.now() - mark) / 1000);
          setStatus(`${thinkingText} ${secs}ث${secs > 45 ? ' (Gemini بطيء شوي، لا تسكّر الصفحة)' : ''}`);
        }, 1000);
        let raw;
        try { raw = await host.ai.solve(page); } finally { clearInterval(ticker); }
        timings.think = Math.round((Date.now() - mark) / 1000);
        S.timings = { ...timings, fields: page.fields.length, images: page.images.length, model: raw?.model || '' };
        const list = (value) => (Array.isArray(value) ? value : []);
        const result = { ...raw, actions: list(raw?.actions), skip: list(raw?.skip), unsure: list(raw?.unsure), unanswered: list(raw?.unanswered), notes: String(raw?.notes || ''), summary: String(raw?.summary || '') };
        S.manualImage = '';
        attach.hidden = true;
        S.page = page;
        S.result = result;
        S.report = null;
        if ((auto || S.settings.autoFill) && result.actions.length) {
          setSteps('fill');
          setStatus('أعبّي الخانات…');
          mark = Date.now();
          S.report = await P.apply(result.actions);
          S.timings.fill = Math.round((Date.now() - mark) / 1000);
        }
        setSteps('done');
        renderResults();
        const filled = (S.report?.results || []).filter((item) => item.ok).length;
        const failed = (S.report?.results || []).filter((item) => !item.ok).length;
        let message = S.report
          ? `تم ✓ عبّيت ${filled} من ${page.fields.length} خانة${failed ? ` · ${failed} تحتاجك` : ''}.`
          : result.actions.length ? `جهّزت ${result.actions.length} إجابة. اضغط «تعبئة الإجابات».` : page.fields.length ? 'ما طلعت إجابات للخانات.' : 'الإجابات تحت.';
        if (!page.fields.length && !result.notes) message = 'ما لقيت خانات إجابة في الصفحة. جرّب تبويب «اسأل».';
        if (!page.fullPage) message += ' (بعض المحتوى ممكن ما تحمّل)';
        if (raw?.remembered) message += ` (${raw.remembered} من الإجابات المحفوظة)`;
        message += `\nقراءة ${S.timings.read}ث · تفكير ${S.timings.think}ث${S.report ? ` · تعبئة ${S.timings.fill}ث` : ''}`;
        setStatus(message, failed || result.unanswered.length ? 'warn' : 'ok');
        return { ok: true, page, result, report: S.report };
      } catch (error) {
        setSteps(null);
        S.lastError = error.message || String(error);
        setStatus(error.message || 'صار خطأ', 'bad');
        if (error.code === 'no-keys') { setupNotice.hidden = false; }
        return { ok: false, error };
      } finally {
        setBusy(false);
        setTimeout(() => { if (!S.busy) setSteps(null); }, 1800);
      }
    }

    solveBtn.addEventListener('click', () => solve());
    applyBtn.addEventListener('click', async () => {
      if (!S.result || S.busy) return;
      setBusy(true);
      try {
        S.report = await P.apply(S.result.actions);
        renderResults();
        const ok = S.report.results.filter((item) => item.ok).length;
        setStatus(`عبّيت ${ok} من ${S.result.actions.length}.`, ok === S.result.actions.length ? 'ok' : 'warn');
      } finally {
        setBusy(false);
      }
    });
    undoBtn.addEventListener('click', async () => {
      const out = await P.undo();
      S.report = null;
      renderResults();
      setStatus(out.count ? `رجّعت ${out.count} خانة.` : 'ما فيه شي أرجّعه.');
    });

    // ---------------------------------------------------------- chat
    function addMessage(role, text) {
      const clean = String(text || '').replace(/\*\*(.+?)\*\*/g, '$1').replace(/^#{1,6}\s*/gm, '').replace(/^\s*[-*]\s+/gm, '• ');
      const el = h('div', { class: `msg ${role === 'user' ? 'me' : 'ai'}` }, clean);
      chat.append(el);
      body.scrollTop = body.scrollHeight;
      return el;
    }

    async function ask(question) {
      const text = norm(question, 8000);
      if (!text || S.busy) return;
      switchTab('ask');
      askInput.value = '';
      addMessage('user', text);
      const typing = addMessage('model', 'أقرأ الصفحة وأفكر…');
      typing.classList.add('typing');
      setBusy(true);
      try {
        if (!S.chatPage || S.chatPage.url !== `${location.origin}${location.pathname}` || Date.now() - S.chatPage.at > 120000) {
          const page = await P.collect({ probe: false });
          S.chatPage = { ...page, at: Date.now() };
        }
        const images = [...(S.manualImage ? [{ id: 'I1', dataUrl: S.manualImage, note: 'صورة أرفقها المستخدم' }] : []), ...S.chatPage.images.slice(0, 8)];
        const history = S.chat.slice(-12);
        const out = await host.ai.chat({ question: text, page: { title: S.chatPage.title, text: S.chatPage.text }, history, images });
        S.chat.push({ role: 'user', text }, { role: 'model', text: out.text });
        typing.remove();
        addMessage('model', out.text);
      } catch (error) {
        typing.remove();
        addMessage('model', `⚠️ ${error.message}`);
      } finally {
        setBusy(false);
      }
    }

    askBtn.addEventListener('click', () => ask(askInput.value));
    askInput.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
        event.preventDefault();
        ask(askInput.value);
      }
    });
    askInput.addEventListener('input', () => {
      askInput.style.height = 'auto';
      askInput.style.height = `${Math.min(120, askInput.scrollHeight)}px`;
    });

    // ---------------------------------------------------------- Madrasati automatic mode
    const getRun = async () => {
      const run = await host.store.get(RUN_KEY);
      return run && run.active ? run : null;
    };
    const saveRun = (run) => host.store.set(RUN_KEY, run);
    let loopRunning = false;

    function renderRunIdle(message = '') {
      S.runActive = false;
      setBusy(S.busy);
      runBtn.hidden = false;
      runBox.hidden = !message;
      runBox.replaceChildren(message ? h('div', { class: 'muted' }, message) : '');
      bubble.classList.remove('attention');
      updateBubble();
    }

    function runStatus(text, run) {
      S.runActive = true;
      setBusy(S.busy);
      runBtn.hidden = true;
      runBox.hidden = false;
      const stop = h('button', { class: 'ghost danger', type: 'button', onclick: () => stopRun() }, 'إيقاف');
      runBox.replaceChildren(
        h('div', { class: 'run-line' }, h('span', { class: 'dot' }), h('span', {}, text)),
        run ? h('div', { class: 'muted' }, `خلّصت ${run.solved || 0} واجب`) : '',
        h('div', { class: 'row' }, stop));
      sub.textContent = text;
    }

    async function showReport(where) {
      const box = h('div', { class: 'card report' }, h('h4', {}, 'تقرير للمطوّر'), h('div', { class: 'muted' }, 'أجهّز التقرير…'));
      where.prepend(box);
      let text = '';
      try {
        const lines = [
          `AI Solver ${host.version} · ${host.platform} · ${navigator.userAgent.slice(0, 120)}`,
          `شاشة: ${window.innerWidth}x${window.innerHeight}`,
          S.timings ? `آخر حل: قراءة ${S.timings.read}ث · تفكير ${S.timings.think}ث · تعبئة ${S.timings.fill}ث · خانات ${S.timings.fields} · صور ${S.timings.images} · ${S.timings.model}` : 'ما فيه حل سابق',
          S.lastError ? `آخر خطأ: ${S.lastError}` : '',
          `الإعدادات: تفكير ${S.settings.thinking} · نموذج ${S.settings.model} · تسليم تلقائي ${S.settings.autoSubmit}`
        ];
        if (S.page) {
          lines.push(`الخانات (${S.page.fields.length}):`);
          const results = new Map((S.report?.results || []).map((item) => [item.fieldId, item]));
          for (const field of S.page.fields.slice(0, 40)) {
            const item = results.get(field.id);
            lines.push(`  ${field.id} ${field.type}/${field.control} ${item ? (item.ok ? 'تم' : `فشل: ${item.reason || ''}`) : '-'} · ${short(field.question, 60)}`);
          }
        }
        const actions = await P.findActions();
        lines.push(`أزرار مكتشفة: تسليم[${actions.submit.map((a) => a.label).join(' | ')}] التالي[${actions.next.map((a) => a.label).join(' | ')}] عودة[${(actions.back || []).map((a) => a.label).join(' | ')}] حفظ[${(actions.save || []).map((a) => a.label).join(' | ')}] مقفلة[${(actions.disabled || []).map((a) => a.label).join(' | ')}] بدء[${actions.start.length}]`);
        lines.push(await P.describe());
        text = lines.filter(Boolean).join('\n');
      } catch (error) {
        text = `ما قدرت أجهز التقرير: ${error.message}`;
      }
      const area = h('textarea', { readonly: true });
      area.value = text;
      const copy = h('button', { class: 'primary', type: 'button' }, 'نسخ التقرير');
      copy.addEventListener('click', async () => {
        try { await navigator.clipboard.writeText(text); copy.textContent = 'تم النسخ ✓'; }
        catch { area.focus(); area.select(); try { document.execCommand('copy'); copy.textContent = 'تم النسخ ✓'; } catch { copy.textContent = 'حدّد النص وانسخه'; } }
      });
      box.replaceChildren(h('h4', {}, 'تقرير للمطوّر'),
        h('div', { class: 'muted' }, 'انسخه وأرسله. فيه نصوص الأزرار والأسئلة بس، بدون مفاتيح.'),
        area, h('div', { class: 'row' }, copy, h('button', { class: 'ghost', type: 'button', onclick: () => box.remove() }, 'إغلاق')));
      body.scrollTop = 0;
    }

    function waitForUser({ title, detail = '', buttons = ['continue', 'stop'] }) {
      const labels = { continue: 'كمّلت — تابع', retry: 'أعد المحاولة', skip: 'تخطَّ هذا الواجب', stop: 'إيقاف', report: 'تقرير المشكلة' };
      if (!buttons.includes('report')) buttons = [...buttons, 'report'];
      openPanel();
      switchTab('solve');
      bubble.classList.add('attention');
      return new Promise((resolve) => {
        const finish = (choice) => {
          bubble.classList.remove('attention');
          S.wait = null;
          resolve(choice);
        };
        S.wait = { resolve: finish };
        runBtn.hidden = true;
        runBox.hidden = false;
        runBox.replaceChildren(h('div', { class: 'wait' }, h('b', {}, title), detail ? h('pre', {}, detail) : ''),
          h('div', { class: 'row waitrow' }, ...buttons.map((key) => h('button', {
            class: key === 'continue' || key === 'retry' ? 'primary' : `ghost${key === 'stop' ? ' danger' : ''}`,
            type: 'button',
            onclick: () => (key === 'report' ? showReport(solveView) : finish(key))
          }, labels[key]))));
        body.scrollTop = Math.max(0, runBox.offsetTop - 60);
      });
    }

    function countdown(seconds, label = 'التسليم') {
      openPanel();
      return new Promise((resolve) => {
        let left = seconds;
        const counter = h('div', { class: 'count' }, String(left));
        const cancel = h('button', { class: 'ghost danger', type: 'button' }, 'إلغاء التسليم');
        runBox.hidden = false;
        runBox.replaceChildren(h('div', { class: 'muted center' }, `كل الخانات تعبّت ✓ أضغط «${label}» خلال`), counter, h('div', { class: 'row' }, cancel));
        const timer = setInterval(() => {
          left -= 1;
          counter.textContent = String(left);
          if (left <= 0) { clearInterval(timer); resolve(true); }
        }, 1000);
        cancel.addEventListener('click', () => { clearInterval(timer); resolve(false); });
      });
    }

    function loadingVisible() {
      return Array.from(document.querySelectorAll('[class*="spinner" i],[class*="loading" i],[class*="loader" i],[aria-busy="true"],.mat-progress-spinner,.mat-mdc-progress-spinner'))
        .some((el) => {
          if (!P_LIB.isShown(el) || /lazy|loaded/i.test(String(el.className))) return false;
          const rect = el.getBoundingClientRect();
          if (rect.width >= window.innerWidth * 0.95 || rect.bottom < 0 || rect.top > window.innerHeight) return false;
          try { if (Number(getComputedStyle(el).opacity) < 0.1) return false; } catch {}
          return true;
        });
    }

    async function settle(maxMs = 6000, quietMs = 350) {
      const started = Date.now();
      let last = Date.now();
      const observer = new MutationObserver(() => { last = Date.now(); });
      try { observer.observe(document.documentElement, { subtree: true, childList: true, attributes: true, characterData: true }); } catch {}
      try {
        while (Date.now() - started < maxMs) {
          await sleep(100);
          if (Date.now() - last >= quietMs && !loadingVisible()) break;
        }
      } finally {
        observer.disconnect();
      }
    }

    function pageHash() { try { return P_LIB.hash(String(document.body.innerText || '').slice(0, 20000)); } catch { return ''; } }

    // Click, then return as soon as the page reacts (new address, new content), not after a fixed wait.
    async function clickAndWait(entry, timeout = 10000) {
      const beforeUrl = location.href;
      const textBefore = pageHash();
      await P.clickAction(entry);
      return waitForChange(beforeUrl, timeout, textBefore);
    }

    async function waitForChange(beforeUrl, timeout = 12000, textBefore = null) {
      const started = Date.now();
      const textNow = pageHash;
      if (textBefore === null) textBefore = textNow();
      else if (location.href !== beforeUrl || textNow() !== textBefore) return true;
      let mutations = 0;
      const observer = new MutationObserver((records) => { mutations += records.length; });
      try { observer.observe(document.body, { subtree: true, childList: true }); } catch {}
      try {
        while (Date.now() - started < timeout) {
          await sleep(100);
          if (location.href !== beforeUrl) return true;
          if (mutations > 40 && Date.now() - started > 300) return true;
          if (Date.now() - started > 150 && textNow() !== textBefore) return true;
        }
        return false;
      } finally {
        observer.disconnect();
      }
    }

    async function startRun() {
      await refreshInfo();
      if (!S.info?.keyCount) {
        setStatus('أضف مفتاح Gemini أول.', 'bad');
        switchTab('settings');
        return;
      }
      const run = { active: true, host: location.host, listUrl: '', handled: [], attempts: {}, solved: 0, startedAt: Date.now(), current: null };
      await saveRun(run);
      runStatus('بدأ وضع مدرستي…', run);
      runLoop();
    }

    async function stopRun(message = 'توقف وضع مدرستي.') {
      const run = await host.store.get(RUN_KEY);
      if (run) {
        run.active = false;
        await saveRun(run);
      }
      if (S.wait) S.wait.resolve('stop');
      renderRunIdle(message);
    }

    async function finishRun() {
      const run = await host.store.get(RUN_KEY);
      const solved = run?.solved || 0;
      await stopRun(solved ? `خلصت ✓ حليت وسلّمت ${solved} واجب. ما بقى واجبات جديدة.` : 'ما لقيت واجبات ما انحلت في هذي الصفحة.');
      toast('خلص وضع مدرستي');
    }

    async function classify() {
      const actions = await P.findActions();
      const quick = await P.collect({ light: true });
      if (quick.count > 0 && (actions.submit.length || actions.next.length)) return { type: 'homework', actions };
      // A list of homework: «حل الواجب» buttons, or page numbers under the list.
      if (actions.start.length || (actions.pager && quick.count === 0)) return { type: 'list', actions };
      if (quick.count > 0) return { type: 'homework', actions };
      return { type: 'unknown', actions };
    }

    // «تم إرسال الاختبار بنجاح» + «إغلاق»: close such windows; nothing happens if there are none.
    async function closeNotices(run) {
      for (let i = 0; i < 3; i += 1) {
        const actions = await P.findActions();
        if (!actions.dismiss?.length) return;
        runStatus(`أسكّر النافذة («${short(actions.dismiss[0].label, 20)}»)…`, run);
        await P.clickAction(actions.dismiss[0]);
        await sleep(350);
      }
    }

    async function leaveHomework(done) {
      const run = await getRun();
      if (!run) return 'stop';
      if (done && run.current?.sig && !run.handled.includes(run.current.sig)) run.handled.push(run.current.sig);
      if (done) run.solved = (run.solved || 0) + 1;
      run.current = null;
      await saveRun(run);
      // Many sites show the result with a «عودة» button that leads back to the list
      // (often without changing the address): press it first.
      await settle(3000, 300);
      await closeNotices(run);
      const actions = await P.findActions();
      const onList = actions.start.length > 0 || Boolean(actions.pager);
      if (actions.back?.length && !onList) {
        runStatus(`أضغط «${short(actions.back[0].label, 25)}»…`, run);
        const before = location.href;
        await clickAndWait(actions.back[0], 8000);
        await settle(4000, 300);
        if (!(await getRun())) return 'stop';
        if (location.href !== before) return 'next';
      }
      if (!run.listUrl) {
        await stopRun(done ? 'خلصت هذا الواجب ✓ (شغّل الوضع من صفحة الواجبات عشان يكمل على الباقي).' : 'توقف.');
        return 'stop';
      }
      if (location.href !== run.listUrl) {
        runStatus('أرجع لقائمة الواجبات…', run);
        location.href = run.listUrl;
        return 'navigated';
      }
      return 'next';
    }

    function describeProblems(outcome) {
      const lines = [];
      const fields = new Map(outcome.page.fields.map((field) => [field.id, field]));
      const actions = new Map(outcome.result.actions.map((action) => [action.fieldId, action]));
      for (const item of outcome.report?.results || []) {
        if (item.ok) continue;
        const field = fields.get(item.fieldId);
        lines.push(`• ${short(field?.question, 80)}\n  الإجابة: ${answerText(field, actions.get(item.fieldId))}`);
      }
      for (const id of outcome.result.unanswered || []) {
        lines.push(`• ${short(fields.get(id)?.question, 80)}\n  ما طلعت لها إجابة`);
      }
      if (outcome.result.notes) lines.push(`إجابات بدون خانة:\n${outcome.result.notes}`);
      return lines;
    }

    // What makes one page of questions different from the next.
    function pageSignature(page) {
      return P_LIB.hash((page?.fields || []).map((field) => field.question || field.label || '').join('|') || page?.text?.slice(0, 3000) || '');
    }

    async function findPageActions() {
      let actions = await P.findActions();
      if (actions.next.length || actions.submit.length) return actions;
      // The finish button often renders only near the bottom.
      try { window.scrollTo(0, document.documentElement.scrollHeight); } catch {}
      await sleep(400);
      actions = await P.findActions();
      if (!actions.next.length && !actions.submit.length) {
        await settle(2500, 350);
        actions = await P.findActions();
      }
      return actions;
    }

    async function doHomework() {
      const visited = new Set();
      for (let step = 0; step < 40; step += 1) {
        let run = await getRun();
        if (!run) return 'stop';
        runStatus(`أحل ${run.current?.title ? `«${short(run.current.title, 40)}»` : 'الواجب'}${step ? ` · صفحة ${step + 1}` : ''}…`, run);
        const outcome = await solve({ auto: true });
        run = await getRun();
        if (!run) return 'stop';
        if (!outcome.ok) {
          const choice = await waitForUser({ title: 'صار خطأ أثناء الحل', detail: outcome.error?.message || '', buttons: ['retry', 'skip', 'stop'] });
          if (choice === 'stop') { await stopRun(); return 'stop'; }
          if (choice === 'skip') return leaveHomework(false);
          step -= 1;
          continue;
        }
        const problems = describeProblems(outcome);
        if (problems.length) {
          const choice = await waitForUser({ title: 'هذي ما قدرت عليها — كمّلها بنفسك ثم اضغط تابع', detail: problems.join('\n'), buttons: ['continue', 'skip', 'stop'] });
          if (choice === 'stop') { await stopRun(); return 'stop'; }
          if (choice === 'skip') return leaveHomework(false);
          runStatus('تمام، أكمل…', run);
        }
        await sleep(150);
        const signature = pageSignature(outcome.page);
        let actions = await findPageActions();

        // More pages in this homework: go next first (even if a finish button is also shown).
        if (actions.next.length) {
          if (visited.has(signature)) {
            const choice = await waitForUser({ title: 'ضغطت «التالي» بس الصفحة ما تغيّرت', detail: 'غالبًا فيه سؤال لازم يتجاوب أو الموقع يبي شي ثاني. انتقل للصفحة اللي بعدها بنفسك ثم اضغط «كمّلت — تابع».', buttons: ['continue', 'skip', 'stop'] });
            if (choice === 'stop') { await stopRun(); return 'stop'; }
            if (choice === 'skip') return leaveHomework(false);
            visited.clear();
            await settle();
            continue;
          }
          visited.add(signature);
          runStatus(`أنتقل للصفحة التالية («${short(actions.next[0].label, 25)}»)…`, run);
          await clickAndWait(actions.next[0], 10000);
          await settle();
          continue;
        }

        // Some sites need «حفظ» before the finish button appears.
        if (!actions.submit.length && actions.save?.length) {
          runStatus(`أضغط «${short(actions.save[0].label, 25)}»…`, run);
          await P.clickAction(actions.save[0]);
          await settle(5000, 400);
          actions = await findPageActions();
        }

        if (actions.submit.length) {
          const target = actions.submit[0];
          if (!S.settings.autoSubmit) {
            const choice = await waitForUser({ title: `جاهز — اضغط «${short(target.label, 30)}» بنفسك`, detail: 'راجع الإجابات واضغط الزر، بعدها اضغط «كمّلت — تابع».', buttons: ['continue', 'stop'] });
            if (choice === 'stop') { await stopRun(); return 'stop'; }
            return leaveHomework(true);
          }
          const go = await countdown(2, short(target.label, 30));
          if (!(await getRun())) return 'stop';
          if (!go) {
            const choice = await waitForUser({ title: 'وقفت التسليم', detail: 'سلّم بنفسك إذا تبي، بعدها اضغط «كمّلت — تابع».', buttons: ['continue', 'stop'] });
            if (choice === 'stop') { await stopRun(); return 'stop'; }
            return leaveHomework(true);
          }
          runStatus(`أضغط «${short(target.label, 30)}»…`, run);
          const before = location.href;
          const pageText = () => { try { return P_LIB.hash(String(document.body.innerText || '').slice(0, 20000)); } catch { return ''; } };
          const textBefore = pageText();
          let confirmed = false;
          await P.clickAction(target);
          for (let i = 0; i < 3; i += 1) {
            await sleep(i ? 500 : 700);
            const after = await P.findActions();
            if (!after.confirm.length) break;
            runStatus(`أأكّد («${short(after.confirm[0].label, 20)}»)…`, run);
            await P.clickAction(after.confirm[0]);
            confirmed = true;
          }
          await settle(5000, 400);
          const after = await P.findActions();
          // Nothing happened at all: same address, same text, no dialog, button still there.
          const stillThere = !confirmed && location.href === before && pageText() === textBefore &&
            after.submit.some((entry) => entry.label === target.label);
          if (stillThere) {
            const choice = await waitForUser({ title: `ضغطت «${short(target.label, 30)}» بس ما تغيّر شي`, detail: 'ممكن فيه سؤال ناقص أو الموقع يبي تأكيد. كمّل بنفسك ثم اضغط «كمّلت — تابع».', buttons: ['continue', 'retry', 'skip', 'stop'] });
            if (choice === 'stop') { await stopRun(); return 'stop'; }
            if (choice === 'skip') return leaveHomework(false);
            if (choice === 'retry') { visited.clear(); continue; }
          }
          return leaveHomework(true);
        }

        const locked = (actions.disabled || []).filter((entry) => entry.kind === 'submit' || entry.kind === 'next');
        const choice = await waitForUser(locked.length
          ? { title: `زر «${short(locked[0].label, 30)}» موجود بس مقفّل`, detail: 'غالبًا فيه سؤال ما انحل أو ناقص. كمّله بنفسك واضغط الزر، بعدها «كمّلت — تابع».', buttons: ['continue', 'retry', 'skip', 'stop'] }
          : { title: 'ما لقيت زر التسليم', detail: 'سلّم بنفسك ثم اضغط «كمّلت — تابع». واضغط «تقرير المشكلة» وأرسله عشان أضيف الزر.', buttons: ['continue', 'retry', 'skip', 'stop'] });
        if (choice === 'stop') { await stopRun(); return 'stop'; }
        if (choice === 'retry') { visited.clear(); continue; }
        return leaveHomework(choice === 'continue');
      }
      return leaveHomework(false);
    }

    async function doList(actions) {
      const run = await getRun();
      if (!run) return 'stop';
      run.listUrl = location.href;
      run.seen = run.seen || {};
      const pageNo = actions.pager?.current || 1;
      // The same homework can be listed more than once: count the copies, open each one once.
      const groups = new Map();
      for (const entry of actions.start) {
        const key = `${pageNo}|${entry.sig}`;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(entry);
      }
      let target = null;
      let targetKey = '';
      for (const [key, copies] of groups) {
        run.seen[key] = Math.max(run.seen[key] || 0, copies.length);
        const opened = run.attempts[key] || 0;
        if (opened >= run.seen[key]) continue;
        // Copies that vanished after being solved no longer take a place in the list.
        const removed = run.seen[key] - copies.length;
        const index = Math.max(0, opened - removed);
        if (index < copies.length) { target = copies[index]; targetKey = key; break; }
      }
      if (!target) {
        // Nothing left on this page: move to the next page of the list.
        const nextPage = actions.pager?.next;
        run.pagesWalked = (run.pagesWalked || 0) + 1;
        if (!nextPage || run.pagesWalked > 40) { await saveRun(run); return 'done'; }
        await saveRun(run);
        runStatus(`أنتقل لصفحة الواجبات التالية${actions.pager?.current ? ` (${actions.pager.current + 1})` : ''}…`, run);
        await clickAndWait(nextPage, 8000);
        return 'page';
      }
      run.pagesWalked = 0;
      run.attempts[targetKey] = (run.attempts[targetKey] || 0) + 1;
      run.current = { sig: targetKey, title: target.title };
      await saveRun(run);
      runStatus(`أفتح: ${short(target.title, 50)}`, run);
      await sleep(100);
      if (!(await getRun())) return 'stop';
      await clickAndWait(target, 12000);
      return 'opened';
    }

    async function runLoop() {
      if (loopRunning) return;
      loopRunning = true;
      try {
        let unknown = 0;
        for (let guard = 0; guard < 500; guard += 1) {
          const run = await getRun();
          if (!run || run.host !== location.host) break;
          if (Date.now() - run.startedAt > 4 * 3600 * 1000) { await stopRun('توقف بعد 4 ساعات تشغيل.'); break; }
          runStatus('أنتظر الصفحة تجهز…', run);
          await settle();
          if (!(await getRun())) break;
          const kind = await classify();
          if (kind.type === 'homework') {
            unknown = 0;
            const outcome = await doHomework();
            if (outcome === 'stop' || outcome === 'navigated') break;
            continue;
          }
          if (kind.type === 'list') {
            unknown = 0;
            const outcome = await doList(kind.actions);
            if (outcome === 'done') { await finishRun(); break; }
            if (outcome === 'stop') break;
            continue;
          }
          unknown += 1;
          await closeNotices(run);
          // Back on the list with nothing left to open: the job is done.
          if (run.listUrl && location.href === run.listUrl && unknown >= 2) { await finishRun(); break; }
          if (unknown < 3) { await sleep(1000); continue; }
          if (run.listUrl && location.href !== run.listUrl) {
            runStatus('أرجع لقائمة الواجبات…', run);
            location.href = run.listUrl;
            break;
          }
          const choice = await waitForUser({ title: 'ما عرفت هذي الصفحة', detail: 'افتح صفحة الواجبات في مدرستي (اللي فيها أزرار «حل الواجب») ثم اضغط «كمّلت — تابع».', buttons: ['continue', 'stop'] });
          if (choice === 'stop') { await stopRun(); break; }
          unknown = 0;
        }
      } catch (error) {
        renderRunIdle(`توقف بسبب خطأ: ${error.message}`);
      } finally {
        loopRunning = false;
      }
    }

    runBtn.addEventListener('click', startRun);

    // ---------------------------------------------------------- setup links
    async function checkSetupLink() {
      const match = /^#ais=([A-Za-z0-9_-]+)/.exec(location.hash);
      if (!match) return;
      if (!isSitePage()) return;
      try { history.replaceState(null, '', `${location.pathname}${location.search}`); } catch {}
      const data = root.AISolverAI?.decodeSetup(match[1]);
      if (!data || !data.k.length) { openPanel(); setStatus('ما قدرت أقرأ المفتاح من الرابط. تأكد إنك نسخت المفتاح كامل، أو حدّث الأداة لآخر نسخة.', 'bad'); return; }
      openPanel();
      switchTab('solve');
      const yes = h('button', { class: 'primary', type: 'button' }, 'حفظ على هذا الجهاز');
      const no = h('button', { class: 'ghost', type: 'button' }, 'إلغاء');
      const box = h('div', { class: 'confirm' },
        h('h4', {}, 'رابط إعداد AI Solver'),
        h('div', { class: 'muted' }, `فيه ${data.k.length} مفتاح Gemini${data.m ? ` والنموذج ${data.m}` : ''}. أحفظها هنا عشان الأداة تشتغل على طول؟`),
        h('div', { class: 'row' }, yes, no));
      solveView.prepend(box);
      no.addEventListener('click', () => box.remove());
      yes.addEventListener('click', async () => {
        yes.disabled = true;
        try {
          const added = await host.ai.importSetup({ ...data, s: data.s || `${location.origin}${location.pathname}` });
          box.remove();
          toast(added ? `تم حفظ ${added} مفتاح ✓` : 'المفاتيح محفوظة من قبل ✓');
          await refreshInfo();
          announce();
        } catch (error) {
          toast(error.message);
          yes.disabled = false;
        }
      });
    }

    function announce() {
      if (!isSitePage()) return;
      document.documentElement.setAttribute('data-ai-solver', `${host.platform}|${host.version}|${S.info?.keyCount || 0}`);
      try { document.dispatchEvent(new CustomEvent('ai-solver-ready')); } catch {}
    }

    // ---------------------------------------------------------- start
    Engine.toggle = () => {
      S.forceBubble = true;
      const wasOpen = panel.classList.contains('open');
      openPanel();
      switchTab('solve');
      if (!S.busy && (wasOpen || !S.result)) solve();
    };
    Engine.open = () => { S.forceBubble = true; openPanel(); };

    (async () => {
      try { S.ui = (await host.store.get(UI_KEY)) || {}; } catch { S.ui = {}; }
      await refreshInfo();
      closePanel();
      if (isSitePage()) {
        if (!S.settings.siteUrl) saveSetting({ siteUrl: `${location.origin}${location.pathname}` });
        announce();
        checkSetupLink();
        window.addEventListener('hashchange', checkSetupLink);
      }
      const run = await getRun();
      if (run && run.host === location.host) {
        runStatus('أكمل وضع مدرستي…', run);
        setTimeout(runLoop, 1500);
      }
    })();
  }
})(typeof globalThis !== 'undefined' ? globalThis : window);

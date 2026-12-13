/*
 * AI Solver — page reader and filler.
 * Reads the whole page in reading order (including open shadow roots, inner
 * scroll areas, math, images and iframes), finds every answer control, and
 * fills answers back using several strategies with verification.
 * Shared by the Chrome/Edge extension and the iPhone/iPad userscript.
 */
(function (root) {
  'use strict';
  if (root.AISolverPage) return;

  const MAX_TEXT = 220000;
  const MAX_FIELDS = 250;
  const MAX_OPTIONS = 40;
  const MAX_IMAGES = 16;
  const IMAGE_BUDGET = 2600000;
  const FRAME_MSG = '__aiSolverFrame_v1';
  const NONCE_KEY = 'aiSolver.frameNonce.v1';
  const UI_ATTR = 'data-ai-solver-ui';

  const SENSITIVE_RE = /pass(?:word|wd)?\b|e-?mail|phone|mobile|\btel\b|user.?name|login|sign.?in|search|\bquery\b|token|csrf|\botp\b|one.?time|verification|credit|card.?(?:num|no)|\bcvv\b|\bcvc\b|iban|payment|billing|address|postal|zip.?code|captcha|national.?id|هوية|الجوال|كلمة.?المرور|كلمة.?السر|بحث|ابحث|البريد/i;
  const QUESTION_NUM_RE = /(?:^|\n)\s*(?:س|سؤال|السؤال|Q|question)?\s*[0-9٠-٩]{1,3}\s*[:\-.)ـ/]/i;
  const ACTION_LABEL_RE = /^(?:إرسال|ارسال|تسليم|إنهاء|انهاء|التالي|السابق|متابعة|استمرار|حفظ|تأكيد|تاكيد|تحقق|ابدأ|بدء|دخول|خروج|إغلاق|اغلاق|رجوع|عودة|إلغاء|الغاء|عرض الحل|إظهار الحل|اظهار الحل|اظهر الحل|إظهار النتيجة|اظهار النتيجة|إظهار النتائج|اظهار النتائج|عرض النتيجة|عرض النتائج|تلميح|مسح|إعادة|اعادة|submit|send|finish|complete|next|previous|prev|back|continue|save|cancel|close|check|verify|start|show answer|hint|reset|clear|retry)(?:\s|$|[،:!.])/i;
  const QUESTION_RE = /[؟?]|(?:^|[\s:،.(])(?:اختر|اختاري|اختار|حدد|حددي|ضع|ضعي|السؤال|سؤال|ما|ماذا|من|متى|أين|اين|أي|اي|كم|كيف|لماذا|هل|قارن|صل|صلي|وصل|رتب|رتبي|أكمل|اكمل|أكملي|املأ|املأي|أوجد|اوجد|احسب|احسبي|علل|عللي|اشرح|عرف|عرّف|صنف|استنتج|choose|select|which|what|who|when|where|why|how|match|order|complete|fill|find|calculate|true|false)(?:$|[\s:،.)])/iu;
  const PLACEHOLDER_RE = /^(?:|-+|—+|_+|\.{2,}|…|\?|اختر.*|اختار.*|إختر.*|اختيار.*|اختاري.*|حدد.*|select.*|choose.*|please.*|pick.*|none)$/i;

  // Buttons used by the automatic Madrasati mode.
  const START_RE = /^(?:حل|حلّ|حل الواجب|حل التقييم|حل الاختبار|حل النشاط|حل الآن|حل الان|ابدأ|إبدأ|ابدا|ابدأ الحل|إبدأ الحل|بدء|بدء الحل|ابدأ الواجب|ابدأ التقييم|ابدأ الاختبار|دخول للحل|start|solve|begin|attempt|start now|start quiz)$/i;
  const NOT_START_RE = /عرض|نتيج|مراجع|تفاصيل|إعادة|اعادة|view|result|review|details/i;
  const NEXT_RE = /^(?:التالي|السؤال التالي|الصفحة التالية|متابعة|استمرار|التالى|next|next question|continue|›|»)$/i;
  const SUBMIT_RE = /^(?:تسليم|سلّم|سلم|تسليم الواجب|تسليم الإجابات|تسليم الاجابات|تسليم الاختبار|تسليم التقييم|إرسال|ارسال|إرسال الإجابات|ارسال الاجابات|إرسال الواجب|إنهاء|انهاء|إنهاء الاختبار|انهاء الاختبار|إنهاء الواجب|إنهاء وتسليم|حفظ وإرسال|حفظ وتسليم|حفظ و تسليم|submit|submit answers|finish|finish quiz|send|turn in|hand in|done)$/i;
  const CONFIRM_RE = /^(?:نعم|تأكيد|تاكيد|موافق|تسليم|سلّم|إرسال|ارسال|متأكد|نعم، تسليم|نعم تسليم|نعم، إرسال|تأكيد التسليم|ok|okay|yes|confirm|submit|yes, submit)$/i;
  const NOT_DONE_RE = /(?:لم|لا)\s*(?:ي|ت)?تم|غير\s*(?:مكتمل|محلول|مسلم|مسلّم|منجز)|لم\s*(?:يحل|يُحل|يسلم|يُسلم|تحل|تسلم)|not\s+(?:started|submitted|completed|done)|pending/i;
  const DONE_RE = /(?:^|[^؀-ۿ])(?:تم\s*(?:الحل|حل|التسليم|تسليم|الإرسال|الارسال|التصحيح|الإنجاز|الانجاز)|مسلم(?![؀-ۿ]))|مكتمل|منجز|محلول|مُسلَّم|مسلّم|completed|submitted|graded/i;
  const DIALOG_SEL = '[role="dialog"],[role="alertdialog"],dialog[open],.modal,.swal2-popup,.swal-modal,.mat-dialog-container,.mat-mdc-dialog-container,.cdk-overlay-pane,.ant-modal,.p-dialog,.el-dialog,.bootbox,.jconfirm';

  const SCOPE_SEL = 'fieldset,[role="group"],[role="radiogroup"],[class*="question" i],[id*="question" i],[data-question],[data-question-id],[data-testid*="question" i],[class*="quiz" i],[class*="exercise" i],[class*="sual" i]';
  const COMBO_SEL = '[role="combobox"],[aria-haspopup="listbox"],mat-select,.mat-mdc-select,.mat-select,ng-select,.ng-select,.select2-selection--single,.vs__dropdown-toggle,.p-dropdown,.ant-select-selector,.el-select,[class*="react-select__control"]';
  const POPUP_SEL = '[role="listbox"],.ng-dropdown-panel,.cdk-overlay-pane,.mat-select-panel,.mat-mdc-select-panel,.select2-dropdown,.vs__dropdown-menu,.p-dropdown-panel,.ant-select-dropdown,.el-select-dropdown,.choices__list--dropdown,[class*="react-select__menu"]';
  const POPUP_OPTION_SEL = '[role="option"],.ng-option,.mat-option,.mat-mdc-option,.select2-results__option,.vs__dropdown-option,.p-dropdown-item,.ant-select-item-option,.el-select-dropdown__item,.choices__item--choice,[class*="react-select__option"]';
  const SELECT_PROXY_SEL = '.select2,.select2-container,.bootstrap-select,.chosen-container,.selectize-control,.nice-select,.choices';
  const DRAG_SEL = '[draggable="true"],.cdk-drag,[cdkdrag],[data-rbd-draggable-id],[data-rfd-draggable-id],[aria-roledescription*="drag" i],[aria-roledescription*="sortable" i],.sortable-item,[class*="draggable-item" i],[class*="drag-item" i],[class*="dragitem" i],[class*="dnd-item" i]';
  const DROP_SEL = '.cdk-drop-list,[cdkdroplist],[data-rbd-droppable-id],[data-rfd-droppable-id],[class*="drop-zone" i],[class*="dropzone" i],[class*="drop-area" i],[class*="droppable" i],[class*="drop-target" i],[data-drop-zone],[data-droppable-id],[class~="zone" i],[class*="-zone" i],[class*="_zone" i],[class*="drop" i]:not([class*="dropdown" i]),[class*="slot" i],[class*="blank" i],[class*="bucket" i],[class*="target" i]:not([class*="targeted" i]),[class*="answer-box" i],[class*="answerbox" i]';
  const HANDLE_SEL = '[data-rbd-drag-handle-draggable-id],[data-rfd-drag-handle-draggable-id],.cdk-drag-handle,[cdkdraghandle]';

  const BLOCK_TAGS = new Set(['ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'CAPTION', 'DD', 'DETAILS', 'DIV', 'DL', 'DT', 'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'LEGEND', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION', 'SUMMARY', 'TABLE', 'TBODY', 'TFOOT', 'THEAD', 'TR', 'UL']);
  const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'HEAD', 'META', 'LINK', 'OBJECT', 'EMBED', 'AUDIO', 'SOURCE', 'TRACK', 'MAP']);

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function norm(value, max = 2000) {
    return String(value ?? '')
      .replace(/ /g, ' ')
      .replace(/[​-‏‪-‮⁦-⁩]/g, '')
      .replace(/[ \t\f\v]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim()
      .slice(0, max);
  }

  const flat = (value) => norm(value, 5000).replace(/\s+/g, ' ').toLowerCase();

  function hash(text) {
    let h = 2166136261;
    const value = String(text);
    for (let i = 0; i < value.length; i += 1) {
      h ^= value.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(36);
  }

  function randomToken() {
    const bytes = new Uint8Array(18);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }

  // ------------------------------------------------------------ DOM access

  let ROOTS = [document];
  let ORDER = new Map();

  function refreshRoots() {
    const roots = [document];
    const order = new Map();
    let counter = 0;
    const visit = (scope) => {
      const walker = document.createTreeWalker(scope, NodeFilter.SHOW_ELEMENT);
      for (let node = walker.nextNode(); node; node = walker.nextNode()) {
        order.set(node, counter += 1);
        if (node.shadowRoot && !node.hasAttribute(UI_ATTR) && roots.length < 400) {
          roots.push(node.shadowRoot);
          visit(node.shadowRoot);
        }
      }
    };
    try { visit(document.documentElement); } catch {}
    ROOTS = roots;
    ORDER = order;
  }

  function qsa(selector, scope) {
    if (scope) {
      try { return Array.from(scope.querySelectorAll(selector)); } catch { return []; }
    }
    const out = [];
    for (const rootNode of ROOTS) {
      try { out.push(...rootNode.querySelectorAll(selector)); } catch {}
    }
    return out;
  }

  function byIdDeep(id) {
    if (!id) return null;
    for (const rootNode of ROOTS) {
      try {
        const found = rootNode.getElementById ? rootNode.getElementById(id) : rootNode.querySelector(`#${CSS.escape(id)}`);
        if (found) return found;
      } catch {}
    }
    return null;
  }

  const parentOf = (node) => node?.parentElement || (node?.parentNode instanceof ShadowRoot ? node.parentNode.host : null);
  const isOurs = (el) => Boolean(el?.closest?.(`[${UI_ATTR}]`));

  function isShown(el) {
    if (!(el instanceof Element) || !el.isConnected) return false;
    if (typeof el.checkVisibility === 'function') {
      if (!el.checkVisibility({ checkVisibilityCSS: true, visibilityProperty: true })) return false;
    } else {
      const style = getComputedStyle(el);
      if (style.display === 'none' || style.visibility === 'hidden') return false;
    }
    const rect = el.getBoundingClientRect();
    return rect.width > 1 && rect.height > 1;
  }

  function isControlShown(el) {
    if (isShown(el)) return true;
    if (!(el instanceof HTMLInputElement) || el.closest('[hidden],[inert]')) return false;
    if (Array.from(el.labels || []).some(isShown)) return true;
    const parent = el.parentElement;
    return Boolean(parent && parent.tagName === 'LABEL' && isShown(parent));
  }

  function visibleAnchor(el) {
    if (isShown(el)) return el;
    return Array.from(el.labels || []).find(isShown) || (el.parentElement && isShown(el.parentElement) ? el.parentElement : el);
  }

  // innerText is costly on big containers; cache it while one read is running.
  let textCache = null;
  function textOf(el, max = 2000) {
    if (!el) return '';
    if (textCache && textCache.has(el)) return textCache.get(el).slice(0, max);
    let text = '';
    try { text = el.innerText; } catch {}
    if (!text || !text.trim()) text = el.textContent || '';
    const value = norm(text, 6000);
    if (textCache) textCache.set(el, value);
    return value.slice(0, max);
  }

  function labelledByText(el) {
    return String(el.getAttribute?.('aria-labelledby') || '').split(/\s+/).filter(Boolean)
      .map((id) => textOf(byIdDeep(id), 300)).filter(Boolean).join(' ');
  }

  function metaOf(el) {
    return [el.name, el.id, el.getAttribute('autocomplete'), el.getAttribute('aria-label'), el.getAttribute('placeholder'), el.type].filter(Boolean).join(' ');
  }

  function symbolToken(el) {
    if (!(el instanceof Element)) return '';
    const svg = el.matches('svg') ? el : el.querySelector('svg');
    if (!svg) return '';
    const shapes = Array.from(svg.querySelectorAll('path,circle,ellipse,line,polygon,rect,polyline')).slice(0, 24);
    if (!shapes.length) return '';
    const signature = [svg.getAttribute('viewBox') || '', ...shapes.map((shape) => {
      let fill = shape.getAttribute('fill') || '';
      let stroke = shape.getAttribute('stroke') || '';
      if (!fill || !stroke) {
        try {
          const style = getComputedStyle(shape);
          fill = fill || style.fill;
          stroke = stroke || style.stroke;
        } catch {}
      }
      return [shape.tagName, shape.getAttribute('d') || '', shape.getAttribute('points') || '', shape.getAttribute('cx') || '',
        shape.getAttribute('cy') || '', shape.getAttribute('r') || '', fill, stroke].join(':');
    })].join('|');
    return `S${hash(signature).toUpperCase()}`;
  }

  function accessibleText(el, max = 400) {
    const text = norm(labelledByText(el) || el.getAttribute?.('aria-label') || textOf(el, max) || el.getAttribute?.('title') || '', max);
    if (text) return text;
    const img = el.querySelector?.('img[alt]');
    if (img?.alt) return `[صورة: ${norm(img.alt, 120)}]`;
    const token = symbolToken(el);
    if (token) return token;
    return el.querySelector?.('img,canvas,svg') ? '[صورة]' : '';
  }

  function labelOf(el) {
    const labels = Array.from(el.labels || []).map((label) => textOf(label, 300)).filter(Boolean);
    return norm([...labels, labelledByText(el), el.getAttribute('aria-label'), el.getAttribute('placeholder'), el.getAttribute('title')]
      .filter(Boolean).join(' · '), 400);
  }

  function questionScope(el, maxDepth = 10) {
    for (let node = el, depth = 0; node && node !== document.body && depth < maxDepth; node = parentOf(node), depth += 1) {
      if (node instanceof Element && node.matches(SCOPE_SEL)) return node;
    }
    return null;
  }

  function contextFor(el, optionEls = []) {
    let best = '';
    let scoped = false;
    let top = el;
    for (let node = el, depth = 0; node && node !== document.body && depth < 10; node = parentOf(node), depth += 1) {
      const text = textOf(node, 1900);
      if (text.length > 1800) break;
      top = node;
      if (text.length >= 12) {
        best = text;
        if (node.matches(SCOPE_SEL) || text.length >= 90) { scoped = true; break; }
      }
    }
    if (!scoped && best.length < 40 && !QUESTION_RE.test(best) && !QUESTION_NUM_RE.test(best) && top instanceof Element) {
      const lead = [];
      for (let sibling = top.previousElementSibling, i = 0; sibling && i < 3 && lead.join(' ').length < 300; sibling = sibling.previousElementSibling, i += 1) {
        if (sibling.matches('input,select,textarea,label,script,style') || sibling.querySelector('input,select,textarea')) break;
        const text = textOf(sibling, 400);
        if (text) lead.unshift(text);
      }
      if (lead.length) best = norm(`${lead.join('\n')}\n${best}`, 1800);
    }
    const optionTexts = optionEls.map((option) => accessibleText(option, 200)).filter(Boolean);
    const extra = optionTexts.length && !optionTexts.every((t) => best.includes(t)) ? `\nالخيارات: ${optionTexts.join(' | ')}` : '';
    return norm(`${best || labelOf(el)}${extra}`, 1500);
  }

  function currentText(el) {
    if (el.isContentEditable) return String(el.innerText ?? el.textContent ?? '');
    return String(el.value ?? '');
  }

  function center(el) {
    const rect = el.getBoundingClientRect();
    return { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
  }

  function fire(target, type, init = {}) {
    const base = { bubbles: true, cancelable: true, composed: true, ...init };
    let event;
    try {
      if (type.startsWith('pointer')) event = new PointerEvent(type, { pointerId: 1, pointerType: 'mouse', isPrimary: true, view: window, ...base });
      else if (type.startsWith('mouse') || type === 'click' || type === 'contextmenu') event = new MouseEvent(type, { view: window, ...base });
      else if (type.startsWith('key')) event = new KeyboardEvent(type, { view: window, ...base });
      else if (type.startsWith('drag') || type === 'drop') event = new DragEvent(type, { view: window, ...base });
      else if (type === 'input' || type === 'beforeinput') event = new InputEvent(type, base);
      else if (type === 'focus' || type === 'blur') event = new FocusEvent(type, { ...base, bubbles: false, cancelable: false });
      else if (type === 'focusin' || type === 'focusout') event = new FocusEvent(type, { ...base, cancelable: false });
      else event = new Event(type, base);
    } catch {
      event = new Event(type, base);
    }
    try { return target.dispatchEvent(event); } catch { return false; }
  }

  function scrollIntoViewNow(el) {
    try { el.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }); }
    catch { try { el.scrollIntoView(false); } catch {} }
  }

  function realClick(el, { scroll = true } = {}) {
    if (!el?.isConnected) return false;
    if (scroll) scrollIntoViewNow(el);
    const point = center(el);
    const down = { ...point, button: 0, buttons: 1 };
    const up = { ...point, button: 0, buttons: 0 };
    fire(el, 'pointerover', point);
    fire(el, 'mouseover', point);
    fire(el, 'pointerdown', down);
    fire(el, 'mousedown', down);
    try { el.focus({ preventScroll: true }); } catch {}
    fire(el, 'pointerup', up);
    fire(el, 'mouseup', up);
    try { el.click(); } catch { fire(el, 'click', up); }
    return true;
  }

  function pressKey(el, key, extra = {}) {
    const codes = { ' ': ['Space', 32], Enter: ['Enter', 13], Escape: ['Escape', 27], ArrowDown: ['ArrowDown', 40], ArrowUp: ['ArrowUp', 38], ArrowLeft: ['ArrowLeft', 37], ArrowRight: ['ArrowRight', 39], Tab: ['Tab', 9] };
    const [code, keyCode] = codes[key] || [key, key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0];
    const init = { key, code, keyCode, which: keyCode, ...extra };
    fire(el, 'keydown', init);
    if (key.length === 1) fire(el, 'keypress', init);
    fire(el, 'keyup', init);
  }

  function elementFromPointDeep(x, y) {
    let el = document.elementFromPoint(x, y);
    for (let depth = 0; el?.shadowRoot && depth < 8; depth += 1) {
      const inner = el.shadowRoot.elementFromPoint(x, y);
      if (!inner || inner === el) break;
      el = inner;
    }
    return el;
  }

  // ------------------------------------------------------------ detection

  function optionText(el, index) {
    const parts = Array.from(el.labels || []).map((label) => textOf(label, 400)).filter(Boolean);
    let text = norm(parts.join(' '), 400) || norm(labelledByText(el) || el.getAttribute('aria-label') || el.title, 400);
    if (!text) {
      const parent = el.parentElement;
      if (parent && parent.querySelectorAll('input,select,textarea').length === 1) text = textOf(parent, 400);
    }
    if (!text) {
      for (let sibling = el.nextSibling, i = 0; sibling && i < 3 && !text; sibling = sibling.nextSibling, i += 1) {
        if (sibling.nodeType === Node.TEXT_NODE) text = norm(sibling.textContent, 400);
        else if (sibling instanceof Element && !sibling.matches('input,select,textarea')) text = textOf(sibling, 400);
      }
    }
    if (!text) {
      const value = String(el.value || '');
      if (value && value !== 'on' && !/^\d+$/.test(value) && value.length < 200) text = value;
    }
    if (!text) {
      const container = el.labels?.[0] || el.parentElement;
      if (container) text = accessibleText(container, 200);
    }
    return text || `خيار ${index + 1}`;
  }

  function formKeyOf(el) {
    if (el.form) return `form${Array.from(document.forms).indexOf(el.form)}`;
    const rootNode = el.getRootNode();
    return rootNode === document ? 'doc' : `shadow${ROOTS.indexOf(rootNode)}`;
  }

  function detectNativeChoices(found, consumed) {
    const inputs = qsa('input[type="radio" i],input[type="checkbox" i]')
      .filter((el) => !el.disabled && !isOurs(el) && isControlShown(el) && !SENSITIVE_RE.test(metaOf(el)));
    const groups = new Map();
    for (const el of inputs) {
      const key = el.name
        ? `${el.type.toLowerCase()}|${el.name}|${formKeyOf(el)}`
        : el.closest('fieldset,[role="radiogroup"],[role="group"]') || questionScope(el) || el.parentElement?.parentElement?.parentElement || el;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(el);
    }
    for (const group of groups.values()) {
      group.forEach((el) => {
        consumed.add(el);
        Array.from(el.labels || []).forEach((label) => consumed.add(label));
      });
      if (group.some((el) => el.checked)) continue;
      const isRadio = group[0].type.toLowerCase() === 'radio';
      const options = group.slice(0, MAX_OPTIONS).map((el, index) => ({ el, text: optionText(el, index) }));
      found.push({
        type: isRadio ? 'single' : 'multi',
        control: isRadio ? 'radio' : 'checkbox',
        options,
        anchor: visibleAnchor(group[0]),
        context: contextFor(group[0], options.map((o) => o.el.labels?.[0] || o.el))
      });
    }
  }

  function selectProxy(select) {
    const candidates = [select.nextElementSibling, select.previousElementSibling, select.parentElement];
    return candidates.find((el) => el instanceof Element && el.matches(SELECT_PROXY_SEL) && isShown(el)) || null;
  }

  function detectSelects(found, consumed) {
    for (const el of qsa('select')) {
      if (consumed.has(el) || el.disabled || isOurs(el) || SENSITIVE_RE.test(metaOf(el))) continue;
      const proxy = isShown(el) ? null : selectProxy(el);
      if (!isShown(el) && !proxy) continue;
      consumed.add(el);
      if (proxy) consumed.add(proxy);
      const all = Array.from(el.options).filter((option) => !option.disabled);
      const chosen = el.options[el.selectedIndex];
      const answered = el.multiple
        ? all.some((option) => option.selected && !PLACEHOLDER_RE.test(norm(option.text)))
        : Boolean(chosen && chosen.value !== '' && !PLACEHOLDER_RE.test(norm(chosen.text)) && (el.selectedIndex > 0 || all.some((option) => option.defaultSelected)));
      if (answered) continue;
      const options = all
        .filter((option) => { const text = norm(option.text, 300); return text && !PLACEHOLDER_RE.test(text); })
        .slice(0, MAX_OPTIONS)
        .map((option) => ({ el: option, text: norm(option.text, 300), value: option.value }));
      if (!options.length) continue;
      found.push({
        type: el.multiple ? 'multi' : 'single',
        control: 'select',
        el,
        leaf: true,
        options,
        anchor: proxy || el,
        label: labelOf(el),
        context: contextFor(proxy || el)
      });
    }
  }

  function popupOwnedByCombobox(listbox) {
    if (!listbox) return false;
    if (listbox.closest('[role="combobox"],.cdk-overlay-container,.ng-dropdown-panel,.select2-container')) return true;
    if (!listbox.id) return false;
    const escaped = CSS.escape(listbox.id);
    return qsa(`[aria-controls~="${escaped}"],[aria-owns~="${escaped}"]`).some((owner) => owner.matches('[role="combobox"],[aria-haspopup],input'));
  }

  function detectAriaChoices(found, consumed) {
    const items = qsa('[role="radio"],[role="checkbox"],[role="switch"],[role="option"],[role="menuitemradio"],[role="menuitemcheckbox"],[aria-pressed="true"],[aria-pressed="false"]')
      .filter((el) => !(el instanceof HTMLInputElement) && !consumed.has(el) && !isOurs(el) && isShown(el) &&
        el.getAttribute('aria-disabled') !== 'true' && !el.closest('[aria-disabled="true"],[inert]') &&
        !el.closest('nav,[role="navigation"],[role="menubar"],[role="toolbar"],[role="tablist"]'));
    const groups = new Map();
    for (const el of items) {
      let role = el.getAttribute('role') || 'pressed';
      if (!['radio', 'checkbox', 'switch', 'option', 'menuitemradio', 'menuitemcheckbox'].includes(role)) role = 'pressed';
      if (role === 'option') {
        const listbox = el.closest('[role="listbox"]');
        if (!listbox || popupOwnedByCombobox(listbox)) continue;
      }
      const container = el.closest('[role="radiogroup"],[role="group"],[role="listbox"],[role="menu"]') || questionScope(el) || el.parentElement;
      if (!groups.has(container)) groups.set(container, new Map());
      const byRole = groups.get(container);
      if (!byRole.has(role)) byRole.set(role, []);
      byRole.get(role).push(el);
    }
    for (const [container, byRole] of groups) {
      for (const [role, list] of byRole) {
        const stateAttr = role === 'option' ? 'aria-selected' : role === 'pressed' ? 'aria-pressed' : 'aria-checked';
        list.forEach((el) => consumed.add(el));
        if (list.some((el) => el.getAttribute(stateAttr) === 'true')) continue;
        if ((role === 'radio' || role === 'pressed' || role === 'menuitemradio') && list.length < 2) continue;
        const multi = ['checkbox', 'switch', 'menuitemcheckbox'].includes(role) ||
          (role === 'option' && container?.getAttribute?.('aria-multiselectable') === 'true');
        const options = list.slice(0, MAX_OPTIONS).map((el, index) => ({ el, text: accessibleText(el, 300) || `خيار ${index + 1}` }));
        found.push({
          type: multi ? 'multi' : 'single',
          control: 'aria',
          stateAttr,
          options,
          anchor: list[0],
          context: contextFor(container instanceof Element && container !== document.body ? container : list[0], list)
        });
      }
    }
  }

  function comboHasValue(el) {
    if (el.matches('.ng-select') || el.closest('ng-select,.ng-select')) {
      const host = el.closest('ng-select,.ng-select') || el;
      if (host.classList.contains('ng-has-value')) return true;
    }
    if (el.matches('.mat-select-empty,.mat-mdc-select-empty') || el.querySelector('.mat-select-placeholder,.mat-mdc-select-placeholder')) return false;
    if (el instanceof HTMLInputElement) {
      const value = norm(el.value, 200);
      return Boolean(value) && !PLACEHOLDER_RE.test(value);
    }
    const placeholder = Array.from(el.querySelectorAll('[class*="placeholder" i]')).find(isShown);
    if (placeholder) return false;
    const text = norm(textOf(el, 200).replace(/[▼▾⌄⌃▲×✕]/g, ''), 200);
    const attr = norm(el.getAttribute('placeholder') || el.getAttribute('aria-placeholder') || '', 200);
    return Boolean(text) && text !== attr && !PLACEHOLDER_RE.test(text);
  }

  function shownPopups() {
    return qsa(POPUP_SEL).filter(isShown);
  }

  function findPopup(combo, before) {
    const ids = [];
    for (const node of [combo, ...qsa('[aria-controls],[aria-owns]', combo)]) {
      ids.push(...String(node.getAttribute('aria-controls') || '').split(/\s+/), ...String(node.getAttribute('aria-owns') || '').split(/\s+/));
    }
    for (const id of ids.filter(Boolean)) {
      const el = byIdDeep(id);
      if (el && isShown(el)) return el;
    }
    const fresh = shownPopups().filter((el) => !before.has(el) && !el.contains(combo));
    if (fresh.length) return fresh[fresh.length - 1];
    const inside = qsa(POPUP_SEL, combo).find(isShown);
    return inside || null;
  }

  async function waitFor(check, timeout = 1200, step = 60) {
    const end = Date.now() + timeout;
    while (Date.now() < end) {
      const value = check();
      if (value) return value;
      await sleep(step);
    }
    return check();
  }

  async function openCombo(combo) {
    refreshRoots();
    const before = new Set(shownPopups());
    const trigger = combo.querySelector('.mat-select-trigger,.mat-mdc-select-trigger,.ng-select-container,.select2-selection,.vs__dropdown-toggle,.p-dropdown-trigger,.ant-select-selector') || combo;
    realClick(trigger);
    let popup = await waitFor(() => { refreshRoots(); return findPopup(combo, before); }, 900);
    if (!popup) {
      pressKey(trigger, 'ArrowDown');
      popup = await waitFor(() => { refreshRoots(); return findPopup(combo, before); }, 600);
    }
    return popup;
  }

  async function closeCombo(combo, popup) {
    for (const target of [document.activeElement, combo, document.body].filter(Boolean)) pressKey(target, 'Escape');
    await sleep(120);
    if (popup && isShown(popup)) {
      realClick(combo, { scroll: false });
      await sleep(150);
    }
    if (popup && isShown(popup)) {
      fire(document.body, 'mousedown', { clientX: 1, clientY: 1 });
      fire(document.body, 'click', { clientX: 1, clientY: 1 });
      await sleep(120);
    }
  }

  function popupOptions(popup) {
    let options = qsa(POPUP_OPTION_SEL, popup).filter(isShown);
    if (!options.length) options = qsa('li', popup).filter(isShown);
    return options.filter((el) => el.getAttribute('aria-disabled') !== 'true' && !el.classList.contains('disabled'));
  }

  async function detectComboboxes(found, consumed) {
    const consumedList = Array.from(consumed);
    let candidates = qsa(COMBO_SEL).filter((el) => !(el instanceof HTMLSelectElement) && !isOurs(el) && isShown(el) &&
      !consumedList.some((done) => done === el || (done instanceof Element && done.contains(el))) &&
      el.getAttribute('aria-disabled') !== 'true' && !SENSITIVE_RE.test(metaOf(el)));
    candidates = candidates.filter((el) => !candidates.some((other) => other !== el && other.contains(el)));
    const scrollX = window.scrollX;
    const scrollY = window.scrollY;
    for (const combo of candidates.slice(0, 40)) {
      consumed.add(combo);
      qsa('input', combo).forEach((input) => consumed.add(input));
      if (comboHasValue(combo)) continue;
      let texts = [];
      try {
        const popup = await openCombo(combo);
        if (popup) texts = [...new Set(popupOptions(popup).map((option) => accessibleText(option, 300)).filter((text) => text && !PLACEHOLDER_RE.test(text)))];
        await closeCombo(combo, popup);
      } catch {}
      if (texts.length < 2) continue;
      found.push({
        type: 'single',
        control: 'combobox',
        el: combo,
        leaf: true,
        options: texts.slice(0, MAX_OPTIONS).map((text) => ({ text })),
        anchor: combo,
        label: labelOf(combo),
        context: contextFor(combo)
      });
    }
    try { window.scrollTo({ left: scrollX, top: scrollY, behavior: 'instant' }); } catch {}
  }

  function topmost(list) {
    const set = new Set(list);
    return list.filter((el) => {
      for (let node = parentOf(el); node; node = parentOf(node)) if (set.has(node)) return false;
      return true;
    });
  }

  function lowestCommonAncestor(a, b) {
    const seen = new Set();
    for (let node = a; node; node = parentOf(node)) seen.add(node);
    for (let node = b; node; node = parentOf(node)) if (seen.has(node)) return node;
    return null;
  }

  function depthBetween(ancestor, el) {
    let depth = 0;
    for (let node = el; node && node !== ancestor; node = parentOf(node)) depth += 1;
    return depth;
  }

  function zoneLabel(zone, itemEls) {
    const direct = norm(zone.getAttribute('aria-label') || zone.getAttribute('data-label') || zone.getAttribute('title') || '', 200);
    if (direct) return direct;
    const strip = (text) => {
      let value = text;
      for (const item of itemEls) {
        const itemText = textOf(item, 200);
        if (itemText) value = value.split(itemText).join(' ');
      }
      return norm(value, 200);
    };
    const own = strip(textOf(zone, 400));
    if (own) return own;
    const row = zone.closest('tr,li,[class*="row" i],[class*="pair" i],[class*="match" i]');
    if (row && row !== zone) {
      const rowText = strip(textOf(row, 400));
      if (rowText) return rowText;
    }
    for (let sibling = zone.previousElementSibling, i = 0; sibling && i < 2; sibling = sibling.previousElementSibling, i += 1) {
      const text = strip(textOf(sibling, 200));
      if (text) return text;
    }
    return '';
  }

  function detectDrag(found, consumed) {
    const items = topmost(qsa(DRAG_SEL).filter((el) => isShown(el) && !isOurs(el) && !(el instanceof HTMLAnchorElement) &&
      !(el instanceof HTMLImageElement && !el.closest(DROP_SEL)) && !consumed.has(el) && textOf(el, 300).length <= 300));
    if (items.length < 2) return;
    const containers = new Map();
    for (const item of items) {
      const container = parentOf(item).closest?.(DROP_SEL) || parentOf(item);
      if (!containers.has(container)) containers.set(container, []);
      containers.get(container).push(item);
    }
    // Cluster containers that belong to the same question.
    const clusters = [];
    for (const [container, list] of containers) {
      let cluster = clusters.find((entry) => {
        const lca = lowestCommonAncestor(entry.root, container);
        return lca && depthBetween(lca, container) <= 5 && depthBetween(lca, entry.root) <= 5 && !(lca === document.body || lca === document.documentElement);
      });
      if (!cluster) {
        cluster = { root: container, containers: [] };
        clusters.push(cluster);
      } else {
        cluster.root = lowestCommonAncestor(cluster.root, container);
      }
      cluster.containers.push({ container, items: list });
    }
    for (const cluster of clusters) {
      const allItems = cluster.containers.flatMap((entry) => entry.items);
      if (allItems.length < 2) continue;
      const scope = questionScope(cluster.root) || cluster.root;
      let zoneRoot = questionScope(cluster.root);
      if (!zoneRoot) {
        zoneRoot = cluster.root;
        for (let i = 0; i < 2; i += 1) {
          const up = parentOf(zoneRoot);
          if (!(up instanceof Element) || up === document.body || up === document.documentElement) break;
          if (items.some((item) => up.contains(item) && !allItems.includes(item))) break;
          zoneRoot = up;
        }
      }
      const zones = new Set(cluster.containers.map((entry) => entry.container));
      qsa(DROP_SEL, zoneRoot instanceof Element ? zoneRoot : document.body)
        .filter((zone) => isShown(zone) && !isOurs(zone) && !allItems.some((item) => item.contains(zone) || zone === item) &&
          !(zone instanceof HTMLInputElement || zone instanceof HTMLSelectElement || zone instanceof HTMLButtonElement))
        .forEach((zone) => zones.add(zone));
      const zoneList = topmost(Array.from(zones).filter((zone) => zone instanceof Element));
      allItems.forEach((item) => consumed.add(item));
      qsa('*', cluster.root).forEach((node) => { if (allItems.some((item) => item.contains(node))) consumed.add(node); });
      const itemOptions = allItems.slice(0, MAX_OPTIONS).map((el, index) => ({ el, text: accessibleText(el, 200) || `عنصر ${index + 1}` }));
      if (zoneList.length <= 1) {
        found.push({ type: 'order', control: 'order', items: itemOptions, container: cluster.containers[0].container, anchor: allItems[0], context: scope === cluster.root ? contextFor(cluster.root) : textOf(scope, 1500) });
        continue;
      }
      const bank = cluster.containers.slice().sort((a, b) => b.items.length - a.items.length)[0];
      const targets = zoneList
        .filter((zone) => zone !== bank.container || cluster.containers.every((entry) => entry.items.length === 1))
        .slice(0, MAX_OPTIONS)
        .map((el, index) => ({ el, text: zoneLabel(el, allItems) || `خانة ${index + 1}` }));
      if (!targets.length) continue;
      targets.forEach((target) => consumed.add(target.el));
      found.push({ type: 'match', control: 'match', items: itemOptions, targets, anchor: allItems[0], context: zoneRoot !== cluster.root ? textOf(zoneRoot, 1500) : contextFor(cluster.root) });
    }
  }

  function domChoiceSelected(el) {
    for (const attr of ['aria-checked', 'aria-selected', 'aria-pressed', 'data-selected', 'data-checked']) {
      if (['true', 'checked', 'selected'].includes(String(el.getAttribute(attr) || '').toLowerCase())) return true;
    }
    const classes = typeof el.className === 'string' ? el.className.toLowerCase().split(/[\s_-]+/) : [];
    return classes.some((token) => ['selected', 'checked', 'chosen', 'active', 'correct', 'incorrect', 'wrong', 'answered', 'picked'].includes(token));
  }

  function domChoicePriority(el) {
    const tag = el.tagName.toLowerCase();
    if (tag === 'button' || ['radio', 'checkbox', 'option', 'button'].includes(el.getAttribute('role'))) return 5;
    if (el.hasAttribute('onclick')) return 4;
    if (el.hasAttribute('tabindex')) return 3;
    return 1;
  }

  function detectDomChoices(found, consumed) {
    const consumedSet = consumed;
    const managedContainers = new Set();
    for (const el of consumedSet) {
      if (!(el instanceof Element)) continue;
      for (let node = parentOf(el), depth = 0; node && node !== document.body && depth < 12; node = parentOf(node), depth += 1) managedContainers.add(node);
    }
    const sources = qsa('button,[role="button"],[onclick],[tabindex],[class*="answer" i],[class*="option" i],[class*="choice" i],[class*="choise" i],li,label').slice(0, 9000);
    const candidates = [];
    for (const el of sources) {
      if (consumedSet.has(el) || managedContainers.has(el) || isOurs(el) || el instanceof HTMLAnchorElement) continue;
      if (el.closest('nav,header,footer,[role="navigation"],[role="menu"],[role="menubar"],[role="toolbar"],[role="tablist"],[hidden],[inert]')) continue;
      let insideConsumed = false;
      for (let node = parentOf(el), depth = 0; node && depth < 12; node = parentOf(node), depth += 1) {
        if (consumedSet.has(node)) { insideConsumed = true; break; }
      }
      if (insideConsumed) continue;
      const tag = el.tagName.toLowerCase();
      if (tag === 'button' && el.type !== 'button' && !el.closest(SCOPE_SEL)) continue;
      if (tag === 'label' && el.control) continue;
      if (el.disabled || el.getAttribute('aria-disabled') === 'true') continue;
      if (qsa('input,textarea,select', el).length) continue;
      if (!isShown(el)) continue;
      const classMeta = typeof el.className === 'string' ? el.className : '';
      const optionClass = /(?:^|[-_\s])(?:answer|option|choice|choise|response|selection|alternative|answer-item|option-item)s?(?:$|[-_\s])/i.test(classMeta);
      const semantic = tag === 'button' || el.getAttribute('role') === 'button' || el.hasAttribute('onclick') || el.hasAttribute('tabindex') || optionClass;
      let pointer = false;
      if (!semantic) {
        try {
          pointer = getComputedStyle(el).cursor === 'pointer';
          // cursor is inherited: only the outermost element of a clickable area counts.
          const up = parentOf(el);
          if (pointer && up instanceof Element && getComputedStyle(up).cursor === 'pointer') pointer = false;
        } catch {}
      }
      if (!semantic && !pointer) continue;
      const label = accessibleText(el, 400);
      if (!label || label.length > 400 || ACTION_LABEL_RE.test(label)) continue;
      let scope = null;
      let fallback = null;
      for (let node = parentOf(el), depth = 0; node && node !== document.body && depth < 10; node = parentOf(node), depth += 1) {
        const scopeText = textOf(node, 2600);
        if (scopeText.length > 2600) break;
        if (scopeText.length >= 15 && (QUESTION_RE.test(scopeText) || QUESTION_NUM_RE.test(scopeText)) && scopeText.length > label.length + 8) {
          scope = node;
          break;
        }
        if (!fallback && optionClass && scopeText.length > label.length + 3) fallback = node;
      }
      scope = scope || fallback;
      if (!scope) continue;
      const rect = el.getBoundingClientRect();
      candidates.push({ el, label, scope, priority: domChoicePriority(el) + (optionClass ? 2 : 0), area: rect.width * rect.height });
    }
    const byScope = new Map();
    for (const candidate of candidates) {
      if (!byScope.has(candidate.scope)) byScope.set(candidate.scope, []);
      byScope.get(candidate.scope).push(candidate);
    }
    // Prefer the innermost scope that still holds the whole option group.
    const scopes = Array.from(byScope.keys());
    for (const scope of scopes) {
      if (scopes.some((other) => other !== scope && scope.contains(other) && byScope.get(other).length >= 2)) {
        const outer = byScope.get(scope);
        byScope.set(scope, outer.filter((candidate) => !scopes.some((other) => other !== scope && scope.contains(other) && other.contains(candidate.el))));
      }
    }
    for (const [scope, fullGroup] of byScope) {
      if (found.length >= MAX_FIELDS) break;
      // An element holding two or more distinct choices is their container, not a choice.
      const group = fullGroup.filter((candidate) => {
        const inner = fullGroup.filter((other) => other !== candidate && candidate.el.contains(other.el) && other.priority >= candidate.priority);
        return new Set(inner.map((other) => flat(other.label))).size < 2;
      });
      const collapsed = group.filter((candidate) => !group.some((ancestor) => ancestor !== candidate && ancestor.el.contains(candidate.el) &&
        flat(ancestor.label).includes(flat(candidate.label)) &&
        (ancestor.priority > candidate.priority || (ancestor.priority === candidate.priority && ancestor.area >= candidate.area))));
      const byLabel = new Map();
      for (const candidate of collapsed) {
        const key = flat(candidate.label);
        if (!byLabel.has(key)) byLabel.set(key, []);
        byLabel.get(key).push(candidate);
      }
      const options = [];
      let ambiguous = false;
      for (const same of byLabel.values()) {
        const unrelated = same.filter((candidate) => !same.some((other) => other !== candidate && (other.el.contains(candidate.el) || candidate.el.contains(other.el))));
        if (unrelated.length > 1) { ambiguous = true; break; }
        options.push(same.slice().sort((a, b) => b.priority - a.priority || b.area - a.area)[0]);
      }
      if (ambiguous || options.length < 2 || options.length > 12 || options.some((option) => domChoiceSelected(option.el))) continue;
      options.sort((a, b) => (ORDER.get(a.el) || 0) - (ORDER.get(b.el) || 0));
      options.forEach((option) => consumed.add(option.el));
      found.push({
        type: 'single',
        control: 'dom',
        scope,
        options: options.map((option) => ({ el: option.el, text: option.label })),
        anchor: options[0].el,
        context: contextFor(scope, options.map((option) => option.el)).slice(0, 1500)
      });
    }
  }

  function detectTextFields(found, consumed) {
    const nodes = qsa('input,textarea,[contenteditable]:not([contenteditable="false" i])');
    if (document.designMode === 'on' && document.body) nodes.push(document.body);
    for (const el of nodes) {
      if (consumed.has(el) || isOurs(el)) continue;
      let type = 'text';
      if (el instanceof HTMLInputElement) {
        const inputType = String(el.type || 'text').toLowerCase();
        if (!['text', 'number', ''].includes(inputType)) continue;
        if (inputType === 'number' || el.inputMode === 'numeric' || el.inputMode === 'decimal') type = 'number';
      } else if (!(el instanceof HTMLTextAreaElement)) {
        if (!el.isContentEditable || (el.parentElement && el.parentElement.isContentEditable)) continue;
      }
      if (el.disabled || el.readOnly || el.getAttribute('aria-readonly') === 'true' || el.getAttribute('aria-disabled') === 'true') continue;
      if (el !== document.body && !isShown(el)) continue;
      if (SENSITIVE_RE.test(metaOf(el))) continue;
      if (currentText(el).trim()) continue;
      consumed.add(el);
      found.push({
        type,
        control: el.isContentEditable ? 'editable' : 'text',
        el,
        leaf: true,
        anchor: el,
        label: labelOf(el),
        context: el === document.body ? norm(document.title, 300) || 'محرر نص' : contextFor(el)
      });
    }
  }

  // ------------------------------------------------------------ registry

  let registry = new Map();
  let markers = new Map();
  let leafMarkers = new Set();
  let undoStack = [];
  let frameLinks = [];
  let actionLinks = [];
  let actionEls = [];

  function fieldPosition(field) {
    const anchor = field.anchor || field.el || field.options?.[0]?.el || field.items?.[0]?.el;
    const order = anchor ? ORDER.get(anchor) : undefined;
    if (order !== undefined) return [order, 0];
    if (!anchor) return [Number.MAX_SAFE_INTEGER, 0];
    const rect = anchor.getBoundingClientRect();
    return [Number.MAX_SAFE_INTEGER - 1e7 + rect.top + window.scrollY, rect.left];
  }

  function finalize(found) {
    registry = new Map();
    markers = new Map();
    leafMarkers = new Set();
    const sorted = found
      .map((field) => ({ field, pos: fieldPosition(field) }))
      .sort((a, b) => a.pos[0] - b.pos[0] || a.pos[1] - b.pos[1])
      .map((entry) => entry.field)
      .slice(0, MAX_FIELDS);
    const fields = [];
    sorted.forEach((field, index) => {
      const id = `F${index + 1}`;
      const desc = { id, type: field.type, control: field.control, question: field.context || field.label || '', label: field.label || '' };
      const runtime = { ...field, id };
      if (field.options) {
        runtime.options = field.options.map((option, i) => ({ ...option, id: `${id}O${i + 1}` }));
        desc.options = runtime.options.map((option) => ({ id: option.id, text: option.text }));
        if (!field.leaf) runtime.options.forEach((option) => { if (option.el) markers.set(option.el, `⟦${option.id}⟧`); });
      }
      if (field.items) {
        runtime.items = field.items.map((item, i) => ({ ...item, id: `${id}I${i + 1}` }));
        desc.items = runtime.items.map((item) => ({ id: item.id, text: item.text }));
        runtime.items.forEach((item) => markers.set(item.el, `⟦${item.id}⟧`));
      }
      if (field.targets) {
        runtime.targets = field.targets.map((target, i) => ({ ...target, id: `${id}T${i + 1}` }));
        desc.targets = runtime.targets.map((target) => ({ id: target.id, text: target.text }));
        runtime.targets.forEach((target) => markers.set(target.el, `⟦${target.id}⟧`));
      }
      if (field.leaf && field.el) {
        const tag = field.control === 'select' || field.control === 'combobox' ? 'قائمة' : field.type === 'number' ? 'اكتب رقم' : 'اكتب';
        markers.set(field.el, `⟦${id} ${tag}⟧`);
        leafMarkers.add(field.el);
      }
      registry.set(id, runtime);
      fields.push(desc);
    });
    return fields;
  }

  // ------------------------------------------------------------ text + images

  function mathText(el) {
    const annotation = el.querySelector?.('annotation[encoding*="tex" i],annotation');
    if (annotation?.textContent) return `$${norm(annotation.textContent, 600)}$`;
    return norm(el.getAttribute?.('alttext') || el.textContent, 600);
  }

  function serialize(imageIds, frameSlots) {
    const out = [];
    let length = 0;
    const push = (value) => {
      if (length > MAX_TEXT || !value) return;
      out.push(value);
      length += value.length;
    };
    const visitChildren = (node) => {
      for (const child of node.childNodes) {
        if (length > MAX_TEXT) return;
        visit(child);
      }
    };
    const visit = (node) => {
      if (node.nodeType === Node.TEXT_NODE) {
        const text = node.textContent;
        if (text && /\S/.test(text)) push(text.replace(/\s+/g, ' '));
        return;
      }
      if (node.nodeType === Node.DOCUMENT_FRAGMENT_NODE) { visitChildren(node); return; }
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const el = node;
      const tag = el.tagName.toUpperCase();
      if (SKIP_TAGS.has(tag) || el.hasAttribute(UI_ATTR)) return;
      const marker = markers.get(el);
      if (marker) {
        push(` ${marker} `);
        if (leafMarkers.has(el)) return;
      }
      let style;
      try { style = getComputedStyle(el); } catch { return; }
      if (style.display === 'none' || style.visibility === 'hidden' || style.opacity === '0') return;
      if (tag === 'INPUT') {
        const type = String(el.type || '').toLowerCase();
        if (!marker && ['text', 'number', ''].includes(type) && el.value && !SENSITIVE_RE.test(metaOf(el))) push(` «${norm(el.value, 200)}» `);
        return;
      }
      if (tag === 'TEXTAREA') {
        if (!marker && el.value) push(` «${norm(el.value, 600)}» `);
        return;
      }
      if (tag === 'SELECT') {
        const chosen = el.options[el.selectedIndex];
        if (chosen) push(` «${norm(chosen.text, 120)}» `);
        return;
      }
      if (tag === 'IMG') {
        const id = imageIds.get(el);
        const alt = norm(el.getAttribute('alt') || '', 160);
        if (id) push(` [صورة ${id}${alt ? `: ${alt}` : ''}] `);
        else if (alt) push(` [صورة: ${alt}] `);
        return;
      }
      if (tag === 'CANVAS') {
        const id = imageIds.get(el);
        if (id) push(` [صورة ${id}] `);
        return;
      }
      if (tag === 'IFRAME' || tag === 'FRAME') {
        const slot = frameSlots.get(el);
        if (slot) push(`\n⟦إطار ${slot}⟧\n`);
        return;
      }
      if (tag === 'BR') { push('\n'); return; }
      if (tag === 'MATH') { push(` ${mathText(el)} `); return; }
      if (el.classList?.contains('katex') || el.classList?.contains('katex-display')) {
        const annotation = el.querySelector('annotation');
        if (annotation) { push(` $${norm(annotation.textContent, 600)}$ `); return; }
      }
      if (tag === 'MJX-CONTAINER') {
        const math = el.querySelector('mjx-assistive-mml math');
        if (math) { push(` ${mathText(math)} `); return; }
        const label = el.getAttribute('aria-label');
        if (label) { push(` ${norm(label, 400)} `); return; }
      }
      if (tag === 'SVG' || el instanceof SVGSVGElement) {
        const texts = Array.from(el.querySelectorAll('text')).map((t) => norm(t.textContent, 100)).filter(Boolean).join(' ');
        const label = norm(el.getAttribute('aria-label') || el.querySelector('title')?.textContent || '', 120);
        if (texts || label) push(` ${[label, texts].filter(Boolean).join(' ')} `);
        else if (el.closest('[role="option"],[role="button"],[class*="option" i],[class*="answer" i],[class*="choice" i],li,label')) push(` ${symbolToken(el)} `);
        return;
      }
      const display = style.display;
      const block = BLOCK_TAGS.has(tag) || display === 'block' || display === 'flex' || display === 'grid' || display === 'list-item' || display === 'table' || display === 'table-row';
      if (tag === 'TD' || tag === 'TH') push(' | ');
      if (block) push('\n');
      if (el.shadowRoot) {
        visitChildren(el.shadowRoot);
      } else if (tag === 'SLOT') {
        const assigned = el.assignedNodes({ flatten: true });
        if (assigned.length) assigned.forEach(visit);
        else visitChildren(el);
      } else {
        visitChildren(el);
      }
      if (block) push('\n');
    };
    if (document.body) visit(document.body);
    return norm(out.join(''), MAX_TEXT + 1000);
  }

  function dataUrlToBlob(dataUrl) {
    const match = /^data:([^;,]+);base64,(.*)$/s.exec(String(dataUrl || ''));
    if (!match) return null;
    const binary = atob(match[2]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
    return new Blob([bytes], { type: match[1] });
  }

  function drawToJpeg(source, width, height, maxChars) {
    for (const maxEdge of [1400, 1100, 800, 600]) {
      const scale = Math.min(1, maxEdge / width, maxEdge / height);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(width * scale));
      canvas.height = Math.max(1, Math.round(height * scale));
      try {
        const context = canvas.getContext('2d');
        if (!context) continue;
        context.fillStyle = '#fff';
        context.fillRect(0, 0, canvas.width, canvas.height);
        context.drawImage(source, 0, 0, canvas.width, canvas.height);
        for (const quality of [0.84, 0.7, 0.56]) {
          const dataUrl = canvas.toDataURL('image/jpeg', quality);
          if (dataUrl.length <= maxChars) return dataUrl;
        }
      } finally {
        canvas.width = 0;
        canvas.height = 0;
      }
    }
    return '';
  }

  async function resizeBlob(blob, maxChars) {
    if (!blob || !/^image\//.test(blob.type || 'image/')) return '';
    let bitmap;
    try { bitmap = await createImageBitmap(blob); } catch { return ''; }
    try { return drawToJpeg(bitmap, bitmap.width, bitmap.height, maxChars); }
    catch { return ''; }
    finally { try { bitmap.close(); } catch {} }
  }

  function sameOriginImage(el) {
    if (el instanceof HTMLCanvasElement) return true;
    const source = el.currentSrc || el.src || '';
    if (!source) return false;
    if (source.startsWith('data:')) return true;
    try {
      const url = new URL(source, location.href);
      return url.origin === location.origin || (url.protocol === 'blob:' && source.startsWith(`blob:${location.origin}`));
    } catch {
      return false;
    }
  }

  function markedAncestor(el) {
    for (let node = el, depth = 0; node && depth < 7; node = parentOf(node), depth += 1) {
      const marker = markers.get(node);
      if (marker) return marker.replace(/[⟦⟧]/g, '').split(' ')[0];
      if (node instanceof HTMLLabelElement && node.control && markers.get(node.control)) return markers.get(node.control).replace(/[⟦⟧]/g, '').split(' ')[0];
    }
    return '';
  }

  async function captureImages(env, fields) {
    const anchors = [];
    for (const runtime of registry.values()) {
      for (const el of [runtime.anchor, runtime.el, ...(runtime.options || []).map((o) => o.el), ...(runtime.items || []).map((o) => o.el)]) {
        if (el instanceof Element) anchors.push(el);
      }
    }
    const elements = qsa('img,canvas').filter((el) => !isOurs(el) && isShown(el));
    const backgrounds = qsa('[style*="background"]').filter((el) => !isOurs(el) && isShown(el)).slice(0, 400);
    const candidates = [];
    const consider = (el, source, width, height) => {
      if (width < 40 || height < 30) return;
      const marker = `${el.className || ''} ${el.id || ''} ${el.getAttribute('alt') || ''}`.toLowerCase();
      if (/avatar|profile|logo|favicon|tracking|pixel|advert|sponsor|banner|emoji|icon/.test(marker) && !questionScope(el)) return;
      const inChrome = el.closest('nav,header,footer,[role="navigation"],[role="banner"]');
      const scope = questionScope(el);
      const option = markedAncestor(el);
      let near = Infinity;
      for (const anchor of anchors) {
        const lca = lowestCommonAncestor(el, anchor);
        if (!lca || lca === document.body || lca === document.documentElement) continue;
        near = Math.min(near, depthBetween(lca, el) + depthBetween(lca, anchor));
        if (near <= 3) break;
      }
      const rect = el.getBoundingClientRect();
      const area = rect.width * rect.height;
      const relevant = option || scope || near <= 8 || (!fields.length && area > 40000 && !inChrome);
      if (!relevant || (inChrome && !scope && !option)) return;
      const score = (option ? 120 : 0) + (scope ? 60 : 0) + (near <= 8 ? 45 - near * 4 : 0) + Math.min(12, Math.log2(Math.max(1, area)) / 2);
      candidates.push({ el, source, score, option, order: ORDER.get(el) || 0, context: option ? '' : contextFor(el).slice(0, 220) });
    };
    for (const el of elements) {
      const width = el instanceof HTMLImageElement ? el.naturalWidth : el.width;
      const height = el instanceof HTMLImageElement ? el.naturalHeight : el.height;
      if (el instanceof HTMLImageElement && !el.complete) continue;
      consider(el, el instanceof HTMLImageElement ? (el.currentSrc || el.src) : '', width, height);
    }
    for (const el of backgrounds) {
      const match = /url\(["']?([^"')]+)["']?\)/.exec(getComputedStyle(el).backgroundImage || '');
      if (!match) continue;
      const rect = el.getBoundingClientRect();
      try { consider(el, new URL(match[1], location.href).href, rect.width, rect.height); } catch {}
    }
    const seen = new Set();
    const chosen = candidates
      .sort((a, b) => b.score - a.score)
      .filter((candidate) => {
        const key = candidate.source || candidate.el;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, MAX_IMAGES)
      .sort((a, b) => a.order - b.order);

    let budget = IMAGE_BUDGET;
    const results = await Promise.all(chosen.map(async (candidate) => {
      const perImage = Math.min(420000, Math.floor(IMAGE_BUDGET / Math.max(1, chosen.length)) + 60000);
      let dataUrl = '';
      const el = candidate.el;
      const isBackground = !(el instanceof HTMLImageElement || el instanceof HTMLCanvasElement);
      if (!isBackground && sameOriginImage(el)) {
        try {
          const width = el instanceof HTMLImageElement ? el.naturalWidth : el.width;
          const height = el instanceof HTMLImageElement ? el.naturalHeight : el.height;
          dataUrl = drawToJpeg(el, width, height, perImage);
        } catch { dataUrl = ''; }
      }
      if (!dataUrl && candidate.source && /^(https?:|data:)/.test(candidate.source) && env.fetchImage) {
        try {
          const fetched = candidate.source.startsWith('data:') ? candidate.source : await env.fetchImage(candidate.source);
          if (fetched) dataUrl = await resizeBlob(dataUrlToBlob(fetched), perImage);
        } catch { dataUrl = ''; }
      }
      return { candidate, dataUrl };
    }));
    const images = [];
    const imageIds = new Map();
    for (const { candidate, dataUrl } of results) {
      if (!dataUrl || dataUrl.length > budget) continue;
      budget -= dataUrl.length;
      const id = `I${images.length + 1}`;
      imageIds.set(candidate.el, id);
      const alt = norm(candidate.el.getAttribute?.('alt') || '', 160);
      const note = candidate.option
        ? `صورة داخل الخيار/العنصر ${candidate.option}${alt ? ` (${alt})` : ''}`
        : `${alt ? `وصفها: ${alt}. ` : ''}${candidate.context ? `بجوار النص: ${candidate.context}` : ''}`;
      images.push({ id, dataUrl, note: note.slice(0, 400) });
    }
    return { images, imageIds, considered: candidates.length };
  }

  // Scroll the window and large inner scroll areas so lazy content loads.
  async function loadWholePage(timeLimit = 6000) {
    const deadline = Date.now() + timeLimit;
    const scrollers = [document.scrollingElement || document.documentElement];
    try {
      const inner = qsa('div,main,section,article,form')
        .filter((el) => el.scrollHeight > el.clientHeight + 150 && el.clientHeight > 150 && !isOurs(el))
        .filter((el) => /(auto|scroll|overlay)/.test(getComputedStyle(el).overflowY))
        .sort((a, b) => b.clientHeight * b.clientWidth - a.clientHeight * a.clientWidth)
        .slice(0, 3);
      scrollers.push(...inner);
    } catch {}
    let complete = true;
    for (const scroller of scrollers) {
      const isRoot = scroller === document.scrollingElement || scroller === document.documentElement;
      const original = isRoot ? window.scrollY : scroller.scrollTop;
      const originalX = isRoot ? window.scrollX : 0;
      const jump = (top) => {
        try {
          if (isRoot) window.scrollTo({ left: originalX, top, behavior: 'instant' });
          else scroller.scrollTo({ top, behavior: 'instant' });
        } catch {
          if (isRoot) window.scrollTo(originalX, top); else scroller.scrollTop = top;
        }
      };
      let stable = 0;
      let lastHeight = -1;
      try {
        for (let index = 0; index < 120 && stable < 2; index += 1) {
          if (Date.now() > deadline) { complete = false; break; }
          const view = isRoot ? window.innerHeight : scroller.clientHeight;
          const height = scroller.scrollHeight;
          const target = Math.min(Math.max(0, height - view), index * Math.max(400, Math.floor(view * 1.4)));
          jump(target);
          await sleep(60);
          const nextHeight = scroller.scrollHeight;
          const atBottom = target >= Math.max(0, nextHeight - view - 4);
          stable = atBottom && nextHeight === lastHeight ? stable + 1 : 0;
          lastHeight = nextHeight;
        }
      } finally {
        jump(original);
      }
    }
    await sleep(80);
    return complete;
  }

  // ------------------------------------------------------------ frames

  function frameElements() {
    return qsa('iframe,frame').filter((frame) => {
      if (isOurs(frame) || !isShown(frame)) return false;
      const rect = frame.getBoundingClientRect();
      return rect.width > 60 && rect.height > 40;
    }).slice(0, 12);
  }

  async function frameNonce(env) {
    const saved = await env.store.get(NONCE_KEY);
    if (saved && saved.nonce && Number(saved.until) > Date.now() + 60000) return saved.nonce;
    const nonce = randomToken();
    await env.store.set(NONCE_KEY, { nonce, until: Date.now() + 30 * 60 * 1000 });
    return nonce;
  }

  function openChannel(frame, nonce) {
    return new Promise((resolve) => {
      let channel;
      try { channel = new MessageChannel(); } catch { resolve(null); return; }
      const port = channel.port1;
      const timer = setTimeout(() => { try { port.close(); } catch {} resolve(null); }, 2500);
      port.onmessage = (event) => {
        if (event.data?.kind !== 'ready' || event.data.nonce !== nonce) return;
        clearTimeout(timer);
        const pending = new Map();
        let nextId = 1;
        port.onmessage = (message) => {
          const entry = pending.get(message.data?.id);
          if (!entry) return;
          pending.delete(message.data.id);
          entry(message.data.reply);
        };
        resolve({
          frame,
          request(payload, timeout = 60000) {
            return new Promise((done) => {
              const id = nextId++;
              const timer2 = setTimeout(() => { pending.delete(id); done(null); }, timeout);
              pending.set(id, (reply) => { clearTimeout(timer2); done(reply); });
              try { port.postMessage({ ...payload, id }); } catch { clearTimeout(timer2); pending.delete(id); done(null); }
            });
          },
          close() { try { port.close(); } catch {} }
        });
      };
      try { frame.contentWindow.postMessage({ [FRAME_MSG]: 1, kind: 'hello', nonce }, '*', [channel.port2]); }
      catch { clearTimeout(timer); resolve(null); }
    });
  }

  async function connectFrames(env) {
    const frames = frameElements();
    if (!frames.length) return [];
    const nonce = await frameNonce(env);
    const links = await Promise.all(frames.map((frame) => openChannel(frame, nonce)));
    return links.filter(Boolean);
  }

  function remapIds(text, fieldMap, imageMap) {
    return String(text || '')
      .replace(/⟦(F\d+)((?:[OIT]\d+)?)/g, (match, fieldId, suffix) => (fieldMap.has(fieldId) ? `⟦${fieldMap.get(fieldId)}${suffix}` : match))
      .replace(/\[صورة (I\d+)/g, (match, imageId) => (imageMap.has(imageId) ? `[صورة ${imageMap.get(imageId)}` : match));
  }

  function rewriteField(field, from, to) {
    const swap = (id) => `${to}${String(id).slice(from.length)}`;
    const out = { ...field, id: to };
    if (field.options) out.options = field.options.map((option) => ({ ...option, id: swap(option.id) }));
    if (field.items) out.items = field.items.map((item) => ({ ...item, id: swap(item.id) }));
    if (field.targets) out.targets = field.targets.map((target) => ({ ...target, id: swap(target.id) }));
    return out;
  }

  function rewriteAction(action, from, to) {
    const swap = (id) => `${to}${String(id).slice(from.length)}`;
    const out = { ...action, fieldId: to };
    if (action.optionIds) out.optionIds = action.optionIds.map(swap);
    if (action.order) out.order = action.order.map(swap);
    if (action.pairs) out.pairs = action.pairs.map((pair) => ({ item: swap(pair.item), target: swap(pair.target) }));
    return out;
  }

  // ------------------------------------------------------------ apply

  function setNativeValue(el, value) {
    const proto = el instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype
      : el instanceof HTMLSelectElement ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    if (setter) setter.call(el, value); else el.value = value;
  }

  function textMatches(el, value) {
    const current = flat(currentText(el));
    const wanted = flat(value);
    if (!wanted) return !current;
    return current === wanted || (wanted.length > 12 && current.includes(wanted.slice(0, 40)));
  }

  function setText(el, value) {
    scrollIntoViewNow(el);
    try { el.focus({ preventScroll: true }); } catch {}
    fire(el, 'focus');
    fire(el, 'focusin');
    if (el.isContentEditable) {
      const doc = el.ownerDocument;
      try {
        const selection = doc.getSelection();
        const range = doc.createRange();
        range.selectNodeContents(el);
        selection.removeAllRanges();
        selection.addRange(range);
      } catch {}
      let inserted = false;
      try { inserted = doc.execCommand('insertText', false, value); } catch {}
      if (!inserted || !textMatches(el, value)) {
        el.textContent = value;
        fire(el, 'input', { inputType: 'insertText', data: value });
      }
    } else {
      fire(el, 'keydown', { key: 'Process' });
      fire(el, 'beforeinput', { inputType: 'insertText', data: value });
      setNativeValue(el, value);
      fire(el, 'input', { inputType: 'insertText', data: value });
      fire(el, 'keyup', { key: 'Process' });
      fire(el, 'change');
    }
    fire(el, 'blur');
    fire(el, 'focusout');
  }

  async function typeText(el, value) {
    const text = String(value).slice(0, 3000);
    try { el.focus({ preventScroll: true }); } catch {}
    if (el.isContentEditable) {
      el.textContent = '';
    } else {
      setNativeValue(el, '');
      fire(el, 'input', { inputType: 'deleteContentBackward' });
    }
    const chunks = text.length > 400 ? text.match(/[\s\S]{1,25}/g) : Array.from(text);
    for (const chunk of chunks) {
      fire(el, 'keydown', { key: chunk.length === 1 ? chunk : 'Unidentified' });
      if (chunk.length === 1) fire(el, 'keypress', { key: chunk, charCode: chunk.charCodeAt(0) });
      fire(el, 'beforeinput', { inputType: 'insertText', data: chunk });
      if (el.isContentEditable) {
        let ok = false;
        try { ok = el.ownerDocument.execCommand('insertText', false, chunk); } catch {}
        if (!ok) el.textContent += chunk;
      } else {
        setNativeValue(el, el.value + chunk);
      }
      fire(el, 'input', { inputType: 'insertText', data: chunk });
      fire(el, 'keyup', { key: chunk.length === 1 ? chunk : 'Unidentified' });
      if (chunks.length < 200) await sleep(4);
    }
    fire(el, 'change');
    fire(el, 'blur');
    fire(el, 'focusout');
  }

  async function applyText(field, action) {
    const el = field.el;
    if (!el?.isConnected) return { ok: false, reason: 'الخانة اختفت من الصفحة' };
    const before = currentText(el);
    if (before.trim()) return { ok: false, reason: 'الخانة صار فيها نص' };
    setText(el, action.value);
    await sleep(80);
    if (!textMatches(el, action.value)) {
      await typeText(el, action.value);
      await sleep(150);
    }
    if (!textMatches(el, action.value)) return { ok: false, reason: 'الموقع رفض الكتابة' };
    undoStack.push({ kind: 'text', el, before });
    return { ok: true, verified: true };
  }

  async function activate(el, check) {
    realClick(el);
    if (await waitFor(check, 350)) return true;
    pressKey(el, ' ');
    if (await waitFor(check, 250)) return true;
    pressKey(el, 'Enter');
    if (await waitFor(check, 250)) return true;
    const inner = Array.from(el.querySelectorAll('input,label,span,div,p')).find(isShown);
    if (inner) {
      realClick(inner);
      if (await waitFor(check, 350)) return true;
    }
    return Boolean(check());
  }

  async function applyNative(field, action) {
    const wanted = new Set(action.optionIds || []);
    let changed = 0;
    for (const option of field.options) {
      const input = option.el;
      if (!input.isConnected) return { ok: false, reason: 'الخيارات تغيّرت' };
      const next = wanted.has(option.id);
      if (input.checked === next) continue;
      if (field.control === 'radio' && !next) continue;
      const before = input.checked;
      const target = isShown(input) ? input : (Array.from(input.labels || []).find(isShown) || input);
      realClick(target);
      await sleep(80);
      if (input.checked !== next) {
        input.checked = next;
        fire(input, 'input');
        fire(input, 'change');
      }
      undoStack.push({ kind: 'check', el: input, before });
      changed += 1;
    }
    const verified = field.options.every((option) => (field.control === 'radio' ? (!wanted.has(option.id) || option.el.checked) : option.el.checked === wanted.has(option.id)));
    return { ok: verified, verified, reason: verified ? '' : 'الاختيار ما ثبت' };
  }

  async function applySelect(field, action) {
    const select = field.el;
    if (!select.isConnected) return { ok: false, reason: 'القائمة اختفت' };
    const wanted = new Set(action.optionIds || []);
    const beforeIndex = select.selectedIndex;
    if (select.multiple) {
      for (const option of field.options) option.el.selected = wanted.has(option.id);
    } else {
      const option = field.options.find((item) => wanted.has(item.id));
      if (!option) return { ok: false, reason: 'ما فيه خيار' };
      const unique = option.value !== '' && Array.from(select.options).filter((o) => o.value === option.value).length === 1;
      if (unique) setNativeValue(select, option.value);
      else select.selectedIndex = option.el.index;
    }
    fire(select, 'input');
    fire(select, 'change');
    fire(select, 'blur');
    await sleep(120);
    const verified = select.multiple
      ? field.options.every((option) => option.el.selected === wanted.has(option.id))
      : field.options.some((option) => wanted.has(option.id) && select.selectedIndex === option.el.index);
    if (verified) undoStack.push({ kind: 'select', el: select, before: beforeIndex });
    return { ok: verified, verified, reason: verified ? '' : 'القائمة ما قبلت الاختيار' };
  }

  async function applyAria(field, action) {
    const wanted = new Set(action.optionIds || []);
    for (const option of field.options) {
      if (!option.el.isConnected) return { ok: false, reason: 'الخيارات تغيّرت' };
      const next = wanted.has(option.id);
      const now = option.el.getAttribute(field.stateAttr) === 'true';
      if (now === next || (field.type === 'single' && !next)) continue;
      await activate(option.el, () => (option.el.getAttribute(field.stateAttr) === 'true') === next);
    }
    const verified = field.options.every((option) => {
      const on = option.el.getAttribute(field.stateAttr) === 'true';
      return field.type === 'single' ? (!wanted.has(option.id) || on) : on === wanted.has(option.id);
    });
    return { ok: verified, verified, reason: verified ? '' : 'الخيار ما تفعّل' };
  }

  function watchMutations(scope) {
    let count = 0;
    const observer = new MutationObserver((records) => { count += records.length; });
    try { observer.observe(scope, { attributes: true, childList: true, subtree: true, characterData: true }); } catch {}
    return { count: () => count, stop: () => observer.disconnect() };
  }

  async function applyDom(field, action) {
    const option = field.options.find((item) => (action.optionIds || []).includes(item.id));
    if (!option) return { ok: false, reason: 'ما فيه خيار' };
    if (!option.el.isConnected) return { ok: false, reason: 'الخيارات تغيّرت' };
    const scope = field.scope?.isConnected ? field.scope : option.el.parentElement;
    const watcher = watchMutations(scope);
    try {
      realClick(option.el);
      await sleep(320);
      if (watcher.count() > 0 || domChoiceSelected(option.el)) return { ok: true, verified: true };
      const inner = Array.from(option.el.querySelectorAll('*')).filter(isShown).pop();
      if (inner) {
        realClick(inner);
        await sleep(320);
      }
      const verified = watcher.count() > 0 || domChoiceSelected(option.el);
      return { ok: verified, verified, reason: verified ? '' : 'الضغط ما أثّر على الصفحة' };
    } finally {
      watcher.stop();
    }
  }

  async function applyCombobox(field, action) {
    const combo = field.el;
    if (!combo?.isConnected) return { ok: false, reason: 'القائمة اختفت' };
    const option = field.options.find((item) => (action.optionIds || []).includes(item.id));
    if (!option) return { ok: false, reason: 'ما فيه خيار' };
    const wanted = flat(option.text);
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const popup = await openCombo(combo);
      if (!popup) continue;
      const candidates = popupOptions(popup);
      const match = candidates.find((el) => flat(accessibleText(el, 300)) === wanted) ||
        candidates.find((el) => flat(accessibleText(el, 300)).startsWith(wanted)) ||
        candidates.find((el) => flat(accessibleText(el, 300)).includes(wanted));
      if (!match) { await closeCombo(combo, popup); continue; }
      realClick(match);
      await sleep(300);
      if (isShown(popup) && popup.isConnected) {
        const index = candidates.indexOf(match);
        const focusTarget = combo.querySelector('input') || combo;
        for (let i = 0; i <= index; i += 1) pressKey(focusTarget, 'ArrowDown');
        pressKey(focusTarget, 'Enter');
        await sleep(250);
      }
      if (isShown(popup) && popup.isConnected) await closeCombo(combo, popup);
      const shown = flat(combo instanceof HTMLInputElement ? combo.value : textOf(combo, 300));
      if (comboHasValue(combo) && (!wanted || shown.includes(wanted.slice(0, 14)) || wanted.includes(shown.slice(0, 14)))) return { ok: true, verified: true };
    }
    return { ok: false, reason: 'ما قدرت أختار من القائمة' };
  }

  function liveItems(field) {
    const container = field.container?.isConnected ? field.container : field.items[0]?.el?.parentElement;
    if (!container) return [];
    return topmost(qsa(DRAG_SEL, container).filter(isShown));
  }

  function mapLive(field, elements) {
    const used = new Set();
    return elements.map((el) => {
      const text = flat(accessibleText(el, 200));
      const item = field.items.find((candidate) => !used.has(candidate.id) && flat(candidate.text) === text);
      if (item) used.add(item.id);
      return { el, id: item?.id || '' };
    });
  }

  async function pointerDrag(source, target, point) {
    scrollIntoViewNow(source);
    await sleep(60);
    const start = center(source);
    const rect = target.getBoundingClientRect();
    const end = point === 'before'
      ? { clientX: rect.left + rect.width / 2, clientY: rect.top + Math.min(6, rect.height / 4) }
      : { clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2 };
    const at = (p, buttons) => ({ clientX: p.clientX, clientY: p.clientY, screenX: p.clientX, screenY: p.clientY, button: 0, buttons });
    fire(source, 'pointerdown', at(start, 1));
    fire(source, 'mousedown', at(start, 1));
    await sleep(80);
    const steps = 14;
    for (let i = 1; i <= steps; i += 1) {
      const p = { clientX: start.clientX + ((end.clientX - start.clientX) * i) / steps, clientY: start.clientY + ((end.clientY - start.clientY) * i) / steps };
      const over = elementFromPointDeep(p.clientX, p.clientY) || document.body;
      fire(over, 'pointermove', at(p, 1));
      fire(over, 'mousemove', at(p, 1));
      await sleep(28);
    }
    await sleep(120);
    const drop = elementFromPointDeep(end.clientX, end.clientY) || target;
    fire(drop, 'pointerup', at(end, 0));
    fire(drop, 'mouseup', at(end, 0));
    await sleep(60);
  }

  async function html5Drag(source, target) {
    let data;
    try { data = new DataTransfer(); } catch { return; }
    const point = center(target);
    fire(source, 'dragstart', { dataTransfer: data, ...center(source) });
    await sleep(40);
    fire(target, 'dragenter', { dataTransfer: data, ...point });
    fire(target, 'dragover', { dataTransfer: data, ...point });
    await sleep(40);
    fire(target, 'drop', { dataTransfer: data, ...point });
    fire(source, 'dragend', { dataTransfer: data, ...point });
  }

  async function keyboardDrag(source, delta, horizontal) {
    if (!delta) return;
    const handle = source.matches(HANDLE_SEL) ? source : (source.querySelector(HANDLE_SEL) || source);
    try { handle.focus({ preventScroll: false }); } catch {}
    pressKey(handle, ' ');
    await sleep(180);
    const forward = horizontal ? (document.dir === 'rtl' || getComputedStyle(handle).direction === 'rtl' ? 'ArrowLeft' : 'ArrowRight') : 'ArrowDown';
    const backward = horizontal ? (forward === 'ArrowLeft' ? 'ArrowRight' : 'ArrowLeft') : 'ArrowUp';
    for (let i = 0; i < Math.abs(delta); i += 1) {
      pressKey(handle, delta > 0 ? forward : backward);
      await sleep(160);
    }
    pressKey(handle, ' ');
    await sleep(250);
  }

  // Native draggable elements usually answer HTML5 drag events; libraries answer pointer events.
  function dragOrder(field, source, list) {
    const native = source.getAttribute('draggable') === 'true' && !source.matches('.cdk-drag,[cdkdrag],[data-rbd-draggable-id],[data-rfd-draggable-id]');
    const first = Number.isInteger(field.dragPref) ? field.dragPref : native ? 1 : 0;
    return [first, ...list.map((_, i) => i).filter((i) => i !== first)].filter((i) => i < list.length);
  }

  async function applyOrder(field, action) {
    const wanted = action.order;
    for (let pass = 0; pass < wanted.length * 2 + 2; pass += 1) {
      const live = mapLive(field, liveItems(field));
      const current = live.map((entry) => entry.id);
      const index = wanted.findIndex((id, i) => current[i] !== id);
      if (index < 0) return { ok: true, verified: true };
      const from = current.indexOf(wanted[index]);
      if (from < 0 || !live[index]) return { ok: false, reason: 'ما قدرت أتعرف على عناصر الترتيب' };
      const source = live[from].el;
      const target = live[index].el;
      const signature = () => mapLive(field, liveItems(field)).map((entry) => entry.id).join(',');
      const before = signature();
      const horizontal = Math.abs(center(live[1]?.el || target).clientY - center(live[0].el).clientY) < 8;
      let moved = false;
      const strategies = [
        () => pointerDrag(source, target, 'before'),
        () => html5Drag(source, target),
        () => keyboardDrag(source, index - from, horizontal)
      ];
      for (const i of dragOrder(field, source, strategies)) {
        try { await strategies[i](); } catch {}
        await sleep(220);
        if (signature() !== before) { moved = true; field.dragPref = i; break; }
      }
      if (!moved) return { ok: false, reason: 'الموقع ما سمح بالسحب الآلي' };
    }
    const done = mapLive(field, liveItems(field)).map((entry) => entry.id).join(',') === wanted.join(',');
    return { ok: done, verified: done, reason: done ? '' : 'الترتيب ما اكتمل' };
  }

  async function applyMatch(field, action) {
    let placed = 0;
    for (const pair of action.pairs) {
      const item = field.items.find((entry) => entry.id === pair.item);
      const target = field.targets.find((entry) => entry.id === pair.target);
      if (!item || !target?.el?.isConnected) continue;
      const itemText = flat(item.text);
      const inTarget = () => flat(textOf(target.el, 600)).includes(itemText);
      if (inTarget()) { placed += 1; continue; }
      const source = (item.el?.isConnected && item.el) || qsa(DRAG_SEL).find((el) => flat(accessibleText(el, 200)) === itemText);
      if (!source) continue;
      const strategies = [() => pointerDrag(source, target.el, 'inside'), () => html5Drag(source, target.el)];
      for (const i of dragOrder(field, source, strategies)) {
        try { await strategies[i](); } catch {}
        await sleep(220);
        if (inTarget()) { field.dragPref = i; break; }
      }
      if (inTarget()) placed += 1;
    }
    const verified = placed === action.pairs.length;
    return { ok: verified, verified, reason: verified ? '' : `وصّلت ${placed} من ${action.pairs.length}` };
  }

  async function applyLocal(actions) {
    const results = [];
    for (const action of Array.isArray(actions) ? actions : []) {
      const field = registry.get(action.fieldId);
      if (!field) { results.push({ fieldId: action.fieldId, ok: false, reason: 'الخانة غير موجودة' }); continue; }
      let outcome;
      try {
        if (field.control === 'text' || field.control === 'editable') outcome = await applyText(field, action);
        else if (field.control === 'radio' || field.control === 'checkbox') outcome = await applyNative(field, action);
        else if (field.control === 'select') outcome = await applySelect(field, action);
        else if (field.control === 'aria') outcome = await applyAria(field, action);
        else if (field.control === 'dom') outcome = await applyDom(field, action);
        else if (field.control === 'combobox') outcome = await applyCombobox(field, action);
        else if (field.control === 'order') outcome = await applyOrder(field, action);
        else if (field.control === 'match') outcome = await applyMatch(field, action);
        else outcome = { ok: false, reason: 'نوع غير مدعوم' };
      } catch (error) {
        outcome = { ok: false, reason: String(error?.message || error).slice(0, 120) };
      }
      results.push({ fieldId: action.fieldId, ...outcome });
      await sleep(field.control === 'text' ? 20 : 60);
    }
    return { results };
  }

  async function undoLocal() {
    let count = 0;
    for (const entry of undoStack.reverse()) {
      if (!entry.el.isConnected) continue;
      if (entry.kind === 'text') setText(entry.el, entry.before);
      else if (entry.kind === 'select') { entry.el.selectedIndex = entry.before; fire(entry.el, 'input'); fire(entry.el, 'change'); }
      else if (entry.kind === 'check') {
        if (entry.el.checked !== entry.before) {
          entry.el.checked = entry.before;
          fire(entry.el, 'input');
          fire(entry.el, 'change');
        }
      }
      count += 1;
    }
    undoStack = [];
    return { count };
  }

  // ------------------------------------------------------------ buttons

  function cardOf(el) {
    let best = parentOf(el);
    for (let node = parentOf(el), depth = 0; node && node !== document.body && depth < 8; node = parentOf(node), depth += 1) {
      const text = textOf(node, 800);
      const starts = qsa('a,button,[role="button"]', node).filter((button) => START_RE.test(norm(accessibleText(button, 60), 60))).length;
      if (starts > 1) break;
      best = node;
      if (text.length >= 25) break;
    }
    return best || el;
  }

  // Labels are matched by the words they contain, not exactly: sites add arrows,
  // icons and extra words («حفظ وتسليم ←», «إظهار النتيجة»).
  const ACTION_CLICK_SEL = 'a,button,input[type="button" i],input[type="submit" i],input[type="image" i],[role="button"],[onclick],[class*="btn" i],[class*="button" i],[id*="submit" i],[id*="next" i],[tabindex]:not([tabindex="-1"])';
  const ICON_WORD_RE = /\b(?:arrow_(?:back|forward|left|right)(?:_ios(?:_new)?)?|chevron_(?:left|right)|navigate_(?:next|before)|keyboard_arrow_(?:left|right)|keyboard_double_arrow_(?:left|right)|send|done|done_all|check|check_circle|task_alt|save|east|west|visibility|fact_check|grading|assignment_turned_in)\b/gi;
  const SUBMIT_WORD_RE = /(?:^|[\s/-])و?(?:تسليم|سلّم|سلم|إرسال|ارسال|أرسل|ارسل|إنهاء|انهاء|أنهِ|انهي|اعتماد|اعتمد)(?:$|[\s/-])|(?:إ|ا)ظهار\s*(?:ال)?نتي?ج[ةه]|(?:إ|ا)ظهار\s*(?:ال)?نتائج|عرض\s*(?:ال)?نتي?ج[ةه]|عرض\s*(?:ال)?نتائج|^(?:submit|submit answers?|finish|finish (?:quiz|test|attempt)|turn in|hand in|send|done|complete|show (?:my )?(?:result|score)s?|check answers?)$/i;
  const SUBMIT_NOT_RE = /تم\s|غير\s|لم\s|إلغاء|الغاء|حالة|موعد|تاريخ|المسلم|المرسل|سجل|رسالة|رسائل|بريد|إشعار|اشعار|تقرير|طباعة|تحميل|السابق|cancel|status|message|print|download|previous/i;
  const NEXT_WORD_RE = /(?:^|[\s/-])و?(?:التالي|التالى|التالية|متابعة|تابع|استمرار|استمر)(?:$|[\s/-])|^(?:next|next (?:question|page)|continue|save (?:and|&) (?:next|continue))$/i;
  const NEXT_NOT_RE = /السابق|previous|prev\b|back|رجوع|عودة|الدرس التالي|الوحدة التالية|الواجب التالي/i;
  const BACK_WORD_RE = /^(?:عودة|العودة|عوده|العوده|رجوع|الرجوع|ارجع|إرجع|رجوع للخلف|العودة للخلف)(?:$|\s+(?:لل|إلى\s+ال|الى\s+ال|ل)?(?:واجبات|الواجبات|قائمة|القائمة|الرئيسية|صفحة|الصفحة|المهام|الدروس|التقييمات|خلف|السابق))|^(?:back|go back|return|back to (?:list|assignments|home))$/i;
  const DISMISS_WORD_RE = /^(?:إغلاق|اغلاق|أغلق|اغلق|إغلاق النافذة|حسنا|حسناً|حسنًا|تم|تمام|موافق|شكرا|شكراً|متابعة|close|ok|okay|got it|dismiss|×|✕|✖|x)$/i;
  const SAVE_WORD_RE = /^(?:حفظ|احفظ|حفظ الإجابة|حفظ الاجابة|حفظ الإجابات|حفظ الاجابات|حفظ الحل|حفظ التغييرات|حفظ مؤقت|save|save answers?|save progress)$/i;
  const CONFIRM_WORD_RE = /(?:^|\s)(?:نعم|تأكيد|تاكيد|أكد|اكد|موافق|تسليم|سلّم|سلم|إرسال|ارسال|متأكد|متاكد|إظهار|اظهار|استمرار|ok|okay|yes|confirm|submit|continue)(?:$|\s|[،,!.])/i;
  const CONFIRM_NOT_RE = /^(?:لا|إلغاء|الغاء|رجوع|عودة|إغلاق|اغلاق|no|cancel|close|back)$|إلغاء|الغاء|cancel/i;
  const MODAL_SEL = `${DIALOG_SEL},[class*="modal" i],[class*="dialog" i],[class*="popup" i],[class*="swal" i],[class*="confirm" i],[class*="overlay" i]`;

  function actionLabel(el) {
    let raw = el instanceof HTMLInputElement
      ? (el.value || el.getAttribute('aria-label') || el.title || el.alt || '')
      : (accessibleText(el, 120) || el.getAttribute('title') || '');
    raw = String(raw)
      .replace(ICON_WORD_RE, ' ')
      .replace(/[←→‹›«»<>⟵⟶⟸⟹➜➔➝➞▶◀►◄✓✔❯❮⮕⬅]/g, ' ')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{E000}-\u{F8FF}]/gu, ' ');
    return norm(raw, 80).replace(/^[\s.:،,!-]+|[\s.:،,!-]+$/g, '').trim();
  }

  const isDisabledAction = (el) => Boolean(el.disabled) || el.getAttribute('aria-disabled') === 'true' ||
    (typeof el.className === 'string' && /(?:^|\s)(?:disabled|is-disabled|btn-disabled)(?:\s|$)/i.test(el.className)) ||
    (() => { try { return getComputedStyle(el).pointerEvents === 'none'; } catch { return false; } })();

  // Plain elements made clickable by script (no role, no button class), e.g. a green
  // <div>إظهار النتيجة</div>. Only the outermost element of the pointer area counts.
  function pointerActions() {
    const out = [];
    for (const el of qsa('div,span,li,td,p,strong,b,label,h3,h4,h5,h6,section,footer')) {
      if (el.childElementCount > 4 || isOurs(el)) continue;
      const raw = el.textContent || '';
      if (raw.length > 200) continue;
      const text = norm(raw, 60);
      if (!text || text.length > 45) continue;
      if (!SUBMIT_WORD_RE.test(text) && !NEXT_WORD_RE.test(text) && !CONFIRM_WORD_RE.test(text) && !SAVE_WORD_RE.test(text) && !BACK_WORD_RE.test(text) && !DISMISS_WORD_RE.test(text) && !START_RE.test(text)) continue;
      try {
        if (getComputedStyle(el).cursor !== 'pointer') continue;
        const up = parentOf(el);
        if (up instanceof Element && getComputedStyle(up).cursor === 'pointer') continue;
      } catch { continue; }
      out.push(el);
    }
    return out;
  }

  function findActionsLocal() {
    refreshRoots();
    actionEls = [];
    const out = { start: [], next: [], submit: [], confirm: [], save: [], back: [], dismiss: [], disabled: [] };
    const seen = [];
    const base = qsa(ACTION_CLICK_SEL);
    const extra = pointerActions().filter((el) => !base.some((other) => other === el || other.contains(el) || el.contains(other)));
    const nodes = [...base, ...extra].filter((el) => !isOurs(el) && isShown(el) &&
      !el.closest('nav,[role="navigation"],[role="menu"],[role="menubar"],[role="tablist"],[hidden],[inert]'));
    for (const el of nodes) {
      const label = actionLabel(el);
      const meta = `${el.id || ''} ${typeof el.className === 'string' ? el.className : ''} ${el.getAttribute('name') || ''}`.toLowerCase();
      if (label.length > 45 || label.split(/\s+/).length > 6) continue;
      if (!label && !/submit|finish|next|close|dismiss/.test(meta)) continue;
      const inModal = Boolean(el.closest(MODAL_SEL));
      let kind = '';
      if (inModal && ((label && DISMISS_WORD_RE.test(label) && !/^(?:موافق|ok|okay|متابعة)$/i.test(label)) || (!label && /close|dismiss/.test(meta)))) kind = 'dismiss';
      else if (inModal && label && CONFIRM_WORD_RE.test(label) && !CONFIRM_NOT_RE.test(label)) kind = 'confirm';
      else if (label && NEXT_WORD_RE.test(label) && !NEXT_NOT_RE.test(label)) kind = 'next';
      else if (label && SUBMIT_WORD_RE.test(label) && !SUBMIT_NOT_RE.test(label)) kind = 'submit';
      else if (label && SAVE_WORD_RE.test(label)) kind = 'save';
      else if (label && BACK_WORD_RE.test(label) && !inModal) kind = 'back';
      else if (!label && /submit|finish/.test(meta) && !/submitted|unsubmit/.test(meta)) kind = 'submit';
      else if (!label && /(?:^|[\s_-])next(?:$|[\s_-])/.test(meta)) kind = 'next';
      if (START_RE.test(label) && !NOT_START_RE.test(label)) {
        const card = cardOf(el);
        const cardText = textOf(card, 700);
        const done = !NOT_DONE_RE.test(cardText) && DONE_RE.test(cardText);
        if (!done) {
          const index = actionEls.push(el) - 1;
          out.start.push({ frame: -1, index, label, sig: hash(`${cardText}|${label}`), title: norm(cardText.split('\n').find((line) => line.length > 3) || label, 70) });
        }
      }
      if (!kind) continue;
      // A wrapper and the real button inside it: keep the inner one.
      if (seen.some((entry) => entry.kind === kind && (entry.el.contains(el) || el.contains(entry.el)))) {
        const outer = seen.find((entry) => entry.kind === kind && entry.el.contains(el));
        if (!outer) continue;
        outer.el = el;
        actionEls[outer.index] = el;
        continue;
      }
      const disabled = isDisabledAction(el);
      const rect = el.getBoundingClientRect();
      const index = actionEls.push(el) - 1;
      const entry = { frame: -1, index, label: label || meta.trim().slice(0, 30), kind, disabled, y: rect.top + (window.scrollY || 0) };
      seen.push({ el, kind, index });
      if (disabled) out.disabled.push(entry);
      else out[kind].push(entry);
    }
    // Lowest on the page first: the final submit/next button usually sits at the bottom.
    for (const kind of ['next', 'submit', 'save', 'back']) out[kind].sort((a, b) => b.y - a.y);
    try { out.pager = findPager(); } catch { out.pager = null; }
    return out;
  }

  // Page numbers under a list («1 2 3 ‹ ›»): which page is open and how to get to the next one.
  function findPager() {
    const numberOf = (el) => { const t = norm(el.textContent || '', 8).replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d))); return /^\d{1,3}$/.test(t) ? Number(t) : NaN; };
    const clickable = (el) => el.matches('a,button,[role="button"],[role="link"],[onclick],[tabindex]') ||
      Boolean(el.closest('a,button,[role="button"]')) || getComputedStyle(el).cursor === 'pointer';
    const raw = qsa('a,button,[role="button"],[role="link"],li,span').filter((el) => !isOurs(el) && el.childElementCount <= 2 && !Number.isNaN(numberOf(el)) && isShown(el));
    const leaves = raw.filter((el) => !raw.some((other) => other !== el && el.contains(other)));
    const groups = new Map();
    for (const el of leaves) {
      const box = el.closest('.pagination,[class*="pagination"],[class*="pager"],[class*="paging"],nav,ul,ol') || el.parentElement?.parentElement;
      if (!box || box.closest('form') && box.closest('form').querySelector('input[type=radio],input[type=checkbox]')) continue;
      if (!groups.has(box)) groups.set(box, []);
      groups.get(box).push(el);
    }
    let best = null;
    for (const [box, els] of groups) {
      const numbers = els.map(numberOf);
      if (els.length < 1 || new Set(numbers).size !== numbers.length) continue;
      const named = /pagin|pager|paging/i.test(`${typeof box.className === 'string' ? box.className : ''} ${box.getAttribute('aria-label') || ''}`);
      if (els.length < 2 && !named) continue;
      if (!best || els.length > best.els.length) best = { box, els };
    }
    if (!best) return null;
    const flag = (el) => [el, el.parentElement, el.closest('li')].filter(Boolean).some((node) =>
      (node.getAttribute('aria-current') && node.getAttribute('aria-current') !== 'false') ||
      /(?:^|[\s_-])(?:active|current|selected|is-active|is-current)(?:$|[\s_-])/i.test(typeof node.className === 'string' ? node.className : ''));
    const currentEl = best.els.find(flag);
    const current = currentEl ? numberOf(currentEl) : null;
    let nextEl = current ? best.els.find((el) => numberOf(el) === current + 1 && clickable(el)) : null;
    if (!nextEl) {
      nextEl = qsa('a,button,[role="button"],li,span', best.box).find((el) => {
        if (!isShown(el) || el.childElementCount > 3) return false;
        const meta = `${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''} ${typeof el.className === 'string' ? el.className : ''} ${el.getAttribute('rel') || ''} ${norm(el.textContent || '', 20)}`;
        return /(?:^|[\s_-])next(?:$|[\s_-])|التالي|التالية|الصفحة التالية/i.test(meta) && clickable(el) && !isDisabledAction(el) &&
          !/disabled/i.test(typeof el.parentElement?.className === 'string' ? el.parentElement.className : '');
      }) || null;
    }
    const pages = best.els.map(numberOf);
    if (!nextEl) return { current, pages, next: null };
    const index = actionEls.push(nextEl) - 1;
    return { current, pages, next: { frame: -1, index, label: norm(nextEl.textContent || '', 10) || 'الصفحة التالية' } };
  }

  function describeLocal() {
    refreshRoots();
    const lines = [];
    const buttons = [...qsa(ACTION_CLICK_SEL), ...pointerActions()].filter((el) => !isOurs(el) && isShown(el)).slice(0, 400);
    const list = [];
    for (const el of buttons) {
      const label = actionLabel(el);
      if (!label || label.length > 45) continue;
      const cls = typeof el.className === 'string' ? el.className.trim().split(/\s+/).slice(0, 3).join('.') : '';
      list.push(`${el.tagName.toLowerCase()}${el.id ? '#' + el.id : ''}${cls ? '.' + cls : ''}${el.getAttribute('role') ? '[' + el.getAttribute('role') + ']' : ''}${isDisabledAction(el) ? ' (مقفل)' : ''} «${label.slice(0, 40)}»`);
    }
    lines.push(`أزرار (${list.length}): `, ...list.slice(-60).map((line) => `  ${line}`));
    lines.push(`إطارات: ${frameElements().map((f) => { try { return new URL(f.src, location.href).host || 'srcdoc'; } catch { return '?'; } }).join(', ') || 'لا يوجد'}`);
    return lines.join('\n');
  }

  function clickLocal(index) {
    const el = actionEls[index];
    if (!el?.isConnected) return false;
    const link = el.closest('a[target]');
    if (link) link.removeAttribute('target');
    return realClick(el);
  }

  // ------------------------------------------------------------ public API

  function create(env) {
    const isTop = window === window.top;
    let owners = new Map();

    async function collect(options = {}) {
      const { light = false, manualImage = '', scroll = true, depth = 2, probe = true } = options;
      refreshRoots();
      let fullPage = true;
      if (!light && scroll) fullPage = await loadWholePage();
      refreshRoots();
      textCache = new Map();
      try {
        return await collectInner(light, manualImage, depth, fullPage, probe);
      } finally {
        textCache = null;
      }
    }

    async function collectInner(light, manualImage, depth, fullPage, probe) {
      const found = [];
      const consumed = new Set();
      detectNativeChoices(found, consumed);
      detectSelects(found, consumed);
      detectAriaChoices(found, consumed);
      if (!light && probe) {
        textCache = null;
        await detectComboboxes(found, consumed);
        refreshRoots();
        textCache = new Map();
      }
      detectDrag(found, consumed);
      detectDomChoices(found, consumed);
      detectTextFields(found, consumed);

      const links = depth > 0 ? await connectFrames(env) : [];
      if (!light) {
        for (const old of frameLinks) old.close();
        frameLinks = links;
      }
      if (light) {
        let count = found.length;
        const replies = await Promise.all(links.map((link) => link.request({ kind: 'collect', options: { light: true, depth: depth - 1 } }, 5000)));
        for (const reply of replies) count += Number(reply?.count) || 0;
        return { count };
      }

      const fields = finalize(found);
      owners = new Map();
      const captured = await captureImages(env, fields);
      const images = [];
      if (manualImage) images.push({ id: 'I1', dataUrl: manualImage, note: 'صورة أرفقها المستخدم للسؤال' });
      const imageIds = new Map();
      for (const image of captured.images) {
        const id = `I${images.length + 1}`;
        images.push({ ...image, id });
        for (const [el, oldId] of captured.imageIds) if (oldId === image.id) imageIds.set(el, id);
      }
      const frameSlots = new Map(links.map((link, index) => [link.frame, String(index + 1)]));
      let text = serialize(imageIds, frameSlots);

      const replies = await Promise.all(links.map((link) => link.request({ kind: 'collect', options: { depth: depth - 1, probe } }, 90000)));
      replies.forEach((reply, index) => {
        const slot = `⟦إطار ${index + 1}⟧`;
        if (!reply || reply.error || !Array.isArray(reply.fields)) { text = text.replace(slot, ''); return; }
        const fieldMap = new Map();
        for (const field of reply.fields) {
          if (fields.length >= MAX_FIELDS) break;
          const id = `F${fields.length + 1}`;
          fieldMap.set(field.id, id);
          fields.push(rewriteField(field, field.id, id));
          owners.set(id, { link: links[index], localId: field.id });
        }
        const imageMap = new Map();
        for (const image of reply.images || []) {
          if (images.length >= MAX_IMAGES) break;
          const id = `I${images.length + 1}`;
          imageMap.set(image.id, id);
          images.push({ ...image, id, note: `داخل إطار مضمّن. ${image.note || ''}` });
        }
        const frameText = remapIds(reply.text, fieldMap, imageMap);
        text = text.includes(slot) ? text.replace(slot, `\n[محتوى إطار مضمّن]\n${frameText}\n[نهاية الإطار]\n`) : `${text}\n\n[محتوى إطار مضمّن]\n${frameText}`;
        if (reply.fullPage === false) fullPage = false;
      });

      return {
        title: norm(document.title, 300),
        url: `${location.origin}${location.pathname}`,
        text: text.slice(0, MAX_TEXT),
        fields,
        images,
        fullPage: fullPage && text.length <= MAX_TEXT,
        stats: { fields: fields.length, images: images.length, frames: links.length, chars: text.length }
      };
    }

    async function apply(actions) {
      const local = [];
      const remote = new Map();
      for (const action of Array.isArray(actions) ? actions : []) {
        const owner = owners.get(action.fieldId);
        if (!owner) { local.push(action); continue; }
        if (!remote.has(owner.link)) remote.set(owner.link, []);
        remote.get(owner.link).push({ global: action.fieldId, action: rewriteAction(action, action.fieldId, owner.localId) });
      }
      undoStack = [];
      const { results } = await applyLocal(local);
      for (const [link, entries] of remote) {
        const reply = await link.request({ kind: 'apply', actions: entries.map((entry) => entry.action) }, 120000);
        const replies = Array.isArray(reply?.results) ? reply.results : [];
        entries.forEach((entry) => {
          const match = replies.find((item) => item.fieldId === entry.action.fieldId);
          results.push({ ...(match || { ok: false, reason: 'الإطار ما رد' }), fieldId: entry.global });
        });
      }
      return { results };
    }

    async function undo() {
      let count = (await undoLocal()).count;
      for (const link of frameLinks) {
        const reply = await link.request({ kind: 'undo' }, 15000);
        count += Number(reply?.count) || 0;
      }
      return { count };
    }

    async function findActions() {
      const out = findActionsLocal();
      for (const old of actionLinks) old.close();
      const links = await connectFrames(env);
      actionLinks = links;
      const replies = await Promise.all(links.map((link) => link.request({ kind: 'actions' }, 5000)));
      replies.forEach((reply, frame) => {
        if (!reply) return;
        for (const kind of ['start', 'next', 'submit', 'confirm', 'save', 'back', 'dismiss', 'disabled']) {
          for (const entry of reply[kind] || []) out[kind].push({ ...entry, frame });
        }
      });
      return out;
    }

    async function clickAction(ref) {
      if (!ref) return false;
      if (ref.frame < 0) return clickLocal(ref.index);
      const link = actionLinks[ref.frame];
      if (!link) return false;
      const reply = await link.request({ kind: 'click', index: ref.index }, 8000);
      return Boolean(reply?.ok);
    }

    // Child frames answer the top frame through a private MessageChannel.
    // The nonce lives in the extension/userscript storage, which pages can't read.
    if (!isTop) {
      window.addEventListener('message', async (event) => {
        const data = event.data;
        if (!data || data[FRAME_MSG] !== 1 || data.kind !== 'hello' || event.source !== window.parent || !event.ports?.[0]) return;
        const port = event.ports[0];
        let saved = null;
        try { saved = await env.store.get(NONCE_KEY); } catch {}
        if (!saved || saved.nonce !== data.nonce || Number(saved.until) < Date.now()) { try { port.close(); } catch {} return; }
        port.onmessage = async (message) => {
          const request = message.data;
          if (!request?.id) return;
          let reply;
          try {
            if (request.kind === 'collect') reply = await collect(request.options || {});
            else if (request.kind === 'apply') reply = await apply(request.actions);
            else if (request.kind === 'undo') reply = await undo();
            else if (request.kind === 'actions') reply = await findActions();
            else if (request.kind === 'click') reply = { ok: clickLocal(request.index) };
            else if (request.kind === 'describe') reply = { text: describeLocal() };
          } catch (error) {
            reply = { error: String(error?.message || error) };
          }
          try { port.postMessage({ id: request.id, reply }); } catch {}
        };
        port.postMessage({ kind: 'ready', nonce: data.nonce });
      });
    }

    async function describe() {
      const parts = [`صفحة: ${location.host}${location.pathname}`, describeLocal()];
      const links = await connectFrames(env);
      const replies = await Promise.all(links.map((link) => link.request({ kind: 'describe' }, 5000)));
      replies.forEach((reply, i) => { if (reply?.text) parts.push(`--- إطار ${i + 1}\n${reply.text}`); });
      for (const link of links) link.close();
      return parts.join('\n');
    }

    return { collect, apply, undo, findActions, clickAction, describe, isTop };
  }

  root.AISolverPage = {
    create,
    norm,
    sleep,
    hash,
    isShown,
    realClick,
    textOf,
    resizeBlob,
    dataUrlToBlob,
    DIALOG_SEL,
    UI_ATTR
  };
})(typeof globalThis !== 'undefined' ? globalThis : window);

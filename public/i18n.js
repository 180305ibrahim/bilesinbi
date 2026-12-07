// Тил которгуч: кыргызча (негизги) ⇄ орусча. Котормолор i18n-ru.js файлында.
// Беттин коду өзгөрбөйт: экранга чыккан кыргызча текст сөздүк боюнча орусчага алмашат.
(function () {
  const KEY = 'bilesinbi.lang';
  const CYR = /[А-Яа-яЁёӨөҮүҢң]/;
  const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
  const SKIP = 'script,style,textarea,[translate=no],[data-ru]';
  const D = window.I18N_RU || {};
  const norm = s => s.replace(/\s+/g, ' ').trim();
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  let lang = 'ky';
  try {
    const q = new URLSearchParams(location.search).get('lang');
    if (q === 'ru' || q === 'ky') localStorage.setItem(KEY, q);
    lang = localStorage.getItem(KEY) === 'ru' ? 'ru' : 'ky';
  } catch {}

  const exact = new Map(), pats = [];
  for (const [k, v] of Object.entries(D)) {
    const nk = k.startsWith(' ') ? k : norm(k);
    if (nk.includes('§')) pats.push([new RegExp('^' + nk.split('§').map(reEsc).join('([\\s\\S]+?)') + '$'), v, nk.length]);
    else exact.set(nk, v);
  }
  pats.sort((a, b) => b[2] - a[2]);

  function core(s) {
    if (exact.has(s)) return exact.get(s);
    for (const [re, v] of pats) {
      const m = re.exec(s);
      if (!m) continue;
      const caps = m.slice(1).map(c => CYR.test(c) ? core(norm(c)) ?? c : c);
      return typeof v === 'function' ? v(...caps) : v.replace(/\$(\d)/g, (_, i) => caps[i - 1] ?? '');
    }
    return null;
  }
  // бир сапты которуу (орусча режимде гана)
  function t(s) {
    if (lang !== 'ru' || typeof s !== 'string' || !CYR.test(s)) return s;
    if (exact.has(s)) return exact.get(s);
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s);
    const r = core(norm(m[2]));
    return r == null ? s : m[1] + r + m[3];
  }

  // сан менен бирге турган сөздөр: <b>5</b> окуучу → 5 учеников
  const PL = window.I18N_RU_PLURAL || {};
  const plNodes = new Set();
  const numText = el => { const v = el && (el.nodeType === 3 ? el.nodeValue : el.textContent); return v && /^\s*\d+\s*$/.test(v) ? parseInt(v, 10) : null; };
  function plNum(n) {
    let p = n.previousSibling;
    while (p && p.nodeType === 3 && !p.nodeValue.trim()) p = p.previousSibling;
    let x = numText(p);
    if (x == null && !n.previousSibling && n.parentElement) x = numText(n.parentElement.previousElementSibling);
    return x;
  }
  function plural(n) {
    const k = norm(n.__ky || ''); const f = PL[k];
    if (!f) return null;
    const x = plNum(n); if (x == null) return null;
    const v = Math.abs(x) % 100, d = v % 10;
    const w = v > 10 && v < 20 ? f[2] : d === 1 ? f[0] : d >= 2 && d <= 4 ? f[1] : f[2];
    const m = /^(\s*)[\s\S]*?(\s*)$/.exec(n.__ky);
    return m[1] + w + m[2];
  }

  // ---------- DOM ----------
  const skipped = el => !el || (el.closest && el.closest(SKIP));
  function doText(n) {
    if (n.__ru !== undefined && n.nodeValue === n.__ru) return;
    const p = n.parentElement;
    if (!p || skipped(p)) return;
    n.__ky = n.nodeValue;
    let r = lang === 'ru' ? plural(n) : null;
    if (r != null) plNodes.add(n); else r = t(n.__ky);
    if (r !== n.__ky) { n.__ru = r; n.nodeValue = r; } else n.__ru = undefined;
  }
  function doAttr(el, a) {
    const v = el.getAttribute(a);
    if (v == null) return;
    const st = el.__i18a || (el.__i18a = {});
    if (st[a] && v === st[a].ru) return;
    const r = t(v);
    st[a] = { ky: v, ru: r };
    if (r !== v) el.setAttribute(a, r);
  }
  function doRuBlock(el) {
    if (el.__kyHTML === undefined) { el.__kyHTML = el.innerHTML; el.innerHTML = el.dataset.ru; }
  }
  function walk(root) {
    if (lang !== 'ru') return;
    if (root.nodeType === 3) return doText(root);
    if (root.nodeType !== 1 && root.nodeType !== 9 && root.nodeType !== 11) return;
    if (root.nodeType === 1) {
      if (root.matches('[data-ru]')) return doRuBlock(root);
      if (root.closest('[data-ru]') || root.closest('script,style')) return;
      for (const a of ATTRS) if (root.hasAttribute(a)) doAttr(root, a);
    }
    root.querySelectorAll && root.querySelectorAll('[data-ru]').forEach(doRuBlock);
    if (root.querySelectorAll) for (const a of ATTRS) root.querySelectorAll(`[${a}]`).forEach(el => { if (!el.closest('[data-ru]')) doAttr(el, a); });
    const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let n; while ((n = w.nextNode())) if (CYR.test(n.nodeValue) || n.__ru !== undefined) doText(n);
  }
  function restore() {
    const w = document.createTreeWalker(document.documentElement, NodeFilter.SHOW_TEXT);
    let n; while ((n = w.nextNode())) if (n.__ru !== undefined && n.nodeValue === n.__ru) { n.nodeValue = n.__ky; n.__ru = undefined; }
    document.querySelectorAll('*').forEach(el => {
      if (el.__i18a) { for (const [a, s] of Object.entries(el.__i18a)) if (el.getAttribute(a) === s.ru) el.setAttribute(a, s.ky); el.__i18a = null; }
      if (el.__kyHTML !== undefined && el.matches('[data-ru]')) { el.innerHTML = el.__kyHTML; el.__kyHTML = undefined; }
    });
  }
  const mo = new MutationObserver(ms => {
    if (lang !== 'ru') return;
    for (const m of ms) {
      if (m.type === 'childList') m.addedNodes.forEach(walk);
      else if (m.type === 'characterData') doText(m.target);
      else if (m.type === 'attributes' && !skipped(m.target)) doAttr(m.target, m.attributeName);
    }
    for (const n of plNodes) {
      if (!n.isConnected) { plNodes.delete(n); continue; }
      const r = plural(n);
      if (r != null && r !== n.nodeValue) { n.__ru = r; n.nodeValue = r; }
    }
  });
  mo.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });

  // ---------- терезелер жана canvas ----------
  const oa = window.alert, oc = window.confirm, op = window.prompt;
  window.alert = m => oa.call(window, t(String(m)));
  window.confirm = m => oc.call(window, t(String(m)));
  window.prompt = (m, d) => op.call(window, t(String(m)), d);
  const C2 = window.CanvasRenderingContext2D && CanvasRenderingContext2D.prototype;
  if (C2) for (const f of ['fillText', 'strokeText', 'measureText']) {
    const o = C2[f];
    C2[f] = function (s, ...a) { return o.call(this, t(s), ...a); };
  }

  // ---------- баскыч ----------
  function paint() {
    document.documentElement.lang = lang;
    document.querySelectorAll('.lang-btn').forEach(b => {
      b.textContent = lang === 'ru' ? 'КЫР' : 'РУС';
      b.title = lang === 'ru' ? 'Кыргызча' : 'Русский язык';
      b.setAttribute('translate', 'no');
    });
  }
  function set(l) {
    if (l === lang) return;
    lang = l;
    try { localStorage.setItem(KEY, l); } catch {}
    if (l === 'ru') walk(document.documentElement); else restore();
    paint();
    dispatchEvent(new CustomEvent('langchange', { detail: { lang } }));
  }
  function mount() {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'lang-btn';
    b.addEventListener('click', () => set(lang === 'ru' ? 'ky' : 'ru'));
    const head = document.querySelector('header.top');
    if (head) {
      const fs = head.querySelector('[data-fullscreen]');
      let at = fs; while (at && at.parentElement !== head) at = at.parentElement;
      if (at) head.insertBefore(b, at); else head.appendChild(b);
    } else { b.classList.add('lang-fab'); document.body.classList.add('has-lang-fab'); document.body.appendChild(b); }
    paint();
  }
  document.documentElement.lang = lang;
  if (lang === 'ru') walk(document.documentElement);
  if (document.readyState === 'loading') addEventListener('DOMContentLoaded', mount); else mount();

  window.I18N = { t, set, get lang() { return lang; } };
  window.T = t;
})();

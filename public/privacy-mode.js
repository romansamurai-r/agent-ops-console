const ORIGINAL_TEXT = new WeakMap();
const ORIGINAL_TITLES = new WeakMap();
const ORIGINAL_PLACEHOLDERS = new WeakMap();

const CLOSED_EYE_SVG = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M2 12c2.5 3.6 6 5.4 10 5.4s7.5-1.8 10-5.4"/>
  <path d="M6.5 15.8 5 18.2"/>
  <path d="M12 17.4v2.6"/>
  <path d="M17.5 15.8 19 18.2"/>
</svg>`;

const OPEN_SLASHED_EYE_SVG = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d="M17.94 17.94A10.94 10.94 0 0 1 12 20c-5 0-9.27-3.11-11-8 1.02-2.89 2.99-5.26 5.56-6.64"/>
  <path d="M9.9 4.24A10.94 10.94 0 0 1 12 4c5 0 9.27 3.11 11 8a11.78 11.78 0 0 1-2.16 3.19"/>
  <path d="M3 3l18 18"/>
</svg>`;

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildRedactPattern(privacyCfg = {}) {
  const parts = [];
  const defaultPatterns = [
    '[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\\.[a-zA-Z]{2,}',
    '\\/(?:Users|home)\\/[^\\s/)\'"<]+[^\\s)\'"<]*',
    '\\/Volumes\\/[^\\s)\'"<]+',
    '(?:\\+?1[-.\\s]?)?\\(?\\d{3}\\)?[-.\\s]?\\d{3}[-.\\s]?\\d{4}',
  ];
  const rawPatterns = Array.isArray(privacyCfg.redactPatterns) && privacyCfg.redactPatterns.length
    ? privacyCfg.redactPatterns
    : defaultPatterns;
  for (const p of rawPatterns) {
    if (p && typeof p === 'string') {
      try { new RegExp(p, 'gi'); parts.push(p); } catch { /* skip invalid regex */ }
    }
  }
  for (const term of privacyCfg.redactTerms || []) {
    const clean = String(term || '').trim();
    if (clean) parts.push(`\\b${escapeRegExp(clean)}\\b`);
  }
  return parts.length ? new RegExp(parts.join('|'), 'gi') : null;
}

function isSkippableNode(el) {
  if (!el) return true;
  const tag = el.tagName;
  if (!tag) return false;
  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'TEXTAREA' || tag === 'INPUT' || tag === 'OPTION' || tag === 'SVG') {
    return true;
  }
  if (el.closest?.('.priv-wrap, .priv-redact, #btn-privacy-toggle, .brand-cluster')) return true;
  return false;
}

export function initPrivacyMode({ toast, privacyConfig = {} } = {}) {
  let active = false;
  let applying = false;
  let observer = null;
  let scheduled = false;
  let currentCfg = privacyConfig || {};
  let redactPattern = buildRedactPattern(currentCfg);

  const btn = document.querySelector('#btn-privacy-toggle');
  const brandTitle = document.querySelector('#brand-title-text');
  const brandMark = document.querySelector('#brand-mark-badge');
  let originalDocTitle = document.title;
  let originalBrandTitle = brandTitle ? brandTitle.textContent : 'Agent Ops Console';
  let originalBrandMark = brandMark ? brandMark.textContent : 'AO';

  function updateConfig(nextCfg = {}) {
    currentCfg = nextCfg || {};
    redactPattern = buildRedactPattern(currentCfg);
    if (!active) {
      originalDocTitle = document.title;
      if (brandTitle) originalBrandTitle = brandTitle.textContent;
      if (brandMark) originalBrandMark = brandMark.textContent;
    } else {
      restoreNow();
      applyNow();
    }
  }

  function redactTextNode(textNode) {
    if (!redactPattern) return;
    const raw = textNode.nodeValue;
    if (!raw || !raw.trim()) return;
    redactPattern.lastIndex = 0;
    if (!redactPattern.test(raw)) return;
    redactPattern.lastIndex = 0;

    const wrap = document.createElement('span');
    wrap.className = 'priv-wrap';
    ORIGINAL_TEXT.set(wrap, raw);

    let lastIdx = 0;
    let m;
    while ((m = redactPattern.exec(raw)) !== null) {
      if (m.index > lastIdx) wrap.appendChild(document.createTextNode(raw.slice(lastIdx, m.index)));
      const bar = document.createElement('span');
      bar.className = 'priv-redact';
      const len = Math.max(4, Math.min(18, Math.round(m[0].length * 0.85)));
      bar.textContent = '\u00A0'.repeat(len);
      bar.setAttribute('aria-label', 'Redacted');
      wrap.appendChild(bar);
      lastIdx = m.index + m[0].length;
    }
    if (lastIdx < raw.length) wrap.appendChild(document.createTextNode(raw.slice(lastIdx)));
    textNode.parentNode?.replaceChild(wrap, textNode);
  }

  function scrubElementTree(root) {
    if (!root || !redactPattern) return;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(node) {
        if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
        if (isSkippableNode(node.parentElement)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      },
    });
    const targets = [];
    let n;
    while ((n = walker.nextNode())) targets.push(n);
    for (const tn of targets) redactTextNode(tn);

    for (const el of root.querySelectorAll ? root.querySelectorAll('[title]') : []) {
      if (el.id === 'btn-privacy-toggle') continue;
      const t = el.getAttribute('title');
      if (!t) continue;
      redactPattern.lastIndex = 0;
      if (redactPattern.test(t)) {
        if (!ORIGINAL_TITLES.has(el)) ORIGINAL_TITLES.set(el, t);
        el.setAttribute('title', '');
      }
    }
    for (const inp of root.querySelectorAll ? root.querySelectorAll('input[placeholder], textarea[placeholder]') : []) {
      const ph = inp.getAttribute('placeholder');
      if (!ph) continue;
      redactPattern.lastIndex = 0;
      if (redactPattern.test(ph)) {
        if (!ORIGINAL_PLACEHOLDERS.has(inp)) ORIGINAL_PLACEHOLDERS.set(inp, ph);
        redactPattern.lastIndex = 0;
        inp.setAttribute('placeholder', ph.replace(redactPattern, '████'));
      }
    }
  }

  function applyNow() {
    if (!active || applying) return;
    applying = true;
    try {
      document.body.classList.add('privacy-mode');
      const maskedName = currentCfg.maskedBrandName || 'Operations Console';
      const maskedMark = currentCfg.maskedBrandMark || 'OC';
      document.title = maskedName;
      if (brandTitle) brandTitle.textContent = maskedName;
      if (brandMark) brandMark.textContent = maskedMark;
      scrubElementTree(document.body);
    } finally {
      applying = false;
    }
  }

  function restoreNow() {
    applying = true;
    try {
      document.body.classList.remove('privacy-mode');
      document.title = originalDocTitle;
      if (brandTitle) brandTitle.textContent = originalBrandTitle;
      if (brandMark) brandMark.textContent = originalBrandMark;
      for (const wrap of Array.from(document.querySelectorAll('.priv-wrap'))) {
        const orig = ORIGINAL_TEXT.get(wrap);
        if (orig !== undefined && wrap.parentNode) wrap.parentNode.replaceChild(document.createTextNode(orig), wrap);
      }
      for (const el of document.querySelectorAll('[title=""]')) {
        const orig = ORIGINAL_TITLES.get(el);
        if (orig !== undefined) { el.setAttribute('title', orig); ORIGINAL_TITLES.delete(el); }
      }
      for (const inp of document.querySelectorAll('input[placeholder], textarea[placeholder]')) {
        const orig = ORIGINAL_PLACEHOLDERS.get(inp);
        if (orig !== undefined) { inp.setAttribute('placeholder', orig); ORIGINAL_PLACEHOLDERS.delete(inp); }
      }
    } finally {
      applying = false;
    }
  }

  function scheduleApply() {
    if (!active || scheduled || applying) return;
    scheduled = true;
    requestAnimationFrame(() => { scheduled = false; applyNow(); });
  }

  function updateButtonUi() {
    if (!btn) return;
    btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    btn.classList.toggle('active', active);
    btn.innerHTML = active ? OPEN_SLASHED_EYE_SVG : CLOSED_EYE_SVG;
    btn.title = active
      ? 'Privacy Mode ON (click to restore original text)'
      : 'Privacy Mode (redact configured terms & paths for screenshots)';
  }

  function setActive(next) {
    const val = Boolean(next);
    if (val === active) return;
    if (val) {
      originalDocTitle = document.title;
      if (brandTitle) originalBrandTitle = brandTitle.textContent;
      if (brandMark) originalBrandMark = brandMark.textContent;
    }
    active = val;
    updateButtonUi();
    if (active) {
      applyNow();
      if (!observer) observer = new MutationObserver(() => { if (active && !applying) scheduleApply(); });
      observer.observe(document.body, { childList: true, subtree: true, characterData: true });
      if (typeof toast === 'function') toast('Privacy Mode ON (screenshot safe)');
    } else {
      if (observer) observer.disconnect();
      restoreNow();
      if (typeof toast === 'function') toast('Privacy Mode OFF');
    }
  }

  if (btn) {
    updateButtonUi();
    btn.addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      setActive(!active);
    });
  }

  return { isActive: () => active, setActive, toggle: () => setActive(!active), updateConfig };
}

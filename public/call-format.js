function escHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function defaultInlineMd(str) {
  let out = escHtml(str);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  return out;
}

function emphasizeLeadLabel(html) {
  if (/^\s*<strong\b/i.test(html)) return html;
  return html.replace(/^([A-Z][^:<]{1,42}:)(\s+)/, '<strong class="call-item-lead">$1</strong>$2');
}

function splitSequentialMarkers(text, kind) {
  const s = String(text || '').trim();
  if (!s) return null;
  const patterns = kind === 'num'
    ? [
        { re: /(?:^|[\s;])\((\d{1,2})\)\s+/g, fmt: (m) => `${m}.` },
        { re: /(?:^|(?<=[\s;—–]))(\d{1,2})\.\s+(?=[A-Za-z("'\[])/g, fmt: (m) => `${m}.` },
        { re: /(?:^|(?<=[\s;—–]))(\d{1,2})[:)]\s+/g, fmt: (m) => `${m}.` },
      ]
    : [
        { re: /(?:^|(?<=[\s,;—–])(?:or\s+)?)\(([a-zA-Z])\)\s+/g, fmt: (m) => `(${m.toLowerCase()})` },
        { re: /(?:^|(?<=[\s.;—–]))([A-Z])[:)]\s+/g, fmt: (m) => `${m}:` },
      ];

  for (const { re, fmt } of patterns) {
    const hits = [];
    re.lastIndex = 0;
    let match;
    while ((match = re.exec(s)) !== null) {
      const rawKey = match[1];
      const seqVal = kind === 'num' ? Number(rawKey) : rawKey.toLowerCase().charCodeAt(0) - 96;
      hits.push({ index: match.index, end: match.index + match[0].length, seqVal, badge: fmt(rawKey) });
    }
    if (hits.length < 2) continue;
    const seq = [];
    let expected = 1;
    for (const h of hits) {
      if (h.seqVal === expected) { seq.push(h); expected += 1; }
    }
    if (seq.length < 2) continue;
    const intro = s.slice(0, seq[0].index).replace(/[,;:\s]+$/, '').trim();
    const items = [];
    for (let i = 0; i < seq.length; i++) {
      const cur = seq[i];
      const nextStart = i + 1 < seq.length ? seq[i + 1].index : s.length;
      let body = s.slice(cur.end, nextStart).trim();
      if (kind === 'alpha' && i + 1 < seq.length) body = body.replace(/[,;]?\s*\bor\s*$/i, '').replace(/[,;]\s*$/, '').trim();
      if (body) items.push({ badge: cur.badge, text: body });
    }
    if (items.length >= 2) return { intro, items };
  }
  return null;
}

function splitDashLines(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  if (lines.length < 2) return null;
  if (lines.filter((l) => /^[-*•]\s+/.test(l)).length < 2) return null;
  const introLines = [];
  const items = [];
  for (const l of lines) {
    if (/^[-*•]\s+/.test(l)) items.push({ badge: '•', text: l.replace(/^[-*•]\s+/, '').trim() });
    else if (items.length === 0) introLines.push(l);
    else items[items.length - 1].text += ' ' + l;
  }
  return { intro: introLines.join(' ').trim(), items };
}

function renderListItemsHtml(items, inlineMd, allowNestedAlpha = false) {
  return `<ul class="call-bullets">${items.map((it) => {
    let innerHtml = '';
    if (allowNestedAlpha) {
      const nested = splitSequentialMarkers(it.text, 'alpha');
      if (nested) {
        const introHtml = nested.intro ? `<div class="call-sub-intro">${emphasizeLeadLabel(inlineMd(nested.intro))}</div>` : '';
        innerHtml = `${introHtml}${renderListItemsHtml(nested.items, inlineMd, false)}`;
      }
    }
    if (!innerHtml) innerHtml = emphasizeLeadLabel(inlineMd(it.text));
    const badgeCls = it.badge === '•' ? 'call-bullet-dot' : 'call-bullet-badge';
    return `<li class="call-bullet-row"><span class="${badgeCls}">${escHtml(it.badge)}</span><div class="call-bullet-text">${innerHtml}</div></li>`;
  }).join('')}</ul>`;
}

export function formatCallFieldHtml(label, rawText, inlineMd = defaultInlineMd) {
  let text = String(rawText ?? '').trim();
  if (!text) return '';
  const dashed = splitDashLines(text);
  if (dashed) {
    const introHtml = dashed.intro ? ` <span class="call-intro-text">${inlineMd(dashed.intro)}</span>` : '';
    return `<div class="call-field"><div class="call-field-head"><span class="label-strong">${escHtml(label)}:</span>${introHtml}</div>${renderListItemsHtml(dashed.items, inlineMd, true)}</div>`;
  }
  const numbered = splitSequentialMarkers(text, 'num');
  if (numbered) {
    const introHtml = numbered.intro ? ` <span class="call-intro-text">${inlineMd(numbered.intro)}</span>` : '';
    return `<div class="call-field"><div class="call-field-head"><span class="label-strong">${escHtml(label)}:</span>${introHtml}</div>${renderListItemsHtml(numbered.items, inlineMd, true)}</div>`;
  }
  const lettered = splitSequentialMarkers(text, 'alpha');
  if (lettered) {
    const introHtml = lettered.intro ? ` <span class="call-intro-text">${inlineMd(lettered.intro)}</span>` : '';
    return `<div class="call-field"><div class="call-field-head"><span class="label-strong">${escHtml(label)}:</span>${introHtml}</div>${renderListItemsHtml(lettered.items, inlineMd, false)}</div>`;
  }
  const paras = text.split(/\n+/).map((p) => p.trim()).filter(Boolean);
  if (paras.length === 1) return `<p class="call-para"><span class="label-strong">${escHtml(label)}:</span> ${inlineMd(paras[0])}</p>`;
  return `<div class="call-field"><div class="call-field-head"><span class="label-strong">${escHtml(label)}:</span> ${inlineMd(paras[0])}</div>${paras.slice(1).map((p) => `<p class="call-para" style="margin-top:4px;">${inlineMd(p)}</p>`).join('')}</div>`;
}

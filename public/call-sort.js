const TZ_OFFSETS_MIN = {
  UTC: 0, GMT: 0, Z: 0,
  EST: -300, EDT: -240, CST: -360, CDT: -300, MST: -420, MDT: -360, PST: -480, PDT: -420,
};

function parseTzOffsetMinutes(token) {
  const upper = String(token || '').toUpperCase();
  if (upper in TZ_OFFSETS_MIN) return TZ_OFFSETS_MIN[upper];
  const sign = upper[0] === '-' ? -1 : 1;
  const digits = upper.slice(1).replace(':', '');
  if (!/^\d{4}$/.test(digits)) return null;
  return sign * (Number(digits.slice(0, 2)) * 60 + Number(digits.slice(2, 4)));
}

export function parseCallDateText(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(s)) {
    const ms = Date.parse(s);
    if (Number.isFinite(ms)) return { ms, hasTime: true };
  }
  const ymdMatch = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|([\sT(,].*))$/);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]), month = Number(ymdMatch[2]), day = Number(ymdMatch[3]);
    let rest = (ymdMatch[4] || '').trim();
    let hour = 0, minute = 0, second = 0, hasTime = false;
    const timeMatch = rest.match(/^[T\s]*(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*(AM|PM)\b)?(.*)$/i);
    if (timeMatch) {
      let h = Number(timeMatch[1]);
      const m = Number(timeMatch[2]);
      const sec = Number(timeMatch[3] || 0);
      const ampm = (timeMatch[4] || '').toUpperCase();
      if (ampm === 'PM' && h < 12) h += 12;
      if (ampm === 'AM' && h === 12) h = 0;
      if (h >= 0 && h <= 23 && m >= 0 && m <= 59) {
        hour = h; minute = m; second = sec; hasTime = true; rest = timeMatch[5].trim();
      }
    }
    let offsetMin = 0;
    const tzMatch = rest.match(/^([+-]\d{2}:?\d{2}|Z|UTC|GMT|CST|CDT|EST|EDT|MST|MDT|PST|PDT)\b/i);
    if (tzMatch) {
      const parsed = parseTzOffsetMinutes(tzMatch[1]);
      if (parsed !== null) offsetMin = parsed;
    }
    return { ms: Date.UTC(year, month - 1, day, hour, minute, second) - offsetMin * 60_000, hasTime };
  }
  const parsed = Date.parse(s);
  return Number.isFinite(parsed) ? { ms: parsed, hasTime: /\d{1,2}:\d{2}/.test(s) } : null;
}

export function parseCallTimestampMs(item) {
  if (item == null) return null;
  if (typeof item === 'string') return parseCallDateText(item)?.ms ?? null;
  if (typeof item.timestampMs === 'number' && Number.isFinite(item.timestampMs)) return item.timestampMs;
  const parsedDate = parseCallDateText(item.date);
  if (parsedDate) return parsedDate.ms;
  const parsedCreated = parseCallDateText(item.createdAt);
  if (parsedCreated) return parsedCreated.ms;
  const idPrefix = (String(item.id || '').match(/^(\d{4}-\d{2}-\d{2})(?=$|[-_\s])/) || [])[1];
  return idPrefix ? (parseCallDateText(idPrefix)?.ms ?? null) : null;
}

export function sortCallItems(items, order = 'newest') {
  const dir = order === 'oldest' ? 'oldest' : 'newest';
  return items
    .map((item, idx) => ({ item, idx, ts: parseCallTimestampMs(item) }))
    .sort((a, b) => {
      const aHas = a.ts !== null, bHas = b.ts !== null;
      if (aHas !== bHas) return aHas ? -1 : 1;
      if (aHas && bHas && a.ts !== b.ts) return dir === 'oldest' ? a.ts - b.ts : b.ts - a.ts;
      return dir === 'oldest' ? b.idx - a.idx : a.idx - b.idx;
    })
    .map((entry) => entry.item);
}

const STORAGE_KEY = 'aoc.sysdataOrder';
const HIDDEN_STORAGE_KEY = 'aoc.sysdataHidden';

/**
 * Registry of Data & Backups cards.
 * To add a new card, register its { id, label, weight } here and render it in public/app.js.
 * It will automatically support 3-second hold-to-drag, removal (x), and re-adding (+ dropdown).
 */
export const SYSDATA_CARDS = [
  { id: 'usage', label: 'LLM Usage & Quotas', weight: 2 },
  { id: 'runtime', label: 'Host & Ops Runtime', weight: 1 },
  { id: 'backups', label: 'Backups Tracker', weight: 1 },
  { id: 'repo', label: 'Repo, Git & Files', weight: 1 },
  { id: 'builds', label: 'GitHub & Builds', weight: 1 },
  { id: 'launch', label: 'Launch Readiness', weight: 1 },
  { id: 'translations', label: 'Localization Coverage', weight: 1 },
  { id: 'drives', label: 'Mounted Drives', weight: 1 },
  { id: 'velocity', label: 'Velocity & Codebase', weight: 1 },
  { id: 'bundle', label: 'Bundle Size Watch', weight: 1 },
  { id: 'offenders', label: 'Largest Disk Offenders', weight: 1 },
];

export const DEFAULT_SYSDATA_ORDER = SYSDATA_CARDS.map((c) => c.id);

const CARD_WEIGHTS = Object.fromEntries(SYSDATA_CARDS.map((c) => [c.id, c.weight || 1]));

export function loadSysdataOrder() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (Array.isArray(raw) && raw.length) {
      const valid = raw.filter((id) => DEFAULT_SYSDATA_ORDER.includes(id));
      const missing = DEFAULT_SYSDATA_ORDER.filter((id) => !valid.includes(id));
      return [...valid, ...missing];
    }
  } catch { /* ignore */ }
  return [...DEFAULT_SYSDATA_ORDER];
}

export function saveSysdataOrder(order) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(order)); } catch { /* ignore */ }
}

export function loadHiddenSysdataCards() {
  try {
    const raw = JSON.parse(localStorage.getItem(HIDDEN_STORAGE_KEY) || 'null');
    if (Array.isArray(raw)) {
      return raw.filter((id) => DEFAULT_SYSDATA_ORDER.includes(id));
    }
  } catch { /* ignore */ }
  return [];
}

export function saveHiddenSysdataCards(hiddenIds) {
  try {
    const clean = [...new Set((hiddenIds || []).filter((id) => DEFAULT_SYSDATA_ORDER.includes(id)))];
    if (clean.length) localStorage.setItem(HIDDEN_STORAGE_KEY, JSON.stringify(clean));
    else localStorage.removeItem(HIDDEN_STORAGE_KEY);
  } catch { /* ignore */ }
}

export function resetSysdataOrder() {
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(HIDDEN_STORAGE_KEY);
  } catch { /* ignore */ }
  return [...DEFAULT_SYSDATA_ORDER];
}

export function hasCustomSysdataOrder() {
  try {
    return Boolean(localStorage.getItem(STORAGE_KEY) || localStorage.getItem(HIDDEN_STORAGE_KEY));
  } catch {
    return false;
  }
}

export function getSysdataColumnCount(width = window.innerWidth) {
  if (width >= 1180) return 4;
  if (width >= 880) return 3;
  if (width >= 600) return 2;
  return 1;
}

export function renderStackedSysdataHtml(cardsById, order, colCount = getSysdataColumnCount(), hiddenIds = []) {
  const hiddenSet = new Set(hiddenIds || []);
  const orderedIds = order.filter((id) => Boolean(cardsById[id]) && !hiddenSet.has(id));
  if (!orderedIds.length) {
    return '<div class="card" style="width:100%;"><p class="muted" style="margin:0;">All Data &amp; Backups cards are hidden. Click the <strong>+ Add Card</strong> menu above to add them back.</p></div>';
  }
  const totalWeight = orderedIds.reduce((sum, id) => sum + (CARD_WEIGHTS[id] || 1), 0);
  const cols = Array.from({ length: Math.max(1, colCount) }, () => ({ weight: 0, ids: [] }));
  const targetPerCol = Math.ceil(totalWeight / cols.length);

  let colIdx = 0;
  for (const id of orderedIds) {
    const w = CARD_WEIGHTS[id] || 1;
    if (colIdx < cols.length - 1 && cols[colIdx].ids.length > 0 && cols[colIdx].weight + w > targetPerCol) {
      colIdx++;
    }
    cols[colIdx].ids.push(id);
    cols[colIdx].weight += w;
  }

  return cols
    .filter((c) => c.ids.length > 0)
    .map((c) => `<div class="sysdata-col">${c.ids.map((id) => cardsById[id]).join('')}</div>`)
    .join('');
}

export function initSysdataDragController({
  rootSelector = '#sysdata-root',
  holdMs = 3000,
  getOrder,
  onReorder,
  toast,
}) {
  let holdTimer = null, chargeTimer = null, pendingCard = null, startX = 0, startY = 0;
  let draggingId = null, draggingEl = null, ghostEl = null, dropTargetId = null, dropPosition = 'before', suppressClickUntil = 0;

  function clearDropIndicators() {
    document.querySelectorAll('.sysdata-drop-before, .sysdata-drop-after').forEach((el) => {
      el.classList.remove('sysdata-drop-before', 'sysdata-drop-after');
    });
  }

  function cancelPendingHold() {
    clearTimeout(holdTimer); clearTimeout(chargeTimer);
    holdTimer = null; chargeTimer = null;
    if (pendingCard) { pendingCard.classList.remove('sysdata-holding'); pendingCard = null; }
  }

  function stopDrag(commit = false) {
    const srcId = draggingId, dstId = dropTargetId, pos = dropPosition;
    draggingId = null; dropTargetId = null;
    if (draggingEl) { draggingEl.classList.remove('sysdata-dragging'); draggingEl = null; }
    if (ghostEl) { ghostEl.remove(); ghostEl = null; }
    clearDropIndicators();
    document.body.classList.remove('sysdata-reordering');

    if (commit && srcId && dstId && srcId !== dstId) {
      const current = [...getOrder()];
      const fromIdx = current.indexOf(srcId);
      if (fromIdx >= 0) {
        current.splice(fromIdx, 1);
        let toIdx = current.indexOf(dstId);
        if (toIdx >= 0) {
          if (pos === 'after') toIdx += 1;
          current.splice(toIdx, 0, srcId);
          saveSysdataOrder(current);
          if (typeof onReorder === 'function') onReorder(current);
          if (typeof toast === 'function') toast('Card layout saved');
        }
      }
    }
  }

  function enterDragMode(card, clientX, clientY) {
    const id = card.dataset.cardId;
    if (!id) return;
    cancelPendingHold();
    draggingId = id; draggingEl = card;
    card.classList.add('sysdata-dragging');
    document.body.classList.add('sysdata-reordering');
    suppressClickUntil = Date.now() + 800;

    const rect = card.getBoundingClientRect();
    ghostEl = document.createElement('div');
    ghostEl.className = 'sysdata-drag-ghost';
    const title = card.querySelector('h4')?.textContent?.replace(/↗|Checklist/g, '').trim() || 'Card';
    ghostEl.innerHTML = `<span class="sysdata-ghost-icon">⠿</span><strong>${title}</strong><span class="muted" style="font-size:0.74rem;">Drop on any card to place</span>`;
    ghostEl.style.width = `${Math.min(310, Math.max(210, rect.width))}px`;
    ghostEl.style.left = `${clientX - 110}px`;
    ghostEl.style.top = `${clientY - 24}px`;
    document.body.appendChild(ghostEl);
    if (typeof toast === 'function') toast('Drag to reorder (release to drop)');
  }

  document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const root = document.querySelector(rootSelector);
    if (!root || !root.contains(e.target)) return;
    const card = e.target.closest('.sysdata-card[data-card-id]');
    if (!card || e.target.closest('button, a, input, select, textarea')) return;

    cancelPendingHold();
    pendingCard = card; startX = e.clientX; startY = e.clientY;
    chargeTimer = setTimeout(() => { if (pendingCard === card) card.classList.add('sysdata-holding'); }, 280);
    holdTimer = setTimeout(() => { if (pendingCard === card) enterDragMode(card, startX, startY); }, holdMs);
  });

  document.addEventListener('pointermove', (e) => {
    if (pendingCard && !draggingId) {
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 10) cancelPendingHold();
      return;
    }
    if (!draggingId) return;
    if (ghostEl) { ghostEl.style.left = `${e.clientX - 110}px`; ghostEl.style.top = `${e.clientY - 24}px`; }
    const hit = document.elementFromPoint(e.clientX, e.clientY)?.closest?.('.sysdata-card[data-card-id]');
    clearDropIndicators();
    if (hit && hit.dataset.cardId && hit.dataset.cardId !== draggingId) {
      const rect = hit.getBoundingClientRect();
      const isAfter = e.clientY > rect.top + rect.height / 2;
      dropTargetId = hit.dataset.cardId; dropPosition = isAfter ? 'after' : 'before';
      hit.classList.add(isAfter ? 'sysdata-drop-after' : 'sysdata-drop-before');
    } else dropTargetId = null;
  });

  document.addEventListener('pointerup', () => {
    cancelPendingHold();
    if (draggingId) { suppressClickUntil = Date.now() + 500; stopDrag(true); }
  });
  document.addEventListener('pointercancel', () => { cancelPendingHold(); if (draggingId) stopDrag(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (draggingId || pendingCard)) { cancelPendingHold(); stopDrag(false); } });
  document.addEventListener('click', (e) => {
    if (Date.now() < suppressClickUntil && e.target.closest('.sysdata-card[data-card-id]')) {
      e.preventDefault(); e.stopPropagation();
    }
  }, true);
}

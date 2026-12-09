const STORAGE_KEY = 'aoc.dashboardLayout';

export function loadSavedDashboardLayout() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    if (raw && Array.isArray(raw.working) && Array.isArray(raw.project)) {
      return { working: [...raw.working], project: [...raw.project] };
    }
  } catch { /* ignore */ }
  return null;
}

export function saveDashboardLayout(layout) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({
      working: [...(layout.working || [])],
      project: [...(layout.project || [])],
    }));
  } catch { /* ignore */ }
}

export function resetDashboardLayout() {
  try { localStorage.removeItem(STORAGE_KEY); } catch { /* ignore */ }
}

export function hasCustomDashboardLayout() {
  try { return Boolean(localStorage.getItem(STORAGE_KEY)); } catch { return false; }
}

export function resolveDashboardSections(defaultWorkingTiles, defaultProjectTiles) {
  const byTab = new Map();
  for (const t of defaultWorkingTiles) byTab.set(t.tab, t);
  for (const t of defaultProjectTiles) byTab.set(t.tab, t);

  const saved = loadSavedDashboardLayout();
  if (!saved) {
    return {
      working: [...defaultWorkingTiles],
      project: [...defaultProjectTiles],
      layoutIds: {
        working: defaultWorkingTiles.map((t) => t.tab),
        project: defaultProjectTiles.map((t) => t.tab),
      },
    };
  }

  const placed = new Set();
  const workingIds = [];
  const projectIds = [];

  for (const id of saved.working) {
    if (byTab.has(id) && !placed.has(id)) { placed.add(id); workingIds.push(id); }
  }
  for (const id of saved.project) {
    if (byTab.has(id) && !placed.has(id)) { placed.add(id); projectIds.push(id); }
  }
  for (const t of defaultWorkingTiles) {
    if (!placed.has(t.tab)) { placed.add(t.tab); workingIds.push(t.tab); }
  }
  for (const t of defaultProjectTiles) {
    if (!placed.has(t.tab)) { placed.add(t.tab); projectIds.push(t.tab); }
  }

  return {
    working: workingIds.map((id) => byTab.get(id)),
    project: projectIds.map((id) => byTab.get(id)),
    layoutIds: { working: workingIds, project: projectIds },
  };
}

/**
 * 3-second hold-to-drag controller for Dashboard launcher tiles.
 * Supports reordering within WORKING NOW / PROJECT and dragging across sections.
 */
export function initDashboardDragController({
  rootSelector = '#dashboard-root',
  holdMs = 3000,
  getLayoutIds,
  onReorder,
  toast,
}) {
  let holdTimer = null, chargeTimer = null, pendingTile = null, startX = 0, startY = 0;
  let draggingTab = null, draggingEl = null, ghostEl = null;
  let dropTargetTab = null, dropTargetSection = null, dropPosition = 'before', suppressClickUntil = 0;

  function clearDropIndicators() {
    document.querySelectorAll('.dash-drop-before, .dash-drop-after, .dash-section-drop').forEach((el) => {
      el.classList.remove('dash-drop-before', 'dash-drop-after', 'dash-section-drop');
    });
  }

  function cancelPendingHold() {
    clearTimeout(holdTimer);
    clearTimeout(chargeTimer);
    holdTimer = null;
    chargeTimer = null;
    if (pendingTile) { pendingTile.classList.remove('dash-holding'); pendingTile = null; }
  }

  function stopDrag(commit = false) {
    const srcTab = draggingTab, dstTab = dropTargetTab, dstSection = dropTargetSection, pos = dropPosition;
    draggingTab = null; dropTargetTab = null; dropTargetSection = null;
    if (draggingEl) { draggingEl.classList.remove('dash-dragging'); draggingEl = null; }
    if (ghostEl) { ghostEl.remove(); ghostEl = null; }
    clearDropIndicators();
    document.body.classList.remove('sysdata-reordering');

    if (commit && srcTab && dstSection) {
      const current = getLayoutIds();
      if (!current) return;
      const next = {
        working: [...current.working].filter((id) => id !== srcTab),
        project: [...current.project].filter((id) => id !== srcTab),
      };
      const targetArr = dstSection === 'working' ? next.working : next.project;
      if (dstTab && dstTab !== srcTab) {
        let idx = targetArr.indexOf(dstTab);
        if (idx >= 0) {
          if (pos === 'after') idx += 1;
          targetArr.splice(idx, 0, srcTab);
        } else targetArr.push(srcTab);
      } else {
        targetArr.push(srcTab);
      }

      const unchanged = next.working.join(',') === current.working.join(',') && next.project.join(',') === current.project.join(',');
      if (!unchanged) {
        saveDashboardLayout(next);
        if (typeof onReorder === 'function') onReorder(next);
        if (typeof toast === 'function') {
          const movedAcross = !current[dstSection].includes(srcTab);
          toast(movedAcross ? `Moved to ${dstSection === 'working' ? 'WORKING NOW' : 'PROJECT'}` : 'Dashboard layout saved');
        }
      }
    }
  }

  function enterDragMode(tile, clientX, clientY) {
    const tab = tile.dataset.openTab;
    if (!tab) return;
    cancelPendingHold();
    draggingTab = tab;
    draggingEl = tile;
    tile.classList.add('dash-dragging');
    document.body.classList.add('sysdata-reordering');
    suppressClickUntil = Date.now() + 800;

    const icon = tile.querySelector('.dash-tile-icon')?.textContent || '⠿';
    const title = tile.querySelector('.dash-tile-title')?.textContent?.trim() || tab;
    ghostEl = document.createElement('div');
    ghostEl.className = 'sysdata-drag-ghost';
    ghostEl.innerHTML = `<span class="sysdata-ghost-icon">${icon}</span><strong>${title}</strong><span class="muted" style="font-size:0.74rem;">Drop in WORKING NOW or PROJECT</span>`;
    ghostEl.style.left = `${clientX - 110}px`;
    ghostEl.style.top = `${clientY - 24}px`;
    document.body.appendChild(ghostEl);
    if (typeof toast === 'function') toast('Drag to reorder or move between sections');
  }

  document.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const root = document.querySelector(rootSelector);
    if (!root || !root.contains(e.target)) return;
    const tile = e.target.closest('.dash-tile[data-open-tab]');
    if (!tile) return;

    cancelPendingHold();
    pendingTile = tile;
    startX = e.clientX; startY = e.clientY;
    chargeTimer = setTimeout(() => { if (pendingTile === tile) tile.classList.add('dash-holding'); }, 280);
    holdTimer = setTimeout(() => { if (pendingTile === tile) enterDragMode(tile, startX, startY); }, holdMs);
  });

  document.addEventListener('pointermove', (e) => {
    if (pendingTile && !draggingTab) {
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 10) cancelPendingHold();
      return;
    }
    if (!draggingTab) return;
    if (ghostEl) { ghostEl.style.left = `${e.clientX - 110}px`; ghostEl.style.top = `${e.clientY - 24}px`; }

    const elUnder = document.elementFromPoint(e.clientX, e.clientY);
    const hitTile = elUnder?.closest?.('.dash-tile[data-open-tab]');
    const hitSection = elUnder?.closest?.('.dash-section[data-dash-section]');
    clearDropIndicators();

    if (hitTile && hitTile.dataset.openTab && hitTile.dataset.openTab !== draggingTab) {
      const sec = hitTile.closest('.dash-section[data-dash-section]')?.dataset.dashSection;
      if (sec === 'working' || sec === 'project') {
        const rect = hitTile.getBoundingClientRect();
        const isAfter = e.clientX > rect.left + rect.width / 2;
        dropTargetTab = hitTile.dataset.openTab;
        dropTargetSection = sec;
        dropPosition = isAfter ? 'after' : 'before';
        hitTile.classList.add(isAfter ? 'dash-drop-after' : 'dash-drop-before');
        return;
      }
    }
    if (hitSection && (hitSection.dataset.dashSection === 'working' || hitSection.dataset.dashSection === 'project')) {
      dropTargetTab = null; dropTargetSection = hitSection.dataset.dashSection; dropPosition = 'end';
      hitSection.classList.add('dash-section-drop');
      return;
    }
    dropTargetTab = null; dropTargetSection = null;
  });

  document.addEventListener('pointerup', () => {
    cancelPendingHold();
    if (draggingTab) { suppressClickUntil = Date.now() + 500; stopDrag(true); }
  });
  document.addEventListener('pointercancel', () => { cancelPendingHold(); if (draggingTab) stopDrag(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && (draggingTab || pendingTile)) { cancelPendingHold(); stopDrag(false); } });
  document.addEventListener('click', (e) => {
    if (Date.now() < suppressClickUntil && e.target.closest('.dash-tile[data-open-tab]')) {
      e.preventDefault(); e.stopPropagation();
    }
  }, true);
}

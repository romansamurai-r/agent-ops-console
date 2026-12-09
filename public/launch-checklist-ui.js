function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function createLaunchChecklistController({
  toast,
  renderSimpleMarkdown,
  openReaderModal,
  closeReaderModal,
  openLaunchTab,
  getOwnerName,
  onUpdated,
}) {
  let data = null;
  let ownerFilter = 'all';
  let hideDone = false;
  let composerOpen = false;
  const expandedIds = new Set();
  const noteOpenIds = new Set();

  function ownerMeta(key) {
    const ownerLabel = typeof getOwnerName === 'function' ? getOwnerName() : 'Operator';
    const map = {
      owner: { label: ownerLabel, badgeClass: 'tag-call' },
      claude: { label: 'Claude', badgeClass: 'dept-claude' },
      codex: { label: 'Codex', badgeClass: 'dept-codex' },
      antigravity: { label: 'Antigravity', badgeClass: 'dept-antigravity' },
    };
    return map[key] || map.owner;
  }

  function getSummary() { return data?.summary || null; }

  async function refresh({ silent = true } = {}) {
    try {
      const res = await fetch('/api/launch-checklist');
      if (!res.ok) return data;
      data = await res.json();
      renderAllMounts();
      if (typeof onUpdated === 'function') onUpdated(data);
      if (!silent) toast('Launch Checklist refreshed');
    } catch {
      if (!silent) toast('Failed to load Launch Checklist');
    }
    return data;
  }

  async function mutate(payload, successMsg = '') {
    try {
      const res = await fetch('/api/launch-checklist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) { toast(out.error || 'Could not save checklist update'); return false; }
      if (out.checklist) data = out.checklist;
      renderAllMounts();
      if (typeof onUpdated === 'function') onUpdated(data);
      if (successMsg) toast(successMsg);
      return true;
    } catch {
      toast('Network error saving checklist');
      return false;
    }
  }

  function buildChecklistHtml({ compact = false } = {}) {
    if (!data) return '<div class="card"><p class="muted">Loading interactive Launch Checklist...</p></div>';
    const ownerLabel = typeof getOwnerName === 'function' ? getOwnerName() : 'Operator';
    const s = data.summary || { totalDone: 0, totalItems: 0, pct: 0, openTotal: 0 };

    const headerHtml = `<div class="lc-header ${compact ? 'lc-compact' : ''}">
      <div class="lc-progress-wrap">
        <div class="lc-progress-head">
          <div>
            <strong style="font-size:1rem;color:var(--gold);">Launch Readiness Checklist</strong>
            <span class="muted" style="font-size:0.78rem;margin-left:8px;">Parsed from <code>${esc(data.sourceFile || 'LAUNCH_CHECKLIST.md')}</code> + live telemetry</span>
          </div>
          <span class="tag ${s.pct >= 100 ? 'tag-live' : 'tag-waiting'}">${s.totalDone} / ${s.totalItems} complete (${s.pct}%)</span>
        </div>
        <div class="meter-track lc-meter-lg"><div class="meter-fill ${s.pct >= 80 ? 'meter-ok' : 'meter-gold'}" style="width:${s.pct}%;"></div></div>
      </div>
      <div class="lc-toolbar">
        <div class="filter-group">
          <button type="button" class="chip ${ownerFilter === 'all' ? 'active' : ''}" data-lc-owner="all">All Owners</button>
          <button type="button" class="chip ${ownerFilter === 'owner' ? 'active' : ''}" data-lc-owner="owner">${esc(ownerLabel)}</button>
          <button type="button" class="chip ${ownerFilter === 'claude' ? 'active' : ''}" data-lc-owner="claude">Claude</button>
          <button type="button" class="chip ${ownerFilter === 'codex' ? 'active' : ''}" data-lc-owner="codex">Codex</button>
          <button type="button" class="chip ${ownerFilter === 'antigravity' ? 'active' : ''}" data-lc-owner="antigravity">Antigravity</button>
        </div>
        <div class="lc-toolbar-right">
          <label class="feed-seen-toggle"><input type="checkbox" data-lc-hide-done ${hideDone ? 'checked' : ''} /><span>Open only</span></label>
          <button type="button" class="btn btn-secondary btn-xs" data-lc-toggle-add>${composerOpen ? 'Cancel' : '+ Add Item'}</button>
          <button type="button" class="btn btn-ghost btn-xs" data-lc-refresh>Sync</button>
        </div>
      </div>
    </div>`;

    const composerHtml = composerOpen
      ? `<form class="card lc-add-form" data-lc-add-form>
          <div class="form-row">
            <label style="flex:2;"><span>Checklist item</span><input name="title" required placeholder="e.g. Verify production DNS & TLS certificate" /></label>
            <label style="flex:1;"><span>Owner</span><select name="owner">
              <option value="owner">${esc(ownerLabel)}</option>
              <option value="claude">Claude</option>
              <option value="codex">Codex</option>
              <option value="antigravity">Antigravity</option>
            </select></label>
          </div>
          <label><span>Details (optional)</span><input name="summary" placeholder="Short context or link..." /></label>
          <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:4px;">
            <button type="button" class="btn btn-ghost btn-xs" data-lc-toggle-add>Cancel</button>
            <button type="submit" class="btn btn-primary btn-xs">Add to Checklist</button>
          </div>
        </form>`
      : '';

    const groupsHtml = (data.groups || []).map((g) => {
      const visibleItems = (g.items || []).filter((it) => (!hideDone || !it.done) && (ownerFilter === 'all' || it.owner === ownerFilter));
      const rowsHtml = visibleItems.length
        ? visibleItems.map((it) => {
            const om = ownerMeta(it.owner);
            const isExpanded = expandedIds.has(it.id);
            const isNoteOpen = noteOpenIds.has(it.id);
            const hasDetail = Boolean(it.detail && it.detail.length > (it.summary?.length || 0) + 10);
            const checkControl = it.autoOnly
              ? `<span class="lc-auto-check ${it.done ? 'done' : ''}" title="Auto-tracked live from repo telemetry">${it.done ? '✓' : '•'}</span>`
              : `<input type="checkbox" class="lc-checkbox" data-lc-toggle="${esc(it.id)}" ${it.done ? 'checked' : ''} aria-label="Mark ${esc(it.title)} done" />`;
            const progressHtml = typeof it.progressPct === 'number' && it.autoOnly
              ? `<div class="meter-track" style="height:5px;margin-top:5px;"><div class="meter-fill ${it.done ? 'meter-ok' : 'meter-gold'}" style="width:${it.progressPct}%;"></div></div>`
              : '';
            const statusCls = it.done ? 'tag-live' : (it.statusLabel && /progress/i.test(it.statusLabel) ? 'tag-call' : 'tag-waiting');

            return `<div class="lc-row ${it.done ? 'lc-done' : ''}">
              <div class="lc-row-main">
                ${checkControl}
                <div class="lc-row-body">
                  <div class="lc-row-top">
                    <span class="lc-row-title">${esc(it.title)}</span>
                    <div class="lc-row-badges">
                      <span class="feed-dept-badge ${om.badgeClass}">${esc(om.label)}</span>
                      <span class="tag ${statusCls}">${esc(it.statusLabel || (it.done ? 'Done' : 'Open'))}</span>
                      ${it.autoOnly ? '<span class="tag tag-source">Auto</span>' : ''}
                    </div>
                  </div>
                  ${it.summary ? `<div class="lc-row-summary muted">${esc(it.summary)}</div>` : ''}
                  ${progressHtml}
                  ${it.note ? `<div class="lc-saved-note"><strong>Note:</strong> ${esc(it.note)}</div>` : ''}
                  <div class="lc-row-actions">
                    ${hasDetail ? `<button type="button" class="btn btn-ghost btn-xs" data-lc-expand="${esc(it.id)}">${isExpanded ? 'Hide details ▲' : 'Details ▼'}</button>` : ''}
                    <button type="button" class="btn btn-ghost btn-xs" data-lc-note-toggle="${esc(it.id)}">${it.note ? 'Edit note' : '+ Note'}</button>
                    ${it.manualOverride ? `<button type="button" class="btn btn-ghost btn-xs" data-lc-reset="${esc(it.id)}">Reset</button>` : ''}
                    ${it.isCustom ? `<button type="button" class="btn btn-ghost btn-xs" data-lc-delete="${esc(it.id)}">Remove</button>` : ''}
                  </div>
                  ${isExpanded && it.detail ? `<div class="lc-detail md-view">${renderSimpleMarkdown(it.detail)}</div>` : ''}
                  ${isNoteOpen ? `<form class="lc-note-form" data-lc-note-form="${esc(it.id)}">
                    <input type="text" name="note" value="${esc(it.note || '')}" placeholder="Save a status note..." />
                    <button type="submit" class="btn btn-primary btn-xs">Save</button>
                  </form>` : ''}
                </div>
              </div>
            </div>`;
          }).join('')
        : '<div class="muted" style="font-size:0.82rem;padding:8px 4px;">No items match this filter in this section.</div>';

      return `<section class="card lc-group">
        <div class="lc-group-head">
          <div><h3 style="margin:0;font-size:0.96rem;color:var(--gold);">${esc(g.title)}</h3><div class="muted" style="font-size:0.77rem;">${esc(g.subtitle)}</div></div>
          <span class="tag ${g.pct >= 100 ? 'tag-live' : 'tag-source'}">${g.doneCount} / ${g.totalCount} (${g.pct}%)</span>
        </div>
        <div class="lc-rows">${rowsHtml}</div>
      </section>`;
    }).join('');

    return `<div class="lc-shell">${headerHtml}${composerHtml}<div class="lc-groups">${groupsHtml || '<div class="card"><p class="muted">Configure <code>paths.launchChecklistFile</code> in <code>config.json</code> or click + Add Item.</p></div>'}</div></div>`;
  }

  function renderEmbedded() {
    const el = document.querySelector('#launch-checklist-root');
    if (el) el.innerHTML = buildChecklistHtml({ compact: false });
  }
  function renderModalMount() {
    const mount = document.querySelector('#lc-modal-mount');
    if (mount) mount.innerHTML = buildChecklistHtml({ compact: true });
  }
  function renderAllMounts() { renderEmbedded(); renderModalMount(); }

  async function openPopup() {
    if (!data) await refresh({ silent: true });
    const s = data?.summary || { totalDone: 0, totalItems: 0, pct: 0 };
    const footerHtml = `<div style="display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap;">
      <span class="muted" style="font-size:0.78rem;">Checkoffs &amp; notes save automatically</span>
      <button type="button" class="btn btn-secondary btn-xs" id="btn-lc-goto-launch">Open Full Launch &amp; Pulse →</button>
    </div>`;
    openReaderModal('Launch Readiness Checklist', `${s.totalDone} of ${s.totalItems} complete (${s.pct}%)`, `<div id="lc-modal-mount">${buildChecklistHtml({ compact: true })}</div>`, footerHtml);
    document.querySelector('#btn-lc-goto-launch')?.addEventListener('click', () => {
      if (typeof closeReaderModal === 'function') closeReaderModal();
      if (typeof openLaunchTab === 'function') openLaunchTab();
    });
  }

  function isInsideMount(target) {
    return Boolean(target.closest('#launch-checklist-root') || target.closest('#lc-modal-mount'));
  }

  document.addEventListener('change', async (e) => {
    if (!isInsideMount(e.target)) return;
    const toggleEl = e.target.closest('[data-lc-toggle]');
    if (toggleEl) { await mutate({ action: 'toggle', id: toggleEl.dataset.lcToggle, done: Boolean(toggleEl.checked) }, toggleEl.checked ? 'Checked off' : 'Marked open'); return; }
    const hideDoneEl = e.target.closest('[data-lc-hide-done]');
    if (hideDoneEl) { hideDone = Boolean(hideDoneEl.checked); renderAllMounts(); }
  });

  document.addEventListener('click', async (e) => {
    if (!isInsideMount(e.target)) return;
    const ownerBtn = e.target.closest('[data-lc-owner]');
    if (ownerBtn) { ownerFilter = ownerBtn.dataset.lcOwner; renderAllMounts(); return; }
    if (e.target.closest('[data-lc-toggle-add]')) { composerOpen = !composerOpen; renderAllMounts(); return; }
    if (e.target.closest('[data-lc-refresh]')) { await refresh({ silent: false }); return; }
    const expBtn = e.target.closest('[data-lc-expand]');
    if (expBtn) { const id = expBtn.dataset.lcExpand; expandedIds.has(id) ? expandedIds.delete(id) : expandedIds.add(id); renderAllMounts(); return; }
    const noteBtn = e.target.closest('[data-lc-note-toggle]');
    if (noteBtn) { const id = noteBtn.dataset.lcNoteToggle; noteOpenIds.has(id) ? noteOpenIds.delete(id) : noteOpenIds.add(id); renderAllMounts(); return; }
    const resetBtn = e.target.closest('[data-lc-reset]');
    if (resetBtn) { await mutate({ action: 'reset-override', id: resetBtn.dataset.lcReset }, 'Reset to file status'); return; }
    const delBtn = e.target.closest('[data-lc-delete]');
    if (delBtn) { await mutate({ action: 'delete', id: delBtn.dataset.lcDelete }, 'Removed item'); }
  });

  document.addEventListener('submit', async (e) => {
    if (!isInsideMount(e.target)) return;
    const addForm = e.target.closest('[data-lc-add-form]');
    if (addForm) {
      e.preventDefault();
      const fd = new FormData(addForm);
      const title = String(fd.get('title') || '').trim();
      if (!title) return;
      const ok = await mutate({ action: 'add', title, owner: String(fd.get('owner') || 'owner'), summary: String(fd.get('summary') || '').trim() }, 'Added to Checklist');
      if (ok) { composerOpen = false; renderAllMounts(); }
      return;
    }
    const noteForm = e.target.closest('[data-lc-note-form]');
    if (noteForm) {
      e.preventDefault();
      const id = noteForm.dataset.lcNoteForm;
      const note = String(new FormData(noteForm).get('note') || '').trim();
      const ok = await mutate({ action: 'note', id, note }, note ? 'Note saved' : 'Note cleared');
      if (ok) { noteOpenIds.delete(id); renderAllMounts(); }
    }
  });

  return { refresh, render: renderEmbedded, openPopup, getSummary };
}

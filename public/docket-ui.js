function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const STATUS_META = {
  open: { label: 'Open', cls: 'tag-waiting' },
  waiting: { label: 'Waiting', cls: 'tag-held' },
  running: { label: 'Running', cls: 'tag-live' },
  approved: { label: 'Approved', cls: 'tag-call' },
  later: { label: 'Later', cls: 'tag-source' },
  'pending-sync': { label: 'Sent to Claude', cls: 'tag-live' },
  done: { label: 'Done', cls: 'tag-source' },
};

export function createDocketController({ toast, renderSimpleMarkdown, openReaderModal, getOwnerName, onUpdated }) {
  let data = null;
  let activeSection = 'docket';
  let ownerFilter = 'all';
  let showDone = false;
  let search = '';
  let composerOpen = false;
  const itemStore = new Map();

  function ownerMeta(key) {
    const ownerLabel = typeof getOwnerName === 'function' ? getOwnerName() : 'Operator';
    const map = {
      claude: { label: 'Claude', badgeClass: 'dept-claude', borderClass: 'feed-dept-border-claude' },
      codex: { label: 'Codex', badgeClass: 'dept-codex', borderClass: 'feed-dept-border-codex' },
      antigravity: { label: 'Antigravity', badgeClass: 'dept-antigravity', borderClass: 'feed-dept-border-antigravity' },
      owner: { label: ownerLabel, badgeClass: 'tag-call', borderClass: 'docket-border-owner' },
    };
    return map[key] || map.claude;
  }

  function getSummary() { return data?.counts || null; }

  async function refresh({ force = false, silent = true } = {}) {
    try {
      const res = await fetch(force ? '/api/docket?refresh=1' : '/api/docket');
      if (!res.ok) return data;
      data = await res.json();
      if (typeof onUpdated === 'function') onUpdated(data);
      render();
      if (!silent) toast('Docket synced');
    } catch {
      if (!silent) toast('Failed to sync Docket');
    }
    return data;
  }

  function filterItems() {
    const q = search.trim().toLowerCase();
    return (data?.items || []).filter((it) => {
      if (!showDone && it.done) return false;
      if (activeSection === 'docket' && it.section !== 'docket') return false;
      if (activeSection === 'waiting' && it.section !== 'waiting') return false;
      if (activeSection === 'active' && it.section !== 'running' && it.section !== 'approved') return false;
      if (activeSection === 'later' && it.section !== 'later') return false;
      if (ownerFilter !== 'all' && it.owner !== ownerFilter) return false;
      if (q) {
        const hay = `${it.id} ${it.title} ${it.body} ${it.bucket} ${it.meta} ${it.owner}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }

  function renderItemCard(it) {
    const key = `${it.source}:${it.id}:${itemStore.size}`;
    itemStore.set(key, it);
    const om = ownerMeta(it.owner);
    const sm = STATUS_META[it.status] || STATUS_META.open;
    const bodyText = it.body || '';
    const isLong = bodyText.length > 340;
    const preview = isLong ? `${bodyText.slice(0, 340).trim()}...` : bodyText;

    return `<article class="card docket-card ${om.borderClass} ${it.done ? 'seen' : ''}">
      <div class="live-msg-head">
        <div class="feed-meta-row">
          <span class="tag tag-source">${esc(it.id)}</span>
          <span class="feed-dept-badge ${om.badgeClass}">${esc(om.label)}</span>
          <span class="tag ${sm.cls}">${esc(sm.label)}</span>
          ${activeSection !== 'docket' && it.bucket ? `<span class="muted" style="font-size:0.74rem;">${esc(it.bucket)}</span>` : ''}
        </div>
        <button type="button" class="btn btn-ghost btn-xs" data-dk-open="${esc(key)}">${isLong ? 'Read full' : 'Expand'}</button>
      </div>
      <div class="docket-card-title">${esc(it.title)}</div>
      ${preview && preview !== it.title ? `<div class="md-view docket-card-body">${renderSimpleMarkdown(preview)}</div>` : ''}
      ${it.meta ? `<div class="muted" style="font-size:0.74rem;">${esc(it.meta)}</div>` : ''}
    </article>`;
  }

  function render() {
    const root = document.querySelector('#docket-root');
    if (!root) return;
    if (!data) {
      root.innerHTML = '<div class="card"><p class="muted">Loading live Docket &amp; Work Queue...</p></div>';
      return;
    }
    itemStore.clear();
    const ownerLabel = typeof getOwnerName === 'function' ? getOwnerName() : 'Operator';
    const c = data.counts || {};
    const byOwner = c.byOwnerOpen || {};

    const kpiHtml = `<div class="kpi-strip" style="margin-top:0;">
      <div class="kpi"><div class="kpi-label">Docket</div><div class="kpi-val" style="color:var(--gold);">${c.docketOpen ?? 0}</div></div>
      <div class="kpi"><div class="kpi-label">Waiting on ${esc(ownerLabel)}</div><div class="kpi-val" style="color:var(--amber);">${c.waitingOpen ?? 0}</div></div>
      <div class="kpi"><div class="kpi-label">Running Now</div><div class="kpi-val" style="color:var(--teal);">${c.runningOpen ?? 0}</div></div>
      <div class="kpi"><div class="kpi-label">Approved Ready</div><div class="kpi-val">${c.approvedOpen ?? 0}</div></div>
      <div class="kpi"><div class="kpi-label">Later Backlog</div><div class="kpi-val">${c.laterOpen ?? 0}</div></div>
      <div class="kpi"><div class="kpi-label">Done</div><div class="kpi-val muted">${c.doneTotal ?? 0}</div></div>
    </div>`;

    const composerHtml = composerOpen
      ? `<form class="card docket-composer" id="dk-add-form">
          <div class="card-head" style="margin-bottom:6px;">
            <div>
              <h4 style="margin:0;">Request Docket Addition</h4>
              <span class="muted" style="font-size:0.76rem;">Routes a structured request to the target agent and tracks it immediately.</span>
            </div>
            <button type="button" class="btn btn-ghost btn-xs" id="dk-close-add">Cancel</button>
          </div>
          <div class="form-row three">
            <input type="text" name="title" placeholder="Docket item title..." required />
            <select name="owner" class="sort-select">
              <option value="claude">Owner: Claude</option>
              <option value="codex">Owner: Codex</option>
              <option value="antigravity">Owner: Antigravity</option>
              <option value="owner">Owner: ${esc(ownerLabel)}</option>
            </select>
            <input type="text" name="bucket" value="This Week" placeholder="Bucket (e.g. This Week)" />
          </div>
          <textarea name="detail" rows="2" placeholder="Details, context, or acceptance notes..." style="margin-top:8px;width:100%;"></textarea>
          <div style="display:flex;justify-content:flex-end;margin-top:8px;">
            <button type="submit" class="btn btn-primary btn-xs">Add to Docket</button>
          </div>
        </form>`
      : '';

    const controlsHtml = `<div class="live-feed-header">
      <div class="feed-filter-bar">
        <div class="filter-group">
          <button type="button" class="chip ${activeSection === 'docket' ? 'active' : ''}" data-dk-sec="docket">Docket (${c.docketOpen ?? 0})</button>
          <button type="button" class="chip ${activeSection === 'waiting' ? 'active' : ''}" data-dk-sec="waiting">Waiting (${c.waitingOpen ?? 0})</button>
          <button type="button" class="chip ${activeSection === 'active' ? 'active' : ''}" data-dk-sec="active">Running &amp; Approved (${(c.runningOpen ?? 0) + (c.approvedOpen ?? 0)})</button>
          <button type="button" class="chip ${activeSection === 'later' ? 'active' : ''}" data-dk-sec="later">Later (${c.laterOpen ?? 0})</button>
          <button type="button" class="chip ${activeSection === 'all' ? 'active' : ''}" data-dk-sec="all">All Open (${c.openTotal ?? 0})</button>
        </div>
        <div class="toolbar-right">
          <input type="search" id="dk-search" value="${esc(search)}" placeholder="Search docket, ID, bucket..." />
          <label class="feed-seen-toggle"><input type="checkbox" id="dk-show-done" ${showDone ? 'checked' : ''} /><span>Show done</span></label>
          <button type="button" class="btn btn-primary btn-xs" id="dk-toggle-add">+ Add to Docket</button>
          <button type="button" class="btn btn-ghost btn-xs" id="dk-sync">Sync</button>
        </div>
      </div>
      <div class="filter-group" style="margin-top:8px;">
        <button type="button" class="chip ${ownerFilter === 'all' ? 'active' : ''}" data-dk-owner="all">All Owners (${c.openTotal ?? 0})</button>
        <button type="button" class="chip chip-claude ${ownerFilter === 'claude' ? 'active' : ''}" data-dk-owner="claude">Claude (${byOwner.claude ?? 0})</button>
        <button type="button" class="chip chip-codex ${ownerFilter === 'codex' ? 'active' : ''}" data-dk-owner="codex">Codex (${byOwner.codex ?? 0})</button>
        <button type="button" class="chip chip-antigravity ${ownerFilter === 'antigravity' ? 'active' : ''}" data-dk-owner="antigravity">Antigravity (${byOwner.antigravity ?? 0})</button>
        <button type="button" class="chip ${ownerFilter === 'owner' ? 'active' : ''}" data-dk-owner="owner">${esc(ownerLabel)} (${byOwner.owner ?? 0})</button>
      </div>
    </div>`;

    const filtered = filterItems();
    let listHtml = '';
    if (!filtered.length) {
      listHtml = '<div class="card"><p class="muted">No docket items match this filter.</p></div>';
    } else if (activeSection === 'docket') {
      const groups = new Map();
      for (const it of filtered) {
        const b = it.bucket || 'General';
        if (!groups.has(b)) groups.set(b, []);
        groups.get(b).push(it);
      }
      listHtml = [...groups.entries()].map(([bucketName, items]) => `<section class="docket-bucket">
        <div class="docket-bucket-head"><h3>${esc(bucketName)}</h3><span class="tag tag-source">${items.length} item${items.length === 1 ? '' : 's'}</span></div>
        <div class="docket-grid">${items.map(renderItemCard).join('')}</div>
      </section>`).join('');
    } else {
      listHtml = `<div class="docket-grid">${filtered.map(renderItemCard).join('')}</div>`;
    }

    const srcNote = `<div class="muted" style="font-size:0.75rem;margin-top:6px;">Read-only mirror of <code>${esc(data.files?.docket || 'DOCKET.md')}</code> and <code>${esc(data.files?.workQueue || 'WORK_QUEUE.md')}</code>.</div>`;
    root.innerHTML = `${kpiHtml}${controlsHtml}${composerHtml}<div class="stack" style="margin-top:12px;">${listHtml}</div>${srcNote}`;
    wireEvents(root);
  }

  function wireEvents(root) {
    root.querySelectorAll('[data-dk-sec]').forEach((b) => b.addEventListener('click', () => { activeSection = b.dataset.dkSec; render(); }));
    root.querySelectorAll('[data-dk-owner]').forEach((b) => b.addEventListener('click', () => { ownerFilter = b.dataset.dkOwner; render(); }));
    root.querySelector('#dk-show-done')?.addEventListener('change', (e) => { showDone = Boolean(e.target.checked); render(); });
    root.querySelector('#dk-search')?.addEventListener('input', (e) => {
      search = e.target.value; render();
      const next = root.querySelector('#dk-search');
      if (next) { next.focus(); next.setSelectionRange(search.length, search.length); }
    });
    root.querySelector('#dk-sync')?.addEventListener('click', () => refresh({ force: true, silent: false }));
    root.querySelector('#dk-toggle-add')?.addEventListener('click', () => { composerOpen = !composerOpen; render(); });
    root.querySelector('#dk-close-add')?.addEventListener('click', () => { composerOpen = false; render(); });
    root.querySelector('#dk-add-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      const res = await fetch('/api/docket-add', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const out = await res.json().catch(() => ({}));
      if (res.ok) { data = out.docket || data; composerOpen = false; render(); toast('Docket item added'); }
      else toast(out.error || 'Failed to add docket item');
    });
    root.querySelectorAll('[data-dk-open]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const it = itemStore.get(btn.dataset.dkOpen);
        if (!it) return;
        const om = ownerMeta(it.owner);
        openReaderModal(it.title, [it.id, `Owner: ${om.label}`, it.bucketFull || it.bucket, it.meta].filter(Boolean).join(' · '), renderSimpleMarkdown(it.body || it.title));
      });
    });
  }

  return { refresh, render, getSummary };
}

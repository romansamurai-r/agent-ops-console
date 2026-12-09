function esc(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function fmtTime(iso, tz = 'UTC') {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  try {
    return d.toLocaleString('en-US', { timeZone: tz, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
  } catch {
    return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
  }
}

function fmtAge(ms) {
  if (!ms) return '';
  const diff = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}

export function createLiveFeedController({
  toast,
  renderSimpleMarkdown,
  openReaderModal,
  getOwnerName,
  getTimezone,
  onOverviewUpdated,
}) {
  let viewMode = 'sessions'; // 'sessions' | 'digest'
  let deptFilter = 'all';
  let windowHours = 24;
  let collapseBatches = true;
  let searchQuery = '';
  let activeSessionId = null;
  let activeBucket = 'key';
  let overview = null;
  let activeDetail = null;
  let loadingDetail = false;
  let sentReplies = {};
  const openReplyKeys = new Set();
  const fullItemStore = new Map();

  function getSummary() {
    if (!overview) return null;
    return {
      totalSessions: overview.totalSessions || 0,
      countsByDept: overview.countsByDept || { antigravity: 0, claude: 0, codex: 0 },
      digestCounts: overview.digestCounts || { needsYou: 0, keyUpdates: 0 },
      newestSession: (overview.sessions || []).slice().sort((a, b) => (b.mtimeMs || 0) - (a.mtimeMs || 0))[0] || null,
    };
  }

  async function refreshOverview({ force = false, silent = false } = {}) {
    try {
      const qs = new URLSearchParams({ window: String(windowHours), dept: deptFilter, refresh: force ? '1' : '0' });
      const [res, repRes] = await Promise.all([
        fetch(`/api/live-sessions?${qs}`),
        fetch('/api/live-session-replies').catch(() => null),
      ]);
      if (!res.ok) return overview;
      overview = await res.json();
      if (repRes && repRes.ok) {
        const repData = await repRes.json();
        sentReplies = repData.replies || {};
      }
      if (typeof onOverviewUpdated === 'function') onOverviewUpdated(overview);
      const visible = getFilteredSessions();
      if (!activeSessionId || !visible.some((s) => s.id === activeSessionId)) {
        activeSessionId = visible[0]?.id || null;
      }
      if (viewMode === 'sessions' && activeSessionId) await loadSessionDetail(activeSessionId, { silent: true });
      else render();
      if (!silent) toast('Live sessions synced');
    } catch {
      if (!silent) toast('Failed to sync live sessions');
    }
    return overview;
  }

  async function loadSessionDetail(sessionId, { silent = false } = {}) {
    if (!sessionId) { activeDetail = null; render(); return; }
    loadingDetail = !silent;
    if (loadingDetail) render();
    try {
      const qs = new URLSearchParams({ id: sessionId, bucket: activeBucket, collapse: collapseBatches ? '1' : '0', limit: '160' });
      const res = await fetch(`/api/live-session?${qs}`);
      if (res.ok) activeDetail = await res.json();
    } catch { /* keep previous */ }
    finally { loadingDetail = false; render(); }
  }

  function getFilteredSessions() {
    const q = searchQuery.trim().toLowerCase();
    return (overview?.sessions || []).filter((s) => {
      if (deptFilter !== 'all' && s.dept !== deptFilter) return false;
      if (q && !`${s.title} ${s.subtitle} ${s.deptLabel} ${s.latestHeadline}`.toLowerCase().includes(q)) return false;
      return true;
    });
  }

  function registerItem(item) {
    const key = `${item.sessionId || 's'}:${item.id || Math.random().toString(36).slice(2)}`;
    fullItemStore.set(key, item);
    return key;
  }

  function getItemReplyKey(item) {
    return `${item.sessionId || activeDetail?.id || 's'}:${item.id || 'msg'}`;
  }

  async function sendSessionReply(item, replyText) {
    const text = String(replyText || '').trim();
    if (!text) return null;
    const dept = item.dept || activeDetail?.dept || 'claude';
    const sessionId = item.sessionId || activeDetail?.id || '';
    const sessionTitle = item.sessionTitle || activeDetail?.title || 'Session';
    const res = await fetch('/api/live-session-reply', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        dept, sessionId, sessionTitle,
        messageId: item.id || 'msg',
        messageHeadline: item.headline || 'Session update',
        text,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) { toast(data.error || 'Failed to send reply'); return null; }
    sentReplies = data.replies || sentReplies;
    toast(`Sent reply to ${item.deptLabel || dept}`);
    return data.record;
  }

  function renderEventCard(item, { showSessionTag = false } = {}) {
    const tz = typeof getTimezone === 'function' ? getTimezone() : 'UTC';
    const ownerLabel = typeof getOwnerName === 'function' ? getOwnerName() : 'Operator';
    const key = registerItem(item);
    const replyKey = getItemReplyKey(item);
    const canReply = item.role !== 'command';
    const isReplyOpen = openReplyKeys.has(replyKey);
    const existingReplies = sentReplies[replyKey] || [];
    const isLong = (item.text || '').length > 560;
    const previewMd = isLong ? `${item.text.slice(0, 560).trim()}...` : item.text;
    const roleLabel = item.role === 'user' ? ownerLabel : (item.role === 'command' ? 'Step' : (item.deptLabel || 'Assistant'));
    const roleClass = item.role === 'user' ? 'tag-call' : (item.role === 'command' ? 'tag-source' : `dept-${esc(item.dept || 'claude')}`);

    const repliesHtml = existingReplies.length
      ? `<div class="lf-sent-replies">${existingReplies.map((r) => `<div class="lf-sent-item">
          <div class="feed-meta-row" style="margin-bottom:3px;"><span class="tag tag-live">Replied</span><span class="muted" style="font-size:0.72rem;">${esc(r.stamp || '')} · <code>${esc(r.file || '')}</code></span></div>
          <div class="lf-sent-text">${esc(r.text)}</div>
        </div>`).join('')}</div>`
      : '';

    const inlineReplyForm = canReply && isReplyOpen
      ? `<form class="lf-reply-box" data-lf-reply-form="${esc(key)}">
          <div class="lf-reply-row">
            <input type="text" name="reply" placeholder="Direct reply to ${esc(item.deptLabel || 'agent')} (${esc(item.sessionTitle || activeDetail?.title || 'session')})..." autocomplete="off" required />
            <button type="submit" class="btn btn-primary btn-xs">Send</button>
          </div>
        </form>`
      : '';

    return `<article class="card live-msg-card feed-dept-border-${esc(item.dept || 'claude')} ${item.bucket === 'needs-you' ? 'needs-you' : ''}">
      <div class="live-msg-head">
        <div class="feed-meta-row">
          <span class="feed-dept-badge ${roleClass}">${esc(roleLabel)}</span>
          ${showSessionTag && item.sessionTitle ? `<span class="tag tag-source">${esc(item.sessionTitle)}</span>` : ''}
          ${item.bucket === 'needs-you' ? '<span class="tag tag-held">Needs you</span>' : ''}
          ${item.toolsSummary ? `<span class="live-tools-pill">${esc(item.toolsSummary)}</span>` : ''}
          ${existingReplies.length ? `<span class="tag tag-live">Replied (${existingReplies.length})</span>` : ''}
        </div>
        <div class="feed-meta-row">
          <span class="muted" style="font-size:0.74rem;">${esc(fmtTime(item.ts, tz))}</span>
          ${canReply ? `<button type="button" class="btn btn-secondary btn-xs" data-lf-reply-toggle="${esc(replyKey)}">${isReplyOpen ? 'Close' : 'Reply'}</button>` : ''}
          ${isLong ? `<button type="button" class="btn btn-ghost btn-xs" data-lf-open="${esc(key)}">Read full</button>` : ''}
        </div>
      </div>
      <div class="md-view live-msg-body">${item.role === 'command' ? `<code>${esc(previewMd)}</code>` : renderSimpleMarkdown(previewMd)}</div>
      ${repliesHtml}
      ${inlineReplyForm}
    </article>`;
  }

  function renderEntryList(entries, opts = {}) {
    if (!entries || !entries.length) return '<div class="card"><p class="muted">No messages in this view.</p></div>';
    return entries.map((entry) => {
      if (entry.isRollup) {
        return `<details class="card live-rollup">
          <summary class="live-rollup-head"><strong>${esc(entry.headline)}</strong><span class="tag tag-source">${entry.items.length} updates</span></summary>
          <div class="stack" style="margin-top:8px;">${entry.items.map((it) => renderEventCard(it, opts)).join('')}</div>
        </details>`;
      }
      return renderEventCard(entry.item || entry, opts);
    }).join('');
  }

  function render() {
    const shell = document.querySelector('#live-feed-shell');
    if (!shell) return;
    fullItemStore.clear();

    const cbd = overview?.countsByDept || { antigravity: 0, claude: 0, codex: 0 };
    const dc = overview?.digestCounts || { needsYou: 0, keyUpdates: 0 };
    const sessions = getFilteredSessions();

    const headerHtml = `<div class="live-feed-header">
      <div class="feed-filter-bar">
        <div class="filter-group">
          <button type="button" class="chip ${viewMode === 'sessions' ? 'active' : ''}" data-lf-mode="sessions">Sessions (${overview?.totalSessions || 0})</button>
          <button type="button" class="chip ${viewMode === 'digest' ? 'active' : ''}" data-lf-mode="digest">24h Digest (${dc.needsYou} needs you · ${dc.keyUpdates} key)</button>
        </div>
        <div class="toolbar-right">
          <input type="search" id="lf-search" value="${esc(searchQuery)}" placeholder="Search sessions..." />
          <button type="button" class="btn btn-ghost btn-xs" id="lf-sync">Sync</button>
        </div>
      </div>
      <div class="filter-group" style="margin-top:8px;">
        <button type="button" class="chip ${deptFilter === 'all' ? 'active' : ''}" data-lf-dept="all">All</button>
        <button type="button" class="chip chip-claude ${deptFilter === 'claude' ? 'active' : ''}" data-lf-dept="claude">Claude (${cbd.claude})</button>
        <button type="button" class="chip chip-codex ${deptFilter === 'codex' ? 'active' : ''}" data-lf-dept="codex">Codex (${cbd.codex})</button>
        <button type="button" class="chip chip-antigravity ${deptFilter === 'antigravity' ? 'active' : ''}" data-lf-dept="antigravity">Antigravity (${cbd.antigravity})</button>
      </div>
    </div>`;

    let bodyHtml = '';
    if (viewMode === 'digest') {
      const needs = overview?.digest?.needsYou || [];
      const keys = overview?.digest?.keyUpdates || [];
      bodyHtml = `<div class="stack" style="margin-top:12px;">
        <h3 style="margin:4px 0;color:var(--amber);">Needs You (${needs.length})</h3>
        ${needs.length ? renderEntryList(needs.map((item) => ({ isRollup: false, item })), { showSessionTag: true }) : '<div class="card"><p class="muted">Nothing waiting on you across active sessions.</p></div>'}
        <h3 style="margin:8px 0 4px;color:var(--gold);">Key Updates (${keys.length})</h3>
        ${renderEntryList(keys, { showSessionTag: true })}
      </div>`;
    } else {
      const listHtml = sessions.length
        ? sessions.map((s) => `<button type="button" class="doc-item live-sess-item ${s.id === activeSessionId ? 'active' : ''}" data-lf-sess="${esc(s.id)}">
            <div class="feed-meta-row" style="justify-content:space-between;width:100%;">
              <span class="feed-dept-badge dept-${esc(s.dept)}">${esc(s.deptLabel)}</span>
              <span class="muted" style="font-size:0.72rem;">${esc(fmtAge(s.mtimeMs))}</span>
            </div>
            <div style="font-weight:600;margin-top:4px;text-align:left;">${esc(s.title)}</div>
            <div class="muted" style="font-size:0.75rem;text-align:left;">${esc(s.latestHeadline).slice(0, 90)}</div>
          </button>`).join('')
        : '<div class="muted" style="padding:10px;">No recent local agent sessions found.</div>';

      const detailHtml = !activeDetail
        ? `<div class="card"><p class="muted">${loadingDetail ? 'Loading session...' : 'Select a session on the left to inspect its bounded-tail log.'}</p></div>`
        : `<div class="card">
            <div class="card-head" style="margin-bottom:8px;">
              <div>
                <h3 style="margin:0;">${esc(activeDetail.title)}</h3>
                <div class="muted" style="font-size:0.78rem;">${esc(activeDetail.deptLabel)} · ${esc(activeDetail.subtitle)} · ${activeDetail.fileSizeKB} KB</div>
              </div>
              <div class="filter-group">
                <button type="button" class="chip ${activeBucket === 'key' ? 'active' : ''}" data-lf-bucket="key">Key (${activeDetail.counts.key + activeDetail.counts.needsYou})</button>
                <button type="button" class="chip ${activeBucket === 'needs-you' ? 'active' : ''}" data-lf-bucket="needs-you">Needs You (${activeDetail.counts.needsYou})</button>
                <button type="button" class="chip ${activeBucket === 'routine' ? 'active' : ''}" data-lf-bucket="routine">Routine (${activeDetail.counts.routine})</button>
                <button type="button" class="chip ${activeBucket === 'commands' ? 'active' : ''}" data-lf-bucket="commands">All (${activeDetail.counts.total})</button>
              </div>
            </div>
            <div class="stack">${renderEntryList(activeDetail.items)}</div>
          </div>`;

      bodyHtml = `<div class="comm-layout" style="margin-top:12px;">
        <aside class="comm-sidebar"><div class="doc-list">${listHtml}</div></aside>
        <div style="min-width:0;">${detailHtml}</div>
      </div>`;
    }

    shell.innerHTML = `${headerHtml}${bodyHtml}`;
    wireEvents(shell);
  }

  function wireEvents(shell) {
    shell.querySelectorAll('[data-lf-mode]').forEach((b) => b.addEventListener('click', () => { viewMode = b.dataset.lfMode; render(); }));
    shell.querySelectorAll('[data-lf-dept]').forEach((b) => b.addEventListener('click', () => { deptFilter = b.dataset.lfDept; refreshOverview({ silent: true }); }));
    shell.querySelectorAll('[data-lf-sess]').forEach((b) => b.addEventListener('click', () => { activeSessionId = b.dataset.lfSess; loadSessionDetail(activeSessionId); }));
    shell.querySelectorAll('[data-lf-bucket]').forEach((b) => b.addEventListener('click', () => { activeBucket = b.dataset.lfBucket; loadSessionDetail(activeSessionId); }));
    shell.querySelector('#lf-sync')?.addEventListener('click', () => refreshOverview({ force: true, silent: false }));
    shell.querySelector('#lf-search')?.addEventListener('input', (e) => {
      searchQuery = e.target.value; render();
      const next = shell.querySelector('#lf-search');
      if (next) { next.focus(); next.setSelectionRange(searchQuery.length, searchQuery.length); }
    });
    shell.querySelectorAll('[data-lf-open]').forEach((b) => b.addEventListener('click', () => {
      const it = fullItemStore.get(b.dataset.lfOpen);
      if (it) openReaderModal(it.headline || 'Message', `${it.deptLabel || ''} · ${it.sessionTitle || ''}`, renderSimpleMarkdown(it.text || ''));
    }));
    shell.querySelectorAll('[data-lf-reply-toggle]').forEach((b) => b.addEventListener('click', () => {
      const rk = b.dataset.lfReplyToggle;
      openReplyKeys.has(rk) ? openReplyKeys.delete(rk) : openReplyKeys.add(rk);
      render();
    }));
    shell.querySelectorAll('[data-lf-reply-form]').forEach((form) => form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const it = fullItemStore.get(form.dataset.lfReplyForm);
      const val = form.querySelector('input[name="reply"]')?.value;
      if (it && val) {
        const rec = await sendSessionReply(it, val);
        if (rec) { openReplyKeys.delete(getItemReplyKey(it)); render(); }
      }
    }));
  }

  return { refreshOverview, render, getSummary };
}

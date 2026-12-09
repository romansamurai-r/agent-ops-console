import { sortCallItems } from './call-sort.js';
import { formatCallFieldHtml } from './call-format.js';
import { createLiveFeedController } from './live-feed-ui.js';
import { createDocketController } from './docket-ui.js';
import { createLaunchChecklistController } from './launch-checklist-ui.js';
import {
  SYSDATA_CARDS,
  loadSysdataOrder,
  loadHiddenSysdataCards,
  saveHiddenSysdataCards,
  resetSysdataOrder,
  hasCustomSysdataOrder,
  getSysdataColumnCount,
  renderStackedSysdataHtml,
  initSysdataDragController,
} from './sysdata-layout.js';
import {
  resolveDashboardSections,
  resetDashboardLayout,
  hasCustomDashboardLayout,
  initDashboardDragController,
} from './dashboard-layout.js';
import { initPrivacyMode } from './privacy-mode.js';
import { initThemeSettings } from './theme-manager.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

let appConfig = {
  demoMode: false,
  console: { name: 'Agent Ops Console', shortName: 'Ops Console', brandMark: 'AO', ownerName: 'Operator', timezone: 'UTC' },
  privacyMode: {},
};
let state = null;
let sysData = null;
let llmComm = null;
let pulse = null;
let activeTab = 'dashboard';
let callFilter = 'unseen';
let callSort = localStorage.getItem('aoc.callsSort') || 'newest';
let commCategory = 'discussions';
let activeCommThreadId = null;
let sysdataOrder = loadSysdataOrder();
let sysdataHidden = loadHiddenSysdataCards();
let sysdataCustomizeMode = false;
let lastSysdataColCount = getSysdataColumnCount();
let activeDashLayoutIds = null;

function esc(str) {
  return String(str ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function fmtNum(n) {
  const v = Number(n);
  return Number.isFinite(v) ? v.toLocaleString('en-US') : '-';
}
function formatAgeBrief(ms) {
  if (!ms || !Number.isFinite(ms)) return 'now';
  const diff = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diff < 60) return `${diff}s ago`;
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return `${Math.floor(diff / 86400)}d ago`;
}
function fmtLocalTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return String(iso);
  const tz = appConfig.console?.timezone || 'UTC';
  try {
    return d.toLocaleString('en-US', { timeZone: tz, month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
  } catch {
    return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
  }
}

function toast(msg) {
  const el = $('#toast');
  if (!el) return;
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(toast._t);
  toast._t = setTimeout(() => el.classList.add('hidden'), 2600);
}

function inlineMd(s) {
  let out = esc(s);
  out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  out = out.replace(/\*([^*]+)\*/g, '<em>$1</em>');
  return out;
}

function renderSimpleMarkdown(md) {
  const lines = String(md || '').split(/\r?\n/);
  const out = [];
  let inList = false;
  let inTable = false;

  const closeList = () => { if (inList) { out.push('</ul>'); inList = false; } };
  const closeTable = () => { if (inTable) { out.push('</tbody></table></div>'); inTable = false; } };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const t = line.trim();
    if (!t) { closeList(); closeTable(); continue; }

    if (t.startsWith('|') && t.endsWith('|')) {
      closeList();
      const cells = t.slice(1, -1).split('|').map((c) => c.trim());
      if (!inTable) {
        const next = (lines[i + 1] || '').trim();
        if (next.startsWith('|') && /^[\s|:-]+$/.test(next)) {
          out.push(`<div class="md-table-wrap"><table class="md-table"><thead><tr>${cells.map((c) => `<th>${inlineMd(c)}</th>`).join('')}</tr></thead><tbody>`);
          inTable = true;
          i++;
          continue;
        }
      } else {
        out.push(`<tr>${cells.map((c) => `<td>${inlineMd(c)}</td>`).join('')}</tr>`);
        continue;
      }
    } else {
      closeTable();
    }

    const hm = t.match(/^(#{1,4})\s+(.+)$/);
    if (hm) { closeList(); const lvl = Math.min(4, hm[1].length + 1); out.push(`<h${lvl}>${inlineMd(hm[2])}</h${lvl}>`); continue; }
    if (/^[-*•]\s+/.test(t)) {
      if (!inList) { out.push('<ul>'); inList = true; }
      out.push(`<li>${inlineMd(t.replace(/^[-*•]\s+/, ''))}</li>`);
      continue;
    }
    closeList();
    out.push(`<p>${inlineMd(t)}</p>`);
  }
  closeList();
  closeTable();
  return out.join('');
}

function openReaderModal(title, subtitle, bodyHtml, footerHtml = '') {
  $('#reader-title').textContent = title || 'Details';
  $('#reader-sub').textContent = subtitle || '';
  $('#reader-body').innerHTML = bodyHtml || '';
  const foot = $('#reader-footer');
  if (footerHtml) { foot.innerHTML = footerHtml; foot.classList.remove('hidden'); }
  else { foot.innerHTML = ''; foot.classList.add('hidden'); }
  $('#reader-modal').classList.remove('hidden');
}
function closeReaderModal() { $('#reader-modal')?.classList.add('hidden'); }

const privacyCtrl = initPrivacyMode({ toast });

const liveFeed = createLiveFeedController({
  toast,
  renderSimpleMarkdown,
  openReaderModal,
  getOwnerName: () => appConfig.console?.ownerName || 'Operator',
  getTimezone: () => appConfig.console?.timezone || 'UTC',
  onOverviewUpdated: () => renderDashboard(),
});

const docketCtrl = createDocketController({
  toast,
  renderSimpleMarkdown,
  openReaderModal,
  getOwnerName: () => appConfig.console?.ownerName || 'Operator',
  onUpdated: () => { renderDashboard(); renderSystemData(); },
});

const launchChecklistCtrl = createLaunchChecklistController({
  toast,
  renderSimpleMarkdown,
  openReaderModal,
  closeReaderModal,
  openLaunchTab: () => openTab('launch'),
  getOwnerName: () => appConfig.console?.ownerName || 'Operator',
  onUpdated: () => { renderDashboard(); renderSystemData(); },
});

const TAB_META = {
  dashboard: { title: 'Dashboard', sub: '' },
  calls: { title: 'Calls & Holds', sub: 'A/B/C decision cards & operator sign-offs' },
  docket: { title: 'Live Docket', sub: 'Read-only mirror of Docket & Work Queue' },
  feed: { title: 'Live Studio Feed', sub: 'Bounded-tail .jsonl session reader + Direct Reply' },
  comm: { title: 'LLM Comm', sub: 'Multi-agent group discussions & channels' },
  inboxes: { title: 'Agent Inboxes', sub: 'Send tasks and ideas directly to each agent' },
  launch: { title: 'Launch & Pulse', sub: 'Interactive Markdown Launch Readiness Checklist' },
  handoff: { title: 'Handoffs & Reviews', sub: 'Date-indexed summaries per agent' },
  docs: { title: 'Docs Viewer', sub: 'Read-only Markdown documentation browser' },
};

function openTab(tabId) {
  activeTab = tabId || 'dashboard';
  $$('.panel').forEach((p) => p.classList.toggle('active', p.id === `panel-${activeTab}`));
  const topbar = $('#tool-topbar');
  if (activeTab === 'dashboard') {
    topbar?.classList.add('hidden');
  } else {
    topbar?.classList.remove('hidden');
    const m = TAB_META[activeTab] || { title: activeTab, sub: '' };
    $('#active-tool-title').textContent = m.title;
    $('#active-tool-sub').textContent = m.sub;
  }
  if (activeTab === 'feed') liveFeed.refreshOverview({ silent: true });
  if (activeTab === 'docket') docketCtrl.refresh({ silent: true });
  if (activeTab === 'launch') launchChecklistCtrl.refresh({ silent: true });
  if (activeTab === 'comm') renderComm();
  if (activeTab === 'docs') renderDocsList();
}

function restoreCollapsibleState(elId, storageKey) {
  const el = $(elId);
  if (!el) return;
  const saved = localStorage.getItem(storageKey);
  if (saved === 'open') el.open = true;
  else if (saved === 'closed') el.open = false;
  el.addEventListener('toggle', () => localStorage.setItem(storageKey, el.open ? 'open' : 'closed'));
}

function renderAlerts() {
  const banner = $('#alerts-banner');
  const items = state?.alerts?.items || [];
  if (!items.length) { banner.classList.add('hidden'); banner.innerHTML = ''; return; }
  banner.classList.remove('hidden');
  banner.innerHTML = items.map((a) => `<div class="alert-row"><strong>${esc(a.dept || 'ALERT')}</strong><span>${esc(a.text)}</span><span class="muted">${esc(a.since || '')}</span></div>`).join('');
}

function renderWatchers() {
  const strip = $('#watcher-strip');
  const watchers = state?.watchers || {};
  const list = Object.values(watchers);
  const aliveCount = list.filter((w) => w.alive).length;
  const pendingTotal = list.reduce((s, w) => s + (w.pending || 0), 0);
  $('#watchers-summary-text').textContent = `Watchers · ${aliveCount}/${list.length} online`;
  $('#watchers-summary-meta').textContent = pendingTotal > 0 ? `${pendingTotal} pending` : 'All clear';

  strip.innerHTML = list.map((w) => {
    const cls = w.alert ? 'watcher-alert' : (w.stalled ? 'watcher-warn' : (w.alive ? 'watcher-ok' : ''));
    const statusTxt = w.alive ? `Online (${w.beatAgeMin ?? 0}m beat)` : 'Offline';
    return `<div class="watcher-card ${cls}">
      <div class="watcher-head">
        <strong>${esc(w.dept)}</strong>
        <span class="tag ${w.alive ? 'tag-live' : 'tag-held'}">${esc(statusTxt)}</span>
      </div>
      <div class="muted" style="font-size:0.76rem;">
        Pending: <strong>${w.pending || 0}</strong> · Owed: <strong>${w.owedCount || 0}</strong>${w.lastHandled?.rel ? ` · Last: <code>${esc(w.lastHandled.rel.split('/').pop())}</code>` : ''}
      </div>
    </div>`;
  }).join('');
}

function renderSystemData() {
  const root = $('#sysdata-root');
  if (!root || !sysData) return;

  const b = sysData.backups || {};
  const ssd = b.ssd || {};
  const ic = b.icloud || {};
  const g = sysData.git || {};
  const h = sysData.heavy || {};
  const rs = g.remoteSync || {};
  const tr = sysData.translations || { totalTargetLines: 0, languages: [] };
  const drives = sysData.drives || [];
  const builds = sysData.builds || {};
  const rt = sysData.runtime || {};
  const lu = sysData.llmUsage || {};
  const lcSum = launchChecklistCtrl.getSummary();

  const fmtStamp = (iso) => (iso ? fmtLocalTime(iso) : 'none');
  const fmtReset = (iso, fallbackIn = '') => {
    if (iso) {
      const ms = Date.parse(iso);
      if (Number.isFinite(ms)) {
        const diffMs = ms - Date.now();
        const ts = fmtLocalTime(iso);
        if (diffMs <= 0) return `reset ${ts}`;
        const totalMin = Math.round(diffMs / 60000);
        const d = Math.floor(totalMin / 1440), hr = Math.floor((totalMin % 1440) / 60), m = totalMin % 60;
        const rel = d > 0 ? `${d}d ${hr}h` : (hr > 0 ? `${hr}h ${m}m` : `${m}m`);
        return `resets in ${rel} (${ts})`;
      }
    }
    return fallbackIn ? `resets in ${fallbackIn}` : '';
  };

  $('#data-summary-meta').textContent = [
    ssd.latestDate ? `Backup ${ssd.latestDate}` : 'No backup',
    g.headHash ? `git ${g.headHash}` : '',
    drives[0] ? `${drives[0].freeGB} GB free` : '',
  ].filter(Boolean).join(' · ');

  // 1. Backups
  const backupsCard = `<article class="card sysdata-card clickable" data-card-id="backups" data-sysdata-popup="backups" role="button" tabindex="0">
    <div class="card-head" style="margin-bottom:6px;">
      <h4 style="margin:0;">Backups Tracker <span class="sysdata-pop-cue">↗</span></h4>
      <span class="tag ${ssd.stale && ic.stale ? 'tag-held' : 'tag-live'}">${ssd.stale && ic.stale ? 'Check Backups' : 'Protected'}</span>
    </div>
    <div class="sysdata-rows">
      <div class="sysdata-row">
        <div><strong>${esc(ssd.driveLabel || 'External SSD')}</strong><div class="muted" style="font-size:0.75rem;">Latest: ${esc(ssd.latestDate || 'none')}${b.lastCommit ? ` · ${esc(b.lastCommit)}` : ''}</div></div>
        <span class="tag ${ssd.stale ? 'tag-held' : 'tag-live'}">${ssd.daysCount || 0}d · ${ssd.totalGB ?? 0} GB</span>
      </div>
      <div class="sysdata-row">
        <div><strong>${esc(ic.label || 'Cloud Backups')}</strong><div class="muted" style="font-size:0.75rem;">Latest: ${esc(ic.latestDate || 'none')}</div></div>
        <span class="tag ${ic.stale ? 'tag-held' : 'tag-live'}">${ic.daysCount || 0}d · ${ic.totalGB ?? 0} GB</span>
      </div>
      <div class="muted" style="font-size:0.74rem;padding-top:4px;">Schedule: ${esc(b.scheduledDaily || 'Manual')}</div>
    </div>
  </article>`;

  // 2. Repo, Git & Files
  const repoCard = `<article class="card sysdata-card" data-card-id="repo">
    <div class="card-head" style="margin-bottom:6px;"><h4 style="margin:0;">Repo, Git &amp; Files</h4><span class="tag tag-source">${esc(g.branch || 'main')}</span></div>
    <div class="sysdata-stat-grid">
      <div class="sysdata-mini"><span class="muted">Repo Size</span><strong>${esc(h.repoSizeLabel || '-')}</strong></div>
      <div class="sysdata-mini"><span class="muted">Source Dir</span><strong>${esc(h.srcSizeLabel || '-')}</strong></div>
      <div class="sysdata-mini"><span class="muted">.git History</span><strong>${esc(h.gitSizeLabel || '-')}</strong></div>
      <div class="sysdata-mini"><span class="muted">Tracked Files</span><strong>${fmtNum(g.trackedFiles)}</strong></div>
      <div class="sysdata-mini"><span class="muted">Source Files</span><strong>${h.srcFileCount != null ? fmtNum(h.srcFileCount) : '-'}</strong></div>
      <div class="sysdata-mini"><span class="muted">Total Files</span><strong>${h.repoFileCount != null ? fmtNum(h.repoFileCount) : '-'}</strong></div>
    </div>
    <div class="muted" style="font-size:0.75rem;margin-top:6px;">Worktrees: <strong>${g.worktreeCount ?? 0}</strong> · Branches: <strong>${g.branchCount ?? 0}</strong>${g.dirtyFiles ? ` · ${g.dirtyFiles} modified` : ' · clean tree'}</div>
  </article>`;

  // 3. GitHub & Builds
  const renderBuildRow = (label, bObj) => {
    if (!bObj || !bObj.configured) return `<div class="sysdata-row"><div><strong>${esc(label)}</strong><div class="muted" style="font-size:0.75rem;">Not configured</div></div><span class="tag tag-source">Off</span></div>`;
    return `<div class="sysdata-row"><div><strong>${esc(label)}</strong><div class="muted" style="font-size:0.75rem;">${esc(bObj.mode || 'built')} · ${esc(fmtStamp(bObj.builtAt))}</div></div><span class="tag ${bObj.inSync ? 'tag-live' : 'tag-waiting'}">${bObj.inSync ? 'Up to date' : `${bObj.behindMin}m behind`}</span></div>`;
  };
  const syncCard = `<article class="card sysdata-card clickable" data-card-id="builds" data-sysdata-popup="builds" role="button" tabindex="0">
    <div class="card-head" style="margin-bottom:6px;"><h4 style="margin:0;">GitHub &amp; Builds (v${esc(builds.mainVersion || state?.meta?.version || '?')}) <span class="sysdata-pop-cue">↗</span></h4><span class="tag ${rs.inSync ? 'tag-live' : 'tag-waiting'}">${rs.inSync ? 'In Sync' : `${rs.ahead || 0} ahead`}</span></div>
    <div class="sysdata-rows">
      <div class="sysdata-row"><div><strong>origin/main</strong><div class="muted" style="font-size:0.75rem;">${rs.remoteHash ? `<code>${esc(rs.remoteHash)}</code> · ${esc(rs.remoteDate)}` : 'No remote'}</div></div><span class="tag ${rs.inSync ? 'tag-live' : 'tag-waiting'}">${rs.inSync ? 'Pushed' : 'Pending'}</span></div>
      ${renderBuildRow('iOS Build', builds.ios)}
      ${renderBuildRow('Android Build', builds.android)}
      ${renderBuildRow('Desktop Build', builds.desktop)}
    </div>
  </article>`;

  // 4. Localization Coverage
  const transHtml = (tr.languages || []).length
    ? tr.languages.map((l) => `<div class="sysdata-bar-row">
        <div class="sysdata-bar-head"><span><strong>${esc(l.name)}</strong> <span class="muted">(${esc(l.code)})</span></span><span class="muted">${fmtNum(l.lines)} / ${fmtNum(tr.totalTargetLines)} (${l.pct}%)</span></div>
        <div class="meter-track"><div class="meter-fill ${l.pct >= 100 ? 'meter-ok' : 'meter-gold'}" style="width:${l.pct}%;"></div></div>
      </div>`).join('')
    : '<p class="muted">No locale JSON tables configured.</p>';
  const transCard = `<article class="card sysdata-card clickable" data-card-id="translations" data-sysdata-popup="translations" role="button" tabindex="0">
    <div class="card-head" style="margin-bottom:6px;"><h4 style="margin:0;">Localization Coverage <span class="sysdata-pop-cue">↗</span></h4><span class="tag tag-source">${tr.languages.length} locales</span></div>
    <div class="sysdata-bars">${transHtml}</div>
  </article>`;

  // 5. Launch Readiness
  const launchCard = `<article class="card sysdata-card clickable sysdata-card-launch" data-card-id="launch" data-sysdata-popup="launch" role="button" tabindex="0">
    <div class="card-head" style="margin-bottom:6px;"><h4 style="margin:0;">Launch Readiness <span class="sysdata-pop-cue">Checklist ↗</span></h4><span class="tag ${(lcSum?.pct || 0) >= 100 ? 'tag-live' : 'tag-waiting'}">${lcSum ? `${lcSum.totalDone}/${lcSum.totalItems} (${lcSum.pct}%)` : '...'}</span></div>
    <div class="sysdata-bars">
      ${lcSum ? `<div class="sysdata-bar-row"><div class="sysdata-bar-head"><strong>Checklist Progress</strong><span class="muted">${lcSum.openTotal} open</span></div><div class="meter-track"><div class="meter-fill ${lcSum.pct >= 80 ? 'meter-ok' : 'meter-gold'}" style="width:${lcSum.pct}%;"></div></div></div>` : ''}
    </div>
    <div class="sysdata-stat-grid" style="margin-top:8px;">
      <div class="sysdata-mini"><span class="muted">Open Calls</span><strong>${state?.counts?.unseen ?? 0}</strong></div>
      <div class="sysdata-mini"><span class="muted">Docket Open</span><strong>${docketCtrl.getSummary()?.docketOpen ?? '-'}</strong></div>
      <div class="sysdata-mini"><span class="muted">Inboxes</span><strong>${state?.counts?.openInstructions ?? 0}</strong></div>
    </div>
  </article>`;

  // 6. Velocity
  const vel = g.velocity || {};
  const cs = h.codeStats;
  const sess24 = sysData.activeSessions24h || {};
  const velocityCard = `<article class="card sysdata-card" data-card-id="velocity">
    <div class="card-head" style="margin-bottom:6px;"><h4 style="margin:0;">Velocity &amp; Codebase</h4><span class="tag tag-source">Day ${vel.projectDays || 1}</span></div>
    <div class="sysdata-stat-grid">
      <div class="sysdata-mini"><span class="muted">Commits (24h)</span><strong>${fmtNum(vel.commits24h ?? 0)}</strong></div>
      <div class="sysdata-mini"><span class="muted">Commits (7d)</span><strong>${fmtNum(vel.commits7d ?? 0)}</strong></div>
      <div class="sysdata-mini"><span class="muted">Total Commits</span><strong>${fmtNum(vel.totalCommits ?? 0)}</strong></div>
      <div class="sysdata-mini"><span class="muted">Source LOC</span><strong>${cs ? fmtNum(cs.lines) : '-'}</strong></div>
      <div class="sysdata-mini"><span class="muted">Source Files</span><strong>${cs ? fmtNum(cs.files) : '-'}</strong></div>
      <div class="sysdata-mini"><span class="muted">Sessions 24h</span><strong>${sess24.total ?? 0}</strong></div>
    </div>
  </article>`;

  // 7. Bundle Size Watch
  const bun = h.bundle;
  const bundleCard = `<article class="card sysdata-card clickable" data-card-id="bundle" data-sysdata-popup="bundle" role="button" tabindex="0">
    <div class="card-head" style="margin-bottom:6px;"><h4 style="margin:0;">Bundle Size Watch <span class="sysdata-pop-cue">↗</span></h4><span class="tag ${bun && bun.pctOfLimit >= 85 ? 'tag-held' : 'tag-live'}">${bun?.exists ? `${bun.totalMB} MB` : 'N/A'}</span></div>
    ${bun?.exists ? `<div class="sysdata-bar-row" style="margin-bottom:8px;">
      <div class="sysdata-bar-head"><span>Budget (${bun.limitMB} MB)</span><span class="muted">${bun.totalMB} / ${bun.limitMB} MB (${bun.pctOfLimit}%)</span></div>
      <div class="meter-track"><div class="meter-fill ${bun.pctOfLimit >= 85 ? 'meter-warn' : 'meter-ok'}" style="width:${bun.pctOfLimit}%;"></div></div>
    </div>
    <div class="sysdata-stat-grid">
      <div class="sysdata-mini"><span class="muted">Images</span><strong>${bun.imagesMB} MB</strong></div>
      <div class="sysdata-mini"><span class="muted">Audio/Video</span><strong>${bun.audioVideoMB} MB</strong></div>
      <div class="sysdata-mini"><span class="muted">JS / CSS</span><strong>${bun.jsCssMB} MB</strong></div>
    </div>` : '<p class="muted">Configure <code>paths.distDir</code> to track build output size.</p>'}
  </article>`;

  // 8. Runtime
  const runtimeCard = `<article class="card sysdata-card" data-card-id="runtime">
    <div class="card-head" style="margin-bottom:6px;"><h4 style="margin:0;">Host &amp; Ops Runtime</h4><span class="tag ${rt.tunnelAlive ? 'tag-live' : 'tag-source'}">${rt.tunnelAlive ? 'Tunnel Online' : 'Local Only'}</span></div>
    <div class="sysdata-bar-row" style="margin-bottom:8px;">
      <div class="sysdata-bar-head"><strong>RAM Used</strong><span class="muted">${rt.ramUsedGB ?? '?'} / ${rt.ramTotalGB ?? '?'} GB (${rt.ramUsedPct ?? 0}%)</span></div>
      <div class="meter-track"><div class="meter-fill ${(rt.ramUsedPct || 0) >= 88 ? 'meter-warn' : 'meter-ok'}" style="width:${rt.ramUsedPct ?? 0}%;"></div></div>
    </div>
    <div class="sysdata-stat-grid">
      <div class="sysdata-mini"><span class="muted">Uptime</span><strong>${esc(rt.uptimeStr || '-')}</strong></div>
      <div class="sysdata-mini"><span class="muted">CPU Load</span><strong>${rt.load1 ?? '-'} / ${rt.cpuCores ?? '?'}c</strong></div>
      <div class="sysdata-mini"><span class="muted">Push Devices</span><strong>${sysData.pushSubCount ?? 0}</strong></div>
    </div>
    <div class="muted" style="font-size:0.74rem;margin-top:6px;">Tunnel: ${esc(rt.tunnelDetail || 'Local only')}</div>
  </article>`;

  // 9. Drives
  const drivesCard = `<article class="card sysdata-card" data-card-id="drives">
    <div class="card-head" style="margin-bottom:6px;"><h4 style="margin:0;">Mounted Drives</h4><span class="tag tag-source">${drives.length} mounted</span></div>
    <div class="sysdata-bars">${drives.map((dr) => `<div class="sysdata-bar-row">
      <div class="sysdata-bar-head"><strong>${esc(dr.label)}</strong><span class="${dr.lowWarning ? 'watcher-overdue' : 'muted'}">${dr.freeGB} GB free / ${dr.totalGB} GB (${dr.usedPct}%)</span></div>
      <div class="meter-track"><div class="meter-fill ${dr.lowWarning ? 'meter-warn' : 'meter-ok'}" style="width:${dr.usedPct}%;"></div></div>
    </div>`).join('') || '<p class="muted">No drives reported.</p>'}</div>
  </article>`;

  // 10. Disk Offenders
  const maxOff = (h.offenders || [])[0]?.kb || 1;
  const offendersCard = `<article class="card sysdata-card clickable" data-card-id="offenders" data-sysdata-popup="offenders" role="button" tabindex="0">
    <div class="card-head" style="margin-bottom:6px;"><h4 style="margin:0;">Largest Disk Offenders <span class="sysdata-pop-cue">↗</span></h4><span class="tag tag-source">${h.measuredAt ? `Cached ${formatAgeBrief(Date.parse(h.measuredAt))}` : 'Scanning'}</span></div>
    <div class="sysdata-bars">${(h.offenders || []).slice(0, 6).map((o) => {
      const pct = Math.max(4, Math.round((o.kb / maxOff) * 100));
      return `<div class="sysdata-bar-row"><div class="sysdata-bar-head"><span><strong>${esc(o.label)}</strong></span><span class="muted">${esc(o.sizeLabel)}</span></div><div class="meter-track"><div class="meter-fill meter-gold" style="width:${pct}%;"></div></div></div>`;
    }).join('') || '<p class="muted">Scanning directories...</p>'}</div>
  </article>`;

  // 11. Multi-LLM Usage & Quotas
  const renderClaudeSlot = (acc) => {
    if (!acc) return '';
    const slotTag = acc.signedIn ? '<span class="usage-slot-pill active">SIGNED IN</span>' : '<span class="usage-slot-pill cached">CACHED</span>';
    const resetPill = acc.autoReset ? ' <span class="usage-slot-pill autoreset">AUTO-RESET</span>' : '';
    if (!acc.available || !(acc.windows || []).length) {
      return `<div class="usage-acct-block"><div class="usage-acct-head"><strong class="sender-name-claude">${esc(acc.plan || 'Claude')} · ${esc(acc.label)}</strong><span>${slotTag}</span></div><div class="muted" style="font-size:0.72rem;">Waiting for usage reading in session logs</div></div>`;
    }
    return `<div class="usage-acct-block">
      <div class="usage-acct-head"><span><strong class="sender-name-claude">${esc(acc.plan || 'Claude')} · ${esc(acc.label)}</strong>${acc.email ? ` <span class="muted" style="font-size:0.7rem;">(${esc(acc.email)})</span>` : ''}</span><span>${slotTag}${resetPill}</span></div>
      <div class="sysdata-bars" style="gap:6px;">${acc.windows.map((w) => {
        const pct = Math.min(100, Math.max(0, Number(w.percentUsed || 0)));
        const cls = pct >= 90 ? 'meter-warn' : (pct >= 75 ? 'meter-gold' : 'meter-ok');
        return `<div class="sysdata-bar-row"><div class="sysdata-bar-head"><span class="muted">${esc(w.label)}</span><strong>${pct}%</strong></div><div class="meter-track"><div class="meter-fill ${cls}" style="width:${pct}%;"></div></div><div class="muted" style="font-size:0.7rem;">${esc(fmtReset(w.resetsAt))}</div></div>`;
      }).join('')}</div>
    </div>`;
  };

  const renderSimpleQuota = (deptKey, label, obj) => {
    if (!obj || !obj.available || !(obj.windows || []).length) {
      return `<div class="usage-acct-block"><div class="usage-acct-head"><strong class="sender-name-${deptKey}">${esc(label)}</strong><span class="muted" style="font-size:0.72rem;">No recent quota logged</span></div></div>`;
    }
    return `<div class="usage-acct-block">
      <div class="usage-acct-head"><strong class="sender-name-${deptKey}">${esc(obj.plan || label)}</strong></div>
      <div class="sysdata-bars" style="gap:6px;">${obj.windows.map((w) => {
        const pct = Math.min(100, Math.max(0, Number(w.percentUsed || 0)));
        const cls = pct >= 90 ? 'meter-warn' : (pct >= 75 ? 'meter-gold' : 'meter-ok');
        return `<div class="sysdata-bar-row"><div class="sysdata-bar-head"><span class="muted">${esc(w.label)}</span><strong>${pct}%</strong></div><div class="meter-track"><div class="meter-fill ${cls}" style="width:${pct}%;"></div></div><div class="muted" style="font-size:0.7rem;">${esc(fmtReset(w.resetsAt, w.resetsIn))}</div></div>`;
      }).join('')}</div>
    </div>`;
  };

  const agU = lu.antigravity || {};
  const agBlock = `<div class="usage-acct-block">
    <div class="usage-acct-head"><strong class="sender-name-antigravity">Antigravity</strong>${agU.quotaPctExposed ? '<span class="usage-slot-pill active">CLI LIVE</span>' : '<span class="muted" style="font-size:0.7rem;">Telemetry</span>'}</div>
    ${(agU.windows || []).length ? `<div class="sysdata-bars" style="gap:6px;margin-bottom:4px;">${agU.windows.map((w) => {
      const pct = Math.min(100, Math.max(0, Number(w.percentUsed || 0)));
      return `<div class="sysdata-bar-row"><div class="sysdata-bar-head"><span class="muted">${esc(w.label)}</span><strong>${100 - pct}% left</strong></div><div class="meter-track"><div class="meter-fill ${pct >= 90 ? 'meter-warn' : 'meter-ok'}" style="width:${pct}%;"></div></div><div class="muted" style="font-size:0.7rem;">${esc(fmtReset(w.resetsAt, w.resetsIn))}</div></div>`;
    }).join('')}</div>` : `<div class="muted" style="font-size:0.71rem;">${agU.cliInstalled ? (agU.cliError || 'Syncing agy CLI...') : 'Install agy CLI for live quota %'}</div>`}
    ${agU.available ? `<div class="muted" style="font-size:0.7rem;">24h: ${fmtNum(agU.turns24)} turns · 7d: ${fmtNum(agU.turns7d)} turns</div>` : ''}
  </div>`;

  const claudeAccts = lu.claude?.accounts || {};
  const llmUsageCard = `<article class="card sysdata-card clickable" data-card-id="usage" data-sysdata-popup="usage" role="button" tabindex="0">
    <div class="card-head" style="margin-bottom:6px;"><h4 style="margin:0;">LLM Usage &amp; Quotas <span class="sysdata-pop-cue">↗</span></h4><span class="tag tag-live">Multi-LLM</span></div>
    <div class="sysdata-bars" style="gap:9px;">
      ${claudeAccts.primary ? renderClaudeSlot(claudeAccts.primary) : ''}
      ${claudeAccts.secondary ? renderClaudeSlot(claudeAccts.secondary) : ''}
      ${renderSimpleQuota('codex', 'Codex', lu.codex)}
      ${agBlock}
    </div>
  </article>`;

  const cardsById = {
    usage: llmUsageCard, backups: backupsCard, repo: repoCard, builds: syncCard,
    translations: transCard, launch: launchCard, velocity: velocityCard,
    bundle: bundleCard, runtime: runtimeCard, drives: drivesCard, offenders: offendersCard,
  };
  const wrappedCards = {};
  for (const [id, html] of Object.entries(cardsById)) {
    const meta = SYSDATA_CARDS.find((c) => c.id === id);
    const removeBtn = `<button type="button" class="sysdata-remove-btn" data-sysdata-remove="${esc(id)}" title="Hide ${esc(meta?.label || id)}" aria-label="Hide ${esc(meta?.label || id)}">×</button>`;
    wrappedCards[id] = html.replace(/<\/article>\s*$/, `${removeBtn}</article>`);
  }
  lastSysdataColCount = getSysdataColumnCount();
  root.classList.toggle('sysdata-customizing', sysdataCustomizeMode);
  root.innerHTML = renderStackedSysdataHtml(wrappedCards, sysdataOrder, lastSysdataColCount, sysdataHidden);
  $('#btn-sysdata-reset-layout')?.classList.toggle('hidden', !hasCustomSysdataOrder());
  renderSysdataCustomizeControls();
}

function renderSysdataCustomizeControls() {
  const cogBtn = $('#btn-sysdata-customize');
  const addWrap = $('#sysdata-add-wrap');
  const addMenu = $('#sysdata-add-menu');
  const addBtn = $('#btn-sysdata-add-toggle');
  if (cogBtn) {
    cogBtn.classList.toggle('active', sysdataCustomizeMode);
    cogBtn.setAttribute('aria-pressed', sysdataCustomizeMode ? 'true' : 'false');
    cogBtn.textContent = sysdataCustomizeMode ? 'Done' : '⚙';
  }
  if (!addWrap || !addMenu) return;
  addWrap.classList.toggle('hidden', !sysdataCustomizeMode);
  if (!sysdataCustomizeMode) {
    addMenu.classList.add('hidden');
    addBtn?.setAttribute('aria-expanded', 'false');
    return;
  }
  const hiddenSet = new Set(sysdataHidden);
  const available = SYSDATA_CARDS.filter((c) => hiddenSet.has(c.id));
  if (addBtn) {
    addBtn.textContent = available.length ? `+ Add Card (${available.length})` : '+ Add Card';
  }
  addMenu.innerHTML = available.length
    ? available.map((c) => `<button type="button" class="sysdata-add-option" role="menuitem" data-sysdata-add="${esc(c.id)}">+ ${esc(c.label)}</button>`).join('')
    : '<div class="sysdata-add-empty muted">All cards visible. Ask your AI agent to add new tracking cards!</div>';
}

function openSystemDataPopup(kind) {
  if (kind === 'launch') { launchChecklistCtrl.openPopup(); return; }
  if (!sysData) return;

  if (kind === 'usage') {
    const lu = sysData.llmUsage || {};
    const fmtWin = (w) => `<tr><td><strong>${esc(w.label)}</strong></td><td><span class="tag ${w.percentUsed >= 90 ? 'tag-held' : 'tag-live'}">${w.percentUsed}% used</span></td><td>${esc(w.resetsAt ? fmtLocalTime(w.resetsAt) : (w.resetsIn || '-'))}</td></tr>`;
    const renderAcc = (title, acc) => acc?.windows?.length
      ? `<div class="reader-section"><h4>${esc(title)}</h4><div class="md-table-wrap"><table class="md-table"><thead><tr><th>Window</th><th>Used</th><th>Resets</th></tr></thead><tbody>${acc.windows.map(fmtWin).join('')}</tbody></table></div></div>`
      : `<div class="reader-section"><h4>${esc(title)}</h4><p class="muted">No active windows recorded.</p></div>`;
    const body = `${renderAcc('Claude Primary', lu.claude?.accounts?.primary)}${renderAcc('Claude Secondary', lu.claude?.accounts?.secondary)}${renderAcc('Codex', lu.codex)}${renderAcc('Antigravity', lu.antigravity)}`;
    const footer = `<div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;"><span class="muted" style="font-size:0.76rem;">Auto-resets past reset windows even while signed out</span><div style="display:flex;gap:8px;"><button type="button" class="btn btn-ghost btn-xs" id="btn-usage-swap-claude">Swap Primary / Secondary</button><button type="button" class="btn btn-secondary btn-xs" id="btn-usage-refresh-now">Refresh Usage</button></div></div>`;
    openReaderModal('LLM Usage & Quotas', 'Claude Primary + Secondary, Codex, and Antigravity', body, footer);
    $('#btn-usage-swap-claude')?.addEventListener('click', async () => {
      const r = await fetch('/api/llm-usage-action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'swap-claude' }) });
      if (r.ok) { const d = await r.json(); if (d.systemData) sysData = d.systemData; renderSystemData(); openSystemDataPopup('usage'); toast('Swapped Claude Primary / Secondary'); }
    });
    $('#btn-usage-refresh-now')?.addEventListener('click', async () => {
      const r = await fetch('/api/llm-usage-action', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'refresh-usage' }) });
      if (r.ok) { const d = await r.json(); if (d.systemData) sysData = d.systemData; renderSystemData(); openSystemDataPopup('usage'); toast('Refreshed usage'); }
    });
    return;
  }

  if (kind === 'backups') {
    const b = sysData.backups || {};
    const tbl = (title, days) => `<h4>${esc(title)}</h4>${days?.length ? `<div class="md-table-wrap"><table class="md-table"><thead><tr><th>Date</th><th>Size</th><th>Recorded</th></tr></thead><tbody>${days.map((d) => `<tr><td><strong>${esc(d.date)}</strong></td><td>${d.sizeGB} GB</td><td>${esc(fmtLocalTime(d.mtime))}</td></tr>`).join('')}</tbody></table></div>` : '<p class="muted">No snapshots found.</p>'}`;
    openReaderModal('Backups Tracker', `Schedule: ${b.scheduledDaily || 'Manual'}`, `${tbl(b.ssd?.driveLabel || 'Primary SSD', b.ssd?.days)}${tbl(b.icloud?.label || 'Cloud Backups', b.icloud?.days)}`);
    return;
  }

  if (kind === 'translations') {
    const tr = sysData.translations || { totalTargetLines: 0, languages: [] };
    openReaderModal('Localization Coverage', `${tr.languages.length} locales · ${fmtNum(tr.totalTargetLines)} target keys`, `<div class="md-table-wrap"><table class="md-table"><thead><tr><th>Language</th><th>Code</th><th>Done</th><th>Remaining</th><th>%</th></tr></thead><tbody>${tr.languages.map((l) => `<tr><td><strong>${esc(l.name)}</strong></td><td><code>${esc(l.code)}</code></td><td>${fmtNum(l.lines)}</td><td>${fmtNum(l.remaining)}</td><td><span class="tag ${l.pct >= 100 ? 'tag-live' : 'tag-waiting'}">${l.pct}%</span></td></tr>`).join('')}</tbody></table></div>`);
    return;
  }

  if (kind === 'bundle') {
    const bun = sysData.heavy?.bundle;
    openReaderModal('Bundle Size Watch', bun?.exists ? `${bun.totalMB} / ${bun.limitMB} MB (${bun.pctOfLimit}%)` : 'Not measured', bun?.exists ? `<div class="md-table-wrap"><table class="md-table"><thead><tr><th>Category</th><th>Size</th></tr></thead><tbody><tr><td>Images</td><td>${bun.imagesMB} MB</td></tr><tr><td>Audio / Video</td><td>${bun.audioVideoMB} MB</td></tr><tr><td>JS / CSS</td><td>${bun.jsCssMB} MB</td></tr><tr><td>3D Models</td><td>${bun.models3dMB} MB</td></tr><tr><td>Other</td><td>${bun.otherMB} MB</td></tr></tbody></table></div>` : '<p class="muted">Configure <code>paths.distDir</code> in <code>config.json</code>.</p>');
    return;
  }

  if (kind === 'builds') {
    const rs = sysData.git?.remoteSync || {};
    const b = sysData.builds || {};
    openReaderModal(`GitHub & Builds (v${b.mainVersion || '?'})`, rs.inSync ? 'In sync with origin/main' : `${rs.ahead || 0} ahead`, `<p><strong>Latest remote commit:</strong> <code>${esc(rs.remoteHash || '-')}</code> ${esc(rs.remoteMsg || '')}</p>`);
    return;
  }

  if (kind === 'offenders') {
    const list = sysData.heavy?.offenders || [];
    openReaderModal('Largest Disk Offenders', 'Configured directories measured via du', `<div class="md-table-wrap"><table class="md-table"><thead><tr><th>#</th><th>Folder</th><th>Path</th><th>Size</th></tr></thead><tbody>${list.map((o, i) => `<tr><td>${i + 1}</td><td><strong>${esc(o.label)}</strong></td><td><code>${esc(o.path)}</code></td><td><strong>${esc(o.sizeLabel)}</strong></td></tr>`).join('')}</tbody></table></div>`);
  }
}

function renderDashboard() {
  const root = $('#dashboard-root');
  if (!root || !state) return;
  const { counts } = state;
  const dk = docketCtrl.getSummary();
  const lf = liveFeed.getSummary();
  const lc = launchChecklistCtrl.getSummary();
  const byAgent = pulse?.handoffsByAgent || {};
  const totalHandoffs = (byAgent.claude?.length || 0) + (byAgent.codex?.length || 0) + (byAgent.antigravity?.length || 0);

  const workingTiles = [
    { tab: 'calls', icon: '❓', title: 'Calls & Holds', badge: counts.unseen, badgeTone: counts.unseen > 0 ? 'warn' : 'ok', status: `${counts.waiting} waiting · ${counts.held} held`, sub: 'A/B/C decision cards', dot: counts.unseen > 0 ? 'warn' : 'ok' },
    { tab: 'docket', icon: '📌', title: 'Live Docket', badge: dk?.docketOpen ?? '', badgeTone: (dk?.waitingOpen || 0) > 0 ? 'warn' : 'info', status: dk ? `${dk.docketOpen} docket · ${dk.waitingOpen} waiting` : 'Loading...', sub: 'Docket & Work Queue mirror', dot: 'ok' },
    { tab: 'feed', icon: '📡', title: 'Live Studio Feed', badge: lf?.totalSessions ?? 0, badgeTone: (lf?.digestCounts?.needsYou || 0) > 0 ? 'warn' : 'ok', status: lf?.newestSession ? `${lf.newestSession.deptLabel} · ${formatAgeBrief(lf.newestSession.mtimeMs)}` : 'No sessions yet', sub: 'Claude, Codex & Antigravity .jsonl reader', dot: (lf?.digestCounts?.needsYou || 0) > 0 ? 'warn' : 'ok' },
    { tab: 'comm', icon: '💬', title: 'LLM Comm', badge: llmComm?.categoryCounts?.discussions ?? (llmComm?.threads || []).length, badgeTone: 'neutral', status: `${(llmComm?.threads || []).length} active threads`, sub: 'Group discussions & direct mail', dot: 'ok' },
    { tab: 'inboxes', icon: '📥', title: 'Agent Inboxes', badge: counts.openInstructions, badgeTone: counts.openInstructions > 0 ? 'info' : 'neutral', status: counts.openInstructions > 0 ? `${counts.openInstructions} open instructions` : 'All clear', sub: 'Queue tasks for any agent', dot: 'ok' },
  ];

  const projectTiles = [
    { tab: 'launch', icon: '🚀', title: 'Launch & Pulse', badge: lc ? `${lc.pct}%` : '', badgeTone: 'info', status: lc ? `${lc.totalDone}/${lc.totalItems} complete` : 'Checklist', sub: 'Interactive Markdown Launch Checklist', dot: 'ok' },
    { tab: 'handoff', icon: '📋', title: 'Handoffs & Reviews', badge: totalHandoffs, badgeTone: 'neutral', status: `Claude ${byAgent.claude?.length || 0} · Codex ${byAgent.codex?.length || 0} · AG ${byAgent.antigravity?.length || 0}`, sub: 'Date-indexed agent summaries', dot: 'ok' },
    { tab: 'docs', icon: '📄', title: 'Docs Viewer', badge: state.docs?.markdownDocs?.length || 0, badgeTone: 'neutral', status: `${state.docs?.markdownDocs?.length || 0} Markdown docs`, sub: 'Read-only project documentation', dot: 'ok' },
  ];

  const renderTile = (t, cls) => `<button type="button" class="dash-tile ${cls}" data-open-tab="${esc(t.tab)}">
    <div class="dash-tile-icon">${t.icon}</div>
    <div class="dash-tile-body">
      <div class="dash-tile-top"><span class="dash-tile-title">${esc(t.title)}</span>${t.badge !== '' ? `<span class="dash-badge tone-${esc(t.badgeTone)}">${esc(t.badge)}</span>` : ''}</div>
      <div class="dash-tile-status"><span class="dash-dot dot-${esc(t.dot)}"></span><span>${esc(t.status)}</span></div>
      <div class="dash-tile-sub muted">${esc(t.sub)}</div>
    </div>
  </button>`;

  const { working, project, layoutIds } = resolveDashboardSections(workingTiles, projectTiles);
  activeDashLayoutIds = layoutIds;
  const emptyDrop = '<div class="dash-empty-drop muted">Drop any tile here</div>';

  root.innerHTML = `
    <div class="dash-section" data-dash-section="working">
      <div class="dash-section-head">
        <div class="dash-section-label label-working" style="margin-bottom:0;">WORKING NOW</div>
        <div class="dash-section-tools">
          <span class="muted" style="font-size:0.72rem;">Hold any tile 3s to move</span>
          ${hasCustomDashboardLayout() ? '<button type="button" class="btn btn-ghost btn-xs" id="btn-dash-reset-layout">Reset Tiles</button>' : ''}
        </div>
      </div>
      <div class="dash-grid">${working.length ? working.map((t) => renderTile(t, 'tile-working')).join('') : emptyDrop}</div>
    </div>
    <div class="dash-section" data-dash-section="project">
      <div class="dash-section-label label-project">PROJECT</div>
      <div class="dash-grid">${project.length ? project.map((t) => renderTile(t, 'tile-project')).join('') : emptyDrop}</div>
    </div>`;
}

function renderCalls() {
  const list = $('#calls-list');
  if (!list || !state) return;
  const q = ($('#call-search')?.value || '').trim().toLowerCase();
  const filtered = sortCallItems(state.calls || [], callSort).filter((c) => {
    if (callFilter === 'unseen' && c.decision) return false;
    if (callFilter === 'answered' && !c.decision) return false;
    if (['waiting', 'held', 'call'].includes(callFilter) && c.kind !== callFilter) return false;
    if (q && !`${c.title} ${c.what} ${c.options} ${c.refs}`.toLowerCase().includes(q)) return false;
    return true;
  });

  if (!filtered.length) { list.innerHTML = '<div class="card"><p class="muted">No calls match this filter.</p></div>'; return; }

  list.innerHTML = filtered.map((c) => {
    const opts = (c.parsedOptions || []).map((o) => {
      const picked = c.decision?.choice === o.key;
      return `<button type="button" class="btn ${picked ? 'btn-primary' : 'btn-secondary'} btn-xs" data-call-pick="${esc(c.id)}" data-choice="${esc(o.key)}">(${esc(o.key)}) ${esc(o.label)}</button>`;
    }).join('');
    return `<article class="card call-card ${c.decision ? 'seen' : ''}">
      <div class="card-head">
        <div><h3 style="margin:0;">${esc(c.title)}</h3><div class="muted" style="font-size:0.78rem;">${esc(c.date)} · ${esc(c.sourceAgent || '')}</div></div>
        <div style="display:flex;gap:6px;"><span class="tag tag-${esc(c.kind || 'call')}">${esc(c.kind || 'call')}</span>${c.decision ? `<span class="tag tag-live">Picked ${esc(c.decision.choice || 'Note')}</span>` : ''}</div>
      </div>
      ${formatCallFieldHtml('What', c.what, inlineMd)}
      ${formatCallFieldHtml('Why', c.why, inlineMd)}
      ${formatCallFieldHtml('Pick', c.pick, inlineMd)}
      ${opts ? `<div class="call-options-row">${opts}</div>` : ''}
      <form class="call-note-row" data-call-note-form="${esc(c.id)}">
        <input type="text" name="note" value="${esc(c.decision?.note || '')}" placeholder="Add operator note..." />
        <button type="submit" class="btn btn-secondary btn-xs">Save Note</button>
        ${c.decision ? `<button type="button" class="btn btn-ghost btn-xs" data-call-clear="${esc(c.id)}">Clear</button>` : ''}
      </form>
    </article>`;
  }).join('');
}

function renderComm() {
  const listEl = $('#comm-thread-list');
  if (!listEl || !llmComm) return;
  const q = ($('#comm-search')?.value || '').trim().toLowerCase();
  const threads = (llmComm.threads || []).filter((t) => t.category === commCategory && (!q || `${t.title} ${t.file}`.toLowerCase().includes(q)));
  $('#comm-sidebar-title').textContent = commCategory === 'discussions' ? 'Discussions' : (commCategory === 'projects' ? 'Project Work' : 'One-Off Mail');

  if (!activeCommThreadId || !threads.some((t) => t.id === activeCommThreadId)) activeCommThreadId = threads[0]?.id || null;

  listEl.innerHTML = threads.map((t) => `<button type="button" class="doc-item ${t.id === activeCommThreadId ? 'active' : ''}" data-comm-id="${esc(t.id)}">
    <div style="font-weight:600;">${esc(t.title)}</div>
    <div class="muted" style="font-size:0.74rem;">${esc(t.channel)} · ${esc(fmtLocalTime(t.mtime))}</div>
  </button>`).join('') || '<div class="muted" style="padding:8px;">No threads in this category.</div>';

  const active = threads.find((t) => t.id === activeCommThreadId);
  if (!active) {
    $('#comm-active-title').textContent = 'Select a thread';
    $('#comm-active-meta').textContent = '';
    $('#comm-chat-stream').innerHTML = '<p class="muted">No messages selected.</p>';
    return;
  }
  $('#comm-active-title').textContent = active.title;
  $('#comm-active-meta').textContent = `${active.file} · ${active.messages.length} message(s)`;
  $('#comm-chat-stream').innerHTML = active.messages.map((m) => `<div class="chat-bubble ${m.sender === 'owner' ? 'from-owner' : ''}">
    <div class="chat-bubble-head"><strong class="sender-name-${esc(m.sender)}">${esc(m.senderLabel)}</strong><span class="muted" style="font-size:0.72rem;">${esc(fmtLocalTime(m.ts))}</span></div>
    <div class="md-view">${renderSimpleMarkdown(m.text)}</div>
  </div>`).join('');
}

function renderInboxes() {
  const grid = $('#inboxes-grid');
  if (!grid || !state?.inboxes?.agents) return;
  grid.innerHTML = Object.entries(state.inboxes.agents).map(([agent, box]) => `<div class="card">
    <div class="card-head"><h3 style="margin:0;text-transform:capitalize;">${esc(agent)}</h3><span class="tag tag-source">${(box.items || []).filter((i) => i.status !== 'done').length} open</span></div>
    <div class="stack" style="margin-top:8px;">${(box.items || []).map((it) => `<div class="inbox-item ${it.status === 'done' ? 'seen' : ''}">
      <div class="card-head"><strong>${esc(it.title)}</strong><button type="button" class="btn btn-ghost btn-xs" data-inbox-toggle="${esc(agent)}:${esc(it.id)}">${it.status === 'done' ? 'Reopen' : 'Done'}</button></div>
      ${it.body ? `<div class="muted" style="font-size:0.82rem;">${esc(it.body)}</div>` : ''}
    </div>`).join('') || '<p class="muted">Inbox clear.</p>'}</div>
  </div>`).join('');
}

function renderHandoffs() {
  const grid = $('#handoffs-grid');
  if (!grid) return;
  const byAgent = pulse?.handoffsByAgent || {};
  grid.innerHTML = ['claude', 'codex', 'antigravity'].map((agent) => {
    const items = byAgent[agent] || [];
    return `<div class="card">
      <div class="card-head"><h3 style="margin:0;text-transform:capitalize;">${esc(agent)}</h3><span class="tag tag-source">${items.length}</span></div>
      <div class="stack" style="margin-top:8px;">${items.map((h) => `<button type="button" class="doc-item" data-handoff-open="${esc(agent)}:${esc(h.id)}">
        <div style="font-weight:600;">${esc(h.title)}</div>
        <div class="muted" style="font-size:0.75rem;">${esc(h.date)} · ${esc(h.preview).slice(0, 100)}</div>
      </button>`).join('') || '<p class="muted">No handoffs yet.</p>'}</div>
    </div>`;
  }).join('');
}

function renderDocsList() {
  const list = $('#docs-md-list');
  if (!list || !state?.docs) return;
  const q = ($('#doc-search')?.value || '').trim().toLowerCase();
  const docs = (state.docs.markdownDocs || []).filter((d) => !q || d.label.toLowerCase().includes(q));
  list.innerHTML = docs.map((d) => `<button type="button" class="doc-item" data-doc-file="${esc(d.file)}"><strong>${esc(d.label)}</strong><span class="muted" style="font-size:0.74rem;">${d.sizeKB} KB</span></button>`).join('') || '<p class="muted">No Markdown docs found.</p>';
}

async function fetchAll() {
  const [stRes, sdRes, commRes, pulseRes] = await Promise.all([
    fetch('/api/state'),
    fetch('/api/system-data'),
    fetch('/api/llm-comm'),
    fetch('/api/pulse'),
  ]);
  if (stRes.ok) state = await stRes.json();
  if (sdRes.ok) sysData = await sdRes.json();
  if (commRes.ok) llmComm = await commRes.json();
  if (pulseRes.ok) pulse = await pulseRes.json();

  renderAlerts();
  renderWatchers();
  renderSystemData();
  renderDashboard();
  renderCalls();
  renderComm();
  renderInboxes();
  renderHandoffs();
  renderDocsList();
}

async function setupPhoneAlerts() {
  const btn = $('#btn-phone-alerts');
  if (!btn) return;
  if (appConfig.demoMode) {
    btn.addEventListener('click', () => openReaderModal('Phone Push Alerts (Demo)', 'Zero-dependency RFC 8291/8292 Web Push', '<p>In production mode (behind HTTPS / Cloudflare Tunnel), tapping this button subscribes your iPhone Home Screen PWA or desktop browser directly to Apple Push Service / FCM using the built-in <code>push.mjs</code> module — with zero third-party relays.</p>'));
    return;
  }
  btn.addEventListener('click', async () => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      toast('Add to iPhone Home Screen first to enable Web Push');
      return;
    }
    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      const st = await (await fetch('/api/push/status')).json();
      const existing = await reg.pushManager.getSubscription();
      if (existing) {
        await fetch('/api/push/test', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: existing.endpoint }) });
        toast('Sent test push notification!');
        return;
      }
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') { toast('Notification permission denied'); return; }
      const b64 = (st.publicKey + '='.repeat((4 - (st.publicKey.length % 4)) % 4)).replace(/-/g, '+').replace(/_/g, '/');
      const keyBytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes });
      await fetch('/api/push/subscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ subscription: sub }) });
      btn.textContent = 'Phone alerts ON';
      btn.classList.add('btn-alerts-on');
      toast('Phone push alerts enabled!');
    } catch (err) {
      toast(`Push error: ${err.message}`);
    }
  });
}

async function boot() {
  const cfgRes = await fetch('/api/config');
  if (cfgRes.ok) {
    appConfig = await cfgRes.json();
    document.title = appConfig.console.name;
    $('#brand-title-text').textContent = appConfig.console.name;
    $('#brand-mark-badge').textContent = appConfig.console.brandMark || 'AO';
    $('#login-brand-title').textContent = appConfig.console.name;
    $('#login-brand-mark').textContent = appConfig.console.brandMark || 'AO';
    if (appConfig.demoMode) $('#demo-mode-pill')?.classList.remove('hidden');
    privacyCtrl.updateConfig(appConfig.privacyMode || {});
  }

  const authRes = await fetch('/api/auth-status');
  const auth = authRes.ok ? await authRes.json() : { required: false, authed: true };
  if (auth.required && !auth.authed) {
    $('#login-screen').classList.remove('hidden');
    $('#login-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ password: $('#login-password').value }) });
      if (r.ok) { $('#login-screen').classList.add('hidden'); startApp(); }
      else { $('#login-error').textContent = 'Invalid password'; $('#login-error').classList.remove('hidden'); }
    });
    return;
  }
  startApp();
}

async function startApp() {
  restoreCollapsibleState('#watchers-bar', 'aoc.watchersOpen');
  restoreCollapsibleState('#data-bar', 'aoc.dataOpen');
  setupPhoneAlerts();

  initSysdataDragController({
    getOrder: () => sysdataOrder,
    onReorder: (next) => { sysdataOrder = next; renderSystemData(); },
    toast,
  });
  initDashboardDragController({
    getLayoutIds: () => activeDashLayoutIds,
    onReorder: () => renderDashboard(),
    toast,
  });
  initThemeSettings({
    toast,
    getBrandMark: () => appConfig.console?.brandMark || 'AO',
    hasCustomDashboard: () => hasCustomDashboardLayout(),
    hasCustomSysdata: () => hasCustomSysdataOrder(),
    onResetDashboard: () => { resetDashboardLayout(); renderDashboard(); toast('Dashboard tiles reset'); },
    onResetSysdata: () => { sysdataOrder = resetSysdataOrder(); sysdataHidden = []; renderSystemData(); toast('Data & Backups layout reset'); },
  });

  await Promise.all([
    fetchAll(),
    liveFeed.refreshOverview({ silent: true }),
    docketCtrl.refresh({ silent: true }),
    launchChecklistCtrl.refresh({ silent: true }),
  ]);

  setInterval(() => fetchAll().catch(() => {}), 20_000);
}

// ---- Global Event Wiring ----
$('#btn-brand-home')?.addEventListener('click', () => openTab('dashboard'));
$('#btn-dashboard')?.addEventListener('click', () => openTab('dashboard'));
$('#btn-back-dashboard')?.addEventListener('click', () => openTab('dashboard'));
$('#btn-refresh')?.addEventListener('click', () => { fetchAll(); toast('Refreshed'); });
$('#reader-close')?.addEventListener('click', closeReaderModal);
$('#modal-close')?.addEventListener('click', () => $('#text-modal').classList.add('hidden'));
$('#add-call-close')?.addEventListener('click', () => $('#add-call-modal').classList.add('hidden'));
$('#btn-new-call')?.addEventListener('click', () => $('#add-call-modal').classList.remove('hidden'));
$('#btn-sysdata-refresh')?.addEventListener('click', async () => {
  toast('Recalculating sizes...');
  const r = await fetch('/api/system-data?refresh=1');
  if (r.ok) { sysData = await r.json(); renderSystemData(); }
});
$('#btn-sysdata-reset-layout')?.addEventListener('click', () => {
  sysdataOrder = resetSysdataOrder();
  sysdataHidden = [];
  renderSystemData();
  toast('Card layout & visibility reset');
});
$('#btn-sysdata-customize')?.addEventListener('click', () => {
  sysdataCustomizeMode = !sysdataCustomizeMode;
  renderSystemData();
});
$('#btn-sysdata-add-toggle')?.addEventListener('click', (e) => {
  e.stopPropagation();
  const menu = $('#sysdata-add-menu');
  if (!menu) return;
  const open = menu.classList.toggle('hidden') === false;
  $('#btn-sysdata-add-toggle')?.setAttribute('aria-expanded', open ? 'true' : 'false');
});
$('#btn-export-decisions')?.addEventListener('click', async () => {
  const txt = await (await fetch('/api/export-decisions')).text();
  $('#modal-title').textContent = 'Decisions Log';
  $('#modal-textarea').value = txt;
  $('#text-modal').classList.remove('hidden');
});
$('#modal-copy')?.addEventListener('click', () => { navigator.clipboard?.writeText($('#modal-textarea').value); toast('Copied to clipboard'); });

document.addEventListener('click', async (e) => {
  const addWrap = $('#sysdata-add-wrap');
  const addMenu = $('#sysdata-add-menu');
  if (addMenu && !addMenu.classList.contains('hidden') && addWrap && !addWrap.contains(e.target)) {
    addMenu.classList.add('hidden');
    $('#btn-sysdata-add-toggle')?.setAttribute('aria-expanded', 'false');
  }
  const remBtn = e.target.closest('[data-sysdata-remove]');
  if (remBtn) {
    e.stopPropagation();
    const id = remBtn.dataset.sysdataRemove;
    if (!sysdataHidden.includes(id)) {
      sysdataHidden = [...sysdataHidden, id];
      saveHiddenSysdataCards(sysdataHidden);
      renderSystemData();
      const label = SYSDATA_CARDS.find((c) => c.id === id)?.label || id;
      toast(`Hidden "${label}" — use + Add Card to restore`);
    }
    return;
  }
  const addOpt = e.target.closest('[data-sysdata-add]');
  if (addOpt) {
    e.stopPropagation();
    const id = addOpt.dataset.sysdataAdd;
    sysdataHidden = sysdataHidden.filter((x) => x !== id);
    saveHiddenSysdataCards(sysdataHidden);
    addMenu?.classList.add('hidden');
    $('#btn-sysdata-add-toggle')?.setAttribute('aria-expanded', 'false');
    renderSystemData();
    const label = SYSDATA_CARDS.find((c) => c.id === id)?.label || id;
    toast(`Restored "${label}"`);
    return;
  }
  const tile = e.target.closest('.dash-tile[data-open-tab]');
  if (tile) { openTab(tile.dataset.openTab); return; }
  if (e.target.closest('#btn-dash-reset-layout')) { resetDashboardLayout(); renderDashboard(); toast('Dashboard tiles reset'); return; }
  const pop = e.target.closest('[data-sysdata-popup]');
  if (pop) {
    if (sysdataCustomizeMode) return;
    openSystemDataPopup(pop.dataset.sysdataPopup);
    return;
  }

  const cf = e.target.closest('#call-filters [data-filter]');
  if (cf) { callFilter = cf.dataset.filter; $$('#call-filters .chip').forEach((c) => c.classList.toggle('active', c === cf)); renderCalls(); return; }
  const pickBtn = e.target.closest('[data-call-pick]');
  if (pickBtn) {
    await fetch('/api/decision', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: pickBtn.dataset.callPick, choice: pickBtn.dataset.choice }) });
    await fetchAll(); toast(`Saved option (${pickBtn.dataset.choice})`); return;
  }
  const clearBtn = e.target.closest('[data-call-clear]');
  if (clearBtn) {
    await fetch('/api/decision', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: clearBtn.dataset.callClear, clear: true }) });
    await fetchAll(); toast('Decision cleared'); return;
  }

  const commCatBtn = e.target.closest('#comm-cat-tabs [data-comm-cat]');
  if (commCatBtn) { commCategory = commCatBtn.dataset.commCat; $$('#comm-cat-tabs .chip').forEach((c) => c.classList.toggle('active', c === commCatBtn)); renderComm(); return; }
  const commItem = e.target.closest('[data-comm-id]');
  if (commItem) { activeCommThreadId = commItem.dataset.commId; renderComm(); return; }

  const inboxBtn = e.target.closest('[data-inbox-toggle]');
  if (inboxBtn) {
    const [agent, id] = inboxBtn.dataset.inboxToggle.split(':');
    await fetch('/api/inbox', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'toggle-done', agent, id }) });
    await fetchAll(); return;
  }

  const hoBtn = e.target.closest('[data-handoff-open]');
  if (hoBtn) {
    const [agent, id] = hoBtn.dataset.handoffOpen.split(':');
    const h = (pulse?.handoffsByAgent?.[agent] || []).find((x) => x.id === id);
    if (h) openReaderModal(h.title, `${agent} · ${h.date}`, renderSimpleMarkdown(h.content || h.preview));
    return;
  }

  const docBtn = e.target.closest('[data-doc-file]');
  if (docBtn) {
    const r = await fetch(`/api/doc?file=${encodeURIComponent(docBtn.dataset.docFile)}`);
    if (r.ok) { const d = await r.json(); $('#doc-reader').innerHTML = renderSimpleMarkdown(d.content); }
  }
});

document.addEventListener('submit', async (e) => {
  const noteForm = e.target.closest('[data-call-note-form]');
  if (noteForm) {
    e.preventDefault();
    const id = noteForm.dataset.callNoteForm;
    const note = noteForm.querySelector('input[name="note"]').value;
    await fetch('/api/decision', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id, note }) });
    await fetchAll(); toast('Note saved');
    return;
  }
});

$('#add-call-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target).entries());
  await fetch('/api/agent-call', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  e.target.reset(); $('#add-call-modal').classList.add('hidden'); await fetchAll(); toast('Call added');
});

$('#comm-reply-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = $('#comm-reply-input');
  const active = (llmComm?.threads || []).find((t) => t.id === activeCommThreadId);
  if (!active || !input.value.trim()) return;
  await fetch('/api/llm-comm-reply', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ threadId: active.id, file: active.file, text: input.value.trim() }) });
  input.value = ''; await fetchAll(); toast('Message sent');
});

$('#inbox-form')?.addEventListener('submit', async (e) => {
  e.preventDefault();
  const body = Object.fromEntries(new FormData(e.target).entries());
  await fetch('/api/inbox', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  e.target.reset(); await fetchAll(); toast('Posted to agent inbox');
});

$('#call-search')?.addEventListener('input', renderCalls);
$('#call-sort')?.addEventListener('change', (e) => { callSort = e.target.value; localStorage.setItem('aoc.callsSort', callSort); renderCalls(); });
$('#comm-search')?.addEventListener('input', renderComm);
$('#doc-search')?.addEventListener('input', renderDocsList);
window.addEventListener('resize', () => {
  const next = getSysdataColumnCount();
  if (next !== lastSysdataColCount) renderSystemData();
});

boot();

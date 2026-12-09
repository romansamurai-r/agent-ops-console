import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

function readTextSafe(filePath) {
  try { return fs.readFileSync(filePath, 'utf8'); } catch { return null; }
}
function readJsonSafe(filePath, fallback) {
  try { return JSON.parse(fs.readFileSync(filePath, 'utf8')); } catch { return fallback; }
}
function writeJsonAtomic(filePath, data) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, filePath);
}

function slugId(prefix, text) {
  const slug = String(text || '')
    .toLowerCase()
    .replace(/[`*'"()]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 48);
  return `${prefix}:${slug || 'item'}`;
}

function stripMdInline(s) {
  return String(s || '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function inferOwner(text) {
  const hay = String(text || '').toLowerCase();
  if (/\bcodex\b|review|design|copy|website/.test(hay)) return 'codex';
  if (/\bantigravity\b|ops|telemetry|monitor/.test(hay)) return 'antigravity';
  if (/\bclaude\b|code|build|api|test|ci|deploy|migration|sdk/.test(hay)) return 'claude';
  return 'owner';
}

/**
 * Generic Markdown checklist parser.
 * Parses `## Section` / `### Section` headings containing:
 *  - `- [ ]` / `- [x]` task list items
 *  - `- **Title**: description` bold bullet items
 *  - Markdown tables (`| Step | Status | Notes |`)
 */
export function parseGenericChecklistMarkdown(mdText, sourceLabel = 'LAUNCH_CHECKLIST.md') {
  if (!mdText) return [];
  const lines = mdText.split(/\r?\n/);
  const groups = [];
  let curGroup = { id: 'general', title: 'Checklist', subtitle: sourceLabel, items: [] };
  const seenIds = new Set();

  const pushGroupIfNonEmpty = () => {
    if (curGroup.items.length > 0) groups.push(curGroup);
  };

  const addItem = (item) => {
    let id = item.id;
    let n = 2;
    while (seenIds.has(id)) {
      id = `${item.id}-${n++}`;
    }
    seenIds.add(id);
    curGroup.items.push({ ...item, id });
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;

    // Heading starts a new group
    const hm = line.match(/^#{2,3}\s+(.+)$/);
    if (hm) {
      pushGroupIfNonEmpty();
      const title = stripMdInline(hm[1]);
      curGroup = {
        id: slugId('grp', title),
        title,
        subtitle: `Parsed from ${sourceLabel}`,
        items: [],
      };
      continue;
    }

    // Standard checkbox item: - [ ] or - [x]
    const cb = line.match(/^[-*]\s+\[([ xX])\]\s+(.+)$/);
    if (cb) {
      const autoDone = cb[1].toLowerCase() === 'x';
      const rest = cb[2].trim();
      const bold = rest.match(/^\*\*([^*]+)\*\*[:\s—–-]*(.*)$/);
      const title = bold ? stripMdInline(bold[1]) : stripMdInline(rest).slice(0, 110);
      const summary = bold && bold[2] ? stripMdInline(bold[2]) : '';
      addItem({
        id: slugId('chk', `${curGroup.id}-${title}`),
        group: curGroup.id,
        title,
        summary,
        detail: rest,
        owner: inferOwner(rest),
        autoDone,
        statusLabel: autoDone ? 'Done' : 'Open',
        source: sourceLabel,
        autoOnly: false,
      });
      continue;
    }

    // Markdown table row: | Step | Status | Notes |
    if (line.startsWith('|') && line.endsWith('|')) {
      const cells = line.slice(1, -1).split('|').map((c) => c.trim());
      if (cells.length >= 2 && !/^step$|^item$|^task$|^-{3,}$/i.test(cells[0].replace(/[:\s]/g, ''))) {
        const title = stripMdInline(cells[0]);
        const stateRaw = cells[1] || '';
        const notesRaw = cells[2] || '';
        const lowerState = stateRaw.toLowerCase();
        const autoDone = /\b(done|complete|completed|shipped|live|passed)\b/.test(lowerState);
        const inProgress = /\b(progress|pending|review|waiting)\b/.test(lowerState);
        addItem({
          id: slugId('tbl', `${curGroup.id}-${title}`),
          group: curGroup.id,
          title,
          summary: stripMdInline(notesRaw || stateRaw),
          detail: [stateRaw ? `**Status:** ${stateRaw}` : '', notesRaw ? `**Notes:** ${notesRaw}` : ''].filter(Boolean).join('\n\n'),
          owner: inferOwner(`${title} ${stateRaw} ${notesRaw}`),
          autoDone,
          statusLabel: autoDone ? 'Done' : (inProgress ? 'In Progress' : 'Open'),
          source: sourceLabel,
          autoOnly: false,
        });
      }
      continue;
    }

    // Bold bullet item: - **Title**: details
    const bb = line.match(/^[-*]\s+\*\*([^*]+)\*\*[:\s—–-]*(.*)$/);
    if (bb) {
      const title = stripMdInline(bb[1]);
      const rest = bb[2].trim();
      const autoDone = /^~~/.test(line) || /\b(?:done|complete|shipped)\b/i.test(rest.slice(0, 40));
      addItem({
        id: slugId('bul', `${curGroup.id}-${title}`),
        group: curGroup.id,
        title,
        summary: stripMdInline(rest).slice(0, 200),
        detail: rest || title,
        owner: inferOwner(`${title} ${rest}`),
        autoDone,
        statusLabel: autoDone ? 'Done' : 'Open',
        source: sourceLabel,
        autoOnly: false,
      });
    }
  }

  pushGroupIfNonEmpty();
  return groups;
}

function buildLiveTelemetryGroup({ translations, bundle, git }) {
  const items = [];

  if (translations?.languages?.length) {
    const langs = translations.languages;
    const target = translations.totalTargetLines || 1;
    const totalDone = langs.reduce((s, l) => s + Math.min(target, l.lines || 0), 0);
    const pct = Math.round((totalDone / (langs.length * target)) * 100);
    const doneLangs = langs.filter((l) => l.pct >= 100).length;
    items.push({
      id: 'live:translations',
      group: 'telemetry',
      title: `Localization Coverage (${doneLangs}/${langs.length} at 100%)`,
      summary: langs.map((l) => `${l.code} ${l.pct}%`).join(' · '),
      detail: `Measured live from locale JSON tables (${target.toLocaleString()} target keys).`,
      owner: 'codex',
      autoDone: doneLangs === langs.length,
      statusLabel: `${pct}%`,
      progressPct: pct,
      source: 'Live telemetry',
      autoOnly: true,
    });
  }

  if (bundle?.exists) {
    const underLimit = bundle.totalMB < (bundle.limitMB || 200);
    items.push({
      id: 'live:bundle',
      group: 'telemetry',
      title: `Production Bundle Size (${bundle.totalMB} / ${bundle.limitMB || 200} MB)`,
      summary: `${bundle.pctOfLimit}% of configured bundle budget (${bundle.fileCount} files)`,
      detail: `JS/CSS: ${bundle.jsCssMB} MB · Images: ${bundle.imagesMB} MB · Audio/Video: ${bundle.audioVideoMB} MB`,
      owner: 'claude',
      autoDone: underLimit,
      statusLabel: underLimit ? 'Under Budget' : 'Over Budget',
      progressPct: Math.min(100, bundle.pctOfLimit),
      source: 'Live telemetry',
      autoOnly: true,
    });
  }

  if (git?.configured) {
    const clean = git.dirtyFiles === 0 && git.remoteSync?.inSync;
    items.push({
      id: 'live:git-sync',
      group: 'telemetry',
      title: `Git Branch & Remote Sync (${git.branch})`,
      summary: clean ? 'Working tree clean and synced with origin/main' : `${git.dirtyFiles} modified · ${git.remoteSync?.ahead || 0} ahead / ${git.remoteSync?.behind || 0} behind`,
      detail: `HEAD ${git.headHash || '-'} (${git.headDate || '-'})`,
      owner: 'claude',
      autoDone: clean,
      statusLabel: clean ? 'Synced' : 'Pending Push',
      progressPct: clean ? 100 : 50,
      source: 'Live telemetry',
      autoOnly: true,
    });
  }

  if (!items.length) return null;
  return {
    id: 'telemetry',
    title: 'Live Repo Telemetry',
    subtitle: 'Auto-tracked from git, localization tables, and build output',
    items,
  };
}

function loadStore(dataDir) {
  const file = path.join(dataDir, 'launch-checklist.json');
  const raw = readJsonSafe(file, null);
  return {
    overrides: raw?.overrides && typeof raw.overrides === 'object' ? raw.overrides : {},
    notes: raw?.notes && typeof raw.notes === 'object' ? raw.notes : {},
    customItems: Array.isArray(raw?.customItems) ? raw.customItems : [],
    updatedAt: raw?.updatedAt || null,
  };
}

function saveStore(dataDir, store) {
  store.updatedAt = new Date().toISOString();
  writeJsonAtomic(path.join(dataDir, 'launch-checklist.json'), store);
}

export function getLaunchChecklist({ cfg, translations, bundle, git } = {}) {
  const checklistFile = cfg.resolvedPaths.launchChecklistFile;
  const mdText = checklistFile ? readTextSafe(checklistFile) : null;
  const sourceLabel = checklistFile ? path.basename(checklistFile) : 'LAUNCH_CHECKLIST.md';
  const store = loadStore(cfg.dataDir);

  const groups = parseGenericChecklistMarkdown(mdText, sourceLabel);
  const telemetryGroup = buildLiveTelemetryGroup({ translations, bundle, git });
  if (telemetryGroup) groups.push(telemetryGroup);

  if (store.customItems.length) {
    groups.push({
      id: 'custom',
      title: 'Custom Checklist Items',
      subtitle: 'Added via Operations Console',
      items: store.customItems.map((c) => ({
        id: c.id,
        group: 'custom',
        title: c.title,
        summary: c.summary || '',
        detail: c.detail || c.summary || '',
        owner: c.owner || 'owner',
        autoDone: false,
        statusLabel: 'Custom',
        source: 'Ops Console',
        autoOnly: false,
        isCustom: true,
      })),
    });
  }

  const resolvedGroups = groups.map((g) => {
    const items = g.items.map((it) => {
      const hasOverride = !it.autoOnly && Object.prototype.hasOwnProperty.call(store.overrides, it.id);
      const done = hasOverride ? Boolean(store.overrides[it.id]) : Boolean(it.autoDone);
      return {
        ...it,
        done,
        manualOverride: hasOverride,
        note: store.notes[it.id] || '',
      };
    });
    const doneCount = items.filter((i) => i.done).length;
    const totalCount = items.length;
    return {
      ...g,
      items,
      doneCount,
      totalCount,
      pct: totalCount ? Math.round((doneCount / totalCount) * 100) : 0,
    };
  });

  const allItems = resolvedGroups.flatMap((g) => g.items);
  const totalItems = allItems.length;
  const totalDone = allItems.filter((i) => i.done).length;
  const openTotal = totalItems - totalDone;

  return {
    updatedAt: new Date().toISOString(),
    sourceFile: sourceLabel,
    summary: {
      totalItems,
      totalDone,
      openTotal,
      pct: totalItems ? Math.round((totalDone / totalItems) * 100) : 0,
    },
    groups: resolvedGroups,
  };
}

export function updateLaunchChecklist({ dataDir, body }) {
  const store = loadStore(dataDir);
  const action = String(body?.action || '').trim();

  if (action === 'toggle') {
    const id = String(body?.id || '').trim();
    if (!id) throw new Error('Item id is required');
    store.overrides[id] = Boolean(body?.done);
    saveStore(dataDir, store);
    return { ok: true };
  }
  if (action === 'reset-override') {
    const id = String(body?.id || '').trim();
    delete store.overrides[id];
    saveStore(dataDir, store);
    return { ok: true };
  }
  if (action === 'note') {
    const id = String(body?.id || '').trim();
    const note = String(body?.note || '').trim();
    if (note) store.notes[id] = note;
    else delete store.notes[id];
    saveStore(dataDir, store);
    return { ok: true };
  }
  if (action === 'add') {
    const title = String(body?.title || '').trim();
    if (!title) throw new Error('Title is required');
    const id = `custom:${crypto.randomBytes(4).toString('hex')}`;
    store.customItems.unshift({
      id,
      title,
      summary: String(body?.summary || '').trim(),
      owner: String(body?.owner || 'owner').trim(),
      createdAt: new Date().toISOString(),
    });
    saveStore(dataDir, store);
    return { ok: true, id };
  }
  if (action === 'delete') {
    const id = String(body?.id || '').trim();
    store.customItems = store.customItems.filter((c) => c.id !== id);
    delete store.overrides[id];
    delete store.notes[id];
    saveStore(dataDir, store);
    return { ok: true };
  }

  throw new Error(`Unknown checklist action: ${action}`);
}

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

let docketCache = { key: '', data: null };

function safeStat(p) {
  try { return fs.statSync(p); } catch { return null; }
}
function readTextSafe(p) {
  try { return fs.readFileSync(p, 'utf8'); } catch { return null; }
}
function readJsonSafe(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}
function writeJsonAtomic(p, obj) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = `${p}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(obj, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, p);
}

const DONE_ROW_RE = new RegExp(
  [
    '^~~',
    '^\\*\\*(?:done|landed|answered|closed|resolved|overtaken|retired|dropped|sorted|fixed|shipped|complete|completed)\\b',
    ':\\s*\\*\\*(?:done|landed|answered|closed|resolved|overtaken|retired|dropped|sorted|fixed|shipped)\\b',
    '^\\[x\\]\\s',
  ].join('|'),
  'i'
);

function detectOwner(text, section, ownerName = 'Operator') {
  const s = String(text || '');
  if (section === 'waiting') return 'owner';
  const ownerRe = new RegExp(`\\b(?:for ${ownerName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}|waiting on owner|operator|app store|google play|signing)\\b`, 'i');
  if (ownerRe.test(s)) return 'owner';
  const hasCodex = /\bcodex\b|chatgpt|review|asset|design/i.test(s);
  const hasAg = /\bantigravity\b|ops console|telemetry|research/i.test(s);
  if (hasAg && !hasCodex) return 'antigravity';
  if (hasCodex && !hasAg) return 'codex';
  return 'claude';
}

function extractTitleAndBody(raw) {
  const clean = String(raw || '').replace(/^\[[ xX]\]\s+/, '').trim();
  const boldMatch = clean.match(/^(?:~~)?\*\*([^*]+?)\*\*(?:~~)?[\s.:—–-]*(.*)$/);
  if (boldMatch) {
    const t = boldMatch[1].trim().replace(/[:.\s]+$/, '');
    const rest = boldMatch[2].trim();
    if (t.length >= 3 && t.length <= 150 && !/^(?:done|landed|answered|closed|overtaken|resolved)\b/i.test(t)) {
      return { title: t, body: rest || clean };
    }
  }
  const plain = clean.replace(/~~/g, '').replace(/\*\*/g, '').trim();
  const sent = plain.match(/^([^.!?]{6,125}[.!?]?)(?:\s|$)/);
  const title = sent ? sent[1].trim() : plain.slice(0, 115);
  return { title, body: clean };
}

function splitMarkdownTableCells(line) {
  const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
  return trimmed.split('|').map((c) => c.trim());
}

function parseDocketFile(docketFile, ownerName) {
  const raw = docketFile ? readTextSafe(docketFile) : null;
  if (!raw) return { file: docketFile ? path.basename(docketFile) : 'DOCKET.md', mtime: null, buckets: [], items: [] };

  const st = safeStat(docketFile);
  const lines = raw.split(/\r?\n/);
  const items = [];
  const buckets = [];
  let curBucket = 'General';
  let curBucketShort = 'General';
  let idx = 0;

  for (const line of lines) {
    if (/^##\s+/.test(line)) {
      curBucket = line.replace(/^##\s+/, '').trim();
      curBucketShort = curBucket.replace(/\s*\([^)]*\)\s*$/, '').trim() || curBucket;
      if (!buckets.includes(curBucketShort)) buckets.push(curBucketShort);
      continue;
    }
    if (!/^- /.test(line)) continue;
    const rawItem = line.slice(2).trim();
    if (!rawItem) continue;
    idx++;
    const checked = /^\[x\]\s/i.test(rawItem);
    const struck = /^~~/.test(rawItem);
    const done = checked || struck || DONE_ROW_RE.test(rawItem);
    const { title, body } = extractTitleAndBody(rawItem);
    items.push({
      id: `D-${String(idx).padStart(3, '0')}`,
      source: 'docket',
      section: 'docket',
      bucket: curBucketShort,
      bucketFull: curBucket,
      title,
      body,
      meta: '',
      owner: detectOwner(`${curBucket} ${rawItem}`, 'docket', ownerName),
      status: done ? 'done' : 'open',
      done,
    });
  }

  return { file: path.basename(docketFile), mtime: st ? st.mtime.toISOString() : null, buckets, items };
}

function parseWorkQueueFile(wqFile, ownerName) {
  const raw = wqFile ? readTextSafe(wqFile) : null;
  if (!raw) return { file: wqFile ? path.basename(wqFile) : 'WORK_QUEUE.md', mtime: null, items: [] };

  const st = safeStat(wqFile);
  const lines = raw.split(/\r?\n/);
  const items = [];
  let section = '';
  let sectionLabel = '';

  for (const line of lines) {
    if (/^##\s+/.test(line)) {
      const h = line.replace(/^##\s+/, '').trim();
      sectionLabel = h;
      if (/^running\b|^in progress\b/i.test(h)) section = 'running';
      else if (/^approved|^ready/i.test(h)) section = 'approved';
      else if (/^waiting|^blocked|^needs/i.test(h)) section = 'waiting';
      else if (/^later|^backlog/i.test(h)) section = 'later';
      else section = '';
      continue;
    }
    if (!section) continue;
    if (!/^\|\s*[A-Z0-9_-]+\s*\|/i.test(line)) continue;

    const cells = splitMarkdownTableCells(line);
    const code = cells[0] || '';
    const mainText = cells[1] || '';
    const col3 = cells[2] || '';
    const col4 = cells[3] || '';
    if (!code || !mainText || /^id$|^-{3,}$/i.test(code)) continue;

    const done = DONE_ROW_RE.test(mainText) || /(?<!not\s)\*\*(?:done|landed|closed|answered|resolved)\b/i.test(mainText);
    const { title } = extractTitleAndBody(mainText);
    const status = done ? 'done' : section;

    items.push({
      id: code,
      source: 'work-queue',
      section,
      bucket: sectionLabel,
      bucketFull: sectionLabel,
      title,
      body: mainText,
      meta: [col3, col4].filter(Boolean).join(' · '),
      owner: detectOwner(`${mainText} ${col3} ${col4}`, section, ownerName),
      status,
      done,
    });
  }

  return { file: path.basename(wqFile), mtime: st ? st.mtime.toISOString() : null, items };
}

function parsePendingRequests(dataDir) {
  const file = path.join(dataDir, 'docket-pending.json');
  const raw = readJsonSafe(file, { items: [] });
  return (Array.isArray(raw.items) ? raw.items : []).map((it) => ({
    id: it.id || 'REQ',
    source: 'console-request',
    section: 'docket',
    bucket: it.bucket || 'Requested via Ops Console',
    bucketFull: it.bucket || 'Requested via Ops Console',
    title: it.title || 'Docket item',
    body: it.body || '',
    meta: `Requested ${it.stamp || ''} · sent to ${it.targetFile || 'to-claude'}`,
    owner: it.owner || 'claude',
    status: 'pending-sync',
    done: false,
  }));
}

function parseAgentInboxItems(dataDir) {
  const file = path.join(dataDir, 'agent-inboxes.json');
  const raw = readJsonSafe(file, { agents: {} });
  const out = [];
  for (const dept of ['claude', 'codex', 'antigravity']) {
    const items = raw?.agents?.[dept]?.items || [];
    for (const it of items) {
      if (it.status === 'done') continue;
      out.push({
        id: `INBOX-${dept.slice(0, 2).toUpperCase()}`,
        source: 'inbox',
        section: 'approved',
        bucket: 'Agent Inbox Queue',
        bucketFull: `${dept} Agent Inbox`,
        title: it.title || 'Queued instruction',
        body: it.body || '',
        meta: `Queued ${(it.createdAt || '').slice(0, 16).replace('T', ' ')} · priority: ${it.priority || 'normal'}`,
        owner: dept,
        status: 'approved',
        done: false,
      });
    }
  }
  return out;
}

export function getDocketData({ cfg, force = false } = {}) {
  const docketFile = cfg.resolvedPaths.docketFile;
  const wqFile = cfg.resolvedPaths.workQueueFile;
  const dataDir = cfg.dataDir;
  const ownerName = cfg.console?.ownerName || 'Operator';

  const cacheKey = [
    safeStat(docketFile)?.mtimeMs || 0,
    safeStat(wqFile)?.mtimeMs || 0,
    safeStat(path.join(dataDir, 'docket-pending.json'))?.mtimeMs || 0,
    safeStat(path.join(dataDir, 'agent-inboxes.json'))?.mtimeMs || 0,
  ].join(':');

  if (!force && docketCache.data && docketCache.key === cacheKey) return docketCache.data;

  const docket = parseDocketFile(docketFile, ownerName);
  const wq = parseWorkQueueFile(wqFile, ownerName);
  const pendingReqs = parsePendingRequests(dataDir);
  const inboxItems = parseAgentInboxItems(dataDir);

  const allItems = [...pendingReqs, ...docket.items, ...inboxItems, ...wq.items];
  const openItems = allItems.filter((i) => !i.done);

  const counts = {
    total: allItems.length,
    openTotal: openItems.length,
    doneTotal: allItems.length - openItems.length,
    docketOpen: [...pendingReqs, ...docket.items].filter((i) => !i.done).length,
    runningOpen: wq.items.filter((i) => i.section === 'running' && !i.done).length,
    approvedOpen: [...inboxItems, ...wq.items.filter((i) => i.section === 'approved')].filter((i) => !i.done).length,
    waitingOpen: wq.items.filter((i) => i.section === 'waiting' && !i.done).length,
    laterOpen: wq.items.filter((i) => i.section === 'later' && !i.done).length,
    byOwnerOpen: {
      claude: openItems.filter((i) => i.owner === 'claude').length,
      codex: openItems.filter((i) => i.owner === 'codex').length,
      antigravity: openItems.filter((i) => i.owner === 'antigravity').length,
      owner: openItems.filter((i) => i.owner === 'owner').length,
    },
  };

  const payload = {
    updatedAt: new Date().toISOString(),
    files: {
      docket: docket.file,
      docketMtime: docket.mtime,
      workQueue: wq.file,
      workQueueMtime: wq.mtime,
    },
    counts,
    buckets: docket.buckets,
    items: allItems,
  };

  docketCache = { key: cacheKey, data: payload };
  return payload;
}

export function requestDocketAdd({ cfg, body }) {
  const title = String(body?.title || '').trim();
  const detail = String(body?.detail || '').trim();
  const owner = ['claude', 'codex', 'antigravity', 'owner'].includes(String(body?.owner || '').toLowerCase())
    ? String(body.owner).toLowerCase()
    : 'claude';
  const bucket = String(body?.bucket || 'This week').trim() || 'This week';
  if (!title) throw new Error('Title is required');

  const tz = cfg.console?.timezone || 'UTC';
  const ownerName = cfg.console?.ownerName || 'Operator';
  const nowLocal = new Date().toLocaleString('sv-SE', { timeZone: tz });
  const datePart = nowLocal.slice(0, 10);
  const timeCompact = nowLocal.slice(11, 16).replace(':', '');
  const stamp = nowLocal.slice(0, 16);
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'docket';
  const uniq = crypto.randomBytes(3).toString('hex');

  const commRoot = cfg.resolvedPaths.commRoot;
  const targetDept = owner === 'codex' || owner === 'antigravity' ? owner : 'claude';
  const filename = `${datePart}_${timeCompact}_from-operator_docket-add-${slug}-${uniq}.md`;
  const claudeDir = path.join(commRoot, 'to-claude');
  fs.mkdirSync(claudeDir, { recursive: true });

  const md = [
    `From: ${ownerName}`,
    `To: claude${targetDept !== 'claude' ? `, ${targetDept}` : ''}`,
    `Date: ${stamp}`,
    `Re: Add to Docket (${bucket}) - ${title}`,
    `Status: open`,
    `Source: ${cfg.console?.name || 'Agent Ops Console'}`,
    ``,
    `# Add to Docket (${bucket}): ${title}`,
    ``,
    `- **Requested by:** ${ownerName}`,
    `- **Target bucket:** ${bucket}`,
    `- **Primary owner:** ${owner}`,
    detail ? `- **Details:** ${detail}` : '',
    ``,
    `## Action Requested`,
    `Please add this item to the project Docket under **${bucket}**.`,
    ``,
  ].filter(Boolean).join('\n');

  fs.writeFileSync(path.join(claudeDir, filename), md, 'utf8');
  if (targetDept !== 'claude') {
    const otherDir = path.join(commRoot, `to-${targetDept}`);
    fs.mkdirSync(otherDir, { recursive: true });
    fs.writeFileSync(path.join(otherDir, filename), md, 'utf8');
  }

  const pendFile = path.join(cfg.dataDir, 'docket-pending.json');
  const store = readJsonSafe(pendFile, { items: [] });
  if (!Array.isArray(store.items)) store.items = [];
  const rec = {
    id: `REQ-${uniq.toUpperCase().slice(0, 4)}`,
    title,
    body: detail,
    owner,
    bucket,
    stamp,
    targetFile: `to-claude/${filename}`,
    createdAt: new Date().toISOString(),
  };
  store.items.unshift(rec);
  writeJsonAtomic(pendFile, store);
  docketCache = { key: '', data: null };
  return rec;
}

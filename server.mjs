import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadConfig, getPublicConfig } from './config.mjs';
import { createDemoStore } from './demo-data.mjs';
import { loadOrCreateVapidKeys, sendWebPush } from './push.mjs';
import { getLiveSessionsOverview, getLiveSessionDetail } from './session-reader.mjs';
import { getSystemData, warmSystemData, performLlmUsageAction } from './system-data.mjs';
import { getDocketData, requestDocketAdd } from './docket-module.mjs';
import { getLaunchChecklist, updateLaunchChecklist } from './launch-checklist.mjs';
import { sortCallItems } from './public/call-sort.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(__dirname, 'public');
const cfg = loadConfig(__dirname);
const DEMO = cfg.demoMode ? createDemoStore(cfg) : null;

const DATA_DIR = cfg.dataDir;
const COMM_ROOT = cfg.resolvedPaths.commRoot;
const AGENTS = (cfg.agents || []).map((a) => a.id);
if (!AGENTS.length) AGENTS.push('claude', 'codex', 'antigravity');

const DECISIONS_FILE = path.join(DATA_DIR, 'decisions.json');
const AGENT_CALLS_FILE = path.join(DATA_DIR, 'agent-calls.json');
const DECISIONS_MD_FILE = path.join(DATA_DIR, 'DECISIONS_LOG.md');
const INBOXES_FILE = path.join(DATA_DIR, 'agent-inboxes.json');
const VAPID_KEYS_FILE = path.join(DATA_DIR, 'vapid-keys.json');
const PUSH_SUBS_FILE = path.join(DATA_DIR, 'push-subscriptions.json');
const PUSH_STATE_FILE = path.join(DATA_DIR, 'push-state.json');
const SESSION_REPLIES_FILE = path.join(DATA_DIR, 'session-replies.json');
const ALERTS_NOTIFY_FILE = path.join(COMM_ROOT, 'alerts-notify.jsonl');
const ALERTS_DEADMAN_MS = (cfg.limits?.alertsDeadmanMin || 10) * 60 * 1000;

const OPS_PASSWORD = process.env.OPS_PASSWORD || '';
const validSessions = new Set();

if (!cfg.demoMode) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

function readTextSafe(p) {
  try { return fs.readFileSync(p, 'utf8'); } catch { return null; }
}
function readJsonSafe(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}
function writeJsonAtomic(p, data) {
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = `${p}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, p);
}

function parseCookies(req) {
  const header = req.headers.cookie || '';
  const out = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx > 0) out[part.slice(0, idx).trim()] = decodeURIComponent(part.slice(idx + 1).trim());
  }
  return out;
}

function isAuthed(req) {
  if (!OPS_PASSWORD) return true;
  const cookies = parseCookies(req);
  return Boolean(cookies.ops_session && validSessions.has(cookies.ops_session));
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req, maxBytes = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > maxBytes) { reject(new Error('Body too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        const raw = Buffer.concat(chunks).toString('utf8');
        resolve(raw ? JSON.parse(raw) : {});
      } catch {
        reject(new Error('Invalid JSON body'));
      }
    });
    req.on('error', reject);
  });
}

// ---- Calls & Holds Parser ----
function extractOptionsArray(optionsText) {
  if (!optionsText) return [];
  const results = [];
  const regex = /\(([a-zA-Z0-9])\)\s*([^;()]+(?:\([^)]*\)[^;()]*)*)/g;
  let m;
  while ((m = regex.exec(optionsText)) !== null) {
    const key = m[1].toUpperCase();
    const label = m[2].trim().replace(/[.;]\s*$/, '');
    if (label && !results.some((r) => r.key === key)) results.push({ key, label });
  }
  return results;
}

function parseCallsFile() {
  const filePath = cfg.resolvedPaths.callsFile;
  const text = filePath ? readTextSafe(filePath) : null;
  if (!text) return [];
  const blocks = text.split(/^##\s+/m).slice(1);
  const items = [];
  for (const block of blocks) {
    const lines = block.split(/\r?\n/);
    const header = (lines[0] || '').trim();
    const hm = header.match(/^([^\s(]+)\s*(?:\(([^)]+)\))?/);
    if (!hm) continue;
    const id = hm[1].trim();
    const metaRaw = (hm[2] || '').trim();
    const kindMatch = metaRaw.match(/^(waiting|held|calls?|critic)/i);
    let kind = kindMatch ? kindMatch[1].toLowerCase() : 'call';
    if (kind === 'calls') kind = 'call';
    const dateMatch = id.match(/^(\d{4}-\d{2}-\d{2})/);
    const date = dateMatch ? dateMatch[1] : '';

    const fields = { what: [], why: [], options: [], pick: [], refs: [] };
    let activeField = null;
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim()) continue;
      const fm = line.match(/^-\s+\*\*([^*]+?):\*\*\s*(.*)$/);
      if (fm) {
        const key = fm[1].trim().toLowerCase();
        const val = fm[2].trim();
        if (key === 'what') { activeField = 'what'; fields.what.push(val); }
        else if (key.startsWith('why')) { activeField = 'why'; fields.why.push(val); }
        else if (key.startsWith('options')) { activeField = 'options'; fields.options.push(val); }
        else if (key.startsWith('pick')) { activeField = 'pick'; fields.pick.push(val); }
        else if (key === 'refs') { activeField = 'refs'; fields.refs.push(val); }
      } else if (activeField) {
        fields[activeField].push(line.trim());
      }
    }
    const options = fields.options.join('\n').trim();
    items.push({
      id,
      date,
      kind,
      title: id.replace(/^\d{4}-\d{2}-\d{2}-/, '').replace(/-/g, ' '),
      what: fields.what.join('\n').trim(),
      why: fields.why.join('\n').trim(),
      options,
      parsedOptions: extractOptionsArray(options),
      pick: fields.pick.join('\n').trim(),
      refs: fields.refs.join('; ').trim(),
      sourceAgent: 'file',
    });
  }
  return items;
}

function getMergedCalls() {
  const fromMd = parseCallsFile();
  const custom = readJsonSafe(AGENT_CALLS_FILE, { calls: [] }).calls || [];
  const decisions = readJsonSafe(DECISIONS_FILE, {});
  const byId = new Map();
  for (const c of [...fromMd, ...custom]) {
    byId.set(c.id, { ...c, decision: decisions[c.id] || null });
  }
  return sortCallItems([...byId.values()], 'newest');
}

function regenerateDecisionsMarkdown() {
  const calls = getMergedCalls();
  const lines = [`# ${cfg.console.ownerName} Decisions Log`, '', `Updated: ${new Date().toISOString()}`, ''];
  for (const c of calls) {
    if (!c.decision) continue;
    lines.push(`## ${c.title} (\`${c.id}\`)`);
    lines.push(`- **Choice:** ${c.decision.choice || 'Note only'}`);
    if (c.decision.note) lines.push(`- **Note:** ${c.decision.note}`);
    lines.push(`- **Decided:** ${c.decision.decidedAt || ''}`, '');
  }
  const md = lines.join('\n');
  fs.writeFileSync(DECISIONS_MD_FILE, md, 'utf8');
  return md;
}

// ---- Agent Inboxes ----
function loadInboxes() {
  const fallback = { agents: {} };
  for (const a of AGENTS) fallback.agents[a] = { items: [] };
  const raw = readJsonSafe(INBOXES_FILE, fallback);
  if (!raw.agents) raw.agents = {};
  for (const a of AGENTS) {
    if (!raw.agents[a]) raw.agents[a] = { items: [] };
  }
  return raw;
}

function saveInboxes(data) {
  writeJsonAtomic(INBOXES_FILE, data);
  for (const [agent, box] of Object.entries(data.agents || {})) {
    const mdLines = [`# Inbox: ${agent.toUpperCase()}`, '', `Updated: ${new Date().toISOString()}`, ''];
    for (const it of box.items || []) {
      const boxMark = it.status === 'done' ? '[x]' : '[ ]';
      mdLines.push(`- ${boxMark} **${it.title}** (${it.priority || 'normal'} · ${it.kind || 'task'}) — ${it.body || ''}`);
    }
    fs.writeFileSync(path.join(DATA_DIR, `INBOX_${agent.toUpperCase()}.md`), mdLines.join('\n') + '\n', 'utf8');
  }
}

// ---- Watchers & Alerts ----
function listMdRecursive(dir) {
  const out = [];
  if (!dir || !fs.existsSync(dir)) return out;
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    let entries = [];
    try { entries = fs.readdirSync(cur, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (e.name.startsWith('.')) continue;
      const full = path.join(cur, e.name);
      if (e.isDirectory()) stack.push(full);
      else if (e.name.endsWith('.md')) out.push(full);
    }
  }
  return out;
}

function getWatchersStatus() {
  const ALIVE_MS = 3 * 60_000;
  const result = {};
  for (const dept of AGENTS) {
    const seenPath = path.join(COMM_ROOT, `to-${dept}`, '.seen.json');
    const alivePath = path.join(COMM_ROOT, `to-${dept}`, '.alive');
    const seen = readJsonSafe(seenPath, {});

    const files = [
      ...listMdRecursive(path.join(COMM_ROOT, `to-${dept}`)),
      ...listMdRecursive(path.join(COMM_ROOT, 'broadcast')),
    ];
    const pendingFiles = [];
    for (const full of files) {
      try {
        const rel = path.relative(COMM_ROOT, full);
        const hash = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
        if (seen[rel] !== hash) pendingFiles.push({ rel, mtime: fs.statSync(full).mtimeMs });
      } catch { /* ignore */ }
    }

    let lastBeatAt = null, alive = false, beatAgeMin = null;
    try {
      const aliveJson = JSON.parse(fs.readFileSync(alivePath, 'utf8'));
      lastBeatAt = aliveJson.at || null;
      const ageMs = Date.now() - Date.parse(lastBeatAt);
      alive = ageMs <= ALIVE_MS;
      beatAgeMin = Math.round(ageMs / 60_000);
    } catch { alive = false; }

    const oldestMin = pendingFiles.length
      ? Math.round((Date.now() - Math.min(...pendingFiles.map((f) => f.mtime))) / 60_000)
      : 0;

    let lastHandled = null;
    try {
      const lines = (readTextSafe(path.join(COMM_ROOT, `to-${dept}`, '.handled.jsonl')) || '').trim().split('\n').filter(Boolean);
      if (lines.length) {
        const parsed = JSON.parse(lines[lines.length - 1]);
        lastHandled = { rel: parsed.rel || '', at: parsed.at || '', how: parsed.how || '' };
      }
    } catch { /* ignore */ }

    result[dept] = {
      dept,
      pending: pendingFiles.length,
      oldestMin,
      alive,
      lastBeatAt,
      beatAgeMin,
      alert: pendingFiles.length > 0 && !alive,
      stalled: pendingFiles.length > 0 && alive && oldestMin >= 5,
      owedCount: 0,
      overdueOwedCount: 0,
      owedItems: [],
      heldCount: 0,
      heldItems: [],
      lastHandled,
      pendingFiles: pendingFiles.map((f) => f.rel).slice(0, 10),
    };
  }
  return result;
}

function getAlerts() {
  const alertsPath = path.join(COMM_ROOT, 'alerts.json');
  const data = readJsonSafe(alertsPath, null);
  if (!data) return { updatedAt: null, items: [] };
  const items = Array.isArray(data.items) ? [...data.items] : [];
  const updatedMs = data.updatedAt ? Date.parse(data.updatedAt) : NaN;
  const ageMs = Number.isFinite(updatedMs) ? Date.now() - updatedMs : Infinity;
  if (Number.isFinite(updatedMs) && ageMs > ALERTS_DEADMAN_MS) {
    items.unshift({
      id: 'deadman:alerts-job',
      dept: 'system',
      kind: 'deadman',
      since: `${Math.max(10, Math.floor(ageMs / 60000))} min`,
      text: 'Alerts job stopped: periodic checks have not reported in.',
    });
  }
  return { updatedAt: data.updatedAt || null, items };
}

// ---- LLM Comm Threads ----
function detectSender(text, filename = '') {
  const fromM = String(text || '').match(/^From:\s*([^\n]+)/im);
  const hint = `${fromM ? fromM[1] : ''} ${filename}`.toLowerCase();
  if (hint.includes('claude')) return { sender: 'claude', senderLabel: 'Claude' };
  if (hint.includes('codex')) return { sender: 'codex', senderLabel: 'Codex' };
  if (hint.includes('antigravity')) return { sender: 'antigravity', senderLabel: 'Antigravity' };
  return { sender: 'owner', senderLabel: cfg.console.ownerName || 'Operator' };
}

function stripProtocolHeaders(text) {
  return String(text || '').replace(/^(?:From|To|Date|Re|Status|Source|Needs[^:]*):[^\n]*\n?/gim, '').trim();
}

function getLlmCommThreads() {
  const threads = [];
  const channels = ['broadcast', ...AGENTS.map((a) => `to-${a}`)];
  for (const ch of channels) {
    const dir = path.join(COMM_ROOT, ch);
    if (!fs.existsSync(dir)) continue;
    for (const full of listMdRecursive(dir)) {
      const rel = path.relative(COMM_ROOT, full);
      const st = fs.statSync(full);
      const raw = readTextSafe(full) || '';
      const reM = raw.match(/^Re:\s*(.+)$/im);
      const h1M = raw.match(/^#\s+(.+)$/m);
      const title = (reM?.[1] || h1M?.[1] || path.basename(full, '.md')).trim();
      const { sender, senderLabel } = detectSender(raw, path.basename(full));
      const cat = ch === 'broadcast' ? (/discussion/i.test(rel) ? 'discussions' : 'projects') : 'mail';
      threads.push({
        id: crypto.createHash('sha1').update(rel).digest('hex').slice(0, 12),
        category: cat,
        title,
        channel: ch,
        file: rel,
        mtime: st.mtime.toISOString(),
        messages: [{ sender, senderLabel, ts: st.mtime.toISOString(), text: stripProtocolHeaders(raw) || raw }],
      });
    }
  }
  threads.sort((a, b) => b.mtime.localeCompare(a.mtime));
  return {
    updatedAt: new Date().toISOString(),
    categoryCounts: {
      discussions: threads.filter((t) => t.category === 'discussions').length,
      projects: threads.filter((t) => t.category === 'projects').length,
      mail: threads.filter((t) => t.category === 'mail').length,
    },
    threads: threads.slice(0, 120),
  };
}

// ---- Docs & Handoffs ----
function listDocsLibrary() {
  const docsDir = cfg.resolvedPaths.docsDir;
  if (!docsDir || !fs.existsSync(docsDir)) return { markdownDocs: [] };
  const markdownDocs = [];
  for (const full of listMdRecursive(docsDir)) {
    const rel = path.relative(docsDir, full);
    const st = fs.statSync(full);
    markdownDocs.push({ file: rel, label: rel, sizeKB: Math.max(1, Math.round(st.size / 1024)) });
  }
  markdownDocs.sort((a, b) => a.label.localeCompare(b.label));
  return { markdownDocs };
}

function getHandoffsByAgent() {
  const out = { claude: [], codex: [], antigravity: [] };
  const dir = cfg.resolvedPaths.handoffsDir;
  if (!dir || !fs.existsSync(dir)) return out;
  for (const full of listMdRecursive(dir)) {
    const name = path.basename(full);
    const raw = readTextSafe(full) || '';
    const st = fs.statSync(full);
    const lower = `${name} ${raw.slice(0, 300)}`.toLowerCase();
    const agent = lower.includes('codex') ? 'codex' : (lower.includes('antigravity') ? 'antigravity' : 'claude');
    const titleM = raw.match(/^#\s+(.+)$/m);
    const dateM = name.match(/(202\d-\d{2}-\d{2})/);
    out[agent].push({
      id: crypto.createHash('sha1').update(full).digest('hex').slice(0, 10),
      title: titleM ? titleM[1].trim() : name,
      date: dateM ? dateM[1] : st.mtime.toISOString().slice(0, 10),
      file: path.relative(cfg.resolvedPaths.repoRoot || dir, full),
      preview: raw.replace(/^#[^\n]*\n/, '').trim().slice(0, 180),
      content: raw,
    });
  }
  for (const k of Object.keys(out)) out[k].sort((a, b) => b.date.localeCompare(a.date));
  return out;
}

// ---- Web Push ----
const VAPID_KEYS = cfg.demoMode
  ? { publicKey: 'DEMO_MODE_PUBLIC_KEY', subject: cfg.console.vapidSubject }
  : loadOrCreateVapidKeys(VAPID_KEYS_FILE, cfg.console.vapidSubject);

function loadPushSubscriptions() {
  const raw = readJsonSafe(PUSH_SUBS_FILE, { subscriptions: [] });
  return Array.isArray(raw?.subscriptions) ? raw.subscriptions : [];
}
function savePushSubscriptions(subscriptions) {
  writeJsonAtomic(PUSH_SUBS_FILE, { updatedAt: new Date().toISOString(), subscriptions });
}

async function sendPushToSubscriptions(payloadObj, options = {}) {
  if (cfg.demoMode) return { sent: 0, failed: 0, dropped: 0, results: [] };
  const subs = loadPushSubscriptions();
  const targets = options.onlyEndpoint ? subs.filter((s) => s.endpoint === options.onlyEndpoint) : subs;
  if (!targets.length) return { sent: 0, failed: 0, dropped: 0, results: [] };

  let sent = 0, failed = 0;
  const droppedEndpoints = new Set();
  const results = [];
  for (const sub of targets) {
    try {
      const r = await sendWebPush(sub, payloadObj, VAPID_KEYS, { ttl: options.ttl ?? 86400, urgency: options.urgency || 'high' });
      if (r.ok) { sent++; sub.lastSuccessAt = new Date().toISOString(); results.push({ id: sub.id, ok: true, status: r.status }); }
      else if (r.gone) { droppedEndpoints.add(sub.endpoint); results.push({ id: sub.id, ok: false, status: r.status, dropped: true }); }
      else { failed++; results.push({ id: sub.id, ok: false, status: r.status, error: r.body }); }
    } catch (err) {
      failed++;
      results.push({ id: sub.id, ok: false, error: err.message });
    }
  }
  savePushSubscriptions(subs.filter((s) => !droppedEndpoints.has(s.endpoint)));
  return { sent, failed, dropped: droppedEndpoints.size, results };
}

async function dispatchPendingAlerts() {
  if (cfg.demoMode || !fs.existsSync(ALERTS_NOTIFY_FILE)) return;
  const raw = readTextSafe(ALERTS_NOTIFY_FILE) || '';
  const entries = raw.split(/\r?\n/).filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter((e) => e && typeof e.n === 'number');
  entries.sort((a, b) => a.n - b.n);
  const state = readJsonSafe(PUSH_STATE_FILE, { lastSentN: entries.length ? entries[entries.length - 1].n : 0 });
  const pending = entries.filter((e) => e.n > state.lastSentN);
  for (const entry of pending) {
    await sendPushToSubscriptions({
      title: entry.title || cfg.console.name,
      body: entry.body || '',
      alertId: entry.alertId || '',
      dept: entry.dept || '',
      tag: entry.alertId || 'ops-alert',
      url: '/#alerts',
    }, { urgency: entry.type === 'cleared' ? 'normal' : 'high' });
    state.lastSentN = entry.n;
    writeJsonAtomic(PUSH_STATE_FILE, state);
  }
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
};

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`);
    const pathname = url.pathname;

    if (req.method === 'GET' && pathname === '/api/config') {
      return sendJson(res, 200, getPublicConfig(cfg));
    }

    if (req.method === 'GET' && pathname === '/api/auth-status') {
      return sendJson(res, 200, { required: Boolean(OPS_PASSWORD), authed: isAuthed(req) });
    }

    if (req.method === 'POST' && pathname === '/api/login') {
      const body = await readBody(req);
      if (!OPS_PASSWORD || body.password === OPS_PASSWORD) {
        const token = crypto.randomBytes(24).toString('hex');
        validSessions.add(token);
        res.writeHead(200, {
          'Content-Type': 'application/json',
          'Set-Cookie': `ops_session=${token}; HttpOnly; SameSite=Lax; Path=/`,
        });
        return res.end(JSON.stringify({ ok: true }));
      }
      return sendJson(res, 401, { error: 'Invalid password' });
    }

    if (pathname.startsWith('/api/') && !isAuthed(req)) {
      return sendJson(res, 401, { error: 'Authentication required' });
    }

    if (req.method === 'GET' && pathname === '/manifest.webmanifest') {
      const manifest = {
        name: cfg.console.name,
        short_name: cfg.console.shortName,
        description: 'Zero-dependency multi-agent Operations Console & live alerts.',
        start_url: '/#alerts',
        scope: '/',
        display: 'standalone',
        background_color: '#0b1020',
        theme_color: '#0b1020',
        icons: [
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
        ],
      };
      res.writeHead(200, { 'Content-Type': 'application/manifest+json; charset=utf-8' });
      return res.end(JSON.stringify(manifest, null, 2));
    }

    // ---- API Routes ----
    if (req.method === 'GET' && pathname === '/api/state') {
      if (DEMO) return sendJson(res, 200, DEMO.getState());
      const calls = getMergedCalls();
      const inboxes = loadInboxes();
      const openInstructions = Object.values(inboxes.agents).reduce((s, a) => s + (a.items || []).filter((i) => i.status !== 'done').length, 0);
      let version = '0.1.0';
      if (cfg.resolvedPaths.packageJsonPath) {
        const pkg = readJsonSafe(cfg.resolvedPaths.packageJsonPath, {});
        if (pkg.version) version = pkg.version;
      }
      return sendJson(res, 200, {
        updatedAt: new Date().toISOString(),
        demoMode: false,
        meta: { version, ownerName: cfg.console.ownerName },
        counts: {
          unseen: calls.filter((c) => !c.decision).length,
          waiting: calls.filter((c) => c.kind === 'waiting' && !c.decision).length,
          held: calls.filter((c) => c.kind === 'held' && !c.decision).length,
          answered: calls.filter((c) => Boolean(c.decision)).length,
          totalCalls: calls.length,
          openInstructions,
        },
        calls,
        inboxes,
        watchers: getWatchersStatus(),
        alerts: getAlerts(),
        docs: listDocsLibrary(),
      });
    }

    if (req.method === 'GET' && pathname === '/api/system-data') {
      if (DEMO) return sendJson(res, 200, DEMO.getSystemData());
      const force = url.searchParams.get('refresh') === '1';
      const ov = getLiveSessionsOverview({ windowHours: 24, sessionFilters: cfg.resolvedPaths.sessionFilters });
      const data = await getSystemData({
        cfg,
        pushSubCount: loadPushSubscriptions().length,
        activeSessions24h: { total: ov.totalSessions, ...ov.countsByDept },
        force,
      });
      return sendJson(res, 200, data);
    }

    if (req.method === 'POST' && pathname === '/api/llm-usage-action') {
      const body = await readBody(req);
      if (DEMO) return sendJson(res, 200, DEMO.performUsageAction(body));
      performLlmUsageAction({ dataDir: DATA_DIR, body });
      const systemData = await getSystemData({ cfg, pushSubCount: loadPushSubscriptions().length, force: true });
      return sendJson(res, 200, { ok: true, systemData });
    }

    if (req.method === 'GET' && pathname === '/api/live-sessions') {
      const windowHours = Number(url.searchParams.get('window') || 24);
      const dept = url.searchParams.get('dept') || 'all';
      const force = url.searchParams.get('refresh') === '1';
      if (DEMO) return sendJson(res, 200, DEMO.getLiveSessionsOverview({ windowHours, dept }));
      return sendJson(res, 200, getLiveSessionsOverview({ windowHours, dept, sessionFilters: cfg.resolvedPaths.sessionFilters, force }));
    }

    if (req.method === 'GET' && pathname === '/api/live-session') {
      const id = url.searchParams.get('id') || '';
      const bucket = url.searchParams.get('bucket') || 'key';
      const collapse = url.searchParams.get('collapse') !== '0';
      const limit = Number(url.searchParams.get('limit') || 150);
      const detail = DEMO
        ? DEMO.getLiveSessionDetail(id, { bucket, collapse })
        : getLiveSessionDetail(id, { bucket, collapse, limit, sessionFilters: cfg.resolvedPaths.sessionFilters });
      return detail ? sendJson(res, 200, detail) : sendJson(res, 404, { error: 'Session not found' });
    }

    if (req.method === 'GET' && pathname === '/api/live-session-replies') {
      if (DEMO) return sendJson(res, 200, DEMO.getSessionReplies());
      return sendJson(res, 200, { replies: readJsonSafe(SESSION_REPLIES_FILE, {}) });
    }

    if (req.method === 'POST' && pathname === '/api/live-session-reply') {
      const body = await readBody(req);
      if (DEMO) return sendJson(res, 200, DEMO.addSessionReply(body));
      const dept = AGENTS.includes(body.dept) ? body.dept : 'claude';
      const text = String(body.text || '').trim();
      if (!text) return sendJson(res, 400, { error: 'Reply text is required' });
      const uniq = crypto.randomBytes(3).toString('hex');
      const stamp = new Date().toISOString().slice(0, 16).replace('T', ' ');
      const filename = `${stamp.slice(0, 10)}_${stamp.slice(11, 16).replace(':', '')}_from-operator_reply-${uniq}.md`;
      const targetDir = path.join(COMM_ROOT, `to-${dept}`);
      fs.mkdirSync(targetDir, { recursive: true });
      const md = [
        `From: ${cfg.console.ownerName}`,
        `To: ${dept}`,
        `Date: ${stamp}`,
        `Re: Reply to ${body.sessionTitle || 'Session'} - ${body.messageHeadline || ''}`,
        `Source: ${cfg.console.name} (Live Feed)`,
        '',
        text,
        '',
      ].join('\n');
      fs.writeFileSync(path.join(targetDir, filename), md, 'utf8');
      const store = readJsonSafe(SESSION_REPLIES_FILE, {});
      const key = `${body.sessionId}:${body.messageId}`;
      if (!store[key]) store[key] = [];
      const rec = { id: uniq, text, stamp, file: `to-${dept}/${filename}` };
      store[key].push(rec);
      writeJsonAtomic(SESSION_REPLIES_FILE, store);
      return sendJson(res, 200, { ok: true, record: rec, replies: store });
    }

    if (req.method === 'GET' && pathname === '/api/docket') {
      if (DEMO) return sendJson(res, 200, DEMO.getDocket());
      return sendJson(res, 200, getDocketData({ cfg, force: url.searchParams.get('refresh') === '1' }));
    }

    if (req.method === 'POST' && pathname === '/api/docket-add') {
      const body = await readBody(req);
      if (DEMO) return sendJson(res, 200, DEMO.addDocket(body));
      const record = requestDocketAdd({ cfg, body });
      return sendJson(res, 200, { ok: true, record, docket: getDocketData({ cfg, force: true }) });
    }

    if (req.method === 'GET' && pathname === '/api/launch-checklist') {
      if (DEMO) return sendJson(res, 200, DEMO.getChecklist());
      const sd = await getSystemData({ cfg, pushSubCount: loadPushSubscriptions().length });
      return sendJson(res, 200, getLaunchChecklist({ cfg, translations: sd.translations, bundle: sd.heavy?.bundle, git: sd.git }));
    }

    if (req.method === 'POST' && pathname === '/api/launch-checklist') {
      const body = await readBody(req);
      if (DEMO) return sendJson(res, 200, DEMO.updateChecklist(body));
      updateLaunchChecklist({ dataDir: DATA_DIR, body });
      const sd = await getSystemData({ cfg, pushSubCount: loadPushSubscriptions().length });
      return sendJson(res, 200, { ok: true, checklist: getLaunchChecklist({ cfg, translations: sd.translations, bundle: sd.heavy?.bundle, git: sd.git }) });
    }

    if (req.method === 'GET' && pathname === '/api/llm-comm') {
      if (DEMO) return sendJson(res, 200, DEMO.getComm());
      return sendJson(res, 200, getLlmCommThreads());
    }

    if (req.method === 'POST' && pathname === '/api/llm-comm-reply') {
      const body = await readBody(req);
      if (DEMO) return sendJson(res, 200, DEMO.addCommReply(body));
      const text = String(body.text || '').trim();
      if (!text) return sendJson(res, 400, { error: 'Message text is required' });
      const rel = String(body.file || '').replace(/^\/+/, '');
      const full = path.resolve(COMM_ROOT, rel);
      if (!full.startsWith(path.resolve(COMM_ROOT)) || !fs.existsSync(full)) {
        return sendJson(res, 400, { error: 'Invalid thread file' });
      }
      const appendBlock = `\n\n---\n**${cfg.console.ownerName}** (${new Date().toISOString().slice(0, 16).replace('T', ' ')}):\n${text}\n`;
      fs.appendFileSync(full, appendBlock, 'utf8');
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'POST' && pathname === '/api/decision') {
      const body = await readBody(req);
      if (DEMO) return sendJson(res, 200, DEMO.saveDecision(body));
      const decisions = readJsonSafe(DECISIONS_FILE, {});
      if (body.clear) delete decisions[body.id];
      else decisions[body.id] = { choice: body.choice || '', note: body.note || '', decidedAt: new Date().toISOString() };
      writeJsonAtomic(DECISIONS_FILE, decisions);
      regenerateDecisionsMarkdown();
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'POST' && pathname === '/api/agent-call') {
      const body = await readBody(req);
      if (DEMO) return sendJson(res, 200, DEMO.addCall(body));
      const store = readJsonSafe(AGENT_CALLS_FILE, { calls: [] });
      const dateStr = new Date().toISOString().slice(0, 10);
      const slug = String(body.title || 'call').toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32);
      const id = `${dateStr}-${slug}-${crypto.randomBytes(2).toString('hex')}`;
      store.calls.unshift({
        id,
        date: new Date().toISOString().slice(0, 16).replace('T', ' '),
        kind: body.kind || 'waiting',
        title: String(body.title || 'New Call').trim(),
        what: String(body.what || '').trim(),
        why: String(body.why || '').trim(),
        options: String(body.options || '').trim(),
        parsedOptions: extractOptionsArray(body.options || ''),
        pick: String(body.pick || '').trim(),
        refs: '',
        sourceAgent: body.sourceAgent || 'operator',
      });
      writeJsonAtomic(AGENT_CALLS_FILE, store);
      return sendJson(res, 200, { ok: true, id });
    }

    if (req.method === 'GET' && pathname === '/api/export-decisions') {
      const md = DEMO ? DEMO.exportDecisions() : regenerateDecisionsMarkdown();
      res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end(md);
    }

    if (req.method === 'POST' && pathname === '/api/inbox') {
      const body = await readBody(req);
      if (DEMO) return sendJson(res, 200, DEMO.mutateInbox(body));
      const data = loadInboxes();
      if (body.action === 'toggle-done') {
        const it = data.agents?.[body.agent]?.items?.find((x) => x.id === body.id);
        if (it) it.status = it.status === 'done' ? 'open' : 'done';
        saveInboxes(data);
        return sendJson(res, 200, { ok: true });
      }
      const targets = body.target === 'all' ? AGENTS : [body.target || 'claude'];
      for (const t of targets) {
        if (!data.agents[t]) data.agents[t] = { items: [] };
        data.agents[t].items.unshift({
          id: `inb-${crypto.randomBytes(4).toString('hex')}`,
          title: String(body.title || '').trim(),
          body: String(body.body || '').trim(),
          kind: body.kind || 'task',
          priority: body.priority || 'normal',
          status: 'open',
          createdAt: new Date().toISOString(),
        });
      }
      saveInboxes(data);
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'GET' && pathname === '/api/pulse') {
      if (DEMO) return sendJson(res, 200, DEMO.getPulse());
      return sendJson(res, 200, { updatedAt: new Date().toISOString(), handoffsByAgent: getHandoffsByAgent() });
    }

    if (req.method === 'GET' && pathname === '/api/doc') {
      const file = url.searchParams.get('file') || '';
      if (DEMO) {
        const content = DEMO.getDoc(file);
        return content ? sendJson(res, 200, { file, content }) : sendJson(res, 404, { error: 'Doc not found' });
      }
      const docsDir = cfg.resolvedPaths.docsDir;
      const full = docsDir ? path.resolve(docsDir, file) : '';
      if (!docsDir || !full.startsWith(path.resolve(docsDir)) || !fs.existsSync(full)) {
        return sendJson(res, 404, { error: 'Doc not found' });
      }
      return sendJson(res, 200, { file, content: readTextSafe(full) || '' });
    }

    // ---- Web Push Endpoints ----
    if (req.method === 'GET' && pathname === '/api/push/status') {
      const subs = cfg.demoMode ? [] : loadPushSubscriptions();
      return sendJson(res, 200, {
        demoMode: cfg.demoMode,
        publicKey: VAPID_KEYS.publicKey,
        subscriptionCount: subs.length,
      });
    }

    if (req.method === 'POST' && pathname === '/api/push/subscribe') {
      if (cfg.demoMode) return sendJson(res, 200, { ok: true, demoMode: true });
      const body = await readBody(req);
      const sub = body.subscription || body;
      if (!sub?.endpoint || !sub?.keys?.p256dh || !sub?.keys?.auth) {
        return sendJson(res, 400, { error: 'Invalid push subscription' });
      }
      const subs = loadPushSubscriptions().filter((s) => s.endpoint !== sub.endpoint);
      subs.push({
        id: crypto.createHash('sha1').update(sub.endpoint).digest('hex').slice(0, 10),
        endpoint: sub.endpoint,
        keys: sub.keys,
        userAgent: String(req.headers['user-agent'] || '').slice(0, 120),
        createdAt: new Date().toISOString(),
      });
      savePushSubscriptions(subs);
      return sendJson(res, 200, { ok: true, subscriptionCount: subs.length });
    }

    if (req.method === 'POST' && pathname === '/api/push/unsubscribe') {
      if (cfg.demoMode) return sendJson(res, 200, { ok: true });
      const body = await readBody(req);
      const subs = loadPushSubscriptions().filter((s) => s.endpoint !== body.endpoint);
      savePushSubscriptions(subs);
      return sendJson(res, 200, { ok: true, subscriptionCount: subs.length });
    }

    if (req.method === 'POST' && pathname === '/api/push/test') {
      if (cfg.demoMode) return sendJson(res, 200, { ok: true, sent: 1, demoMode: true });
      const body = await readBody(req).catch(() => ({}));
      const out = await sendPushToSubscriptions({
        title: `${cfg.console.name} — Test Alert`,
        body: 'Web Push alerts are active and working.',
        tag: 'ops-test',
        url: '/#alerts',
      }, { onlyEndpoint: body.endpoint || null, urgency: 'high' });
      return sendJson(res, 200, { ok: true, ...out });
    }

    // ---- Static Files ----
    const rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '');
    const filePath = path.resolve(PUBLIC_DIR, rel);
    if (!filePath.startsWith(PUBLIC_DIR) || !fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      return res.end('Not found');
    }
    const ext = path.extname(filePath).toLowerCase();
    const headers = {
      'Content-Type': MIME[ext] || 'application/octet-stream',
      'Cache-Control': ext === '.html' || pathname === '/sw.js' ? 'no-cache' : 'public, max-age=300',
    };
    if (pathname === '/sw.js') headers['Service-Worker-Allowed'] = '/';
    res.writeHead(200, headers);
    fs.createReadStream(filePath).pipe(res);
  } catch (err) {
    console.error('[server]', err);
    if (!res.headersSent) sendJson(res, 500, { error: err.message || 'Internal error' });
  }
});

const MAX_PORT_ATTEMPTS = 20;
let activePort = cfg.console.port;
let portAttempts = 0;

server.on('error', (err) => {
  if (err && err.code === 'EADDRINUSE' && portAttempts < MAX_PORT_ATTEMPTS) {
    const busyPort = activePort;
    activePort += 1;
    portAttempts += 1;
    console.warn(`[${cfg.console.name}] Port ${busyPort} is already in use; trying ${activePort}...`);
    server.listen(activePort, cfg.console.host);
    return;
  }
  console.error(`[${cfg.console.name}] Server error:`, err);
  process.exit(1);
});

server.on('listening', () => {
  const modeLabel = cfg.demoMode ? 'DEMO MODE' : (cfg.configFound ? 'CONFIGURED' : 'DEFAULT CONFIG');
  console.log(`[${cfg.console.name}] Listening on http://${cfg.console.host}:${activePort} (${modeLabel})`);
  if (!cfg.demoMode) {
    warmSystemData(cfg);
    setInterval(() => dispatchPendingAlerts().catch(() => {}), 60_000);
  }
});

server.listen(activePort, cfg.console.host);

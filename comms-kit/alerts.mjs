#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../config.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cfg = loadConfig(path.resolve(__dirname, '..'));
const COMM_ROOT = cfg.resolvedPaths.commRoot;
const AGENTS = (cfg.agents || []).map((a) => a.id);
const ALIVE_MS = 3 * 60_000;
const STALL_MS = 5 * 60_000;

function readJsonSafe(p, fallback) {
  try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return fallback; }
}

function listMdRecursive(dir) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    for (const e of fs.readdirSync(cur, { withFileTypes: true })) {
      if (e.name.startsWith('.')) continue;
      const full = path.join(cur, e.name);
      if (e.isDirectory()) stack.push(full);
      else if (e.name.endsWith('.md')) out.push(full);
    }
  }
  return out;
}

function evaluateAlerts() {
  fs.mkdirSync(COMM_ROOT, { recursive: true });
  const now = Date.now();
  const items = [];

  for (const dept of AGENTS) {
    const deptDir = path.join(COMM_ROOT, `to-${dept}`);
    const aliveData = readJsonSafe(path.join(deptDir, '.alive'), null);
    const seen = readJsonSafe(path.join(deptDir, '.seen.json'), {});
    const beatMs = aliveData?.at ? Date.parse(aliveData.at) : NaN;
    const alive = Number.isFinite(beatMs) && (now - beatMs) <= ALIVE_MS;

    const files = [...listMdRecursive(deptDir), ...listMdRecursive(path.join(COMM_ROOT, 'broadcast'))];
    const pending = [];
    for (const full of files) {
      const rel = path.relative(COMM_ROOT, full);
      const hash = crypto.createHash('sha256').update(fs.readFileSync(full)).digest('hex');
      if (seen[rel] !== hash) pending.push({ rel, mtimeMs: fs.statSync(full).mtimeMs });
    }

    if (pending.length > 0 && !alive) {
      items.push({
        id: `offline:${dept}`,
        dept,
        kind: 'offline',
        since: `${Math.round((now - Math.min(...pending.map((p) => p.mtimeMs))) / 60_000)}m`,
        text: `${dept} watcher is offline with ${pending.length} unread message(s).`,
      });
    } else if (pending.length > 0) {
      const oldestMs = Math.min(...pending.map((p) => p.mtimeMs));
      if (now - oldestMs >= STALL_MS) {
        items.push({
          id: `stalled:${dept}`,
          dept,
          kind: 'stalled',
          since: `${Math.round((now - oldestMs) / 60_000)}m`,
          text: `${dept} has ${pending.length} pending message(s) older than 5 minutes.`,
        });
      }
    }
  }

  const alertsFile = path.join(COMM_ROOT, 'alerts.json');
  const prev = readJsonSafe(alertsFile, { items: [] });
  const prevIds = new Set((prev.items || []).map((i) => i.id));
  const nextIds = new Set(items.map((i) => i.id));

  fs.writeFileSync(alertsFile, JSON.stringify({ updatedAt: new Date().toISOString(), items }, null, 2) + '\n');

  const notifyFile = path.join(COMM_ROOT, 'alerts-notify.jsonl');
  const existingLines = fs.existsSync(notifyFile) ? fs.readFileSync(notifyFile, 'utf8').trim().split('\n').filter(Boolean) : [];
  let seq = existingLines.length;

  for (const it of items) {
    if (!prevIds.has(it.id)) {
      seq++;
      fs.appendFileSync(notifyFile, JSON.stringify({
        n: seq, at: new Date().toISOString(), type: 'new',
        alertId: it.id, dept: it.dept, kind: it.kind,
        title: `${cfg.console.name}: ${it.dept}`, body: it.text,
      }) + '\n');
    }
  }
  for (const old of prev.items || []) {
    if (!nextIds.has(old.id)) {
      seq++;
      fs.appendFileSync(notifyFile, JSON.stringify({
        n: seq, at: new Date().toISOString(), type: 'cleared',
        alertId: old.id, dept: old.dept, kind: old.kind,
        title: `${cfg.console.name}: Cleared`, body: `Resolved: ${old.text}`,
      }) + '\n');
    }
  }

  console.log(`Alerts checked: ${items.length} active`);
}

evaluateAlerts();

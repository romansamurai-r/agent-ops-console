#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { loadConfig } from '../config.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const cfg = loadConfig(path.resolve(__dirname, '..'));
const COMM_ROOT = cfg.resolvedPaths.commRoot;

function parseArgs(argv) {
  const args = { agent: 'claude', markSeen: null, how: 'handled', note: '', init: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--agent' && argv[i + 1]) args.agent = argv[++i];
    else if (a === '--mark-seen' && argv[i + 1]) args.markSeen = argv[++i];
    else if (a === '--how' && argv[i + 1]) args.how = argv[++i];
    else if (a === '--note' && argv[i + 1]) args.note = argv[++i];
    else if (a === '--init') args.init = true;
  }
  return args;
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
  return out.sort();
}

function sha256File(p) {
  return crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex');
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const agent = args.agent.toLowerCase();
  const agentDir = path.join(COMM_ROOT, `to-${agent}`);
  const broadcastDir = path.join(COMM_ROOT, 'broadcast');

  if (args.init) {
    for (const a of (cfg.agents || []).map((x) => x.id)) {
      fs.mkdirSync(path.join(COMM_ROOT, `to-${a}`), { recursive: true });
    }
    fs.mkdirSync(broadcastDir, { recursive: true });
    console.log(`Initialized comms folders in ${COMM_ROOT}`);
    return;
  }

  fs.mkdirSync(agentDir, { recursive: true });
  fs.mkdirSync(broadcastDir, { recursive: true });

  // Update heartbeat
  fs.writeFileSync(path.join(agentDir, '.alive'), JSON.stringify({ agent, at: new Date().toISOString() }, null, 2) + '\n');

  const seenPath = path.join(agentDir, '.seen.json');
  let seen = {};
  try { seen = JSON.parse(fs.readFileSync(seenPath, 'utf8')); } catch { seen = {}; }

  if (args.markSeen) {
    const target = path.resolve(COMM_ROOT, args.markSeen);
    if (!target.startsWith(path.resolve(COMM_ROOT)) || !fs.existsSync(target)) {
      console.error(`File not found inside commRoot: ${args.markSeen}`);
      process.exit(1);
    }
    const rel = path.relative(COMM_ROOT, target);
    const hash = sha256File(target);
    seen[rel] = hash;
    fs.writeFileSync(seenPath, JSON.stringify(seen, null, 2) + '\n');
    const receipt = { at: new Date().toISOString(), rel, hash, how: args.how, note: args.note };
    fs.appendFileSync(path.join(agentDir, '.handled.jsonl'), JSON.stringify(receipt) + '\n');
    console.log(`Marked seen (${args.how}): ${rel}`);
    return;
  }

  const files = [...listMdRecursive(agentDir), ...listMdRecursive(broadcastDir)];
  const pending = [];
  for (const full of files) {
    const rel = path.relative(COMM_ROOT, full);
    const hash = sha256File(full);
    if (seen[rel] !== hash) pending.push({ rel, hash });
  }

  console.log(JSON.stringify({ agent, commRoot: COMM_ROOT, pendingCount: pending.length, pending }, null, 2));
}

main();

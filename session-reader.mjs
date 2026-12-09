import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

const HOME = os.homedir();
const CLAUDE_PROJECTS_DIR = path.join(HOME, '.claude', 'projects');
const CODEX_DIR = path.join(HOME, '.codex');
const CODEX_SESSIONS_DIR = path.join(CODEX_DIR, 'sessions');
const CODEX_INDEX_FILE = path.join(CODEX_DIR, 'session_index.jsonl');
const AG_BRAIN_DIR = path.join(HOME, '.gemini', 'antigravity', 'brain');

const DEPT_LABELS = {
  antigravity: 'Antigravity',
  claude: 'Claude',
  codex: 'Codex',
};

const fileParseCache = new Map();
let listCache = { ts: 0, key: '', sessions: [] };

const MAX_TAIL_BYTES_CLAUDE = 6 * 1024 * 1024;
const MAX_TAIL_BYTES_CODEX = 10 * 1024 * 1024;
const MAX_TAIL_BYTES_AG = 4 * 1024 * 1024;
const MAX_LINE_CHARS = 180_000;

function safeStat(p) {
  try {
    return fs.statSync(p);
  } catch {
    return null;
  }
}

function readByteRange(filePath, start, length) {
  const fd = fs.openSync(filePath, 'r');
  try {
    const buf = Buffer.alloc(length);
    const bytesRead = fs.readSync(fd, buf, 0, length, start);
    return buf.subarray(0, bytesRead).toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

function readTailLines(filePath, fileSize, maxBytes) {
  if (fileSize <= 0) return { lines: [], truncatedHead: false };
  if (fileSize <= maxBytes) {
    const text = readByteRange(filePath, 0, fileSize);
    return { lines: text.split(/\r?\n/), truncatedHead: false };
  }
  const start = fileSize - maxBytes;
  const text = readByteRange(filePath, start, maxBytes);
  const parts = text.split(/\r?\n/);
  return { lines: parts.slice(1), truncatedHead: true };
}

function readHeadLines(filePath, fileSize, maxBytes = 64 * 1024) {
  if (fileSize <= 0) return [];
  const len = Math.min(fileSize, maxBytes);
  return readByteRange(filePath, 0, len).split(/\r?\n/);
}

function makeShortId(dept, rawId) {
  const hash = crypto.createHash('sha1').update(`${dept}:${rawId}`).digest('hex').slice(0, 12);
  return `${dept}-${hash}`;
}

function cleanUserText(raw) {
  let s = String(raw || '');
  const reqMatch = s.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/i);
  if (reqMatch) {
    s = reqMatch[1];
  } else {
    s = s.replace(/<ADDITIONAL_METADATA>[\s\S]*?<\/ADDITIONAL_METADATA>/gi, '');
    s = s.replace(/<SYSTEM_MESSAGE>[\s\S]*?<\/SYSTEM_MESSAGE>/gi, '');
    s = s.replace(/<CONTEXT_SUMMARY>[\s\S]*?<\/CONTEXT_SUMMARY>/gi, '');
    s = s.replace(/<\/?USER_REQUEST>/gi, '');
  }
  return s.trim();
}

function cleanAssistantText(raw) {
  return String(raw || '')
    .replace(/\[([^\]]+)\]\(#local_[a-zA-Z0-9_-]+\)/g, '**$1**')
    .trim();
}

function isBoilerplateUserPrompt(text) {
  const t = text.trim();
  if (!t) return true;
  if (t.startsWith('# AGENTS.md instructions for')) return true;
  if (t.startsWith('<environment_context>')) return true;
  if (t.startsWith('<turn_aborted>')) return true;
  if (t.startsWith('<permissions instructions>')) return true;
  if (/^This session is being continued from a previous conversation/i.test(t)) return true;
  return false;
}

const QUIET_WAKE_RE = new RegExp(
  [
    '^nothing new(?: for you)?\\b',
    '^nothing (?:waiting|needed|owed|to report|for you)\\b',
    '^routine(?: only)?[:.\\s]',
    '^no change (?:from|since) my last update',
    'watcher woke with nothing to handle',
    'only marked routine notes',
    'nothing needs (?:your|anyone\'?s) attention',
  ].join('|'),
  'i'
);

const NEGATIVE_NEEDS_YOU_RE =
  /nothing (?:waits|waiting|needed|new|needs your attention|for you)|no (?:action|decision|call) needed/i;

const POSITIVE_NEEDS_YOU_RE = new RegExp(
  [
    '\\bwaiting (?:on|for) (?:you|your)\\b',
    '\\bwait(?:s)? on your (?:call|pick|yes|decision|go-ahead)\\b',
    '\\bstill open for you\\b',
    '\\bneeds? your (?:eye|call|pick|yes|ok|approval|decision|input|look)\\b',
    '\\bready for you to (?:pick|review|check|test|decide)\\b',
    '\\bgo with option\\b',
    '\\bplease (?:run|type) `?/compact`?\\b',
    '\\buntil you (?:pick|answer|decide)\\b',
    '\\bwant me to\\b',
    '\\bwhich (?:one|option|direction|way) do you\\b',
    '\\bdo you want (?:me to|to)\\b',
    '\\bshould (?:i|we|those)\\b',
    '\\blet me know (?:if|which|how|before)\\b',
  ].join('|'),
  'i'
);

const MILESTONE_KEY_RE = new RegExp(
  [
    '\\b(?:is|are) (?:finished|done|complete|live|ready|deployed|merged)\\b',
    '\\bfound the cause\\b',
    '\\bweekly usage\\b|\\bquota\\b',
    '\\bthis is the plan\\b',
    '\\bmy recommendation\\b',
    '\\bwhat changed\\b',
    '\\b100%\\b',
  ].join('|'),
  'i'
);

function classifyAssistantTurn(text, origin, hasToolsOnly) {
  const clean = String(text || '').trim();
  if (!clean) return 'commands';

  if (QUIET_WAKE_RE.test(clean) && clean.length < 360) return 'routine';

  const hasNegativeNeeds = NEGATIVE_NEEDS_YOU_RE.test(clean);
  const lastParagraph = clean.split(/\n\n+/).pop() || clean;
  const endsWithQuestion = /\?\s*$/.test(lastParagraph.trim()) && !hasNegativeNeeds;

  if (POSITIVE_NEEDS_YOU_RE.test(clean) && !QUIET_WAKE_RE.test(clean)) {
    if (!hasNegativeNeeds || /\?|\bplease (?:run|type) `?/i.test(clean) || /still open for you|waiting on your|wait on your call/i.test(clean)) {
      return 'needs-you';
    }
  }
  if (endsWithQuestion && origin !== 'host_synthetic') return 'needs-you';
  if (origin === 'human') return 'key';

  const hasTable = /\|.+\|\n\|[\s:-]+\|/.test(clean);
  const hasBullets = (clean.match(/^\s*[-*•]\s+/gm) || []).length >= 2;
  if (hasTable || MILESTONE_KEY_RE.test(clean) || (hasBullets && clean.length >= 280)) return 'key';

  if ((origin === 'host_synthetic' || origin === 'peer' || origin === 'task_notification') && clean.length < 240) {
    return 'routine';
  }
  return hasToolsOnly ? 'commands' : 'key';
}

function summarizeTools(toolCounts) {
  const entries = Object.entries(toolCounts || {});
  if (!entries.length) return '';
  const total = entries.reduce((acc, [, n]) => acc + n, 0);
  const top = entries
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([name, n]) => (n > 1 ? `${name} x${n}` : name))
    .join(', ');
  return `${total} step${total === 1 ? '' : 's'} (${top})`;
}

function extractHeadline(text) {
  const firstLine = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/^#+\s*/, '').replace(/\*\*/g, '').trim())
    .find((l) => l.length > 0) || '';
  return firstLine.length > 140 ? `${firstLine.slice(0, 137)}...` : firstLine;
}

function detectRollupTopic(text) {
  const t = String(text || '');
  const langMatch = t.match(/\b(Brazilian Portuguese|Japanese|Korean|French|Simplified Chinese|Spanish|German)\b/i);
  if (langMatch && /\b(batch|batches|glossary|lines|landed|translation|locale)\b/i.test(t)) {
    return `${langMatch[1]} localization`;
  }
  if (/\bcomms desk|watcher\b/i.test(t)) return 'Comms desk';
  if (/\bci|build|deploy|release\b/i.test(t) && /\b(passed|failed|green|sync)\b/i.test(t)) return 'Build & Release';
  return null;
}

function finalizeSession(s) {
  const counts = { needsYou: 0, key: 0, routine: 0, commands: 0, total: s.events.length };
  let latestKey = null;
  let latestNeeds = null;

  for (const ev of s.events) {
    if (ev.bucket === 'needs-you') { counts.needsYou++; latestNeeds = ev; }
    else if (ev.bucket === 'key') { counts.key++; if (ev.role === 'assistant') latestKey = ev; }
    else if (ev.bucket === 'routine') counts.routine++;
    else counts.commands++;
  }

  const latestEvent = latestNeeds || latestKey || s.events[s.events.length - 1] || null;
  return {
    ...s,
    deptLabel: DEPT_LABELS[s.dept] || s.dept,
    counts,
    latestHeadline: latestEvent ? latestEvent.headline : 'No messages yet',
    latestAt: latestEvent?.ts || s.updatedAt,
    latestAtMs: latestEvent?.tsMs || s.mtimeMs,
  };
}

function parseClaudeSession(filePath, projectDirName) {
  const st = safeStat(filePath);
  if (!st || st.size === 0) return null;
  const cached = fileParseCache.get(filePath);
  if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) return cached.parsed;

  const rawId = path.basename(filePath, '.jsonl');
  const { lines, truncatedHead } = readTailLines(filePath, st.size, MAX_TAIL_BYTES_CLAUDE);

  let customTitle = '';
  let agentName = '';
  let gitBranch = '';
  let firstHumanSnippet = '';

  if (truncatedHead) {
    for (const hl of readHeadLines(filePath, st.size, 64 * 1024)) {
      if (!hl || hl.length > 30_000) continue;
      try {
        const o = JSON.parse(hl);
        if (o.type === 'custom-title' && o.customTitle) customTitle = o.customTitle;
        if (o.type === 'agent-name' && o.agentName) agentName = o.agentName;
        if (o.gitBranch && !gitBranch) gitBranch = o.gitBranch;
        if (!firstHumanSnippet && o.type === 'user' && o.turnOrigin === 'human') {
          const txt = typeof o.message?.content === 'string' ? o.message.content : '';
          const cleaned = cleanUserText(txt);
          if (cleaned && !isBoilerplateUserPrompt(cleaned)) firstHumanSnippet = extractHeadline(cleaned);
        }
      } catch {
        // skip
      }
    }
  }

  const events = [];
  let lastOrigin = 'human';
  let pendingTools = {};

  const flushToolsAsCommand = (ts) => {
    const sum = summarizeTools(pendingTools);
    if (sum) {
      events.push({
        id: `cmd-${events.length}`,
        ts: ts || '',
        tsMs: ts ? (Date.parse(ts) || 0) : 0,
        role: 'command',
        origin: lastOrigin,
        bucket: 'commands',
        headline: sum,
        text: sum,
        toolsSummary: sum,
        topic: null,
      });
      pendingTools = {};
    }
  };

  for (const line of lines) {
    if (!line || line.length > MAX_LINE_CHARS) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }

    if (o.type === 'custom-title' && o.customTitle) { customTitle = o.customTitle; continue; }
    if (o.type === 'agent-name' && o.agentName) { agentName = o.agentName; continue; }
    if (o.gitBranch) gitBranch = o.gitBranch;

    const ts = o.timestamp || '';
    const tsMs = ts ? (Date.parse(ts) || 0) : 0;

    if (o.type === 'user') {
      const origin = o.turnOrigin || (o.promptSource === 'sdk' ? 'human' : 'system');
      const content = o.message?.content;
      if (Array.isArray(content) && content.every((c) => c && c.type === 'tool_result')) continue;

      let text = '';
      if (typeof content === 'string') text = content;
      else if (Array.isArray(content)) {
        text = content.filter((c) => c && c.type === 'text' && c.text).map((c) => c.text).join('\n');
      }
      text = cleanUserText(text);
      if (!text || isBoilerplateUserPrompt(text)) {
        if (origin !== 'system') lastOrigin = origin;
        continue;
      }

      if (origin === 'human') {
        flushToolsAsCommand(ts);
        lastOrigin = 'human';
        if (!firstHumanSnippet) firstHumanSnippet = extractHeadline(text);
        events.push({
          id: o.uuid || `u-${events.length}`,
          ts, tsMs, role: 'user', origin: 'human', bucket: 'key',
          headline: extractHeadline(text), text, toolsSummary: '', topic: detectRollupTopic(text),
        });
      } else {
        lastOrigin = origin;
        events.push({
          id: o.uuid || `sys-${events.length}`,
          ts, tsMs, role: 'command', origin, bucket: 'commands',
          headline: `${origin === 'host_synthetic' ? 'App wake' : origin === 'peer' ? 'Peer message' : 'System trigger'}: ${extractHeadline(text)}`,
          text, toolsSummary: '', topic: null,
        });
      }
      continue;
    }

    if (o.type === 'assistant' && Array.isArray(o.message?.content)) {
      const textParts = [];
      for (const blk of o.message.content) {
        if (!blk) continue;
        if (blk.type === 'tool_use') {
          const name = blk.name || 'Tool';
          pendingTools[name] = (pendingTools[name] || 0) + 1;
        } else if (blk.type === 'text' && blk.text) {
          textParts.push(blk.text);
        }
      }
      const fullText = cleanAssistantText(textParts.join('\n\n'));
      if (!fullText) continue;
      const toolsSummary = summarizeTools(pendingTools);
      pendingTools = {};
      const bucket = classifyAssistantTurn(fullText, lastOrigin, false);
      events.push({
        id: o.uuid || `a-${events.length}`,
        ts, tsMs, role: 'assistant', origin: lastOrigin, bucket,
        headline: extractHeadline(fullText), text: fullText, toolsSummary, topic: detectRollupTopic(fullText),
      });
    }
  }
  flushToolsAsCommand(st.mtime.toISOString());

  let worktreeHint = '';
  const wtMatch = projectDirName.match(/--claude-worktrees-(.+)$/);
  if (wtMatch) worktreeHint = wtMatch[1].replace(/-[a-f0-9]{6}$/, '').replace(/-/g, ' ');
  const title = customTitle || agentName || worktreeHint || firstHumanSnippet || `Claude ${rawId.slice(0, 8)}`;

  const parsed = finalizeSession({
    id: makeShortId('claude', rawId),
    rawId, dept: 'claude', title,
    subtitle: worktreeHint ? `worktree: ${worktreeHint}` : (gitBranch ? `branch: ${gitBranch}` : 'main workspace'),
    filePath, fileSizeKB: Math.round(st.size / 1024),
    mtimeMs: st.mtimeMs, updatedAt: st.mtime.toISOString(), truncatedHead, events,
  });
  fileParseCache.set(filePath, { mtimeMs: st.mtimeMs, size: st.size, parsed });
  return parsed;
}

let codexIndexCache = { mtimeMs: 0, map: new Map() };

function getCodexIndexMap() {
  const st = safeStat(CODEX_INDEX_FILE);
  if (!st) return new Map();
  if (codexIndexCache.mtimeMs === st.mtimeMs) return codexIndexCache.map;
  const map = new Map();
  try {
    const raw = fs.readFileSync(CODEX_INDEX_FILE, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      if (!line.trim()) continue;
      try { const o = JSON.parse(line); if (o.id) map.set(o.id, o); } catch { /* skip */ }
    }
  } catch { /* ignore */ }
  codexIndexCache = { mtimeMs: st.mtimeMs, map };
  return map;
}

function parseCodexSession(filePath, indexMap, workspaceFilterRe) {
  const st = safeStat(filePath);
  if (!st || st.size === 0) return null;
  const cached = fileParseCache.get(filePath);
  if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) return cached.parsed;

  let meta = null;
  for (const hl of readHeadLines(filePath, st.size, 32 * 1024)) {
    if (!hl || hl.length > 30_000) continue;
    try {
      const o = JSON.parse(hl);
      if (o.type === 'session_meta' && o.payload) { meta = o.payload; break; }
    } catch { /* skip */ }
  }

  const threadId = meta?.id || meta?.session_id || path.basename(filePath, '.jsonl');
  const idxEntry = indexMap.get(threadId) || indexMap.get(meta?.session_id || '');
  const threadName = idxEntry?.thread_name || '';

  if (threadName === 'Guardian review' || (meta?.parent_thread_id && !threadName)) {
    fileParseCache.set(filePath, { mtimeMs: st.mtimeMs, size: st.size, parsed: null });
    return null;
  }
  if (!threadName && meta?.source && typeof meta.source === 'object' && meta.source.subagent) {
    fileParseCache.set(filePath, { mtimeMs: st.mtimeMs, size: st.size, parsed: null });
    return null;
  }

  const cwd = String(meta?.cwd || '');
  const roots = Array.isArray(meta?.runtime_workspace_roots) ? meta.runtime_workspace_roots.join(' ') : '';
  if (workspaceFilterRe && !workspaceFilterRe.test(`${cwd} ${roots} ${threadName}`)) {
    fileParseCache.set(filePath, { mtimeMs: st.mtimeMs, size: st.size, parsed: null });
    return null;
  }

  const { lines, truncatedHead } = readTailLines(filePath, st.size, MAX_TAIL_BYTES_CODEX);
  const events = [];
  let pendingTools = {};
  let firstHumanSnippet = '';
  let lastOrigin = 'human';

  const flushTools = (ts) => {
    const sum = summarizeTools(pendingTools);
    if (sum) {
      events.push({
        id: `cmd-${events.length}`, ts: ts || '', tsMs: ts ? (Date.parse(ts) || 0) : 0,
        role: 'command', origin: lastOrigin, bucket: 'commands',
        headline: sum, text: sum, toolsSummary: sum, topic: null,
      });
      pendingTools = {};
    }
  };

  for (const line of lines) {
    if (!line || line.length > MAX_LINE_CHARS) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    const ts = o.timestamp || '';
    const tsMs = ts ? (Date.parse(ts) || 0) : 0;

    if (o.type === 'response_item' && o.payload) {
      const p = o.payload;
      if (p.type === 'function_call' || p.type === 'custom_tool_call' || p.type === 'local_shell_call') {
        const name = p.name || p.type;
        pendingTools[name] = (pendingTools[name] || 0) + 1;
        continue;
      }
      if (p.type === 'message' && (p.role === 'user' || p.role === 'assistant')) {
        const parts = Array.isArray(p.content)
          ? p.content.filter((c) => c && (c.type === 'input_text' || c.type === 'output_text' || c.type === 'text') && c.text).map((c) => c.text)
          : (typeof p.content === 'string' ? [p.content] : []);
        const text = cleanUserText(parts.join('\n\n'));
        if (!text || isBoilerplateUserPrompt(text)) continue;

        if (p.role === 'user') {
          flushTools(ts);
          lastOrigin = 'human';
          if (!firstHumanSnippet) firstHumanSnippet = extractHeadline(text);
          events.push({
            id: `u-${events.length}`, ts, tsMs, role: 'user', origin: 'human', bucket: 'key',
            headline: extractHeadline(text), text, toolsSummary: '', topic: detectRollupTopic(text),
          });
        } else {
          if (text.startsWith('{"risk_level":')) continue;
          const toolsSummary = summarizeTools(pendingTools);
          pendingTools = {};
          const bucket = classifyAssistantTurn(text, lastOrigin, false);
          events.push({
            id: `a-${events.length}`, ts, tsMs, role: 'assistant', origin: lastOrigin, bucket,
            headline: extractHeadline(text), text, toolsSummary, topic: detectRollupTopic(text),
          });
        }
      }
    }
  }
  flushTools(st.mtime.toISOString());

  if (!threadName && /^you must verify the work is still authorized/i.test(firstHumanSnippet)) {
    fileParseCache.set(filePath, { mtimeMs: st.mtimeMs, size: st.size, parsed: null });
    return null;
  }
  const title = threadName || firstHumanSnippet || `Codex ${threadId.slice(0, 8)}`;
  const parsed = finalizeSession({
    id: makeShortId('codex', threadId),
    rawId: threadId, dept: 'codex', title,
    subtitle: cwd ? path.basename(cwd) : 'Codex workspace',
    filePath, fileSizeKB: Math.round(st.size / 1024),
    mtimeMs: st.mtimeMs, updatedAt: st.mtime.toISOString(), truncatedHead, events,
  });
  fileParseCache.set(filePath, { mtimeMs: st.mtimeMs, size: st.size, parsed });
  return parsed;
}

function parseAntigravitySession(convId, filePath, agFilterRe) {
  const st = safeStat(filePath);
  if (!st || st.size === 0) return null;
  const cached = fileParseCache.get(filePath);
  if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) return cached.parsed;

  const headLines = readHeadLines(filePath, st.size, 96 * 1024);
  let firstUserRaw = '';
  let headConcat = '';
  for (const hl of headLines) {
    if (!hl || hl.length > 60_000) continue;
    try {
      const o = JSON.parse(hl);
      if (o.type === 'USER_INPUT' && !firstUserRaw && o.content) firstUserRaw = cleanUserText(o.content);
      if (o.content && typeof o.content === 'string') headConcat += ' ' + o.content.slice(0, 800);
    } catch { /* skip */ }
  }

  if (!firstUserRaw || (agFilterRe && !agFilterRe.test(`${firstUserRaw} ${headConcat}`))) {
    fileParseCache.set(filePath, { mtimeMs: st.mtimeMs, size: st.size, parsed: null });
    return null;
  }

  const { lines, truncatedHead } = readTailLines(filePath, st.size, MAX_TAIL_BYTES_AG);
  const events = [];
  let pendingStepCount = 0;

  const flushSteps = (ts) => {
    if (pendingStepCount > 0) {
      const sum = `${pendingStepCount} tool step${pendingStepCount === 1 ? '' : 's'}`;
      events.push({
        id: `cmd-${events.length}`, ts: ts || '', tsMs: ts ? (Date.parse(ts) || 0) : 0,
        role: 'command', origin: 'system', bucket: 'commands',
        headline: sum, text: sum, toolsSummary: sum, topic: null,
      });
      pendingStepCount = 0;
    }
  };

  for (const line of lines) {
    if (!line || line.length > MAX_LINE_CHARS) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    const ts = o.created_at || '';
    const tsMs = ts ? (Date.parse(ts) || 0) : 0;

    if (o.type === 'USER_INPUT') {
      const text = cleanUserText(o.content || '');
      if (!text || isBoilerplateUserPrompt(text)) continue;
      flushSteps(ts);
      events.push({
        id: `u-${o.step_index ?? events.length}`, ts, tsMs, role: 'user', origin: 'human', bucket: 'key',
        headline: extractHeadline(text), text, toolsSummary: '', topic: detectRollupTopic(text),
      });
      continue;
    }
    if (o.type === 'GENERIC') { pendingStepCount += 1; continue; }
    if (o.type === 'PLANNER_RESPONSE') {
      const text = String(o.content || '').trim();
      if (!text) { pendingStepCount += 1; continue; }
      const toolsSummary = pendingStepCount > 0 ? `${pendingStepCount} tool step${pendingStepCount === 1 ? '' : 's'}` : '';
      pendingStepCount = 0;
      const bucket = classifyAssistantTurn(text, 'human', false);
      events.push({
        id: `a-${o.step_index ?? events.length}`, ts, tsMs, role: 'assistant', origin: 'human', bucket,
        headline: extractHeadline(text), text, toolsSummary, topic: detectRollupTopic(text),
      });
    }
  }
  flushSteps(st.mtime.toISOString());

  const hl = extractHeadline(firstUserRaw);
  const title = (hl && hl.length >= 6) ? hl.slice(0, 68) : `Antigravity ${convId.slice(0, 8)}`;
  const parsed = finalizeSession({
    id: makeShortId('antigravity', convId),
    rawId: convId, dept: 'antigravity', title,
    subtitle: `conversation ${convId.slice(0, 8)}`,
    filePath, fileSizeKB: Math.round(st.size / 1024),
    mtimeMs: st.mtimeMs, updatedAt: st.mtime.toISOString(), truncatedHead, events,
  });
  fileParseCache.set(filePath, { mtimeMs: st.mtimeMs, size: st.size, parsed });
  return parsed;
}

function discoverClaudeFiles(maxAgeMs, projectFilterRe) {
  const out = [];
  if (!fs.existsSync(CLAUDE_PROJECTS_DIR)) return out;
  const now = Date.now();
  try {
    for (const dirName of fs.readdirSync(CLAUDE_PROJECTS_DIR)) {
      if (projectFilterRe && !projectFilterRe.test(dirName)) continue;
      const fullDir = path.join(CLAUDE_PROJECTS_DIR, dirName);
      const dst = safeStat(fullDir);
      if (!dst || !dst.isDirectory()) continue;
      for (const f of fs.readdirSync(fullDir)) {
        if (!f.endsWith('.jsonl')) continue;
        const full = path.join(fullDir, f);
        const st = safeStat(full);
        if (st && st.size >= 200 && now - st.mtimeMs <= maxAgeMs) {
          out.push({ filePath: full, dirName, mtimeMs: st.mtimeMs });
        }
      }
    }
  } catch { /* ignore */ }
  return out.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 30);
}

function discoverCodexFiles(maxAgeMs) {
  const out = [];
  if (!fs.existsSync(CODEX_SESSIONS_DIR)) return out;
  const now = Date.now();
  const walk = (dir, depth = 0) => {
    if (depth > 4) return;
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full, depth + 1);
      else if (e.name.endsWith('.jsonl')) {
        const st = safeStat(full);
        if (st && st.size > 400 && now - st.mtimeMs <= maxAgeMs) out.push({ filePath: full, mtimeMs: st.mtimeMs });
      }
    }
  };
  walk(CODEX_SESSIONS_DIR);
  return out.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 45);
}

function discoverAntigravityFiles(maxAgeMs) {
  const out = [];
  let dirs = [];
  try { dirs = fs.readdirSync(AG_BRAIN_DIR); } catch { return out; }
  const now = Date.now();
  for (const convId of dirs) {
    const tPath = path.join(AG_BRAIN_DIR, convId, '.system_generated', 'logs', 'transcript.jsonl');
    const st = safeStat(tPath);
    if (st && st.size > 200 && now - st.mtimeMs <= maxAgeMs) out.push({ convId, filePath: tPath, mtimeMs: st.mtimeMs });
  }
  return out.sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, 25);
}

function safeRegex(pattern) {
  if (!pattern || !String(pattern).trim()) return null;
  try { return new RegExp(String(pattern).trim(), 'i'); } catch { return null; }
}

function loadAllSessions(sessionFilters = {}, force = false) {
  const now = Date.now();
  const cacheKey = JSON.stringify(sessionFilters || {});
  if (!force && listCache.ts && listCache.key === cacheKey && now - listCache.ts < 4000) {
    return listCache.sessions;
  }

  const maxAgeMs = 14 * 24 * 60 * 60 * 1000;
  const claudeRe = safeRegex(sessionFilters.claudeProjectMatch);
  const codexRe = safeRegex(sessionFilters.codexWorkspaceMatch);
  const agRe = safeRegex(sessionFilters.antigravityMatch);
  const sessions = [];

  for (const cf of discoverClaudeFiles(maxAgeMs, claudeRe)) {
    const s = parseClaudeSession(cf.filePath, cf.dirName);
    if (s && s.counts.total > 0) sessions.push(s);
  }
  const codexIdx = getCodexIndexMap();
  for (const xf of discoverCodexFiles(maxAgeMs)) {
    const s = parseCodexSession(xf.filePath, codexIdx, codexRe);
    if (s && s.counts.total > 0) sessions.push(s);
  }
  for (const af of discoverAntigravityFiles(maxAgeMs)) {
    const s = parseAntigravitySession(af.convId, af.filePath, agRe);
    if (s && s.counts.total > 0) sessions.push(s);
  }

  sessions.sort((a, b) => {
    const dCmp = a.dept.localeCompare(b.dept);
    if (dCmp !== 0) return dCmp;
    return b.mtimeMs - a.mtimeMs;
  });

  listCache = { ts: now, key: cacheKey, sessions };
  return sessions;
}

export function buildRollupList(events) {
  const groups = [];
  for (const ev of events) {
    const prev = groups[groups.length - 1];
    const canMerge =
      ev.role === 'assistant' && ev.topic && ev.text.length < 520 &&
      prev && prev.isRollup && prev.topic === ev.topic && prev.bucket === ev.bucket && prev.sessionId === ev.sessionId;
    if (canMerge) {
      prev.items.push(ev);
      prev.latestTs = ev.ts || prev.latestTs;
      prev.latestTsMs = Math.max(prev.latestTsMs, ev.tsMs || 0);
      prev.headline = `${ev.topic} · ${prev.items.length} updates (latest: ${ev.headline})`;
    } else if (ev.role === 'assistant' && ev.topic && ev.text.length < 520) {
      groups.push({
        isRollup: true, id: `grp-${ev.id}`, topic: ev.topic, bucket: ev.bucket,
        sessionId: ev.sessionId || '', sessionTitle: ev.sessionTitle || '',
        dept: ev.dept || '', deptLabel: ev.deptLabel || '',
        latestTs: ev.ts, latestTsMs: ev.tsMs || 0, headline: ev.headline, items: [ev],
      });
    } else {
      groups.push({ isRollup: false, item: ev });
    }
  }
  return groups.map((g) => (g.isRollup && g.items.length === 1 ? { isRollup: false, item: g.items[0] } : g));
}

export function getLiveSessionsOverview({ windowHours = 24, dept = 'all', sessionFilters = {}, force = false } = {}) {
  const sessions = loadAllSessions(sessionFilters, force);
  const cutoffMs = windowHours > 0 ? Date.now() - windowHours * 3600 * 1000 : 0;

  const sessionSummaries = sessions.map((s) => ({
    id: s.id, dept: s.dept, deptLabel: s.deptLabel, title: s.title, subtitle: s.subtitle,
    updatedAt: s.updatedAt, mtimeMs: s.mtimeMs, fileSizeKB: s.fileSizeKB,
    truncatedHead: s.truncatedHead, counts: s.counts, latestHeadline: s.latestHeadline, latestAt: s.latestAt,
  }));

  const digestNeeds = [];
  const digestKey = [];
  const countsByDept = { antigravity: 0, claude: 0, codex: 0 };

  for (const s of sessions) {
    countsByDept[s.dept] = (countsByDept[s.dept] || 0) + 1;
    if (dept !== 'all' && s.dept !== dept) continue;
    for (const ev of s.events) {
      if (cutoffMs && ev.tsMs && ev.tsMs < cutoffMs) continue;
      if (ev.bucket !== 'needs-you' && ev.bucket !== 'key') continue;
      if (ev.role === 'user' && ev.text.length < 12) continue;
      const entry = { ...ev, sessionId: s.id, sessionTitle: s.title, dept: s.dept, deptLabel: s.deptLabel };
      if (ev.bucket === 'needs-you') digestNeeds.push(entry);
      else if (ev.role === 'assistant') digestKey.push(entry);
    }
  }

  digestNeeds.sort((a, b) => (b.tsMs || 0) - (a.tsMs || 0));
  digestKey.sort((a, b) => (b.tsMs || 0) - (a.tsMs || 0));

  const trimmedKey = digestKey.slice(0, 140);
  const rolledKey = buildRollupList(trimmedKey);

  return {
    updatedAt: new Date().toISOString(),
    windowHours,
    totalSessions: sessions.length,
    countsByDept,
    digestCounts: { needsYou: digestNeeds.length, keyUpdates: digestKey.length },
    sessions: sessionSummaries,
    digest: { needsYou: digestNeeds.slice(0, 50), keyUpdates: rolledKey, keyUpdatesRawCount: trimmedKey.length },
  };
}

export function getLiveSessionDetail(sessionId, { bucket = 'key', collapse = true, limit = 150, sessionFilters = {} } = {}) {
  const sessions = loadAllSessions(sessionFilters, false);
  const s = sessions.find((x) => x.id === sessionId);
  if (!s) return null;

  let filtered;
  if (bucket === 'needs-you') filtered = s.events.filter((e) => e.bucket === 'needs-you');
  else if (bucket === 'key') filtered = s.events.filter((e) => e.bucket === 'key' || e.bucket === 'needs-you');
  else if (bucket === 'routine') filtered = s.events.filter((e) => e.bucket === 'routine');
  else filtered = s.events;

  const slice = filtered.slice(-limit).reverse().map((e) => ({
    ...e, sessionId: s.id, sessionTitle: s.title, dept: s.dept, deptLabel: s.deptLabel,
  }));

  const items = collapse && (bucket === 'key' || bucket === 'routine')
    ? buildRollupList(slice)
    : slice.map((item) => ({ isRollup: false, item }));

  return {
    id: s.id, dept: s.dept, deptLabel: s.deptLabel, title: s.title, subtitle: s.subtitle,
    updatedAt: s.updatedAt, fileSizeKB: s.fileSizeKB, truncatedHead: s.truncatedHead,
    counts: s.counts, bucket, collapse, totalMatching: filtered.length, items,
  };
}
